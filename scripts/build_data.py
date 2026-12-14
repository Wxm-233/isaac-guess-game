"""Build the local Repentance+ dataset from preserved game and EID snapshots."""
from collections import Counter
import json
import re
from pathlib import Path
from xml.etree import ElementTree as ET

try:
    from pypinyin import Style as _PinyinStyle, lazy_pinyin as _lazy_pinyin
except ImportError:
    _lazy_pinyin = None
    _PinyinStyle = None

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'data/raw'
VERSION = 'repentance-plus-1.9.7.17-demo-2'
GAME_VERSION = '忏悔+ 1.9.7.17'
POOLS = {'treasure':'宝箱房','shop':'商店','boss':'头目房','devil':'恶魔房','angel':'天使房','secret':'隐藏房','library':'图书馆','shellGame':'贝壳游戏','goldenChest':'金箱子','redChest':'红箱子','beggar':'乞丐','demonBeggar':'恶魔乞丐','curse':'诅咒房','keyMaster':'钥匙大师','batteryBum':'电池乞丐','momsChest':'妈妈的箱子','craneGame':'夹娃娃机','ultraSecret':'究极隐藏房','bombBum':'炸弹乞丐','planetarium':'星象房','oldChest':'旧箱子','babyShop':'宝宝商店','woodenChest':'木箱子','rottenBeggar':'腐烂乞丐'}
TAGS = {'guppy':'嗝屁猫','book':'书本','mom':'妈妈','mushroom':'蘑菇','syringe':'针筒','fly':'苍蝇','baby':'宝宝','angel':'天使','devil':'恶魔','bob':'鲍勃','spider':'蜘蛛','poop':'便便','food':'食物','tech':'科技','battery':'电池','dead':'死亡','stars':'星星','quest':'任务', 'offensive':'攻击性'}
ALIASES = {int(i): aliases for i, aliases in json.loads((ROOT/'data/aliases.json').read_text(encoding='utf-8')).items()}
SYLLABLES = set(
    'a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu '
    'ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo '
    'da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo '
    'e ei en eng er fa fan fang fei fen feng fo fou fu '
    'ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo '
    'ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo '
    'ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun '
    'ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo '
    'la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lue lun luo lv lve lü lüe '
    'ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu '
    'na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nue nun nuo nv nve nü nüe '
    'o ou pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu '
    'qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun '
    'ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo '
    'sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo '
    'ta tai tan tang tao te tei teng ti tian tiao tie ting tong tou tu tuan tui tun tuo '
    'wa wai wan wang wei wen weng wo wu xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun '
    'ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun '
    'za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo'
    .split()
)
EXTRA_CHAR_PINYIN = {
    '于':'yu', '价':'jia', '半':'ban', '尿':'niao', '岩':'yan', '序':'xu',
    '开':'kai', '打':'da', '敌':'di', '棘':'ji', '炭':'tan', '皇':'huang',
    '第':'di', '翅':'chi', '膀':'bang', '荆':'jing', '部':'bu', '降':'jiang',
}
PHRASE_PINYIN_OVERRIDES = {
    '重开': 'chong kai',
}
CORE6_STATS = ['攻击力', '射速', '移速', '射程', '弹速', '幸运']
CORE4_STATS = ['攻击力', '射速', '移速', '射程']
STAT_ORDER = [
    '攻击力', '射速', '移速', '射程', '弹速', '幸运',
    '心之容器', '体型', '恶魔/天使房开启率', '天使房转换率', '星象房生成率',
]
# Audited additions for room-chance items, body-size items, heart-container converters,
# and active / conditional / random stat-modifying items without standard ↑/↓ EID icons.
STAT_ADDITIONS = {
    12: ['体型'], 71: ['体型'], 302: ['体型'], 340: ['体型'],
    438: ['体型'], 598: ['体型'], 625: ['体型'], 688: ['体型'],
    34: ['恶魔/天使房开启率'], 51: ['恶魔/天使房开启率'], 78: ['恶魔/天使房开启率'],
    215: ['恶魔/天使房开启率'], 260: ['恶魔/天使房开启率'],
    601: ['恶魔/天使房开启率', '天使房转换率'],
    669: ['恶魔/天使房开启率', '星象房生成率'],
    238: ['天使房转换率'], 239: ['天使房转换率'], 499: ['天使房转换率'], 584: ['天使房转换率'],
    158: ['星象房生成率'], 194: ['星象房生成率'],
    81: ['心之容器'], 133: ['心之容器'], 230: ['心之容器'], 296: ['心之容器'],
    487: ['心之容器'], 501: ['心之容器'], 549: ['心之容器'], 642: ['心之容器'], 676: ['心之容器'],
    130: ['移速'], 181: ['移速'], 155: ['攻击力'], 186: ['射速'], 233: ['射程'],
    436: ['射速'], 493: ['攻击力'], 497: ['移速', '射速', '攻击力'],
    594: ['移速'], 597: ['射速'], 705: ['移速'],
    240: CORE6_STATS + ['心之容器'],
    304: CORE4_STATS, 406: CORE4_STATS, 644: CORE4_STATS,
    477: CORE6_STATS, 481: CORE6_STATS, 664: CORE6_STATS + ['心之容器'],
    671: CORE6_STATS, 686: CORE6_STATS,
}
CHARACTERS = {
    'Isaac': ('isaac', '以撒'), 'Magdalene': ('magdalene', '抹大拉'),
    'Cain': ('cain', '该隐'), 'Judas': ('judas', '犹大'), '???': ('blue_baby', '???'),
    'Eve': ('eve', '夏娃'), 'Samson': ('samson', '参孙'), 'Azazel': ('azazel', '阿撒泻勒'),
    'Lazarus': ('lazarus', '拉撒路'), 'Eden': ('eden', '伊甸'),
    'The Lost': ('lost', '游魂'), 'Lost': ('lost', '游魂'),
    'Lilith': ('lilith', '莉莉丝'), 'Keeper': ('keeper', '店主'),
    'Apollyon': ('apollyon', '亚玻伦'), 'Bethany': ('bethany', '伯大尼'),
    'The Forgotten': ('forgotten', '遗骸'), 'Forgotten': ('forgotten', '遗骸'),
    'Jacob and Esau': ('jacob', '雅各与以扫'), 'Jacob': ('jacob', '雅各'),
}

