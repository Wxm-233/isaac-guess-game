import {
  MAX_GUESSES,
  TYPE_LABELS,
  compare,
  chargeLabel,
  unlockLabel,
  searchItems,
  matchedAlias,
  roundStatus,
  submitGuess,
  restoreRound,
} from './game.js';
import { createBgmController } from './bgm.js';

const $ = (s) => document.querySelector(s);
const KEY = 'isaac-guess-demo-v1';
const escape = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const HEART_FULL = `<svg viewBox="0 0 14 13" aria-hidden="true"><path d="M3 1h3v1h2V1h3v1h2v4h-1v2h-1v1H9v2H8v1H6v-1H5V9H3V8H2V6H1V2h2V1Z" fill="#be4d3e"/><path d="M3 2h2v1H3v2H2V3h1V2Z" fill="#e58778"/></svg>`;
const HEART_EMPTY = `<svg viewBox="0 0 14 13" aria-hidden="true"><path d="M3 1h3v1h2V1h3v1h2v4h-1v2h-1v1H9v2H8v1H6v-1H5V9H3V8H2V6H1V2h2V1Z" fill="#dfd7c6"/><path d="M3 2h2v1h1v1h2V3h1V2h2v4h-1v1H9v2H8v1H6V9H5V7H3V6H2V2h1Z" fill="#f3efe5"/></svg>`;

let data, items, byId, state, stats = { played: 0, won: 0, best: null };
let matches = [], activeIndex = 0, composing = false, storageOK = true;

const input = $('#guess-input');
const list = $('#suggestions');
const modal = $('#modal');
const bgmButton = $('#bgm-toggle');

const bgm = createBgmController(({ playing, loading }) => {
  bgmButton.classList.toggle('playing', playing && !loading);
  bgmButton.classList.toggle('loading', loading);
  bgmButton.setAttribute('aria-pressed', String(playing));
});
bgmButton.addEventListener('click', () => bgm.toggle());

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ round: state, stats }));
  } catch {
    storageOK = false;
    const warn = $('#save-note');
    warn.textContent = '浏览器无法保存进度';
    warn.hidden = false;
  }
}

function randomId() {
  const random = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % items.length);
  do { crypto.getRandomValues(random); } while (random[0] >= limit);
  return items[random[0] % items.length].id;
}

function newRound() {
  const previous = state?.targetId;
  let targetId;
  do { targetId = randomId(); } while (targetId === previous && items.length > 1);
  state = { version: data.version, targetId, guesses: [], revealed: false, counted: false };
  input.value = '';
  closeSuggestions();
  message('');
  save();
  render();
  input.focus();
}

function message(text, kind = 'error') {
  const el = $('#message');
  el.textContent = text;
  el.className = text ? `message ${kind}` : 'message';
}

