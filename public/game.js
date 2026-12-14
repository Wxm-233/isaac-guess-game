export const MAX_GUESSES = 8;
export const TYPE_LABELS = { active: '主动', passive: '被动', familiar: '跟班' };
export const normalize = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[\s'’!！?？·._/()（）:：,，、""“”—–-]/g, '');

export function compareSet(guess, target) {
  const a = new Set(guess), b = new Set(target);
  if (a.size === b.size && [...a].every(v => b.has(v))) return 'correct';
  return [...a].some(v => b.has(v)) ? 'close' : 'wrong';
}

export function compareSetMembers(guess, target) {
  const targetSet = new Set(target);
  return { level:compareSet(guess,target), entries:[...new Set(guess)].map(value=>({value,level:targetSet.has(value)?'correct':'wrong'})) };
}

export function compareUnlock(guess, target) {
  if (guess.kind !== target.kind) return 'wrong';
  if (guess.kind !== 'character') return 'correct';
  if (guess.character !== target.character) return 'wrong';
  return guess.tainted === target.tainted ? 'correct' : 'close';
}

export function unlockLabel(unlock) {
  if (unlock.kind === 'none') return '无需解锁';
  if (unlock.kind === 'other') return '其他条件';
  return `${unlock.tainted?'里':'表'}·${unlock.name}`;
}

export function compareNumber(guess, target, tolerance = 1) {
  return { level: guess === target ? 'correct' : Math.abs(guess-target) <= tolerance ? 'close' : 'wrong', direction: guess === target ? '' : target > guess ? '↑' : '↓' };
}

export function compareCharge(a, b) {
  if (!a || !b) return { level: a === b ? 'correct' : 'wrong', direction: '' };
  if (a.kind !== b.kind) return { level: 'wrong', direction: '' };
  // Numeric arrows make sense for room charges and timed cooldowns only.
  if (a.kind === 'special') return { level: 'correct', direction: '' };
  return compareNumber(a.value, b.value, a.kind === 'timed' ? 30 : 1);
}

export function compare(guess, target) {
  return {
    correct: guess.id === target.id,
    adjacent: Math.abs(guess.id - target.id) === 1,
    quality: compareNumber(guess.quality, target.quality),
    type: guess.type === target.type ? 'correct' : guess.type !== 'active' && target.type !== 'active' ? 'close' : 'wrong',
    pools: compareSetMembers(guess.pools, target.pools),
    tags: compareSetMembers(guess.tags, target.tags),
    stats: compareSetMembers(guess.stats || [], target.stats || []),
    charge: compareCharge(guess.charge, target.charge),
    unlock: compareUnlock(guess.unlock, target.unlock),
  };
}

export function chargeLabel(charge) {
  if (!charge) return '不适用';
  if (charge.kind === 'timed') return `${Number((charge.value / 30).toFixed(1))} 秒`;
  if (charge.kind === 'special') return '特殊机制';
  return charge.value === 0 ? '无充能条' : `${charge.value} 格`;
}

function matchPhonetic(phrase, q) {
  if (!phrase) return null;
  const syllables = phrase.toLowerCase().split(/\s+/).filter(Boolean);
  if (!syllables.length) return null;
  const full = syllables.join('');
  const initials = syllables.map(s => s[0]).join('');
  if (full === q || initials === q) return { start: 0, exact: true };

  // Match query against consecutive syllables starting at any syllable boundary.
  function matchFrom(start) {
    const memo = new Set();
    let bestFull = false;
    function dfs(idx, pos) {
      if (pos === q.length) {
        if (idx === syllables.length) bestFull = true;
        return true;
      }
      if (idx >= syllables.length) return false;
      const key = idx * 128 + pos;
      if (memo.has(key)) return false;
      const s = syllables[idx];
      const rem = q.slice(pos);
      let ok = false;
      if (q.startsWith(s, pos) && dfs(idx + 1, pos + s.length)) ok = true;
      if (!bestFull && s.length > 1 && /^[a-z]/.test(s) && q[pos] === s[0] && dfs(idx + 1, pos + 1)) ok = true;
      if (!ok && s.startsWith(rem)) ok = true;
      if (!ok) memo.add(key);
      return ok;
    }
    return dfs(start, 0) ? { start, exact: bestFull } : null;
  }

  for (let start = 0; start < syllables.length; start++) {
    const hit = matchFrom(start);
    if (hit) return hit;
  }
  return null;
}

function scorePhonetic(phrase, q, isAlias) {
  const hit = matchPhonetic(phrase, q);
  if (!hit) return null;
  // Rank: start-exact (2) < start-prefix (4) < mid-exact (5) < mid-prefix (6)
  const tier = hit.start === 0 ? (hit.exact ? 2 : 4) : (hit.exact ? 5 : 6);
  return { tier, pos: hit.start, penalty: isAlias ? 1 : 0 };
}

export function matchedAlias(item, query) {
  const q = normalize(query);
  if (!q || !item.aliases?.length) return '';
  const primary = [item.name, item.english, String(item.id), `c${item.id}`].map(normalize);
  const primaryDirect = primary.includes(q) ? 0 : primary.some(n => n.startsWith(q)) ? 1 : primary.some(n => n.includes(q)) ? 3 : Infinity;
  const primaryPy = scorePhonetic(item.pinyin, q, false)?.tier ?? Infinity;
  const primaryBest = Math.min(primaryDirect, primaryPy);
  let bestAlias = '', bestTier = primaryBest;
  let pyIdx = 0;
  for (const alias of item.aliases) {
    const norm = normalize(alias);
    let tier = norm === q ? 0 : norm.startsWith(q) ? 1 : norm.includes(q) ? 3 : Infinity;
    if (/[\u4e00-\u9fff]/.test(alias) && item.aliasPinyin?.[pyIdx] !== undefined) {
      const pyTier = scorePhonetic(item.aliasPinyin[pyIdx++], q, true)?.tier ?? Infinity;
      tier = Math.min(tier, pyTier);
    }
    if (tier < bestTier || (tier === bestTier && tier < Infinity && !bestAlias && primaryDirect === Infinity && primaryPy > 2)) {
      bestTier = tier;
      bestAlias = alias;
    }
  }
  return bestAlias;
}

export function searchItems(items, query, guessed = []) {
  const q = normalize(query);
  if (!q) return [];
  const excluded = new Set(guessed);
  return items.filter(x => !excluded.has(x.id)).map(item => {
    const primary = [item.name, item.english, String(item.id), `c${item.id}`].map(normalize);
    const aliases = (item.aliases || []).map(normalize);
    const allNames = [...primary, ...aliases];

    let best = null;
    const consider = (tier, pos = 0, penalty = 0) => {
      if (!best || tier < best.tier || (tier === best.tier && (pos < best.pos || (pos === best.pos && penalty < best.penalty)))) {
        best = { tier, pos, penalty };
      }
    };

    if (allNames.includes(q)) consider(0, 0, primary.includes(q) ? 0 : 1);
    else if (allNames.some(n => n.startsWith(q))) consider(1, 0, primary.some(n => n.startsWith(q)) ? 0 : 1);
    else {
      for (let i = 0; i < allNames.length; i++) {
        const idx = allNames[i].indexOf(q);
        if (idx >= 0) consider(3, idx, i < primary.length ? 0 : 1);
      }
    }

    const namePy = scorePhonetic(item.pinyin, q, false);
    if (namePy) consider(namePy.tier, namePy.pos, namePy.penalty);
    if (item.initials) {
      const init = normalize(item.initials);
      if (init === q) consider(2, 0, 0);
      else if (init.startsWith(q)) consider(4, 0, 0);
      else {
        const idx = init.indexOf(q);
        if (idx >= 0) consider(6, idx, 0);
      }
    }
    for (const apy of item.aliasPinyin || []) {
      const aHit = scorePhonetic(apy, q, true);
      if (aHit) consider(aHit.tier, aHit.pos, aHit.penalty);
    }

    return best ? { item, ...best } : null;
  }).filter(Boolean).sort((a, b) =>
    a.tier - b.tier || a.pos - b.pos || a.penalty - b.penalty || a.item.name.length - b.item.name.length || a.item.id - b.item.id
  ).slice(0, 20).map(x => x.item);
}

export function roundStatus(state) {
  if (state.guesses.includes(state.targetId)) return 'won';
  if (state.revealed || state.guesses.length >= MAX_GUESSES) return 'lost';
  return 'playing';
}

export function submitGuess(state, id, items) {
  if (roundStatus(state) !== 'playing') return { error: '这局已经结束，来开下一局吧。' };
  if (!items.some(x=>x.id===id)) return { error: '请从候选列表选择一个道具。' };
  if (state.guesses.includes(id)) return { error: '这个道具已经猜过了，换一个试试。' };
  return { state: { ...state, guesses: [...state.guesses, id] } };
}

export function restoreRound(raw, data) {
  try {
    const s = JSON.parse(raw), ids = new Set(data.items.map(x=>x.id));
    if (s.version !== data.version || !ids.has(s.targetId) || !Array.isArray(s.guesses) || s.guesses.length > MAX_GUESSES || new Set(s.guesses).size !== s.guesses.length || !s.guesses.every(id=>ids.has(id)) || typeof s.revealed !== 'boolean' || typeof s.counted !== 'boolean') return null;
    const hit = s.guesses.indexOf(s.targetId);
    if (hit >= 0 && hit !== s.guesses.length-1) return null;
    return { version:s.version,targetId:s.targetId,guesses:s.guesses,revealed:s.revealed,counted:s.counted };
  } catch { return null; }
}