def unlock_info(achievement, achievements):
    if not achievement:
        return {'kind': 'none', 'achievement': None}
    # Use the full condition, not the upstream character heuristic: it mistakes
    # "every character" for Eve. Boss names and generic "Isaac" are not requirements.
    condition = achievements[achievement]['unlock']['text']
    match = re.search(r'\bas (.+)$', condition)
    if not match or match[1].startswith('every character'):
        return {'kind': 'other', 'achievement': achievement}
    character = match[1]
    tainted = character.startswith('Tainted ')
    if tainted: character = character.removeprefix('Tainted ')
    if character not in CHARACTERS:
        raise ValueError(f'Unknown unlock character for achievement {achievement}: {character}')
    family, name = CHARACTERS[character]
    return {'kind': 'character', 'character': family, 'name': name,
            'tainted': tainted, 'achievement': achievement}

def names():
    text = (RAW / 'names_zh.lua').read_text(encoding='utf-8')
    return {int(i):(zh,en.strip()) for i,zh,en in re.findall(r'\[C_ID \.\. (\d+)\] = "([^"]*)",\s*--([^\n]*)',text)}

def raw_descriptions():
    result = {}
    sections = [
        ('descriptions_base_zh.lua', 'EID.descriptions[languageCode].collectibles={'),
        ('descriptions_zh.lua', 'local repCollectibles={'),
        ('descriptions_repplus_zh.lua', 'local collectibles = {'),
    ]
    for filename, marker in sections:
        text = (RAW / filename).read_text(encoding='utf-8')
        # Collectibles are the first section. Other sections also use numeric IDs.
        text = text.split(marker,1)[1].split('\n}',1)[0]
        entries = re.findall(r'\{\s*"(\d+)",\s*"[^"\n]*",\s*"((?:\\.|[^"\\])*)"\s*\}',text)
        if not entries: raise ValueError(f'No collectible descriptions found in {filename}')
        for i,desc in entries:
            result[int(i)] = desc
    return result