function closeSuggestions() {
  list.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function image(item, cls = '') {
  return `<img class="${cls}" src="${escape(item.image)}" alt="" width="36" height="36">`;
}

function showMatches() {
  const q = input.value;
  matches = searchItems(items, q, state.guesses);
  activeIndex = 0;
  if (!q.trim() || roundStatus(state) !== 'playing') {
    closeSuggestions();
    return;
  }
  list.innerHTML = matches.length
    ? matches
        .map((item, i) => {
          const alias = matchedAlias(item, q);
          return `<div class="suggestion" role="option" id="option-${item.id}" aria-selected="${i === 0}" data-id="${item.id}">${image(item)}<span class="suggestion-main"><span class="suggestion-title"><strong>${escape(item.name)}</strong>${alias ? `<span class="alias-tag">${escape(alias)}</span>` : ''}</span><small>${escape(item.english)}</small></span><span class="suggestion-id">#${item.id}</span></div>`;
        })
        .join('')
    : '<div class="no-match" role="status">未找到匹配道具</div>';
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  updateActive(false);
}

function updateActive(scroll = true) {
  const options = [...list.querySelectorAll('[role=option]')];
  options.forEach((el, i) => el.setAttribute('aria-selected', String(i === activeIndex)));
  const selected = options[activeIndex];
  if (selected) {
    input.setAttribute('aria-activedescendant', selected.id);
    if (scroll) selected.scrollIntoView({ block: 'nearest' });
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

function guess(id) {
  const result = submitGuess(state, id, items);
  if (result.error) {
    message(result.error);
    return;
  }
  state = result.state;
  input.value = '';
  closeSuggestions();
  const feedback = compare(byId.get(id), byId.get(state.targetId));
  const status = roundStatus(state);
  if (status === 'playing' && feedback.adjacent) {
    message('彩蛋：这件道具的 ID 与答案仅差 1', 'hint');
  } else {
    message('');
  }
  finish();
  save();
  render();
  if (status === 'playing') input.focus();
  else $('#result').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function finish() {
  if (roundStatus(state) === 'playing' || state.counted) return;
  stats.played++;
  if (roundStatus(state) === 'won') {
    stats.won++;
    stats.best = stats.best == null ? state.guesses.length : Math.min(stats.best, state.guesses.length);
  }
  state.counted = true;
}

function feedbackCell(value, feedback, heading) {
  const level = typeof feedback === 'string' ? feedback : feedback.level;
  const direction = typeof feedback === 'string' ? '' : feedback.direction;
  const label = { correct: '完全匹配', close: '接近', wrong: '不匹配' }[level];
  const mark = { correct: '✓', close: '≈', wrong: '×' }[level];
  return `<td><div class="feedback ${level}" title="${label}${direction ? (direction === '↑' ? ' · 目标更高' : ' · 目标更低') : ''}"><span class="feedback-label" aria-hidden="true">${escape(heading)}</span><span class="feedback-value-row"><span class="cell-values">${escape(value)}</span><span class="${direction ? 'direction' : 'cell-symbol'}" aria-label="${label}">${direction || mark}</span></span></div></td>`;
}

function feedbackSet(feedback, heading, emptyLabel) {
  if (!feedback.entries.length) return feedbackCell(emptyLabel, feedback.level, heading);
  const hasMore = feedback.level === 'close' && feedback.entries.every((x) => x.level === 'correct');
  const setClass = feedback.level === 'correct' ? ' set-correct' : '';
  return `<td><div class="feedback set-feedback${setClass}"><span class="feedback-label" aria-hidden="true">${escape(heading)}</span><div class="feedback-entries">${feedback.entries
    .map(
      ({ value, level }) =>
        `<span class="feedback-entry ${level}" title="${level === 'correct' ? '答案也有此项' : '答案不含此项'}"><span>${escape(value)}</span><span aria-label="${level === 'correct' ? '匹配' : '不匹配'}">${level === 'correct' ? '✓' : '×'}</span></span>`
    )
    .join('')}</div>${hasMore ? '<span class="set-more">+ 还有其他</span>' : ''}</div></td>`;
}

function render() {
  const status = roundStatus(state);
  const over = status !== 'playing';
  const remaining = MAX_GUESSES - state.guesses.length;

  const counter = $('#attempt-counter');
  counter.className = `attempt-counter${status === 'won' ? ' won' : ''}`;
  counter.innerHTML = over
    ? status === 'won'
      ? `<strong>${state.guesses.length} 次猜中</strong>`
      : '<strong>已揭晓</strong>'
    : `<strong>${remaining}</strong>/${MAX_GUESSES}`;

  $('#health-row').innerHTML = Array.from(
    { length: MAX_GUESSES },
    (_, i) => `<span class="heart${i >= remaining ? ' used' : ''}">${i < remaining ? HEART_FULL : HEART_EMPTY}</span>`
  ).join('');
  $('#health-row').setAttribute('aria-label', `剩余 ${remaining} 次机会`);

  input.disabled = over;
  $('#guess-button').disabled = over;
  $('#give-up').disabled = over;
  $('#restart').disabled = false;
  $('#bottom-actions').hidden = over;
  input.placeholder = over ? '本局已结束' : '搜道具名、俗称或拼音…';
  $('#empty-state').hidden = state.guesses.length > 0 || over;

  const target = byId.get(state.targetId);
  $('#guess-rows').innerHTML = state.guesses
    .map((id, index) => {
      const item = byId.get(id);
      const f = compare(item, target);
      return `<tr class="${index === state.guesses.length - 1 ? 'latest ' : ''}${f.correct ? 'win' : ''}"><td><div class="item-identity">${image(item)}<div><strong>${escape(item.name)}</strong><small class="${f.adjacent ? 'adjacent' : ''}">${f.correct ? '✓ 猜中' : f.adjacent ? 'ID 相邻 · 仅差 1' : `#${index + 1}`}</small></div></div></td>${feedbackCell(`${item.quality} 级`, f.quality, '品质')}${feedbackCell(TYPE_LABELS[item.type], f.type, '类型')}${feedbackSet(f.pools, '道具池', '无常规池')}${feedbackSet(f.tags, '标签', '无标签')}${feedbackSet(f.stats, '改变属性', '无')}${feedbackCell(chargeLabel(item.charge), f.charge, '充能')}${feedbackCell(unlockLabel(item.unlock), f.unlock, '解锁方式')}</tr>`;
    })
    .join('');

  $('#result').hidden = !over;
  if (over) renderResult(target, status);

  $('#stat-played').textContent = stats.played;
  $('#stat-rate').textContent = stats.played ? `${Math.round((stats.won / stats.played) * 100)}%` : '—';
  $('#stat-best').textContent = stats.best ?? '—';
  if (!storageOK) {
    $('#save-note').textContent = '浏览器无法保存进度';
    $('#save-note').hidden = false;
  }
}

function renderResult(item, status) {
  const section = $('#result');
  section.className = `result${status === 'lost' ? ' lost' : ''}`;
  const poolsText = item.pools.length ? item.pools.join(' / ') : '无常规池';
  const tagsText = item.tags.length ? item.tags.join(' / ') : '无标签';
  const statsText = item.stats?.length ? item.stats.join(' / ') : '无属性改变';
  section.innerHTML = `
    <div class="result-top">
      <div class="result-icon">${image(item)}</div>
      <div>
        <h2>${status === 'won' ? `${state.guesses.length} 次猜中` : '答案揭晓'}</h2>
        <p class="result-name">${escape(item.name)}<span class="result-english">${escape(item.english)} · #${item.id}</span></p>
      </div>
    </div>
    ${item.description ? `<p class="result-description">${escape(item.description)}</p>` : ''}
    <div class="result-properties">
      <span>品质 ${item.quality}</span>
      <span>${TYPE_LABELS[item.type]}</span>
      <span>${escape(poolsText)}</span>
      <span>${escape(tagsText)}</span>
      <span>${escape(statsText)}</span>
      <span>${escape(chargeLabel(item.charge))}</span>
      <span>${escape(unlockLabel(item.unlock))}</span>
    </div>
    <div class="result-actions">
      <button id="play-again" class="primary-button" type="button">↻ 再撒一把</button>
      <button id="share-result" class="secondary-button" type="button">复制战绩</button>
      <a class="secondary-button" href="https://isaac.huijiwiki.com/wiki/C${item.id}" target="_blank" rel="noopener noreferrer">Wiki ↗</a>
    </div>`;
  $('#play-again').addEventListener('click', newRound);
  $('#share-result').addEventListener('click', share);
}

async function share() {
  const target = byId.get(state.targetId);
  const square = { correct: '🟩', close: '🟨', wrong: '⬜' };
  const text = `撒一把 ${roundStatus(state) === 'won' ? state.guesses.length : 'X'}/${MAX_GUESSES}\n${state.guesses
    .map((id) => {
      const f = compare(byId.get(id), target);
      return [f.quality.level, f.type, f.pools.level, f.tags.level, f.stats.level, f.charge.level, f.unlock]
        .map((x) => square[x])
        .join('');
    })
    .join('\n')}`;
  try {
    await navigator.clipboard.writeText(text);
    const btn = $('#share-result');
    btn.textContent = '已复制 ✓';
    setTimeout(() => { if (btn.isConnected) btn.textContent = '复制战绩'; }, 2000);
  } catch {
    openModal(`<h2>复制战绩</h2><textarea class="share-textarea" aria-label="战绩文本" readonly>${escape(text)}</textarea>`);
    $('#modal textarea').select();
  }
}

function openModal(content) {
  closeSuggestions();
  $('#modal-content').innerHTML = content;
  if (!modal.open) modal.showModal();
}

function confirmAction(title, body, label, action) {
  openModal(`<h2>${title}</h2><p>${body}</p><div class="dialog-actions"><button class="text-button" id="cancel-action" type="button">取消</button><button class="primary-button" id="confirm-action" type="button">${label}</button></div>`);
  $('#cancel-action').onclick = () => modal.close();
  $('#confirm-action').onclick = () => { modal.close(); action(); };
}

$('#modal-close').onclick = () => modal.close();
modal.addEventListener('click', (event) => {
  if (event.target === modal) {
    const r = modal.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) modal.close();
  }
});

$('#rules-button').onclick = () =>
  openModal(`
    <h2>玩法规则</h2>
    <p>8 次机会猜出随机道具，猜中道具本身即获胜。</p>
    <div class="rules-grid">
      <div class="rule-row"><strong>品质</strong><span>相同为绿，差 1 为黄；↑↓ 指向目标。</span></div>
      <div class="rule-row"><strong>类型</strong><span>主动、被动、跟班；跟班与被动互为黄色。</span></div>
      <div class="rule-row"><strong>池与标签</strong><span>逐项标 ✓ / ×；全中且目标另有他项时标「+ 还有其他」。普通模式池。</span></div>
      <div class="rule-row"><strong>改变属性</strong><span>含主动、条件与随机改变；逐项标 ✓ / ×。</span></div>
      <div class="rule-row"><strong>充能</strong><span>同机制比较：格数差 1 或计时差 ≤1 秒为黄，特殊机制只比类别。</span></div>
      <div class="rule-row"><strong>解锁</strong><span>无需解锁、表/里角色、其他条件；同角色表里不同为黄。</span></div>
      <div class="rule-row"><strong>ID 彩蛋</strong><span>与答案 ID 相差 1 时触发提示。</span></div>
    </div>
    <p class="shortcut-note">快捷键：/ 聚焦搜索 · ↑↓ 切换候选 · Enter 提交 · Esc 关闭</p>
  `);

$('#about-button').onclick = () =>
  openModal(`
    <h2>数据来源</h2>
    <p>题库收录 ${data?.items.length ?? '—'} 件图鉴道具，基于 ${escape(data?.gameVersion ?? '忏悔+')} 原版配置。</p>
    <ul>
      <li>原版游戏配置：品质、类型、普通模式道具池、19 类主题标签、充能与成就。</li>
      <li><a target="_blank" rel="noopener noreferrer" href="https://github.com/reiassezbeau/isaac-completion-tracker">Isaac Completion Tracker</a>：解锁角色条件。</li>
      <li><a target="_blank" rel="noopener noreferrer" href="https://github.com/wofsauge/External-Item-Descriptions">External Item Descriptions</a>：中文名与效果说明。</li>
      <li><a target="_blank" rel="noopener noreferrer" href="https://github.com/Swashua/Bindings-of-Isaac-Cheat-Sheet">Bindings of Isaac Cheat Sheet</a>：道具图标。</li>
      <li><a target="_blank" rel="noopener noreferrer" href="https://github.com/shnlfriberg/csgofriberg">弗一把</a>：玩法灵感。</li>
    </ul>
  `);

$('#give-up').onclick = () =>
  confirmAction('揭晓答案？', '本局将结束并计入未猜中。', '揭晓', () => {
    state.revealed = true;
    input.value = '';
    closeSuggestions();
    message('');
    finish();
    save();
    render();
    $('#result').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });

$('#restart').onclick = () => {
  if (roundStatus(state) === 'playing' && state.guesses.length) {
    confirmAction('换一局？', '当前进度将清空，不计入战绩。', '换一局', newRound);
  } else {
    newRound();
  }
};

input.addEventListener('input', () => {
  if (!composing) {
    message('');
    showMatches();
  }
});
input.addEventListener('compositionstart', () => { composing = true; });
input.addEventListener('compositionend', () => { composing = false; showMatches(); });
input.addEventListener('focus', () => { if (items && input.value.trim()) showMatches(); });
input.addEventListener('keydown', (event) => {
  if (event.isComposing || composing || event.keyCode === 229) return;
  if (event.key === 'Escape') { closeSuggestions(); return; }
  if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault();
    if (list.hidden) showMatches();
    else if (matches.length) {
      activeIndex = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      updateActive();
    }
  }
});

$('#guess-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (composing || !items || roundStatus(state) !== 'playing') return;
  const candidates = searchItems(items, input.value, state.guesses);
  if (!candidates.length) {
    message('未找到匹配道具');
    return;
  }
  guess(candidates[list.hidden ? 0 : activeIndex]?.id ?? candidates[0].id);
});

list.addEventListener('pointerdown', (event) => {
  const option = event.target.closest('[data-id]');
  if (option) {
    event.preventDefault();
    guess(Number(option.dataset.id));
  }
});

document.addEventListener('click', (event) => {
  if (!event.target.closest('#guess-form')) closeSuggestions();
});

document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !modal.open && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName) && !input.disabled) {
    event.preventDefault();
    input.focus();
  }
});