def clean_description(desc):
    desc = re.sub(r'\{\{Quality([0-4])\}\}', r'品质\1', desc)
    clean = re.sub(r'\{\{.*?\}\}', '', desc).replace('#','；').replace('\\"','"')
    clean = re.sub(r'[ \t]{2,}', ' ', clean)
    clean = re.sub(r'\s*；\s*', '；', clean)
    return re.sub(r'；{2,}', '；', clean).strip(' ；')

def extract_stats(item_id, raw_desc, xml_elem):
    found = set(STAT_ADDITIONS.get(item_id, []))
    if int(xml_elem.get('maxhearts', '0')) != 0:
        found.add('心之容器')
    for clause in raw_desc.split('#'):
        if '↑' not in clause and '↓' not in clause:
            continue
        if '{{Damage}}' in clause and not re.search(r'炸弹|跟班|蜘蛛|苍蝇|受到.*伤害', clause):
            found.add('攻击力')
        if '{{Tears}}' in clause:
            found.add('射速')
        if '{{Speed}}' in clause:
            found.add('移速')
        if '{{Range}}' in clause:
            found.add('射程')
        if '{{Shotspeed}}' in clause:
            found.add('弹速')
        if '{{Luck}}' in clause:
            found.add('幸运')
        if '心之容器' in clause and not re.search(r'无不满的心之容器|空心之容器能|花费心之容器', clause):
            found.add('心之容器')
    return [stat for stat in STAT_ORDER if stat in found]

def _is_cjk(ch):
    return '\u4e00' <= ch <= '\u9fff'

def segment_pinyin(name, pinyin, initials):
    """Align a contiguous pinyin string back to per-character syllables."""
    if not pinyin or not initials or len(name) != len(initials):
        return None
    n = len(name)
    res = []
    def dfs(ni, pi):
        if ni == n:
            return pi == len(pinyin)
        ch, init = name[ni], initials[ni]
        if not _is_cjk(ch):
            if pi < len(pinyin) and pinyin[pi] == ch:
                res.append(ch)
                if dfs(ni + 1, pi + 1):
                    return True
                res.pop()
            return False
        for end in range(min(len(pinyin), pi + 6), pi, -1):
            sub = pinyin[pi:end]
            if sub[0].lower() == init.lower() and sub.lower() in SYLLABLES:
                res.append(sub.lower())
                if dfs(ni + 1, end):
                    return True
                res.pop()
        return False
    return res if dfs(0, 0) else None

def tokens_from_chars(chars_and_syllables):
    tokens = []
    buf = ''
    for ch, sy in chars_and_syllables:
        if _is_cjk(ch):
            if buf:
                tokens.append(buf)
                buf = ''
            tokens.append(sy.lower())
        elif ch.isalnum():
            buf += ch.lower()
        else:
            if buf:
                tokens.append(buf)
                buf = ''
    if buf:
        tokens.append(buf)
    return tokens

def phrase_to_pinyin(text, char_map):
    if text in PHRASE_PINYIN_OVERRIDES:
        return PHRASE_PINYIN_OVERRIDES[text]
    if not any(_is_cjk(ch) for ch in text):
        return ''
    tokens = []
    buf = ''
    for ch in text:
        if _is_cjk(ch):
            if buf:
                tokens.append(buf)
                buf = ''
            sy = char_map.get(ch)
            if not sy and _lazy_pinyin:
                sy = _lazy_pinyin(ch, style=_PinyinStyle.NORMAL)[0]
            if sy:
                tokens.append(sy.lower())
        elif ch.isalnum():
            buf += ch.lower()
        else:
            if buf:
                tokens.append(buf)
                buf = ''
    if buf:
        tokens.append(buf)
    return ' '.join(tokens)