async function init() {
  try {
    const response = await fetch(new URL('./data/items.json', import.meta.url));
    if (!response.ok) throw new Error('题库读取失败');
    data = await response.json();
    items = data.items.map((item) => ({ ...item, image: new URL(item.image.replace(/^\/+/, ''), import.meta.url).href }));
    byId = new Map(items.map((x) => [x.id, x]));
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (stored) {
        state = restoreRound(JSON.stringify(stored.round), data);
        const s = stored.stats;
        if (
          s &&
          Number.isInteger(s.played) &&
          s.played >= 0 &&
          Number.isInteger(s.won) &&
          s.won >= 0 &&
          s.won <= s.played &&
          (s.best === null || (Number.isInteger(s.best) && s.best >= 1 && s.best <= MAX_GUESSES))
        ) {
          stats = s;
        }
      }
    } catch {}
    $('#dataset-count').textContent = `${items.length} 件`;
    $('.version-pill').title = data.gameVersion;
    $('#hero-item-one').src = byId.get(105).image;
    $('#hero-item-two').src = byId.get(118).image;
    $('#starter-items').innerHTML = [105, 4, 182]
      .map((id) => {
        const item = byId.get(id);
        return `<button class="starter" type="button" data-id="${id}">${image(item)}${escape(item.name)}</button>`;
      })
      .join('');
    $('#starter-items').addEventListener('click', (event) => {
      const el = event.target.closest('[data-id]');
      if (el) guess(Number(el.dataset.id));
    });
    if (!state) newRound();
    else { finish(); save(); render(); }
  } catch (error) {
    $('#empty-state').innerHTML = `<p class="empty-hint">题库加载失败</p><button class="primary-button" type="button" onclick="location.reload()" style="margin-top:16px">重试</button>`;
    message(error.message);
  }
}

init();