def build():
    ns, raw_ds = names(), raw_descriptions()
    ds = {i: clean_description(d) for i, d in raw_ds.items()}
    pinyin_file = ROOT / 'data/pinyin.json'
    pinyin_raw = json.loads(pinyin_file.read_text(encoding='utf-8')) if pinyin_file.exists() else {}
    char_counts = {}
    segmented = {}
    for sid, entry in pinyin_raw.items():
        i = int(sid)
        if i not in ns:
            continue
        zh = ns[i][0]
        seg = segment_pinyin(zh, entry.get('pinyin', ''), entry.get('initials', ''))
        if seg:
            segmented[i] = seg
            for ch, sy in zip(zh, seg):
                if _is_cjk(ch):
                    char_counts.setdefault(ch, Counter())[sy] += 1
    char_map = {ch: cnt.most_common(1)[0][0] for ch, cnt in char_counts.items()}
    char_map.update(EXTRA_CHAR_PINYIN)

    meta = {int(e.attrib['id']):e.attrib for e in ET.parse(RAW/'items_metadata.xml').getroot() if e.tag=='item'}
    community = {x['game_id']:x for x in json.loads((RAW/'community_items.json').read_text(encoding='utf-8'))}
    achievements = {x['id']:x for x in json.loads((RAW/'achievements.json').read_text(encoding='utf-8'))['achievements']}
    pools = {}
    for pool in ET.parse(RAW/'itempools.xml').getroot():
        name = pool.get('Name')
        if name.startswith('greed'): continue
        if name not in POOLS: raise ValueError(f'Unknown normal-mode item pool: {name}')
        for item in pool:
            if float(item.get('Weight','1')) > 0:
                pools.setdefault(int(item.get('Id')),set()).add(POOLS[pool.get('Name')])
    items=[]
    for e in ET.parse(RAW/'items.xml').getroot():
        if e.tag not in ('active','passive','familiar') or e.get('hidden')=='true': continue
        i=int(e.get('id')); m=meta[i]; zh,en=ns[i]; c=community.get(i,{})
        charge = None
        if e.tag=='active':
            kind=e.get('chargetype','normal'); value=int(e.get('maxcharges','0'))
            charge={'kind':kind,'value':value}
        image = c.get('local_image','').replace('/images/items/','/assets/items/')
        aliases = ALIASES.get(i, [])
        raw_py = pinyin_raw.get(str(i), {})
        if i in segmented:
            toks = tokens_from_chars(zip(zh, segmented[i]))
            item_pinyin = ' '.join(toks) if toks else raw_py.get('pinyin', '')
        else:
            item_pinyin = raw_py.get('pinyin', '')
        item_initials = raw_py.get('initials', '')
        alias_pinyin = [py for a in aliases if (py := phrase_to_pinyin(a, char_map))]
        entry = {
            'id':i,'name':zh,'english':en,'aliases':aliases,'quality':int(m['quality']),
            'type':e.tag,'pools':sorted(pools.get(i,[])),
            'tags':sorted({TAGS[t] for t in m.get('tags','').split() if t in TAGS}),
            'stats':extract_stats(i, raw_ds.get(i,''), e),
            'charge':charge,'unlock':unlock_info(int(e.get('achievement','0')), achievements),
            'image':image,'description':ds.get(i,''),
            'pinyin':item_pinyin,'initials':item_initials,
        }
        if alias_pinyin:
            entry['aliasPinyin'] = alias_pinyin
        items.append(entry)
    assert len(items)==717, len(items)
    assert all(x['name'] and 0<=x['quality']<=4 for x in items)
    missing=[x['id'] for x in items if not x['image'] or not (ROOT/'public'/x['image'].lstrip('/')).exists()]
    if missing: raise ValueError(f'Missing icons: {missing}')
    output={'version':VERSION,'gameVersion':GAME_VERSION,'items':items}
    (ROOT/'public/data').mkdir(exist_ok=True)
    (ROOT/'public/data/items.json').write_text(json.dumps(output,ensure_ascii=False,separators=(',',':'))+'\n', encoding='utf-8')
    print(f'Built {len(items)} items, {sum(bool(x["description"]) for x in items)} Chinese descriptions, {sum(bool(x.get("aliasPinyin")) for x in items)} items with alias pinyin.')

if __name__=='__main__': build()
