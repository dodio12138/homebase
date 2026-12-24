/* Homebase v4 —— 可视化编辑的新标签页：整页是一棵模块树 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BM = chrome.bookmarks;
/* 书签栏的 id。Chrome 不保证是 '1'，而且登录账号后可能同时有账号和本机两套书签栏（每套各有自己的 id），
   启动时按 folderType 找（findBars）；找不到（旧版 Chrome）就用 '1' */
let BARS = ['1'];
async function findBars() {
  const kids = await BM.getChildren('0').catch(() => []);
  const bars = (kids || []).filter(k => k.folderType === 'bookmarks-bar');
  if (!bars.length) return;
  const n = new Map(); for (const b of bars) n.set(b.id, (await BM.getChildren(b.id).catch(() => [])).length);
  BARS = bars.sort((a, b) => !!n.get(b.id) - !!n.get(a.id) || !!b.syncing - !!a.syncing).map(b => b.id); // 有内容的、跟随账号的在前：新建书签放进第一个
}
const barsReady = findBars().catch(() => {}); // 和读存储同时进行，不拖慢打开
const barKids = async () => [].concat(...await Promise.all(BARS.map(id => BM.getChildren(id).catch(() => []))));
const { uid, clone } = HBTree; // 模块树的纯函数在 core/tree.js
/* 界面语言：i18n.js 先决定好 HB_LANG / HB_I18N */
const LANG = window.HB_LANG || 'zh';
const LOCALE = LANG === 'en' ? 'en-US' : 'zh-CN';
const i18n = (s) => (window.HB_I18N && window.HB_I18N[s]) || s;
const i18nf = (s, ...a) => i18n(s).replace(/\{(\d)\}/g, (_, i) => a[i]);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e[k] = v;
  }
  kids.flat().forEach(k => k != null && e.append(k));
  return e;
};

/* ================= 常量 ================= */
const ENGINES = {
  google: ['Google', 'https://www.google.com/search?q=%s'],
  bing: ['Bing', 'https://www.bing.com/search?q=%s'],
  baidu: [i18n('百度'), 'https://www.baidu.com/s?wd=%s'],
  ddg: ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'],
  perplexity: ['Perplexity', 'https://www.perplexity.ai/search?q=%s'],
  custom: [i18n('自定义'), ''],
};
const FONTS = {
  system: [i18n('系统'), '-apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif'],
  serif: [i18n('宋体 / 衬线'), '"Songti SC","Noto Serif SC","Source Han Serif SC",Georgia,serif'],
  kai: [i18n('楷体'), '"Kaiti SC","STKaiti","KaiTi",serif'],
  round: [i18n('圆体'), '"Yuanti SC","PingFang SC",sans-serif'],
  mono: [i18n('等宽'), '"SF Mono",Menlo,Consolas,monospace'],
};
const DEFAULT_LINKS = [
  { title: 'YouTube', url: 'https://www.youtube.com/' },
  { title: 'Wikipedia', url: 'https://www.wikipedia.org/' },
  { title: 'GitHub', url: 'https://github.com/' },
  { title: 'Gmail', url: 'https://mail.google.com/' },
  { title: 'Reddit', url: 'https://www.reddit.com/' },
];
/* 可以单独改颜色的部件（CSS 变量 → 名称；fb = 没设置时沿用哪个变量） */
const CV = {
  '--fg': [i18n('文字'), null], '--muted': [i18n('次要文字'), null], '--card': [i18n('卡片 / 面板底色'), null], '--line': [i18n('边框'), null], '--hover': [i18n('悬停高亮'), null],
  '--tile': [i18n('图标底色'), '--card'], '--tile-fg': [i18n('图标名称'), '--fg'], '--title-fg': [i18n('模块标题'), '--muted'],
  '--search-bg': [i18n('搜索框底色'), '--card'], '--search-line': [i18n('搜索框边框'), '--line'], '--search-fg': [i18n('搜索框文字'), '--fg'],
  '--clock-fg': [i18n('时间'), '--fg'],
  '--topbar-bg': [i18n('顶栏底色'), null], '--topbar-fg': [i18n('顶栏文字 / 图标'), '--fg'], '--bm-bg': [i18n('书签按钮底色'), null], '--bm-fg': [i18n('书签按钮文字'), '--fg'], '--folder-fg': [i18n('文件夹图标'), '--muted'],
  '--menu-bg': [i18n('菜单底色'), '--card'], '--menu-fg': [i18n('菜单文字'), '--fg'],
  '--chip-bg': [i18n('文件夹按钮底色'), '--card'], '--chip-fg': [i18n('文件夹按钮文字'), '--fg'], '--chip-line': [i18n('文件夹按钮边框'), '--line'], '--panel-bg': [i18n('展开面板底色'), '--card'],
  '--fab-bg': [i18n('编辑按钮底色'), '--card'], '--fab-fg': [i18n('编辑按钮图标'), '--muted'],
};
const CV_GROUPS = [
  [i18n('基础'), ['--fg', '--muted', '--card', '--line', '--hover']],
  [i18n('网站图标'), ['--tile', '--tile-fg', '--title-fg']],
  [i18n('搜索框'), ['--search-bg', '--search-line', '--search-fg']],
  [i18n('时钟'), ['--clock-fg']],
  [i18n('顶栏与书签栏'), ['--topbar-bg', '--topbar-fg', '--bm-bg', '--bm-fg', '--folder-fg']],
  [i18n('下拉菜单 / 应用面板'), ['--menu-bg', '--menu-fg']],
  [i18n('书签文件夹模块'), ['--chip-bg', '--chip-fg', '--chip-line', '--panel-bg']],
  [i18n('编辑按钮'), ['--fab-bg', '--fab-fg']],
];
const BLOCK_CV = {
  clock: ['--clock-fg', '--muted'], search: ['--search-bg', '--search-line', '--search-fg'],
  shortcuts: ['--tile', '--tile-fg', '--title-fg', '--hover'], folders: ['--chip-bg', '--chip-fg', '--chip-line', '--panel-bg', '--fg'],
  note: ['--fg', '--muted'], logo: [], text: [],
  weather: ['--fg', '--muted', '--line'], todo: ['--fg', '--muted', '--hover', '--line'], countdown: ['--fg', '--muted'], bmcards: ['--card', '--line', '--fg', '--muted', '--hover'],
};
function toHex(v) {
  v = (v || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + [...v.slice(1)].map(c => c + c).join('').toLowerCase();
  const m = v.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map(x => +x.trim());
    const a = p.length > 3 ? p[3] : 1;
    // 半透明颜色（如悬停高亮）按页面底色混合后显示，取色器里看到的就是实际效果
    const base = a < 1 ? (toHex(getComputedStyle(document.documentElement).getPropertyValue('--base')) || '#ffffff') : null;
    const bc = base ? [1, 3, 5].map(i => parseInt(base.slice(i, i + 2), 16)) : null;
    return '#' + p.slice(0, 3).map((x, i) => Math.round(bc ? x * a + bc[i] * (1 - a) : x).toString(16).padStart(2, '0')).join('');
  }
  return '';
}
function resolveColor(name, scope) {
  let n = name;
  for (let i = 0; i < 4 && n; i++) {
    const v = toHex(getComputedStyle(scope).getPropertyValue(n));
    if (v) return v;
    n = CV[n]?.[1];
  }
  return '#888888';
}
/* 线条图标 */
const ICONS = {
  datamod: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-6"/>',
  widgetmod: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M10 9l-2.5 3 2.5 3M14 9l2.5 3-2.5 3"/>',
  grip: '<circle cx="9" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.5"/><circle cx="10" cy="17" r="2.5"/>',
  spaces: '<path d="m12 4 8 4-8 4-8-4 8-4z"/><path d="m4 12 8 4 8-4"/><path d="m4 16 8 4 8-4"/>',
  archive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5"/><path d="M5.5 9v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9M10 13h4"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  pencil: '<path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.35-5.65"/><path d="M4 4v4h4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  brush: '<path d="M14.5 4.5 19.5 9.5 11 18l-5-5z"/><path d="M6 13c-2 0-2.5 2-2.5 3.5S2.5 20 2.5 20s4 .5 5.5-1 1.5-3 1-4"/>',
  paste: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3.5h6v1M9 11h6M9 15h4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  fill: '<path d="M17 17 7 7M7 15V7h8"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  layout: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M3.5 9h17M9.5 9v11"/>',
  blocks: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><path d="M16.5 13.5v6M13.5 16.5h6"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.9 1.8-1.8 0-1.4-1.3-1.6-1.3-2.9 0-1 .8-1.8 1.8-1.8h2.2a4 4 0 0 0 4-4c0-3.6-3.8-6.5-8.5-6.5z"/><circle cx="7.5" cy="11" r="1" fill="currentColor"/><circle cx="10" cy="7.3" r="1" fill="currentColor"/><circle cx="14.5" cy="7.3" r="1" fill="currentColor"/>',
  more: '<circle cx="6" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18" cy="12" r="1.3" fill="currentColor"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  note: '<path d="M6 3.5h9l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1-1.5z"/><path d="M14.5 3.5V8H19M8.5 12.5h7M8.5 16h5"/>',
  habitmod: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="m8 12 3 3 5-6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  todo: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 5 9 5 9 8.5s-9 3.5-9 8.5M16.5 3.5c0 5-9 5-9 8.5s9 3.5 9 8.5"/>',
  cards: '<path d="M7 4h10a1.5 1.5 0 0 1 1.5 1.5V20l-6.5-4-6.5 4V5.5A1.5 1.5 0 0 1 7 4z"/>',
  logo: '<path d="M4 18 9 6l5 12M6 14h6M16 9.5h4M16 13.5h4M16 17.5h4"/>',
  text: '<path d="M5 6.5V5h14v1.5M12 5v14M9.5 19h5"/>',
  move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  up: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 7 7v4"/>',
  arrowup: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowdown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  wrap: '<rect x="3.5" y="3.5" width="17" height="17" rx="3" stroke-dasharray="3 2.5"/><rect x="8" y="8" width="8" height="8" rx="1.5"/>',
  unwrap: '<path d="M3.5 8V6.5a3 3 0 0 1 3-3H8M16 3.5h1.5a3 3 0 0 1 3 3V8M20.5 16v1.5a3 3 0 0 1-3 3H16M8 20.5H6.5a3 3 0 0 1-3-3V16"/><rect x="8" y="8" width="8" height="8" rx="1.5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M4 4l16 16M9.9 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.6M6.4 7.3A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5c1.5 0 2.9-.4 4.1-1"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  apps9: '<circle cx="6" cy="6" r="1.6"/><circle cx="12" cy="6" r="1.6"/><circle cx="18" cy="6" r="1.6"/><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/><circle cx="6" cy="18" r="1.6"/><circle cx="12" cy="18" r="1.6"/><circle cx="18" cy="18" r="1.6"/>',
  user: '<circle cx="12" cy="9" r="3.6"/><path d="M5.5 19.5c1.2-3.3 3.6-5 6.5-5s5.3 1.7 6.5 5"/>',
  boxes: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><rect x="6.5" y="7" width="5" height="10" rx="1.2"/><rect x="13.5" y="7" width="4" height="4" rx="1.2"/><rect x="13.5" y="13" width="4" height="4" rx="1.2"/>',
  bookmark: '<path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h10"/>',
  chevl: '<path d="m15 6-6 6 6 6"/>',
  chevr: '<path d="m9 6 6 6-6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>',
  calmod: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.2" fill="currentColor" stroke="none"/>',
  rssmod: '<path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14"/><circle cx="6" cy="18" r="1.6" fill="currentColor" stroke="none"/>',
  quotemod: '<path d="M10 7H6.5A1.5 1.5 0 0 0 5 8.5V12h5V7zM10 12v1a5 5 0 0 1-5 5M19 7h-3.5A1.5 1.5 0 0 0 14 8.5V12h5V7zM19 12v1a5 5 0 0 1-5 5"/>',
  worldmod: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5s1.1-5.9 3.6-8.5z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  shelf: '<path d="M4 13.5 6.5 5h11l2.5 8.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 13.5h4.5a3.5 3.5 0 0 0 7 0H20"/>',
  readmod: '<path d="M3.5 5.5c2.8-.9 5.6-.6 8.5 1 2.9-1.6 5.7-1.9 8.5-1v12.5c-2.8-.9-5.6-.6-8.5 1-2.9-1.6-5.7-1.9-8.5-1z"/><path d="M12 6.5v12.5"/>',
  projmod: '<rect x="4" y="4.5" width="16" height="15" rx="2.5"/><path d="m7.5 10 1.6 1.6 3-3M7.5 15.5h9M14.5 10h2"/>',
  timermod: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 3.5h5"/>',
  tabsmod: '<path d="M3.5 9V6.5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2V9"/><rect x="3.5" y="9" width="17" height="11" rx="2.5"/><path d="M11.5 6.5h4a2 2 0 0 1 2 2V9"/>',
  star: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7.9-5.6-4-3.9 5.6-.8z"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
};
const ico = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
/* 同一个图标只解析一次，之后复制节点：结构树每行有好几个图标，100 个模块时重画侧栏明显变快（HB-019） */
const ICO_TPL = new Map();
function icoNode(n) { let t = ICO_TPL.get(n); if (!t) { t = document.createElement('template'); t.innerHTML = ico(n); ICO_TPL.set(n, t); } return t.content.firstChild.cloneNode(true); }
const icoEl = (n, cls = '') => el('span', { className: cls }, icoNode(n));
const TYPE_ICON = { habit: 'habitmod', clock: 'clock', search: 'search', shortcuts: 'grid', folders: 'folder', note: 'note', weather: 'sun', todo: 'todo', countdown: 'hourglass', bmcards: 'cards', logo: 'logo', text: 'text', box: 'boxes', bmbar: 'bookmark', link: 'link', apps: 'apps9', avatar: 'user', calendar: 'calmod', rss: 'rssmod', quote: 'quotemod', worldclock: 'worldmod', focus: 'target', tabs: 'tabsmod', shelf: 'shelf', widget: 'widgetmod', data: 'datamod', reading: 'readmod', project: 'projmod', timer: 'timermod' };
const typeIco = (k) => icoEl(TYPE_ICON[k] || 'blocks', 'ti');
const SWATCHES = ['#3a6df0', '#0f9d58', '#e8710a', '#d93025', '#9334e6', '#00897b', '#1f1f1f'];

const DEFAULT_PAGE = {
  mode: 'tint', tint: '#199da9', accent: '#199da9', v23: true, colors: {}, sync: true, iconSrc: 'site', linkTarget: 'new', searchTarget: 'same', font: 'system', radius: 14, glass: false, lang: 'auto', narrow: 720, css: '', cssOff: false, nosel: false, ctxMenu: true, bgMenu: 'browser',
  bgType: 'theme', bgColor: '#e9e4da', bgColor2: '#c9d6ff', bgAngle: 135, dim: 0, blur: 0, bgFx: 'none',
  hideFab: false, title: i18n('新标签页'),
};
const PERSON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="9" r="3.6"/><path d="M5.5 19.5c1.2-3.3 3.6-5 6.5-5s5.3 1.7 6.5 5"/></svg>';
const avatarSrc = (n) => !n ? '' : n.avatarType === 'custom' ? avatarImage : n.avatarType === 'url' ? (n.avatarUrl || '').trim() : '';
const avatarFace = (n) => { const l = (n?.letter || '').trim().slice(0, 1); return l ? el('span', { textContent: l }) : el('span', { className: 'person', innerHTML: PERSON_SVG }); };
const firstAvatar = () => { let a = null; walk(root, n => { if (!a && n.type === 'avatar') a = n; }); return a; };
const GP = 'https://www.gstatic.com/images/branding/product/2x/';
/* Google 应用：用官方图标（这些网站自己的 /favicon.ico 有的返回网页、有的 404，文档/表格/幻灯片还都是同一个图标） */
const GOOGLE_APPS = [
  [i18n('账号'), 'https://myaccount.google.com/', 'avatar'], [i18n('搜索'), 'https://www.google.com/', GP + 'googleg_48dp.png'], [i18n('地图'), 'https://maps.google.com/', GP + 'maps_48dp.png'],
  ['YouTube', 'https://www.youtube.com/', GP + 'youtube_48dp.png'], ['Gemini', 'https://gemini.google.com/', GP + 'gemini_48dp.png'], ['Gmail', 'https://mail.google.com/mail/', GP + 'gmail_2020q4_48dp.png'],
  [i18n('云端硬盘'), 'https://drive.google.com/', GP + 'drive_2020q4_48dp.png'], [i18n('日历'), 'https://calendar.google.com/', 'calendar'], [i18n('相册'), 'https://photos.google.com/', GP + 'photos_48dp.png'],
  [i18n('文档'), 'https://docs.google.com/document/', GP + 'docs_2020q4_48dp.png'], [i18n('表格'), 'https://docs.google.com/spreadsheets/', GP + 'sheets_2020q4_48dp.png'], [i18n('幻灯片'), 'https://docs.google.com/presentation/', GP + 'slides_2020q4_48dp.png'],
  [i18n('翻译'), 'https://translate.google.com/', GP + 'translate_48dp.png'], ['Meet', 'https://meet.google.com/', GP + 'meet_2020q4_48dp.png'], ['Keep', 'https://keep.google.com/', GP + 'keep_2020q4_48dp.png'],
  [i18n('新闻'), 'https://news.google.com/', GP + 'google_news_48dp.png'], ['Play', 'https://play.google.com/', GP + 'play_prism_48dp.png'], [i18n('地球'), 'https://earth.google.com/', GP + 'earth_48dp.png'],
];
function appIcon(n, u, ic) {
  const src = ic === 'avatar' ? (avatarSrc(firstAvatar()) || GP + 'avatar_square_blue_48dp.png')
    : ic === 'calendar' ? `https://ssl.gstatic.com/calendar/images/dynamiclogo_2020q4/calendar_${new Date().getDate()}_2x.png` : ic;
  const backup = ic === 'avatar' ? GP + 'avatar_square_blue_48dp.png' : ic === 'calendar' ? GP + 'calendar_2020q4_48dp.png' : '';
  const img = el('img', { src, alt: '', referrerPolicy: 'no-referrer', className: ic === 'avatar' ? 'round' : '' });
  img.onerror = () => { if (backup && img.src !== backup) img.src = backup; else img.replaceWith(smartIcon(u, 64, () => letterBadge(n, u, 'lb big'))); };
  return img;
}

/* 每种模块的默认值和可调项
   v4：页面是一棵模块树。容器（box）里放子模块，容器用 flex / grid 排列子模块；
   每个模块的 lay 里是它在父容器里的定位、尺寸、间距（像网页的 CSS 盒模型）。 */
/* ================= 时钟：数字 / 数码管 / 指针，多种字体、排版、颜色和动画 ================= */
const CLOCK_FONTS = {
  page: ['', i18n('跟随页面')],
  sys: ['system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', i18n('系统（iPhone）')],
  rounded: ['"Hiragino Maru Gothic ProN","Arial Rounded MT Bold","Nunito","Varela Round",system-ui,sans-serif', i18n('圆体')],
  serif: ['ui-serif,"New York","Iowan Old Style",Georgia,serif', i18n('衬线')],
  didot: ['Didot,"Bodoni 72","Bodoni MT",Georgia,serif', i18n('优雅（高对比）')],
  geo: ['Futura,"Avenir Next","Century Gothic",sans-serif', i18n('几何')],
  narrow: ['"Avenir Next Condensed","DIN Condensed","Arial Narrow",sans-serif-condensed,sans-serif', i18n('窄体')],
  mono: ['ui-monospace,"SF Mono",Menlo,Consolas,monospace', i18n('等宽')],
};
const ALIGN_FIELD = { k: 'align', label: i18n('内容对齐'), t: 'seg', opts: [['left', i18n('左')], ['center', i18n('中')], ['right', i18n('右')]] };
const LAY_DEF = {
  // 在父容器里
  pos: 'flow', anchor: 'tl', x: 0, y: 0, z: 0,
  w: 'auto', h: 'auto', maxW: '', minH: '', span: 12, rspan: 1, grow: 0, self: 'auto',
  m: [0, 0, 0, 0], p: null, center: false, card: false, frost: false, hide: false, stack: false, cls: '', us: 'auto', ctx: 'auto',
  // 作为容器
  disp: 'flex', dir: 'col', wrap: false, justify: 'start', items: 'stretch', gap: 12, cgap: null, cols: 12,
};
/* 新建模块时的布局默认值 */
const TYPE_LAY = {
  note: { span: 6, card: true }, weather: { span: 6, card: true }, todo: { span: 6, card: true }, countdown: { span: 4, card: true },
  calendar: { span: 4, card: true }, rss: { span: 6, card: true }, focus: { span: 12 }, shelf: { span: 6, card: true }, widget: { span: 4, card: true }, data: { span: 4, card: true },
  reading: { span: 6, card: true }, project: { span: 6, card: true }, timer: { span: 4, card: true }, habit: { span: 6, card: true },
  box: { disp: 'flex', dir: 'row', wrap: true, items: 'center', gap: 12, stack: true },
  tabs: { disp: 'flex', dir: 'col', wrap: false, items: 'stretch', gap: 14 },
};
/* 模块注册表（HB-043）：时钟、文字、新闻先搬过去，render / update / dispose 由 HBModules 管；其他模块照旧用 TYPES 和 R */
function defMod(type, spec) { return HBModules.define(type, spec); }
const TYPES = {
  clock: defMod('clock', {
    name: i18n('时钟'), desc: i18n('时间、日期、问候语'),
    def: { align: 'center', size: 64, hour24: true, seconds: false, showDate: true, greeting: true, face: 'digital', layout: 'line', font: 'page', weight: 300, fill: 'solid', c1: '#4facfe', c2: '#a76bff', anim: 'none', small: true, dial: 'ticks' },
    fields: [
      { k: 'face', label: i18n('样式'), t: 'seg', opts: [['digital', i18n('数字')], ['lcd', i18n('数码管')], ['analog', i18n('指针')]] },
      { k: 'layout', label: i18n('排版'), t: 'seg', opts: [['line', i18n('一行')], ['ios', i18n('日期在上')], ['stack', i18n('上下叠放')]], when: b => b.face !== 'analog' },
      { k: 'dial', label: i18n('表盘'), t: 'seg', opts: [['ticks', i18n('刻度')], ['numbers', i18n('数字')], ['minimal', i18n('圆点')]], when: b => b.face === 'analog' },
      { k: 'font', label: i18n('字体'), t: 'select', opts: Object.entries(CLOCK_FONTS).map(([k, v]) => [k, v[1]]), when: b => (b.face || 'digital') === 'digital' },
      { k: 'weight', label: i18n('粗细'), t: 'range', min: 100, max: 900, step: 100, when: b => (b.face || 'digital') === 'digital' },
      { k: 'size', label: i18n('大小'), t: 'range', min: 24, max: 200, unit: 'px' },
      { k: 'fill', label: i18n('颜色'), t: 'seg', opts: [['solid', i18n('默认')], ['accent', i18n('强调色')], ['gradient', i18n('渐变')], ['glass', i18n('玻璃')]], when: b => b.face !== 'analog' },
      { k: 'fill', label: i18n('颜色'), t: 'seg', opts: [['solid', i18n('默认')], ['accent', i18n('强调色')]], when: b => b.face === 'analog' },
      { k: 'c1', label: i18n('渐变从'), t: 'color', when: b => b.fill === 'gradient' && b.face !== 'analog' },
      { k: 'c2', label: i18n('渐变到'), t: 'color', when: b => b.fill === 'gradient' && b.face !== 'analog' },
      { k: 'anim', label: i18n('数字变化'), t: 'seg', opts: [['none', i18n('直接')], ['roll', i18n('滚动')], ['flip', i18n('翻页')]], when: b => (b.face || 'digital') === 'digital' },
      { k: 'hour24', label: i18n('24 小时制'), t: 'toggle' },
      { k: 'seconds', label: i18n('显示秒'), t: 'toggle' },
      { k: 'small', label: i18n('秒和上下午小字'), t: 'toggle', when: b => b.face !== 'analog' && (b.seconds || !b.hour24) },
      { k: 'showDate', label: i18n('显示日期'), t: 'toggle' },
      { k: 'greeting', label: i18n('显示问候'), t: 'toggle' },
    ],
    render: (b) => clockEl(b), update: clockUpdate,
  }),
  search: {
    name: i18n('搜索框'), desc: i18n('搜索或直接输入网址'),
    def: { align: 'center', engine: 'google', custom: '', maxWidth: 600, height: 50, placeholder: i18n('搜索或输入网址'), showEngine: true, engineIcon: true, history: true, histCount: 8, recentCount: 0, suggest: true, suggestSrc: 'auto' },
    fields: [
      { k: 'engine', label: i18n('搜索引擎'), t: 'select', opts: Object.entries(ENGINES).map(([k, v]) => [k, v[0]]) },
      { k: 'custom', label: i18n('搜索网址'), t: 'text', ph: 'https://example.com/?q=%s', when: b => b.engine === 'custom' },
      { k: 'placeholder', label: i18n('提示文字'), t: 'text' },
      { k: 'maxWidth', label: i18n('最大宽度'), t: 'range', min: 240, max: 1000, step: 10, unit: 'px' },
      { k: 'height', label: i18n('高度'), t: 'range', min: 36, max: 72, unit: 'px' },
      { k: 'engineIcon', label: i18n('引擎切换按钮'), t: 'toggle' },
      { k: 'showEngine', label: i18n('右侧显示引擎名'), t: 'toggle' },
      { k: 'suggest', label: i18n('打字联想'), t: 'toggle' },
      { k: 'suggestSrc', label: i18n('联想来源'), t: 'select', opts: [['auto', i18n('跟随搜索引擎')], ['google', 'Google'], ['bing', 'Bing'], ['baidu', i18n('百度')], ['ddg', 'DuckDuckGo']], when: b => b.suggest },
      { k: 'history', label: i18n('搜索历史'), t: 'toggle' },
      { k: 'histCount', label: i18n('最近搜索条数'), t: 'range', min: 0, max: 15, when: b => b.history },
      { k: 'recentCount', label: i18n('最近访问条数'), t: 'range', min: 0, max: 12, when: b => b.history },
      { k: '', label: i18n('读取浏览记录'), t: 'perm', perm: 'history', hint: i18n('显示最近访问的网页和在 Chrome 里搜过的内容，需要你允许读取浏览记录；不允许也能用主页自己记下的搜索历史。'), when: b => b.history && !chrome.history },
    ],
  },
  shortcuts: {
    name: i18n('网站图标'), desc: i18n('快捷方式、书签或最常访问'),
    def: { align: 'center', source: 'list', links: DEFAULT_LINKS, folder: '', title: '', sub: false, limit: 0, iconSize: 52, tileW: 96, cols: 0, style: 'card', names: true,
      smartTags: '', smartHosts: '', smartBm: false, smartSort: 'order' },
    fields: [
      { k: 'source', label: i18n('网站来源'), t: 'select', opts: [['list', i18n('快捷方式')], ['bookmarks', i18n('书签')], ['top', i18n('最常访问')], ['smart', i18n('智能收藏')]] },
      // 智能收藏（HB-030）：按标签、域名从主页的快捷方式（和 Chrome 书签）里自动列出，见 core/links.js
      { k: 'smartTags', label: i18n('标签'), t: 'text', ph: i18n('用逗号隔开，命中任意一个；不填不限'), when: b => b.source === 'smart' },
      { k: 'smartHosts', label: i18n('网站'), t: 'text', ph: i18n('域名，比如 github.com；不填不限'), when: b => b.source === 'smart' },
      { k: 'smartBm', label: i18n('也找 Chrome 书签'), t: 'toggle', when: b => b.source === 'smart' },
      { k: 'smartSort', label: i18n('排序'), t: 'seg', opts: [['order', i18n('原顺序')], ['recent', i18n('最近添加')], ['visits', i18n('最常访问')]], when: b => b.source === 'smart' },
      { k: '', label: i18n('读取浏览记录'), t: 'perm', perm: 'history', hint: i18n('按访问次数排序需要你允许读取浏览记录；不允许就按原来的顺序。'), when: b => b.source === 'smart' && b.smartSort === 'visits' && !chrome.history },
      { k: 'folder', label: i18n('书签文件夹'), t: 'folder', when: b => b.source === 'bookmarks' },
      { k: 'sub', label: i18n('含子文件夹'), t: 'toggle', when: b => b.source === 'bookmarks' },
      { k: '', label: i18n('读取最常访问'), t: 'perm', perm: 'topSites', when: b => b.source === 'top' && !chrome.topSites },
      { k: 'title', label: i18n('标题'), t: 'text', ph: i18n('不填则不显示') },
      { k: 'limit', label: i18n('最多显示'), t: 'range', min: 0, max: 60, unit: i18n('个'), zero: i18n('全部') },
      { k: 'style', label: i18n('图标样式'), t: 'seg', opts: [['card', i18n('方块')], ['circle', i18n('圆形')], ['plain', i18n('无底')]] },
      { k: 'iconSize', label: i18n('图标大小'), t: 'range', min: 28, max: 96, unit: 'px' },
      { k: 'tileW', label: i18n('格子宽度'), t: 'range', min: 56, max: 160, unit: 'px' },
      { k: 'cols', label: i18n('每行个数'), t: 'range', min: 0, max: 12, unit: i18n('个'), zero: i18n('自动') },
      { k: 'names', label: i18n('显示名称'), t: 'toggle' },
    ],
  },
  folders: {
    name: i18n('书签文件夹'), desc: i18n('一排按钮，点开看里面的链接'),
    def: { align: 'center', exclude: '' },
    fields: [
      { k: 'exclude', label: i18n('不显示'), t: 'text', ph: i18n('文件夹名，用逗号隔开') },
    ],
  },
  note: {
    name: i18n('便签'), desc: i18n('随手记，自动保存'),
    def: { align: 'left', title: i18n('便签'), text: '', rows: 6 },
    fields: [
      { k: 'title', label: i18n('标题'), t: 'text' },
      { k: 'rows', label: i18n('高度'), t: 'range', min: 2, max: 30, unit: i18n('行') },
    ],
  },
  weather: {
    name: i18n('天气'), desc: i18n('当前天气和未来几天'),
    def: { align: 'left', city: '', geo: null, days: 4, unit: 'c', detail: true }, // geo：从候选里选定的地方 { lat, lon, name }，没选过是 null
    fields: [
      { k: 'city', label: i18n('城市'), t: 'text', ph: i18n('例如：伦敦、上海、Tokyo') },
      { k: 'days', label: i18n('预报天数'), t: 'range', min: 0, max: 6, unit: i18n(' 天'), zero: i18n('不显示') },
      { k: 'unit', label: i18n('温度单位'), t: 'seg', opts: [['c', '°C'], ['f', '°F']] },
      { k: 'detail', label: i18n('体感 / 湿度 / 风'), t: 'toggle' },
    ],
  },
  todo: {
    name: i18n('待办'), desc: i18n('可以打勾的清单'),
    def: { align: 'left', title: i18n('待办'), items: [], hideDone: false },
    fields: [
      { k: 'title', label: i18n('标题'), t: 'text' },
      { k: 'hideDone', label: i18n('隐藏已完成'), t: 'toggle' },
    ],
  },
  countdown: {
    name: i18n('倒计时'), desc: i18n('距离某天还有几天 / 已经几天'),
    def: { align: 'center', title: i18n('新年'), date: `${new Date().getFullYear() + 1}-01-01`, size: 48 },
    fields: [
      { k: 'title', label: i18n('名称'), t: 'text' },
      { k: 'date', label: i18n('日期'), t: 'date' },
      { k: 'size', label: i18n('数字大小'), t: 'range', min: 20, max: 120, unit: 'px' },
    ],
  },
  bmcards: {
    name: i18n('书签卡片'), desc: i18n('把书签文件夹铺成卡片'),
    def: { align: 'left', folders: [], cols: 3, limit: 8 },
    fields: [
      { k: 'folders', label: i18n('文件夹'), t: 'folders' },
      { k: 'cols', label: i18n('每行卡片'), t: 'range', min: 1, max: 6, unit: i18n(' 张') },
      { k: 'limit', label: i18n('每张显示'), t: 'range', min: 3, max: 30, unit: i18n(' 个') },
    ],
  },
  logo: {
    name: i18n('Google 标志'), desc: i18n('搜索框上方的彩色标志'),
    def: { align: 'center', size: 88, tone: 'color', l1: '#4285F4', l2: '#EA4335', l3: '#FBBC05', l4: '#4285F4', l5: '#34A853', l6: '#EA4335', mono: '' },
    fields: [
      { k: 'size', label: i18n('大小'), t: 'range', min: 32, max: 160, unit: 'px' },
      { k: 'tone', label: i18n('颜色'), t: 'seg', opts: [['color', i18n('彩色')], ['mono', i18n('单色')]] },
      { k: 'mono', label: i18n('单色颜色'), t: 'color', clear: true, when: b => b.tone === 'mono' },
      ...[1, 2, 3, 4, 5, 6].map(i => ({ k: 'l' + i, label: i18nf("字母 {0}（第 {1} 个）", 'Google'[i - 1], i), t: 'color', when: b => b.tone === 'color' })),
    ],
  },
  text: defMod('text', {
    name: i18n('文字'), desc: i18n('一句话、标语或标题'),
    def: { align: 'center', text: i18n('今天也要加油'), size: 20, weight: 400, color: '' },
    fields: [
      { k: 'text', label: i18n('内容'), t: 'textarea' },
      { k: 'size', label: i18n('字号'), t: 'range', min: 12, max: 96, unit: 'px' },
      { k: 'weight', label: i18n('粗细'), t: 'seg', opts: [[300, i18n('细')], [400, i18n('常规')], [600, i18n('粗')]] },
      { k: 'color', label: i18n('颜色'), t: 'color', clear: true },
    ],
    render: (b) => textEl(b),
  }),
  widget: defMod('widget', {
    name: i18n('自定义卡片'), desc: i18n('用 JSON 写一张卡片：文字、数字、进度条、链接，可以用日期和自己的数据计算'),
    def: { align: 'left', spec: widgetDemo() },
    fields: [
      { k: 'spec', label: i18n('卡片内容（JSON）'), t: 'textarea', mono: true, ph: '{ "view": { "text": "…" } }' },
    ],
    render: (b) => widgetEl(b), update: widgetUpdate,
  }),
  data: defMod('data', {
    name: i18n('数据卡'), desc: i18n('读一个网址的 JSON 或文字，用自定义卡片的写法显示；只读、不登录'),
    def: { align: 'left', url: '', as: 'json', refresh: '30', meta: true, spec: dataDemo() },
    fields: [
      { k: 'url', label: i18n('数据地址'), t: 'text', ph: 'https://…' },
      { k: 'as', label: i18n('内容格式'), t: 'seg', opts: [['json', 'JSON'], ['text', i18n('文字')], ['ics', i18n('日程（ICS）')]] },
      { k: 'refresh', label: i18n('多久更新一次'), t: 'select', opts: [['5', i18n('5 分钟')], ['15', i18n('15 分钟')], ['30', i18n('30 分钟')], ['60', i18n('1 小时')], ['180', i18n('3 小时')], ['360', i18n('6 小时')], ['1440', i18n('1 天')]] },
      { k: 'meta', label: i18n('显示更新时间'), t: 'toggle' },
      { k: 'spec', label: i18n('怎么显示（JSON，用 src 读数据）'), t: 'textarea', mono: true, ph: '{ "view": { "text": "{{ src.title }}" } }' },
    ],
    render: (b, ctx) => dataEl(b, ctx), update: dataUpdate, edit: dataEdit,
  }),
  calendar: {
    name: i18n('日历'), desc: i18n('月历，可以标出重要的日子'),
    def: { align: 'left', weekStart: 1, events: '', upcoming: 3 },
    fields: [
      { k: 'weekStart', label: i18n('每周从'), t: 'seg', opts: [[1, i18n('周一')], [0, i18n('周日')]] },
      { k: 'events', label: i18n('标记日子'), t: 'textarea', ph: i18n('一行一个，例如：\n12-25 圣诞节\n2027-02-06 春节') },
      { k: 'upcoming', label: i18n('下方列出'), t: 'range', min: 0, max: 8, unit: i18n(' 个'), zero: i18n('不列出') },
    ],
  },
  rss: defMod('rss', {
    name: i18n('新闻'), desc: i18n('订阅 RSS / Atom 新闻源'),
    def: { align: 'left', title: i18n('新闻'), feeds: 'https://hnrss.org/frontpage', count: 8, meta: true },
    fields: [
      { k: 'title', label: i18n('标题'), t: 'text' },
      { k: 'feeds', label: i18n('RSS 地址'), t: 'textarea', ph: i18n('一行一个 RSS / Atom 地址') },
      { k: 'count', label: i18n('显示条数'), t: 'range', min: 3, max: 30, unit: i18n(' 条') },
      { k: 'meta', label: i18n('来源和时间'), t: 'toggle' },
    ],
    render: (b, ctx) => rssEl(b, ctx),
  }),
  quote: {
    name: i18n('名言'), desc: i18n('每天一句，点一下换一句'),
    def: { align: 'center', source: 'builtin', custom: '', mode: 'daily', size: 18, author: true },
    fields: [
      { k: 'source', label: i18n('句子来源'), t: 'seg', opts: [['builtin', i18n('内置')], ['custom', i18n('自己写')]] },
      { k: 'custom', label: i18n('我的句子'), t: 'textarea', ph: i18n('一行一句，作者用 — 隔开'), when: b => b.source === 'custom' },
      { k: 'mode', label: i18n('更换'), t: 'seg', opts: [['daily', i18n('每天一句')], ['each', i18n('每次打开')]] },
      { k: 'size', label: i18n('字号'), t: 'range', min: 12, max: 40, unit: 'px' },
      { k: 'author', label: i18n('显示作者'), t: 'toggle' },
    ],
  },
  worldclock: {
    name: i18n('世界时钟'), desc: i18n('几个城市的当地时间'),
    def: { align: 'left', zones: i18n('伦敦 = Europe/London\n纽约 = America/New_York\n东京 = Asia/Tokyo'), hour24: true, look: 'row' },
    fields: [
      { k: 'zones', label: i18n('城市 = 时区'), t: 'textarea', ph: i18n('一行一个，例如：\n巴黎 = Europe/Paris') },
      { k: 'hour24', label: i18n('24 小时制'), t: 'toggle' },
      { k: 'look', label: i18n('排列'), t: 'seg', opts: [['row', i18n('横排')], ['list', i18n('列表')]] },
    ],
  },
  shelf: {
    name: i18n('继续工作'), desc: i18n('保存的会话和稍后读'),
    def: { align: 'left', title: i18n('继续工作'), show: 'both', allSpaces: false, hideDone: false, max: 8 },
    fields: [
      { k: 'title', label: i18n('标题'), t: 'text' },
      { k: 'show', label: i18n('显示'), t: 'select', opts: [['both', i18n('会话和稍后读')], ['sessions', i18n('只有会话')], ['later', i18n('只有稍后读')]] },
      { k: 'allSpaces', label: i18n('所有空间的会话'), t: 'toggle', when: b => b.show !== 'later' },
      { k: 'hideDone', label: i18n('隐藏已读'), t: 'toggle', when: b => b.show !== 'sessions' },
      { k: 'max', label: i18n('最多显示'), t: 'range', min: 3, max: 30, unit: i18n(' 条') },
      { k: '', label: i18n('读取标签页'), t: 'perm', perm: 'tabs', hint: i18n('「保存这个窗口」要读这个窗口里各个标签页的网址和标题，需要你允许；不允许也能用稍后读。'), when: b => b.show !== 'later' && !tabsPerm },
    ],
  },
  focus: {
    name: i18n('今日专注'), desc: i18n('今天最重要的一件事'),
    def: { align: 'center', prompt: i18n('今天最重要的一件事是？'), size: 22, focus: null },
    fields: [
      { k: 'prompt', label: i18n('提问'), t: 'text' },
      { k: 'size', label: i18n('字号'), t: 'range', min: 14, max: 48, unit: 'px' },
    ],
  },
  /* 阅读台、项目卡、专注计时（HB-050） */
  reading: defMod('reading', {
    name: i18n('阅读台'), desc: i18n('稍后读里一次只看一篇'),
    def: { align: 'left', title: i18n('阅读台'), order: 'pinned', showNote: true },
    fields: [
      { k: 'title', label: i18n('标题'), t: 'text' },
      { k: 'order', label: i18n('先读哪篇'), t: 'select', opts: [['pinned', i18n('固定的、新加的先读')], ['oldest', i18n('最早加的先读')], ['newest', i18n('最新加的先读')]] },
      { k: 'showNote', label: i18n('显示备注'), t: 'toggle' },
    ],
    render: (b) => readingEl(b),
  }),
  project: defMod('project', {
    name: i18n('项目卡'), desc: i18n('一个项目的下一步、清单和链接'),
    def: { align: 'left', pname: '', status: 'active', next: '', due: '', steps: [], links: [], showLinks: true },
    fields: [
      { k: 'status', label: i18n('状态'), t: 'seg', opts: [['active', i18n('进行中')], ['paused', i18n('已暂停')], ['done', i18n('完成')]] },
      { k: 'due', label: i18n('截止日期'), t: 'date' },
      { k: 'showLinks', label: i18n('显示链接'), t: 'toggle' },
    ],
    render: (b) => projectEl(b),
  }),
  timer: defMod('timer', {
    name: i18n('专注计时'), desc: i18n('专注一段时间，再休息一会儿'),
    def: { align: 'center', work: 25, rest: 5, titleCue: false },
    fields: [
      { k: 'work', label: i18n('专注'), t: 'range', min: 5, max: 90, step: 5, unit: i18n(' 分钟') },
      { k: 'rest', label: i18n('休息'), t: 'range', min: 1, max: 30, unit: i18n(' 分钟') },
      { k: 'titleCue', label: i18n('在标签页标题上显示剩余时间'), t: 'toggle' },
    ],
    render: (b) => timerEl(b), update: timerUpdate, dispose: timerDispose,
  }),
  /* 习惯追踪（HB-052 拆出来的第一项） */
  habit: defMod('habit', {
    name: i18n('习惯追踪'), desc: i18n('每天打卡，看连续了几天'),
    def: { align: 'left', title: i18n('每天'), days: 7, showStreak: true, habits: [], logEnd: '' },
    fields: [
      { k: 'title', label: i18n('标题'), t: 'text' },
      { k: 'days', label: i18n('显示最近'), t: 'seg', opts: [[7, i18n('7 天')], [14, i18n('14 天')], [28, i18n('28 天')]] },
      { k: 'showStreak', label: i18n('显示连续天数'), t: 'toggle' },
    ],
    render: (b) => habitEl(b), update: habitUpdate,
  }),
  tabs: {
    name: i18n('分页'), desc: i18n('几页内容，点标签切换'), container: true,
    def: { name: '', look: 'pill', place: 'top', tabAlign: 'center' },
    fields: [
      { k: 'name', label: i18n('名称'), t: 'text' },
      { k: 'look', label: i18n('标签样式'), t: 'seg', opts: [['pill', i18n('胶囊')], ['line', i18n('下划线')], ['dots', i18n('圆点')]] },
      { k: 'place', label: i18n('标签位置'), t: 'seg', opts: [['top', i18n('上方')], ['bottom', i18n('下方')]] },
      { k: 'tabAlign', label: i18n('标签对齐'), t: 'seg', opts: [['left', i18n('左')], ['center', i18n('中')], ['right', i18n('右')]] },
    ],
  },
  box: {
    name: i18n('容器'), desc: i18n('装其他模块，按行、列或网格排列'), container: true,
    def: { name: '' },
    fields: [{ k: 'name', label: i18n('名称'), t: 'text', ph: i18n('例如：顶栏、侧栏') }],
  },
  bmbar: {
    name: i18n('书签栏'), desc: i18n('书签栏上的文件夹和链接'),
    def: { align: 'left' },
    fields: [],
  },
  link: {
    name: i18n('链接'), desc: i18n('一个文字链接或按钮'),
    def: { align: 'left', text: i18n('链接'), url: 'https://', look: 'text' },
    fields: [
      { k: 'text', label: i18n('文字'), t: 'text' },
      { k: 'url', label: i18n('网址'), t: 'text', ph: 'https://' },
      { k: 'look', label: i18n('样式'), t: 'seg', opts: [['text', i18n('文字')], ['pill', i18n('按钮')], ['icon', i18n('图标 + 文字')]] },
    ],
  },
  apps: {
    name: i18n('应用菜单'), desc: i18n('九宫格按钮，点开是 Google 应用'),
    def: { align: 'left' },
    fields: [],
  },
  avatar: {
    name: i18n('头像'), desc: i18n('圆形头像，点击打开账号页'),
    def: { align: 'left', avatarType: 'letter', avatarUrl: '', letter: '', href: 'https://myaccount.google.com/', size: 32 },
    fields: [
      { k: 'avatarType', label: i18n('头像图片'), t: 'seg', opts: [['url', i18n('图片链接')], ['custom', i18n('自己上传')], ['letter', i18n('文字')]] },
      { k: 'avatarUrl', label: i18n('图片链接'), t: 'text', ph: 'https://…', when: b => b.avatarType === 'url' },
      { k: 'letter', label: i18n('头像文字'), t: 'text', ph: i18n('不填显示人像图标'), when: b => b.avatarType === 'letter' },
      { k: 'href', label: i18n('点击打开'), t: 'text', ph: 'https://' },
      { k: 'size', label: i18n('大小'), t: 'range', min: 20, max: 72, unit: 'px' },
    ],
  },
};
/* ================= 模块树 ================= */
/* 补全默认值；不认识的模块丢掉 */
/* 读取存储时（toV4）收集的修正，见 core/schema.js；平时新建模块不收集 */
let fixLog = null, lastFixes = [];
const onFix = (m, lv) => { if (fixLog) fixLog.push({ m, lv }); };
let normImpl = null;
function norm(n) { return (normImpl ||= HBTree.createNorm({ types: TYPES, layDef: LAY_DEF, typeLay: TYPE_LAY, check: HBSchema, onFix }))(n); }
const mk = (type, extra = {}, lay = {}) => norm({ type, ...extra, lay: { ...(TYPE_LAY[type] || {}), ...lay } });
const box = (name, lay, kids, extra = {}) => norm({ type: 'box', name, ...extra, lay: { ...TYPE_LAY.box, ...lay }, kids });
function walk(n, fn, par = null) { HBTree.walk(n, fn, par); }
function locate(id, from) { return HBTree.locate(from || root, id); }
function findRole(role) { return HBTree.findRole(root, role); }
function contains(a, id) { return HBTree.contains(a, id); }
function reId(n) { return HBTree.reId(n); }
const nodeName = (n) => n.id === 'root' ? i18n('页面') : (i18n(n.name || '') || (n.type === 'link' ? n.text : '') || TYPES[n.type].name);

/* 旧版（v3 及以前）的模块 → 新的节点 */
function fromOld(b) {
  if (!TYPES[b?.type]) return null;
  const { width = 12, mt = 0, boxed = false, ...rest } = b;
  return norm({ ...rest, lay: { ...(TYPE_LAY[b.type] || {}), span: width, m: [mt, 0, 0, 0], card: !!boxed } });
}
function headerBox(tb = {}) {
  const t = { bookmarks: true, gmail: true, images: true, apps: true, avatar: true, avatarType: 'letter', avatarUrl: '', letter: '', ...tb };
  if (t.avatarType === 'google') t.avatarType = 'url';
  const right = [];
  if (t.gmail) right.push(mk('link', { text: 'Gmail', url: 'https://mail.google.com/mail/' }));
  if (t.images) right.push(mk('link', { text: i18n('图片'), url: 'https://www.google.com/imghp' }));
  if (t.apps) right.push(mk('apps'));
  if (t.avatar) right.push(mk('avatar', { avatarType: t.avatarType, avatarUrl: t.avatarUrl || '', letter: t.letter || '' }));
  const kids = [];
  if (t.bookmarks) kids.push(mk('bmbar', {}, { w: 'fill', grow: 1 }));
  kids.push(box(i18n('右侧'), { stack: false, dir: 'row', wrap: false, items: 'center', gap: 4, m: [0, 0, 0, 'auto'] }, right));
  return box(i18n('顶栏'), { stack: false, pos: 'sticky', y: 0, z: 20, dir: 'row', wrap: false, items: 'center', justify: 'start', gap: 16, p: [6, 14, 6, 14], frost: true }, kids, { role: 'header' });
}
function mainBox(kids, o = {}) {
  return box(i18n('主体'), { stack: true, disp: 'grid', cols: 12, gap: o.gap ?? 28, cgap: 20, items: 'start', maxW: o.maxW || '880px', center: true, p: [o.top ?? 50, 24, 90, 24] }, kids, { role: 'main' });
}
const rootBox = (kids) => norm({ id: 'root', type: 'box', name: i18n('页面'), role: 'root', lay: { disp: 'flex', dir: 'col', wrap: false, items: 'stretch', gap: 0, minH: '100vh' }, kids });

/* 布局模板：只替换「主体」里的模块，顶栏保留 */
const P = (type, extra = {}) => fromOld({ type, ...clone(TYPES[type].def), ...extra });
const PRESETS = {
  'Chrome 风格': () => [
    P('logo', { mt: 30 }),
    P('search', { maxWidth: 584, height: 46, showEngine: false, placeholder: i18n('在 Google 中搜索，或输入网址') }),
    P('shortcuts', { style: 'circle', iconSize: 48, tileW: 112, cols: 5, mt: 8 }),
  ],
  '居中经典': () => [P('clock'), P('search'), P('shortcuts'), P('folders')],
  '极简': () => [P('clock', { size: 96, mt: 60 }), P('search', { maxWidth: 520 })],
  '左右分栏': () => [
    P('clock', { width: 6, align: 'left', size: 56 }),
    P('search', { width: 6, align: 'right', mt: 24, maxWidth: 420 }),
    P('shortcuts', { width: 8, align: 'left', boxed: true, title: i18n('快捷方式') }),
    P('note', { width: 4, boxed: true }),
    P('folders', { align: 'left' }),
  ],
  '卡片仪表盘': () => [
    P('text', { text: i18n('你好'), size: 30, weight: 600, align: 'left', width: 8 }),
    P('clock', { width: 4, align: 'right', size: 32, greeting: false }),
    P('search', { maxWidth: 1000 }),
    P('shortcuts', { width: 8, boxed: true, align: 'left', title: i18n('快捷方式'), iconSize: 44, tileW: 84 }),
    P('note', { width: 4, rows: 9, boxed: true }),
    P('folders', { boxed: true, align: 'left' }),
  ],
};
const defaultTree = () => rootBox([headerBox(), mainBox(PRESETS['Chrome 风格']())]);

/* 任何版本的布局 → { page, root } */
const PAGE_ENUMS = {
  mode: ['tint', 'auto', 'light', 'dark'], bgType: ['theme', 'color', 'gradient', 'image'], bgFx: HBBgfx.KINDS, lang: ['auto', 'zh', 'en'], bgMenu: ['browser', 'page'],
  linkTarget: ['new', 'same'], searchTarget: ['same', 'new'], iconSrc: ['local', 'site', 'google'],
};
/* 存储里的 page → 完整、类型正确的 page：先做 v2.3 主题迁移（只换还停在旧默认值的配色），再补默认值、修正类型 */
function pageOf(p) {
  const o = { ...clone(DEFAULT_PAGE), ...HBSchema.migrateTheme(p) };
  if (o.dayNight !== undefined) o.dayNight = HBTheme.cleanRule(o.dayNight, themeCtx()); // 日夜主题规则（HB-023）；没设过的不加
  return HBSchema.coerceFields(o, DEFAULT_PAGE, { enums: { ...PAGE_ENUMS, font: Object.keys(FONTS) }, onFix, where: 'page.' });
}
/* 存储里的布局（v4、v2 的 blocks、第一版）→ v4。读不懂返回 null；太深或其他异常会抛错，由 adoptLayout 处理。
   所有修正记到 lastFixes：类型、ID、危险地址等，见 core/schema.js */
function toV4(L) {
  fixLog = [];
  try { return toV4Inner(L); } finally { lastFixes = fixLog; fixLog = null; }
}
function toV4Inner(L) {
  if (!L || typeof L !== 'object') return null;
  if (L.root) {
    HBSchema.checkDepth(L.root);
    let r = norm(L.root); if (!r) return null;
    if (!r.kids) { onFix(`根节点是 ${r.type}，不是容器：放进新的根容器`, 'save'); if (r.id === 'root') r.id = uid(); r = rootBox([r]); }
    r.id = 'root'; r.role = 'root';
    HBSchema.fixIds(r, uid, onFix);
    return { page: pageOf(L.page), root: r };
  }
  if (!Array.isArray(L.blocks)) return null;
  const p = { ...(L.page && typeof L.page === 'object' ? L.page : {}) };
  const tb = { show: true, ...(p.topbar || {}) };
  const kids = [];
  if (tb.show !== false) kids.push(headerBox(tb));
  const top = Math.max(0, Math.round((p.top ?? 12) * 8.6) - (tb.show !== false ? 52 : 0));
  kids.push(mainBox(L.blocks.map(fromOld).filter(Boolean), { maxW: (p.width || 880) + 'px', gap: p.gap ?? 28, top }));
  delete p.topbar; delete p.width; delete p.top; delete p.gap;
  if (p.netIcons) p.iconSrc = 'google'; delete p.netIcons;
  const r = rootBox(kids); HBSchema.fixIds(r, uid, onFix);
  return { page: pageOf(p), root: r };
}

/* ================= 状态 ================= */
let page = clone(DEFAULT_PAGE);
let root = defaultTree();
let bgImage = '';
let editing = false, selId = null, tab = 'page';
let privacy = HBPrivacy.clean(null); // 隐私 / 演示模式（HB-039）：只存在这台设备，启动时读
let myThemes = [], themePv = null; // 我的主题、正在预览的主题 { theme, errors }（HB-016，见「主题库」一节）
const openFolder = {};

let saveT = null, lastSnap = null, undoStack = [], redoStack = [], savedAt = 0;
const snap = () => JSON.stringify({ page, root });
/* 工作空间（HB-024，见 core/spaces.js）：layout 是当前空间的布局，带上空间 id；spaces 是索引和其他空间的布局。
   spacesStored：存储里是不是已经有索引（全新安装第一次改动时才和布局一起写） */
let spaces = HBSpaces.fresh(), spacesStored = false;
/* 页面上显示的是哪个空间（HB-025）。一般就是 spaces.active；别的标签页刚换了空间、这里还没跟上时不一样，这时这里的改动存回它自己的空间 */
let shown = HBSpaces.DEFAULT_ID;
const layoutObj = () => ({ v: 4, page, root, savedAt, space: shown });
/* 写布局时要不要顺带写索引 */
const spacesWrite = () => spacesStored ? {} : { spaces };
/* 多个标签页 / 设备同时改（HB-004）：最后保存的那一份生效，另一份存进 layoutConflicts（最多 10 份），并提示可以换过去。
   别的标签页或设备写了更新的版本时，如果这里正在编辑或有没保存的改动，先记在 extLocal / extSync，不马上采用：
   这里接着保存时，那一份存成副本；什么都没改就退出编辑时，再采用那一份 */
let extLocal = null, extSync = null;
let pushedAt = 0; // 最后一次推送到同步的 savedAt；savedAt 比它新，说明这里有改动还没推送
/* 版本向量（见 core/sync.js）：syncVV 是这里的布局包含了哪些电脑的第几次推送，syncDev 是这台电脑的随机编号，都只存在本机；
   remoteMeta 是同步里现在的 syncMeta，undefined 表示还没读过 */
let syncVV = {}, syncDev = '', remoteMeta;
const bodyOf = (L) => JSON.stringify({ page: L.page, root: L.root });
const copyOf = () => ({ v: 4, page: clone(page), root: clone(root), savedAt });
function writeLocal(prev = null) {
  const lost = [];
  for (const [ext, reason] of [[extLocal, 'tab'], [extSync, 'sync']]) {
    if (!ext || !(ext.savedAt > savedAt)) continue;
    const b = bodyOf(ext);
    if (b !== prev && b !== snap()) lost.push({ reason, layout: ext }); // 和改动前的这里一样，说明那边其实没改什么
  }
  extLocal = extSync = null;
  savedAt = Math.max(Date.now(), savedAt + 1); // 只增不减：同步来的版本保存时间可能比这台电脑的时钟还晚，之后的改动也要算「更新」（HB-026）
  if (shown !== spaces.active) {
    // 别的标签页刚换了空间，这里还没跟上：这些改动属于原来的空间，存回索引里那个空间，不覆盖现在的布局（HB-025）
    const L = { v: 4, page: clone(page), root: clone(root), savedAt };
    if (!spaces.list.some(x => x.id === shown)) { const r = HBSpaces.add(spaces, { layout: L }); if (r) { spaces = r.spaces; shown = r.id; } } // 那个空间已经删了：存成新的空间
    spaces.data[shown] = L; chrome.storage.local.set({ spaces });
  } else { chrome.storage.local.set({ layout: layoutObj(), ...spacesWrite() }); spacesStored = true; queueSync(); }
  if (lost.length) keepConflicts(lost, 'theirs');
}
async function keepConflicts(list, which) {
  const { layoutConflicts: old } = await chrome.storage.local.get('layoutConflicts');
  const arr = Array.isArray(old) ? old : [];
  let added = 0;
  for (const c of list) {
    const b = bodyOf(c.layout);
    if (arr.some(x => x?.layout && bodyOf(x.layout) === b)) continue;
    arr.push({ at: Date.now(), reason: c.reason, space: c.space || shown, layout: clone(c.layout) }); added++;
  }
  if (added) await chrome.storage.local.set({ layoutConflicts: arr.slice(-10) });
  if (!which) return;
  const L = list[list.length - 1].layout;
  const msg = which === 'mine' ? i18n('布局在另一台设备上更新了，这里没同步的改动已存为副本')
    : list.some(c => c.reason === 'tab') ? i18n('另一个标签页同时改了布局，那一份已存为副本') : i18n('另一台设备同时改了布局，那一份已存为副本');
  toast(msg, { t: which === 'mine' ? i18n('换回我的') : i18n('换成那一份'), run: () => swapTo(L) }, 10000);
}
/* 换成冲突副本：现在这一份也存成副本，所以随时能换回来；也可以撤销 */
function swapTo(L) {
  const mine = copyOf();
  if (!adoptLayout(L)) return toast(i18n('那一份无法读取'));
  keepConflicts([{ reason: 'swap', layout: mine }]);
  render(); renderSide(); flushSave();
}
function flushSave() {
  clearTimeout(saveT); saveT = null;
  const prev = lastSnap;
  const s = snap();
  if (lastSnap !== null && s !== lastSnap) {
    undoStack.push(lastSnap); if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
  }
  lastSnap = s; updateUndoBtns();
  writeLocal(prev);
}
function restoreSnap(s) {
  const o = JSON.parse(s);
  endThemePreview();
  page = o.page; root = o.root; lastSnap = s;
  if (selId && !locate(selId)) selId = null;
  writeLocal(); render(); renderSide(); updateUndoBtns();
}
function undo() { if (saveT) flushSave(); const s = undoStack.pop(); if (!s) return toast(i18n('没有可以撤销的了')); if (s === IMPORT_STEP) { updateUndoBtns(); return undoImport(); } redoStack.push(lastSnap); restoreSnap(s); toast(i18n('已撤销')); }
const IMPORT_STEP = '#import'; // 撤销栈里的这一步是「导入换掉了工作空间」：要整个撤销导入，只换回布局会放错空间
function redo() { if (saveT) flushSave(); const s = redoStack.pop(); if (!s) return toast(i18n('没有可以重做的了')); undoStack.push(lastSnap); restoreSnap(s); toast(i18n('已重做')); }
function updateUndoBtns() {
  const u = $('#undoBtn'), r = $('#redoBtn');
  if (u) u.disabled = !undoStack.length && !saveT;
  if (r) r.disabled = !redoStack.length;
}
function toast(msg, act, ms) {
  $$('.toast').forEach(t => t.remove());
  const t = el('div', { className: 'toast' + (act ? ' act' : ''), textContent: msg });
  if (act) t.append(el('button', { textContent: act.t, onclick: () => { t.remove(); act.run(); } }));
  document.body.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, ms || (act ? 4500 : 1400));
}

/* 跟随 Chrome 账号同步：布局和颜色分块存进 chrome.storage.sync（背景图和头像太大，不同步）。
   编码、配额、错误分类、重试间隔在 core/sync.js（HB-011）。
   syncState：kind 为空表示上次成功；'total' / 'item' / 'items' 表示布局太大没有写（原来的同步数据保持不变）；
   其他表示写入失败，稍后自动重试 */
let syncT = null;
const syncState = { kind: '', err: '', bytes: 0, others: 0, othersN: 0, at: 0, attempt: 0 };
const SYNC_TOO_BIG = ['total', 'item', 'items'];
function syncProblem(kind) {
  return SYNC_TOO_BIG.includes(kind) ? (syncState.others ? i18n('同步的空间加起来超过了 Chrome 同步的容量上限，这个空间的改动只保存在这台电脑上。删掉一些模块或长便签，或关掉别的空间的同步后会自动恢复。') : i18n('布局超过了 Chrome 同步的容量上限，改动只保存在这台电脑上。删掉一些模块或长便签后会自动恢复同步。'))
    : kind === 'perMinute' || kind === 'perHour' ? i18n('同步太频繁，被 Chrome 暂时限制了，稍后会自动重试。')
    : i18n('同步失败，稍后会自动重试。');
}
/* 默认空间用下面这套（syncMeta / sync_N，和以前一样）；其他空间各自选择要不要同步，见「工作空间的同步」（HB-026） */
const syncOn = () => page.sync !== false && shown === HBSpaces.DEFAULT_ID;
function queueSync() {
  if (shown !== HBSpaces.DEFAULT_ID) { if (curSpace()?.sync && chrome.storage.sync) { clearTimeout(spT); spT = setTimeout(pushSpaces, 4000); } return; }
  if (!syncOn() || !chrome.storage.sync) return;
  // 写入失败、正在等重试时，不因为新的改动提前重试（被限流时提前写只会再失败）；重试时会带上最新的布局
  if (syncT && syncState.kind && !SYNC_TOO_BIG.includes(syncState.kind)) return;
  clearTimeout(syncT); syncT = setTimeout(pushSync, 4000);
}
let booted = false; // 启动完成前不推送、不接收同步：启动失败时绝不能把默认布局写出去
async function pushSync() {
  clearTimeout(syncT); syncT = null;
  if (!booted || !syncOn() || !chrome.storage.sync) return;
  // 同步里有这里还没看过的版本：先处理（留一份副本，或者改用它），不能直接盖掉。
  // 平时靠启动时读到的和之后的事件就知道，不用再读一遍；这样关标签页时也能马上写出去
  if (remoteMeta === undefined) { try { remoteMeta = (await chrome.storage.sync.get('syncMeta')).syncMeta || null; } catch (_) {} }
  if (HBSync.unseen(remoteMeta, syncVV, pushedAt, syncDev) && !await meetRemote()) return;
  if (!syncDev) { syncDev = Math.random().toString(36).slice(2, 10).padEnd(8, '0'); chrome.storage.local.set({ syncDev }); }
  const vv = savedAt && savedAt === pushedAt && syncVV[syncDev] ? syncVV : HBSync.bumpVV(HBSync.mergeVV(syncVV, { [syncDev]: remoteMeta?.vv?.[syncDev] }), syncDev); // 同一份内容再推送一次（启动后补推、重试）不算新的一次
  const enc = HBSync.encode({ v: 4, page, root }, savedAt || Date.now(), HBSync.CHUNK, vv);
  const was = syncState.kind;
  syncState.bytes = enc.bytes;
  // 其他同步的空间（HB-026）占的容量也要算上。用拉取、推送其他空间时记下的数，不在每次推送前读一遍同步：
  // 记的数旧了、实际放不下时，Chrome 整个拒绝这次写入，走下面「太大」的处理，同步里原来的数据不会被改坏
  const fit = HBSync.fitsWith(enc, syncState.others, syncState.othersN);
  if (!fit.ok) return syncFailed(fit.reason, '', was);
  try {
    await chrome.storage.sync.set(enc.items);
    markPushed(enc.items.syncMeta.savedAt, vv); remoteMeta = enc.items.syncMeta;
    const old = Object.keys(await chrome.storage.sync.get(null)).filter(k => /^sync_\d+$/.test(k) && +k.slice(5) >= enc.n);
    if (old.length) await chrome.storage.sync.remove(old);
    Object.assign(syncState, { kind: '', err: '', at: Date.now(), attempt: 0 });
    if (was) toast(i18n('已恢复同步'));
  } catch (err) {
    const msg = err.message || String(err);
    syncFailed(HBSync.classify(msg), msg, was);
  }
  if (editing && tab === 'more') renderSide();
}
/* 推送前发现同步里有没看过的版本：那边更新就改用那边的（这里的存成副本），返回 false；这里更新就把那边的存成副本，返回 true 接着推送 */
async function meetRemote() {
  const L = await pullSync();
  if (!L || !HBSync.unseen(L, syncVV, pushedAt, syncDev)) return true;
  if (L.savedAt > savedAt) {
    if (editing || saveT) { if (!(extSync?.savedAt >= L.savedAt)) extSync = L; } else takeSync(L);
    return false;
  }
  if (bodyOf(L) !== snap()) keepConflicts([{ reason: 'sync', layout: L }], 'theirs');
  syncVV = HBSync.mergeVV(syncVV, L.vv);
  return true;
}
/* 同步没写成：太大就不自动重试（下次保存时再检查）；其他错误按间隔重试。
   第一次变成「太大」或连续失败 3 次时提示一次，不会每次保存都弹 */
function syncFailed(kind, msg, was) {
  syncState.err = msg;
  if (SYNC_TOO_BIG.includes(kind)) {
    syncState.kind = kind; syncState.attempt = 0;
    if (!SYNC_TOO_BIG.includes(was)) toast(syncProblem(kind), { t: i18n('查看'), run: openSyncPanel }, 8000);
  } else {
    syncState.kind = kind; syncState.attempt++;
    const ms = HBSync.retryDelay(kind, syncState.attempt - 1);
    if (ms != null) { clearTimeout(syncT); syncT = setTimeout(pushSync, ms); }
    if (syncState.attempt === 3) toast(syncProblem(kind), { t: i18n('查看'), run: openSyncPanel }, 8000);
  }
  if (editing && tab === 'more') renderSide();
}
function openSyncPanel() { setEditing(true); selId = null; tab = 'more'; renderSide(); $('#syncBox')?.scrollIntoView({ block: 'center' }); }
function syncStatusEl() {
  if (page.sync === false || !chrome.storage.sync) return null;
  if (!syncState.bytes) syncState.bytes = HBSync.encode({ v: 4, page, root }, savedAt || 0).bytes;
  const kb = (n) => (n / 1024).toFixed(1);
  const used = (syncState.bytes + syncState.others) / HBSync.LIMITS.total;
  const bar = el('div', { className: 'sync-bar' + (used > 0.98 ? ' full' : used > 0.8 ? ' near' : '') }, el('i', { style: `width:${Math.min(100, used * 100).toFixed(1)}%` }));
  const line = i18nf('已用 {0} KB / 100 KB', kb(syncState.bytes + syncState.others)) + (syncState.others ? i18nf('（其他空间 {0} KB）', kb(syncState.others)) : '') + (syncState.at && !syncState.kind ? i18nf('　上次同步 {0}', new Date(syncState.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : '');
  const box = el('div', { id: 'syncBox', className: 'sync-status' }, bar, el('small', { className: 'hint', textContent: line }));
  if (syncState.kind) box.append(el('p', { className: 'hint warn', textContent: syncProblem(syncState.kind) }),
    el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('立即重试'), onclick: () => pushSync() })));
  else if (used > 0.8) box.append(el('p', { className: 'hint warn', textContent: i18n('快到同步的容量上限了。超过后改动只保存在这台电脑上。') }));
  return box;
}
async function pullSync() {
  if (!chrome.storage.sync || shown !== HBSpaces.DEFAULT_ID) return null;
  try {
    const all = await chrome.storage.sync.get(null), d = HBSync.decode(all);
    remoteMeta = all.syncMeta || null;
    const o = d && d.layout;
    return o && (o.root || Array.isArray(o.blocks)) ? { ...o, savedAt: d.savedAt, ...(d.vv ? { vv: d.vv } : {}) } : null;
  } catch (_) { return null; }
}
function adoptLayout(L) {
  let v = null;
  try { v = toV4(L); } catch (err) { console.warn('Homebase: 布局无法读取', err); }
  if (!v) return false;
  page = v.page; root = v.root;
  if (selId && !locate(selId)) selId = null;
  if (booted) setTimeout(checkDayNight, 0); // 别处改了日夜规则：重新排下一次切换
  return true;
}
function markPushed(t, vv) { pushedAt = t; if (vv) syncVV = HBSync.mergeVV(syncVV, vv); chrome.storage.local.set({ syncPushedAt: t, syncVV }); }
/* 采用同步来的版本。这里有还没推送的改动时，先把这里的存成副本并提示 */
function takeSync(L) {
  // 推送过、但那边没看过就盖掉了的也算（两台电脑差不多同时改）
  const mine = syncOn() && (savedAt > pushedAt || HBSync.missesMine(L.vv, syncVV, syncDev)) ? copyOf() : null;
  const guide = onbYield();
  if (!adoptLayout(L)) return false;
  dayNightSwitch(); // 那边按它的深浅色换了主题：这里换回自己这个时段的，不算改动、不推送（不然两台电脑会来回换）
  savedAt = L.savedAt; lastSnap = snap(); undoStack = []; redoStack = []; updateUndoBtns();
  markPushed(L.savedAt, L.vv);
  clearTimeout(syncT); syncT = null; // 换成了同步里的那一份：之前排着的推送不用了
  if (guide) toast(i18n('已经换成你其他电脑上同步过来的主页'), null, 6000);
  chrome.storage.local.set({ layout: layoutObj() }); render();
  if (mine && bodyOf(mine) !== lastSnap) keepConflicts([{ reason: 'sync', layout: mine }], 'mine');
  return true;
}
function takeLocal(L) {
  onbYield();
  if (!adoptLayout(L)) return false;
  savedAt = L.savedAt; lastSnap = snap(); render(); queueSync();
  return true;
}
/* 退出编辑时：编辑期间别处有更新、这里又没再保存过，就采用最新的那一份 */
function settleExternal() {
  if (saveT) return; // 还有没保存的改动：保存时再处理
  const l = extLocal, s = extSync; extLocal = extSync = null;
  if (s && s.savedAt > savedAt && !(l && l.savedAt > s.savedAt)) takeSync(s);
  else if (l && l.savedAt > savedAt) takeLocal(l);
}
/* 启动期间别的标签页写入的更新（比如上一个标签页关闭时才保存的最后几个字）：以前直接忽略，这个标签页就一直显示旧内容，
   之后一保存，那几个字就被覆盖了（HB-014 测试中发现）。现在先记在 extLocal / syncWhileBoot 里，启动完成后再处理 */
let syncWhileBoot = false;
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'local') return;
  // 继续工作（HB-033）：工具栏弹窗、别的标签页改了会话或稍后读
  if (ch.shelf && booted) { shelf = HBShelf.clean(ch.shelf.newValue).shelf; let has = false; walk(root, n => { if (n.type === 'shelf' || n.type === 'reading') has = true; }); if (has) renderSoon(); }
  // 别的标签页推送过了、或者刚给这台电脑编了号：跟着记，不然这里会以为有别的电脑的新版本
  if (ch.syncVV?.newValue) syncVV = HBSync.mergeVV(syncVV, ch.syncVV.newValue);
  if (Number.isFinite(ch.syncPushedAt?.newValue)) pushedAt = ch.syncPushedAt.newValue;
  if (typeof ch.syncDev?.newValue === 'string') syncDev = ch.syncDev.newValue;
  if (ch.searchHist || ch.searchHidden) { searchHist = null; searchHidden = null; } // 别的标签页记了、清了搜索记录：下次用时重新读
  if (ch.popupPending?.newValue && booted && !document.hidden) takePending();
  if (ch.timers && booted) timers = ch.timers.newValue || {}; // 别的标签页开始、暂停了计时（HB-050）：下一秒的 update 跟上
  // 工作空间索引（HB-025）：别的标签页新建、改名、换了空间。启动期间先记下，启动完成后再用（启动时读到的可能已经旧了）
  const SP = ch.spaces?.newValue;
  if (SP) { if (!booted) spacesWhileBoot = SP; else { const c = HBSpaces.clean(SP); if (c) { spaces = c.spaces; spacesStored = true; scheduleAuto(); } } }
  const L = ch.layout?.newValue;
  if (L && L.savedAt === applyingAt) return; // 自己正在导入的那一份，applyAll 写完会接着处理
  if (!L) { if (SP && booted) spacesChanged(); return; }
  if (!booted) { if (SP || !(extLocal?.savedAt >= L.savedAt)) extLocal = L; return; }
  if ((L.space || HBSpaces.DEFAULT_ID) !== shown) return followSpace(L); // 别的标签页换了空间：跟着换
  if (SP) spacesChanged();
  if (!(L.savedAt > savedAt)) return;
  if (editing || saveT) { if (!(extLocal?.savedAt >= L.savedAt)) extLocal = L; return; }
  takeLocal(L);
});
/* 别的标签页改了我的主题：跟着换（不然这里一保存就把那边的改动盖掉） */
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'local' || !ch.myThemes) return;
  myThemes = HBTheme.cleanLibrary(ch.myThemes.newValue, themeCtx());
  if (editing && tab === 'page' && themeNaming == null) renderSide();
});
/* 别的电脑推送或停止同步了某个空间（HB-026） */
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'sync') return;
  const ids = Object.keys(ch).filter(k => k.startsWith(HBSync.SP_META)).map(k => k.slice(HBSync.SP_META.length));
  if (!ids.length) return;
  if (!booted) { spPullLater = true; return; }
  const gone = ids.filter(id => !ch[HBSync.SP_META + id].newValue);
  if (gone.some(id => remoteGone(id))) saveSpacesQuiet();
  const rest = ids.filter(id => ch[HBSync.SP_META + id].newValue);
  if (rest.length) pullSpaces(rest);
});
/* 隐私模式在别的标签页开关、改了选项：这里跟着变（HB-039） */
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'local' || !ch.privacy || !booted) return;
  const next = HBPrivacy.clean(ch.privacy.newValue);
  if (JSON.stringify(next) === JSON.stringify(privacy)) return;
  const was = privacy.on; privacy = next;
  if (next.on && editing) setEditing(false);
  if (was !== next.on || next.on) privApply();
});
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'sync' || !ch.syncMeta?.newValue) return;
  if (!booted) { syncWhileBoot = true; return; }
  onSyncMeta(ch.syncMeta.newValue);
});
function onSyncMeta(meta) {
  remoteMeta = meta;
  if (!syncOn()) return;
  if (meta.savedAt === savedAt) return; // 就是这里正在用的这一份
  if (!(meta.savedAt > savedAt)) { if (HBSync.missesMine(meta.vv, syncVV, syncDev)) queueSync(); return; } // 一份更旧的盖掉了这里推送过的：再推送一次（推送前会给那份留副本）
  pullSync().then(L => {
    if (!L || L.savedAt <= savedAt) return;
    if (editing || saveT) { if (!(extSync?.savedAt >= L.savedAt)) extSync = L; return; }
    takeSync(L);
  });
}
/* 关标签页、刷新、切走时：马上保存没保存的改动，并推送等待中的同步（否则 250 ms / 4 秒的延迟还没到，改动就丢了） */
function flushNow() {
  if (!booted) return;
  if (saveT) flushSave();
  if (syncT) pushSync();
  if (spT) pushSpaces();
}
addEventListener('pagehide', flushNow);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });

function save() {
  endThemePreview(); // 布局有任何改动都结束主题预览
  clearTimeout(saveT);
  saveT = setTimeout(flushSave, 250);
}

/* ================= 页面外观 ================= */
const mq = matchMedia('(prefers-color-scheme: dark)');
mq.addEventListener('change', () => applyPage());
function hexRgb(h) { const n = parseInt((h || '#888888').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(h, w, t) { const a = hexRgb(h), b = hexRgb(w); return '#' + a.map((x, i) => Math.round(x * (1 - t) + b[i] * t).toString(16).padStart(2, '0')).join(''); }
const TINT_VARS = ['--base', '--card', '--tile', '--line', '--hover', '--muted', '--fg'];
/* 一个 page 的外观：配色模式、CSS 变量、背景（图片除外）。页面（applyPage）和主题预览图（themeThumb）共用这一个函数，
   所以预览图里的颜色、字体、圆角和套用后的页面一样（HB-009） */
function pageLook(p) {
  const mode = p.mode === 'auto' ? (mq.matches ? 'dark' : 'light') : p.mode === 'tint' ? 'light' : p.mode;
  const vars = {};
  if (p.mode === 'tint') {
    const t = p.tint || '#199da9', [R, G, B] = hexRgb(t);
    Object.assign(vars, {
      '--base': mix(t, '#ffffff', 0.9), '--card': '#ffffff', '--tile': mix(t, '#ffffff', 0.8), '--line': mix(t, '#ffffff', 0.72),
      '--hover': `rgba(${R},${G},${B},.12)`, '--fg': mix(t, '#000000', 0.82), '--muted': mix(t, '#000000', 0.55),
    });
  }
  vars['--accent'] = p.accent;
  vars['--radius'] = p.radius + 'px';
  vars['--font'] = FONTS[p.font]?.[1] || FONTS.system[1];
  for (const [k, v] of Object.entries(p.colors || {})) if (v) vars[k] = v;
  const bg = p.bgType === 'color' ? p.bgColor : p.bgType === 'gradient' ? `linear-gradient(${p.bgAngle}deg, ${p.bgColor}, ${p.bgColor2})` : '';
  return { mode, vars, bg, glass: !!p.glass };
}
function applyPage() {
  const r = document.documentElement, s = r.style;
  r.classList.toggle('nosel', !!page.nosel);
  /* 预览主题（HB-016）时只换看到的样子：page 不变，也不写进下次打开用的 boot 缓存 */
  const L = themePv ? HBTheme.apply(page, themePv.theme, DEFAULT_PAGE, themeApplyOpts()) : page;
  const look = pageLook(L);
  r.dataset.mode = look.mode;
  for (const k of new Set([...TINT_VARS, ...Object.keys(CV)])) s.removeProperty(k);
  for (const [k, v] of Object.entries(look.vars)) s.setProperty(k, v);
  r.classList.toggle('glass', look.glass);
  r.classList.toggle('hide-fab', !!page.hideFab && !SAFE);
  ($('#userCss') || document.head.appendChild(el('style', { id: 'userCss' }))).textContent = SAFE || page.cssOff ? '' : page.css || '';
  checkNarrow();
  const bg = $('#bg');
  const img = L.bgType === 'image' && bgImage && !HBPrivacy.hides('bg', privacy);
  r.classList.toggle('has-image', !!img);
  bg.style.background = look.bg || (img ? `center / cover no-repeat url("${bgImage}")` : 'var(--base)');
  bg.style.filter = L.blur ? `blur(${L.blur}px)` : '';
  bg.style.setProperty('--dim', (L.dim / 100).toString());
  document.title = (!HBPrivacy.hides('title', privacy) && page.title) || i18n('新标签页');
  if (!themePv) try {
    localStorage.setItem('boot', JSON.stringify({
      style: r.getAttribute('style') || '', mode: r.dataset.mode,
      cls: ['glass', 'hide-fab'].filter(c => r.classList.contains(c)),
      bg: img ? '' : bg.style.background,
    }));
  } catch (_) {}
  bgfxApply();
}

/* ================= 动态背景（HB-048、HB-049） =================
   一个放在 #bg 里的图层（在压暗那层下面）：流光、极光是 CSS 动画（只动 transform），微粒是 2D 画布，丝绸、星云是内置的 Shader（WebGL，一半分辨率），
   我的视频是存在本机 IndexedDB 里的视频。画布最多每秒 30 帧。
   关着时不建图层、不跑任何东西；标签页在后台时停下；系统要求减少动态效果或电量低又没充电时只显示静止的；安全模式不开。
   Shader 用不了（没有 WebGL、编译失败、显卡上下文丢了）时换成流光；视频放不了时不显示视频，背景照常。 */
const bgfx = { kind: 'none', el: null, cv: null, gl: null, vid: null, vurl: '', raf: 0, dots: null, last: 0, frames: 0, color: '', w: 0, h: 0, t: 0, fallback: '', lowPower: false, vidErr: false, token: 0 };
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const bgfxKind = () => {
  const k = SAFE ? 'none' : page.bgFx;
  if (k === 'video' && HBPrivacy.hides('bg', privacy)) return 'none'; // 隐私模式：和背景图一样不显示
  return k;
};
function bgfxClear() {
  bgfxStop();
  if (bgfx.vid) { try { bgfx.vid.pause(); bgfx.vid.removeAttribute('src'); bgfx.vid.load(); } catch (_) {} }
  if (bgfx.vurl) URL.revokeObjectURL(bgfx.vurl);
  if (bgfx.gl) { try { bgfx.gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch (_) {} }
  bgfx.el?.remove();
  Object.assign(bgfx, { el: null, cv: null, gl: null, vid: null, vurl: '', dots: null, fallback: '', kind: 'none', w: 0, h: 0, token: bgfx.token + 1 });
}
function bgfxBuild(kind) {
  bgfxClear();
  bgfx.kind = kind;
  const shader = HBBgfx.SHADER_KINDS.includes(kind);
  if (shader) {
    bgfx.cv = el('canvas');
    bgfx.gl = bgfxGl(bgfx.cv, kind);
    if (!bgfx.gl) { bgfx.cv = null; bgfx.fallback = 'drift'; }
  } else if (kind === 'particles') bgfx.cv = el('canvas');
  else if (kind === 'video') {
    bgfx.vid = el('video', { muted: true, loop: true, playsInline: true, preload: 'auto', disablePictureInPicture: true, tabIndex: -1 });
    bgfx.vid.setAttribute('muted', ''); bgfx.vid.addEventListener('error', () => bgfxVideoFailed());
  }
  const css = bgfx.fallback || (!bgfx.cv && !bgfx.vid ? kind : '');
  bgfx.el = el('div', { id: 'bgfx', className: 'fx-' + (css || kind), ariaHidden: 'true' },
    ...(bgfx.cv ? [bgfx.cv] : bgfx.vid ? [bgfx.vid] : [el('span', { className: 'b1' }), el('span', { className: 'b2' }), el('span', { className: 'b3' })]));
  if (bgfx.fallback) bgfx.el.dataset.fallback = bgfx.fallback;
  if (bgfx.cv && bgfx.gl) {
    const cv = bgfx.cv;
    cv.addEventListener('webglcontextlost', (e) => { // 显卡上下文丢了：换成流光。自己清掉图层时也会触发，那时 bgfx.cv 已经换了，不管
      if (bgfx.cv !== cv) return;
      e.preventDefault(); const k = bgfx.kind; bgfxStop(); bgfx.gl = null; bgfxBuildFallback(k);
    });
  }
  $('#bg').append(bgfx.el);
  if (kind === 'video') bgfxVideoLoad(bgfx.token);
}
function bgfxBuildFallback(kind) {
  bgfxClear(); bgfx.kind = kind; bgfx.fallback = 'drift';
  bgfx.el = el('div', { id: 'bgfx', className: 'fx-drift', ariaHidden: 'true' }, el('span', { className: 'b1' }), el('span', { className: 'b2' }), el('span', { className: 'b3' }));
  bgfx.el.dataset.fallback = 'drift'; $('#bg').append(bgfx.el); bgfxApply();
}
function bgfxApply() {
  const kind = bgfxKind();
  const st = HBBgfx.state({ kind, reduced: RM.matches, hidden: document.hidden, safe: !!SAFE, lowPower: bgfx.lowPower });
  if (st === 'off') { if (bgfx.el) bgfxClear(); bgfx.kind = 'none'; return; }
  // 电量：开了动态背景才问（启动时问一次大约多花 10 ms）；问到以后按电量重新算一次
  if (!bgfx.batAsked) { bgfx.batAsked = true; navigator.getBattery?.().then(bgfxBattery).catch(() => {}); }
  if (!bgfx.el || bgfx.kind !== kind) bgfxBuild(kind);
  bgfx.el.dataset.state = st;
  if (bgfx.vid) { bgfxVideoState(st); return; }
  if (!bgfx.cv) return;
  const cs = getComputedStyle(document.documentElement);
  bgfx.color = cs.getPropertyValue('--fg').trim() || '#888';
  if (bgfx.gl) { bgfx.accent = bgfxRgb(cs.getPropertyValue('--accent')) || [0.1, 0.6, 0.66]; bgfx.second = bgfx.kind === 'nebula' ? [0.48, 0.38, 1] : [0.18, 0.83, 0.63]; }
  bgfxSize();
  if (st === 'run') bgfxStart(); else { bgfxStop(); bgfxDraw(st === 'static'); }
}
/* 颜色字符串（可能是 color-mix、颜色名）→ [r, g, b]：先让浏览器换成标准写法 */
function bgfxRgb(str) {
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return HBBgfx.rgb(str);
  c.fillStyle = '#000'; c.fillStyle = String(str || '').trim() || '#000';
  return HBBgfx.rgb(c.fillStyle);
}
function bgfxGl(cv, kind) {
  let gl = null;
  try { gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true }); } catch (_) {}
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
  const v = sh(gl.VERTEX_SHADER, HBBgfx.VERT), f = sh(gl.FRAGMENT_SHADER, HBBgfx.SHADERS[kind] || '');
  if (!v || !f) return null;
  const pr = gl.createProgram(); gl.attachShader(pr, v); gl.attachShader(pr, f); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.__u = { r: gl.getUniformLocation(pr, 'u_r'), t: gl.getUniformLocation(pr, 'u_t'), a: gl.getUniformLocation(pr, 'u_a'), c: gl.getUniformLocation(pr, 'u_c') };
  return gl;
}
function bgfxSize() {
  const w = innerWidth, h = innerHeight;
  if (w === bgfx.w && h === bgfx.h && (bgfx.gl || bgfx.dots)) return;
  bgfx.w = w; bgfx.h = h;
  if (bgfx.gl) {
    const s = HBBgfx.shaderSize(w, h);
    bgfx.cv.width = s.w; bgfx.cv.height = s.h; bgfx.gl.viewport(0, 0, s.w, s.h);
    return;
  }
  const dpr = Math.min(HBBgfx.MAX_DPR, devicePixelRatio || 1);
  bgfx.cv.width = Math.round(w * dpr); bgfx.cv.height = Math.round(h * dpr);
  bgfx.cv.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0);
  bgfx.dots = HBBgfx.makeDots(w, h, 7);
}
function bgfxDraw(still = false) {
  if (bgfx.gl) {
    const gl = bgfx.gl, u = gl.__u;
    gl.uniform2f(u.r, bgfx.cv.width, bgfx.cv.height); gl.uniform1f(u.t, still ? 20 : bgfx.t);
    gl.uniform3fv(u.a, bgfx.accent); gl.uniform3fv(u.c, bgfx.second);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 6);
    bgfx.frames++; return;
  }
  const x = bgfx.cv?.getContext('2d');
  if (!x || !bgfx.dots) return;
  x.clearRect(0, 0, bgfx.w, bgfx.h); x.fillStyle = bgfx.color;
  for (const d of bgfx.dots) { x.globalAlpha = d.a; x.beginPath(); x.arc(d.x, d.y, d.r, 0, Math.PI * 2); x.fill(); }
  x.globalAlpha = 1; bgfx.frames++;
}
function bgfxStart() {
  if (bgfx.raf) return;
  bgfx.last = performance.now();
  const tick = (t) => {
    bgfx.raf = requestAnimationFrame(tick);
    if (!HBBgfx.due(bgfx.last, t)) return;
    const dt = Math.min(HBBgfx.MAX_DT, (t - bgfx.last) / 1000); bgfx.last = t;
    if (bgfx.gl) bgfx.t += dt; else HBBgfx.step(bgfx.dots, bgfx.w, bgfx.h, dt);
    bgfxDraw();
  };
  bgfx.raf = requestAnimationFrame(tick);
}
function bgfxStop() { if (bgfx.raf) cancelAnimationFrame(bgfx.raf); bgfx.raf = 0; }
/* ---------- 我的视频（HB-049）：文件存在 IndexedDB（homebase-media / files / bgVideo），不进同步、备份和导出 ---------- */
function mediaDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('homebase-media', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function mediaDo(mode, fn) {
  const db = await mediaDb();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction('files', mode), st = tx.objectStore('files'), q = fn(st);
      tx.oncomplete = () => res(q?.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    });
  } finally { db.close(); }
}
const mediaGet = (k) => mediaDo('readonly', st => st.get(k));
const mediaPut = (k, v) => mediaDo('readwrite', st => st.put(v, k));
const mediaDel = (k) => mediaDo('readwrite', st => st.delete(k));
let bgVideoInfo; // { name, size, type, at }：编辑面板显示用；null 是没有，undefined 表示还没读
async function bgVideoMeta() {
  try { const r = await mediaGet('bgVideo'); bgVideoInfo = r ? { name: r.name, size: r.size, type: r.type, at: r.at } : null; }
  catch (_) { bgVideoInfo = null; }
  return bgVideoInfo;
}
async function bgfxVideoLoad(token) {
  let r = null;
  try { r = await mediaGet('bgVideo'); } catch (_) {}
  if (token !== bgfx.token || !bgfx.vid) return; // 等的时候换掉了
  if (!r?.blob) { bgfx.el.dataset.video = 'none'; return; }
  bgfx.vurl = URL.createObjectURL(r.blob); bgfx.vid.src = bgfx.vurl; bgfx.el.dataset.video = 'ok';
  bgfxVideoState(bgfx.el.dataset.state);
}
function bgfxVideoState(st) {
  const v = bgfx.vid;
  if (!v || !v.src) return;
  if (st === 'run') v.play().catch(() => {});
  else { v.pause(); if (st === 'static' && v.currentTime) v.currentTime = 0; } // 静止：停在第一帧
}
function bgfxVideoFailed() {
  if (!bgfx.vid || !bgfx.vid.src) return;
  bgfx.el.dataset.video = 'error'; bgfx.vid.hidden = true;
  if (!bgfx.vidErr) { bgfx.vidErr = true; toast(i18n('背景视频放不了（文件坏了或格式不支持），先显示普通背景。可以在「编辑 › 页面 › 背景」里换一个。')); }
}
/* 选好的视频：检查格式和大小 → 存进 IndexedDB → 换成「我的视频」 */
async function bgVideoSave(file) {
  const bad = HBBgfx.checkVideo(file);
  if (bad) { toast(bad === 'size' ? i18nf('视频太大了：最大 {0} MB', HBBgfx.MAX_VIDEO / 1048576) : bad === 'type' ? i18n('只能用 MP4 或 WebM 视频') : i18n('这个文件是空的')); return false; }
  try { await mediaPut('bgVideo', { blob: file, name: String(file.name || '').slice(0, 200), size: file.size, type: file.type, at: Date.now() }); }
  catch (e) { toast(i18nf('视频没存上：{0}', e?.name === 'QuotaExceededError' ? i18n('存储空间不够') : String(e?.message || e))); return false; }
  bgfx.vidErr = false; await bgVideoMeta();
  page.bgFx = 'video'; save(); bgfxClear(); applyPage(); if (editing) renderSide();
  toast(i18nf('背景视频已换成「{0}」（{1}）', bgVideoInfo?.name || '', kb(file.size)));
  return true;
}
function pickVideo() { pickFile(HBBgfx.VIDEO_TYPES.join(','), (file) => { bgVideoSave(file); }); }
async function bgVideoRemove() {
  try { await mediaDel('bgVideo'); } catch (_) {}
  bgVideoInfo = null; bgfx.vidErr = false;
  if (page.bgFx === 'video') { page.bgFx = 'none'; save(); }
  bgfxClear(); applyPage(); if (editing) renderSide();
  toast(i18n('背景视频已从这台电脑上删掉'));
}
/* 电量（HB-049）：没充电、电量不到 20% 时只显示静止的 */
function bgfxBattery(bt) {
  const upd = () => { const lp = HBBgfx.lowPower(bt); if (lp !== bgfx.lowPower) { bgfx.lowPower = lp; if (bgfx.el) bgfxApply(); } };
  bt.addEventListener?.('chargingchange', upd); bt.addEventListener?.('levelchange', upd); upd();
}
document.addEventListener('visibilitychange', () => { if (bgfx.el) bgfxApply(); });
RM.addEventListener?.('change', () => { if (bgfx.el || page.bgFx !== 'none') bgfxApply(); });
addEventListener('resize', () => { if (bgfx.cv) { bgfxSize(); if (!bgfx.raf) bgfxDraw(bgfx.el?.dataset.state === 'static'); } });

/* ================= 工具函数 ================= */
const fav = (url, size = 64) => `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(url)}&size=${size}`;
const siteIcon = (url) => {
  if (iconSrcMode() !== 'google') return fav(url);
  try { return `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(new URL(url).hostname)}`; } catch (_) { return fav(url); }
};
/* 网站图标：Chrome 没缓存某个网址的图标时，会返回一个灰色地球（加载是成功的，所以 onerror 抓不到）。
   这里把它认出来，依次改试：同站首页的图标 → 带/不带 www 的首页 → （打开「联网补全图标」时）Google 图标服务 → 彩色字母。 */
const iconMemo = new Map(), defSig = {};
function iconSig(img) {
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, 16, 16);
  const px = x.getImageData(0, 0, 16, 16).data;
  let h = 0; for (let i = 0; i < px.length; i++) h = (h * 33 + (px[i] >> 4)) >>> 0;
  return h;
}
function defaultSig(size) {
  return defSig[size] ||= new Promise(ok => {
    const i = new Image();
    i.onload = () => { try { ok(iconSig(i)); } catch (_) { ok(null); } };
    i.onerror = () => ok(null);
    i.src = fav('https://no-favicon.invalid/', size);
  });
}
function iconCands(url) {
  const out = [url];
  try {
    const u = new URL(url);
    out.push(u.origin + '/');
    const h = u.hostname.startsWith('www.') ? u.hostname.slice(4) : 'www.' + u.hostname;
    out.push(`${u.protocol}//${h}/`);
  } catch (_) {}
  return [...new Set(out)];
}
const s2Icon = (url) => { try { return `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(new URL(url).hostname)}`; } catch (_) { return ''; } };
/* 图标来源：'local' 只用 Chrome 本机缓存；'site' 再向网站自己要 /favicon.ico（默认）；'google' 再加 Google 图标服务 */
const iconSrcMode = () => HBPrivacy.netOff('icons', privacy) ? 'local' : page.iconSrc || 'site'; // 隐私模式：只用本机缓存的图标
let iconStore = null, iconStoreT = null;
const ICON_TTL = 864e5; // 联网找到 / 找不到的结果记一天，避免每开一个标签页都重新请求
async function loadIconStore() {
  if (iconStore) return iconStore;
  const o = (await chrome.storage.local.get('iconStore')).iconStore || {};
  const now = Date.now();
  iconStore = Object.fromEntries(Object.entries(o).filter(([, v]) => now - v.t < ICON_TTL));
  return iconStore;
}
function rememberIcon(key, src) {
  if (!iconStore) return;
  iconStore[key] = { s: src, t: Date.now() };
  clearTimeout(iconStoreT);
  iconStoreT = setTimeout(() => {
    const ks = Object.keys(iconStore);
    if (ks.length > 3000) ks.sort((a, b) => iconStore[a].t - iconStore[b].t).slice(0, ks.length - 3000).forEach(k => delete iconStore[k]);
    chrome.storage.local.set({ iconStore });
  }, 1500);
}
/* 同一网站里你打开过的其他页面（Chrome 只按完整网址存图标，比如存了 discord.com/channels 却没存 discord.com/app） */
async function sameSitePages(url) {
  if (!chrome.history?.search) return [];
  try {
    const host = new URL(url).hostname, bare = host.replace(/^www\./, '');
    const res = await chrome.history.search({ text: bare, startTime: 0, maxResults: 60 });
    const out = [];
    for (const p of res) {
      try { const h = new URL(p.url).hostname.replace(/^www\./, ''); if (h === bare && p.url !== url) out.push(p.url); } catch (_) {}
      if (out.length >= 4) break;
    }
    return out;
  } catch (_) { return []; }
}
function smartIcon(url, size, fallback) {
  const mode = iconSrcMode();
  const key = size + ' ' + mode + ' ' + url;
  const known = iconMemo.has(key) ? iconMemo.get(key) : iconStore?.[key]?.s;
  if (known === null || known === '') return fallback();
  const img = el('img', { alt: '', className: 'fv' });
  if (known) { img.src = known; img.classList.add('ok'); img.onerror = () => { iconMemo.delete(key); img.replaceWith(fallback()); }; return img; }

  const local = (u) => ({ src: fav(u, size), local: true });
  const cands = iconCands(url).map(local);
  let i = 0, stage = 0;
  const done = (src, net) => { iconMemo.set(key, src); if (net || src === null) rememberIcon(key, src === null ? '' : src); };
  const giveUp = () => { done(null); img.replaceWith(fallback()); };
  const next = async () => {
    while (i >= cands.length) {
      stage++;
      if (stage === 1) (await sameSitePages(url)).forEach(u => cands.push(local(u)));
      else if (stage === 2 && mode !== 'local') { try { cands.push({ src: new URL(url).origin + '/favicon.ico' }); } catch (_) {} }
      else if (stage === 3 && mode === 'google' && s2Icon(url)) cands.push({ src: s2Icon(url) });
      else if (stage > 3) return giveUp();
    }
    const c = cands[i++];
    img._c = c; img.src = c.src;
  };
  img.onload = async () => {
    const c = img._c;
    if (!c.local) {
      if (img.naturalWidth < 8) return next();
      done(img.src, true); img.classList.add('ok'); return;
    }
    let isDefault = false;
    try { const ref = await defaultSig(size); isDefault = ref !== null && iconSig(img) === ref; } catch (_) {}
    if (img._c !== c) return;
    if (isDefault) next(); else { done(img.src, false); img.classList.add('ok'); }
  };
  img.onerror = () => next();
  next();
  return img;
}
/* 彩色字母小图标（颜色按网站域名固定） */
function letterBadge(text, url, cls = 'lb') {
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (_) {}
  const ch = (shortName(text, url) || host || '?').trim().slice(0, 1).toUpperCase();
  let h = 0; for (const c of host || ch) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return el('span', { className: cls, textContent: ch, ariaHidden: 'true', style: { background: `hsl(${h % 360} 50% 48%)` } });
}
const smallIcon = (url, title) => smartIcon(url, 32, () => letterBadge(title, url));
const GENERIC = /^(discover|home|首页|主页|welcome|index)$/i;
function shortName(t, url) {
  const parts = (t || '').split(/\s+[-–—|｜:：]\s+|【|\s*[|｜]\s*|-(?=[一-鿿])/).map(s => s.trim()).filter(Boolean);
  let n = parts.find(p => !GENERIC.test(p)) || parts[0];
  if (!n) { try { n = new URL(url).hostname.replace(/^www\./, ''); } catch { n = url; } }
  return n;
}
async function topFolders() { return (await barKids()).filter(k => !k.url); }
async function folderByName(name) { return (await topFolders()).find(f => f.title === name) || null; }
function greet(h) { return h < 5 ? i18n('夜深了') : h < 11 ? i18n('早上好') : h < 13 ? i18n('中午好') : h < 18 ? i18n('下午好') : i18n('晚上好'); }

/* ================= 各模块的渲染 ================= */
const R = {};
for (const t of HBModules.types()) R[t] = (n) => HBModules.render(t, n); // 注册表里的模块（HB-043）

const SEG = { a: [8, 5, 52, 'h'], g: [8, 50, 52, 'h'], d: [8, 95, 52, 'h'], f: [5, 8, 47, 'v'], b: [55, 8, 47, 'v'], e: [5, 53, 92, 'v'], c: [55, 53, 92, 'v'] };
const SEG_ON = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
function segDigit() {
  const poly = Object.entries(SEG).map(([k, [p, q, r, o]]) => {
    const pts = o === 'h' ? [[p, q], [p + 5, q - 5], [r - 5, q - 5], [r, q], [r - 5, q + 5], [p + 5, q + 5]] : [[p, q], [p + 5, q + 5], [p + 5, r - 5], [p, r], [p - 5, r - 5], [p - 5, q + 5]];
    return `<polygon data-s="${k}" points="${pts.map(x => x.join(',')).join(' ')}"/>`;
  }).join('');
  return el('span', { className: 'seg7', innerHTML: `<svg viewBox="-1 -1 62 102" aria-hidden="true">${poly}</svg>` });
}
function setSeg(e, n) { const on = SEG_ON[n] || ''; for (const p of e.querySelectorAll('polygon')) p.classList.toggle('on', on.includes(p.dataset.s)); }

function analogFace(b) {
  const D = Math.round(b.size * 2.6);
  let marks = '';
  if (b.dial === 'ticks') for (let i = 0; i < 60; i++) { const big = i % 5 === 0; marks += `<line class="tk${big ? ' big' : ''}" x1="100" y1="${big ? 12 : 12}" x2="100" y2="${big ? 26 : 19}" transform="rotate(${i * 6} 100 100)"/>`; }
  else if (b.dial === 'numbers') for (let i = 1; i <= 12; i++) { const a = i * Math.PI / 6; marks += `<text class="num" x="${(100 + 74 * Math.sin(a)).toFixed(1)}" y="${(100 - 74 * Math.cos(a)).toFixed(1)}">${i}</text>`; }
  else for (let i = 0; i < 12; i++) marks += `<circle class="dot${i % 3 ? '' : ' big'}" cx="100" cy="16" r="${i % 3 ? 1.8 : 3.4}" transform="rotate(${i * 30} 100 100)"/>`;
  return el('div', { className: 'analog', style: { width: D + 'px', height: D + 'px' }, innerHTML:
    `<svg viewBox="0 0 200 200" aria-hidden="true"><circle class="face" cx="100" cy="100" r="96"/>${marks}` +
    `<line class="hh" x1="100" y1="112" x2="100" y2="54"/><line class="mh" x1="100" y1="116" x2="100" y2="28"/>` +
    (b.seconds ? `<g class="sh"><line x1="100" y1="126" x2="100" y2="20"/><circle cx="100" cy="100" r="4"/></g>` : '') +
    `<circle class="hub" cx="100" cy="100" r="5.5"/></svg>` });
}

const clockEl = (b) => {
  const face = b.face || 'digital';
  const o = { h24: b.hour24, s: b.seconds, d: b.showDate, g: b.greeting, face, lay: face === 'analog' ? 'line' : (b.layout || 'line'), anim: face === 'digital' ? (b.anim || 'none') : 'none', small: b.small !== false };
  const box = el('div', { className: `clk face-${face} lay-${o.lay} anim-${o.anim} fill-${b.fill || 'solid'}` });
  if (b.fill === 'gradient') { box.style.setProperty('--g1', b.c1 || '#4facfe'); box.style.setProperty('--g2', b.c2 || '#a76bff'); }
  box.dataset.clock = JSON.stringify(o);
  box.style.setProperty('--csz', b.size + 'px');
  const date = o.d || o.g ? el('div', { className: 'date' }) : null;
  let main;
  if (face === 'analog') main = analogFace(b);
  else {
    const P = (p, cls = '') => el('span', { className: 'cp ' + cls, dataset: { p } });
    const sep = () => el('span', { className: 'sep' }, ':');
    const tail = [...(o.s ? (o.small ? [P('s', 'sm')] : [sep(), P('s')]) : []), ...(o.h24 ? [] : [P('ap', 'ap sm')])];
    main = o.lay === 'stack'
      ? el('div', { className: 'clock' }, el('div', { className: 'row' }, P('h')), el('div', { className: 'row' }, P('m'), ...tail))
      : el('div', { className: 'clock' }, P('h'), sep(), P('m'), ...tail);
    main.style.fontSize = b.size + 'px';
    if (face === 'digital') {
      const f = CLOCK_FONTS[b.font || 'page']; if (f?.[0]) main.style.fontFamily = f[0];
      main.style.fontWeight = b.weight || 300;
    }
  }
  if (o.lay === 'ios' && date) box.append(date, main); else box.append(...[main, date].filter(Boolean));
  return box;
};

/* 把一段时间文字放进元素里：普通 / 滚动 / 翻页 / 数码管 */
function setPart(e, val, mode) {
  if (e.dataset.v === val) return;
  const first = e.dataset.v === undefined;
  e.dataset.v = val;
  if (mode === 'lcd' && /^\d+$/.test(val)) {
    while (e.children.length < val.length) e.append(segDigit());
    while (e.children.length > val.length) e.lastChild.remove();
    [...val].forEach((ch, i) => setSeg(e.children[i], +ch));
    return;
  }
  if (mode === 'roll' && !e.classList.contains('ap')) {
    if (first || e.children.length !== val.length) {
      e.replaceChildren(...[...val].map(ch => el('span', { className: 'rd' }, el('span', { className: 'rv', textContent: ch }))));
      return;
    }
    [...val].forEach((ch, i) => {
      const slot = e.children[i], cur = slot.lastChild;
      if (cur.textContent === ch) return;
      cur.classList.remove('in'); cur.classList.add('out');
      slot.append(el('span', { className: 'rv in', textContent: ch }));
      setTimeout(() => cur.remove(), 500);
    });
    return;
  }
  if (mode === 'flip' && !first && !e.classList.contains('sm')) {
    e.classList.remove('fl-in'); e.classList.add('fl-out');
    setTimeout(() => { e.textContent = val; e.classList.replace('fl-out', 'fl-in'); setTimeout(() => e.classList.remove('fl-in'), 300); }, 200);
    return;
  }
  e.textContent = val;
}
const pad2 = (n) => String(n).padStart(2, '0');
let dayPeriodFmt = null;
/* 时钟每秒更新（HB-043：由 HBModules.tick 对每个还在页面上的时钟调用） */
function clockUpdate(box, n, d) {
  {
    const o = JSON.parse(box.dataset.clock);
    const H = d.getHours(), M = d.getMinutes(), S = d.getSeconds();
    if (o.face === 'analog') {
      const rot = (sel, deg) => box.querySelector(sel)?.setAttribute('transform', `rotate(${deg} 100 100)`);
      rot('.hh', (H % 12 + M / 60) * 30); rot('.mh', (M + S / 60) * 6); rot('.sh', S * 6);
    } else {
      const mode = o.face === 'lcd' ? 'lcd' : o.anim;
      const h = o.h24 ? pad2(H) : String(H % 12 || 12);
      const parts = { h, m: pad2(M), s: pad2(S) };
      if (!o.h24) { dayPeriodFmt = dayPeriodFmt || new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', hour12: true }); parts.ap = dayPeriodFmt.formatToParts(d).find(p => p.type === 'dayPeriod')?.value || (H < 12 ? 'AM' : 'PM'); }
      for (const e of box.querySelectorAll('[data-p]')) setPart(e, parts[e.dataset.p] ?? '', mode);
    }
    const dt = box.querySelector('.date');
    if (dt) dt.textContent = [o.d && d.toLocaleDateString(LOCALE, { month: 'long', day: 'numeric', weekday: 'long' }), o.g && greet(H)].filter(Boolean).join(' · ');
  }
}

let tickDay = new Date().toDateString();
function tick() {
  const d = new Date();
  // 过了零点（或电脑睡了一夜醒来）：日历、倒计时、今日专注、每日名言、截止天数都要换成今天的
  if (d.toDateString() !== tickDay) { tickDay = d.toDateString(); for (const k in quoteIdx) delete quoteIdx[k]; renderSoon(); }
  HBModules.tick(d);
  tickWorld(d);
}
setInterval(tick, 1000);

let focusedOnce = false;
const ENGINE_HOME = { google: 'https://www.google.com/', bing: 'https://www.bing.com/', baidu: 'https://www.baidu.com/', ddg: 'https://duckduckgo.com/', perplexity: 'https://www.perplexity.ai/' };
function engIcon(key, b) {
  const url = key === 'custom' ? (b.custom || '').replace('%s', '') : ENGINE_HOME[key];
  const fb = () => el('span', { className: 'eng-fb', ariaHidden: 'true', textContent: (ENGINES[key]?.[0] || '?')[0] });
  if (!url) return fb();
  return smartIcon(url, 32, fb);
}
/* 搜索记录：只存在本机（chrome.storage.local），可以逐条删除或清空 */
let searchHist = null;
async function getHist() {
  if (!searchHist) searchHist = (await chrome.storage.local.get('searchHist')).searchHist || [];
  return searchHist;
}
async function addHist(q) {
  searchHist = searchHidden = null; // 写之前重新读：别的标签页可能刚清空过，拿旧的写回去就都回来了
  const h = await getHist(), hid = await getHidden(), k = q.toLowerCase();
  searchHist = [q, ...h.filter(x => x !== q)].slice(0, 50);
  const back = hid.list.includes(k); // 以前删掉过、现在又搜了：重新记
  if (back) hid.list = hid.list.filter(x => x !== k);
  await chrome.storage.local.set({ searchHist, ...(back ? { searchHidden: hid } : {}) });
}
/* 你在 Chrome 里真正搜过的内容：从浏览记录里的搜索结果页（Google / Bing / 百度 / DuckDuckGo / Perplexity）取出搜索词 */
const SEARCH_URLS = [
  [/(^|\.)google\.[a-z.]+$/, /^\/search$/, ['q']],
  [/(^|\.)bing\.com$/, /^\/search$/, ['q']],
  [/(^|\.)baidu\.com$/, /^\/(s|baidu)$/, ['wd', 'word']],
  [/(^|\.)duckduckgo\.com$/, /^\/$/, ['q']],
  [/(^|\.)perplexity\.ai$/, /^\/search/, ['q']],
];
function queryOf(u) {
  try {
    const x = new URL(u);
    for (const [h, p, ks] of SEARCH_URLS) if (h.test(x.hostname) && p.test(x.pathname))
      for (const k of ks) { const q = (x.searchParams.get(k) || '').trim(); if (q) return q; }
  } catch (_) {}
  return '';
}
let chromeSearches = null, chromeSearchesAt = 0;
async function getChromeSearches() {
  if (!chrome.history?.search) return [];
  if (chromeSearches && Date.now() - chromeSearchesAt < 60000) return chromeSearches;
  const res = await chrome.history.search({ text: '', startTime: Date.now() - 180 * 864e5, maxResults: 5000 });
  res.sort((a, b) => (b.lastVisitTime || 0) - (a.lastVisitTime || 0));
  const out = [], seen = new Set();
  for (const p of res) {
    const q = queryOf(p.url); if (!q) continue;
    const k = q.toLowerCase(); if (seen.has(k)) continue;
    seen.add(k); out.push({ q, t: p.lastVisitTime || 0 });
  }
  chromeSearches = out; chromeSearchesAt = Date.now();
  return out;
}
/* 删除 / 清除只是在主页上隐藏，不会删 Chrome 的浏览记录 */
let searchHidden = null;
async function getHidden() {
  if (!searchHidden) searchHidden = (await chrome.storage.local.get('searchHidden')).searchHidden || { cleared: 0, list: [] };
  return searchHidden;
}
async function getAllSearches() {
  const [local, fromChrome, hid] = await Promise.all([getHist(), getChromeSearches().catch(() => []), getHidden()]);
  const hidden = new Set(hid.list), seen = new Set(), out = [];
  const add = (q) => { const k = q.toLowerCase(); if (seen.has(k) || hidden.has(k)) return; seen.add(k); out.push(q); };
  local.forEach(add); // 在主页上刚搜过的排最前
  fromChrome.filter(x => x.t > hid.cleared).forEach(x => add(x.q));
  return out;
}
async function delHist(q) {
  searchHist = searchHidden = null;
  const [h, hid] = await Promise.all([getHist(), getHidden()]);
  searchHist = h.filter(x => x !== q); searchHidden = hid;
  hid.list = [q.toLowerCase(), ...hid.list.filter(x => x !== q.toLowerCase())].slice(0, 1000);
  await chrome.storage.local.set({ searchHist, searchHidden: hid });
}
async function clearHist() {
  searchHist = [];
  searchHidden = { cleared: Date.now(), list: [] };
  await chrome.storage.local.set({ searchHist, searchHidden });
}
/* 打字联想：向所选搜索引擎请求联想词（不带 Cookie），结果在本页缓存 */
const SUGGEST = {
  google: [q => `https://suggestqueries.google.com/complete/search?client=chrome&ie=utf-8&oe=utf-8&hl=zh-CN&q=${q}`, j => j[1]],
  bing: [q => `https://api.bing.com/qsonhs.aspx?q=${q}`, j => (j.AS?.Results || []).flatMap(r => (r.Suggests || []).map(s => s.Txt))],
  baidu: [q => `https://www.baidu.com/sugrec?prod=pc&wd=${q}`, j => (j.g || []).map(x => x.q)],
  ddg: [q => `https://duckduckgo.com/ac/?type=list&q=${q}`, j => j[1]],
};
const sugCache = new Map();
async function fetchSuggest(src, v) {
  if (HBPrivacy.netOff('suggest', privacy)) return []; // 隐私模式：输入的字不发出去
  const k = src + '\n' + v;
  if (sugCache.has(k)) return sugCache.get(k);
  const [url, pick] = SUGGEST[src];
  let out = [];
  try {
    // 3 秒拿不到就算了；断网、超时这类失败不记下来，网络恢复后同一个词还能联想（HB-013）
    const t = await HBNet.fetchChecked(url(encodeURIComponent(v)), { as: 'text', timeout: 3000, credentials: 'omit' });
    if (t) out = (pick(JSON.parse(t)) || []).filter(x => typeof x === 'string' && x.trim());
  } catch (err) { if (err.kind && err.kind !== 'http' && err.kind !== 'format') return out; }
  if (sugCache.size > 300) sugCache.clear();
  sugCache.set(k, out);
  return out;
}
const prettyUrl = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
document.addEventListener('mousedown', (e) => $$('form.search.open').forEach(f => { if (!f.contains(e.target)) f._close(); }));

R.search = (b) => {
  const key = ENGINES[b.engine] && (b.engine !== 'custom' || (b.custom || '').includes('%s')) ? b.engine : 'google';
  const eng = ENGINES[key];
  const ph = key !== 'google' && /Google/.test(b.placeholder) ? b.placeholder.replace('Google', eng[0]) : b.placeholder;
  const input = el('input', { placeholder: ph, autocomplete: 'off', spellcheck: false });
  const isUrl = (v) => !!HBPalette.toUrl(v);
  const go = (v) => {
    if (isUrl(v)) { openUrl(HBPalette.toUrl(v), page.searchTarget); return; }
    const tpl = key === 'custom' ? b.custom : eng[1];
    const nav = () => { openUrl(tpl.replace('%s', encodeURIComponent(v)), page.searchTarget); };
    if (b.history && !HBPrivacy.hides('history', privacy)) addHist(v).finally(nav); else nav(); // 隐私模式下搜过的不记
  };
  let items = [], sel = -1, mode = '', token = 0, typed = '', timer = 0;
  const src = b.suggestSrc && b.suggestSrc !== 'auto' ? b.suggestSrc : (SUGGEST[key] ? key : 'google');
  const drop = el('div', { className: 'suggest', hidden: true });
  const form = el('form', {
    className: 'search glassy', style: { height: b.height + 'px', maxWidth: b.maxWidth + 'px' },
    onsubmit: (e) => {
      e.preventDefault();
      if (sel >= 0 && items[sel]) return items[sel].act();
      const v = input.value.trim(); if (v) go(v);
    },
  });
  const close = () => { token++; items = []; sel = -1; mode = ''; hideAnim(drop, 130); form.classList.remove('open', 'eng-open'); };
  form._close = close;
  const show = (rows, m) => {
    if (mode && mode !== m) drop.hidden = true;
    mode = m; drop.classList.toggle('eng', m === 'eng');
    drop.replaceChildren(...rows);
    if (rows.length) { if (drop.hidden || drop.classList.contains('closing')) { showAnim(drop); drop.classList.remove('pop'); void drop.offsetWidth; drop.classList.add('pop'); } } else hideAnim(drop, 130);
    form.classList.toggle('open', !!rows.length); form.classList.toggle('eng-open', m === 'eng' && !!rows.length);
  };
  const mark = () => items.forEach((it, i) => it.node.classList.toggle('on', i === sel));
  const row = (icon, text, sub, act, extra, fill) => {
    const item = { act, fill };
    item.node = el('div', { className: 'sg', onmousedown: (e) => e.preventDefault(), onclick: act,
      onmousemove: () => { const i = items.indexOf(item); if (sel !== i) { sel = i; mark(); } } }, // 真的动了鼠标才选中：下拉框出现在静止的鼠标下面时，回车还是搜输入的字
      el('span', { className: 'sg-i' }, icon),
      el('span', { className: 'sg-t' }, el('span', { className: 'sg-main' }, ...[].concat(text)), sub ? el('span', { className: 'sg-sub', textContent: sub }) : null),
      extra || null);
    items.push(item);
    return item.node;
  };

  const engMenu = () => {
    if (mode === 'eng') return close();
    token++; items = []; sel = -1;
    const keys = Object.keys(ENGINES).filter(k => k !== 'custom' || (b.custom || '').includes('%s'));
    show([el('div', { className: 'sg-head', textContent: i18n('切换搜索引擎') }),
      ...keys.map(k => row(engIcon(k, b), ENGINES[k][0], '', () => {
        close();
        if (k !== b.engine) { b.engine = k; save(); focusedOnce = editing; render(); if (editing) renderSide(); }
        else input.focus();
      }, k === key ? icoEl('check', 'sg-check') : null))], 'eng');
  };

  // 输入的部分正常显示，联想补出来的部分加粗
  const hl = (text, v) => text.toLowerCase().startsWith(v.toLowerCase()) && text.length > v.length
    ? [text.slice(0, v.length), el('b', { textContent: text.slice(v.length) })] : [text];
  const fillBtn = (s) => el('button', { type: 'button', className: 'sg-x', title: i18n('填入搜索框'), innerHTML: ico('fill'),
    onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.stopPropagation(); input.value = s + ' '; suggest(); } });

  const suggest = async () => {
    typed = input.value;
    const v = typed.trim(), q = v.toLowerCase();
    const my = ++token;
    clearTimeout(timer);
    const useHist = b.history && !HBPrivacy.hides('history', privacy); // 隐私模式：不列搜索记录和最近访问
    if (!useHist && !(v && b.suggest && !HBPrivacy.netOff('suggest', privacy))) { if (mode === 'sg') close(); return; }
    const hist = useHist ? await getAllSearches() : [];
    const qs = v ? hist.filter(h => h !== v && h.toLowerCase().includes(q)).slice(0, 4) : hist.slice(0, b.histCount ?? 8);
    let pages = [];
    if (useHist && chrome.history?.search) {
      try {
        // 没输入时显示最近访问的网页；输入时显示匹配的浏览记录
        const res = await chrome.history.search(v ? { text: v, startTime: 0, maxResults: 30 } : { text: '', startTime: Date.now() - 30 * 864e5, maxResults: 80 });
        const seenUrl = new Set();
        pages = res.filter(p => /^https?:/.test(p.url) && !queryOf(p.url) && !seenUrl.has(p.url) && seenUrl.add(p.url)).slice(0, v ? 3 : (b.recentCount ?? 0));
      } catch (_) {}
    }
    if (my !== token || document.activeElement !== input) return;

    const draw = (remote) => {
      items = []; sel = -1;
      const rows = [];
      if (v) rows.push(row(icoEl(isUrl(v) ? 'globe' : 'search'), v, isUrl(v) ? i18n('打开网址') : eng[0] + i18n(' 搜索'), () => go(v), null, v));
      if (!v && qs.length) rows.push(el('div', { className: 'sg-head' }, i18n('最近搜索'), el('button', { type: 'button', className: 'sg-clear', textContent: i18n('全部清除'),
        onmousedown: (e) => e.preventDefault(), onclick: async (e) => { e.stopPropagation(); await clearHist(); suggest(); } })));
      qs.forEach(h => rows.push(row(icoEl('clock'), v ? hl(h, v) : h, '', () => { input.value = h; go(h); },
        el('button', { type: 'button', className: 'sg-x', title: i18n('删除这条记录'), innerHTML: ico('x'),
          onmousedown: (e) => e.preventDefault(), onclick: async (e) => { e.stopPropagation(); await delHist(h); suggest(); } }), h)));
      if (v && remote?.length) {
        const seen = new Set([q, ...qs.map(x => x.toLowerCase())]);
        remote.filter(s => { const k = s.toLowerCase().trim(); if (seen.has(k)) return false; seen.add(k); return true; })
          .slice(0, Math.max(3, 8 - qs.length))
          .forEach(s => rows.push(row(icoEl('search'), hl(s, v), '', () => { input.value = s; go(s); }, fillBtn(s), s)));
      }
      if (pages.length) {
        rows.push(el('div', { className: 'sg-head', textContent: v ? i18n('浏览记录') : i18n('最近访问') }));
        pages.forEach(p => rows.push(row(smallIcon(p.url, p.title), p.title || prettyUrl(p.url), prettyUrl(p.url), () => { openUrl(p.url, page.linkTarget); })));
      }
      show(v && rows.length === 1 ? [] : rows, 'sg');
    };

    const cached = v && b.suggest ? sugCache.get(src + '\n' + v) : null;
    draw(cached);
    if (v && b.suggest && !cached) {
      timer = setTimeout(async () => {
        const res = await fetchSuggest(src, v);
        if (my === token && document.activeElement === input && sel < 0) draw(res);
      }, 120);
    }
  };

  if (b.engineIcon) {
    form.append(el('button', { type: 'button', className: 'eng-btn', title: i18nf("搜索引擎：{0}（点击切换）", eng[0]),
      onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.stopPropagation(); engMenu(); } },
      engIcon(key, b), icoEl('down', 'caret')));
  } else {
    form.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>');
  }
  form.append(input);
  if (b.showEngine) form.append(el('span', { className: 'eng', textContent: eng[0] }));
  form.append(drop);

  // 页面打开时自动聚焦不弹下拉；点击（包括已经有光标时再点）或用 Tab 进入时才弹
  let autoFocus = false;
  input.addEventListener('focus', () => { if (!autoFocus && mode !== 'eng') suggest(); autoFocus = false; });
  input.addEventListener('mousedown', () => { if (drop.hidden || mode === 'eng') setTimeout(suggest, 0); });
  input.addEventListener('input', suggest);
  input.addEventListener('blur', () => { if (mode === 'sg') close(); });
  input.addEventListener('keydown', (e) => {
    if (imeBusy(e)) return; // 输入法正在选词：方向键、Tab 留给输入法
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (drop.hidden) { suggest(); return; }
      e.preventDefault();
      const n = items.length; if (!n) return;
      sel = (e.key === 'ArrowDown' ? sel + 2 : sel + n + 1) % (n + 1) - 1; // 可以回到「自己输入的内容」
      mark();
      if (sel >= 0) items[sel].node.scrollIntoView({ block: 'nearest' });
      if (mode === 'sg') input.value = sel >= 0 && items[sel].fill != null ? items[sel].fill : typed;
    } else if (e.key === 'Tab' && mode === 'sg' && !drop.hidden && !e.shiftKey) {
      const it = sel >= 0 && items[sel].fill ? items[sel] : items.find(i => i.fill && i.fill !== typed.trim());
      if (it) { e.preventDefault(); input.value = it.fill; suggest(); }
    } else if (e.key === 'Escape') {
      if (!drop.hidden) { e.preventDefault(); if (sel >= 0 && mode === 'sg') input.value = typed; close(); }
    }
  });
  if (!editing && !focusedOnce) { focusedOnce = true; focusWhenShown(input, () => { autoFocus = true; input.focus(); setTimeout(() => { autoFocus = false; }, 0); }); }
  return form;
};

/* 可选权限（history、topSites）：用户点「允许」时才请求。授予后 chrome.history / chrome.topSites 就能用了；
   万一这个页面里还拿不到，就保存后刷新一次 */
async function askPerm(p) {
  const ok = await chrome.permissions?.request({ permissions: [p] }).catch(() => false);
  if (!ok) { toast(i18n('没有获得权限，相关内容不会显示')); return false; }
  if (p === 'tabs') tabsPerm = true; // chrome.tabs 一直都在，权限只决定读不读得到网址和标题（HB-033）
  if (!chrome[p]) { flushSave(); location.reload(); return true; }
  renderSoon(); renderSide();
  return true;
}
/* 网站图标的三种来源：我的快捷方式（主页自己的列表）、书签文件夹、最常访问 */
async function linkSource(b) {
  if (b.source === 'top') {
    if (!chrome.topSites) return { links: [], note: el('span', {}, i18n('显示最常访问的网站需要你允许读取。'), ' ', el('button', { className: 'hb-btn', textContent: i18n('允许读取'), onclick: (e) => { e.preventDefault(); e.stopPropagation(); askPerm('topSites'); } })) };
    const top = await chrome.topSites.get();
    return { links: top.map((t, i) => ({ id: 'T' + i, title: t.title, url: t.url })), readOnly: true };
  }
  if (b.source === 'bookmarks') {
    const f = b.folder ? await folderByName(b.folder) : { id: BARS[0] };
    if (!f) return { links: [], missing: b.folder };
    let links;
    if (b.sub) {
      const [tree] = await BM.getSubTree(f.id);
      links = [];
      (function walk(n) { for (const c of n.children || []) c.url ? links.push(c) : walk(c); })(tree);
    } else links = (await BM.getChildren(f.id)).filter(c => c.url);
    return {
      links, canSort: !b.sub,
      add: (t, u) => BM.create({ parentId: f.id, title: t, url: u }),
      update: (id, t, u) => BM.update(id, { title: t, url: u }),
      // 删的是真的 Chrome 书签，主页的撤销管不到它：给一个能原样加回去的「撤销」
      remove: async (id) => {
        const [x] = await BM.get(id).catch(() => []);
        const sib = x ? await BM.getChildren(x.parentId).catch(() => []) : [];
        await BM.remove(id);
        if (x) toast(i18nf('已从 Chrome 书签里删除「{0}」', x.title || HBLinks.hostOf(x.url)), { t: i18n('撤销'), run: async () => {
          const n = (await BM.getChildren(x.parentId).catch(() => [])).length, i = Math.max(0, sib.findIndex(s => s.id === id));
          await BM.create({ parentId: x.parentId, index: Math.min(i, n), title: x.title, url: x.url }).then(() => toast(i18n('已加回书签')), () => toast(i18n('没能加回书签')));
        } }, 8000);
      },      reorder: async (order, movedId) => {
        const next = order[order.indexOf(movedId) + 1];
        const kids = await BM.getChildren(f.id);
        const target = next ? kids.findIndex(k => k.id === next) : kids.length;
        const cur = kids.findIndex(k => k.id === movedId);
        if (cur !== -1 && target !== cur && target !== cur + 1) await BM.move(movedId, { parentId: f.id, index: target });
      },
    };
  }
  if (b.source === 'smart') {
    // 智能收藏（HB-030）：只读，网站来自主页上「快捷方式」来源的网站图标（和 Chrome 书签），按规则筛选排序
    const sp = HBLinks.spec(b);
    const local = HBLinks.collectLocal(root);
    const bms = sp.bm ? HBLinks.flattenBookmarks(await BM.getTree().catch(() => [])) : [];
    let visits = null;
    if (sp.sort === 'visits' && chrome.history) visits = HBLinks.visitMap(await chrome.history.search({ text: '', startTime: Date.now() - 90 * 864e5, maxResults: 5000 }).catch(() => []));
    const list = HBLinks.smart(sp, local, bms, { visits });
    return { links: list.map((l, i) => ({ id: 'S' + i, title: l.title, url: l.url, meta: l, from: l.from })), readOnly: true, smart: true,
      note: i18n('没有符合规则的网站。给快捷方式加上标签，或者在编辑面板里改规则。') };
  }
  // 默认：主页自己的快捷方式列表。每一项除了 title、url，还可以有标签、描述、颜色、图标和加入时间（HB-030，见 HBSchema.cleanLinkMeta）
  b.links = b.links || [];
  const done = () => { save(); renderSoon(); };
  /* 改的时候按 id 重新找模块：弹窗开着时，别的标签页存了新布局的话，手里的 b 已经不在页面上了，改它等于没改。
     网站也按网址重新找一遍（顺序可能变了）；真的不在了就说一声 */
  const cur = () => { const n = locate(b.id)?.n; if (n && !Array.isArray(n.links)) n.links = []; return n && n.type === 'shortcuts' ? n : null; };
  const lost = () => toast(i18n('没有改：这个网站或模块刚才在别的标签页里被删掉了'), null, 5000);
  const at = (n, id) => { const i = +id.slice(1), l = src0[i]; return n.links[i]?.url === l?.url && n.links[i]?.title === l?.title ? i : n.links.findIndex(x => x.url === l?.url); };
  const src0 = b.links.map(l => ({ title: l.title, url: l.url }));
  const withMeta = (l, extra) => { const o = { ...l, ...extra }; for (const k of HBSchema.LINK_META) if (o[k] === undefined || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return HBSchema.cleanLinkMeta(o); };
  return {
    links: b.links.map((l, i) => ({ id: 'L' + i, title: l.title, url: l.url, meta: l })), canSort: true, meta: true,
    add: (t, u, extra = {}) => { const n = cur(); if (!n) return lost(); n.links.push(withMeta({ title: t, url: u, added: Date.now() }, extra)); done(); },
    update: (id, t, u, extra = {}) => { const n = cur(), i = n ? at(n, id) : -1; if (i < 0) return lost(); n.links[i] = withMeta({ ...n.links[i], title: t, url: u }, extra); done(); },
    remove: (id) => { const n = cur(), i = n ? at(n, id) : -1; if (i < 0) return lost(); n.links.splice(i, 1); done(); },
    // order 只有页面上显示出来的（可能设了「最多显示」）：没显示的跟在后面，不能丢
    reorder: (order) => { const n = cur(); if (!n) return lost(); const ids = order.map(id => +id.slice(1)), old = n.links.slice(); n.links = [...ids.map(i => old[i]).filter(Boolean), ...old.filter((_, i) => !ids.includes(i))]; done(); },
  };
}

R.shortcuts = async (b) => {
  const box = el('div', { style: { width: '100%' } });
  if (b.title) box.append(el('h4', { className: 'sc-title', textContent: b.title }));
  const src = await linkSource(b);
  if (src.missing) {
    box.append(el('div', { className: 'empty' }, i18nf("书签栏上没有「{0}」文件夹。", src.missing),
      editing ? el('button', { className: 'chip', style: { marginLeft: '8px' }, textContent: i18n('新建它'), onclick: async (e) => { e.stopPropagation(); await BM.create({ parentId: BARS[0], title: src.missing }); } }) : null));
    return box;
  }
  let links = src.links;
  if (b.limit) links = links.slice(0, b.limit);
  const editable = editing && !src.readOnly;

  const grid = el('div', { className: 'grid', style: {
    gridTemplateColumns: `repeat(auto-fill, ${b.tileW}px)`, // 固定了每行几个时用最大宽度限制：窗口窄到放不下就自动少排几个，不会被裁掉
    maxWidth: b.cols ? `${b.cols * b.tileW + (b.cols - 1) * 6}px` : '', ...(b.cols ? { marginInline: { left: '0 auto', center: 'auto', right: 'auto 0' }[b.align] } : {}),
    justifyContent: { left: 'start', center: 'center', right: 'end' }[b.align],
  } });
  const iconCss = { width: b.iconSize + 'px', height: b.iconSize + 'px', fontSize: Math.round(b.iconSize * 0.38) + 'px' };
  const canSort = editable && src.canSort;
  // 来源是 Chrome 书签的网站：编辑时标出来，删除说清楚删的是 Chrome 书签（HB-030）；智能收藏里的书签一直标着
  const isBmSrc = b.source === 'bookmarks';
  if (editing && src.smart) box.append(el('p', { className: 'sc-hint' }, i18n('智能收藏按规则自动列出，不能在这里加减网站；改原来的快捷方式或书签。')));
  for (const l of links) {
    const m = l.meta || {};
    const fromBm = isBmSrc || l.from === 'bookmark';
    const letter = () => el('span', { className: 'tl', textContent: shortName(l.title, l.url).slice(0, 1).toUpperCase() });
    const img = m.icon ? (m.icon.startsWith('data:') ? el('img', { alt: '', className: 'fv ok own', src: m.icon }) : el('span', { className: 'tl own', textContent: m.icon })) : smartIcon(l.url, 64, letter);
    const tip = [l.title, m.desc, m.tags?.length ? '#' + m.tags.join(' #') : '', fromBm ? i18n('（Chrome 书签）') : ''].filter(Boolean).join('\n');
    const name = b.names ? el('span', { className: 'name', textContent: shortName(l.title, l.url), title: tip,
      onclick: (e) => { if (!editable) return; e.preventDefault(); e.stopPropagation(); openTileModal(i18n('修改网站'), l.title, l.url, (t, u, x) => src.update(l.id, t, u, x), src.meta ? m : null); } }) : null;
    const del = editable ? el('button', { className: 'del', textContent: '×', title: isBmSrc ? i18n('从 Chrome 书签里删除') : i18n('删除'), ariaLabel: (isBmSrc ? i18n('从 Chrome 书签里删除') : i18n('删除')) + ' ' + l.title, onclick: async (e) => { e.preventDefault(); e.stopPropagation(); await src.remove(l.id); } }) : null;
    const badge = fromBm && (editing || l.from === 'bookmark') ? el('span', { className: 'src-bm', title: i18n('Chrome 书签'), ariaHidden: 'true' }) : null;
    const ink = m.color ? HBLinks.inkOn(m.color) : '';
    const icon = el('div', { className: 'icon ' + b.style + (m.color ? ' tinted' : ''), style: m.color ? { ...iconCss, background: m.color, color: ink } : iconCss }, img, badge);
    const a = el('a', { className: 'tile' + (fromBm ? ' from-bm' : '') + (editable ? '' : ' ro'), href: l.url, title: tip, draggable: canSort,
      onclick: (e) => { if (editing) e.preventDefault(); } },
      icon, name, del);
    a.dataset.id = l.id; a._src = src; a._l = l;
    if (canSort) {
      a.addEventListener('dragstart', (e) => { e.stopPropagation(); drag = { kind: 'tile', grid }; a.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      a.addEventListener('dragend', async (e) => {
        e.stopPropagation(); a.classList.remove('dragging'); drag = null;
        const order = $$('.tile[data-id]', grid).map(t => t.dataset.id);
        if (order.join() !== links.map(x => x.id).join()) await src.reorder(order, l.id);
      });
    }
    grid.append(a);
  }
  // 入口组（HB-031）：只在来源是「快捷方式」的模块里，排在网站后面
  if (src.meta && Array.isArray(b.groups)) for (const g of b.groups) grid.append(groupTile(b, g, iconCss, editable));
  if (editable) {
    grid.append(el('a', { className: 'tile add', href: '#', onclick: (e) => { e.preventDefault(); e.stopPropagation(); openTileModal(i18n('添加网站'), '', '', (t, u, x) => src.add(t, u, x), src.meta ? {} : null); } },
      el('div', { className: 'icon', style: iconCss }, '+'), b.names ? el('span', { className: 'name', textContent: i18n('添加') }) : null));
  }
  grid.addEventListener('dragover', (e) => {
    if (drag?.kind !== 'tile' || drag.grid !== grid) return;
    e.preventDefault(); e.stopPropagation();
    const d = $('.dragging', grid), over = e.target.closest('.tile[data-id]');
    if (!d || !over || over === d) return;
    const r = over.getBoundingClientRect();
    grid.insertBefore(d, e.clientX > r.left + r.width / 2 ? over.nextSibling : over);
  });
  if (!links.length && !editing) grid.append(el('div', { className: 'empty' }, src.note || i18n('这里还没有网站，点右下角「编辑」来添加。')));
  box.append(grid);
  return box;
};

/* ================= 入口组（HB-031）：一次打开几个网页 =================
   打开前列出要打开的网页，可以逐个取消；最多 HBSchema.MAX_GROUP_LINKS 个；只开新标签页（或新窗口），不关任何标签页。 */
let grpDlg = null;
function groupTile(b, g, iconCss, editable) {
  // 前 4 个网页的小图标拼在一起；拿不到图标时和网站图标一样退回首字母
  const minis = g.links.slice(0, 4).map(l => smartIcon(l.url, 32, () => letterBadge(l.title, l.url, 'lb')));
  const own = g.icon ? (g.icon.startsWith('data:') ? el('img', { alt: '', className: 'fv ok own', src: g.icon }) : el('span', { className: 'tl own', textContent: g.icon })) : el('span', { className: 'gminis n' + Math.min(4, minis.length) }, minis);
  const ink = g.color ? HBLinks.inkOn(g.color) : '';
  const tip = [g.title || i18n('入口组'), ...g.links.map(l => '· ' + (l.title || HBLinks.hostOf(l.url)))].join('\n');
  const name = b.names ? el('span', { className: 'name', textContent: g.title || i18n('入口组'), title: tip,
    onclick: (e) => { if (!editable) return; e.preventDefault(); e.stopPropagation(); openGroupEdit(b, g); } }) : null;
  const del = editable ? el('button', { className: 'del', textContent: '×', title: i18n('删除这个入口组'), ariaLabel: i18n('删除这个入口组') + ' ' + (g.title || ''),
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); b.groups = b.groups.filter(x => x !== g); save(); renderSoon(); toast(i18nf('已删除入口组「{0}」', g.title || i18n('入口组')), { t: i18n('撤销'), run: undo }); } }) : null;
  const t = el('a', { className: 'tile group', href: '#', title: tip, role: 'button', ariaLabel: i18nf('{0}：打开 {1} 个网页', g.title || i18n('入口组'), g.links.length),
    onclick: (e) => { e.preventDefault(); if (editing) { if (editable) { e.stopPropagation(); openGroupEdit(b, g); } return; } openGroup(g); } },
    el('div', { className: 'icon ' + b.style + (g.color ? ' tinted' : ''), style: g.color ? { ...iconCss, background: g.color, color: ink } : iconCss }, own, el('span', { className: 'gcount', textContent: String(g.links.length), ariaHidden: 'true' })),
    name, del);
  t.dataset.group = g.id;
  return t;
}
function closeGroupDlg() {
  if (!grpDlg) return;
  const d = grpDlg; grpDlg = null; d.el.inert = true; hideAnim(d.el); setTimeout(() => d.el.remove(), 200); // 淡出时就不能再点（HB-033）
  d.back?.focus?.();
  d.onClose?.(); // 关掉时要做的事（引导：没点完成就当作跳过）
}
function groupOverlay(title, body, foot) {
  closeGroupDlg();
  const h = el('h3', { id: 'grpTitle', textContent: title });
  const card = el('div', { className: 'card gcard', role: 'dialog', ariaModal: 'true', ariaLabelledby: 'grpTitle' }, h, body, foot);
  const ov = el('div', { className: 'overlay', onclick: (e) => { if (e.target === ov) closeGroupDlg(); } }, card);
  // Esc 由页面上的 Escape 处理统一管（焦点不在对话框里时也要先关它，不能退出编辑）
  ov.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { // 焦点留在对话框里
      const f = [...card.querySelectorAll('button:not([disabled]),input:not([disabled]),select,textarea')].filter(x => x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  document.body.append(ov);
  grpDlg = { el: ov, back: document.activeElement };
  return card;
}
/* 打开前确认：勾掉不想开的；可以选在新窗口里开 */
function openGroup(g, max = HBSchema.MAX_GROUP_LINKS) {
  const plan = HBLinks.groupPlan(g, null, max);
  let webN = 0; // 超过上限时先只勾前 max 个（保存的会话可能有很多网页，HB-033）
  const rows = g.links.map((l, i) => {
    const ok = HBLinks.groupPlan({ links: [l] }).open.length > 0;
    const cb = el('input', { type: 'checkbox', checked: ok && webN++ < max, disabled: !ok, onchange: count });
    cb.dataset.i = i;
    return el('li', {}, el('label', { className: ok ? '' : 'off' }, cb, ok ? smartIcon(l.url, 32, () => letterBadge(l.title, l.url, 'lb')) : el('span', { className: 'lb' }),
      el('span', { className: 'gt', textContent: l.title || HBLinks.hostOf(l.url) || l.url }),
      el('small', { textContent: ok ? HBLinks.hostOf(l.url) : i18n('不能从这里打开') })));
  });
  const win = el('input', { type: 'checkbox' });
  const go = el('button', { className: 'primary', onclick: () => run() });
  const body = el('div', {}, el('p', { className: 'ghint', textContent: i18n('打开下面勾选的网页。不会关闭任何标签页。') + (webN > max ? ' ' + i18nf('一次最多打开 {0} 个，先勾了前 {0} 个。', max) : '') }), el('ul', { className: 'glist' }, rows),
    el('label', { className: 'gwin' }, win, i18n('在新窗口里打开')));
  const foot = el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), go);
  const card = groupOverlay(i18nf('打开「{0}」', g.title || i18n('入口组')), body, foot);
  function picked() { return [...card.querySelectorAll('.glist input:checked')].map(x => +x.dataset.i); }
  function count() { const n = HBLinks.groupPlan(g, picked(), Infinity).open.length; go.textContent = n > max ? i18nf('一次最多打开 {0} 个', max) : i18nf('打开 {0} 个', n); go.disabled = !n || n > max; }
  async function run() {
    const { open } = HBLinks.groupPlan(g, picked(), Infinity);
    if (!open.length || open.length > max) return;
    closeGroupDlg();
    await openGroupTabs(open.map(x => x.url), win.checked);
    toast(i18nf('已打开 {0} 个网页', open.length));
  }
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !imeBusy(e) && e.target.tagName !== 'BUTTON') { e.preventDefault(); run(); } });
  count();
  setTimeout(() => (plan.open.length ? go : card.querySelector('button'))?.focus(), 30);
}
/* 第一个网页在前台，其余在后台；新窗口时一次开好。window 上可替换（测试用） */
window.openGroupTabs = async (urls, newWindow) => {
  if (newWindow && chrome.windows?.create) { await chrome.windows.create({ url: urls, focused: true }); return; }
  for (let i = 0; i < urls.length; i++) await chrome.tabs.create({ url: urls[i], active: i === 0 });
};
/* 编辑入口组：名字、网页（最多 12 个）、从这个模块的网站里加 */
function openGroupEdit(b, g = null) {
  const isNew = !g;
  const work = g ? JSON.parse(JSON.stringify(g)) : { id: 'g' + uid(), title: '', links: [] };
  const name = el('input', { value: work.title, maxLength: 60, placeholder: i18n('比如：开始工作'), ariaLabel: i18n('名称') });
  const list = el('ol', { className: 'gedit' });
  const addBtn = el('button', { type: 'button', textContent: i18n('＋ 添加网页'), onclick: () => { work.links.push({ title: '', url: '' }); draw(); list.querySelector('li:last-child input:last-of-type')?.focus(); } });
  const pick = el('select', { ariaLabel: i18n('从这个模块的网站里加'), onchange: () => { const l = (b.links || [])[+pick.value]; pick.value = ''; if (l && work.links.length < HBSchema.MAX_GROUP_LINKS) { work.links.push({ title: l.title, url: l.url }); draw(); } } },
    el('option', { value: '', textContent: i18n('从这个模块的网站里加…') }), (b.links || []).map((l, i) => el('option', { value: String(i), textContent: l.title || l.url })));
  const msg = el('p', { className: 'ghint', role: 'status' });
  function sync() { list.querySelectorAll('li').forEach((li, i) => { work.links[i].title = li.querySelector('.gti').value; work.links[i].url = li.querySelector('.gur').value; }); }
  function draw() {
    list.textContent = '';
    work.links.forEach((l, i) => {
      const mv = (d) => { sync(); const j = i + d; if (j < 0 || j >= work.links.length) return; [work.links[i], work.links[j]] = [work.links[j], work.links[i]]; draw(); };
      list.append(el('li', {},
        el('input', { className: 'gti', value: l.title, placeholder: i18n('名称'), ariaLabel: i18nf('第 {0} 个网页的名称', i + 1) }),
        el('input', { className: 'gur', value: l.url, placeholder: 'https://', ariaLabel: i18nf('第 {0} 个网页的网址', i + 1) }),
        el('button', { type: 'button', className: 'gb', textContent: '↑', title: i18n('上移'), ariaLabel: i18n('上移'), disabled: i === 0, onclick: () => mv(-1) }),
        el('button', { type: 'button', className: 'gb', textContent: '↓', title: i18n('下移'), ariaLabel: i18n('下移'), disabled: i === work.links.length - 1, onclick: () => mv(1) }),
        el('button', { type: 'button', className: 'gb', textContent: '×', title: i18n('去掉'), ariaLabel: i18n('去掉'), onclick: () => { sync(); work.links.splice(i, 1); draw(); } })));
    });
    const full = work.links.length >= HBSchema.MAX_GROUP_LINKS;
    addBtn.disabled = full; pick.disabled = full;
    msg.textContent = full ? i18nf('一个入口组最多 {0} 个网页', HBSchema.MAX_GROUP_LINKS) : '';
  }
  const save2 = () => {
    sync();
    const links = work.links.map(l => ({ title: l.title.trim(), url: l.url.trim() })).filter(l => l.url).map(l => ({ ...l, url: /^[a-z][a-z0-9+.-]*:/i.test(l.url) ? l.url : 'https://' + l.url }));
    if (!links.length) { msg.textContent = i18n('至少要有一个网页'); return; }
    const next = HBSchema.cleanGroups([{ ...work, title: name.value.trim(), links }])[0];
    b.groups = Array.isArray(b.groups) ? b.groups : [];
    if (isNew) { if (b.groups.length >= HBSchema.MAX_GROUPS) { msg.textContent = i18nf('一个模块最多 {0} 个入口组', HBSchema.MAX_GROUPS); return; } b.groups.push(next); }
    else b.groups = b.groups.map(x => x.id === g.id ? next : x);
    closeGroupDlg(); save(); renderSoon();
  };
  const body = el('div', {}, el('label', { className: 'glabel' }, i18n('名称'), name), list, el('div', { className: 'gadd' }, addBtn, pick), msg);
  const foot = el('div', { className: 'row' },
    isNew ? null : el('button', { type: 'button', className: 'gdel', textContent: i18n('删除这个入口组'), onclick: () => { b.groups = b.groups.filter(x => x.id !== g.id); closeGroupDlg(); save(); renderSoon(); } }),
    el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }),
    el('button', { type: 'button', className: 'primary', textContent: i18n('保存'), onclick: save2 }));
  const card = groupOverlay(isNew ? i18n('新建入口组') : i18n('修改入口组'), body, foot);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !imeBusy(e) && e.target.tagName === 'INPUT') { e.preventDefault(); save2(); } });
  if (isNew && !(b.links || []).length) work.links.push({ title: '', url: '' });
  draw();
  setTimeout(() => name.focus(), 30);
}

/* ================= 继续工作：保存的会话和稍后读（HB-033） =================
   数据在 chrome.storage.local 的 shelf（见 core/shelf.js），只在这台电脑上。每次改动先重新读存储再写（工具栏弹窗、别的标签页可能刚改过）。
   「保存这个窗口」要可选的 tabs 权限（读其他标签页的网址和标题），点的时候才请求；只存网址和标题，不读网页内容，不关闭任何标签页。
   打开会话先列出网页、可以勾掉（和入口组同一个对话框），一次最多 SHELF_OPEN 个。 */
let shelf = HBShelf.empty(), tabsPerm = false, shelfFocus = null;
let importUndo = null; // { at, redo }：「更多」里显示撤销 / 恢复上次导入（HB-036）
const SHELF_OPEN = 20;
chrome.permissions?.contains({ permissions: ['tabs'] }).then(v => { tabsPerm = !!v; }).catch(() => {});
async function putShelf(fn) {
  const { shelf: raw } = await chrome.storage.local.get('shelf').catch(() => ({}));
  const r = fn(HBShelf.clean(raw).shelf);
  if (!r) return null;
  const next = r.shelf || r;
  await chrome.storage.local.set({ shelf: next });
  shelf = next; renderSoon();
  return r;
}
const shDate = (t) => t ? new Date(t).toLocaleDateString(window.HB_LANG === 'en' ? 'en' : 'zh-CN', { month: 'short', day: 'numeric' }) : '';
async function delShelf(kind, id, label) {
  const r = await putShelf(s => HBShelf.remove(s, kind, id));
  if (r) toast(i18nf('已删除「{0}」', label), { t: i18n('撤销'), run: () => putShelf(s => HBShelf.putBack(s, r.removed)) }, 6000);
}
/* 保存这个窗口：要权限 → 读这个窗口的标签页 → 列出来（可以勾掉、起名字）→ 存成会话。不关闭任何标签页 */
async function saveWindowSession() {
  if (!tabsPerm) {
    const ok = await chrome.permissions?.request({ permissions: ['tabs'] }).catch(() => false);
    if (!ok) return toast(i18n('没有获得读取标签页的权限，不能保存这个窗口。稍后读可以手动粘贴网址。'), null, 6000);
    tabsPerm = true;
  }
  const tabs = await chrome.tabs.query({ currentWindow: true }).catch(() => []);
  const r = HBShelf.fromTabs(tabs, location.origin + '/');
  if (!r.links.length) return toast(r.noAccess ? i18n('读不到标签页的网址：权限可能被收回了') : i18n('这个窗口里没有可以保存的网页'), null, 5000);
  const loc = window.HB_LANG === 'en' ? 'en' : 'zh-CN';
  const name = el('input', { value: i18nf('{0} 的网页', new Date().toLocaleString(loc, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })), maxLength: HBShelf.MAX_NAME, ariaLabel: i18n('会话的名字') });
  const rows = r.links.map((l, i) => {
    const cb = el('input', { type: 'checkbox', checked: true, onchange: () => count() }); cb.dataset.i = i;
    return el('li', {}, el('label', {}, cb, smartIcon(l.url, 32, () => letterBadge(l.title, l.url, 'lb')), el('span', { className: 'gt', textContent: l.title || HBLinks.hostOf(l.url) }), el('small', { textContent: HBLinks.hostOf(l.url) })));
  });
  const scheme = r.skipped.filter(x => x.why === 'scheme').length, limit = r.skipped.filter(x => x.why === 'limit').length;
  const msg = el('p', { className: 'ghint', role: 'status' });
  const go = el('button', { type: 'button', className: 'primary', onclick: () => run() });
  const body = el('div', {}, el('p', { className: 'ghint', textContent: i18n('只保存网址和标题，不会关闭这些标签页。') }),
    el('label', { className: 'glabel' }, i18n('名称'), name), el('ul', { className: 'glist' }, rows),
    scheme ? el('p', { className: 'ghint', textContent: i18nf('{0} 个不是网页（比如设置页），不会保存。', scheme) }) : null,
    limit ? el('p', { className: 'ghint', textContent: i18nf('一个会话最多 {0} 个网页，多出的 {1} 个没有列出。', HBShelf.MAX_SESSION_LINKS, limit) }) : null, msg);
  const foot = el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), go);
  const card = groupOverlay(i18n('保存这个窗口的网页'), body, foot);
  const picked = () => [...card.querySelectorAll('.glist input:checked')].map(x => r.links[+x.dataset.i]);
  function count() { const n = picked().length; go.textContent = i18nf('保存 {0} 个', n); go.disabled = !n; }
  async function run() {
    const links = picked(); if (!links.length) return;
    const res = await putShelf(s => HBShelf.addSession(s, { name: name.value, space: shown, links }));
    if (!res) { msg.textContent = i18nf('最多保存 {0} 个会话，先删掉一些。', HBShelf.MAX_SESSIONS); return; }
    closeGroupDlg();
    toast(i18nf('已保存会话「{0}」（{1} 个网页）', res.shelf.sessions[0].name || i18n('未命名会话'), links.length));
  }
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !imeBusy(e) && e.target === name) { e.preventDefault(); run(); } });
  count(); setTimeout(() => { name.focus(); name.select(); }, 30);
}
/* 一个输入框的小对话框：会话改名、稍后读的备注 */
function shelfAsk(title, value, { label, multi, max, onSave }) {
  const inp = el(multi ? 'textarea' : 'input', { value, maxLength: max, ariaLabel: label, rows: multi ? 4 : undefined });
  const save = () => { closeGroupDlg(); onSave(inp.value); };
  const foot = el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), el('button', { type: 'button', className: 'primary', textContent: i18n('保存'), onclick: save }));
  const card = groupOverlay(title, el('div', {}, el('label', { className: 'glabel' }, label, inp)), foot);
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !imeBusy(e) && (!multi || e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
  setTimeout(() => { inp.focus(); inp.select?.(); }, 30);
}
const openSession = (s) => openGroup({ title: s.name || i18n('未命名会话'), links: s.links }, SHELF_OPEN);
function shelfSessions(b) {
  const all = HBShelf.sessionsFor(shelf, shown, !!b.allSpaces), list = all.slice(0, b.max || 8);
  const sec = el('section', { className: 'sh-sec' }, el('div', { className: 'sh-head' }, el('h5', { textContent: i18n('保存的会话') }),
    el('button', { type: 'button', className: 'sh-btn', textContent: i18n('保存这个窗口'), title: i18n('把这个窗口里打开的网页存成一个会话，不会关闭它们'), onclick: (e) => { e.stopPropagation(); saveWindowSession(); } })));
  if (!all.length) sec.append(el('p', { className: 'sh-empty', textContent: i18n('还没有保存的会话。点「保存这个窗口」把现在打开的网页存起来，以后一起打开。') }));
  const ul = el('ul', { className: 'sh-list' });
  for (const s of list) {
    const nm = s.name || i18n('未命名会话');
    const sp = s.space !== shown ? spaces.list.find(x => x.id === s.space) : null;
    const meta = [i18nf('{0} 个网页', s.links.length), shDate(s.at), sp ? spaceName(sp) : ''].filter(Boolean).join(' · ');
    ul.append(el('li', { className: 'sh-row' },
      el('button', { type: 'button', className: 'sh-main', title: s.links.map(l => l.title || HBLinks.hostOf(l.url)).join('\n'), ariaLabel: i18nf('打开会话「{0}」', nm) + '，' + meta,
        onclick: (e) => { e.stopPropagation(); openSession(s); } }, el('span', { className: 'sh-t', textContent: nm }), el('small', { textContent: meta })),
      el('button', { type: 'button', className: 'mini', title: i18n('改名'), ariaLabel: i18nf('给「{0}」改名', nm), onclick: (e) => { e.stopPropagation();
        shelfAsk(i18n('给会话改名'), s.name, { label: i18n('名称'), max: HBShelf.MAX_NAME, onSave: (v) => putShelf(x => HBShelf.renameSession(x, s.id, v)) }); } }, icoEl('pencil')),
      el('button', { type: 'button', className: 'mini', title: i18n('删除'), ariaLabel: i18nf('删除「{0}」', nm), onclick: (e) => { e.stopPropagation(); delShelf('session', s.id, nm); } }, icoEl('x'))));
  }
  sec.append(ul);
  if (all.length > list.length) sec.append(el('p', { className: 'sh-more', textContent: i18nf('还有 {0} 个，可以在命令面板里搜', all.length - list.length) }));
  return sec;
}
function shelfLater(b) {
  const all = HBShelf.laterView(shelf, { hideDone: !!b.hideDone }), list = all.slice(0, b.max || 8);
  const left = shelf.later.filter(x => !x.done).length;
  const add = el('input', { className: 'sh-add', placeholder: i18n('粘贴网址，回车加入稍后读'), ariaLabel: i18n('加入稍后读的网址'), onclick: (e) => e.stopPropagation(),
    onkeydown: async (e) => {
      if (e.key !== 'Enter' || imeBusy(e) || !add.value.trim()) return;
      e.preventDefault();
      let u = add.value.trim(); if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
      if (!HBShelf.isWeb(u)) return toast(i18n('只能加入 http / https 网址'));
      shelfFocus = b.id;
      const r = await putShelf(s => HBShelf.addLater(s, { url: u, title: HBLinks.hostOf(u) }));
      if (!r) return toast(i18nf('稍后读最多 {0} 条，先删掉一些', HBShelf.MAX_LATER));
      if (r.dup) toast(i18n('已经在稍后读里了'));
    } });
  if (shelfFocus === b.id) { shelfFocus = null; focusWhenShown(add); }
  const sec = el('section', { className: 'sh-sec' }, el('div', { className: 'sh-head' }, el('h5', { textContent: i18n('稍后读') }),
    left ? el('small', { textContent: i18nf('{0} 条没读', left) }) : null), add);
  if (!shelf.later.length) sec.append(el('p', { className: 'sh-empty', textContent: i18n('稍后读是空的。在上面粘贴网址，或者在工具栏弹窗里点「稍后读」。') }));
  const ul = el('ul', { className: 'sh-list' });
  for (const x of list) {
    const nm = x.title || HBLinks.hostOf(x.url);
    const btn = (icon, title, on, run) => el('button', { type: 'button', className: 'mini' + (on ? ' on' : ''), title, ariaLabel: title + ' ' + nm, ariaPressed: on == null ? null : String(!!on), onclick: (e) => { e.preventDefault(); e.stopPropagation(); run(); } }, icoEl(icon));
    ul.append(el('li', { className: 'sh-row later' + (x.done ? ' done' : '') + (x.pinned ? ' pinned' : '') },
      el('a', { className: 'sh-main', href: x.url, title: x.url + (x.note ? '\n' + x.note : '') },
        smartIcon(x.url, 32, () => letterBadge(x.title, x.url, 'lb')),
        el('span', { className: 'sh-txt' }, el('span', { className: 'sh-t', textContent: nm }),
          el('small', { textContent: [HBLinks.hostOf(x.url), x.note].filter(Boolean).join(' · ') }))),
      btn('star', x.pinned ? i18n('取消固定') : i18n('固定在最前面'), x.pinned, () => putShelf(s => HBShelf.updateLater(s, x.id, { pinned: !x.pinned }))),
      btn('check', x.done ? i18n('标为没读') : i18n('标为已读'), x.done, () => putShelf(s => HBShelf.updateLater(s, x.id, { done: !x.done }))),
      btn('note', i18n('备注'), null, () => shelfAsk(i18n('备注'), x.note, { label: i18nf('「{0}」的备注', nm), multi: true, max: HBShelf.MAX_NOTE, onSave: (v) => putShelf(s => HBShelf.updateLater(s, x.id, { note: v })) })),
      btn('x', i18n('删除'), null, () => delShelf('later', x.id, nm))));
  }
  sec.append(ul);
  if (all.length > list.length) sec.append(el('p', { className: 'sh-more', textContent: i18nf('还有 {0} 条', all.length - list.length) }));
  return sec;
}
R.shelf = (b) => el('div', { className: 'shelf' }, b.title ? el('h4', { textContent: b.title }) : null,
  b.show !== 'later' ? shelfSessions(b) : null, b.show !== 'sessions' ? shelfLater(b) : null);

R.folders = async (b) => {
  const all = await topFolders(), has = new Set(all.map(f => f.title.trim()));
  // 用逗号隔开；以前也能用空格隔开，所以只有整段不是现成的文件夹名时才再按空格拆（「My Work」这种名字里有空格的要当成一个）
  const ex = new Set(b.exclude.split(/[,，、\n]+/).map(s => s.trim()).filter(Boolean).flatMap(s => has.has(s) ? [s] : s.split(/\s+/)));
  const fs = all.filter(f => !ex.has(f.title.trim()));
  const box = el('div', { style: { width: '100%' } });
  const chips = el('div', { className: 'chips' });
  for (const f of fs) {
    chips.append(el('button', { className: 'chip glassy' + (openFolder[b.id] === f.id ? ' on' : ''), textContent: f.title,
      onclick: (e) => { e.stopPropagation(); openFolder[b.id] = openFolder[b.id] === f.id ? null : f.id; folderAnim = openFolder[b.id]; renderSoon(); } }));
  }
  box.append(chips);
  const oid = openFolder[b.id];
  if (oid && fs.some(f => f.id === oid)) {
    const [tree] = await BM.getSubTree(oid);
    const panel = el('div', { className: 'fpanel glassy' + (folderAnim === oid ? ' anim' : '') });
    if (folderAnim === oid) folderAnim = null;
    const groups = [];
    const loose = tree.children.filter(c => c.url);
    if (loose.length) groups.push(['', loose]);
    (function walk(n, pre) {
      for (const s of n.children.filter(c => !c.url)) {
        const ls = s.children.filter(c => c.url);
        if (ls.length) groups.push([pre + s.title, ls]);
        walk(s, pre + s.title + ' / ');
      }
    })(tree, '');
    for (const [t, ls] of groups) {
      panel.append(el('div', { className: 'grp' }, t ? el('h4', { textContent: t }) : null,
        ls.map(l => el('a', { href: l.url, title: l.title }, smallIcon(l.url, l.title), l.title))));
    }
    if (!groups.length) panel.append(el('div', { className: 'empty' }, i18n('这个文件夹是空的')));
    box.append(panel);
  }
  return box;
};

/* ---------- 天气（Open-Meteo，免费、无需账号；30 分钟内用缓存） ---------- */
const WMO = { 0: ['☀️', i18n('晴')], 1: ['🌤️', i18n('晴间多云')], 2: ['⛅', i18n('多云')], 3: ['☁️', i18n('阴')], 45: ['🌫️', i18n('雾')], 48: ['🌫️', i18n('雾凇')],
  51: ['🌦️', i18n('毛毛雨')], 53: ['🌦️', i18n('毛毛雨')], 55: ['🌧️', i18n('毛毛雨')], 56: ['🌧️', i18n('冻毛毛雨')], 57: ['🌧️', i18n('冻毛毛雨')],
  61: ['🌦️', i18n('小雨')], 63: ['🌧️', i18n('中雨')], 65: ['🌧️', i18n('大雨')], 66: ['🌧️', i18n('冻雨')], 67: ['🌧️', i18n('冻雨')],
  71: ['🌨️', i18n('小雪')], 73: ['🌨️', i18n('中雪')], 75: ['❄️', i18n('大雪')], 77: ['🌨️', i18n('雪粒')], 80: ['🌦️', i18n('阵雨')], 81: ['🌧️', i18n('阵雨')], 82: ['⛈️', i18n('强阵雨')],
  85: ['🌨️', i18n('阵雪')], 86: ['❄️', i18n('强阵雪')], 95: ['⛈️', i18n('雷雨')], 96: ['⛈️', i18n('雷雨冰雹')], 99: ['⛈️', i18n('强雷雨冰雹')] };
const wmo = (c, day = 1) => { const w = WMO[c] || ['🌡️', '—']; return !day && (c === 0 || c === 1) ? ['🌙', w[1]] : w; };
const WX_TTL = 30 * 60e3, wxMem = {}, wxTimers = {}, wxPending = {};
/* 查城市（见 core/cities.js）：返回候选，最可能的在最前。同一个名字只查一次 */
const geoMem = new Map();
function wxPlaces(city) {
  const k = LANG + city.trim().toLowerCase();
  if (!geoMem.has(k)) geoMem.set(k, Promise.all(HBCities.queries(city).map(q => HBNet.fetchChecked(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=10&language=${HBCities.lang(q, LANG)}&format=json`)))
    .then(rs => { const l = HBCities.merge(city, rs.map(r => r?.results), LANG); if (!l.length) geoMem.delete(k); return l; }).catch(err => { geoMem.delete(k); throw err; }));
  return geoMem.get(k);
}
const wxKey = (b) => { const g = HBCities.cleanGeo(b.geo); return g ? `@${g.lat},${g.lon}` : (b.city || '').trim().toLowerCase(); };
/* 编辑面板：城市下面列出查到的地方，同名的（英国的伦敦、加拿大的伦敦）让用户自己选；不选就用第一个 */
function wxEdit(n) {
  const city = (n.city || '').trim(), box = el('div', { className: 'wx-pick', role: 'group', ariaLabel: i18n('选择地点') });
  if (!city || HBPrivacy.netOff('weather', privacy)) return [box];
  const geo = HBCities.cleanGeo(n.geo);
  wxPlaces(city).then(list => {
    if (!list.length) return box.append(el('p', { className: 'hint warn', textContent: i18n('找不到这个地方，试试英文名，或者附近大一点的城市') }));
    const cur = geo ? list.findIndex(c => Math.abs(c.lat - geo.lat) + Math.abs(c.lon - geo.lon) < 0.01) : 0;
    box.append(el('p', { className: 'hint', textContent: list.length > 1 ? i18n('同名的地方有几个，不对就换一个：') : i18n('用的是这个地方：') }),
      ...list.map((c, i) => el('button', { type: 'button', className: 'wx-place' + (i === cur ? ' on' : ''), ariaPressed: String(i === cur), textContent: HBCities.label(c),
        onclick: () => { n.geo = { lat: c.lat, lon: c.lon, name: HBCities.label(c) }; commit(); } })));
  }).catch(err => box.append(el('p', { className: 'hint warn', textContent: i18n('暂时查不了城市：') + netMsg(err) })));
  return [box];
}
let wxPickT = 0;
function wxPickSoon(n) { clearTimeout(wxPickT); wxPickT = setTimeout(() => { const old = $('#side .wx-pick'); if (old && selId === n.id) old.replaceWith(...wxEdit(n)); }, 600); }
/* 同一个城市同时有几个天气模块要，只发一次请求 */
function wxLoad(b) {
  const key = wxKey(b);
  if (wxMem[key] && Date.now() - wxMem[key].at < WX_TTL) return Promise.resolve(wxMem[key]);
  return wxPending[key] || (wxPending[key] = wxFetch(key, (b.city || '').trim(), HBCities.cleanGeo(b.geo)).finally(() => { delete wxPending[key]; }));
}
async function wxFetch(key, city, geo) {
  if (wxMem[key] && Date.now() - wxMem[key].at < WX_TTL) return wxMem[key];
  const st = (await chrome.storage.local.get('wxCache')).wxCache || {};
  if (st[key] && Date.now() - st[key].at < WX_TTL) return (wxMem[key] = st[key]);
  try {
    const p = geo || (await wxPlaces(city))[0];
    if (!p) throw new Error(i18n('找不到「') + city + i18n('」，换个写法试试'));
    const w = await HBNet.fetchChecked(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=7`);
    if (!w.current || !Array.isArray(w.daily?.time) || !w.daily.temperature_2m_max || !w.daily.temperature_2m_min || !w.daily.weather_code) throw new Error(w.reason || i18n('天气服务没有返回数据'));
    const rec = { at: Date.now(), place: geo ? geo.name || city : [p.name, p.country].filter(Boolean).join(' · '), w };
    wxMem[key] = rec; st[key] = rec;
    for (const k of Object.keys(st).sort((a, b) => st[b].at - st[a].at).slice(5)) delete st[k];
    chrome.storage.local.set({ wxCache: st });
    return rec;
  } catch (err) {
    if (st[key]) return (wxMem[key] = { ...st[key], stale: true, err });
    throw err;
  }
}
function wxView(rec, b) {
  const c = rec.w.current, d = rec.w.daily;
  const T = (x) => Math.round(b.unit === 'f' ? x * 9 / 5 + 32 : x) + '°';
  const [ic, desc] = wmo(c.weather_code, c.is_day);
  return [
    el('div', { className: 'wx-now' },
      el('span', { className: 'wx-ico', textContent: ic }),
      el('div', {},
        el('div', { className: 'wx-t' }, T(c.temperature_2m), el('small', { textContent: `${T(d.temperature_2m_max[0])} / ${T(d.temperature_2m_min[0])}` })),
        el('div', { className: 'wx-d', textContent: `${desc} · ${rec.place}` }))),
    rec.stale ? staleNote(i18nf('没有更新（{0}），显示的是 {1} 的数据', netMsg(rec.err), new Date(rec.at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })), () => { delete wxMem[wxKey(b)]; renderSoon(); }) : null,
    b.detail ? el('div', { className: 'wx-meta', textContent: i18nf("体感 {0}　湿度 {1}%　风 {2} km/h", T(c.apparent_temperature), c.relative_humidity_2m, Math.round(c.wind_speed_10m)) }) : null,
    b.days ? el('div', { className: 'wx-days' }, d.time.slice(1, 1 + b.days).map((t, i) => el('div', { className: 'wx-day' },
      el('span', { className: 'wd', textContent: new Date(t + 'T12:00').toLocaleDateString(LOCALE, { weekday: 'short' }) }),
      el('span', { className: 'wx-di', textContent: wmo(d.weather_code[i + 1])[0], title: wmo(d.weather_code[i + 1])[1] }),
      el('span', {}, T(d.temperature_2m_max[i + 1]), el('span', { className: 'lo', textContent: ' ' + T(d.temperature_2m_min[i + 1]) }))))) : null,
  ];
}
R.weather = (b) => {
  const box = el('div', { className: 'wx' });
  const city = (b.city || '').trim();
  if (!city) { box.append(el('div', { className: 'empty', textContent: editing ? i18n('在右侧「城市」里填写城市名') : i18n('还没设置城市：点右下角 ✎，选中这个模块，填写城市') })); return box; }
  const key = wxKey(b), m = wxMem[key];
  if (m && Date.now() - m.at < WX_TTL) { box.append(...wxView(m, b).filter(Boolean)); return box; }
  box.append(el('div', { className: 'wx-loading', textContent: i18n('正在获取天气…') }));
  clearTimeout(wxTimers[b.id]);
  wxTimers[b.id] = setTimeout(async () => {
    try { const rec = await wxLoad(b); if (wxKey(b) === key) box.replaceChildren(...wxView(rec, b).filter(Boolean)); }
    catch (err) { box.replaceChildren(errBox(i18n('天气获取失败：') + netMsg(err), renderSoon)); }
  }, editing ? 600 : 0);
  return box;
};

/* ---------- 待办 ---------- */
let todoFocus = null;
R.todo = (b) => {
  b.items = b.items || [];
  const stop = (e) => e.stopPropagation();
  const box = el('div', { className: 'todo' }, b.title ? el('h4', { textContent: b.title }) : null);
  const list = el('div', { className: 'todo-list' });
  for (const it of b.items.filter(x => !(b.hideDone && x.done))) {
    const row = el('div', { className: 'todo-row' + (it.done ? ' done' : '') });
    const cb = el('button', { className: 'todo-cb' + (it.done ? ' on' : ''), innerHTML: ico('check'), title: it.done ? i18n('标为未完成') : i18n('完成'),
      onclick: (e) => { e.stopPropagation(); it.done = !it.done; cb.classList.toggle('on', it.done); row.classList.toggle('done', it.done); save(); setTimeout(() => renderNodeSoon(b.id), b.hideDone ? 450 : 250); } });
    const tx = el('span', { className: 'todo-t', textContent: it.text, contentEditable: 'plaintext-only', spellcheck: false, onclick: stop,
      onkeydown: (e) => { if (e.key === 'Enter' && !imeBusy(e)) { e.preventDefault(); tx.blur(); } },
      onblur: () => { const t = tx.textContent.trim(); if (!t) { b.items = b.items.filter(x => x !== it); save(); renderSoon(); } else if (t !== it.text) { it.text = t; save(); } } });
    const x = el('button', { className: 'todo-x', innerHTML: ico('x'), title: i18n('删除'),
      onclick: (e) => { e.stopPropagation(); row.classList.add('gone'); setTimeout(() => { b.items = b.items.filter(y => y !== it); save(); renderSoon(); }, 200); } });
    row.append(cb, tx, x); list.append(row);
  }
  const add = el('input', { className: 'todo-add', placeholder: i18n('＋ 添加待办，回车确认'), onclick: stop,
    onkeydown: (e) => { if (e.key === 'Enter' && !imeBusy(e) && add.value.trim()) { b.items.push({ id: uid(), text: add.value.trim(), done: false }); add.value = ''; todoFocus = b.id; save(); renderNodeSoon(b.id); } } });
  if (todoFocus === b.id) { todoFocus = null; focusWhenShown(add); }
  const left = b.items.filter(x => !x.done).length, done = b.items.length - left;
  box.append(list, add);
  if (b.items.length) box.append(el('div', { className: 'todo-foot' }, el('span', { textContent: left ? i18nf("还剩 {0} 项", left) : i18n('全部完成 🎉') }),
    done ? el('button', { textContent: i18nf("清除已完成（{0}）", done), onclick: (e) => { e.stopPropagation(); b.items = b.items.filter(x => !x.done); save(); renderSoon(); } }) : null));
  return box;
};

/* ---------- 阅读台（HB-050）：「继续工作」的稍后读，一次只看一篇 ---------- */
const readingSkip = {}; // 模块 id → 跳过了几篇（只在这个页面里，重开从头）
function readingEl(b) {
  const box = el('div', { className: 'reading' }, b.title ? el('h4', { textContent: b.title }) : null);
  const q = HBDesk.queue(shelf.later, b.order), now = Date.now();
  const stop = (e) => e.stopPropagation();
  const add = el('input', { className: 'rd-add', placeholder: i18n('粘贴网址，回车加入稍后读'), ariaLabel: i18n('加入稍后读'), onclick: stop,
    onkeydown: async (e) => {
      if (e.key !== 'Enter' || imeBusy(e)) return;
      const u = add.value.trim();
      if (!u) return;
      if (!HBShelf.isWeb(u)) return toast(i18n('只能加入 http / https 网址'));
      const r = await putShelf(s => HBShelf.addLater(s, { url: u, title: HBLinks.hostOf(u) }));
      if (r) { add.value = ''; readingFocus = b.id; }
    } });
  if (readingFocus === b.id) { readingFocus = null; focusWhenShown(add); }
  if (!q.length) {
    box.append(el('div', { className: 'empty', textContent: shelf.later.length ? i18n('都读完了。') : i18n('稍后读是空的。在网页上点工具栏的 Homebase 图标，或者在下面粘贴网址。') }), add);
  } else {
    const i = (readingSkip[b.id] || 0) % q.length, x = q[i], host = HBLinks.hostOf(x.url);
    const note = b.showNote ? el('div', { className: 'rd-note', textContent: x.note || '', contentEditable: 'plaintext-only', spellcheck: false, ariaLabel: i18n('备注'),
      dataset: { ph: i18n('写点备注…') }, onclick: stop,
      onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !imeBusy(e)) { e.preventDefault(); note.blur(); } },
      onblur: () => { const t = note.textContent.trim(); if (t !== (x.note || '')) putShelf(s => HBShelf.updateLater(s, x.id, { note: t })); } }) : null;
    const done = el('button', { type: 'button', className: 'b primary', textContent: i18n('读完了'), onclick: async (e) => {
      e.stopPropagation();
      if (await putShelf(s => HBShelf.updateLater(s, x.id, { done: true }))) toast(i18nf('「{0}」标为已读', x.title || host), { t: i18n('撤销'), run: () => putShelf(s => HBShelf.updateLater(s, x.id, { done: false })) }, 6000);
    } });
    const skip = q.length > 1 ? el('button', { type: 'button', className: 'b', textContent: i18n('下一篇'), onclick: (e) => { e.stopPropagation(); readingSkip[b.id] = i + 1; renderNodeSoon(b.id); } }) : null;
    box.append(el('article', { className: 'rd-item' },
      el('a', { className: 'rd-title', href: x.url, textContent: x.title || host, title: x.url }),
      el('div', { className: 'rd-meta' }, el('img', { src: siteIcon(x.url), alt: '', width: 16, height: 16 }), el('span', { textContent: host }),
        x.pinned ? el('span', { className: 'rd-pin', textContent: i18n('已固定') }) : null, x.at ? el('span', { textContent: i18nf('{0}加入', ago(x.at)) }) : null),
      note,
      el('div', { className: 'btns rd-acts' }, done, skip)), add);
  }
  const wk = HBDesk.weekDone(shelf.later, now);
  box.append(el('div', { className: 'rd-foot', textContent: [q.length ? i18nf('还有 {0} 篇没读', q.length) : '', wk ? i18nf('本周读完 {0} 篇', wk) : ''].filter(Boolean).join(' · ') }));
  return box;
}
let readingFocus = null;

/* ---------- 项目卡（HB-050）：内容存在模块里（pname、status、next、due、steps、links），在卡片上直接改 ---------- */
let projFocus = null; // { id, k: 'step' | 'link' }
const projOf = (b) => HBDesk.project({ name: b.pname, status: b.status, next: b.next, due: b.due, steps: b.steps, links: b.links });
function projSet(b, p, keep) {
  if (!p) return false;
  Object.assign(b, { pname: p.name, status: p.status, next: p.next, due: p.due, steps: p.steps, links: p.links });
  if (keep) projFocus = { id: b.id, k: keep };
  save(); renderNodeSoon(b.id); return true;
}
function projectEl(b) {
  const p = projOf(b), pr = HBDesk.progress(p), stop = (e) => e.stopPropagation();
  const edit = (cls, val, ph, label, max, put) => {
    const e = el('div', { className: cls, textContent: val, contentEditable: 'plaintext-only', spellcheck: false, ariaLabel: label, dataset: { ph }, onclick: stop,
      onkeydown: (ev) => { if (ev.key === 'Enter' && !imeBusy(ev)) { ev.preventDefault(); e.blur(); } },
      onblur: () => { const t = e.textContent.trim().slice(0, max); if (t !== val) projSet(b, put(t)); } });
    return e;
  };
  const due = HBDesk.dueIn(p, Date.now());
  const dueTx = due == null ? '' : due > 0 ? i18nf('还有 {0} 天', due) : due === 0 ? i18n('今天截止') : i18nf('过了 {0} 天', -due);
  const ST = { active: i18n('进行中'), paused: i18n('已暂停'), done: i18n('完成') };
  const head = el('div', { className: 'pj-head' },
    edit('pj-name', p.name, i18n('项目名称'), i18n('项目名称'), HBDesk.MAX_NAME, (t) => ({ ...p, name: t })),
    el('span', { className: 'pj-st st-' + p.status, textContent: ST[p.status] }),
    dueTx ? el('span', { className: 'pj-due' + (due < 0 && p.status !== 'done' ? ' late' : ''), textContent: dueTx, title: p.due }) : null);
  const next = el('div', { className: 'pj-next' }, el('span', { className: 'pj-lbl', textContent: i18n('下一步') }),
    edit('pj-next-t', p.next, i18n('写下下一步要做的事'), i18n('下一步'), HBDesk.MAX_NEXT, (t) => ({ ...p, next: t })));
  const bar = pr.total ? el('div', { className: 'pj-prog', role: 'progressbar', ariaValueNow: String(pr.pct), ariaValueMin: '0', ariaValueMax: '100', ariaLabel: i18n('进度') },
    el('div', { className: 'pj-bar' }, el('i', { style: `width:${pr.pct}%` })), el('span', { textContent: `${pr.done}/${pr.total}` })) : null;
  const steps = el('div', { className: 'pj-steps' }, p.steps.map(s => el('div', { className: 'pj-step' + (s.done ? ' done' : '') },
    el('button', { type: 'button', className: 'todo-cb' + (s.done ? ' on' : ''), innerHTML: ico('check'), title: s.done ? i18n('标为未完成') : i18n('完成'), ariaPressed: String(s.done),
      onclick: (e) => { e.stopPropagation(); projSet(b, HBDesk.toggleStep(p, s.id)); } }),
    edit('pj-step-t', s.t, '', i18n('步骤'), HBDesk.MAX_STEP, (t) => t ? { ...p, steps: p.steps.map(y => y.id === s.id ? { ...y, t } : y) } : HBDesk.removeStep(p, s.id)),
    el('button', { type: 'button', className: 'todo-x', innerHTML: ico('x'), title: i18n('删除'), onclick: (e) => { e.stopPropagation(); projSet(b, HBDesk.removeStep(p, s.id)); } }))));
  const addStep = p.steps.length < HBDesk.MAX_STEPS ? el('input', { className: 'todo-add pj-add', placeholder: i18n('＋ 加一步，回车确认'), ariaLabel: i18n('加一步'), onclick: stop,
    onkeydown: (e) => { if (e.key === 'Enter' && !imeBusy(e) && e.target.value.trim()) projSet(b, HBDesk.addStep(p, e.target.value), 'step'); } }) : null;
  const box = el('div', { className: 'project' + (p.status === 'done' ? ' is-done' : '') }, head, next, bar, steps, addStep);
  if (b.showLinks) {
    const links = el('div', { className: 'pj-links' }, p.links.map((l, i) => el('span', { className: 'pj-link' },
      el('a', { href: l.u, textContent: l.t || HBLinks.hostOf(l.u), title: l.u }),
      el('button', { type: 'button', className: 'pj-lx', innerHTML: ico('x'), title: i18n('去掉这个链接'), onclick: (e) => { e.stopPropagation(); projSet(b, HBDesk.removeLink(p, i)); } }))));
    const addLink = p.links.length < HBDesk.MAX_LINKS ? el('input', { className: 'pj-ladd', placeholder: i18n('＋ 粘贴链接'), ariaLabel: i18n('加一个链接'), onclick: stop,
      onkeydown: (e) => {
        if (e.key !== 'Enter' || imeBusy(e) || !e.target.value.trim()) return;
        const q = HBDesk.addLink(p, { u: e.target.value });
        if (!q) return toast(i18n('只能加入 http / https 网址'));
        projSet(b, q, 'link');
      } }) : null;
    links.append(addLink || '');
    box.append(links);
  }
  if (projFocus?.id === b.id) { const k = projFocus.k; projFocus = null; const t = k === 'link' ? box.querySelector('.pj-ladd') : addStep; if (t) focusWhenShown(t); }
  return box;
}

/* ---------- 专注计时（HB-050）：状态按模块 id 存在这台电脑的 storage.local.timers，只记时间戳；不弹窗、不出声 ---------- */
let timers = null;
async function timersGet() { if (!timers) timers = (await chrome.storage.local.get('timers')).timers || {}; return timers; }
function timerPut(id, st) {
  timers = { ...(timers || {}), [id]: st };
  for (const k of Object.keys(timers)) if (!findNodeAnywhere(k)) delete timers[k]; // 删掉的模块的状态顺手清掉
  chrome.storage.local.set({ timers }).catch(() => {});
}
const findNodeAnywhere = (id) => !!locate(id) || JSON.stringify(spaces).includes(JSON.stringify(id));
const mmss = (ms) => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0'); };
async function timerEl(b) {
  await timersGet();
  const box = el('div', { className: 'timer' });
  box.__tid = b.id; box.__tphase = '';
  timerUpdate(box, b);
  return box;
}
function timerDo(b, fn) { const now = Date.now(); timerPut(b.id, fn(timers?.[b.id], now)); }
function timerUpdate(box, n) {
  if (!timers) return;
  const now = Date.now(), raw = timers[n.id], v = HBDesk.timerView(raw, now);
  if (v.phase === 'done' && raw?.phase === 'run') { timerPut(n.id, HBDesk.settle(raw, now)); } // 到时间：记一次（几个标签页都写也是同一个结果）
  const sig = v.phase + v.kind + v.count + n.work + n.rest;
  if (box.__tphase !== sig) { box.__tphase = sig; timerBuild(box, n, v); }
  const t = box.querySelector('.tm-time'), bar = box.querySelector('.tm-bar i');
  if (t) t.textContent = v.phase === 'done' ? i18n('时间到') : mmss(v.left);
  if (bar) bar.style.transform = `scaleX(${(v.phase === 'idle' ? 0 : 1 - v.left / v.total).toFixed(4)})`; // 只改 transform：不重新排版
  if (n.titleCue) timerTitle(v.phase === 'run' || v.phase === 'pause' ? (v.phase === 'pause' ? '⏸ ' : '') + mmss(v.left) : v.phase === 'done' ? i18n('时间到') : '', n.id);
  else if (timerTitleBy === n.id) timerTitle('', n.id); // 关掉了这个设置：标题换回来
}
function timerBuild(box, n, v) {
  const go = (fn) => (e) => { e.stopPropagation(); timerDo(n, fn); timerUpdate(box, n); };
  const btn = (tx, fn, primary) => el('button', { type: 'button', className: 'b' + (primary ? ' primary' : ''), textContent: tx, onclick: go(fn) });
  const work = (s, now) => HBDesk.start(s, now, n.work, 'work'), rest = (s, now) => HBDesk.start(s, now, n.rest, 'break');
  const acts = v.phase === 'idle' ? [btn(i18nf('专注 {0} 分钟', n.work), work, true), btn(i18nf('休息 {0} 分钟', n.rest), rest)]
    : v.phase === 'run' ? [btn(i18n('暂停'), HBDesk.pause, true), btn(i18n('放弃'), HBDesk.reset)]
    : v.phase === 'pause' ? [btn(i18n('继续'), HBDesk.resume, true), btn(i18n('放弃'), HBDesk.reset)]
    : v.kind === 'work' ? [btn(i18nf('休息 {0} 分钟', n.rest), rest, true), btn(i18n('再专注一次'), work), btn(i18n('好'), HBDesk.reset)]
    : [btn(i18nf('专注 {0} 分钟', n.work), work, true), btn(i18n('好'), HBDesk.reset)];
  const label = v.phase === 'idle' ? i18n('准备好了就开始') : v.phase === 'done' ? (v.kind === 'work' ? i18n('专注完成，休息一下？') : i18n('休息好了')) : v.kind === 'work' ? i18n('专注中') : i18n('休息中');
  box.className = 'timer ph-' + v.phase + ' k-' + v.kind;
  box.replaceChildren(
    el('div', { className: 'tm-label', textContent: label }),
    el('div', { className: 'tm-time', role: 'timer', ariaLive: 'off' }),
    el('div', { className: 'tm-bar', ariaHidden: 'true' }, el('i')),
    el('div', { className: 'btns tm-acts' }, ...acts),
    el('div', { className: 'tm-foot', textContent: v.count ? i18nf('今天专注了 {0} 次', v.count) : '' }));
}
/* 标签页标题上的剩余时间（可选，默认关）：只有一个计时模块管标题 */
let timerTitleBy = null;
function timerTitle(text, id) {
  if (timerTitleBy && timerTitleBy !== id && text) return;
  const base = (!HBPrivacy.hides('title', privacy) && page.title) || i18n('新标签页');
  timerTitleBy = text ? id : null;
  const want = text ? text + ' · ' + base : base;
  if (document.title !== want) document.title = want;
}
function timerDispose(box) { if (timerTitleBy === box.__tid) timerTitle('', box.__tid); }

/* ---------- 习惯追踪（HB-052）：内容存在模块里（habits、logEnd，见 core/habit.js），在卡片上直接打卡；不提醒、不弹窗 ---------- */
let habitFocus = null; // 加了一个习惯以后，焦点还在输入框里
function habitSet(b, list, keep) {
  if (!list) return false;
  Object.assign(b, HBHabit.write(list, HBHabit.dayNum(Date.now())));
  if (keep) habitFocus = b.id;
  save(); renderNodeSoon(b.id); return true;
}
const habitDate = (n, o) => new Date(HBHabit.dayStr(n) + 'T12:00').toLocaleDateString(LOCALE, o);
function habitEl(b) {
  const today = HBHabit.dayNum(Date.now()), list = HBHabit.read(b), stop = (e) => e.stopPropagation();
  const span = [7, 14, 28].includes(+b.days) ? +b.days : 7;
  const row = (h) => {
    const on = h.days.has(today), st = HBHabit.streak(h.days, today);
    const name = el('div', { className: 'hb-name', textContent: h.t, contentEditable: 'plaintext-only', spellcheck: false, ariaLabel: i18n('习惯名称'), onclick: stop,
      onkeydown: (ev) => { if (ev.key === 'Enter' && !imeBusy(ev)) { ev.preventDefault(); name.blur(); } },
      onblur: () => { const t = name.textContent.trim(); if (t !== h.t) habitSet(b, HBHabit.rename(list, h.id, t)); } });
    const dots = el('div', { className: 'hb-dots', role: 'group', ariaLabel: i18nf('最近 {0} 天', span) });
    for (let d = today - span + 1; d <= today; d++) {
      const done = h.days.has(d), when = d === today ? i18n('今天') : habitDate(d, { month: 'short', day: 'numeric', weekday: 'short' });
      dots.append(el('button', { type: 'button', className: 'hb-dot' + (done ? ' on' : '') + (d === today ? ' today' : ''), ariaPressed: String(done),
        title: when + ' · ' + (done ? i18n('已打卡') : i18n('没打卡')), ariaLabel: when, dataset: { day: HBHabit.dayStr(d) },
        onclick: (e) => { e.stopPropagation(); habitSet(b, HBHabit.toggle(list, h.id, d, today)); } }));
    }
    const tip = i18nf('最长连续 {0} 天，最近 30 天打卡 {1} 天', HBHabit.best(h.days), HBHabit.count(h.days, today, 30));
    return el('div', { className: 'hb-row' + (span > 7 ? ' wide' : '') + (on ? ' done' : ''), dataset: { id: h.id } },
      el('button', { type: 'button', className: 'todo-cb' + (on ? ' on' : ''), innerHTML: ico('check'), ariaPressed: String(on),
        title: on ? i18n('取消今天的打卡') : i18n('今天打卡'), ariaLabel: i18nf('今天：{0}', h.t),
        onclick: (e) => { e.stopPropagation(); habitSet(b, HBHabit.toggle(list, h.id, today, today)); } }),
      name,
      b.showStreak && st ? el('span', { className: 'hb-streak', textContent: i18nf('连续 {0} 天', st), title: tip }) : null,
      dots,
      el('button', { type: 'button', className: 'todo-x', innerHTML: ico('x'), title: i18n('删除这个习惯'), onclick: (e) => { e.stopPropagation(); habitSet(b, HBHabit.remove(list, h.id)); } }));
  };
  const add = list.length < HBHabit.MAX_HABITS ? el('input', { className: 'todo-add hb-add', placeholder: i18n('＋ 加一个习惯，回车确认'), ariaLabel: i18n('加一个习惯'), maxLength: HBHabit.MAX_NAME, onclick: stop,
    onkeydown: (e) => { if (e.key === 'Enter' && !imeBusy(e) && e.target.value.trim()) habitSet(b, HBHabit.add(list, e.target.value), true); } }) : null;
  const done = list.filter(h => h.days.has(today)).length;
  const box = el('div', { className: 'habit' },
    b.title ? el('h4', { textContent: b.title }) : null,
    list.length ? el('div', { className: 'hb-list' }, list.map(row)) : el('div', { className: 'empty', textContent: i18n('加一个想每天坚持的事，比如早睡、喝水、读 20 页书') }),
    add,
    list.length ? el('div', { className: 'hb-foot', textContent: i18nf('今天完成 {0}/{1}', done, list.length) }) : null);
  box.__day = today;
  if (habitFocus === b.id) { habitFocus = null; if (add) focusWhenShown(add); }
  return box;
}
/* 过了零点：换成新的一天（每秒的 tick 里只比较一个数） */
function habitUpdate(box, n, now) { if (box.__day !== HBHabit.dayNum(now)) { box.__day = HBHabit.dayNum(now); renderNodeSoon(n.id); } }

/* ---------- 倒计时 ---------- */
R.countdown = (b) => {
  const t = b.date ? new Date(b.date + 'T00:00') : null;
  const box = el('div', { className: 'cd' }, b.title ? el('div', { className: 'cd-title', textContent: b.title }) : null);
  if (!t || isNaN(t)) { box.append(el('div', { className: 'empty', textContent: i18n('在右侧选一个日期') })); return box; }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const n = Math.round((t - today) / 864e5);
  const num = (x, unit) => el('div', { className: 'cd-num', style: { fontSize: b.size + 'px' } }, String(x), el('small', { textContent: unit }));
  if (n > 0) box.append(el('div', { className: 'cd-pre', textContent: i18n('还有') }), num(n, i18n('天')));
  else if (n < 0) box.append(el('div', { className: 'cd-pre', textContent: i18n('已经') }), num(-n, i18n('天')));
  else box.append(el('div', { className: 'cd-num', style: { fontSize: Math.round(b.size * 0.7) + 'px' }, textContent: i18n('就是今天 🎉') }));
  box.append(el('div', { className: 'cd-date', textContent: t.toLocaleDateString(LOCALE, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }) }));
  return box;
};

/* ---------- 书签卡片 ---------- */
const cardOpen = {};
R.bmcards = async (b) => {
  let fs = await topFolders();
  if (Array.isArray(b.folders) && b.folders.length) fs = b.folders.map(id => fs.find(f => f.id === id)).filter(Boolean);
  const grid = el('div', { className: 'bmc', style: { gridTemplateColumns: `repeat(${b.cols}, minmax(0, 1fr))` } });
  if (!fs.length) { grid.append(el('div', { className: 'empty', textContent: i18n('书签栏里没有文件夹') })); return grid; }
  for (const f of fs) {
    const [tree] = await BM.getSubTree(f.id);
    const links = [];
    (function walk(n) { for (const c of n.children || []) c.url ? links.push(c) : walk(c); })(tree);
    const open = cardOpen[b.id + f.id];
    const shown = open ? links : links.slice(0, b.limit);
    const card = el('div', { className: 'bmc-card glassy' },
      el('div', { className: 'bmc-head' }, folderIcon(), el('span', { textContent: f.title }), el('small', { textContent: links.length })),
      ...shown.map(l => el('a', { href: l.url, title: (l.title || '') + '\n' + l.url, onclick: (e) => { if (editing) e.preventDefault(); } },
        smallIcon(l.url, l.title), el('span', { textContent: l.title || prettyUrl(l.url) }))));
    if (!links.length) card.append(el('div', { className: 'empty', textContent: i18n('空文件夹') }));
    if (links.length > b.limit) card.append(el('button', { className: 'bmc-more', textContent: open ? i18n('收起') : i18nf("还有 {0} 个…", links.length - b.limit),
      onclick: (e) => { e.stopPropagation(); cardOpen[b.id + f.id] = !open; renderSoon(); } }));
    grid.append(card);
  }
  return grid;
};

R.note = (b) => {
  const ta = el('textarea', { value: b.text, rows: b.rows, placeholder: i18n('写点什么…'),
    oninput: () => { b.text = ta.value; save(); }, onclick: (e) => e.stopPropagation() });
  return el('div', { className: 'note' }, b.title ? el('h4', { textContent: b.title }) : null, ta);
};

R.logo = (b) => {
  const cols = ['#4285F4', '#EA4335', '#FBBC05', '#4285F4', '#34A853', '#EA4335'];
  return el('div', { className: 'logo', style: { fontSize: b.size + 'px' } },
    [...'Google'].map((c, i) => el('span', { textContent: c, style: { color: b.tone === 'color' ? (b['l' + (i + 1)] || cols[i]) : (b.mono || 'var(--fg)') } })));
};

const textEl = (b) => el('div', { className: 'txt', textContent: b.text, style: { fontSize: b.size + 'px', fontWeight: b.weight, color: b.color || '' } });

/* ================= 自定义卡片（HB-045，core/widget.js） =================
   卡片内容是 JSON 文字，HBWidget 只认白名单里的元素、属性、表达式和格式；这里把它画出的小树变成元素：
   每种元素对应固定的标签和类名，文字一律 textContent，链接只有 http / https（点开和别的链接一样按「点击网站」的设置），
   没有 innerHTML、没有用户写的样式。用到 now 或日期计算的卡片每秒算一遍，结果变了才换内容 */
function widgetDemo() {
  return JSON.stringify({
    v: 1,
    data: { goal: 12, done: 5, trip: '2027-02-06' },
    view: { col: [
      { text: LANG === 'en' ? "{{ now | date:'dddd, MMM D' }}" : "{{ now | date:'M月D日 dddd' }}", size: 's', tone: 'muted' },
      { row: [{ big: '{{ data.trip | until }}' }, { text: i18n('天后出发'), tone: 'muted' }], gap: 6, align: 'baseline' },
      { text: i18nf('读书 {0} / {1} 本', '{{ data.done }}', '{{ data.goal }}'), size: 's' },
      { bar: 'data.done', max: 'data.goal', tone: 'accent' },
    ], gap: 8 },
  }, null, 2);
}
const WG_MSG = {
  'empty': () => i18n('还没有内容'),
  'too-big': (a) => i18nf('太长了（最多 {0} 个字符）', a),
  'json': (a) => a ? i18nf('JSON 写得不对（第 {0} 行第 {1} 个字附近）', ...String(a).split(':')) : i18n('JSON 写得不对'),
  'not-object': () => i18n('应该是 { … } 对象'),
  'unknown-key': (a) => i18nf('不认识「{0}」', a),
  'too-new': () => i18n('卡片格式比这个版本新，请更新 Homebase'),
  'bad-value': (a) => i18nf('值不对，可以是：{0}', a),
  'bad-data': () => i18n('data 只能是普通的 JSON 数据'),
  'bad-name': (a) => i18nf('不能用这个名字：{0}', a),
  'too-deep': (a) => i18nf('嵌套太深（最多 {0} 层）', a),
  'too-many': (a) => i18nf('元素太多（最多 {0} 个）', a),
  'no-view': () => i18n('缺少 view'),
  'no-kind': () => i18n('不知道这是什么元素（text、big、icon、row、col、bar、link、list、hr、space）'),
  'two-kinds': (a) => i18nf('一个元素只能是一种：{0}', a),
  'no-item': () => i18n('list 要有 item'),
  'bad-url': () => i18n('链接只能是 http:// 或 https:// 开头'),
  'unknown-name': (a) => i18nf('没有「{0}」，可以用 now、data、src', a),
  'item-only': (a) => i18nf('「{0}」只能在 list 的 item 里用', a),
  'too-slow': () => i18n('计算太多了，画不出来'),
  'runtime': () => i18n('画的时候出错了'),
  'syn-quote': () => i18n('文字少了结束的引号'),
  'syn-char': (a) => i18nf('看不懂的符号「{0}」', a),
  'syn-expect': (a) => i18nf('这里应该是「{0}」', a),
  'syn-dot': () => i18n('「.」后面应该是名字或序号'),
  'syn-bad-name': (a) => i18nf('不能用这个名字：{0}', a),
  'syn-incomplete': () => i18n('表达式没写完'),
  'syn-unexpected': (a) => i18nf('这里不应该有「{0}」', a),
  'syn-filter': (a) => i18nf('没有「{0}」这个格式', a),
  'syn-filter-name': () => i18n('「|」后面应该是格式名'),
  'syn-filter-args': (a) => i18nf('格式「{0}」的参数个数不对', a),
  'syn-not-text': () => i18n('应该是文字'),
  'syn-expr-long': (a) => i18nf('表达式太长（最多 {0} 个字符）', a),
  'syn-tpl-long': (a) => i18nf('文字太长（最多 {0} 个字符）', a),
  'syn-braces': () => i18n('「{{」没有配对的「}}」'),
  'syn-too-many-expr': (a) => i18nf('一段文字里的 {{ }} 太多（最多 {0} 个）', a),
};
const wgMsg = (e) => (e.path ? e.path + (LANG === 'en' ? ': ' : '：') : '') + (WG_MSG[e.code] ? WG_MSG[e.code](e.arg) : e.code);
const wgSpec = (b) => (typeof b.spec === 'string' ? b.spec : '');
function widgetDom(v) {
  const cls = (base, o, keys) => base + keys.filter(k => o[k] != null).map(k => ' ' + k[0] + '-' + o[k]).join('');
  switch (v.k) {
    case 'row': case 'col': {
      const w = el('div', { className: cls('wg-' + v.k, v, ['align', 'justify']) + (v.wrap ? ' wrap' : '') }, v.kids.map(widgetDom));
      if (v.gap != null) w.style.gap = v.gap + 'px';
      return w;
    }
    case 'text': case 'big': {
      const w = el('div', { className: cls('wg-' + v.k, v, ['size', 'tone', 'weight', 'align']) + (v.lines ? ' clamp' : ''), textContent: v.text });
      if (v.lines) w.style.webkitLineClamp = String(v.lines);
      return w;
    }
    case 'icon': return el('span', { className: cls('wg-icon', v, ['size']), textContent: v.text, ariaHidden: 'true' });
    case 'bar': {
      const pct = Math.round(v.value * 100);
      const bar = el('div', { className: cls('wg-bar', v, ['tone']), role: 'progressbar', ariaValueNow: String(pct), ariaValueMin: '0', ariaValueMax: '100', ariaLabel: v.label || pct + '%' },
        el('i', { style: { width: pct + '%' } }));
      return v.label ? el('div', { className: 'wg-barw' }, el('div', { className: 'wg-text s-s t-muted', textContent: v.label }), bar) : bar;
    }
    case 'link': return el('a', { className: cls('wg-link', v, ['size', 'tone', 'weight']), href: v.href, rel: 'noopener noreferrer', textContent: v.text, title: v.href });
    case 'hr': return el('hr', { className: 'wg-hr' });
    case 'space': { const s = el('div', { className: 'wg-space' }); s.style.height = v.size + 'px'; return s; }
  }
  return el('span');
}
function widgetErr(errors) {
  return el('div', { className: 'wg-err', role: 'alert' }, el('b', { textContent: i18n('卡片内容有问题') }),
    el('ul', {}, errors.slice(0, 4).map(e => el('li', { textContent: wgMsg(e) }))),
    errors.length > 4 ? el('small', { textContent: i18nf('还有 {0} 处', errors.length - 4) }) : null);
}
function widgetFill(box, b, d) {
  const c = HBWidget.compile(wgSpec(b));
  if (!c.ok) { if (box.__wsig !== 'err') { box.replaceChildren(widgetErr(c.errors)); box.__wsig = 'err'; } return; }
  const r = HBWidget.render(c.spec, { now: +d }, { lang: LANG === 'en' ? 'en' : 'zh-CN' });
  const sig = r.ok ? JSON.stringify(r.tree) : 'rerr:' + JSON.stringify(r.errors);
  if (sig === box.__wsig) return;
  box.__wsig = sig;
  box.replaceChildren(...(r.ok ? [r.tree ? widgetDom(r.tree) : el('span')] : [widgetErr(r.errors)]));
  box.__wnow = c.usesNow;
}
function widgetEl(b) { const box = el('div', { className: 'wg' }); widgetFill(box, b, new Date()); return box; }
function widgetUpdate(box, n, d) { if (box.__wnow) widgetFill(box, n, d); }

/* ================= 顶栏（Gmail、图片、应用、头像） ================= */
let avatarImage = '', folderAnim = null;
const FOLDER_SVG = '<svg viewBox="0 0 24 24"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
const folderIcon = () => { const s = el('span', { className: 'fi' }); s.innerHTML = FOLDER_SVG; return s; };
let menus = [];
function closeMenus(from = 0) {
  menus.splice(from).forEach(m => m && m.el.remove());
  if (from === 0) $$('.bm-btn.on').forEach(b => b.classList.remove('on'));
}
async function openMenu(nodeId, x, y, level, altX) {
  const kids = Array.isArray(nodeId) ? nodeId : await BM.getChildren(nodeId);
  if (Array.isArray(nodeId)) nodeId = 'more';
  closeMenus(level);
  const m = el('div', { className: 'bm-menu', onclick: (e) => e.stopPropagation() });
  if (!kids.length) m.append(el('div', { className: 'bm-item muted', textContent: i18n('（空）') }));
  for (const k of kids) {
    if (k.url) {
      m.append(el('a', { className: 'bm-item', href: k.url, title: (k.title || '') + '\n' + k.url, onmouseenter: () => { closeMenus(level + 1); $$('.bm-item.open', m).forEach(x => x.classList.remove('open')); } },
        smallIcon(k.url, k.title), el('span', { className: 't', textContent: k.title || k.url })));
    } else {
      const it = el('div', { className: 'bm-item' }, folderIcon(), el('span', { className: 't', textContent: k.title }), el('span', { className: 'arr', textContent: '›' }));
      const open = () => {
        if (menus[level + 1]?.nodeId === k.id) return;
        $$('.bm-item.open', m).forEach(x => x.classList.remove('open')); it.classList.add('open');
        const r = it.getBoundingClientRect();
        openMenu(k.id, r.right + 4, r.top - 7, level + 1, r.left - 4);
      };
      it.addEventListener('mouseenter', open); it.addEventListener('click', open);
      m.append(it);
    }
  }
  m.style.visibility = 'hidden';
  document.body.append(m);
  const r = m.getBoundingClientRect();
  let left = x, top = y;
  if (left + r.width > innerWidth - 8) left = altX !== undefined ? altX - r.width : innerWidth - r.width - 8;
  if (top + r.height > innerHeight - 8) top = Math.max(8, innerHeight - r.height - 8);
  Object.assign(m.style, { left: Math.max(8, left) + 'px', top: top + 'px', visibility: '' });
  menus[level] = { el: m, nodeId };
}
async function fillBookmarkBar(box) {
  const items = await barKids();
  box.replaceChildren(...items.map(k => {
    if (k.url) return el('a', { className: 'bm-btn', href: k.url, title: k.title, _node: k }, smallIcon(k.url, k.title), el('span', { textContent: k.title }));
    const b = el('button', { className: 'bm-btn', title: k.title, _node: k }, folderIcon(), el('span', { textContent: k.title }));
    const show = () => { $$('.bm-btn.on').forEach(x => x.classList.remove('on')); b.classList.add('on'); const r = b.getBoundingClientRect(); openMenu(k.id, r.left, r.bottom + 4, 0); };
    b.addEventListener('click', (e) => { e.stopPropagation(); if (menus[0]?.nodeId === k.id) closeMenus(0); else show(); });
    b.addEventListener('mouseenter', () => { if (menus[0] && menus[0].nodeId !== k.id) show(); });
    return b;
  }));
  requestAnimationFrame(() => fitBar(box));
}
/* 放不下的书签按钮从右往左收进「»」菜单 */
function fitBar(box) {
  if (!box || !box.isConnected) return;
  const btns = $$('.bm-btn:not(.bm-more)', box);
  btns.forEach(x => { x.hidden = false; });
  $('.bm-more', box)?.remove();
  if (box.scrollWidth <= box.clientWidth + 1) return;
  const more = el('button', { className: 'bm-btn bm-more', title: i18n('更多书签'), textContent: '»' });
  box.append(more);
  for (let i = btns.length - 1; i >= 0 && box.scrollWidth > box.clientWidth + 1; i--) btns[i].hidden = true;
  const rest = btns.filter(x => x.hidden).map(x => x._node);
  const show = () => { $$('.bm-btn.on').forEach(x => x.classList.remove('on')); more.classList.add('on'); const r = more.getBoundingClientRect(); openMenu(rest, r.left, r.bottom + 4, 0); };
  more.addEventListener('click', (e) => { e.stopPropagation(); if (menus[0]?.nodeId === 'more') closeMenus(0); else show(); });
  more.addEventListener('mouseenter', () => { if (menus[0] && menus[0].nodeId !== 'more') show(); });
}
addEventListener('scroll', () => document.documentElement.classList.toggle('scrolled', scrollY > 4), { passive: true });
let fitT = null;
const fitBars = () => $$('.tb-left').forEach(fitBar);
addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(fitBars, 80); });

/* 顶栏里的东西现在都是普通模块：书签栏、链接、应用菜单、头像 */
R.bmbar = (b) => { const box = el('div', { className: 'tb-left' }); fillBookmarkBar(box); return box; };
R.link = (b) => el('a', { className: 'tb-link' + (b.look === 'pill' ? ' pill' : ''), href: b.url || '#' },
  b.look === 'icon' && /^https?:/.test(b.url || '') ? smallIcon(b.url, b.text) : null, el('span', { textContent: b.text || b.url }));
const APPS_SVG = '<svg viewBox="0 0 24 24"><path d="M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/></svg>';
function closeApps() { $$('.apps').forEach(p => p.remove()); }
R.apps = (b) => {
  const btn = el('button', { className: 'tb-icon', title: i18n('Google 应用'), innerHTML: APPS_SVG });
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const host = btn.closest('.node'), open = host.querySelector(':scope > .apps');
    closeApps(); closeMenus(0);
    if (open) return;
    const panel = el('div', { className: 'apps glassy', onclick: (ev) => ev.stopPropagation() },
      GOOGLE_APPS.map(([n, u, ic]) => el('a', { href: u, className: 'app' }, appIcon(n, u, ic), el('span', { textContent: n }))));
    host.append(panel);
    const r = panel.getBoundingClientRect();
    if (r.left < 8) Object.assign(panel.style, { left: '0', right: 'auto' });
  });
  return btn;
};
R.avatar = (b) => {
  const src = avatarSrc(b);
  const face = src ? el('img', { src, alt: '', referrerPolicy: 'no-referrer' }) : avatarFace(b);
  if (src) face.onerror = () => face.replaceWith(avatarFace(b));
  const s = (b.size || 32) + 'px';
  face.style.width = s; face.style.height = s; face.style.fontSize = Math.round((b.size || 32) * 0.46) + 'px';
  return el('a', { className: 'tb-avatar', href: b.href || '#', title: i18n('账号'), style: { width: `calc(${s} + 8px)`, height: `calc(${s} + 8px)` } }, face);
};
document.addEventListener('click', () => { closeMenus(0); closeApps(); });
addEventListener('blur', () => closeMenus(0));
addEventListener('resize', () => closeMenus(0));

/* ---------- 日历 ---------- */
const calShift = {};
function parseEvents(s) {
  const out = [];
  for (const line of String(s || '').split('\n')) {
    const m = line.trim().match(/^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})\s+(.+)$/);
    if (m) out.push({ y: m[1] ? +m[1] : null, m: +m[2], d: +m[3], t: m[4].trim() });
  }
  return out;
}
const evOn = (evs, y, m, d) => evs.filter(e => (e.y === null || e.y === y) && e.m === m && e.d === d);
R.calendar = (b) => {
  const now = new Date(), sh = calShift[b.id] || 0;
  const first = new Date(now.getFullYear(), now.getMonth() + sh, 1);
  const Y = first.getFullYear(), M = first.getMonth();
  const evs = parseEvents(b.events);
  const box = el('div', { className: 'cal' });
  const go = (d) => (e) => { e.stopPropagation(); calShift[b.id] = d === 0 ? 0 : sh + d; box.replaceWith(R.calendar(b)); };
  box.append(el('div', { className: 'cal-head' },
    el('strong', { textContent: first.toLocaleDateString(LOCALE, { year: 'numeric', month: 'long' }) }),
    sh ? el('button', { className: 'cal-today', textContent: i18n('今天'), onclick: go(0) }) : null,
    el('button', { innerHTML: ico('chevl'), title: i18n('上个月'), onclick: go(-1) }),
    el('button', { innerHTML: ico('chevr'), title: i18n('下个月'), onclick: go(1) })));
  const ws = +b.weekStart || 0;
  // 2023-01-01 是星期日
  const grid = el('div', { className: 'cal-grid' }, [...Array(7)].map((_, i) => el('span', { className: 'cal-wd', textContent: new Date(2023, 0, 1 + ((i + ws) % 7)).toLocaleDateString(LOCALE, { weekday: 'narrow' }) })));
  const lead = (first.getDay() - ws + 7) % 7, days = new Date(Y, M + 1, 0).getDate();
  for (let i = 0; i < lead; i++) grid.append(el('span'));
  for (let d = 1; d <= days; d++) {
    const ev = evOn(evs, Y, M + 1, d), wd = new Date(Y, M, d).getDay();
    grid.append(el('span', { className: 'cal-d' + (sh === 0 && d === now.getDate() ? ' today' : '') + (ev.length ? ' ev' : '') + (wd === 0 || wd === 6 ? ' we' : ''), title: ev.map(e => e.t).join(' / '), textContent: d }));
  }
  box.append(grid);
  if (b.upcoming && evs.length) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), next = [];
    for (let i = 0; i < 400 && next.length < b.upcoming; i++) {
      const d = new Date(today); d.setDate(d.getDate() + i);
      evOn(evs, d.getFullYear(), d.getMonth() + 1, d.getDate()).forEach(e => next.push([d, e.t, i]));
    }
    if (next.length) box.append(el('div', { className: 'cal-up' }, next.slice(0, b.upcoming).map(([d, t, i]) => el('div', {},
      el('b', { textContent: t }), el('span', { textContent: i === 0 ? i18n('今天') : i === 1 ? i18n('明天') : i18nf('{0} 天后', i) }),
      el('small', { textContent: d.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric' }) })))));
  }
  return box;
};

/* ---------- 新闻（RSS / Atom） ---------- */
const RSS_TTL = 30 * 60e3;
let rssStore = null;
const rssLoading = {};
async function rssGet(url) {
  rssStore = rssStore || (await chrome.storage.local.get('rssCache')).rssCache || {};
  const c = rssStore[url];
  if (c && Date.now() - c.at < RSS_TTL) return c;
  if (!rssLoading[url]) rssLoading[url] = (async () => {
    try {
      const doc = new DOMParser().parseFromString(await HBNet.fetchChecked(url, { as: 'text', cache: 'no-cache' }), 'text/xml');
      if (doc.querySelector('parsererror')) throw new Error(i18n('不是 RSS / Atom 格式'));
      const src = (doc.querySelector('channel > title, feed > title')?.textContent || new URL(url).hostname).trim();
      const items = [...doc.querySelectorAll('item, entry')].slice(0, 40).map(it => {
        const q = (s) => it.querySelector(s);
        const ln = q('link[rel="alternate"]')?.getAttribute('href') || q('link[href]')?.getAttribute('href') || q('link')?.textContent || q('guid')?.textContent || '';
        const dt = q('pubDate')?.textContent || q('published')?.textContent || q('updated')?.textContent || '';
        return { t: (q('title')?.textContent || '').trim(), u: ln.trim(), d: (dt && Date.parse(dt)) || 0 };
      }).filter(x => x.t && /^https?:/.test(x.u));
      const rec = { at: Date.now(), src, items };
      rssStore[url] = rec;
      chrome.storage.local.set({ rssCache: rssStore });
      return rec;
    } catch (err) {
      if (c) return { ...c, stale: true, err }; // 拿不到新的就先用旧的，并说明没有更新
      throw err;
    } finally { delete rssLoading[url]; }
  })();
  return rssLoading[url];
}
const feedList = (b) => String(b.feeds || '').split('\n').map(s => s.trim()).filter(s => /^https?:\/\/\S+$/.test(s));
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60e3);
  return m < 1 ? i18n('刚刚') : m < 60 ? i18nf('{0} 分钟前', m) : m < 1440 ? i18nf('{0} 小时前', Math.round(m / 60)) : i18nf('{0} 天前', Math.round(m / 1440));
}
const rssEl = async (b, ctx) => {
  const box = el('div', { className: 'rss' }, b.title ? el('h4', { textContent: b.title }) : null);
  const feeds = feedList(b);
  if (!feeds.length) { box.append(el('div', { className: 'empty', textContent: i18n('在右侧填写 RSS 地址，一行一个') })); return box; }
  const origins = [...new Set(feeds.map(u => new URL(u).origin + '/*'))];
  const allowed = chrome.permissions ? await chrome.permissions.contains({ origins }).catch(() => false) : true;
  if (!allowed) {
    box.append(el('div', { className: 'empty' },
      el('p', { textContent: i18n('读取新闻需要你允许 Homebase 访问这些网站：') }),
      el('p', { className: 'rss-origins', textContent: origins.map(o => o.replace('/*', '')).join('\n') }),
      el('button', { className: 'hb-btn', textContent: i18n('允许读取'), onclick: async (e) => {
        e.stopPropagation();
        if (await chrome.permissions.request({ origins }).catch(() => false)) renderSoon();
      } })));
    return box;
  }
  const list = el('div', { className: 'rss-list' }, el('div', { className: 'wx-loading', textContent: i18n('正在获取新闻…') }));
  box.append(list);
  Promise.allSettled(feeds.map(rssGet)).then(rs => {
    if (ctx && !ctx.alive()) return; // 等结果的时候页面重画了：这个元素已经不在页面上（HB-043）
    const items = rs.filter(r => r.status === 'fulfilled').flatMap(r => r.value.items.map(x => ({ ...x, s: r.value.src })));
    if (feeds.length > 1) items.sort((a, z) => z.d - a.d);
    const err = rs.find(r => r.status === 'rejected')?.reason;
    const stale = rs.filter(r => r.status === 'fulfilled' && r.value.stale);
    list.replaceChildren(...items.slice(0, b.count).map(x => el('a', { className: 'rss-a', href: x.u },
      el('span', { className: 'rss-t', textContent: x.t }),
      b.meta ? el('small', { textContent: [feeds.length > 1 ? x.s : '', x.d ? ago(x.d) : ''].filter(Boolean).join(' · ') }) : null)));
    if (!items.length) list.append(err ? errBox(i18n('新闻获取失败：') + netMsg(err), renderSoon) : el('div', { className: 'empty', textContent: i18n('没有内容') }));
    else if (err || stale.length) {
      const n = rs.filter(r => r.status === 'rejected').length + stale.length;
      list.prepend(staleNote(i18nf('{0} 个订阅源没有更新（{1}）', n, netMsg(err || stale[0].value.err)), renderSoon));
    }
  });
  return box;
};

/* ---------- 数据卡（HB-046，core/datasrc.js） ----------
   读一个网址（只要这一个网站的权限，用户点「允许读取」才申请），不带 Cookie 和来源网址，最多 256 KB、10 秒；
   结果存在 storage.local 的 dataCache（按刷新间隔算新旧，拿不到新的就先显示旧的并说明），交给自定义卡片的 src 显示。
   权限没给、地址不对、读不到，都只影响这张卡片 */
function dataDemo() {
  return JSON.stringify({ view: { col: [
    { text: "{{ src.title || src.name || src.full_name | default:'" + i18n('数据') + "' }}", weight: 'bold' },
    { text: '{{ src.description || src.summary || (src.lines | first) }}', tone: 'muted', size: 's', lines: 3 },
  ], gap: 6 } }, null, 2);
}
/* 示例（HB-047）：GitHub 仓库（公开接口，不用登录）、JSON 数值、日程（ICS） */
const DATA_SAMPLES = {
  github: () => ({ as: 'json', refresh: '30', spec: JSON.stringify({ view: { col: [
    { row: [{ link: '{{ src.html_url }}', label: '{{ src.full_name }}', weight: 'bold' }, { text: '★ {{ src.stargazers_count | num }}', tone: 'muted' }], justify: 'between' },
    { text: '{{ src.description }}', size: 's', tone: 'muted', lines: 2, when: 'src.description' },
    { row: [{ text: i18nf('{0} 个未关闭', '{{ src.open_issues_count | num }}'), size: 'xs', tone: 'muted' }, { text: i18nf('{0} 个复刻', '{{ src.forks_count | num }}'), size: 'xs', tone: 'muted' },
      { text: i18nf('最近提交 {0}', '{{ src.pushed_at | rel }}'), size: 'xs', tone: 'muted' }], gap: 12, wrap: true },
  ], gap: 6 } }, null, 2) }),
  number: () => ({ as: 'json', spec: JSON.stringify({ view: { col: [
    { text: "{{ src.label || src.name | default:'" + i18n('数值') + "' }}", size: 's', tone: 'muted' },
    { big: '{{ src.value | num }}' },
    { text: '{{ src.unit }}', size: 's', tone: 'muted', when: 'src.unit' },
  ], gap: 2 } }, null, 2) }),
  ics: () => ({ as: 'ics', refresh: '60', spec: JSON.stringify({ view: { col: [
    { text: i18n('接下来'), weight: 'bold', size: 's' },
    { list: 'src.events', max: 5, empty: i18n('最近没有日程'), item: { row: [
      { text: "{{ it.start | date:'M/D' }}{{ it.allDay ? '' : ' ' + (it.start | time) }}", size: 's', tone: 'muted' },
      { text: '{{ it.title }}', size: 's', lines: 1 }], gap: 8, align: 'baseline' } },
  ], gap: 6 } }, null, 2) }),
};
/* 本机密钥（HB-047）：地址里的 {key} 用它代替。存在 storage.local 的 dataSecrets（按模块 id），不在布局里，所以不同步、不导出、不进备份和截图 */
let dataSecrets = null;
async function dataSecretsGet() { return dataSecrets = dataSecrets || (await chrome.storage.local.get('dataSecrets')).dataSecrets || {}; }
async function dataSecretSet(id, v) {
  const s = { ...(await dataSecretsGet()) };
  if (v && v.trim()) s[id] = v.trim().slice(0, 2000); else delete s[id];
  dataSecrets = s; await chrome.storage.local.set({ dataSecrets: s });
}
/* 删掉的数据卡留下的密钥：打开页面几秒后清掉。只要卡片 id 还出现在当前布局或任何空间里就保留（宁可多留，不误删） */
async function dataSecretsPrune() {
  const s = await dataSecretsGet(), ids = Object.keys(s);
  if (!ids.length) return;
  const all = JSON.stringify(root) + JSON.stringify(spaces);
  const gone = ids.filter(id => !all.includes(JSON.stringify(id)));
  if (!gone.length) return;
  const keep = { ...s }; for (const id of gone) delete keep[id];
  dataSecrets = keep; await chrome.storage.local.set({ dataSecrets: keep });
}
function dataEdit(n, ch) {
  const repo = el('input', { type: 'text', placeholder: i18n('作者/仓库，例如 octocat/Hello-World'), ariaLabel: i18n('GitHub 仓库'), className: 'dc-repo' });
  const use = (k, extra) => { Object.assign(n, DATA_SAMPLES[k](), extra || {}); ch({}, false); };
  const gh = el('button', { className: 'b', textContent: i18n('GitHub 仓库'), onclick: () => {
    const v = repo.value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(v)) { toast(i18n('请填「作者/仓库」，例如 octocat/Hello-World')); repo.focus(); return; }
    use('github', { url: 'https://api.github.com/repos/' + v });
  } });
  const sec = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: i18n('没有就空着'), ariaLabel: i18n('本机密钥') });
  dataSecretsGet().then(s => { sec.value = s[n.id] || ''; });
  sec.addEventListener('change', async () => { await dataSecretSet(n.id, sec.value); renderNodeSoon(n.id); });
  return [
    el('div', { className: 'f wide dc-key' }, el('span', { textContent: i18n('本机密钥') }), sec,
      el('small', { className: 'hint', textContent: i18n('私密日历地址、API key 这类东西填在这里，地址里写 {key} 代替它。只存在这台电脑：不同步、不导出、不进备份。') })),
    el('h5', { textContent: i18n('从示例开始') }),
    el('div', { className: 'btns dc-samples' }, repo, gh,
      el('button', { className: 'b', textContent: i18n('JSON 数值'), onclick: () => use('number') }),
      el('button', { className: 'b', textContent: i18n('日程（ICS）'), onclick: () => use('ics') })),
    el('p', { className: 'hint', textContent: i18n('示例会换掉「怎么显示」，可以撤销。GitHub 用公开接口，不用登录（每小时最多 60 次，默认 30 分钟读一次）。') }),
  ];
}
let dataStore = null;
const dataLoading = {};
async function dataCache() { return dataStore = dataStore || (await chrome.storage.local.get('dataCache')).dataCache || {}; }
async function dataLoad(url, as, k = HBData.key(url, as)) {
  if (!dataLoading[k]) dataLoading[k] = (async () => {
    try {
      const raw = await HBNet.fetchChecked(url, { ...HBData.FETCH, as: as === 'json' ? 'json' : 'text', maxBytes: HBData.MAX_BYTES, timeout: HBData.TIMEOUT });
      const rec = { at: Date.now(), data: HBData.shape(raw, as, Date.now()) };
      dataStore = HBData.put(await dataCache(), k, rec, Date.now());
      chrome.storage.local.set({ dataCache: dataStore });
      return rec;
    } finally { delete dataLoading[k]; }
  })();
  return dataLoading[k];
}
function dataDraw(box, b, rec, note) {
  const c = HBWidget.compile(typeof b.spec === 'string' ? b.spec : '');
  const kids = [];
  if (note) kids.push(note);
  if (!c.ok) kids.push(widgetErr(c.errors));
  else {
    const r = HBWidget.render(c.spec, { now: Date.now(), src: rec ? rec.data : null }, { lang: LANG === 'en' ? 'en' : 'zh-CN' });
    kids.push(r.ok ? (r.tree ? widgetDom(r.tree) : el('span')) : widgetErr(r.errors));
  }
  if (b.meta && rec) kids.push(el('small', { className: 'dc-meta', textContent: i18nf('更新于 {0}', LANG === 'en' ? ago(rec.at).replace(/^Just/, 'just') : ago(rec.at)) })); // 英文句中小写：Updated just now
  const sig = JSON.stringify([rec && rec.at, note ? note.textContent : '', kids.map(k => k.outerHTML)]);
  if (sig === box.__dsig) return;
  box.__dsig = sig; box.__drec = rec; box.__dnow = c.ok && c.usesNow;
  box.replaceChildren(...kids);
}
async function dataFetchInto(box, b, url, ctx, old) {
  box.__dtry = Date.now();
  try {
    const rec = await dataLoad(url, b.as, box.__dkey);
    if (ctx && !ctx.alive()) return;
    dataDraw(box, b, rec, null);
  } catch (err) {
    if (ctx && !ctx.alive()) return;
    if (old) dataDraw(box, b, old, staleNote(i18nf('没有更新（{0}）', netMsg(err)), renderSoon));
    else { box.__dsig = 'err'; box.replaceChildren(errBox(i18n('数据读取失败：') + netMsg(err), renderSoon)); }
  }
}
const dataEl = async (b, ctx) => {
  const box = el('div', { className: 'wg dcard' }); // wg：卡片的样式（大小、颜色、粗细）都挂在 .wg 下面
  const raw = String(b.url || '').trim();
  if (!raw) { box.append(el('div', { className: 'empty', textContent: i18n('在右侧填写数据地址（https://…）') })); return box; }
  const f = HBData.fill(raw, raw.includes('{key}') ? (await dataSecretsGet())[b.id] : '');
  if (!f.url) {
    const why = { 'secret': i18nf('地址里像是有密钥（{0}）。地址会随布局同步和分享，所以不读：请把密钥填到「本机密钥」里，地址里写 {key}。', f.arg === 'private' ? i18n('私密日历地址') : f.arg + '=…'),
      'need-key': i18n('这个地址要用本机密钥：在右侧「本机密钥」里填上。'), 'key-in-host': i18n('{key} 只能放在网址的路径或参数里，不能放在网站名里。') }[f.error] || i18n('数据地址只能是 http:// 或 https:// 开头的网址');
    box.append(el('div', { className: 'empty', textContent: why })); return box;
  }
  const url = f.url;
  box.__dkey = HBData.key(raw, b.as); // 缓存按地址模板记，不把密钥写进缓存的键
  const origins = [HBData.originOf(url)];
  const allowed = chrome.permissions ? await chrome.permissions.contains({ origins }).catch(() => false) : true;
  if (!allowed) {
    box.append(el('div', { className: 'empty' },
      el('p', { textContent: i18n('读取数据需要你允许 Homebase 访问这个网站：') }),
      el('p', { className: 'rss-origins', textContent: origins[0].replace('/*', '') }),
      el('button', { className: 'hb-btn', textContent: i18n('允许读取'), onclick: async (e) => {
        e.stopPropagation();
        if (await chrome.permissions.request({ origins }).catch(() => false)) renderSoon();
      } })));
    return box;
  }
  box.__durl = url; box.__dctx = ctx;
  const old = (await dataCache())[box.__dkey];
  if (old) dataDraw(box, b, old, null);
  else box.append(el('div', { className: 'wx-loading', textContent: i18n('正在读取数据…') }));
  if (!HBData.isFresh(old, HBData.refreshMs(b.refresh), Date.now())) dataFetchInto(box, b, url, ctx, old);
  return box;
};
/* 每秒：卡片用到时间的重算一遍（结果变了才换）；到了刷新时间就重新读（失败的话一分钟后再试） */
function dataUpdate(box, n) {
  if (!box.__durl) return;
  const rec = box.__drec, now = Date.now();
  if (!HBData.isFresh(rec, HBData.refreshMs(n.refresh), now) && !dataLoading[box.__dkey] && now - (box.__dtry || 0) > 60e3) dataFetchInto(box, n, box.__durl, box.__dctx, rec);
  else if (box.__dnow && rec) dataDraw(box, n, rec, null);
}

/* ---------- 名言 ---------- */
const QUOTES = {
  zh: [
    ['千里之行，始于足下。', '老子'], ['知人者智，自知者明。', '老子'], ['合抱之木，生于毫末；九层之台，起于累土。', '老子'],
    ['学而不思则罔，思而不学则殆。', '孔子'], ['知之者不如好之者，好之者不如乐之者。', '孔子'], ['工欲善其事，必先利其器。', '孔子'],
    ['三人行，必有我师焉。', '孔子'], ['敏而好学，不耻下问。', '孔子'], ['不积跬步，无以至千里。', '荀子'],
    ['锲而舍之，朽木不折；锲而不舍，金石可镂。', '荀子'], ['业精于勤，荒于嬉；行成于思，毁于随。', '韩愈'],
    ['博学之，审问之，慎思之，明辨之，笃行之。', '《中庸》'], ['天行健，君子以自强不息。', '《周易》'],
    ['路漫漫其修远兮，吾将上下而求索。', '屈原'], ['纸上得来终觉浅，绝知此事要躬行。', '陆游'], ['山重水复疑无路，柳暗花明又一村。', '陆游'],
    ['长风破浪会有时，直挂云帆济沧海。', '李白'], ['读书破万卷，下笔如有神。', '杜甫'], ['会当凌绝顶，一览众山小。', '杜甫'],
    ['人生如逆旅，我亦是行人。', '苏轼'], ['竹杖芒鞋轻胜马，谁怕？一蓑烟雨任平生。', '苏轼'], ['行百里者半九十。', '《战国策》'],
    ['少壮不努力，老大徒伤悲。', '《长歌行》'], ['宝剑锋从磨砺出，梅花香自苦寒来。', '《警世贤文》'],
  ],
  en: [
    ['The journey of a thousand miles begins with one step.', 'Lao Tzu'], ['Well begun is half done.', 'Aristotle'],
    ['Happiness depends upon ourselves.', 'Aristotle'], ['It is not that we have a short time to live, but that we waste a lot of it.', 'Seneca'],
    ['Begin at once to live.', 'Seneca'], ['What stands in the way becomes the way.', 'Marcus Aurelius'],
    ['Waste no more time arguing about what a good man should be. Be one.', 'Marcus Aurelius'], ['Dwell on the beauty of life.', 'Marcus Aurelius'],
    ['No man ever steps in the same river twice.', 'Heraclitus'], ['Knowing is not enough; we must apply.', 'Goethe'],
    ['He who has a why to live can bear almost any how.', 'Nietzsche'], ['What we achieve inwardly will change outer reality.', 'Plutarch'],
    ['The best way out is always through.', 'Robert Frost'], ['Lost time is never found again.', 'Benjamin Franklin'],
    ['Energy and persistence conquer all things.', 'Benjamin Franklin'], ['To be prepared is half the victory.', 'Cervantes'],
    ['Act as if what you do makes a difference. It does.', 'William James'], ['Be not afraid of going slowly; be afraid only of standing still.', 'Chinese proverb'],
    ['Little by little does the trick.', 'Aesop'], ['Nothing will come of nothing.', 'Shakespeare'],
  ],
};
const quoteIdx = {};
R.quote = (b) => {
  const custom = String(b.custom || '').split('\n').map(s => s.trim()).filter(Boolean).map(s => { const [q, a] = s.split(/\s+[—–-]{1,2}\s*/); return [q, a || '']; });
  const pool = b.source === 'custom' && custom.length ? custom : (QUOTES[LANG] || QUOTES.zh);
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5);
  const i = quoteIdx[b.id] ?? (b.mode === 'daily' ? day : Math.floor(Math.random() * pool.length));
  quoteIdx[b.id] = i;
  const [q, a] = pool[((i % pool.length) + pool.length) % pool.length];
  const box = el('figure', { className: 'quote', title: editing ? '' : i18n('点一下换一句'), onclick: () => { if (editing) return; quoteIdx[b.id] = i + 1; box.replaceWith(R.quote(b)); } },
    el('blockquote', { textContent: q, style: { fontSize: b.size + 'px' } }),
    b.author && a ? el('figcaption', { textContent: '— ' + a }) : null);
  return box;
};

/* ---------- 世界时钟 ---------- */
function tzMinutes(z, d) { // 这个时区比 UTC 快多少分钟
  const p = new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(d);
  const g = (k) => +p.find(x => x.type === k).value;
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - Math.floor(d.getTime() / 6e4) * 6e4) / 6e4);
}
function tzLabel(z, d) {
  const diff = tzMinutes(z, d) + d.getTimezoneOffset();
  const local = d.getHours() * 60 + d.getMinutes() + diff;
  const day = local >= 1440 ? i18n('明天') : local < 0 ? i18n('昨天') : '';
  const h = +(diff / 60).toFixed(2); // 尼泊尔、查塔姆这类差 15 分钟的也写准：−2.25、+5.75
  return [diff === 0 ? i18n('本地时间') : i18nf('{0} 小时', (h > 0 ? '+' : '') + h), day].filter(Boolean).join(' · ');
}
R.worldclock = (b) => {
  const rows = String(b.zones || '').split('\n').map(s => s.split('=').map(x => x.trim())).filter(([n, z]) => n && z);
  const box = el('div', { className: 'wc' + (b.look === 'list' ? ' list' : '') });
  for (const [n, z] of rows) {
    let ok = true;
    try { new Intl.DateTimeFormat('en', { timeZone: z }); } catch (_) { ok = false; }
    box.append(el('div', { className: 'wc-i' }, el('span', { className: 'wc-n', textContent: n }),
      ok ? el('span', { className: 'wc-t', dataset: { tz: z, h24: b.hour24 ? '1' : '0' } }) : el('small', { className: 'wc-d', textContent: i18nf('「{0}」不是有效的时区', z) }),
      ok ? el('small', { className: 'wc-d' }) : null));
  }
  if (!rows.length) box.append(el('div', { className: 'empty', textContent: i18n('在右侧填写城市和时区') }));
  return box;
};
function tickWorld(d) {
  for (const x of $$('[data-tz]')) {
    const z = x.dataset.tz;
    x.textContent = d.toLocaleTimeString(LOCALE, { timeZone: z, hour: '2-digit', minute: '2-digit', hour12: x.dataset.h24 !== '1' });
    if (x.nextElementSibling) x.nextElementSibling.textContent = tzLabel(z, d);
  }
}

/* ---------- 今日专注 ---------- */
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
R.focus = (b) => {
  const f = b.focus && b.focus.date === todayKey() && b.focus.text ? b.focus : null;
  const box = el('div', { className: 'focus' });
  if (!f) {
    const inp = el('input', { className: 'focus-in', placeholder: i18n('写下来，回车确认'), onclick: (e) => e.stopPropagation(),
      onkeydown: (e) => { if (e.key === 'Enter' && !imeBusy(e) && inp.value.trim()) { b.focus = { date: todayKey(), text: inp.value.trim(), done: false }; save(); renderSoon(); } } });
    box.append(el('div', { className: 'focus-q', textContent: b.prompt, style: { fontSize: b.size + 'px' } }), inp);
    return box;
  }
  box.append(el('div', { className: 'focus-k', textContent: i18n('今天') }),
    el('div', { className: 'focus-row' + (f.done ? ' done' : '') },
      el('button', { className: 'todo-cb' + (f.done ? ' on' : ''), innerHTML: ico('check'), title: f.done ? i18n('标为未完成') : i18n('完成'),
        onclick: (e) => { e.stopPropagation(); f.done = !f.done; save(); renderSoon(); } }),
      el('span', { className: 'focus-t', textContent: f.text, style: { fontSize: b.size + 'px' } }),
      el('button', { className: 'focus-x', innerHTML: ico('x'), title: i18n('清除'), onclick: (e) => { e.stopPropagation(); b.focus = null; save(); renderSoon(); } })),
    ...(f.done ? [el('div', { className: 'focus-ok', textContent: i18n('做到了，真棒 🎉') })] : []));
  return box;
};

/* ================= 分页容器 ================= */
let tabState = {};
try { tabState = JSON.parse(localStorage.getItem('hbTabs') || '{}'); } catch (_) {}
const tabPages = (n) => editing ? n.kids : n.kids.filter(k => !k.lay.hide);
function tabActive(n) { const ps = tabPages(n); return Math.max(0, ps.findIndex(k => k.id === tabState[n.id])); }
const pageBox = (name) => box(name, { disp: 'grid', cols: 12, gap: 20, cgap: 20, items: 'start', stack: true }, []);
async function setTab(n, i) {
  const pg = tabPages(n)[i]; if (!pg) return;
  tabState[n.id] = pg.id;
  try { localStorage.setItem('hbTabs', JSON.stringify(tabState)); } catch (_) {}
  const old = $(`.node[data-id="${n.id}"]`), L = locate(n.id);
  if (!old || !L) return render();
  const nw = await nodeEl(n, L.p);
  if (nw) { old.replaceWith(nw); nw.querySelector(':scope > .node')?.classList.add('tab-in'); tick(); }
}
/* 选中分页里某个模块时，切到它所在的那一页 */
function revealInTabs(id) {
  let L = locate(id), changed = false;
  while (L?.p) {
    if (L.p.type === 'tabs' && tabPages(L.p)[tabActive(L.p)] !== L.n) { tabState[L.p.id] = L.n.id; changed = true; }
    L = locate(L.p.id);
  }
  return changed;
}
async function tabsEl(n) {
  const w = el('div', { className: 'node box tabset' });
  const ps = tabPages(n), ai = tabActive(n);
  const bar = el('div', { className: `tabbar look-${n.look || 'pill'} ta-${n.tabAlign || 'center'}` },
    ps.map((k, i) => el('button', { className: i === ai ? 'on' : '', textContent: n.look === 'dots' ? '' : nodeName(k), title: nodeName(k),
      onclick: (e) => { e.stopPropagation(); if (i !== ai) setTab(n, i); } })));
  let body = null;
  if (ps[ai]) {
    try { body = await nodeEl(ps[ai], n); }
    catch (err) { body = brokenNode(ps[ai], n, err); }
  }
  if (!ps.length) w.append(el('div', { className: 'box-empty' }, editing ? i18n('分页里还没有页面：在右侧点「添加一页」') : ''));
  else if (n.place === 'bottom') w.append(...[body, bar].filter(Boolean));
  else w.append(...[bar, body].filter(Boolean));
  return w;
}

/* ================= 窄屏 ================= */
/* 预览宽度（HB-021）：0 = 不预览。只改编辑时画布的宽度，不改设置，退出编辑就恢复 */
let pvNarrow = false, pvWidth = 0;
const PV_WIDTHS = [900, 600, 390];
/* 页面实际有多宽：编辑时要把侧栏占掉的宽度加回来，否则窗口不太宽时（比如 1024），一进编辑就变成窄屏排列，
   编辑的和实际看到的不一样（HB-021）；预览时就是预览的宽度 */
function realPageWidth() {
  const p = $('#page'); if (!p) return 0;
  if (pvWidth) return pvWidth;
  return p.clientWidth + (editing ? parseFloat(getComputedStyle(document.body).paddingRight) || 0 : 0);
}
function checkNarrow() { if ($('#page')) document.documentElement.classList.toggle('narrow', realPageWidth() < (page.narrow || 720)); }
new ResizeObserver(checkNarrow).observe($('#page'));
/* 画布现在能放下多宽的预览（侧栏收起后更宽） */
function canvasRoom() { const p = $('#page'); return p ? p.parentElement.clientWidth - (parseFloat(getComputedStyle(document.body).paddingLeft) || 0) - (parseFloat(getComputedStyle(document.body).paddingRight) || 0) : 0; }
function setPreview(w) {
  pvWidth = w || 0; pvNarrow = !!pvWidth;
  const h = document.documentElement;
  h.classList.toggle('pv-narrow', pvNarrow);
  if (pvNarrow) h.style.setProperty('--pv-w', pvWidth + 'px'); else h.style.removeProperty('--pv-w');
  checkNarrow(); setTimeout(checkNarrow, 50); renderSide();
}
/* 「预览宽度」：实际 / 900 / 600 / 390。放不下的宽度不能选，并说明原因 */
function previewControls() {
  const room = canvasRoom(), real = Math.round(realPageWidth()), th = page.narrow || 720;
  const opt = (w, label) => {
    const fit = !w || w <= room;
    const b = el('button', { className: pvWidth === w ? 'on' : '', textContent: label, disabled: !fit, title: fit ? '' : i18n('画布放不下这个宽度：收起编辑面板或把窗口拉宽'), onclick: () => setPreview(w) });
    b.setAttribute('aria-pressed', String(pvWidth === w));
    return b;
  };
  return [
    el('h5', { textContent: i18n('预览宽度') }),
    el('div', { className: 'seg pvw', role: 'group', ariaLabel: i18n('预览宽度') }, opt(0, i18n('实际')), ...PV_WIDTHS.map(w => opt(w, String(w)))),
    el('p', { className: 'hint pvnote', role: 'status', textContent: [pvWidth ? i18nf('正在按 {0} px 宽预览。', pvWidth) : i18nf('页面实际宽度 {0} px。', real),
      real < th ? i18nf('窄于 {0} px，按窄屏排列。', th) : i18nf('窄于 {0} px 时按窄屏排列。', th), i18n('预览只改编辑时看到的宽度，不改设置。')].join(/^zh/i.test(LOCALE) ? '' : ' ') }),
  ];
}
/* 放不下当前预览宽度时（窗口变窄、展开侧栏）退出预览，免得画布被裁掉一块 */
function fitPreview() { if (pvWidth && pvWidth > canvasRoom()) { setPreview(0); toast(i18n('画布放不下这个预览宽度，已退出预览')); } }

/* ================= 编辑面板收起（HB-021） =================
   收起后只剩一条窄边（展开、撤销、重做、完成），画布拿回宽度。点过就记在本机（localStorage.hbSideMin，不进配置）；
   没点过时，窗口窄于 900 自动收起 */
let sideMinPref = null;
try { const v = localStorage.getItem('hbSideMin'); if (v === '1' || v === '0') sideMinPref = v === '1'; } catch (_) {}
const SIDE_AUTO_MIN = 900;
const sideMin = () => sideMinPref ?? innerWidth < SIDE_AUTO_MIN;
function applySideMin() {
  const on = editing && sideMin(), h = document.documentElement, was = h.classList.contains('side-min');
  h.classList.toggle('side-min', on);
  const b = $('#sideMinBtn');
  if (b) { const t = on ? i18n('展开编辑面板') : i18n('收起编辑面板'); b.title = t; b.setAttribute('aria-label', t); b.setAttribute('aria-expanded', String(!on)); b.replaceChildren(icoNode(on ? 'chevl' : 'chevr')); }
  if (on && !was && $('#side').contains(document.activeElement) && !document.activeElement.closest('.side-head')) b?.focus(); // 焦点在收起的内容里时移到展开按钮
  if (on !== was) { setTimeout(fitBars, 320); if (!on) setTimeout(fitPreview, 50); }
}
function setSideMin(on) { sideMinPref = on; try { localStorage.setItem('hbSideMin', on ? '1' : '0'); } catch (_) {} applySideMin(); }
let pvResizeT = 0;
addEventListener('resize', () => {
  if (sideMinPref === null) applySideMin();
  if (!editing) return;
  fitPreview();
  clearTimeout(pvResizeT); pvResizeT = setTimeout(() => { if (editing && tab === 'page' && !selId && !$('#side').contains(document.activeElement)) renderSide(); }, 250); // 更新「页面实际宽度」和能选的预览宽度
});
{
  const b = el('button', { id: 'sideMinBtn', className: 'mini', onclick: () => setSideMin(!sideMin()) });
  b.setAttribute('aria-controls', 'sideBody');
  $('#side .side-acts').prepend(b);
}

/* ================= 我的模板 / 导出导入单个模块 ================= */
let myTpl = [];
function download(name, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function saveTpl(n) {
  const node = clone(n); delete node.role;
  myTpl.unshift({ id: uid(), name: nodeName(n), at: Date.now(), node });
  chrome.storage.local.set({ myTpl });
  toast(i18nf('已存为模板「{0}」，在「添加模块」里能找到', nodeName(n)));
}
function delTpl(id) { myTpl = myTpl.filter(x => x.id !== id); chrome.storage.local.set({ myTpl }); renderSide(); }
function useTpl(x) { const n = norm(reId(clone(x.node))); if (n) addNode(n.type, n); }
/* 模板文件（HB-034，格式见 core/template.js）：导出的组件带上名字、版本、用到的模块和需要的权限；
   导入前先检查，有这个版本不认识的模块、要求更新的版本、需要权限或网站时，先列出来让用户确认 */
const tplCtx = () => ({ types: Object.keys(TYPES), appVersion: appVersion(), ...themeCtx() });
const exportNode = (n) => download(`homebase-${n.type}.json`, HBTpl.build('component', { node: n }, { name: nodeName(n), appVersion: appVersion() }));
const PERM_NAME = { history: () => i18n('浏览记录'), topSites: () => i18n('最常访问的网站'), tabs: () => i18n('读取标签页') };
const TPL_ERR = {
  'too-new': () => i18n('这个文件来自更新版本的 Homebase，请先更新扩展'),
  'too-deep': () => i18n('文件里的模块嵌套太深'),
  'unknown-root': (r) => i18nf('这个版本不认识文件里的模块：{0}', r.unknown.join(listSep())),
  'bad-theme': () => i18n('主题里没有能用的设置'),
};
const listSep = () => window.HB_LANG === 'en' ? ', ' : '、';
const tplErr = (r, fallback) => (TPL_ERR[r.error] || (() => fallback))(r);
/* 列出导入前要知道的事；没有要说的返回 null。own：自己的完整备份，只说会丢东西的（不认识的模块、要求新版本） */
function tplNotes(r, { own = false } = {}) {
  const items = [];
  if (own) r = { ...r, permissions: [], hosts: [], cssRemote: [] };
  if (r.unknown.length) items.push(i18nf('这个版本不认识 {0} 种模块，导入时会去掉：{1}', r.unknown.length, r.unknown.map(t => r.counts[t] > 1 ? `${t} ×${r.counts[t]}` : t).join(listSep())));
  if (r.needsApp) items.push(i18nf('这个文件要求 Homebase {0} 或更新的版本（现在是 {1}），有些设置可能不生效。', r.needsApp, appVersion() || '?'));
  if (r.permissions.length) items.push(i18nf('有的模块要你允许才能完整显示：{0}。导入后在模块设置里点「允许」，不允许也能用。', r.permissions.map(p => PERM_NAME[p]?.() || p).join(listSep())));
  if (r.hosts.length) items.push(i18nf('新闻和数据卡要读取这些网站：{0}。导入后在模块里点「允许读取」才会去读。', r.hosts.map(h => h.replace(/^https?:\/\/|\/\*$/g, '')).join(listSep())));
  // 完整备份也说：文件可能是别人给的，只是写成了备份的样子
  if (r.searchHosts?.length) items.push(i18nf('搜索框会换成这个网站，你搜的内容会发给它：{0}', r.searchHosts.join(listSep())));
  if (r.avatarHosts?.length) items.push(i18nf('头像图片来自这个网站，每次打开主页都会请求它：{0}', r.avatarHosts.join(listSep())));
  if (r.cssRemote.length) items.push(i18nf('自定义 CSS 会从这些网站加载内容：{0}', r.cssRemote.join(listSep())));
  if (r.widgetErrors) items.push(i18nf('{0} 张自定义卡片的内容有问题，导入后卡片上会显示哪里不对。', r.widgetErrors));
  return items.length ? items : null;
}
/* 确认对话框：标题、文件里的名字和作者、要知道的事，按「导入」才继续 */
function tplConfirm(r, title, items, go) {
  const who = [r.meta.name ? i18nf('「{0}」', r.meta.name) : '', r.meta.author ? i18nf('作者 {0}', r.meta.author) : '', r.meta.license ? i18nf('许可 {0}', r.meta.license) : ''].filter(Boolean).join(' · ');
  const body = el('div', {}, who ? el('p', { className: 'ghint', textContent: who }) : null, el('ul', { className: 'tpl-notes' }, items.map(t => el('li', { textContent: t }))));
  const ok = el('button', { type: 'button', className: 'primary', textContent: i18n('导入'), onclick: () => { closeGroupDlg(); go(); } });
  groupOverlay(title, body, el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), ok));
  ok.focus();
}
function importNode() {
  pickFile('application/json,.json', async (file) => {
    let d;
    try { d = JSON.parse(await file.text()); } catch (_) { return toast(i18n('导入失败：') + i18n('文件不是有效的 JSON'), null, 5000); }
    if (d && typeof d === 'object' && !Array.isArray(d) && typeof d.type === 'string' && d.kind == null) d = { kind: 'module', node: d }; // 很旧的文件：直接是一个节点
    // 布局和完整备份：把整个页面当成一个容器加进来（以前就可以这样用）
    const k = HBTpl.kindOf(d).kind;
    if ((k === 'layout' || k === 'backup') && d.root && typeof d.root === 'object' && !(typeof d.tpl === 'number' && d.tpl > HBTpl.TPL_V)) d = { kind: 'module', node: d.root };
    const r = HBTpl.inspect(d, tplCtx());
    if (!r.ok || r.kind !== 'component') return toast(i18n('导入失败：') + (r.kind === 'theme' ? i18n('这是主题文件，请在「主题」里用「导入主题文件」') : tplErr(r, i18n('文件里没有 Homebase 模块'))), null, 5000);
    const go = () => {
      const n = norm(reId(clone(d.node)));
      if (!n) return toast(i18n('导入失败：') + i18n('文件里没有 Homebase 模块'), null, 5000);
      addNode(n.type, n);
      if (r.unknown.length) toast(i18nf('已导入；去掉了 {0} 个这个版本不认识的模块', r.unknown.reduce((s, t) => s + r.counts[t], 0)));
    };
    const items = tplNotes(r);
    if (items) tplConfirm(r, i18n('导入模块'), items, go); else go();
  });
}
function tabTarget(n, mod) {
  if (mod?.type === 'box') return n; // 拖进 / 加进来的是容器：当成新的一页
  const pg = tabPages(n)[tabActive(n)] || n.kids[0];
  if (pg?.kids) return pg;
  if (pg) return n;
  const p = pageBox(i18nf('页面 {0}', 1)); n.kids.push(p); return p;
}

/* ================= 整页渲染：模块树 → DOM ================= */
let drag = null, hovEl = null;
let renderT = null, rendering = false, again = false;
/* 画的时候就想把焦点放进去的元素（HB-044）：同一层的模块一起画，元素可能比别的模块先画好、要等整页一起放上去，
   所以等它真的在页面上了再放焦点（最多等 2 秒） */
function focusWhenShown(e, run) { let n = 0; const go = () => { if (e.isConnected) return run ? run() : e.focus(); if (++n < 120) setTimeout(go, 16); }; setTimeout(go, 0); }
/* 重画会换掉所有元素：正在输入的框也会被换成新的，光标没了，没提交的字也没了。所以换之前记下来，换完放回去：
   - 还没提交的（添加待办、搜索框这类，内容不在布局里）：放回输入的字
   - 有焦点的：放回焦点和光标；重画期间又打了字的（便签），字也以旧框里的为准
   输入法正在选词时先不重画，选完再画 */
const DRAFTS = '.todo-add, .rd-add, .sh-add, .pj-ladd, .focus-in, form.search input';
let composing = false, typedAt = 0, renderFrom = 0;
document.addEventListener('compositionstart', (e) => { composing = !!e.target.closest?.('#page'); });
document.addEventListener('compositionend', () => { const was = composing; composing = false; if (was && again) { again = false; renderSoon(); } });
document.addEventListener('focusout', () => { if (composing) { composing = false; if (again) { again = false; renderSoon(); } } });
document.addEventListener('input', (e) => { if (e.target.closest?.('#page')) { typedAt = performance.now(); e.target._sent = false; } }, true);
// 按了回车提交的：不再是「没提交的字」，重画后不能又放回去
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.matches?.(DRAFTS) && !e.target.closest('form.search')) e.target._sent = true; }, true);
function keepTyping(from) {
  const EDIT = 'input, textarea, [contenteditable="plaintext-only"], [contenteditable="true"]';
  const keyOf = (e) => { const n = e.closest('.node'); return n ? { id: n.dataset.id, cls: e.classList[0] || e.tagName, i: [...n.querySelectorAll(EDIT)].filter(x => (x.classList[0] || x.tagName) === (e.classList[0] || e.tagName)).indexOf(e) } : null; };
  const act = document.activeElement, act2 = act && from.contains(act) && act.matches(EDIT) ? act : null, list = [];
  for (const e of from.querySelectorAll(DRAFTS)) if (e.value && !e._sent && e !== act2) list.push({ k: keyOf(e), v: e.value });
  if (act2) {
    const box = act2.isContentEditable, r = { k: keyOf(act2), focus: true, box, v: box ? act2.textContent : act2.value, draft: act2.matches(DRAFTS) && !act2._sent, fresh: typedAt >= renderFrom };
    if (box) { const s = getSelection(); r.at = s.rangeCount && act2.contains(s.anchorNode) && s.anchorNode.nodeType === 3 ? s.anchorOffset : r.v.length; }
    else { try { r.at = act2.selectionStart; r.to = act2.selectionEnd; } catch (_) {} r.top = act2.scrollTop; }
    list.push(r);
  }
  return (to) => {
    for (const x of list) {
      if (!x.k) continue;
      const n = to.dataset?.id === x.k.id ? to : to.querySelector(`.node[data-id="${CSS.escape(x.k.id)}"]`);
      const e = n && [...n.querySelectorAll(EDIT)].filter(y => (y.classList[0] || y.tagName) === x.k.cls)[x.k.i];
      if (!e) continue;
      if (!x.focus) { e.value = x.v; continue; }
      if (x.box ? e.textContent !== x.v : x.draft || x.fresh) { // 直接在页面上改的文字（待办、步骤）离开时才存，正在改的一律以旧的为准
        if (x.box) e.textContent = x.v; else e.value = x.v; }
      e.focus({ preventScroll: true });
      if (x.box) { const t = e.firstChild; if (t) { try { getSelection().collapse(t, Math.min(x.at, t.length)); } catch (_) {} } }
      else { try { if (x.at != null) e.setSelectionRange(x.at, x.to); } catch (_) {} e.scrollTop = x.top; }
    }
  };
}
function renderSoon() { clearTimeout(renderT); renderT = setTimeout(() => { renderT = null; render(); }, 30); }
/* 只重画改了设置的模块（HB-044）：编辑面板里改一个模块的设置，不用重画整页。
   找不到旧元素（在没打开的分页里、根节点）、正在整页重画、出错时，退回整页重画 */
let partIds = new Set(), partT = null;
function renderNodeSoon(id) {
  if (renderT) return renderSoon(); // 整页重画已经排上了
  partIds.add(id); clearTimeout(partT); partT = setTimeout(renderParts, 30);
}
async function renderParts() {
  if (composing) { again = true; partIds.clear(); partT = null; return; }
  const ids = [...partIds]; partIds.clear(); partT = null;
  renderFrom = performance.now();
  if (rendering || renderT) return renderSoon();
  rendering = true;
  let full = false;
  try {
    lockSet = editing ? lockedIds() : new Set();
    for (const id of ids) {
      const L = locate(id), old = $(`#page .node[data-id="${CSS.escape(id)}"]`);
      if (!L || !L.p || !old) { full = true; break; }
      const nw = await nodeEl(L.n, L.p);
      if (!nw || !old.isConnected) { full = true; break; }
      const back = keepTyping(old);
      old.replaceWith(nw); back(nw);
      if (editing && selId === id) toolsIn(nw);
    }
  } catch (err) { console.warn('Homebase: 局部重画失败，整页重画', err); full = true; }
  hovEl = null;
  rendering = false;
  if (full || again) { again = false; render(); } else tick();
}
async function render() {
  if (rendering || composing) { again = true; return; }
  renderFrom = performance.now();
  rendering = true;
  applyPage();
  lockSet = editing ? lockedIds() : new Set();
  let top;
  try { top = await nodeEl(root, null); }
  catch (err) { top = el('div', { className: 'empty' }, i18nf("页面出错：{0}", err.message)); }
  if (!window.__introDone) {
    window.__introDone = true;
    document.documentElement.classList.add('intro');
    setTimeout(() => document.documentElement.classList.remove('intro'), 1400);
  }
  const back = keepTyping($('#page'));
  $('#page').replaceChildren(top); back($('#page'));
  hovEl = null;
  if (editing && selId) toolsIn($(`.node[data-id="${selId}"]`));
  tick();
  rendering = false;
  if (again) { again = false; render(); }
}

/* 长度：'auto' | 'fill' | '320px' | '50%' | '20vh' */
const lenCss = (v) => (!v || v === 'auto' || v === 'fill') ? '' : v;
const px = (v) => v === 'auto' ? 'auto' : (+v || 0) + 'px';
const FLEX = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between', around: 'space-around', stretch: 'stretch' };
function applyAnchor(s, L) {
  const a = L.anchor || 'tl', v = a[0], h = a[1];
  const edit = L.pos === 'fixed' ? ' + var(--edit-pad, 0px)' : '';
  Object.assign(s, { left: '', right: '', top: '', bottom: '', transform: '' });
  const tf = [];
  if (h === 'l') s.left = L.x + 'px';
  else if (h === 'r') s.right = `calc(${L.x}px${edit})`;
  else { s.left = `calc(50% + ${L.x}px)`; tf.push('translateX(-50%)'); }
  if (v === 't') s.top = L.y + 'px';
  else if (v === 'b') s.bottom = L.y + 'px';
  else { s.top = `calc(50% + ${L.y}px)`; tf.push('translateY(-50%)'); }
  s.transform = tf.join(' ');
}
function applyLay(w, n, par) {
  const L = n.lay, s = w.style, pl = par?.lay, out = L.pos === 'abs' || L.pos === 'fixed';
  const inRow = pl && pl.disp === 'flex' && pl.dir === 'row', inCol = pl && pl.disp === 'flex' && pl.dir === 'col';
  // 尺寸
  if (L.w === 'fill') { if (inRow && !out) { s.flex = `${L.grow || 1} 1 0`; s.minWidth = '0'; } else s.width = '100%'; }
  else if (lenCss(L.w)) s.width = L.w;
  if (L.h === 'fill') { if (inCol && !out) s.flex = '1 1 0'; else s.height = '100%'; }
  else if (lenCss(L.h)) s.height = L.h;
  if (lenCss(L.maxW)) s.maxWidth = L.maxW;
  // 「主体」居中、宽度自动：外边距自动会让它缩成内容那么宽，只放便签、待办时就成了一条。撑满到最大宽度
  if (n.role === 'main' && L.center && !out && !inRow && (!L.w || L.w === 'auto')) s.width = '100%';
  if (lenCss(L.minH)) s.minHeight = L.minH;
  // 外边距
  const m = L.m || [0, 0, 0, 0];
  s.margin = m.map(px).join(' ');
  if (L.center) { s.marginLeft = 'auto'; s.marginRight = 'auto'; }
  // 在父容器里
  if (pl?.disp === 'grid' && !out) {
    s.gridColumn = `span ${Math.max(1, Math.min(L.span || 12, pl.cols || 12))}`;
    if (L.rspan > 1) s.gridRow = `span ${L.rspan}`;
  }
  if (pl?.disp === 'flex' && L.grow && L.w !== 'fill') s.flexGrow = L.grow;
  if (L.self && L.self !== 'auto') s.alignSelf = FLEX[L.self];
  // 定位
  if (L.pos === 'sticky') { s.position = 'sticky'; s.top = L.y + 'px'; s.zIndex = L.z || 10; }
  else if (out) { s.position = L.pos === 'abs' ? 'absolute' : 'fixed'; applyAnchor(s, L); s.zIndex = L.z || 5; }
  else if (L.z) s.zIndex = L.z;
  // 内边距：卡片模块加在卡片里面
  if (L.p) (w._inner && L.card ? w._inner : w).style.padding = L.p.map(px).join(' ');
  // 作为容器：怎么排子模块
  if (n.kids) {
    s.display = L.disp === 'grid' ? 'grid' : 'flex';
    if (L.disp === 'grid') {
      s.gridTemplateColumns = `repeat(${L.cols || 12}, minmax(0, 1fr))`;
      s.rowGap = L.gap + 'px'; s.columnGap = (L.cgap ?? L.gap) + 'px';
      s.alignItems = FLEX[L.items] || 'stretch';
    } else {
      s.flexDirection = L.dir === 'row' ? 'row' : 'column';
      s.flexWrap = L.wrap ? 'wrap' : 'nowrap';
      s.justifyContent = FLEX[L.justify] || 'flex-start';
      s.alignItems = FLEX[L.items] || 'stretch';
      s.gap = L.gap + 'px';
    }
  }
}
/* ================= 隐私 / 演示模式（HB-039，判断在 core/privacy.js） =================
   只改显示：私人内容的模块整块换成占位、停掉联网的组件、标签页标题和背景图换成默认的；布局数据不动，退出后照旧 */
const PRIV_CAT = { content: i18n('自己写的内容'), links: i18n('网站和书签'), history: i18n('搜索记录、最近访问和稍后读'), place: i18n('所在城市（天气）'), avatar: i18n('头像'), feeds: i18n('订阅'), title: i18n('标签页标题'), bg: i18n('自己的背景图片') };
const PRIV_NET = { weather: i18n('天气'), rss: i18n('订阅'), data: i18n('数据卡'), suggest: i18n('搜索建议'), icons: i18n('联网取网站图标') };
function privPh(n, why) {
  const net = why.startsWith('net:'), name = TYPES[n.type]?.name || n.type;
  if (why === 'skeleton') return el('div', { className: 'priv-ph sk', role: 'note', textContent: name }); // 只导出结构预览：只写名字
  return el('div', { className: 'priv-ph', role: 'note' }, icoEl('eyeoff'),
    el('span', { textContent: i18nf(net ? '{0} · 隐私模式下不联网' : '{0} · 隐私模式下隐藏', name) }));
}
function privBar() {
  let b = $('#privBar');
  if (!privacy.on) { b?.remove(); return; }
  if (!b) {
    b = el('div', { id: 'privBar', className: 'priv-bar', role: 'status' }, icoEl('eyeoff'), el('span', { textContent: i18n('隐私模式') }),
      el('button', { type: 'button', textContent: i18n('退出'), ariaLabel: i18n('退出隐私模式'), onclick: () => setPrivacy(false) }));
    document.body.append(b);
  }
}
function setPrivacy(on, quiet) {
  if (on && editing) setEditing(false);
  privacy = { ...privacy, on: !!on };
  chrome.storage.local.set({ privacy }).catch(() => {});
  privApply();
  if (!quiet) toast(on ? i18nf('已进入隐私模式：私人内容已隐藏，联网的组件已停用。{0} 退出', KEYS.privacy) : i18n('已退出隐私模式'));
}
function privApply() { applyPage(); privBar(); render(); if (editing) renderSide(); }
function privacySection() {
  const saveP = () => { chrome.storage.local.set({ privacy }).catch(() => {}); renderSide(); };
  const box = (map, obj) => el('div', { className: 'priv-opts' }, Object.entries(map).map(([k, label]) => field({ k, label, t: 'toggle' }, obj, saveP)));
  return [
    el('p', { className: 'hint', textContent: i18n('给别人看屏幕、录屏或演示时用：选中的内容换成占位，联网的组件停用，不能编辑。只改显示，布局不变，退出后一切照旧。这个设置只在这台设备上。') }),
    el('h6', { textContent: i18n('隐藏') }), box(PRIV_CAT, privacy.hide),
    el('h6', { textContent: i18n('停用') }), box(PRIV_NET, privacy.net),
    el('p', { className: 'hint', textContent: i18n('停用联网取图标后，只用浏览器本机缓存的网站图标。') }),
    el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18nf('进入隐私模式（{0}）', KEYS.privacy), onclick: () => setPrivacy(true) })),
  ];
}
/* 按模块隔离（HB-013）：一个模块报错只影响它自己，显示原因和「重试」；
   一个模块 MOD_SLOW 毫秒还没画完，先放一个占位继续画别的，画完再换上（否则整页都在等它，之后的更新也会卡住） */
const MOD_SLOW = 500; // HB-044：同一层的模块一起画，最慢的那个决定整页什么时候放上去；正常的模块 20 ms 以内，超过半秒的先放占位
async function guardRender(n) {
  const why = HBPrivacy.hideCat(n, privacy);
  if (why) return privPh(n, why); // 隐私模式：整块换成占位，不读内容、不联网
  const p = Promise.resolve().then(() => R[n.type](n));
  let timer;
  const r = await Promise.race([p.then(v => ({ v }), e => ({ e })), new Promise(ok => { timer = setTimeout(() => ok({ slow: true }), MOD_SLOW); })]);
  clearTimeout(timer);
  if (r.e) return modError(r.e);
  if (!r.slow) return r.v;
  const ph = el('div', { className: 'wx-loading', textContent: i18n('正在加载…') });
  p.then(v => { if (ph.isConnected && v) ph.replaceWith(v); }, e => { if (ph.isConnected) ph.replaceWith(modError(e)); });
  return ph;
}
function modError(err) {
  console.error('Homebase: 模块出错', err);
  return errBox(i18nf('这个模块出错了：{0}', (err && err.message) || String(err)), renderSoon);
}
/* 整个节点都画不出来（布局数据有问题）：保留 data-id，编辑时还能选中、删除 */
function brokenNode(k, par, err) {
  const w = el('div', { className: 'node block' }, el('div', { className: 'inner' }, modError(err)));
  w.dataset.id = k.id; w.dataset.type = k.type;
  if (editing) try { editHooks(w, k, par); } catch (_) {}
  return w;
}
/* 网络错误 → 看得懂的说明（HB-013） */
function netMsg(err) {
  switch (err && err.kind) {
    case 'timeout': return i18n('网络太慢，请求超时了');
    case 'offline': return i18n('没有连上网络');
    case 'network': return i18n('连不上服务器');
    case 'http': return i18nf('服务器出错（{0}）', err.status);
    case 'format': return i18n('服务器返回的内容看不懂');
    case 'too-big': return i18nf('内容太大（超过 {0} KB）', Math.round((err.limit || 0) / 1024));
    default: return (err && err.message) || String(err || '');
  }
}
const errBox = (msg, retry) => el('div', { className: 'empty mod-err' }, el('span', { textContent: msg }),
  el('button', { className: 'hb-btn', textContent: i18n('重试'), onclick: (e) => { e.stopPropagation(); retry(); } }));
const staleNote = (msg, retry) => el('div', { className: 'stale-note' }, el('span', { textContent: msg }),
  el('button', { className: 'link', textContent: i18n('重试'), onclick: (e) => { e.stopPropagation(); retry(); } }));

async function nodeEl(n, par) {
  if (n.lay.hide && !editing) return null;
  const T = TYPES[n.type];
  let w;
  if (n.type === 'tabs') w = await tabsEl(n);
  else if (T.container) {
    w = el('div', { className: 'node box' + (n.id === 'root' ? ' root' : '') });
    w.classList.add(n.lay.disp === 'grid' ? 'g' : n.lay.dir === 'row' ? 'r' : 'c');
    if (n.lay.stack) w.classList.add('stack');
    // 同一层的模块一起画（HB-044）：一个模块在等书签、权限之类的异步结果时，不耽误后面的；顺序照旧
    const kids = await Promise.all(n.kids.map(k => nodeEl(k, n).catch(err => brokenNode(k, n, err))));
    for (const c of kids) if (c) w.append(c);
    if (!n.kids.length) w.append(el('div', { className: 'box-empty' }, n.id === 'root' ? i18n('页面是空的。点右下角「编辑」，在「结构」里添加模块。') : editing ? i18n('空容器：把模块拖进来') : ''));
  } else {
    const inner = el('div', { className: 'inner' }, await guardRender(n));
    w = el('div', { className: `node block al-${n.align || 'left'}` }, inner);
    w._inner = inner;
  }
  w.dataset.id = n.id; w.dataset.type = n.type;
  if (n.lay.cls) w.classList.add(...String(n.lay.cls).split(/\s+/).filter(c => /^[\w-]+$/.test(c)));
  if (n.lay.card) { w.classList.add('boxed'); (w._inner || w).classList.add('glassy'); }
  if (n.lay.frost) w.classList.add('frost');
  if (n.lay.us === 'on' || n.lay.us === 'off') w.classList.add('us-' + n.lay.us);
  if (n.lay.ctx === 'on' || n.lay.ctx === 'off') w.dataset.ctx = n.lay.ctx;
  if (n.lay.hide) w.classList.add('hid');
  for (const [k, v] of Object.entries(n.colors || {})) if (v) w.style.setProperty(k, v);
  applyLay(w, n, par);
  if (editing) editHooks(w, n, par);
  return w;
}

/* ================= 编辑：选中、工具条、拖动 ================= */
function editHooks(w, n, par) {
  if (selId === n.id) w.classList.add('sel');
  if (multiOn() && multi.includes(n.id)) w.classList.add('msel');
  w.addEventListener('click', (e) => {
    if (!editing) return; e.stopPropagation(); if (e.target.closest('.tools')) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey) toggleMulti(n.id); else select(n.id); // 按住 Shift / ⌘ / Ctrl 点：多选（HB-022）
  });
  if (n.id === 'root') return;
  const L = n.lay, free = L.pos === 'abs' || L.pos === 'fixed', locked = lockSet.has(n.id);
  let handle;
  if (locked) { // 锁定：没有拖动手柄和删除按钮（HB-019）
    handle = el('span', { className: 'lkb', innerHTML: ico('lock'), title: i18n('已锁定，在结构里解锁') });
    w.classList.add('locked');
  } else {
    handle = el('button', { className: 'handle', innerHTML: ico(free ? 'move' : 'grip'), title: free ? i18n('按住拖动，改变位置') : i18n('按住拖动，换位置或放进别的容器') });
    handle.addEventListener('mousedown', (e) => {
      if (free) { e.preventDefault(); e.stopPropagation(); return freeMove(e, n, w); }
      w.draggable = true;
      // 没拖起来就松手（哪怕松在手柄外面）：模块恢复成不能拖，免得之后在模块里选字变成拖动整个模块（HB-020）
      addEventListener('mouseup', () => { if (drag?.id !== n.id) w.draggable = false; }, { once: true });
    });
  }
  w.append(el('div', { className: 'tools' },
    el('span', { className: 'label', textContent: nodeName(n) }), handle,
    par && par.id !== 'root' ? el('button', { innerHTML: ico('up'), title: i18n('选中外层容器'), onclick: (e) => { e.stopPropagation(); select(par.id); } }) : null,
    el('button', { innerHTML: ico('copy'), title: i18n('复制'), onclick: (e) => { e.stopPropagation(); dup(n.id); } }),
    locked ? null : el('button', { className: 'danger', innerHTML: ico('trash'), title: i18n('删除'), onclick: (e) => { e.stopPropagation(); remove(n.id); } })));
  w.addEventListener('dragstart', (e) => {
    if (drag?.kind === 'tile' || e.target !== w) return;
    if (locked) { e.preventDefault(); return; } // 锁定的模块不能拖（HB-019）
    e.stopPropagation();
    drag = { kind: 'node', id: n.id, from: 'page', at: null }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.id);
    setTimeout(() => w.classList.add('dragging'), 0);
  });
  w.addEventListener('dragend', endDrag);
}
/* 绝对 / 固定定位的模块：直接拖到想要的位置 */
function freeMove(e, n, w) {
  const L = n.lay, sx = e.clientX, sy = e.clientY, x0 = L.x, y0 = L.y;
  const kx = L.anchor[1] === 'r' ? -1 : 1, ky = L.anchor[0] === 'b' ? -1 : 1;
  w.classList.add('moving');
  const mv = (ev) => { L.x = Math.round(x0 + (ev.clientX - sx) * kx); L.y = Math.round(y0 + (ev.clientY - sy) * ky); applyAnchor(w.style, L); };
  const done = (keep) => {
    removeEventListener('mousemove', mv); removeEventListener('mouseup', up); removeEventListener('keydown', esc, true); w.classList.remove('moving');
    if (keep) { save(); renderSide(); }
  };
  const up = () => done(true);
  // 拖到一半按 Esc：回到原来的位置，不保存，也不退出编辑（HB-020）
  const esc = (ev) => { if (ev.key !== 'Escape') return; ev.preventDefault(); ev.stopImmediatePropagation(); L.x = x0; L.y = y0; applyAnchor(w.style, L); done(false); };
  addEventListener('mousemove', mv); addEventListener('mouseup', up); addEventListener('keydown', esc, true);
}
/* 只给鼠标下最里层的模块加悬停框 */
$('#page').addEventListener('mouseover', (e) => {
  if (!editing) return;
  const t = e.target.closest('.node');
  if (t === hovEl) return;
  hovEl?.classList.remove('hov'); hovEl = t;
  if (!t) return;
  t.classList.add('hov'); toolsIn(t);
});
$('#page').addEventListener('mouseleave', () => { hovEl?.classList.remove('hov'); hovEl = null; });

/* ================= 拖放（HB-020） =================
   画布和结构树共用一套状态：drag = { kind: 'node', id, from, at }。经过哪里，就用 core/tree.js 的 planMove 算出落点：
   - 能放：画一条插入线（画布）或标出行（结构树），框出接收的容器，鼠标旁边写「放到「X」后面 · 在「主体」里，第 3 个」；
   - 原地不动：写「位置不变」，放下什么都不做（不进撤销）；
   - 不能放（放进自己里面、被锁挡住）：写原因，鼠标显示禁止，放下什么都不做。
   放下时按最后一次显示的落点（drag.at）移动，看到的就是结果。取消（Esc、放在别处、拖出窗口）时提示全部清掉，布局不变。 */
function dropZone(t, tn, e) {
  const r = t.getBoundingClientRect(), L = locate(tn.id);
  const pl = L.p?.lay;
  const axis = !pl ? 'y' : pl.disp === 'grid' ? (r.width > t.parentElement.clientWidth * 0.8 ? 'y' : 'x') : pl.dir === 'row' ? 'x' : 'y';
  const pos = axis === 'x' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
  if (tn.kids && (tn.id === 'root' || (pos > 0.22 && pos < 0.78))) return { zone: 'in', axis };
  return { zone: pos < 0.5 ? 'before' : 'after', axis };
}
/* 落点的说明文字：{ t, sub, bad } */
function planText(P, id, tid, zone) {
  if (!P) return null;
  if (id === tid) return { t: i18n('位置不变') };
  if (P.bad === 'self') return { t: i18n('不能放进它自己里面'), bad: true };
  if (P.bad === 'lock') return { t: lockMsg(contains(P.blocker, id) ? 'move' : 'into', P.blocker, id), bad: true };
  if (P.noop) return { t: i18n('位置不变') };
  const T = locate(tid).n, hn = nodeName(P.host);
  const t = zone !== 'in' ? (zone === 'before' ? i18nf('放到「{0}」前面', nodeName(T)) : i18nf('放到「{0}」后面', nodeName(T)))
    : T.type === 'tabs' && P.host === T ? i18nf('作为新的一页放进「{0}」', nodeName(T)) : i18nf('放进「{0}」', hn);
  return { t, sub: i18nf('在「{0}」里，第 {1} 个', hn, P.index + 1) };
}
let dragHint = null;
function hintEls() {
  if (!dragHint) { dragHint = { line: el('div', { id: 'dropLine', hidden: true }), chip: el('div', { id: 'dropChip', hidden: true }) }; document.body.append(dragHint.line, dragHint.chip); }
  return dragHint;
}
/* 画提示：txt 写在鼠标旁边；host 是要框出来的容器（画布上的模块或结构树的行）；line 是插入线 { x, y, w, h } */
function showHint(e, txt, host, line) {
  const h = hintEls();
  $$('.dz-host').forEach(x => { if (x !== host) x.classList.remove('dz-host'); });
  host?.classList.add('dz-host');
  h.line.hidden = !line;
  if (line) Object.assign(h.line.style, { left: line.x + 'px', top: line.y + 'px', width: line.w + 'px', height: line.h + 'px' });
  h.chip.hidden = !txt;
  if (!txt) return;
  h.chip.replaceChildren(el('b', { textContent: txt.t }), ...(txt.sub ? [el('small', { textContent: txt.sub })] : []));
  h.chip.classList.toggle('bad', !!txt.bad);
  const cw = h.chip.offsetWidth, ch = h.chip.offsetHeight;
  h.chip.style.left = Math.max(8, Math.min(e.clientX + 16, innerWidth - cw - 8)) + 'px';
  h.chip.style.top = (e.clientY + 22 + ch > innerHeight - 8 ? e.clientY - ch - 12 : e.clientY + 22) + 'px';
}
function clearMarks() { $$('.dz-before,.dz-after,.dz-in').forEach(x => x.classList.remove('dz-before', 'dz-after', 'dz-in')); }
/* 结束一次模块拖放（放下、取消都走这里）：清掉所有提示和状态 */
function endDrag() {
  if (drag?.kind === 'node') drag = null;
  clearMarks(); showHint(null);
  $$('.node.dragging,.tr.dragging').forEach(x => x.classList.remove('dragging'));
  $$('.node[draggable="true"]').forEach(x => { x.draggable = false; });
}
const nodeEl$ = (id) => $(`#page .node[data-id="${id}"]`);
/* 画布上的插入线：放在目标和相邻模块之间的空隙中间；放进容器时画在最后一个子模块后面 */
function canvasLine(t, tn, z, P) {
  const R = (x) => x.getBoundingClientRect(), T = 3;
  const sibs = (box) => box ? [...box.children].filter(c => c.classList.contains('node') && c.dataset.id !== drag?.id) : [];
  let ref = t, side = z.zone, axis = z.axis;
  if (z.zone === 'in') {
    const box = nodeEl$(P.host.id); if (!box) return null;
    const ks = sibs(box), hl = P.host.lay;
    axis = hl.disp === 'grid' || hl.dir === 'row' ? 'x' : 'y';
    if (!ks.length) { const r = R(box); return { x: r.left + 8, y: r.top + 8, w: Math.max(12, r.width - 16), h: T }; }
    ref = ks[ks.length - 1]; side = 'after';
  }
  const r = R(ref), nb = side === 'before' ? ref.previousElementSibling : ref.nextElementSibling;
  const n2 = nb?.classList.contains('node') && nb.dataset.id !== drag?.id ? R(nb) : null;
  if (axis === 'y') {
    let y = side === 'before' ? r.top - 4 : r.bottom + 4;
    if (n2 && (side === 'before' ? n2.bottom <= r.top : n2.top >= r.bottom)) y = side === 'before' ? (r.top + n2.bottom) / 2 : (r.bottom + n2.top) / 2;
    return { x: r.left, y: y - T / 2, w: r.width, h: T };
  }
  let x = side === 'before' ? r.left - 4 : r.right + 4;
  if (n2 && (side === 'before' ? n2.right <= r.left : n2.left >= r.right)) x = side === 'before' ? (r.left + n2.right) / 2 : (r.right + n2.left) / 2;
  return { x: x - T / 2, y: r.top, w: T, h: r.height };
}
$('#page').addEventListener('dragover', (e) => {
  if (drag?.kind !== 'node') return;
  e.preventDefault(); // 拖模块时，画布上能不能放都由这里决定（dropEffect）
  const t = e.target.closest('.node'), tn = t && locate(t.dataset.id)?.n;
  const z = tn && dropZone(t, tn, e), P = tn && HBTree.planMove(root, drag.id, tn.id, z.zone, peekTab);
  const ok = !!P && !P.bad && !P.noop;
  e.dataTransfer.dropEffect = ok ? 'move' : 'none';
  drag.at = ok ? { tid: tn.id, zone: z.zone } : null;
  clearMarks();
  showHint(e, tn && planText(P, drag.id, tn.id, z.zone), ok ? nodeEl$(P.host.id) : null, ok ? canvasLine(t, tn, z, P) : null);
});
$('#page').addEventListener('drop', (e) => {
  if (drag?.kind !== 'node') return;
  e.preventDefault();
  const at = drag.at, id = drag.id; endDrag();
  if (at) moveNode(id, at.tid, at.zone);
});
/* 拖到画布和结构树以外（侧栏空白处、工具栏）：不能放，提示收起来 */
document.addEventListener('dragover', (e) => {
  if (drag?.kind !== 'node' || e.defaultPrevented) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'none'; drag.at = null; clearMarks(); showHint(null);
});
document.addEventListener('dragleave', (e) => { if (drag?.kind === 'node' && !e.relatedTarget) { drag.at = null; clearMarks(); showHint(null); } }); // 拖出窗口
document.addEventListener('dragend', endDrag); // 来源还在页面上时的保险

/* 模块操作 */
const commit = () => { save(); render(); renderSide(); };
function toolsIn(t) { const tl = t?.querySelector(':scope > .tools'); if (!tl) return; const r = t.getBoundingClientRect(), near = r.top < 72;
  // 贴着页面顶上放不下时放到模块下面；下面也放不下才放进模块里（会盖住第一行网站的 ×）
  const below = near && r.bottom + 44 < innerHeight;
  tl.classList.toggle('below', below); tl.classList.toggle('in', near && !below); }
function markSel() {
  $$('.node.sel,.node.msel').forEach(x => x.classList.remove('sel', 'msel'));
  if (multiOn()) for (const id of multi) $(`.node[data-id="${id}"]`)?.classList.add('msel');
  if (!selId) return; const t = $(`.node[data-id="${selId}"]`); t?.classList.add('sel'); toolsIn(t);
}
function select(id) {
  if (multi.length) { multi = []; markSel(); } // 普通的点击结束多选
  const moved = selId !== id;
  if (moved) { setTimeout(swapSide, 0); unfoldTo(id); }
  selId = id; tab = 'block'; if (revealInTabs(id)) render(); else markSel(); renderSide();
  if (moved) $('#sideBody .tree .tr.on')?.scrollIntoView({ block: 'nearest' }); // 在画布上选中时，结构里也能看到它（HB-019）
}
/* 在结构里选中后，把画布滚到这个模块并闪一下（HB-019）。分页切换要等重画完 */
function revealOnCanvas(id, tries = 0) {
  const t = !rendering && $(`.node[data-id="${id}"]`);
  if (!t) { if (tries < 20) setTimeout(() => revealOnCanvas(id, tries + 1), 50); return; }
  const r = t.getBoundingClientRect(), vh = innerHeight;
  if (r.bottom < 72 || r.top > vh - 24 || r.top < 0 || r.bottom > vh) {
    t.scrollIntoView({ block: r.height > vh - 120 ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
  setTimeout(() => t.classList.remove('flash'), 1000);
}
function dup(id) { if (lockStop('dup', id)) return; const c = HBTree.dupNode(root, id); if (!c) return; selId = c.id; commit(); }
function remove(id) { if (lockStop('remove', id)) return; if (!HBTree.removeNode(root, id)) return; if (selId && !locate(selId)) selId = null; commit(); }
function moveBy(id, d) { if (lockStop('move', id)) return; if (HBTree.moveBy(root, id, d)) commit(); }
function moveNode(id, tid, zone) {
  const P = HBTree.planMove(root, id, tid, zone, peekTab);
  if (!P || P.bad === 'self') return;
  if (P.bad === 'lock') return lockToast(lockMsg(contains(P.blocker, id) ? 'move' : 'into', P.blocker, id), P.blocker);
  if (P.noop) return; // 原地不动：不改、不进撤销（HB-020）
  if (!HBTree.moveNode(root, id, tid, zone, { intoTabs: tabTarget })) return; selId = id; commit();
}
function wrapInBox(id) {
  if (lockStop('move', id)) return;
  const b = HBTree.wrapNode(root, id, (keep, kids) => box(i18n('容器'), { ...keep, dir: 'col', items: 'stretch' }, kids));
  if (!b) return; selId = b.id; commit();
}
function unwrap(id) { if (lockStop('unwrap', id)) return; const next = HBTree.unwrapNode(root, id); if (next == null) return; selId = next; commit(); }

/* ================= 多选、批量操作、复制样式（HB-022） =================
   按住 Shift / ⌘ / Ctrl 点画布上的模块或结构里的行，多选同一个容器里的模块（不能跨层级：core/tree.js 的 siblingSet）。
   多选时右侧换成批量操作：包进新容器、复制、删除、锁定、隐藏、对齐、占几列、粘贴样式。每个批量操作改完只保存一次，
   所以是一步撤销；有一个被锁挡住就整批不做。普通的点击、Esc、退出编辑结束多选。
   复制样式只记在这个标签页里（styleClip），样式的范围见 HBTree.copyStyle */
let multi = [], styleClip = null;
const multiOn = () => multi.length > 1;
function toggleMulti(id) {
  if (!id || id === 'root') return;
  const base = multiOn() ? multi.slice() : selId && selId !== 'root' ? [selId] : [];
  let next;
  if (base.includes(id)) next = base.filter(x => x !== id);
  else {
    if (base.length && !HBTree.siblingSet(root, [...base, id])) { toast(i18n('只能多选同一个容器里的模块')); return; }
    next = [...base, id];
  }
  if (next.length < 2) { multi = []; if (next[0]) select(next[0]); else { selId = null; markSel(); renderSide(); } return; }
  multi = next; selId = id === selId || !next.includes(id) ? next[next.length - 1] : id;
  tab = 'block'; markSel(); renderSide();
}
/* 撤销、重做、导入以后，多选里可能有已经不存在或不再是兄弟的模块：去掉不存在的，剩下的不合格就结束多选 */
function pruneMulti() {
  if (!multi.length) return;
  multi = multi.filter(id => locate(id));
  if (multi.length < 2 || !HBTree.siblingSet(root, multi)) { multi = []; markSel(); }
  else if (!multi.includes(selId)) selId = multi[multi.length - 1];
}
function endMulti() { if (!multi.length) return false; multi = []; markSel(); renderSide(); return true; }
/* 批量操作。op: group | dup | remove | lock | hide | self:<值> | span:<值> | paste */
function batch(op) {
  const ids = multi.slice(), S = HBTree.siblingSet(root, ids);
  if (!S || ids.length < 2) { endMulti(); return; }
  const nodes = S.list.map(x => x.n);
  const guard = { group: 'move', dup: 'dup', remove: 'remove' }[op];
  if (guard) {
    const b = HBTree.batchBlocker(root, guard, ids);
    if (b) { const hit = ids.find(id => HBTree.lockBlocker(root, guard, id) === b); return lockToast(lockMsg(guard, b, hit), b); }
  }
  if (op === 'group') {
    const pl = S.p.lay, g = HBTree.groupNodes(root, ids, (keep, kids) => box(i18n('容器'), { ...keep, dir: pl.disp === 'grid' || pl.dir === 'row' ? 'row' : 'col', wrap: true, items: 'stretch' }, kids));
    if (!g) return;
    multi = []; selId = g.id; commit(); toast(i18nf('已把 {0} 个模块包进一个新容器', nodes.length)); return;
  }
  if (op === 'dup') { const c = HBTree.dupNodes(root, ids); if (!c) return; multi = c.map(x => x.id); selId = multi[multi.length - 1]; commit(); return; }
  if (op === 'remove') { if (!HBTree.removeNodes(root, ids)) return; multi = []; selId = null; commit(); toast(i18nf('已删除 {0} 个模块', nodes.length)); return; }
  if (op === 'lock') { const on = !nodes.every(HBTree.isLocked); for (const n of nodes) { if (on) n.lay.lock = true; else delete n.lay.lock; } commit(); return; }
  if (op === 'hide') { const on = !nodes.every(n => n.lay.hide); for (const n of nodes) n.lay.hide = on; commit(); return; }
  if (op === 'paste') {
    if (!styleClip) return;
    let changed = 0; for (const n of nodes) if (HBTree.pasteStyle(n, styleClip)) changed++;
    if (!changed) { toast(i18n('样式没有变化')); return; }
    commit(); toast(i18nf('已把样式贴到 {0} 个模块', changed)); return;
  }
  const [k, v] = op.split(':');
  if (k === 'self' || k === 'span') {
    const val = k === 'span' ? +v : v;
    if (nodes.every(n => n.lay[k] === val)) return;
    for (const n of nodes) n.lay[k] = val;
    commit();
  }
}
function copyStyleOf(id) { const n = locate(id)?.n; if (!n || id === 'root') return; styleClip = HBTree.copyStyle(n); toast(i18nf('已复制「{0}」的样式', nodeName(n))); renderSide(); }
function pasteStyleTo(id) {
  if (!styleClip) return toast(i18n('还没有复制样式'));
  if (multiOn()) return batch('paste');
  const n = locate(id)?.n; if (!n || id === 'root') return;
  if (!HBTree.pasteStyle(n, styleClip)) return toast(i18n('样式没有变化'));
  commit(); toast(i18nf('已把样式贴到「{0}」', nodeName(n)));
}
/* 多选时右侧的内容 */
function multiPanel() {
  const S = HBTree.siblingSet(root, multi); if (!S) return [];
  const nodes = S.list.map(x => x.n), pl = S.p.lay;
  const allLock = nodes.every(HBTree.isLocked), allHide = nodes.every(n => n.lay.hide);
  const same = (k) => nodes.every(n => n.lay[k] === nodes[0].lay[k]) ? nodes[0].lay[k] : null;
  const segOf = (k, opts, name) => el('div', { className: 'seg', role: 'group', ariaLabel: name }, opts.map(([v, lab]) => {
    const b = el('button', { className: same(k) == v ? 'on' : '', textContent: lab, onclick: () => batch(k + ':' + v) });
    b.setAttribute('aria-pressed', String(same(k) == v)); return b;
  }));
  const row = (label, ctl) => el('div', { className: 'f' }, el('span', { textContent: label }), ctl);
  const out = [
    el('div', { className: 'selhead multi' }, icoEl('blocks', 'ti'), el('strong', { textContent: i18nf('已选 {0} 个模块', nodes.length) }),
      el('button', { className: 'mini', title: i18n('取消多选（Esc）'), ariaLabel: i18n('取消多选'), innerHTML: ico('x'), onclick: endMulti })),
    el('p', { className: 'hint mlist', textContent: i18nf('在「{0}」里：', nodeName(S.p)) + nodes.map(nodeName).join('、') }),
    el('div', { className: 'btns mbtns' },
      el('button', { className: 'b', onclick: () => batch('group') }, icoEl('wrap'), i18n('包进新容器')),
      el('button', { className: 'b', onclick: () => batch('dup') }, icoEl('copy'), i18n('复制')),
      el('button', { className: 'b' + (allLock ? ' on' : ''), ariaPressed: String(allLock), onclick: () => batch('lock') }, icoEl(allLock ? 'lock' : 'unlock'), allLock ? i18n('解锁') : i18n('锁定')),
      el('button', { className: 'b' + (allHide ? ' on' : ''), ariaPressed: String(allHide), onclick: () => batch('hide') }, icoEl(allHide ? 'eyeoff' : 'eye'), allHide ? i18n('显示') : i18n('隐藏')),
      el('button', { className: 'b danger', onclick: () => batch('remove') }, icoEl('trash'), i18n('删除'))),
    el('h5', { textContent: i18n('对齐和尺寸') }),
    pl.disp === 'grid'
      ? row(i18n('格子里对齐'), segOf('self', [['auto', i18n('跟随')], ['start', i18n('顶部')], ['center', i18n('居中')], ['end', i18n('底部')], ['stretch', i18n('拉伸')]], i18n('格子里对齐')))
      : row(i18n('自身对齐'), segOf('self', [['auto', i18n('跟随')], ['start', i18n('起点')], ['center', i18n('居中')], ['end', i18n('终点')], ['stretch', i18n('拉伸')]], i18n('自身对齐'))),
    pl.disp === 'grid' ? row(i18n('占几列'), segOf('span', [3, 4, 6, 8, 12].filter(c => c <= (pl.cols || 12)).map(c => [c, String(c)]), i18n('占几列'))) : null,
    el('h5', { textContent: i18n('样式') }),
    styleClip ? el('div', { className: 'btns mbtns' }, el('button', { className: 'b', onclick: () => batch('paste') }, icoEl('brush'), i18n('粘贴样式'))) : null,
    el('p', { className: 'hint', textContent: styleClip ? i18n('粘贴的是卡片背景、内边距、颜色、内容对齐和 CSS 类名；位置、尺寸、外边距不变。') : i18n('先选中一个模块，在它的设置里点「复制样式」。') }),
    el('p', { className: 'hint', textContent: i18n('每个操作都可以一步撤销。按住 Shift、⌘ 或 Ctrl 点模块可以加选或取消；只能多选同一个容器里的模块。') }),
  ];
  return out;
}

/* ---------- 锁定（HB-019） ----------
   lay.lock：编辑时防止误拖、误删。锁定的模块（是容器时连同里面的模块）不能拖动、移动、删除、拆开，也不能往里放进或移出模块；
   设置和模块里的内容照常能改。跟「隐藏」（lay.hide，只管显示）互不影响。规则在 core/tree.js 的 lockBlocker。
   被挡住时提示是哪个模块锁定了，提示里可以直接解锁。 */
function lockMsg(op, b, id) {
  const nm = nodeName(b);
  if (op === 'into' || op === 'dup') return i18nf('「{0}」已锁定，里面不能放进或移出模块。', nm);
  // 每句话都直接写在 i18n 里，发布检查才能核对英文
  if (b.id === id) return op === 'remove' ? i18nf('「{0}」已锁定，不能删除。', nm) : op === 'unwrap' ? i18nf('「{0}」已锁定，不能拆开。', nm) : i18nf('「{0}」已锁定，不能移动。', nm);
  if (contains(b, id)) return i18nf('「{0}」已锁定，里面的模块不能移动或删除。', nm);
  return op === 'unwrap' ? i18nf('里面的「{0}」已锁定，不能拆开这个容器。', nm) : i18nf('里面的「{0}」已锁定，不能一起删除。', nm);
}
function lockToast(msg, b) { toast(msg, { t: i18n('解锁'), run: () => setLock(b.id, false) }); return true; }
function lockStop(op, id) { const b = HBTree.lockBlocker(root, op, id); return b ? lockToast(lockMsg(op, b, id), b) : false; }
function setLock(id, on) {
  const n = locate(id)?.n; if (!n || n.id === 'root') return;
  if (on) n.lay.lock = true; else delete n.lay.lock; // 没锁时不留这个字段，配置和同步大小不变
  commit();
  if (!on) toast(i18nf('已解锁「{0}」', nodeName(n)));
}
/* 放进分页时会放进哪个容器（同 tabTarget，但不新建页面） */
function peekTab(t, m) { if (m?.type === 'box') return t; const pg = tabPages(t)[tabActive(t)] || t.kids[0]; return pg?.kids ? pg : t; }
/* 锁定的模块和锁定容器里的模块，每次渲染算一遍，给画布上的工具条用 */
let lockSet = new Set();
function lockedIds() { const s = new Set(); const go = (n, on) => { on = on || HBTree.isLocked(n); if (on) s.add(n.id); (n.kids || []).forEach(k => go(k, on)); }; go(root, false); return s; }
function addNode(type, node) {
  const n = node || (type === 'box' ? box(i18n('容器'), {}, []) : type === 'tabs' ? mk('tabs', { kids: [pageBox(i18nf('页面 {0}', 1)), pageBox(i18nf('页面 {0}', 2))] }) : mk(type));
  const S = selId && locate(selId);
  let host, idx;
  const into = S && S.n.type === 'tabs' ? peekTab(S.n, n) : S && S.n.kids ? S.n : S?.p || findRole('main') || root;
  if (lockStop('into', into.id)) return;
  if (S && S.n.type === 'tabs') { host = tabTarget(S.n, n); idx = host.kids.length; if (host === S.n) tabState[S.n.id] = n.id; }
  else if (S && S.n.kids) { host = S.n; idx = host.kids.length; }
  else if (S?.p) { host = S.p; idx = S.i + 1; }
  else { host = findRole('main') || root; idx = host.kids.length; }
  host.kids.splice(idx, 0, n); selId = n.id; tab = 'block'; addOpen = false; commit();
  setTimeout(() => $(`.node[data-id="${n.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
}

/* ================= 网站添加 / 修改弹窗 ================= */
let tileSave = null;
/* meta：快捷方式的附加信息（标签、描述、图标、颜色，HB-030）；null 表示这个来源不支持（书签），不显示这几项 */
let tileMeta = null, tileIcon = '', tileColor = '';
function openTileModal(title, name, url, onSave, meta = null) {
  tileSave = onSave; tileMeta = meta;
  $('#modalTitle').textContent = title;
  $('#fName').value = name; $('#fUrl').value = url;
  $('#fMore').hidden = !meta;
  if (meta) {
    $('#fTags').value = (meta.tags || []).join(', ');
    $('#fDesc').value = meta.desc || '';
    tileIcon = meta.icon || ''; tileColor = meta.color || '';
    $('#fIcon').value = tileIcon.startsWith('data:') ? '' : tileIcon;
    if (tileColor) $('#fColor').value = tileColor;
    paintIconPrev();
  }
  showAnim($('#modal')); $('#fName').focus();
}
function paintIconPrev() {
  const p = $('#fPrev'); p.textContent = '';
  p.style.background = tileColor || ''; p.style.color = tileColor ? HBLinks.inkOn(tileColor) : '';
  if (tileIcon.startsWith('data:')) p.append(el('img', { alt: '', src: tileIcon }));
  else p.textContent = tileIcon || shortName($('#fName').value, $('#fUrl').value || 'https://x').slice(0, 1).toUpperCase();
  p.classList.toggle('empty', !tileIcon && !tileColor);
}
$('#fIcon').oninput = () => { tileIcon = $('#fIcon').value.trim(); paintIconPrev(); };
$('#fName').addEventListener('input', () => { if (tileMeta) paintIconPrev(); });
$('#fColor').oninput = () => { tileColor = $('#fColor').value; paintIconPrev(); };
$('#fClear').onclick = () => { tileIcon = ''; tileColor = ''; $('#fIcon').value = ''; paintIconPrev(); };
/* 上传的图标：缩成 64 / 48 / 32 px，选第一个不超过 6000 字符的（同步的空间有限）；都太大就不收 */
$('#fUp').onclick = () => {
  const inp = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
  inp.onchange = async () => {
    const f = inp.files?.[0]; if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      let out = '';
      for (const size of [64, 48, 32]) {
        const c = document.createElement('canvas'); c.width = c.height = size;
        const s = Math.min(bmp.width, bmp.height), g2 = c.getContext('2d');
        g2.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
        for (const type of ['image/webp', 'image/png']) { const d = c.toDataURL(type, 0.85); if (d.startsWith('data:' + type) && d.length <= 6000) { out = d; break; } }
        if (out) break;
      }
      if (!out || !HBSchema.cleanIcon(out)) { toast(i18n('这张图太复杂，压缩后还是太大，换一张简单些的')); return; }
      tileIcon = out; $('#fIcon').value = ''; paintIconPrev();
    } catch (_) { toast(i18n('读不了这张图片')); }
  };
  inp.click();
};
$('#cancel').onclick = () => { closeModal(); };
$('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
$('#tileForm').onsubmit = async (e) => {
  e.preventDefault();
  let url = $('#fUrl').value.trim(); const title = $('#fName').value.trim();
  if (!/^[a-z]+:\/\//i.test(url)) url = 'https://' + url;
  const extra = tileMeta ? { tags: HBLinks.parseTags($('#fTags').value), desc: $('#fDesc').value.trim(), icon: tileIcon, color: tileColor } : undefined;
  await tileSave(title, url, extra);
  closeModal();
};

/* ================= 侧边编辑面板 ================= */
function field(spec, obj, onChange) {
  const v = obj[spec.k];
  const set = (val, live = false) => { obj[spec.k] = val; onChange(spec, live); };
  let ctl;
  switch (spec.t) {
    case 'range': {
      const out = el('output');
      const show = (x) => { out.textContent = (spec.zero && +x === 0) ? spec.zero : x + (spec.unit || ''); };
      const pct = (x) => r.style.setProperty('--p', ((x - spec.min) / (spec.max - spec.min) * 100) + '%');
      const r = el('input', { type: 'range', min: spec.min, max: spec.max, step: spec.step || 1, value: v,
        oninput: () => { show(r.value); pct(r.value); set(+r.value, true); } });
      show(v); pct(v); ctl = el('div', { className: 'rng' }, r, out); break;
    }
    case 'seg':
      ctl = el('div', { className: 'seg' }, spec.opts.map(([val, lab]) => el('button', { className: val == v ? 'on' : '', textContent: lab, onclick: (e) => { const t = e.currentTarget; [...t.parentNode.children].forEach(x => x.classList.toggle('on', x === t)); setTimeout(() => set(val), 140); } })));
      break;
    case 'toggle':
      ctl = el('button', { className: 'sw' + (v ? ' on' : ''), title: v ? i18n('开') : i18n('关'), onclick: (e) => { e.currentTarget.classList.toggle('on'); setTimeout(() => set(!v), 170); } });
      break;
    case 'select':
      ctl = el('select', { onchange: (e) => set(e.target.value) }, spec.opts.map(([val, lab]) => el('option', { value: val, textContent: lab, selected: val === v })));
      break;
    case 'folder': {
      ctl = el('select', { onchange: (e) => set(e.target.value) });
      topFolders().then(fs => {
        const names = fs.map(f => f.title);
        if (!names.includes(v)) names.unshift(v);
        ctl.replaceChildren(...names.map(n => el('option', { value: n, textContent: n, selected: n === v })));
      });
      break;
    }
    case 'color': {
      const c = el('input', { type: 'color', value: v || '#888888', oninput: () => set(c.value, true) });
      ctl = el('div', { className: 'colorrow' }, c,
        spec.swatches ? spec.swatches.map(s => el('button', { className: 'swatch' + ((v || '').toLowerCase() === s.toLowerCase() ? ' on' : ''), title: s, style: { background: s }, onclick: () => set(s) })) : null,
        spec.clear && v ? el('button', { className: 'mini', title: i18n('恢复默认'), innerHTML: ico('reset'), onclick: () => set('') }) : null);
      break;
    }
    case 'cvar': {
      const scope = spec.scope || document.documentElement;
      const cur = v || resolveColor(spec.k, scope);
      const val = el('span', { className: 'val' + (v ? '' : ' def'), textContent: v ? v : i18n('默认') });
      const c = el('input', { type: 'color', value: cur, oninput: () => { val.textContent = c.value; val.classList.remove('def'); set(c.value, true); } });
      ctl = el('div', { className: 'cv' }, c, val, v ? el('button', { className: 'mini', title: i18n('恢复默认'), innerHTML: ico('reset'), onclick: () => { delete obj[spec.k]; onChange(spec, false); } }) : null);
      break;
    }
    case 'date':
      ctl = el('input', { type: 'date', value: v || '', onchange: (e) => set(e.target.value) });
      break;
    case 'folders': {
      const cur = Array.isArray(v) ? v : [];
      ctl = el('div', { className: 'fchips' });
      topFolders().then(fs => ctl.replaceChildren(
        el('button', { className: 'fchip' + (cur.length ? '' : ' on'), textContent: i18n('全部'), onclick: () => set([]) }),
        ...fs.map(f => el('button', { className: 'fchip' + (cur.includes(f.id) ? ' on' : ''), textContent: f.title,
          onclick: () => set(cur.includes(f.id) ? cur.filter(x => x !== f.id) : [...cur, f.id]) }))));
      break;
    }
    case 'num':
      ctl = el('input', { type: 'number', value: v ?? 0, step: spec.step || 1, min: spec.min, max: spec.max, oninput: (e) => set(+e.target.value || 0, true), onchange: (e) => set(+e.target.value || 0) });
      break;
    case 'len': {
      // 长度：自动 / 填满 / 数字 + 单位
      const units = spec.fill === false ? ['auto', 'px', '%', 'vh'] : ['auto', 'fill', 'px', '%', 'vh'];
      const lab = { auto: spec.autoLabel || i18n('自动'), fill: i18n('填满'), px: 'px', '%': '%', vh: 'vh' };
      const m = String(v || 'auto').match(/^(-?[\d.]+)(px|%|vh)$/);
      const unit = m ? m[2] : (v === 'fill' ? 'fill' : 'auto');
      const num = el('input', { type: 'number', value: m ? m[1] : '', placeholder: '—', disabled: !m,
        oninput: () => { if (num.value !== '') set(num.value + sel.value, true); }, onchange: () => { if (num.value !== '') set(num.value + sel.value); } });
      const sel = el('select', { onchange: () => {
        const u = sel.value;
        if (u === 'auto' || u === 'fill') return set(spec.blank && u === 'auto' ? '' : u);
        set((num.value || (u === 'px' ? 320 : u === '%' ? 100 : 50)) + u);
      } }, units.map(u => el('option', { value: u, textContent: lab[u], selected: u === unit })));
      ctl = el('div', { className: 'len' }, num, sel);
      break;
    }
    case 'box4': {
      // 上 右 下 左，可以写 auto
      const cur = Array.isArray(v) ? v : null;
      const shown = cur || spec.def || [0, 0, 0, 0];
      const parse = (s) => s.trim() === 'auto' && spec.auto ? 'auto' : (+s || 0);
      const ins = [i18n('上'), i18n('右'), i18n('下'), i18n('左')].map((t, i) => el('label', {}, el('input', { type: 'text', value: shown[i], placeholder: t,
        oninput: () => set(ins.map(l => parse(l.firstChild.value)), true), onchange: () => set(ins.map(l => parse(l.firstChild.value))) }), el('small', { textContent: t })));
      ctl = el('div', { className: 'box4' + (cur ? '' : ' def') }, ins,
        spec.def && cur ? el('button', { className: 'mini', title: i18n('恢复默认'), innerHTML: ico('reset'), onclick: () => set(null) }) : null);
      break;
    }
    case 'anchor':
      ctl = el('div', { className: 'anchor9' }, ['tl', 'tc', 'tr', 'cl', 'cc', 'cr', 'bl', 'bc', 'br'].map(a =>
        el('button', { className: a === v ? 'on' : '', title: { tl: i18n('左上'), tc: i18n('上中'), tr: i18n('右上'), cl: i18n('左中'), cc: i18n('正中'), cr: i18n('右中'), bl: i18n('左下'), bc: i18n('下中'), br: i18n('右下') }[a], onclick: () => set(a) })));
      break;
    case 'perm':
      // 可选权限（HB-006）：没授予时显示「允许」按钮；授予后这一项由 when 隐藏
      ctl = el('div', { className: 'perm' }, el('button', { className: 'b', textContent: i18n('允许'), onclick: (e) => { e.stopPropagation(); askPerm(spec.perm); } }),
        spec.hint ? el('small', { className: 'hint', textContent: spec.hint }) : null);
      break;
    case 'textarea':
      ctl = el('textarea', { value: v ?? '', placeholder: spec.ph || '', className: spec.mono ? 'mono' : '', spellcheck: !spec.mono, oninput: (e) => set(e.target.value, true) });
      break;
    default:
      ctl = el('input', { type: 'text', value: v ?? '', placeholder: spec.ph || '', oninput: (e) => set(e.target.value, true) });
  }
  nameControls(ctl, spec.label, spec.k);
  // 说明写在设置项下面（「允许」按钮的说明在按钮旁边，上面已经放了）
  return el('div', { className: 'f' + (spec.wide ? ' wide' : ''), dataset: { k: spec.k } }, el('span', { textContent: spec.label }), ctl,
    spec.hint && spec.t !== 'perm' ? el('small', { className: 'hint f-hint', textContent: spec.hint }) : null);
}
/* 无障碍（HB-014）：设置项的输入框、滑块、颜色选择器没有自己的名称时，用设置项的标题当名称；
   第一个控件记下设置项的 key，侧栏重画后焦点能回到原来的位置 */
function nameControls(ctl, label, k) {
  if (!ctl || !ctl.querySelectorAll) return;
  const list = [ctl, ...ctl.querySelectorAll('input, select, textarea, button')].filter(x => x.matches?.('input, select, textarea, button'));
  // 下拉框的选项文字不是它的名字（读屏软件只念「下拉框」），也要补；长度里的单位下拉框叫「宽度 单位」以免和数字框重名
  for (const x of list) if (label && !x.getAttribute('aria-label') && !x.title && (x.tagName === 'SELECT' || !(x.textContent || '').trim()) && !x.labels?.length)
    x.setAttribute('aria-label', x.tagName === 'SELECT' && x.parentElement?.classList.contains('len') ? i18nf('{0} 单位', label) : label);
  if (k && list[0]) list[0].dataset.fk = k;
}

/* 主题（HB-008，core/theme.js）：只换配色、字体、圆角、毛玻璃和背景。
   模块、快捷方式、便签等内容，模块自己的颜色，自定义 CSS 和其他设置都不变。整个换主题是一次改动，撤销一次就换回来 */
const themeOpt = { keepBg: true, clearMods: false };
const themeApplyOpts = () => ({ keepBackground: themeOpt.keepBg && page.bgType === 'image' });
function applyTheme(t, msg) {
  takeSnapshot('theme');
  page = HBTheme.apply(page, t, DEFAULT_PAGE, themeApplyOpts());
  if (themeOpt.clearMods) HBTheme.clearModuleColors(root);
  commit();
  toast(msg || i18n('已换成主题：') + themeName(t), { t: i18n('撤销'), run: undo });
}
/* ================= 日夜主题规则（HB-023） =================
   规则存在 page.dayNight，默认关闭（见 core/theme.js 的 cleanRule）。打开后按系统深浅色或按时间分白天、夜间，各用一个主题。
   只在时段变了（和 last 不一样）时切换，所以中间手动换的主题保留到下一次切换。切换只改主题字段（HBTheme.apply），
   保留背景图片；在编辑或预览主题时先不换，退出后再换。切换是一次改动：撤销一次回到切换前，提示条里也能「换回来」。
   后台的标签页不自己换（不然几十个标签页同时写），回到前台时再看，或者跟着别的标签页存的结果走 */
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
let dnTimer = 0;
const dnRule = () => HBTheme.cleanRule(page.dayNight, themeCtx());
const dnEnv = () => ({ now: new Date(), dark: darkMQ.matches });
/* 按规则改 page（不保存、不画），返回 { t, prev, slot }；不用换时返回 null */
function dayNightSwitch(force) {
  const r = dnRule(), slot = force ? (r.on ? HBTheme.slotAt(r, dnEnv()) : null) : HBTheme.dueSlot(r, dnEnv());
  if (!slot) return null;
  const t = HBTheme.ruleThemeFile(r[slot]), prev = HBTheme.extract(page);
  page.dayNight = { ...r, last: slot };
  if (t) page = HBTheme.apply(page, t, DEFAULT_PAGE, { keepBackground: page.bgType === 'image' });
  return { t, prev, slot, changed: JSON.stringify(prev) !== JSON.stringify(HBTheme.extract(page)) };
}
function dayNightToast(x) {
  if (!x?.t || !x.changed) return;
  const name = themeName(x.t);
  toast(x.slot === 'night' ? i18nf('已按日夜规则换成夜间主题「{0}」', name) : i18nf('已按日夜规则换成白天主题「{0}」', name),
    { t: i18n('换回来'), run: () => restoreLook(x.prev) }, 6000);
}
/* 换回切换前的主题：只改主题字段；last 不变，所以到下一次切换之前不会再自动换 */
function restoreLook(prev) {
  for (const k of HBTheme.THEME_KEYS) { if (prev[k] === undefined) delete page[k]; else page[k] = clone(prev[k]); }
  commit(); toast(i18n('已换回原来的主题，到下一次切换前不会再自动换'));
}
function checkDayNight() {
  scheduleDayNight();
  if (!booted || editing || themePv || document.hidden) return;
  if (!HBTheme.dueSlot(dnRule(), dnEnv())) return;
  if (saveT) flushSave(); // 先存下还没保存的改动，切换单独算一次改动
  const x = dayNightSwitch(); if (!x) return;
  flushSave(); render(); // 马上存：别的标签页读到后就不会再换一次
  dayNightToast(x);
}
function scheduleDayNight() {
  clearTimeout(dnTimer); dnTimer = 0;
  const r = dnRule(); if (!r.on) return;
  const ms = HBTheme.nextSwitch(r, new Date());
  if (ms != null) dnTimer = setTimeout(checkDayNight, Math.min(ms + 500, 3600e3)); // 最多一小时后再看一次：电脑睡眠、改时间也不会错过
}
darkMQ.addEventListener?.('change', checkDayNight);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDayNight(); });
/* 编辑 › 页面 › 主题 里的「日夜自动切换」 */
function dayNightSection() {
  const r = dnRule();
  const val = (v) => typeof v === 'string' ? v : v.id || 'copy';
  const themeOpts = (v) => {
    const o = HBTheme.BUILTIN.map(t => [t.id, themeName(t)]).concat(myThemes.map(t => [t.id, t.name]));
    if (typeof v !== 'string' && !o.some(([id]) => id === val(v))) o.push([val(v), v.name || i18n('未命名主题')]); // 别的电脑上的我的主题：规则里存着副本
    return o;
  };
  const pickTheme = (id, old) => {
    if (HBTheme.BUILTIN.some(t => t.id === id)) return id;
    const m = myThemes.find(t => t.id === id);
    return m ? { id: m.id, name: m.name, tokens: clone(m.tokens) } : old;
  };
  const o = { on: r.on, by: r.by, day: val(r.day), night: val(r.night) };
  const set = (patch) => {
    const next = { ...r, ...patch };
    page.dayNight = HBTheme.cleanRule(next, themeCtx());
    if (page.dayNight.on) dayNightSwitch(true); // 打开或改规则时，马上换成现在这个时段的主题（和改规则是同一次改动）
    commit(); scheduleDayNight();
  };
  const timeIn = (k, label) => el('div', { className: 'f' }, el('span', { textContent: label }),
    el('input', { type: 'time', value: r[k], ariaLabel: label, dataset: { fk: 'dn-' + k }, onchange: (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) set({ [k]: e.target.value }); } }));
  const now = HBTheme.slotAt(r, dnEnv()), next = HBTheme.nextSwitch(r, new Date());
  const when = next != null ? new Date(Date.now() + next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  return [
    el('h5', { textContent: i18n('日夜自动切换') }),
    field({ k: 'on', label: i18n('自动切换主题'), t: 'toggle' }, o, () => set({ on: o.on })),
    r.on ? field({ k: 'by', label: i18n('按什么切换'), t: 'seg', opts: [['system', i18n('系统深浅色')], ['time', i18n('时间')]] }, o, () => set({ by: o.by })) : null,
    r.on && r.by === 'time' ? timeIn('dayAt', i18n('白天从')) : null,
    r.on && r.by === 'time' ? timeIn('nightAt', i18n('夜间从')) : null,
    r.on ? field({ k: 'day', label: i18n('白天用'), t: 'select', opts: themeOpts(r.day) }, o, () => set({ day: pickTheme(o.day, r.day) })) : null,
    r.on ? field({ k: 'night', label: i18n('夜间用'), t: 'select', opts: themeOpts(r.night) }, o, () => set({ night: pickTheme(o.night, r.night) })) : null,
    el('p', { className: 'hint dnnote', role: 'status', textContent: !r.on ? i18n('打开后按系统的深浅色或按时间，白天和夜间各用一个主题。只换主题，不改模块和内容。')
      : (now === 'night' ? i18n('现在是夜间。') : i18n('现在是白天。')) + (when ? i18nf('下一次切换在 {0}。', when) : '') + i18n('手动换的主题会保留到下一次切换。') }),
  ];
}

/* 内置主题的名字和说明是中文原文，要翻译；我的主题是用户自己起的名字，原样显示 */
const isBuiltin = (t) => HBTheme.BUILTIN.includes(t);
const themeName = (t) => isBuiltin(t) ? i18n(t.name) : (t.name || i18n('未命名主题'));
const themeDesc = (t) => isBuiltin(t) ? i18n(t.desc) : (t.desc || '');

/* ---------- 主题库（HB-016） ----------
   我的主题存在这台电脑的 myThemes 里（不同步，进完整备份）。可以把当前外观存成一个、从文件导入、导出成文件、删除（可撤销）。
   导入的主题先整页预览：只换看到的样子，不改 page、不保存；点「应用」才和点主题卡片一样换上（能撤销），点「取消」或按 Esc 就回到原样。
   布局有任何改动（save）、撤销、退出编辑都会结束预览 */
let themeNaming = null; // 「存为我的主题」的名字输入框里的字；null 表示没打开
const themeCtx = () => ({ fonts: Object.keys(FONTS), cssVars: Object.keys(CV) });
const saveMyThemes = () => chrome.storage.local.set({ myThemes });
/* 两个主题套在同一个页面上效果一样 */
const sameTheme = (a, b) => HBTheme.matches(HBTheme.apply(DEFAULT_PAGE, a, DEFAULT_PAGE), b, DEFAULT_PAGE);
function downloadTheme(file) {
  const slug = String(file.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  download(`homebase-theme-${slug || file.id || 'custom'}.json`, HBTpl.build('theme', file, { name: file.name || '', desc: file.desc || '', appVersion: appVersion() }) || file);
}
function currentThemeName() {
  const o = themeApplyOpts(), on = (t) => HBTheme.matches(page, t, DEFAULT_PAGE, o);
  const t = HBTheme.BUILTIN.find(on) || myThemes.find(on);
  return t ? themeName(t) : '';
}
const exportLook = () => downloadTheme(HBTheme.toFile(page, { name: currentThemeName() || i18n('自定义主题') }));
function saveMyTheme(name) {
  name = String(name || '').trim();
  if (!name) return toast(i18n('请先填一个名字'));
  const o = themeApplyOpts(), on = (t) => HBTheme.matches(page, t, DEFAULT_PAGE, o);
  const same = HBTheme.BUILTIN.find(on) || myThemes.find(on);
  if (same) { themeNaming = null; renderSide(); return toast(isBuiltin(same) ? i18nf('当前外观就是内置主题「{0}」，不用再存', themeName(same)) : i18nf('当前外观已经在我的主题里：{0}', same.name)); }
  if (myThemes.length >= HBTheme.MAX_LIB) return toast(i18nf('我的主题最多 {0} 个，请先删掉一些', HBTheme.MAX_LIB), null, 4000);
  const r = HBTheme.validate(HBTheme.toFile(page), themeCtx());
  if (!r.ok) return toast(i18n('当前外观无法存成主题'));
  myThemes.unshift(HBTheme.libraryEntry(r.theme, { name, at: Date.now(), taken: new Set(myThemes.map(t => t.id)) }));
  saveMyThemes(); themeNaming = null; renderSide();
  toast(i18nf('已存为我的主题「{0}」', name));
}
function delMyTheme(id) {
  const i = myThemes.findIndex(t => t.id === id);
  if (i < 0) return;
  const [t] = myThemes.splice(i, 1);
  saveMyThemes(); renderSide();
  toast(i18nf('已删除主题「{0}」', t.name), { t: i18n('撤销'), run: () => {
    if (myThemes.some(x => x.id === t.id)) return;
    myThemes.splice(Math.min(i, myThemes.length), 0, t); saveMyThemes(); renderSide();
  } }, 6000);
}
/* 校验结果里的说明是中文原文（core/theme.js），带字段名的套模板翻译 */
const THEME_ERR = [
  [/^不认识的字段：(.*)$/s, '不认识的字段：{0}'], [/^不能改的颜色：(.*)$/s, '不能改的颜色：{0}'], [/^不支持的主题版本：(.*)$/s, '不支持的主题版本：{0}'],
  [/^(.*) 的值不对$/s, '{0} 的值不对'], [/^(.*) 不是 #rrggbb 颜色$/s, '{0} 不是 #rrggbb 颜色'], [/^(.*) 不是数字$/s, '{0} 不是数字'],
  [/^(.*) 不是 true \/ false$/s, '{0} 不是 true / false'], [/^(.*) 不是颜色$/s, '{0} 不是颜色'],
];
const themeErr = (m) => { for (const [re, tpl] of THEME_ERR) { const x = re.exec(m); if (x) return i18nf(tpl, x[1]); } return i18n(m); };
function importTheme() {
  pickFile('application/json,.json', async (file) => {
    let d;
    try { d = JSON.parse(await file.text()); } catch (_) { return themeImportFailed(i18n('文件不是有效的 JSON')); }
    const kind = HBTheme.classify(d);
    if (kind !== 'theme') return themeImportFailed({
      'too-new': i18n('这个主题来自更新版本的 Homebase，请先更新扩展'),
      backup: i18n('这是完整备份，请在「更多 › 导入配置」里导入'),
      module: i18n('这是单个模块的文件，请在「添加模块」里用「从文件导入模块」'),
    }[kind] || i18n('不是 Homebase 的主题文件'));
    const r = HBTheme.validate(d, themeCtx());
    if (!r.ok) return themeImportFailed(r.errors.map(themeErr).join('；'));
    startThemePreview(r.theme, r.errors);
  });
}
function themeImportFailed(msg) {
  $('#sideBody')?.prepend(el('p', { className: 'hint err', role: 'alert', textContent: i18n('导入主题失败：') + msg }));
  toast(i18n('导入主题失败：') + msg, null, 5000);
}
function startThemePreview(theme, errors = []) {
  endThemePreview();
  themePv = { theme, errors };
  applyPage();
  const name = theme.name || i18n('导入的主题');
  const bar = el('div', { id: 'themePv', role: 'region', ariaLabel: i18n('主题预览') },
    el('span', { className: 'tpv-t' }, i18n('正在预览主题：'), el('b', { textContent: name })),
    errors.length ? el('details', { className: 'tpv-w' }, el('summary', { textContent: i18nf('{0} 项不兼容，已忽略', errors.length) }),
      el('ul', {}, errors.map(m => el('li', { textContent: themeErr(m) })))) : null,
    el('span', { className: 'tpv-b' },
      el('button', { className: 'primary', textContent: i18n('应用'), onclick: acceptThemePreview }),
      el('button', { className: 'b', textContent: i18n('取消'), onclick: () => { endThemePreview(); toast(i18n('已取消预览，外观没有改')); } })));
  document.body.append(bar);
  bar.querySelector('.primary').focus();
}
function endThemePreview() {
  if (!themePv) return;
  themePv = null;
  $('#themePv')?.remove();
  applyPage();
}
/* 应用预览中的主题：和点主题卡片一样（存以前的版本，一次撤销），再存进我的主题（已有一样的就不重复存） */
function acceptThemePreview() {
  if (!themePv) return;
  const t = themePv.theme;
  endThemePreview();
  const name = t.name || i18n('导入的主题');
  const dup = HBTheme.BUILTIN.find(x => sameTheme(x, t)) || myThemes.find(x => sameTheme(x, t));
  let entry = null;
  if (!dup && myThemes.length < HBTheme.MAX_LIB) {
    entry = HBTheme.libraryEntry(t, { name, at: Date.now(), taken: new Set(myThemes.map(x => x.id)) });
    myThemes.unshift(entry); saveMyThemes();
  }
  applyTheme(entry || dup || t, dup ? i18nf('已换成主题：{0}（和「{1}」一样，没有重复存）', name, themeName(dup))
    : entry ? i18nf('已换成主题：{0}，并存进了我的主题', name)
    : i18nf('已换成主题：{0}；我的主题已满 {1} 个，没有存进去', name, HBTheme.MAX_LIB));
}
/* 预览图（HB-009）：一块缩小的页面，用 pageLook 算出的同一套 CSS 变量画，所以和套用后的样子一致。
   nodes：要画的模块（主页配方画它自己的布局；主题画一组示例模块） */
const THUMB_SAMPLE = () => [P('clock', { width: 12 }), P('search'), P('shortcuts', { width: 8, boxed: true }), P('note', { width: 4, boxed: true })];
function thumbNode(n) {
  const w = Math.max(2, Math.min(12, n.lay?.span || 12)), card = !!n.lay?.card;
  const inner = n.type === 'clock' ? el('b', { className: 'tp-clock', textContent: '9:41' })
    : n.type === 'search' ? el('i', { className: 'tp-search' })
    : n.type === 'logo' ? el('b', { className: 'tp-logo', textContent: 'Aa' })
    : n.type === 'shortcuts' ? el('span', { className: 'tp-tiles' }, [0, 1, 2, 3].map(() => el('i')))
    : n.type === 'folders' ? el('span', { className: 'tp-chips' }, [0, 1, 2].map(() => el('i')))
    : n.type === 'text' ? el('b', { className: 'tp-text', textContent: (n.text || 'Aa').slice(0, 8) })
    : el('span', { className: 'tp-lines' }, el('i'), el('i'), el('i', { className: 'acc' }));
  return el('span', { className: 'tp-m' + (card ? ' card' : ''), style: { flexBasis: `calc(${(w / 12) * 100}% - 4px)` } }, inner);
}
function themeThumb(p, nodes = THUMB_SAMPLE()) {
  const look = pageLook(p);
  const t = el('span', { className: 'tp' + (look.glass ? ' glass' : '') }, nodes.map(thumbNode));
  t.setAttribute('aria-hidden', 'true');
  t.dataset.mode = look.mode;
  for (const [k, v] of Object.entries(look.vars)) t.style.setProperty(k, v);
  t.style.background = look.bg || 'var(--base)';
  return t;
}
/* 官方主页配方（HB-037）：一个内置主题 + 「主体」容器里的一组模块，数据在 core/recipes.js（扩展自带，离线可用，示例内容不含个人数据）。
   点卡片先看套用后会变什么（HB-036 的改动清单）：可以不换主题，也可以把自己现在的便签、待办、网站等搬进配方里同类的模块。
   套用 = 换掉「主体」里的模块（顶栏不变）+ 可选换主题，先存一份以前的版本，一次撤销全部回来 */
const RECIPES = HBRecipes.LIST;
const recipeTheme = (r) => HBTheme.BUILTIN.find(t => t.id === r.theme);
const RECIPE_FIELDS = (() => {
  const o = { shortcuts: ['source'], quote: ['source'] }; // 来源跟着内容走：书签文件夹做的网站、自己写的名言
  for (const c of Object.values(HBBackup.SHARE_CATS)) for (const [t, ks] of Object.entries(c)) o[t] = [...(o[t] || []), ...ks];
  return o;
})();
const recipeKids = (r) => HBRecipes.build(r.id, { tr: i18n }).kids.map(([t, p]) => P(t, p));
/* 套用后的 { page, root, kids, carried, left }，不改现在的 */
function recipeResult(r, { theme = true, keep = true } = {}) {
  let kids = recipeKids(r), carried = 0, left = 0;
  const host = findRole('main') || root;
  if (keep) {
    const defs = Object.fromEntries(Object.entries(TYPES).map(([t, x]) => [t, x.def || {}]));
    ({ kids, carried, left } = HBRecipes.carry(kids, host, RECIPE_FIELDS, defs));
  }
  const p = theme ? HBTheme.apply(page, recipeTheme(r), DEFAULT_PAGE, themeApplyOpts()) : clone(page);
  const rt = clone(root);
  let h = rt; walk(rt, n => { if (n.id === host.id) h = n; });
  h.kids = kids;
  if (theme && themeOpt.clearMods) HBTheme.clearModuleColors(rt);
  return { page: p, root: rt, kids, carried, left };
}
function applyRecipe(r, o) {
  const res = recipeResult(r, o); // 按现在的样子重新算：对话框开着时页面可能又改了
  takeSnapshot('recipe');
  page = res.page; root = res.root; selId = null;
  commit();
  toast(i18n('已套用主页配方：') + i18n(r.name), { t: i18n('撤销'), run: undo }, 6000);
}
function recipeDlg(r) {
  const o = { theme: true, keep: true };
  const pv = el('div', { className: 'rc-pv' }), changes = el('ul', { className: 'tpl-notes imp-changes' });
  const opt = (label, k) => el('label', { className: 'gopt' }, el('input', { type: 'checkbox', checked: o[k], onchange: (e) => { o[k] = e.target.checked; paint(); } }), el('span', { textContent: label }));
  const paint = () => {
    const res = recipeResult(r, o);
    pv.replaceChildren(themeThumb(res.page, res.kids));
    const items = importChanges(HBBackup.importDiff({ page, root }, { page: res.page, root: res.root }));
    if (o.keep) items.unshift({ t: res.carried ? i18nf('你 {0} 个模块的内容会放进配方里同类的模块', res.carried) : i18n('配方里没有能放你现在内容的模块，会用示例内容') });
    if (o.keep && res.left) items.push({ t: i18nf('还有 {0} 个模块的内容在配方里没有地方放，套用后不在了（可以撤销）', res.left), warn: true });
    changes.replaceChildren(...items.map(x => el('li', { className: x.warn ? 'warn' : '', textContent: x.t })));
  };
  const go = el('button', { type: 'button', className: 'primary', textContent: i18n('套用'), onclick: () => { closeGroupDlg(); applyRecipe(r, o); } });
  groupOverlay(i18nf('套用主页配方「{0}」', i18n(r.name)), el('div', {},
    el('p', { className: 'ghint', textContent: i18n(r.desc) }), pv,
    opt(i18n('换上配方的主题'), 'theme'),
    opt(i18n('保留我现在的内容（便签、待办、网站等放进配方里同类的模块）'), 'keep'),
    el('h4', { className: 'imp-h', textContent: i18n('套用后') }),
    el('div', { role: 'status' }, changes),
    el('p', { className: 'ghint rc-foot', textContent: i18n('顶栏不变。套用前会存一份以前的版本，可以撤销。') })),
    el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), go));
  paint(); go.focus();
}
/* ---------- 首次安装的三步引导（HB-017）：起点 → 网站从哪来 → 颜色 ----------
   每选一下，后面的页面就跟着换（不保存）；点「完成」才保存，一次撤销全部回来；跳过、Esc、点外面都换回原来的默认主页。
   不强制任何权限：只有选「最常访问」时才请求读取最常访问的网站，不允许也能继续。记录存在 storage.local.onboard（只在这台电脑） */
let onb = null; // { base: { page, root }, c, step, t0, done, thumbs, box, foot }
/* Chrome 138 起，扩展的新标签页底部有一栏 Chrome 自己加的页脚（「自定义 Chrome」按钮），扩展没法隐藏，也读不到它开没开；只能告诉用户怎么关 */
const FOOTER_TIP = () => i18n('底部的「自定义 Chrome」那一栏是 Chrome 自己加的，Homebase 关不掉：右键点它选择隐藏页脚，或在「自定义 Chrome」面板里关掉「在新标签页上显示页脚」');
let seeded = null; // 全新安装时默认主页里放了几个用户自己的网站：{ links, bm（书签栏）, top（最常访问） }
const onbStarts = () => ['chrome', ...RECIPES.map(r => r.id)];
function onbBuild(c) {
  const r = RECIPES.find(x => x.id === c.start);
  let p = clone(onb.base.page);
  const rt = clone(onb.base.root), host = HBTree.findRole(rt, 'main') || rt;
  if (r) { p = HBTheme.apply(p, recipeTheme(r), DEFAULT_PAGE, { keepBackground: false }); host.kids = recipeKids(r); }
  let sc = null; walk(host, n => { if (!sc && n.type === 'shortcuts') sc = n; });
  if (sc && c.sites === 'bookmarks') Object.assign(sc, { source: 'bookmarks', folder: '', sub: false });
  if (sc && c.sites === 'top') sc.source = 'top';
  if (c.mode !== 'keep') p.mode = c.mode;
  return { page: p, root: rt, hasSites: !!sc };
}
function onboardDlg() {
  if (onb) return;
  onb = { base: { page: clone(page), root: clone(root) }, c: HBOnboard.clean(null, onbStarts()), step: 0, t0: Date.now(), done: false };
  const kidsOf = (rt) => (HBTree.findRole(rt, 'main') || rt).kids || [];
  onb.thumbs = { chrome: themeThumb(onb.base.page, kidsOf(onb.base.root)) };
  for (const r of RECIPES) onb.thumbs[r.id] = themeThumb(HBTheme.apply(onb.base.page, recipeTheme(r), DEFAULT_PAGE, { keepBackground: false }), recipeKids(r));
  onb.box = el('div', { className: 'onb' }); onb.foot = el('div', { className: 'row onb-foot' });
  const card = groupOverlay(i18n('欢迎使用 Homebase'), onb.box, onb.foot);
  card.classList.add('onb-card');
  grpDlg.onClose = onbClosed;
  onbStep();
}
function onbSet(k, v) { onb.c = HBOnboard.clean({ ...onb.c, [k]: v }, onbStarts()); onbStep(k); }
function onbStep(focusK) {
  const { c, step } = onb, b = onbBuild(c);
  page = b.page; root = b.root; render(); // 后面的页面跟着换，先不保存
  const pick = (k, v, label, desc, extra, run) => el('button', { type: 'button', className: 'onb-opt' + (c[k] === v ? ' on' : ''), ariaPressed: String(c[k] === v), dataset: { k, v },
    onclick: run || (() => onbSet(k, v)) }, extra || null, el('span', { className: 'onb-t' }, el('strong', { textContent: label }), desc ? el('small', { textContent: desc }) : null));
  const head = (t, hint) => [el('h4', { className: 'onb-h', textContent: t }), el('p', { className: 'ghint onb-hint', textContent: hint })];
  let parts;
  if (step === 0) {
    parts = [...head(i18n('选一个起点'), i18n('先选一个，马上就能用；以后随时都能改。')),
      el('div', { className: 'onb-grid', role: 'group', ariaLabel: i18n('起点') },
        pick('start', 'chrome', i18n('像 Chrome'), i18n('搜索框和常用网站，和原来的新标签页差不多'), onb.thumbs.chrome.cloneNode(true)),
        ...RECIPES.map(r => pick('start', r.id, i18n(r.name), i18n(r.desc), onb.thumbs[r.id].cloneNode(true))))];
  } else if (step === 1) {
    const topDesc = chrome.topSites ? i18n('按你常去的网站自动列出') : i18n('按你常去的网站自动列出；会问你是否允许读取，不允许也没关系');
    const top = pick('sites', 'top', i18n('最常访问'), topDesc, null, async () => { // 点了才请求；不允许就留在原来的选择
      if (!chrome.topSites && !(await chrome.permissions?.request({ permissions: ['topSites'] }).catch(() => false))) {
        onb.msg = i18n('没有允许读取，先用别的；以后可以在网站图标的设置里改。'); return onbStep('sites');
      }
      onbSet('sites', 'top');
    });
    parts = [...head(i18n('网站从哪来'), b.hasSites ? i18n('主页上的网站图标显示哪些网站。') : i18n('这个起点没有网站图标；以后可以在编辑里加。'))];
    if (b.hasSites) parts.push(el('div', { className: 'onb-list', role: 'group', ariaLabel: i18n('网站从哪来') },
      c.start === 'chrome' && seeded?.bm ? pick('sites', 'default', i18n('你书签栏里的网站'), i18nf('已经放了 {0} 个，是复制的：在主页上改不影响书签', seeded.links.length))
        : c.start === 'chrome' && seeded?.top ? pick('sites', 'default', i18n('你常去的网站'), i18nf('已经放了 {0} 个，以后可以加、删、改', seeded.links.length))
        : pick('sites', 'default', c.start === 'chrome' ? i18n('常用网站') : i18n('起点自带的网站'), i18n('先放几个，以后可以加、删、改')),
      pick('sites', 'bookmarks', i18n('书签栏'), i18n('显示 Chrome 书签栏里的网站；在主页上改也会改书签')),
      top));
  } else {
    parts = [...head(i18n('颜色'), i18n('选浅色还是深色；以后可以在「主题」里换别的。')),
      el('div', { className: 'onb-list onb-modes', role: 'group', ariaLabel: i18n('颜色') },
        pick('mode', 'keep', i18n('用起点的颜色')), pick('mode', 'auto', i18n('跟随系统')), pick('mode', 'light', i18n('浅色')), pick('mode', 'dark', i18n('深色'))),
      el('ul', { className: 'onb-tips' },
        el('li', { textContent: i18n('想改哪里：点右下角的铅笔，任何模块都能改、能拖') }),
        el('li', { textContent: i18nf('找功能：按 {0} 打开命令面板', IS_MAC ? '⌘K' : 'Ctrl+K') }),
        el('li', { textContent: i18n('从别的电脑搬过来：在编辑里的「更多 › 备份与迁移」导入备份') }),
        el('li', { textContent: FOOTER_TIP() }))];
  }
  if (onb.msg) { parts.push(el('p', { className: 'onb-msg', role: 'status', textContent: onb.msg })); onb.msg = ''; }
  onb.box.replaceChildren(...parts);
  const last = step === 2;
  const next = el('button', { type: 'button', className: 'primary onb-next', textContent: last ? i18n('完成') : i18n('下一步'), onclick: () => { if (last) onbFinish(); else { onb.step++; onbStep(); } } });
  onb.foot.replaceChildren(...[
    el('button', { type: 'button', className: 'onb-skip', textContent: i18n('跳过'), title: i18n('先用默认的主页，以后再改'), onclick: closeGroupDlg }),
    el('span', { className: 'onb-n', textContent: i18nf('第 {0} 步，共 3 步', step + 1) }),
    step ? el('button', { type: 'button', textContent: i18n('上一步'), onclick: () => { onb.step--; onbStep(); } }) : null,
    next].filter(Boolean));
  (focusK && onb.box.querySelector(`.onb-opt[data-k="${focusK}"].on`) || next).focus();
}
/* 引导开着时，别的电脑、别的标签页的布局到了：关掉引导用那一份，不能再换回默认主页把它盖掉 */
function onbYield() {
  if (!onb || onb.done) return false;
  onb.done = true; closeGroupDlg(); onb = null;
  return true;
}
/* 工具栏弹窗在还没有布局时（刚装好、没改过主页）加的网站，记在 popupPending 里：主页打开时放进第一个网站图标模块再存 */
let pendingBusy = false;
async function takePending() {
  if (pendingBusy || onb || !booted) return;
  pendingBusy = true;
  try {
    const { popupPending: P } = await chrome.storage.local.get('popupPending');
    if (!Array.isArray(P) || !P.length) return;
    await chrome.storage.local.remove('popupPending');
    let n = null; walk(root, x => { if (!n && x.type === 'shortcuts' && (x.source || 'list') === 'list') n = x; });
    if (!n) { n = mk('shortcuts', { links: [] }); (findRole('main') || root).kids.push(n); }
    if (!Array.isArray(n.links)) n.links = [];
    for (const l of P) if (l && /^https?:/i.test(l.url) && !n.links.some(x => HBQuick.normUrl(x.url) === HBQuick.normUrl(l.url))) n.links.push({ title: String(l.title || '').slice(0, 200), url: l.url, added: Date.now() });
    save(); renderSoon();
  } finally { pendingBusy = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) takePending(); });
function onbFinish() {
  const c = onb.c, b = onbBuild(c);
  onb.done = true;
  closeGroupDlg();
  page = b.page; root = b.root; selId = null;
  commit(); // 一次撤销回到原来的默认主页
  chrome.storage.local.set({ onboard: HBOnboard.record('done', c, Date.now() - onb.t0, Date.now()) }).catch(() => {});
  onb = null; takePending();
  toast(i18n('主页设置好了。点右下角的铅笔可以随时修改'), { t: i18n('撤销'), run: undo }, 8000);
}
function onbClosed() {
  if (!onb || onb.done) return;
  page = onb.base.page; root = onb.base.root; render(); // 换回原来的默认主页，不保存
  chrome.storage.local.set({ onboard: HBOnboard.record('skip', onb.c, Date.now() - onb.t0, Date.now()) }).catch(() => {});
  onb = null; takePending();
  toast(i18n('先用默认的主页。以后想换样子，可以在编辑里的「主题」套用主页配方'), null, 6000);
}
/* 官方模板目录（HB-038）：读扩展自带的 catalog/index.json（纯数据，离线），列出官方主题和主页配方，
   每条有预览图、作者、版本、许可和兼容信息；套用走扩展自带的主题 / 配方（配方先看预览），也可以下载模板文件（摘要对得上才下载） */
let catalogFilter = 'all';
const CAT_WHY = { app: (v) => i18nf('需要 Homebase {0} 或更新的版本', v), format: () => i18n('文件格式比这个版本新'),
  theme: (v) => i18nf('这个版本没有主题 {0}', v), recipe: (v) => i18nf('这个版本没有主页配方 {0}', v), modules: (v) => i18nf('这个版本没有这些模块：{0}', v.join(listSep())) };
async function loadCatalog() {
  let idx = null;
  try { const r = await fetch(chrome.runtime.getURL('catalog/index.json')); if (r.ok) idx = await r.json(); } catch (_) {}
  return HBCatalog.clean(idx, { appVersion: appVersion(), themes: HBTheme.BUILTIN.map(t => t.id), recipes: RECIPES.map(r => r.id), types: Object.keys(TYPES) });
}
async function catalogDlg() {
  const C = await loadCatalog();
  if (!C.ok) return toast(i18n('模板目录读不了'));
  const lang = window.HB_LANG === 'en' ? 'en' : 'zh';
  const list = el('div', { className: 'cat-list', role: 'list', ariaLabel: i18n('模板目录') });
  const KIND = { theme: i18n('主题'), recipe: i18n('主页配方') };
  const segs = [['all', i18n('全部')], ['recipe', i18n('主页配方')], ['theme', i18n('主题')]].map(([k, t]) =>
    el('button', { type: 'button', className: 'b', textContent: t, onclick: () => { catalogFilter = k; paint(); } }));
  const row = (e) => {
    const th = HBTheme.BUILTIN.find(t => t.id === e.preview.theme), name = HBCatalog.text(e.name, lang);
    const thumb = th ? themeThumb(HBTheme.apply(page, th, DEFAULT_PAGE, themeApplyOpts()), e.preview.modules.filter(t => TYPES[t]).map(t => P(t))) : el('span', { className: 'tp' });
    return el('div', { className: 'cat-item' + (e.compatible ? '' : ' off'), role: 'listitem' }, thumb,
      el('div', { className: 'cat-body' },
        el('div', { className: 'cat-n' }, el('strong', { textContent: name }), el('span', { className: 'cat-kind', textContent: KIND[e.kind] })),
        el('p', { className: 'cat-d', textContent: HBCatalog.text(e.desc, lang) }),
        el('p', { className: 'cat-m', textContent: i18nf('{0} · 版本 {1} · {2} 许可 · 适用于 Homebase {3} 及以后', e.author, e.version, e.license, e.compat.minApp) }),
        e.why.length ? el('p', { className: 'cat-why', textContent: i18n('不能套用：') + e.why.map(w => CAT_WHY[w.k](w.v)).join(listSep()) }) : null,
        el('div', { className: 'btns' },
          e.compatible ? el('button', { type: 'button', className: 'b', textContent: i18n('套用'), ariaLabel: i18nf('套用「{0}」', name), onclick: () => catalogApply(e) }) : null, // 不能套用的不给按钮，上面写原因
          el('button', { type: 'button', className: 'b', textContent: i18n('下载文件'), ariaLabel: i18nf('下载「{0}」的文件', name), onclick: () => catalogDownload(e) }))));
  };
  const paint = () => {
    segs.forEach((b, i) => b.setAttribute('aria-pressed', String(['all', 'recipe', 'theme'][i] === catalogFilter)));
    list.replaceChildren(...C.items.filter(e => catalogFilter === 'all' || e.kind === catalogFilter).map(row));
  };
  groupOverlay(i18n('模板目录'), el('div', {},
    el('p', { className: 'ghint', textContent: i18nf('官方主题和主页配方，随扩展一起提供，不用联网。目录更新于 {0}。', C.updated) }),
    el('div', { className: 'cat-seg', role: 'group', ariaLabel: i18n('只看') }, segs), list),
    el('div', { className: 'row' }, el('button', { type: 'button', className: 'primary', textContent: i18n('关闭'), onclick: closeGroupDlg })));
  paint();
  segs.find((b, i) => ['all', 'recipe', 'theme'][i] === catalogFilter)?.focus();
}
function catalogApply(e) {
  closeGroupDlg();
  if (e.kind === 'theme') { const t = HBTheme.BUILTIN.find(x => x.id === e.ref.theme); if (t) applyTheme(t); }
  else { const r = RECIPES.find(x => x.id === e.ref.recipe); if (r) recipeDlg(r); }
}
async function catalogDownload(e) {
  try {
    const s = await (await fetch(chrome.runtime.getURL(e.file))).text();
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (h !== e.sha256) throw new Error('sha256');
    download('homebase-' + e.file.split('/').pop(), JSON.parse(s));
  } catch (_) { toast(i18n('文件读不了或和目录对不上，没有下载')); }
}
function themeSection(put) {
  const opts = themeApplyOpts(), mods = HBTheme.moduleColorCount(root);
  const card = (thumb, name, desc, on, onclick, showDesc) => {
    const b = el('button', { className: 'tcard' + (on ? ' on' : ''), title: desc || name, onclick }, thumb, el('span', { className: 'tc-n', textContent: name }),
      showDesc ? el('span', { className: 'tc-d', textContent: desc }) : null);
    if (on != null) b.setAttribute('aria-pressed', String(on));
    if (desc) b.setAttribute('aria-description', desc);
    return b;
  };
  const themeCard = (t) => card(themeThumb(HBTheme.apply(page, t, DEFAULT_PAGE, opts)), themeName(t), themeDesc(t), HBTheme.matches(page, t, DEFAULT_PAGE, opts), () => applyTheme(t));
  const closeNaming = () => { themeNaming = null; renderSide(); };
  put(el('h5', { textContent: i18n('主题') }),
    el('div', { className: 'tcards themes', role: 'group', ariaLabel: i18n('主题') }, HBTheme.BUILTIN.map(themeCard)),
    myThemes.length ? el('h5', { textContent: i18n('我的主题') }) : null,
    myThemes.length ? el('div', { className: 'tcards mine', role: 'group', ariaLabel: i18n('我的主题') }, myThemes.map(t => el('div', { className: 'tcw' }, themeCard(t),
      el('span', { className: 'tc-acts' },
        el('button', { className: 'mini', title: i18nf('导出主题「{0}」', t.name), ariaLabel: i18nf('导出主题「{0}」', t.name), innerHTML: ico('download'), onclick: () => downloadTheme(HBTheme.entryFile(t)) }),
        el('button', { className: 'mini danger', title: i18nf('删除主题「{0}」', t.name), ariaLabel: i18nf('删除主题「{0}」', t.name), innerHTML: ico('trash'), onclick: () => delMyTheme(t.id) }))))) : null,
    themeNaming != null ? el('div', { className: 'tname' },
      el('input', { type: 'text', value: themeNaming, maxLength: 60, ariaLabel: i18n('新主题的名字'), dataset: { fk: 'themeName' },
        oninput: (e) => { themeNaming = e.target.value; },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); saveMyTheme(themeNaming); } else if (e.key === 'Escape') { e.stopPropagation(); closeNaming(); } } }),
      el('button', { className: 'primary', textContent: i18n('保存'), onclick: () => saveMyTheme(themeNaming) }),
      el('button', { className: 'b', textContent: i18n('取消'), onclick: closeNaming }))
    : el('div', { className: 'btns tlib' },
      el('button', { className: 'b', textContent: i18n('存为我的主题…'), onclick: () => {
        themeNaming = i18nf('我的主题 {0}', myThemes.length + 1);
        renderSide(); requestAnimationFrame(() => { const i = $('#sideBody [data-fk="themeName"]'); i?.focus(); i?.select(); });
      } }),
      el('button', { className: 'b', textContent: i18n('导入主题文件…'), onclick: importTheme }),
      el('button', { className: 'b', textContent: i18n('导出当前外观'), onclick: exportLook })),
    page.bgType === 'image' && bgImage ? field({ k: 'keepBg', label: i18n('保留我的背景图片'), t: 'toggle' }, themeOpt, () => renderSide()) : null,
    mods ? field({ k: 'clearMods', label: i18n('同时清除模块自己的颜色') + `（${mods}）`, t: 'toggle' }, themeOpt, () => renderSide()) : null,
    el('p', { className: 'hint', textContent: i18n('换主题只改配色、字体、圆角和背景；模块、快捷方式、便签等内容和自定义 CSS 不变。可以撤销。') }),
    ...dayNightSection(),
    el('h5', { textContent: i18n('主页配方') }),
    el('div', { className: 'tcards recipes', role: 'group', ariaLabel: i18n('主页配方') }, RECIPES.map(r =>
      card(themeThumb(HBTheme.apply(page, recipeTheme(r), DEFAULT_PAGE, opts), recipeKids(r)), i18n(r.name), i18n(r.desc), null, () => recipeDlg(r), true))),
    el('p', { className: 'hint', textContent: i18n('主页配方 = 主题 + 一组模块：会替换「主体」容器里的模块，顶栏不变；可以保留自己的内容。套用前先看会变什么，可以撤销。') }),
    el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('模板目录…'), onclick: catalogDlg })));
}
const PAGE_FIELDS = [
  [i18n('外观'), [
    { k: 'mode', label: i18n('配色'), t: 'seg', opts: [['tint', i18n('主题色')], ['auto', i18n('跟随系统')], ['light', i18n('浅色')], ['dark', i18n('深色')]] },
    { k: 'tint', label: i18n('主题色'), t: 'color', swatches: ['#199da9', '#3a6df0', '#0f9d58', '#e8710a', '#c2185b', '#7e57c2', '#5f6368'], when: p => p.mode === 'tint' },
    { k: 'accent', label: i18n('强调色'), t: 'color', swatches: SWATCHES },
    { k: 'font', label: i18n('字体'), t: 'select', opts: Object.entries(FONTS).map(([k, v]) => [k, v[0]]) },
    { k: 'radius', label: i18n('圆角'), t: 'range', min: 0, max: 28, unit: 'px' },
    { k: 'glass', label: i18n('毛玻璃卡片'), t: 'toggle' },
  ]],
  [i18n('背景'), [
    { k: 'bgType', label: i18n('类型'), t: 'seg', opts: [['theme', i18n('默认')], ['color', i18n('纯色')], ['gradient', i18n('渐变')], ['image', i18n('图片')]] },
    { k: 'bgColor', label: i18n('颜色'), t: 'color', when: p => p.bgType === 'color' || p.bgType === 'gradient' },
    { k: 'bgColor2', label: i18n('渐变到'), t: 'color', when: p => p.bgType === 'gradient' },
    { k: 'bgAngle', label: i18n('渐变角度'), t: 'range', min: 0, max: 360, step: 5, unit: '°', when: p => p.bgType === 'gradient' },
    { k: 'dim', label: i18n('压暗'), t: 'range', min: 0, max: 80, unit: '%', when: p => p.bgType === 'image' || p.bgFx === 'video' }, // 视频（HB-049）也可能很亮
    { k: 'blur', label: i18n('模糊'), t: 'range', min: 0, max: 30, unit: 'px', when: p => p.bgType === 'image' },
    { k: 'bgFx', label: i18n('动态效果'), t: 'select', opts: [['none', i18n('关')], ['drift', i18n('流光')], ['aurora', i18n('极光')], ['particles', i18n('微粒')],
      ['silk', i18n('丝绸')], ['nebula', i18n('星云')], ['video', i18n('我的视频')]],
      hint: i18n('很轻的动画。标签页在后台时停下；系统打开「减少动态效果」或电量低又没充电时只显示静止的画面。') },
  ]],
  [i18n('窄屏'), [
    { k: 'narrow', label: i18n('页面窄于'), t: 'range', min: 480, max: 1200, step: 20, unit: 'px' },
  ]],
  [i18n('自定义 CSS'), [
    { k: 'cssOff', label: i18n('暂时停用'), t: 'toggle' },
    { k: 'css', label: '', t: 'textarea', mono: true, wide: true, ph: i18n('/* 例如 */\n[data-type="clock"] .clock { letter-spacing: 4px }\n.my-card { border-radius: 0 }') },
  ]],
  [i18n('其他'), [
    { k: 'lang', label: i18n('界面语言'), t: 'seg', reload: true, opts: [['auto', i18n('跟随浏览器')], ['zh', '中文'], ['en', 'English']] },
    { k: 'title', label: i18n('标签页标题'), t: 'text' },
    { k: 'hideFab', label: i18n('隐藏编辑按钮'), t: 'toggle' },
    { k: 'ctxMenu', label: i18n('右击显示模块菜单'), t: 'toggle' },
    { k: 'bgMenu', label: i18n('背景右击'), t: 'seg', opts: [['browser', i18n('浏览器菜单')], ['page', i18n('主页菜单')]] },
    { k: 'nosel', label: i18n('页面文字默认不可选中'), t: 'toggle' },
    { k: 'linkTarget', label: i18n('点击网站 / 书签'), t: 'seg', opts: [['new', i18n('新标签页')], ['same', i18n('当前标签页')]] },
    { k: 'searchTarget', label: i18n('搜索结果'), t: 'seg', opts: [['same', i18n('当前标签页')], ['new', i18n('新标签页')]] },
    { k: 'iconSrc', label: i18n('缺图标时'), t: 'seg', render: true, opts: [['local', i18n('用字母')], ['site', i18n('向网站获取')], ['google', i18n('再用 Google')]] },
  ]],
];

const EXTRA_CV = { bmbar: ['--bm-bg', '--bm-fg', '--folder-fg', '--menu-bg', '--menu-fg'], link: ['--topbar-fg'], apps: ['--topbar-fg', '--menu-bg', '--menu-fg'], avatar: ['--accent'], box: [] };
function blockColorFields(b, ch) {
  const keys = [...new Set([...(BLOCK_CV[b.type] || EXTRA_CV[b.type] || []), ...(b.lay.card ? ['--card', '--line'] : []), ...(b.lay.frost ? ['--topbar-bg'] : [])])].filter(k => CV[k]);
  if (!keys.length) return null;
  // 只是打开面板不往模块上写空的 colors（以前选中一个模块就多了一步看不出变化的撤销）；改了颜色时才挂上去
  const cols = b.colors || {}, chc = (...x) => { b.colors = cols; return ch(...x); };
  const scope = $(`.node[data-id="${b.id}"]`) || document.documentElement;
  return [
    el('h5', { textContent: b.kids ? i18n('颜色（影响容器里的所有模块）') : i18n('颜色（只影响这个模块）') }),
    ...keys.map(k => field({ k, label: CV[k][0], t: 'cvar', scope }, cols, chc)),
    Object.keys(cols).length ? el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('恢复默认颜色'), onclick: () => { b.colors = {}; ch({}, false); } })) : null,
  ];
}

/* ---------- 布局属性（像 CSS 一样） ---------- */
/* 属性分「常用 / 高级」（HB-018）。常用：内容、尺寸、对齐、间距、颜色；其余放进默认收起的「高级设置」。
   只决定显示哪些控件，不改配置：高级项的值照常保存、照常生效，旧配置里的字段一个不少 */
const ADV_LAY = new Set(['disp', 'wrap', 'cgap', 'stack', 'pos', 'y', 'anchor', 'x', 'z', 'maxW', 'minH', 'rspan', 'grow', 'self', 'frost', 'hide', 'ctx', 'us', 'cls']);
const ADV_CONTENT = {
  clock: ['layout', 'dial', 'font', 'weight', 'fill', 'c1', 'c2', 'anim', 'small'],
  search: ['maxWidth', 'height', 'engineIcon', 'showEngine', 'suggestSrc', 'histCount', 'recentCount'],
  shortcuts: ['sub', 'iconSize', 'tileW', 'names'],
  folders: ['exclude'], countdown: ['size'], text: ['weight'], rss: ['meta'], quote: ['mode', 'author'],
  tabs: ['place', 'tabAlign'], avatar: ['href', 'size'],
};
const ADV_PAGE = new Set(['narrow', 'cssOff', 'css', 'hideFab', 'ctxMenu', 'bgMenu', 'nosel', 'iconSrc']);
const isAdvContent = (type, k) => (ADV_CONTENT[type] || []).includes(k);
let advOpen = (() => { try { return localStorage.getItem('hbAdvOpen') === '1'; } catch (_) { return false; } })();
/* 字段列表（可以夹着 { h: 小标题 }）分成常用和高级两份；只剩小标题、没有字段的段落去掉 */
function splitTier(list, isAdv) {
  const out = { basic: [], adv: [] };
  let h = null, hb = false, ha = false;
  for (const s of list) {
    if (s.h) { h = s; hb = ha = false; continue; }
    const t = isAdv(s) ? out.adv : out.basic;
    if (h && !(t === out.adv ? ha : hb)) { t.push(h); if (t === out.adv) ha = true; else hb = true; }
    t.push(s);
  }
  return out;
}
const sameVal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/* 「高级设置」开关。changed：收起时提示有几项高级设置改过（不是默认值），免得改过的值藏起来没人知道 */
function advToggle(changed) {
  const b = el('button', { className: 'advtg' + (advOpen ? ' open' : ''), onclick: () => {
    advOpen = !advOpen; try { localStorage.setItem('hbAdvOpen', advOpen ? '1' : '0'); } catch (_) {}
    renderSide();
  } }, el('span', { className: 'chev', ariaHidden: 'true', innerHTML: ico('down') }), el('span', { textContent: i18n('高级设置') }), changed ? el('small', { textContent: i18nf('{0} 项已改', changed) }) : null);
  b.setAttribute('aria-expanded', String(advOpen));
  return b;
}
function layFields(n, par) {
  const L = n.lay, pl = par?.lay, isRoot = n.id === 'root', out = L.pos === 'abs' || L.pos === 'fixed';
  const F = [];
  const H = (t) => F.push({ h: t });
  if (n.type === 'tabs') { H(i18n('排列子模块')); F.push({ k: 'gap', label: i18n('标签和内容间距'), t: 'range', min: 0, max: 60, unit: 'px' }); }
  else if (n.kids) {
    H(i18n('排列子模块'));
    F.push({ k: 'disp', label: i18n('排列方式'), t: 'seg', opts: [['flex', i18n('弹性（行 / 列）')], ['grid', i18n('网格')]] });
    if (L.disp !== 'grid') {
      F.push({ k: 'dir', label: i18n('方向'), t: 'seg', opts: [['row', i18n('横排 →')], ['col', i18n('竖排 ↓')]] });
      F.push({ k: 'justify', label: L.dir === 'row' ? i18n('水平分布') : i18n('垂直分布'), t: 'seg', opts: [['start', i18n('起点')], ['center', i18n('居中')], ['end', i18n('终点')], ['between', i18n('两端')], ['around', i18n('均分')]] });
      F.push({ k: 'items', label: L.dir === 'row' ? i18n('垂直对齐') : i18n('水平对齐'), t: 'seg', opts: [['start', i18n('起点')], ['center', i18n('居中')], ['end', i18n('终点')], ['stretch', i18n('拉伸')]] });
      F.push({ k: 'wrap', label: i18n('放不下时换行'), t: 'toggle' });
      F.push({ k: 'gap', label: i18n('间距'), t: 'range', min: 0, max: 80, unit: 'px' });
    } else {
      F.push({ k: 'cols', label: i18n('列数'), t: 'range', min: 1, max: 12, unit: i18n(' 列') });
      F.push({ k: 'gap', label: i18n('行间距'), t: 'range', min: 0, max: 80, unit: 'px' });
      F.push({ k: 'cgap', label: i18n('列间距'), t: 'range', min: 0, max: 80, unit: 'px' });
      F.push({ k: 'items', label: i18n('格子里对齐'), t: 'seg', opts: [['start', i18n('顶部')], ['center', i18n('居中')], ['end', i18n('底部')], ['stretch', i18n('拉伸')]] });
    }
  }
  if (n.kids && n.type !== 'tabs' && !isRoot) F.push({ k: 'stack', label: i18n('窄屏时竖排'), t: 'toggle' });
  if (!isRoot) {
    H(i18n('定位'));
    F.push({ k: 'pos', label: i18n('定位方式'), t: 'seg', opts: [['flow', i18n('跟随排列')], ['sticky', i18n('吸顶')], ['abs', i18n('绝对')], ['fixed', i18n('固定')]] });
    if (L.pos === 'sticky') F.push({ k: 'y', label: i18n('距离顶部'), t: 'num', min: 0 });
    if (out) {
      F.push({ k: 'anchor', label: L.pos === 'abs' ? i18n('贴着父容器的') : i18n('贴着窗口的'), t: 'anchor' });
      F.push({ k: 'x', label: i18n('水平偏移'), t: 'num' }, { k: 'y', label: i18n('垂直偏移'), t: 'num' });
    }
    if (L.pos !== 'flow') F.push({ k: 'z', label: i18n('层级'), t: 'range', min: 0, max: 100, zero: i18n('默认') });
  }
  H(i18n('尺寸'));
  F.push({ k: 'w', label: i18n('宽度'), t: 'len' }, { k: 'h', label: i18n('高度'), t: 'len' });
  F.push({ k: 'maxW', label: i18n('最大宽度'), t: 'len', fill: false, autoLabel: i18n('不限'), blank: true });
  F.push({ k: 'minH', label: i18n('最小高度'), t: 'len', fill: false, autoLabel: i18n('不限'), blank: true });
  if (pl?.disp === 'grid' && !out) F.push({ k: 'span', label: i18n('占几列'), t: 'range', min: 1, max: pl.cols || 12, unit: ` / ${pl.cols || 12}` }, { k: 'rspan', label: i18n('占几行'), t: 'range', min: 1, max: 6 });
  if (pl?.disp === 'flex' && !out) {
    if (L.w !== 'fill') F.push({ k: 'grow', label: i18n('占满剩余空间'), t: 'seg', opts: [[0, i18n('否')], [1, i18n('是')]] });
    F.push({ k: 'self', label: i18n('自身对齐'), t: 'seg', opts: [['auto', i18n('跟随')], ['start', i18n('起点')], ['center', i18n('居中')], ['end', i18n('终点')], ['stretch', i18n('拉伸')]] });
  }
  if (pl?.disp === 'grid' && !out) F.push({ k: 'self', label: i18n('格子里对齐'), t: 'seg', opts: [['auto', i18n('跟随')], ['start', i18n('顶部')], ['center', i18n('居中')], ['end', i18n('底部')], ['stretch', i18n('拉伸')]] });
  H(i18n('间距'));
  if (!isRoot) F.push({ k: 'm', label: i18n('外边距'), t: 'box4', auto: true });
  F.push({ k: 'p', label: i18n('内边距'), t: 'box4', def: L.card && !n.kids ? [16, 18, 16, 18] : [0, 0, 0, 0] });
  if (!isRoot) F.push({ k: 'center', label: i18n('水平居中'), t: 'toggle' });
  H(i18n('外观'));
  F.push({ k: 'card', label: i18n('卡片背景'), t: 'toggle' });
  if (n.kids && !isRoot) F.push({ k: 'frost', label: i18n('滚动时磨砂底'), t: 'toggle' });
  if (!isRoot) F.push({ k: 'hide', label: i18n('隐藏'), t: 'toggle' });
  if (!isRoot) F.push({ k: 'ctx', label: i18n('右击菜单'), t: 'seg', opts: [['auto', i18n('跟随')], ['on', i18n('模块菜单')], ['off', i18n('浏览器菜单')]] });
  F.push({ k: 'us', label: i18n('文字可选中'), t: 'seg', opts: [['auto', i18n('跟随')], ['on', i18n('可以')], ['off', i18n('不可以')]] });
  F.push({ k: 'cls', label: i18n('CSS 类名'), t: 'text', ph: i18n('给自定义 CSS 用') });
  return F;
}

/* ---------- 结构树（图层） ----------
   HB-019：搜索（按名称、类型）、折叠（只记在这台电脑上，不进配置）、锁定和隐藏两个独立的开关、方向键导航；
   点一行时画布滚到那个模块。 */
let addOpen = false, treeQ = '', treeFold = new Set();
try { treeFold = new Set(JSON.parse(localStorage.getItem('hbTreeFold') || '[]')); } catch (_) {}
function saveFold() {
  const live = new Set(); HBTree.walk(root, n => live.add(n.id));
  treeFold = new Set([...treeFold].filter(x => live.has(x)));
  try { localStorage.setItem('hbTreeFold', JSON.stringify([...treeFold].slice(-500))); } catch (_) {}
}
function setFold(id, on) { if (on) treeFold.add(id); else treeFold.delete(id); saveFold(); renderSide(); }
/* 选中的模块在折叠的容器里时，把外层都展开 */
function unfoldTo(id) {
  const path = (HBTree.pathTo(root, id) || []).filter(n => n.id !== id && treeFold.has(n.id));
  if (path.length) { path.forEach(n => treeFold.delete(n.id)); saveFold(); }
}
function treeEl(n, par, depth = 0, inh = {}) {
  const T = TYPES[n.type];
  const extra = n.type === 'shortcuts' ? ({ list: i18n('快捷方式'), top: i18n('最常访问'), smart: i18n('智能收藏') }[n.source] || n.folder || i18n('书签栏')) : n.type === 'text' ? (n.text || '').slice(0, 10)
    : n.type === 'tabs' ? i18nf('{0} 页', n.kids.length) : n.kids ? (n.lay.disp === 'grid' ? i18nf("网格 {0} 列", n.lay.cols) : n.lay.dir === 'row' ? i18n('横排') : i18n('竖排')) : '';
  const isRoot = n.id === 'root', nm = nodeName(n);
  const own = HBTree.isLocked(n), lockIn = !own && inh.lock, hideIn = !n.lay.hide && inh.hide;
  const foldable = !isRoot && !!n.kids?.length;
  const inMulti = multiOn() && multi.includes(n.id);
  const row = el('div', { className: 'tr' + (selId === n.id || inMulti ? ' on' : '') + (n.lay.hide ? ' hid' : '') + (hideIn ? ' hid-in' : '') + (own ? ' lk' : '') + (lockIn ? ' lk-in' : ''),
    draggable: !isRoot && !own && !lockIn },
    el('span', { className: 'tw' + (foldable ? '' : ' none'), title: foldable ? (treeFold.has(n.id) ? i18n('展开') : i18n('折叠')) : '',
      onclick: (e) => { if (!foldable) return; e.stopPropagation(); if (!treeQ.trim()) setFold(n.id, !treeFold.has(n.id)); } }, foldable ? icoNode('chevr') : null),
    typeIco(n.type), el('span', { className: 'nm', textContent: nm }), extra ? el('small', { textContent: extra }) : null,
    isRoot ? null : el('button', { className: 'lkb',
      title: own ? i18n('解锁') : lockIn ? i18nf('跟着「{0}」一起锁定', nodeName(inh.lock)) : i18n('锁定（防止误拖、误删）'),
      ariaLabel: own ? i18nf('解锁「{0}」', nm) : i18nf('锁定「{0}」', nm), ariaPressed: String(own),
      onclick: (e) => { e.stopPropagation(); setLock(n.id, !own); } }, icoNode(own || lockIn ? 'lock' : 'unlock')),
    isRoot ? null : el('button', { className: 'eye', title: n.lay.hide ? i18n('显示') : i18n('隐藏'),
      ariaLabel: n.lay.hide ? i18nf('显示「{0}」', nm) : i18nf('隐藏「{0}」', nm),
      onclick: (e) => { e.stopPropagation(); n.lay.hide = !n.lay.hide; commit(); } }, icoNode(n.lay.hide ? 'eyeoff' : 'eye')));
  row.dataset.id = n.id;
  row.dataset.q = [nm, T?.name, extra].filter(Boolean).join(' ').toLowerCase();
  if (foldable) row.dataset.fold = '1';
  const pick = () => { select(n.id); revealOnCanvas(n.id); };
  row.onclick = (e) => { if (e.shiftKey || e.metaKey || e.ctrlKey) toggleMulti(n.id); else pick(); };
  // 键盘：Tab 到这一行，回车或空格选中（HB-014）；上下、Home / End 换行，左右折叠 / 展开（HB-019）
  row.tabIndex = 0; row.setAttribute('role', 'treeitem'); row.setAttribute('aria-selected', String(selId === n.id || inMulti));
  row.onkeydown = (e) => {
    if (e.target !== row) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (e.shiftKey) toggleMulti(n.id); else pick(); return; } // Shift+回车 / 空格：加选（HB-022）
    treeNav(e, row, n, foldable);
  };
  row.addEventListener('mouseenter', () => $(`.node[data-id="${n.id}"]`)?.classList.add('peek'));
  row.addEventListener('mouseleave', () => $$('.node.peek').forEach(x => x.classList.remove('peek')));
  row.addEventListener('dragstart', (e) => {
    if (row.draggable === false) { e.preventDefault(); return; } // 锁定的行不能拖（HB-019）
    drag = { kind: 'node', id: n.id, from: 'tree', at: null }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.id);
    row.classList.add('dragging');
  });
  row.addEventListener('dragend', endDrag);
  const zoneOf = (e) => { const r = row.getBoundingClientRect(), k = (e.clientY - r.top) / r.height; return n.id === 'root' ? 'in' : n.kids && k > 0.25 && k < 0.75 ? 'in' : k < 0.5 ? 'before' : 'after'; };
  // 拖放（HB-020）：和画布同一套落点规则；能放时标出这一行的前 / 后 / 里面，并标出接收的容器那一行
  row.addEventListener('dragover', (e) => {
    if (drag?.kind !== 'node') return;
    e.preventDefault();
    const z = zoneOf(e), P = HBTree.planMove(root, drag.id, n.id, z, peekTab), ok = !!P && !P.bad && !P.noop;
    e.dataTransfer.dropEffect = ok ? 'move' : 'none';
    drag.at = ok ? { tid: n.id, zone: z } : null;
    clearMarks();
    if (ok) row.classList.add('dz-' + z);
    showHint(e, planText(P, drag.id, n.id, z), ok && z !== 'in' ? $(`#sideBody .tr[data-id="${P.host.id}"]`) : null, null);
  });
  row.addEventListener('drop', (e) => {
    if (drag?.kind !== 'node') return;
    e.preventDefault();
    const at = drag.at, id = drag.id; endDrag();
    if (at) moveNode(id, at.tid, at.zone);
  });
  const li = el('li', {}, row);
  if (n.kids?.length) li.append(el('ul', { role: 'group' }, n.kids.map(k => treeEl(k, n, depth + 1, { lock: own ? n : inh.lock, hide: n.lay.hide ? n : inh.hide }))));
  return li;
}
function treeNav(e, row, n, foldable) {
  const rows = $$('#sideBody .tree .tr').filter(r => r.getClientRects().length);
  const i = rows.indexOf(row), open = row.getAttribute('aria-expanded') === 'true', searching = !!treeQ.trim();
  let t = null;
  if (e.key === 'ArrowDown') t = rows[i + 1];
  else if (e.key === 'ArrowUp') t = rows[i - 1];
  else if (e.key === 'Home') t = rows[0];
  else if (e.key === 'End') t = rows[rows.length - 1];
  else if (e.key === 'ArrowRight') { if (foldable && !open) { e.preventDefault(); if (!searching) setFold(n.id, false); return; } if (open) t = rows[i + 1]; }
  else if (e.key === 'ArrowLeft') { if (foldable && open && !searching) { e.preventDefault(); setFold(n.id, true); return; } t = row.parentElement.parentElement.closest('li')?.firstElementChild; }
  else return;
  e.preventDefault(); t?.focus();
}
/* 按搜索词过滤结构树：命中的行和它的外层容器显示，其余隐藏；搜索时不管折叠。没有搜索词时按折叠状态显示 */
function applyTreeFilter() {
  const tree = $('#sideBody .tree'); if (!tree) return;
  const q = treeQ.trim().toLowerCase();
  let hits = 0;
  const visit = (li) => {
    const row = li.firstElementChild, sub = li.querySelector(':scope > ul');
    let any = false;
    if (sub) for (const c of sub.children) any = visit(c) || any;
    const me = !!q && row.dataset.q.includes(q);
    if (me) hits++;
    const nm = row.querySelector('.nm'), t = nm.textContent, at = me ? t.toLowerCase().indexOf(q) : -1;
    if (at >= 0 && t.toLowerCase().length === t.length) nm.replaceChildren(t.slice(0, at), el('mark', { textContent: t.slice(at, at + q.length) }), t.slice(at + q.length));
    else if (nm.childElementCount) nm.textContent = t;
    row.classList.toggle('hit', me);
    row.classList.toggle('ctx', !!q && !me);
    li.hidden = !!q && !me && !any;
    if (sub) {
      const open = q ? any : !treeFold.has(row.dataset.id) || row.dataset.fold !== '1';
      sub.hidden = !open;
      if (row.dataset.fold) row.setAttribute('aria-expanded', String(open));
    }
    return me || any;
  };
  visit(tree.firstElementChild);
  tree.classList.toggle('searching', !!q);
  const c = $('#sideBody .tcount');
  if (c) c.textContent = q ? (hits ? i18nf('{0} 个匹配', hits) : i18n('没有匹配的模块')) : '';
}
function treeSearch() {
  const inp = el('input', { type: 'search', className: 'tsearch', value: treeQ, placeholder: i18n('搜索模块'), ariaLabel: i18n('在结构里搜索模块'), autocomplete: 'off', spellcheck: false });
  inp.dataset.fk = 'treeQ';
  const first = () => $('#sideBody .tree .tr.hit');
  inp.addEventListener('input', () => { treeQ = inp.value; applyTreeFilter(); });
  inp.addEventListener('keydown', (e) => {
    if (imeBusy(e)) return;
    if (e.key === 'Escape' && inp.value) { e.preventDefault(); e.stopPropagation(); inp.value = treeQ = ''; applyTreeFilter(); }
    else if (e.key === 'Enter') { const r = first(); if (r) { e.preventDefault(); select(r.dataset.id); revealOnCanvas(r.dataset.id); } }
    else if (e.key === 'ArrowDown') { const r = first() || $$('#sideBody .tree .tr').find(x => x.getClientRects().length); if (r) { e.preventDefault(); r.focus(); } }
  });
  return inp;
}

/* 侧栏重画时，焦点回到原来的那一行 / 那个设置项（HB-014；否则键盘用户每操作一次焦点就跳回页面开头） */
function renderSide() {
  const a = document.activeElement, body = $('#sideBody');
  const key = a && body?.contains(a) ? (a.closest('.tr')?.dataset.id ? '.tr[data-id="' + a.closest('.tr').dataset.id + '"]' : a.dataset.fk ? '[data-fk="' + a.dataset.fk + '"]' : '') : '';
  renderSideBody();
  if (key) { const t = $('#sideBody ' + key); if (t) t.focus({ preventScroll: true }); }
}
function renderSideBody() {
  if (!editing) return;
  pruneMulti();
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const body = $('#sideBody'), keepScroll = body.dataset.tab === tab ? body.scrollTop : 0;
  body.replaceChildren(); body.dataset.tab = tab;
  const put = (...xs) => body.append(...xs.flat().filter(x => x != null));
  const pageChange = (spec, live) => { if (spec.reload) return switchLang(page.lang); save(); applyPage(); if (spec.render) { iconMemo.clear(); renderSoon(); } if (!live) renderSide(); };

  if (tab === 'page') {
    const main = findRole('main');
    themeSection(put);
    put(el('h5', { textContent: i18n('布局模板') }),
      el('div', { className: 'btns' }, Object.keys(PRESETS).map(n => el('button', { className: 'b', textContent: i18n(n), onclick: () => {
        takeSnapshot('preset');
        const host = findRole('main') || root; host.kids = PRESETS[n](); selId = null; commit();
      } }))),
      el('p', { className: 'hint', textContent: i18n('套用模板只替换「主体」容器里的模块，顶栏、背景和配色不变。') }));
    if (main) put(el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('调整主体的宽度和间距 ›'), onclick: () => select(main.id) })));
    const pageGroup = (g, fs) => {
      if (!fs.length) return;
      put(el('h5', { textContent: g }));
      for (const s of fs) put(field(s, page, pageChange));
      if (g === i18n('窄屏')) put(el('p', { className: 'hint', textContent: i18n('页面宽度小于这个值时（分屏、小窗口），勾了「窄屏时竖排」的容器会把里面的模块排成一列。可以在上面的「预览宽度」里看效果。') }));
      if (g === i18n('自定义 CSS')) put(el('p', { className: 'hint', textContent: i18n('每个模块都带 data-type（类型）和 data-id；也可以在模块的「高级设置 › 外观 › CSS 类名」里起个名字，再在这里写样式。会随配置一起同步和导出。') }));
      if (g === i18n('背景') && page.bgType === 'image') {
        put(el('div', { className: 'btns' },
          el('button', { className: 'b', textContent: bgImage ? i18n('更换图片') : i18n('选择图片…'), onclick: pickImage }),
          bgImage ? el('button', { className: 'b danger', textContent: i18n('移除图片'), onclick: () => {
            const was = bgImage; bgImage = ''; chrome.storage.local.remove('bgImage'); applyPage(); renderSide();
            toast(i18n('已移除背景图片'), { t: i18n('撤销'), run: () => { bgImage = was; chrome.storage.local.set({ bgImage: was }); applyPage(); if (editing) renderSide(); } }, 8000);
          } }) : null));
        if (!bgImage) put(el('p', { className: 'hint', textContent: i18n('图片只存在这台电脑上，不会上传。') }));
      }
      if (g === i18n('背景') && (page.bgFx === 'video' || bgVideoInfo)) { // 我的视频（HB-049）
        if (bgVideoInfo === undefined) bgVideoMeta().then(() => renderSide());
        const vi = bgVideoInfo;
        put(el('div', { className: 'btns bgvid' },
          el('button', { className: 'b', textContent: vi ? i18n('更换视频…') : i18n('选择视频…'), onclick: pickVideo }),
          vi ? el('button', { className: 'b danger', textContent: i18n('删除视频'), onclick: bgVideoRemove }) : null),
          el('p', { className: 'hint', textContent: vi ? i18nf('「{0}」，{1}。只存在这台电脑上：不同步、不进备份和分享；删除后要重新选。', vi.name, kb(vi.size))
            : i18nf('MP4 或 WebM，最大 {0} MB，没有声音、循环播放。只存在这台电脑上，不同步、不进备份。', HBBgfx.MAX_VIDEO / 1048576) }));
      }
    };
    const shown = (fs) => fs.filter(s => !s.when || s.when(page));
    for (const [g, fs] of PAGE_FIELDS) pageGroup(g, shown(fs).filter(s => !ADV_PAGE.has(s.k)));
    put(...previewControls());
    const advP = PAGE_FIELDS.map(([g, fs]) => [g, shown(fs).filter(s => ADV_PAGE.has(s.k))]);
    const changedP = advP.flatMap(([, fs]) => fs).filter(s => !sameVal(page[s.k], DEFAULT_PAGE[s.k])).length;
    put(advToggle(changedP));
    if (advOpen) { const at = body.childNodes.length; for (const [g, fs] of advP) pageGroup(g, fs); const wrap = el('div', { className: 'advbody' }); wrap.append(...[...body.childNodes].slice(at)); body.append(wrap); }
  }

  if (tab === 'block') {
    const S = selId && locate(selId);
    const n = S?.n, par = S?.p;
    // 添加模块
    put(el('div', { className: 'addbar' },
      el('button', { className: 'b' + (addOpen ? ' on' : ''), onclick: () => { addOpen = !addOpen; renderSide(); } }, icoEl('plus'), i18n('添加模块')),
      el('small', { textContent: !n ? i18n('加到「主体」末尾') : n.kids ? i18nf("加到「{0}」里面", nodeName(n)) : i18nf("加到「{0}」后面", nodeName(n)) })));
    if (addOpen) put(el('div', { className: 'typegrid' }, Object.entries(TYPES).map(([k, t]) => el('button', { className: 'b', onclick: () => addNode(k) }, typeIco(k), el('span', { className: 'tn', textContent: t.name }), el('small', { textContent: t.desc })))),
      myTpl.length ? el('h5', { textContent: i18n('我的模板') }) : null,
      myTpl.length ? el('div', { className: 'tpl-list' }, myTpl.map(x => el('div', { className: 'tpl', title: i18n('点击插入'), onclick: () => useTpl(x) }, typeIco(x.node.type),
        el('span', { className: 'nm', textContent: x.name }), el('small', { textContent: new Date(x.at).toLocaleDateString(LOCALE) }),
        el('button', { className: 'mini', title: i18n('删除模板'), innerHTML: ico('trash'), onclick: (e) => { e.stopPropagation(); delTpl(x.id); } })))) : null,
      el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('从文件导入模块…'), onclick: importNode })));
    // 结构树
    put(el('h5', { textContent: i18n('结构') }), treeSearch(), el('ul', { className: 'tree', role: 'tree', ariaLabel: i18n('结构'), ariaMultiSelectable: 'true' }, treeEl(root, null)),
      el('p', { className: 'tcount', role: 'status' }),
      !n ? el('p', { className: 'hint', textContent: i18n('点页面上或上面列表里的模块来设置它。拖动列表里的行可以调整顺序、放进别的容器。按住 Shift 点可以多选。') }) : null);
    applyTreeFilter();
    if (multiOn()) put(...multiPanel());
    else if (n) {
      const ch = (spec, live) => {
        if (n.type === 'weather' && spec.k === 'city') { n.geo = null; wxPickSoon(n); } // 换了城市：以前选的地点作废，重新列候选
        save(); renderNodeSoon(n.id); if (!live) renderSide(); }; // 只重画这个模块（HB-044）
      const T = TYPES[n.type];
      const ownLock = HBTree.isLocked(n), lockBy = HBTree.lockOf(root, n.id);
      put(el('div', { className: 'selhead' }, typeIco(n.type), el('strong', { textContent: nodeName(n) }),
        n.id !== 'root' ? el('button', { className: 'mini' + (ownLock ? ' on' : ''), title: ownLock ? i18n('解锁') : i18n('锁定（防止误拖、误删）'), ariaPressed: String(ownLock),
          innerHTML: ico(ownLock ? 'lock' : 'unlock'), onclick: () => setLock(n.id, !ownLock) }) : null,
        par ? el('button', { className: 'mini', title: i18n('选中外层容器'), innerHTML: ico('up'), onclick: () => select(par.id) }) : null,
        n.id !== 'root' ? el('button', { className: 'mini', title: i18n('上移'), innerHTML: ico('arrowup'), onclick: () => moveBy(n.id, -1) }) : null,
        n.id !== 'root' ? el('button', { className: 'mini', title: i18n('下移'), innerHTML: ico('arrowdown'), onclick: () => moveBy(n.id, 1) }) : null,
        n.id !== 'root' ? el('button', { className: 'mini', title: i18n('包进一个新容器'), innerHTML: ico('wrap'), onclick: () => wrapInBox(n.id) }) : null,
        n.kids && n.id !== 'root' ? el('button', { className: 'mini', title: i18n('拆开容器（保留里面的模块）'), innerHTML: ico('unwrap'), onclick: () => unwrap(n.id) }) : null,
        n.id !== 'root' ? el('button', { className: 'mini', title: i18nf('复制样式（{0}）', KEYS.copyStyle), innerHTML: ico('brush'), onclick: () => copyStyleOf(n.id) }) : null,
        n.id !== 'root' && styleClip ? el('button', { className: 'mini', title: i18nf('粘贴样式（{0}）', KEYS.pasteStyle), innerHTML: ico('paste'), onclick: () => pasteStyleTo(n.id) }) : null,
        el('button', { className: 'mini', title: i18n('存为我的模板'), innerHTML: ico('star'), onclick: () => saveTpl(n) }),
        el('button', { className: 'mini', title: i18n('导出成文件'), innerHTML: ico('download'), onclick: () => exportNode(n) }),
        n.id !== 'root' ? el('button', { className: 'mini', title: i18n('复制'), innerHTML: ico('copy'), onclick: () => dup(n.id) }) : null,
        n.id !== 'root' ? el('button', { className: 'mini danger', title: i18n('删除'), innerHTML: ico('trash'), onclick: () => remove(n.id) }) : null));
      if (lockBy) put(el('p', { className: 'hint lockhint' }, icoEl('lock'), lockBy === n ? i18n('已锁定：不能拖动、移动或删除；设置和内容照常可以改。')
        : i18nf('在已锁定的「{0}」里面：不能拖动、移动或删除；设置和内容照常可以改。', nodeName(lockBy))));
      const content = n.id === 'root' ? [] : [...(n.kids ? [] : [ALIGN_FIELD]), ...T.fields].filter(s => !s.when || s.when(n));
      const cAdv = (s) => isAdvContent(n.type, s.k);
      const cBasic = content.filter(s => !cAdv(s)), cMore = content.filter(cAdv);
      if (cBasic.length) put(el('h5', { textContent: i18n('内容') }), cBasic.flatMap(s => n.type === 'weather' && s.k === 'city' ? [field(s, n, ch), ...wxEdit(n)] : [field(s, n, ch)]));
      if (T.edit) put(...T.edit(n, ch)); // 模块自己在字段后面放的东西（HB-047：数据卡的示例和本机密钥）
      if (n.type === 'tabs') put(el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('添加一页'), onclick: () => { if (lockStop('into', n.id)) return; const p = pageBox(i18nf('页面 {0}', n.kids.length + 1)); n.kids.push(p); tabState[n.id] = p.id; commit(); } })));
      if (n.type === 'avatar' && n.avatarType === 'custom') put(el('div', { className: 'btns' }, el('button', { className: 'b', textContent: avatarImage ? i18n('更换头像') : i18n('选择图片…'), onclick: pickAvatar })));
      if (n.type === 'shortcuts' && (n.source || 'list') === 'list') put(el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('新建入口组'), title: i18n('一次打开几个网页，比如「开始工作」'), onclick: () => openGroupEdit(n) })));
      if (n.type === 'shortcuts') put(el('p', { className: 'hint', textContent: n.source === 'top' ? i18n('「最常访问」由 Chrome 根据浏览记录自动生成，不能手动编辑。') : n.source === 'bookmarks' ? i18n('这里的网站就是 Chrome 书签：在页面上拖动排序、点 × 删除、点名字改名、点「+」添加，都会改动这个书签文件夹里真正的书签。') : n.source === 'smart' ? i18n('「智能收藏」按标签和网站自动列出主页上的快捷方式（也可以包括 Chrome 书签，书签上有小标记）。标签在快捷方式的「修改网站」里加。') : i18n('「快捷方式」是主页自己的列表，跟书签互不影响。在页面上拖动排序、点 × 删除、点名字改名（还能加标签、描述、图标和颜色）、点「+」添加。') }));
      const lay = splitTier(layFields(n, par), s => ADV_LAY.has(s.k));
      const layOut = (list) => list.map(s => s.h ? el('h5', { textContent: s.h }) : field(s, n.lay, ch));
      put(layOut(lay.basic));
      put(blockColorFields(n, ch));
      const ld = { ...LAY_DEF, ...(TYPE_LAY[n.type] || {}) }, cd = T.def || {};
      const changed = cMore.filter(s => n[s.k] !== undefined && !sameVal(n[s.k], cd[s.k])).length
        + lay.adv.filter(s => !s.h && !sameVal(n.lay[s.k], ld[s.k])).length;
      if (cMore.length || lay.adv.length) {
        put(advToggle(changed));
        if (advOpen) put(el('div', { className: 'advbody' },
          cMore.length ? el('h5', { textContent: i18n('内容') }) : null, cMore.map(s => field(s, n, ch)), layOut(lay.adv)));
      }
    }
  }

  if (tab === 'colors') {
    page.colors = page.colors || {};
    const cch = (spec, live) => { save(); applyPage(); if (!live) renderSide(); };
    put(el('p', { className: 'hint', style: { marginTop: '14px' }, textContent: i18n('这里改的是整页的颜色。显示「默认」的项跟随上面的配色方案；单个模块或容器还可以在「结构」里另外设置自己的颜色。') }),
      el('h5', { textContent: i18n('强调色') }), field({ k: 'accent', label: i18n('强调色'), t: 'color', swatches: SWATCHES }, page, cch));
    for (const [g, keys] of CV_GROUPS) {
      put(el('h5', { textContent: g }), keys.map(k => field({ k, label: CV[k][0], t: 'cvar' }, page.colors, cch)));
    }
    let armed = false;
    const reset = el('button', { className: 'b danger', textContent: i18n('所有颜色恢复默认'), onclick: () => {
      if (!armed) { armed = true; reset.textContent = i18n('再点一次确认'); setTimeout(() => { armed = false; reset.textContent = i18n('所有颜色恢复默认'); }, 3000); return; }
      page.colors = {}; walk(root, n => { n.colors = {}; }); commit();
    } });
    put(el('h5', { textContent: i18n('重置') }), el('div', { className: 'btns' }, reset));
  }

  if (tab === 'more') {
    let armed = false;
    const reset = el('button', { className: 'b danger', textContent: i18n('恢复默认'), onclick: () => {
      if (!armed) { armed = true; reset.textContent = i18n('再点一次确认'); setTimeout(() => { armed = false; reset.textContent = i18n('恢复默认'); }, 3000); return; }
      resetPage();
    } });
    put(el('h5', { textContent: i18n('工作空间') }), spacesSection());
    put(el('h5', { textContent: i18n('隐私模式') }), ...privacySection());
    put(
      el('h5', { textContent: i18n('备份与迁移') }),
      el('div', { className: 'btns' },
        el('button', { className: 'b', textContent: i18n('导出配置'), onclick: exportCfg }),
        el('button', { className: 'b', textContent: i18n('导入配置…'), onclick: importCfg }),
        el('button', { className: 'b', textContent: i18n('分享布局…'), onclick: shareDlg }),
        el('button', { className: 'b', textContent: i18n('用 AI 写布局…'), onclick: aiDlg }),
        el('button', { className: 'b', textContent: i18n('分享截图…'), onclick: shotDlg })),
      importUndo ? el('div', { className: 'btns' }, el('button', { className: 'b', onclick: undoImport,
        textContent: (importUndo.redo ? i18n('恢复刚才撤销的导入') : i18n('撤销上次导入')) + ' · ' + new Date(importUndo.at).toLocaleString(window.HB_LANG === 'en' ? 'en' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })) : null,
      el('p', { className: 'hint', textContent: i18n('导出的文件包含布局、配色、便签、待办、背景图、头像、我的模板和我的主题，可以在别的电脑上导入；不包含搜索记录和缓存。导入前的配置会保留一份，可以撤销。') }),
      el('h5', { textContent: i18n('同步') }),
      ...(shown === HBSpaces.DEFAULT_ID ? [
        field({ k: 'sync', label: i18n('跟随账号同步'), t: 'toggle' }, page, () => { save(); if (page.sync) setTimeout(pushSync, 300); renderSide(); }),
        el('p', { className: 'hint', textContent: i18n('打开后，布局、配色、快捷方式、便签和待办会通过 Chrome 账号同步（背景图和头像太大，不同步）。另一台电脑需要登录同一个 Chrome 账号并安装 Homebase。') }),
        syncStatusEl()]
        : spaceSyncSection()),
      el('h5', { textContent: i18n('以前的版本') }), snapshotList(),
      el('h5', { textContent: i18n('重置') }), el('div', { className: 'btns' }, reset),
      el('h5', { textContent: i18n('关于') }),
      el('div', { className: 'about' }, el('img', { src: 'icons/icon48.png', alt: '' }), el('div', {},
        el('strong', { textContent: 'Homebase' }), el('small', { textContent: i18nf("版本 {0} · 点工具栏上的图标可以把当前网页加到主页", chrome.runtime.getManifest?.().version || '') }))),
      el('p', { className: 'hint', textContent: FOOTER_TIP() }),
      el('h5', { textContent: i18n('快捷键') }),
      el('p', { className: 'hint', textContent: i18nf('/ ：跳到搜索框　　{0} / {1}：撤销 / 重做（编辑时）　　{2}：隐私模式　　Esc：关闭弹窗 / 退出编辑　　搜索框里：↑ ↓ 选择，Tab 补全', KEYS.undo, KEYS.redo, KEYS.privacy) }));
  }
}
const TAB_ICON = { page: 'layout', block: 'blocks', colors: 'palette', more: 'more' };
$$('.tabs button').forEach(b => b.prepend(icoEl(TAB_ICON[b.dataset.tab])));
$$('.tabs button').forEach(b => b.onclick = () => { if (tab === b.dataset.tab) return; tab = b.dataset.tab; renderSide(); swapSide(); });

/* ================= 工作空间（HB-025，数据格式和操作在 core/spaces.js） =================
   每个空间是一份完整的布局；当前空间在 layout 里，其他的在 spaces.data 里。换空间时一次写入两个键。
   同一时间所有标签页显示同一个空间：别的标签页换了，这里跟着换（这里没保存的改动先存回原来的空间） */
let spaceNaming = null; // 正在改名的空间 { id, v }；null 表示没有
let spacesWhileBoot = null;
const spaceName = (e) => !e ? '' : e.name || (e.id === HBSpaces.DEFAULT_ID ? i18n('默认空间') : i18n('未命名空间'));
const curSpace = () => spaces.list.find(x => x.id === shown);
async function putSpaces(next) {
  if (!next) return false;
  spaces = next; spacesStored = true;
  await chrome.storage.local.set({ spaces });
  spacesChanged();
  return true;
}
function spacesChanged() { renderSpaceUI(); if (editing && tab === 'more' && !spaceNaming) renderSide(); }
/* 换到另一个空间：先存好没保存的改动；当前空间的布局存进索引，目标空间的布局放进 layout */
async function goSpace(id, { quiet } = {}) {
  if (!booted || id === shown) return false;
  endThemePreview();
  if (saveT) flushSave();
  const r = HBSpaces.switchTo(spaces, id, copyOf());
  if (!r) { toast(i18n('换不过去：这个空间不存在或已归档')); return false; }
  if (!adoptLayout(r.layout)) { toast(i18n('这个空间的布局无法读取')); return false; }
  spaces = r.spaces; spacesStored = true; shown = id;
  await chrome.storage.local.set({ layout: layoutObj(), spaces });
  enterSpace(r.layout.savedAt);
  if (!quiet) toast(i18nf('已换到「{0}」', spaceName(curSpace())));
  return true;
}
/* 别的标签页换了空间 */
function followSpace(L) {
  onbYield();
  endThemePreview();
  if (saveT) flushSave(); // 这里没保存的改动属于原来的空间：writeLocal 把它存回那个空间
  if (!adoptLayout(L)) return;
  shown = L.space || HBSpaces.DEFAULT_ID;
  enterSpace(L.savedAt);
  toast(i18nf('另一个标签页换到了空间「{0}」', spaceName(curSpace())));
}
/* ================= 按时间切换空间（HB-032） =================
   规则在 spaces.auto（见 core/spaces.js），默认关闭。只在时段变了（和 last 不一样）时换一次，所以中间手动换的空间保留到下一个时段。
   正在编辑、开着对话框 / 命令面板 / 菜单、预览主题、正在输入时先不换（一分钟后再看，退出编辑时也看），换之前先存好没保存的改动（goSpace），
   所以切换不会丢东西。后台标签页不自己换，回到前台再看；换之前重新读一次存储，别的标签页已经换过就不再换。 */
let autoTimer = 0;
function autoBusy() {
  // 正在输入：焦点在可编辑的文字上（便签、待办），或者输入框里已经打了字。打开新标签页时焦点默认在空的搜索框里，那不算
  const a = document.activeElement;
  const typing = !!a && (a.isContentEditable || (/^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio|button|range|color)$/.test(a.type) && a.value !== ''));
  return editing || !!themePv || !!pal || !!grpDlg || menus.length > 0 || !$('#modal').hidden || typing;
}
function scheduleAuto(ms) {
  clearTimeout(autoTimer); autoTimer = 0;
  if (!spaces.auto?.on) return;
  const next = ms ?? HBSpaces.autoNext(spaces.auto, new Date());
  if (next != null) autoTimer = setTimeout(checkAuto, Math.min(next + 500, 3600e3)); // 最多一小时后再看：电脑睡眠、改时间也不会错过
}
function autoToast(from, to) {
  toast(i18nf('已按时间规则换到「{0}」', spaceName(HBSpaces.activeEntry(spaces))),
    { t: i18n('换回来'), run: () => goSpace(from).then(ok => ok && toast(i18n('已换回来，到下一个时段前不会再自动换'))) }, 6000);
}
async function checkAuto() {
  scheduleAuto();
  if (!booted || document.hidden || !spaces.auto?.on) return;
  if (autoBusy()) { if (HBSpaces.autoDue(spaces)) scheduleAuto(60e3); return; }
  // 重新读存储：别的标签页可能刚换过
  const { spaces: raw } = await chrome.storage.local.get('spaces').catch(() => ({}));
  const c = raw && HBSpaces.clean(raw);
  if (c) spaces = c.spaces;
  const due = HBSpaces.autoDue(spaces);
  if (!due || autoBusy() || document.hidden) return;
  const from = shown;
  spaces = HBSpaces.autoMark(spaces, due.key);
  if (due.go && await goSpace(due.go, { quiet: true })) autoToast(from, due.go);
  else await putSpaces(spaces);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkAuto(); });
/* 编辑 › 更多 › 工作空间 里的「按时间自动切换」 */
function autoSection(live) {
  const a = HBSpaces.cleanAuto(spaces.auto);
  if (live.length < 2 && !a.on) return null;
  const loc = window.HB_LANG === 'en' ? 'en' : 'zh-CN';
  const wd = (d, style) => new Intl.DateTimeFormat(loc, { weekday: style }).format(new Date(2026, 0, 4 + d)); // 2026-01-04 是星期日
  const put = (patch) => putSpaces({ ...spaces, auto: HBSpaces.cleanAuto({ ...a, ...patch, last: '' }) }).then(() => scheduleAuto()); // 改了规则：退出编辑后按新规则换
  const setRule = (i, patch) => put({ rules: a.rules.map((r, j) => j === i ? { ...r, ...patch } : r) });
  const spaceOpts = (cur, none) => {
    const o = (none ? [el('option', { value: '', textContent: none })] : []).concat(live.map(x => el('option', { value: x.id, textContent: spaceName(x), selected: x.id === cur })));
    if (cur && !live.some(x => x.id === cur)) { const e = spaces.list.find(x => x.id === cur); o.push(el('option', { value: cur, selected: true, textContent: e ? i18nf('{0}（已归档，不会换过去）', spaceName(e)) : i18n('空间不在了（不会换）') })); }
    return o;
  };
  const opt = { on: a.on };
  const box = el('div', { className: 'auto-box' }, el('h6', { textContent: i18n('按时间自动切换') }),
    field({ k: 'on', label: i18n('自动换空间'), t: 'toggle' }, opt, () => put({ on: opt.on, rules: opt.on && !a.rules.length ? [{ space: live.find(x => x.id !== shown)?.id || shown, days: [1, 2, 3, 4, 5], from: '09:00', to: '18:00' }] : a.rules })));
  if (!a.on) return box;
  const list = el('ol', { className: 'auto-rules' });
  a.rules.forEach((r, i) => {
    const n = i + 1;
    const days = el('div', { className: 'auto-days', role: 'group', ariaLabel: i18nf('规则 {0} 的星期', n) }, [1, 2, 3, 4, 5, 6, 0].map(d => {
      const on = r.days.includes(d);
      return el('button', { type: 'button', className: 'auto-day' + (on ? ' on' : ''), textContent: wd(d, 'narrow'), title: wd(d, 'long'), ariaLabel: wd(d, 'long'), ariaPressed: on ? 'true' : 'false',
        onclick: () => { const next = on ? r.days.filter(x => x !== d) : r.days.concat(d); if (next.length) setRule(i, { days: next }); else toast(i18n('至少要选一天')); } });
    }));
    const time = (k, label) => el('input', { type: 'time', value: r[k], ariaLabel: label, dataset: { fk: `auto-${k}-${i}` }, onchange: (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) setRule(i, { [k]: e.target.value }); } });
    list.append(el('li', { className: 'auto-rule' },
      el('div', { className: 'auto-top' },
        el('select', { ariaLabel: i18nf('规则 {0} 换到的空间', n), onchange: (e) => setRule(i, { space: e.target.value }) }, spaceOpts(r.space)),
        el('button', { type: 'button', className: 'mini', title: i18n('删除这条规则'), ariaLabel: i18nf('删除规则 {0}', n), onclick: () => put({ rules: a.rules.filter((_, j) => j !== i) }) }, icoEl('x'))),
      days,
      el('div', { className: 'auto-time' }, time('from', i18nf('规则 {0} 的开始时间', n)), el('span', { textContent: '–', ariaHidden: 'true' }), time('to', i18nf('规则 {0} 的结束时间', n)))));
  });
  box.append(list);
  if (a.rules.length < HBSpaces.MAX_RULES) box.append(el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('添加规则'),
    onclick: () => put({ rules: a.rules.concat({ space: shown, days: HBSpaces.ALL_DAYS.slice(), from: '18:00', to: '22:00' }) }) })));
  box.append(el('label', { className: 'f auto-rest' }, el('span', { textContent: i18n('其余时间') }),
    el('select', { ariaLabel: i18n('其余时间换到的空间'), onchange: (e) => put({ rest: e.target.value }) }, spaceOpts(a.rest, i18n('不换')))));
  // 现在是哪个时段、下一次什么时候可能换
  const s = HBSpaces.autoSlot(a), e = s.space && spaces.list.find(x => x.id === s.space);
  const nx = HBSpaces.autoNext(a, new Date());
  const at = nx != null ? new Date(Date.now() + nx).toLocaleString(loc, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const nowTxt = s.key === 'rest' ? (e ? i18nf('现在是其余时间：「{0}」', spaceName(e)) : i18n('现在是其余时间：不换')) : i18nf('现在符合规则 {0}：「{1}」', a.rules.findIndex(r => r.id === s.key.split('@')[0]) + 1, e ? spaceName(e) : '?');
  box.append(el('p', { className: 'hint', role: 'status', textContent: nowTxt + (at ? ' · ' + i18nf('下一个时间点：{0}', at) : '') }));
  box.append(el('p', { className: 'hint', textContent: i18n('只在进入新的时段时换一次，中间手动换的空间会保留到下一个时段。正在编辑、开着对话框或正在输入时先不换。规则从上往下，用第一条符合的；只存在这台电脑上，不跟着同步。') }));
  return box;
}

/* 换了空间以后：撤销记录、选中、暂存的外部更新都属于上一个空间，清掉；界面语言不一样就重新载入；回到默认空间时看看同步有没有更新 */
function enterSpace(at) {
  savedAt = at || Date.now(); selId = null; multi = []; extLocal = extSync = null; spaceNaming = null;
  lastSnap = snap(); undoStack = []; redoStack = []; updateUndoBtns();
  let cur = 'auto'; try { cur = localStorage.getItem('hbLang') || 'auto'; } catch (_) {}
  if ((page.lang || 'auto') !== cur) return switchLang(page.lang);
  render(); renderSide(); renderSpaceUI();
  if (syncOn() && chrome.storage.sync) {
    chrome.storage.sync.get('syncMeta').then(({ syncMeta: m }) => m && onSyncMeta(m)).catch(() => {});
    if (savedAt > pushedAt) queueSync();
  }
  if (curSpace()?.sync) pullSpaces([shown]);
  clearTimeout(spT); spT = setTimeout(pushSpaces, 1000); // 刚离开的空间可能还有没推送的改动（HB-026）
}
/* 新建空间（空白主页，界面语言跟现在一样）或复制当前空间，换过去，打开改名 */
async function createSpace(dupe) {
  if (!booted) return;
  endThemePreview();
  if (saveT) flushSave();
  const name = dupe ? i18nf('{0} 的副本', spaceName(curSpace())) : i18nf('空间 {0}', spaces.list.length + 1);
  const layout = dupe ? copyOf() : { v: 4, page: { ...clone(DEFAULT_PAGE), lang: page.lang }, root: defaultTree(), savedAt: Date.now() };
  const r = HBSpaces.add(spaces, { name, layout, after: shown });
  if (!r) return toast(i18nf('最多 {0} 个空间', HBSpaces.MAX_SPACES));
  spaces = r.spaces;
  if (!await goSpace(r.id, { quiet: true })) return;
  if (!editing) setEditing(true);
  tab = 'more'; spaceNaming = { id: r.id, v: name }; renderSide();
  setTimeout(() => { const i = $('#sideBody [data-fk="spaceName"]'); if (i) { i.focus(); i.select(); i.closest('li')?.scrollIntoView({ block: 'nearest' }); } }, 60);
  toast(dupe ? i18n('已复制当前空间，可以改个名字') : i18n('已新建空间，可以改个名字'));
}
async function archiveSpace(id) {
  const e = spaces.list.find(x => x.id === id);
  if (!await putSpaces(HBSpaces.archive(spaces, id))) return;
  toast(i18nf('已归档「{0}」，可以在「已归档」里恢复', spaceName(e)), { t: i18n('撤销'), run: () => putSpaces(HBSpaces.unarchive(spaces, id)) }, 6000);
}
async function deleteSpace(id) {
  const r = HBSpaces.remove(spaces, id);
  if (!r || !await putSpaces(r.spaces)) return;
  if (r.removed.entry.sync) dropRemote(id); // 别的电脑上的那份留着，只是不再同步（HB-026）
  toast(i18nf('已删除空间「{0}」', spaceName(r.removed.entry)), { t: i18n('撤销'), run: async () => {
    const back = HBSpaces.putBack(spaces, r.removed);
    if (back) { const e = back.list.find(x => x.id === id); if (e?.sync) { delete e.rev; delete e.pushedAt; } } // 重新推送一份
    if (await putSpaces(back)) pushSpaces();
  } }, 8000);
}
function saveSpaceName() {
  const n = spaceNaming; spaceNaming = null;
  if (!n) return;
  putSpaces(HBSpaces.rename(spaces, n.id, n.v)).then(ok => { if (!ok) renderSide(); });
}
function openSpaces() { if (!editing) setEditing(true); selId = null; tab = 'more'; renderSide(); setTimeout(() => $('#spaceBox')?.scrollIntoView({ block: 'start' }), 50); }
const spaceItems = () => HBSpaces.live(spaces).map(x => ({ t: spaceName(x), on: x.id === shown, radio: true, run: () => goSpace(x.id) }));
function spaceMenu(btn) {
  const r = btn.getBoundingClientRect();
  showCtx([{ title: i18n('工作空间'), items: [...spaceItems(), '-',
    { t: i18n('新建空间'), i: 'plus', run: () => createSpace(false) },
    { t: i18n('管理空间…'), i: 'sliders', run: openSpaces }] }], r.left, r.bottom + 4);
  const m = menus[0]?.el, h = m?.offsetHeight || 0;
  if (m && r.bottom + 4 + h > innerHeight - 8) { m.style.top = Math.max(8, r.top - h - 4) + 'px'; m.style.transformOrigin = 'bottom left'; } // 下面放不下（左下角的按钮）：放到按钮上面
}
/* 编辑面板顶上的空间按钮；主页左下角的切换按钮（有两个以上空间、没关掉时才显示） */
function renderSpaceUI() {
  const name = spaceName(curSpace()), label = i18nf('工作空间：{0}，点一下切换', name);
  let pill = $('#spaceBtn');
  if (!pill) { pill = el('button', { id: 'spaceBtn', className: 'sp-pill', onclick: (e) => { e.stopPropagation(); spaceMenu(pill); } }); $('#side .side-head')?.after(el('div', { className: 'sp-bar' }, pill)); }
  pill.replaceChildren(icoEl('spaces'), el('span', { textContent: name }), icoEl('down'));
  pill.title = i18n('切换工作空间'); pill.setAttribute('aria-label', label);
  let chip = $('#spaceChip');
  if (!(HBSpaces.live(spaces).length > 1 && spaces.chip !== false)) { chip?.remove(); return; }
  if (!chip) { chip = el('button', { id: 'spaceChip', className: 'fab sp-chip', onclick: (e) => { e.stopPropagation(); spaceMenu(chip); } }); document.body.append(chip); }
  chip.replaceChildren(icoEl('spaces'), el('span', { textContent: name }));
  chip.title = i18n('切换工作空间'); chip.setAttribute('aria-label', label);
}
/* 「更多」里的工作空间列表 */
function spacesSection() {
  const live = HBSpaces.live(spaces), arch = spaces.list.filter(x => x.archived);
  const mini = (icon, title, run, name) => el('button', { className: 'mini', title, ariaLabel: title + ' ' + name, onclick: run }, icoEl(icon));
  const gap = () => el('span', { className: 'mini-gap' });
  const syncsDefault = (shown === HBSpaces.DEFAULT_ID ? page : spaces.data[HBSpaces.DEFAULT_ID]?.page)?.sync !== false;
  const nameRow = (x) => el('li', { className: 'sp-row naming' },
    el('input', { type: 'text', value: spaceNaming.v, maxLength: HBSpaces.MAX_NAME, ariaLabel: i18n('空间的名字'), dataset: { fk: 'spaceName' },
      oninput: (e) => { spaceNaming.v = e.target.value; },
      onkeydown: (e) => { if (imeBusy(e)) return; if (e.key === 'Enter') { e.preventDefault(); saveSpaceName(); } else if (e.key === 'Escape') { e.stopPropagation(); spaceNaming = null; renderSide(); } } }),
    el('button', { className: 'b primary', textContent: i18n('保存'), onclick: saveSpaceName }),
    el('button', { className: 'b', textContent: i18n('取消'), onclick: () => { spaceNaming = null; renderSide(); } }));
  const ul = el('ul', { className: 'sp-list' }, live.map((x, i) => {
    if (spaceNaming?.id === x.id) return nameRow(x);
    const cur = x.id === shown, nm = spaceName(x);
    return el('li', { className: 'sp-row' + (cur ? ' cur' : '') },
      el('button', { className: 'sp-go', title: cur ? i18n('当前空间') : i18n('换到这个空间'), ariaCurrent: cur ? 'true' : null, onclick: () => { if (!cur) goSpace(x.id); } },
        el('span', { className: 'sp-dot' }), el('span', { className: 'sp-n', textContent: nm }),
        // 放不下时只显示提醒（两个标签挤在一起名字就看不到了）
        x.sync && SYNC_TOO_BIG.includes(spSync[x.id]?.kind) ? el('small', { className: 'warn', textContent: i18n('容量不够，没同步') })
          : (x.id === HBSpaces.DEFAULT_ID ? syncsDefault : x.sync) ? el('small', { textContent: i18n('同步') }) : null),
      mini('pencil', i18n('重命名'), () => { spaceNaming = { id: x.id, v: x.name || nm }; renderSide(); setTimeout(() => { const t = $('#sideBody [data-fk="spaceName"]'); t?.focus(); t?.select(); }, 30); }, nm),
      i > 0 ? mini('arrowup', i18n('上移'), () => putSpaces(HBSpaces.move(spaces, x.id, -1)), nm) : gap(),
      i < live.length - 1 ? mini('arrowdown', i18n('下移'), () => putSpaces(HBSpaces.move(spaces, x.id, 1)), nm) : gap(),
      cur ? gap() : mini('archive', i18n('归档'), () => archiveSpace(x.id), nm));
  }));
  const box = el('div', { id: 'spaceBox' }, ul,
    el('div', { className: 'btns' },
      el('button', { className: 'b', textContent: i18n('新建空间'), onclick: () => createSpace(false) }),
      el('button', { className: 'b', textContent: i18n('复制当前空间'), onclick: () => createSpace(true) })));
  const chipOpt = { chip: spaces.chip !== false };
  if (live.length > 1) box.append(field({ k: 'chip', label: i18n('在主页上显示切换按钮'), t: 'toggle' }, chipOpt,
    () => { const { chip, ...rest } = spaces; putSpaces(chipOpt.chip ? rest : { ...rest, chip: false }); }));
  const auto = autoSection(live); if (auto) box.append(auto);
  if (arch.length) {
    box.append(el('h6', { textContent: i18nf('已归档（{0}）', arch.length) }));
    box.append(el('ul', { className: 'sp-list arch' }, arch.map(x => {
      const nm = spaceName(x);
      let armed = false;
      const del = el('button', { className: 'b danger', textContent: i18n('删除'), ariaLabel: i18n('删除') + ' ' + nm, onclick: () => {
        if (!armed) { armed = true; del.textContent = i18n('再点一次确认'); setTimeout(() => { armed = false; del.textContent = i18n('删除'); }, 3000); return; }
        deleteSpace(x.id);
      } });
      return el('li', { className: 'sp-row' }, el('span', { className: 'sp-go off' }, el('span', { className: 'sp-n', textContent: nm })),
        el('button', { className: 'b', textContent: i18n('恢复'), ariaLabel: i18n('恢复') + ' ' + nm, onclick: () => putSpaces(HBSpaces.unarchive(spaces, x.id)) }), del);
    })));
  }
  box.append(el('p', { className: 'hint', textContent: i18n('每个空间有自己的模块、主题、搜索引擎和页面设置；背景图、头像、我的模板和我的主题所有空间共用。归档的空间不出现在切换列表里，数据都在。') }));
  return box;
}

/* ================= 工作空间的同步（HB-026，编码在 core/sync.js，判断在 core/spaces.js 的 syncPull） =================
   默认空间还是上面那套（syncMeta / sync_N）。其他空间每个自己选择要不要同步（默认不同步），打开后存在 spm_<id> / spc_<id>_N。
   所有同步的内容共用 100 KB：放不下的空间不写，并说明是哪个空间、怎么办；空出容量或这个空间变小时再试。
   本地的条目记着最后一次推送或拉取的修订号 rev 和那个版本的 savedAt（pushedAt）：
   同步里的修订号更新、本地又有没推送的改动时，两份都留下（更新的那份用着，另一份存成冲突副本） */
let spT = null, spAttempt = 0, spPullLater = false;
const spSync = {}; // 每个空间最后一次推送的结果 { kind, at }：kind 为空表示成功
const layoutOfSpace = (id) => id === shown ? { v: 4, page, root, savedAt } : spaces.data[id];
const saveSpacesQuiet = () => { chrome.storage.local.set({ spaces }); renderSpaceUI(); if (editing && tab === 'more' && !spaceNaming) renderSide(); };
const sameBody = (a, b) => bodyOf(a) === bodyOf(b);
/* 其他空间在同步里占多少（默认空间推送时要算上） */
function countOthers(all) { const ks = Object.keys(all).filter(HBSync.isSpaceKey); syncState.others = HBSync.bytesOf(all, ks); syncState.othersN = ks.length; }
async function pushSpaces() {
  clearTimeout(spT); spT = null;
  if (!booted || !chrome.storage.sync) return;
  const todo = spaces.list.filter(e => e.id !== HBSpaces.DEFAULT_ID && e.sync && (spSync[e.id]?.kind || HBSpaces.syncDirty(e, layoutOfSpace(e.id))));
  if (!todo.length) return;
  let all;
  try { all = await chrome.storage.sync.get(null); } catch (err) { return spFailed(null, HBSync.classify(err.message || err)); }
  let wrote = false; const behind = [];
  for (const t of todo) {
    const e = spaces.list.find(x => x.id === t.id), L = e && layoutOfSpace(e.id);
    if (!e || !e.sync || !HBSpaces.isLayout(L)) continue;
    // 同步里有这里还没看过的版本（比如正在编辑时另一台电脑推送了，拉取推迟了）：先拉取、按冲突处理，不能直接盖掉
    const R = all[HBSync.SP_META + e.id];
    if (R && (R.rev > (e.rev || 0) || (R.rev === e.rev && R.savedAt !== e.pushedAt))) { behind.push(e.id); continue; }
    const rev = Math.max(e.rev || 0, all[HBSync.SP_META + e.id]?.rev || 0) + 1, at = L.savedAt || Date.now();
    const enc = HBSync.encodeSpace(e.id, { v: 4, page: L.page, root: L.root }, { savedAt: at, rev, name: e.name });
    const mine = HBSync.spaceKeys(all, e.id), others = Object.keys(all).filter(k => !mine.includes(k));
    const fit = HBSync.fitsWith(enc, HBSync.bytesOf(all, others), others.length);
    if (!fit.ok) { spFailed(e, fit.reason); continue; }
    const prev = { rev: e.rev, pushedAt: e.pushedAt };
    e.rev = rev; e.pushedAt = at; // 先记下：自己写入触发的事件不当成别的电脑的更新
    try {
      await chrome.storage.sync.set(enc.items);
      const stale = mine.filter(k => !(k in enc.items));
      if (stale.length) await chrome.storage.sync.remove(stale);
      stale.forEach(k => delete all[k]); Object.assign(all, enc.items);
      const was = spSync[e.id]?.kind;
      spSync[e.id] = { kind: '', at: Date.now() }; spAttempt = 0; wrote = true;
      if (was) toast(i18nf('「{0}」已恢复同步', spaceName(e)));
    } catch (err) {
      const cur = spaces.list.find(x => x.id === e.id); if (cur) { cur.rev = prev.rev; cur.pushedAt = prev.pushedAt; }
      spFailed(e, HBSync.classify(err.message || String(err)));
    }
  }
  countOthers(all);
  if (wrote) chrome.storage.local.set({ spaces });
  renderSpaceUI();
  if (editing && tab === 'more' && !spaceNaming) renderSide();
  if (behind.length) pullSpaces(behind); // 拉取后还有没推送的改动会再安排推送
}
/* 没写成：太大的第一次提示（说是哪个空间）；其他错误按间隔重试 */
function spFailed(e, kind) {
  const was = e && spSync[e.id]?.kind;
  if (e) spSync[e.id] = { kind, at: Date.now() };
  if (SYNC_TOO_BIG.includes(kind)) {
    if (e && !SYNC_TOO_BIG.includes(was)) toast(i18nf('「{0}」没有同步：同步的内容加起来超过了 Chrome 同步的容量（100 KB）。关掉别的空间的同步或删掉一些内容后会自动再试。', spaceName(e)), { t: i18n('查看'), run: openSyncPanel }, 8000);
    return;
  }
  spAttempt++;
  const ms = HBSync.retryDelay(kind, spAttempt - 1);
  if (ms != null) { clearTimeout(spT); spT = setTimeout(pushSpaces, ms); }
  if (spAttempt === 3) toast(syncProblem(kind), { t: i18n('查看'), run: openSyncPanel }, 8000);
}
/* 拉取同步里的空间。only：只看这几个（事件里变了的）；不传就全部看一遍，顺便发现别的电脑上停止同步的 */
async function pullSpaces(only) {
  if (!booted || !chrome.storage.sync) return;
  let all;
  try { all = await chrome.storage.sync.get(null); } catch (_) { return; }
  countOthers(all);
  const ids = HBSync.spaceIds(all);
  let changed = false;
  for (const id of ids) if (!Array.isArray(only) || only.includes(id)) changed = takeRemoteSpace(id, HBSync.decodeSpace(all, id)) || changed;
  if (!Array.isArray(only)) for (const e of [...spaces.list]) if (e.sync && e.rev && e.id !== HBSpaces.DEFAULT_ID && !ids.includes(e.id)) changed = remoteGone(e.id) || changed;
  if (changed) saveSpacesQuiet();
  // 拉取推迟了（正在编辑）就先不推送：退出编辑拉取后再安排
  if (!spPullLater && spaces.list.some(e => e.sync && e.id !== HBSpaces.DEFAULT_ID && HBSpaces.syncDirty(e, layoutOfSpace(e.id)))) { clearTimeout(spT); spT = setTimeout(pushSpaces, 1500); }
}
/* 同步里一个空间的版本 R → 按 syncPull 的判断处理。改了本地的索引就返回 true（调用方统一保存） */
function takeRemoteSpace(id, R) {
  if (!R) return false; // 缺块：另一台电脑正写到一半，等它写完的事件
  if (id === shown && (editing || saveT)) { // 正在改当前空间：退出编辑后再看；只是还没保存就保存完再看
    if (editing) spPullLater = true; else setTimeout(() => pullSpaces([id]), 600);
    return false;
  }
  const e = spaces.list.find(x => x.id === id), local = e && layoutOfSpace(id);
  let v = null; try { v = toV4({ ...R.layout }); } catch (_) {}
  if (!v) return false;
  const remote = { v: 4, page: v.page, root: v.root, savedAt: R.savedAt };
  const d = HBSpaces.syncPull(e, local, { ...R, layout: remote }, sameBody);
  const mark = (x) => { x.rev = R.rev; x.pushedAt = R.savedAt; x.name = HBSpaces.entry(id, { name: R.name }).name; };
  if (d === 'create') {
    if (spaces.list.length >= HBSpaces.MAX_SPACES) return false;
    const n = { ...HBSpaces.entry(id, { name: R.name, at: Date.now() }), sync: true };
    mark(n); spaces.list.push(n); spaces.data[id] = remote;
    toast(i18nf('从另一台电脑同步来了空间「{0}」', spaceName(n)));
    return true;
  }
  if (d === 'ignore' || d === 'seen') return false;
  if (d === 'same') { mark(e); return true; }
  const nm = spaceName(e);
  if (d === 'conflict-keep') { // 本地的更新：留着，之后推送；同步来的存成副本。记下看过这一版（本地的保存时间更晚，仍然算没推送）
    e.rev = R.rev; e.pushedAt = R.savedAt;
    keepConflicts([{ reason: 'sync', layout: remote, space: id }]);
    toast(i18nf('「{0}」在另一台电脑上也改了，那一份已存为副本', nm), { t: i18n('换成那一份'), run: () => swapSpaceTo(id, remote) }, 10000);
    return true;
  }
  if (d === 'conflict-take') keepConflicts([{ reason: 'sync', layout: clone(local), space: id }]);
  putRemoteSpace(id, remote);
  mark(e);
  if (d === 'conflict-take') toast(i18nf('「{0}」在另一台电脑上也改了，这里没同步的改动已存为副本', nm), { t: i18n('换回我的'), run: () => swapSpaceTo(id, local) }, 10000);
  return true;
}
function putRemoteSpace(id, L) {
  if (id !== shown) { spaces.data[id] = clone(L); return; }
  if (!adoptLayout(L)) return;
  dayNightSwitch(); // 和 takeSync 一样：只在这台电脑上换成自己这个时段的主题
  savedAt = L.savedAt; lastSnap = snap(); undoStack = []; redoStack = []; updateUndoBtns();
  chrome.storage.local.set({ layout: layoutObj() }); render();
}
/* 换成冲突副本（当前空间用原来的 swapTo）；现在这一份也存成副本，之后推送 */
function swapSpaceTo(id, L) {
  if (id === shown) return swapTo(L);
  const mine = spaces.data[id];
  if (!HBSpaces.isLayout(L) || !mine) return;
  keepConflicts([{ reason: 'swap', layout: mine, space: id }]);
  spaces.data[id] = { ...clone(L), savedAt: Math.max(Date.now(), (mine.savedAt || 0) + 1, (L.savedAt || 0) + 1) };
  saveSpacesQuiet(); pushSpaces();
}
/* 别的电脑上停止同步或删除了这个空间：这里的内容留着，不再同步 */
function remoteGone(id) {
  const e = spaces.list.find(x => x.id === id);
  if (!e || !e.sync || id === HBSpaces.DEFAULT_ID) return false;
  e.sync = false; delete e.rev; delete e.pushedAt; delete spSync[id];
  toast(i18nf('「{0}」在另一台电脑上停止同步或删除了。这里的内容还在，不再同步。', spaceName(e)));
  return true;
}
async function dropRemote(id) {
  if (!chrome.storage.sync) return;
  try { const all = await chrome.storage.sync.get(null); const ks = HBSync.spaceKeys(all, id); if (ks.length) await chrome.storage.sync.remove(ks); ks.forEach(k => delete all[k]); countOthers(all); } catch (_) {}
  pushSpaces(); // 空出了容量：之前没放下的再试一次
}
async function setSpaceSync(id, on) {
  const next = clone(spaces), e = next.list.find(x => x.id === id);
  if (!e || id === HBSpaces.DEFAULT_ID) return;
  if (on) { e.sync = true; delete e.rev; delete e.pushedAt; } else { delete e.sync; delete e.rev; delete e.pushedAt; delete spSync[id]; }
  await putSpaces(next);
  // 打开时先看同步里有没有这个空间（另一台电脑推送过）：有就按冲突处理（两份都留），不直接盖掉
  if (on) { await pullSpaces([id]); pushSpaces(); } else dropRemote(id);
}
/* 「更多 › 同步」：不是默认空间时 */
function spaceSyncSection() {
  const e = curSpace();
  if (!e || !chrome.storage.sync) return [];
  const opt = { sync: !!e.sync }, st = spSync[e.id];
  const out = [field({ k: 'sync', label: i18n('跟随账号同步'), t: 'toggle' }, opt, () => setSpaceSync(e.id, opt.sync)),
    el('p', { className: 'hint', textContent: i18n('每个空间单独选择要不要同步，默认不同步。所有同步的空间（包括默认空间）共用 Chrome 同步的 100 KB；放不下的空间只保存在这台电脑上，并在这里说明。') })];
  if (!e.sync) return out;
  const kb = (n) => (n / 1024).toFixed(1);
  const used = (syncState.bytes + syncState.others) / HBSync.LIMITS.total;
  const line = st?.kind ? '' : e.pushedAt ? i18nf('已同步，修订 {0}', e.rev || 0) : i18n('等待同步…');
  const box = el('div', { id: 'syncBox', className: 'sync-status' },
    el('div', { className: 'sync-bar' + (used > 0.98 ? ' full' : used > 0.8 ? ' near' : '') }, el('i', { style: `width:${Math.min(100, used * 100).toFixed(1)}%` })),
    el('small', { className: 'hint', textContent: i18nf('已用 {0} KB / 100 KB', kb(syncState.bytes + syncState.others)) + (line ? '　' + line : '') }));
  if (st?.kind) box.append(el('p', { className: 'hint warn', textContent: SYNC_TOO_BIG.includes(st.kind)
    ? i18n('同步的内容加起来超过了 Chrome 同步的容量，这个空间没有同步，改动只保存在这台电脑上。关掉别的空间的同步或删掉一些内容后会自动再试。') : syncProblem(st.kind) }),
    el('div', { className: 'btns' }, el('button', { className: 'b', textContent: i18n('立即重试'), onclick: () => pushSpaces() })));
  out.push(box);
  return out;
}

/* 背景图、导入导出 */
function pickFile(accept, cb) {
  const fp = $('#filePick'); fp.value = ''; fp.accept = accept;
  fp.onchange = () => fp.files[0] && cb(fp.files[0]);
  fp.click();
}
/* 图片按屏幕大小压缩，避免几 MB 的原图拖慢新标签页 */
function readDataURL(file) { return new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok(rd.result); rd.onerror = no; rd.readAsDataURL(file); }); }
async function shrinkImage(file, needW, needH, q = 0.86) {
  if (/gif|svg/.test(file.type)) return readDataURL(file);
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, Math.max(needW / bmp.width, needH / bmp.height));
    if (k > 0.95 && file.size < 1.2e6) { bmp.close?.(); return readDataURL(file); }
    const c = el('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    const out = c.toDataURL('image/jpeg', q);
    return out.length < file.size * 1.37 ? out : readDataURL(file);
  } catch (_) { return readDataURL(file); }
}
const kb = (n) => n > 1e6 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
function pickAvatar() {
  pickFile('image/*', (file) => {
    shrinkImage(file, 160, 160).then(url => { avatarImage = url; chrome.storage.local.set({ avatarImage }); render(); renderSide(); });
  });
}
function pickImage() {
  pickFile('image/*', (file) => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    shrinkImage(file, screen.width * dpr, screen.height * dpr).then(url => {
      bgImage = url; page.bgType = 'image'; chrome.storage.local.set({ bgImage }); save(); applyPage(); renderSide();
      const after = Math.round(url.length * 0.75);
      if (after < file.size * 0.9) toast(i18nf("背景图已压缩：{0} → {1}", kb(file.size), kb(after)));
    });
  });
}
/* 完整备份（HB-005）：包含哪些、不包含哪些见 core/backup.js */
const appVersion = () => { try { return chrome.runtime.getManifest().version; } catch (_) { return ''; } };
/* 分享布局（HB-035）：只导出当前空间的布局和样式，默认去掉所有个人内容（见 core/backup.js 的 shareLayout）。
   先预览：列出会去掉什么、会留下什么；可以选择保留网站（去掉网址里的密钥参数）、不带自定义 CSS。文件是布局模板（core/template.js） */
function shareDlg() {
  const defaults = Object.fromEntries(Object.entries(TYPES).map(([k, T]) => [k, T.def || {}]));
  const pageDefaults = { ...DEFAULT_PAGE };
  const sp = spaces.list.find(x => x.id === shown);
  const name = el('input', { value: sp && shown !== HBSpaces.DEFAULT_ID ? spaceName(sp) : i18n('我的布局'), maxLength: HBTpl.META_MAX.name, ariaLabel: i18n('布局的名字') });
  const author = el('input', { value: '', maxLength: HBTpl.META_MAX.author, placeholder: i18n('可以不填'), ariaLabel: i18n('作者') });
  const links = el('input', { type: 'checkbox', onchange: () => paint() });
  const css = el('input', { type: 'checkbox', checked: true, onchange: () => paint() });
  const hasCss = typeof page.css === 'string' && !!page.css.trim();
  const out = el('div', { className: 'share-pv', role: 'status' });
  const go = el('button', { type: 'button', className: 'primary', textContent: i18n('下载'), onclick: () => run() });
  // 只有从固定选项、数字、颜色里选的设置算「不含个人内容」；用户自己填的文字、日期、文件夹都不算（见 core/backup.js 的 safe）
  const safe = Object.fromEntries(Object.entries(TYPES).map(([k, T]) => [k, ['align', ...(T.fields || []).filter(f => ['range', 'seg', 'toggle', 'color'].includes(f.t) || (f.t === 'select' && Array.isArray(f.opts))).map(f => f.k)]]));
  const opts = () => ({ defaults, safe, pageDefaults, keepLinks: links.checked, keepCss: !hasCss || css.checked });
  function paint() {
    const r = HBBackup.shareLayout({ page, root }, opts()), R = r.removed;
    const gone = [
      R.content && i18nf('便签、待办、标题、文字、日程等自己写的内容（{0} 个模块）', R.content),
      R.links && i18nf('自己的网站、书签和自定义搜索（{0} 个模块）', R.links),
      R.place && i18n('天气的城市、世界时钟里的城市'), R.avatar && i18n('头像和名字首字母'), R.feeds && i18nf('新闻和数据卡的订阅地址（{0} 个模块）', R.feeds),
      R.title && i18n('标签页标题'), R.bgImage && i18n('背景图片（换成主题背景）'), R.css && i18n('自定义 CSS'),
      R.secrets && i18nf('网址里像密钥的参数（{0} 个）', R.secrets),
    ].filter(Boolean);
    const types = HBTpl.modulesIn(r.root).types.filter(t => t !== 'box' && t !== 'tabs' && TYPES[t]).map(t => TYPES[t].name);
    const keep = [i18nf('布局和 {0} 个模块的设置：{1}', r.kept.modules, types.join(listSep()) || '—'), i18n('配色、字体、圆角等外观'),
      r.kept.names.length && i18nf('容器和分页的名字：{0}', r.kept.names.map(x => i18n(x)).join(listSep())),
      r.kept.links && i18n('网站和书签链接'), r.kept.css && i18nf('自定义 CSS（{0} 个字）', r.kept.css)].filter(Boolean);
    out.replaceChildren(
      el('h4', { textContent: i18n('会去掉') }), el('ul', {}, (gone.length ? gone : [i18n('没有要去掉的个人内容')]).map(t => el('li', { textContent: t }))),
      el('h4', { textContent: i18n('会留下') }), el('ul', {}, keep.map(t => el('li', { textContent: t }))));
    return r;
  }
  function run() {
    const r = HBBackup.shareLayout({ page, root }, opts());
    const file = HBTpl.build('layout', { page: r.page, root: r.root }, { name: name.value, author: author.value, appVersion: appVersion() });
    const slug = String(name.value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    download(`homebase-layout-${slug || 'shared'}.json`, file);
    closeGroupDlg();
    toast(i18n('已导出分享用的布局；别人可以在「更多 › 导入配置」里套用'));
  }
  const body = el('div', {},
    el('p', { className: 'ghint', textContent: i18n('导出这个空间的布局和外观，不含个人内容，可以发给别人。要在自己的电脑之间搬家，请用「导出配置」（完整备份）。') }),
    el('label', { className: 'glabel' }, i18n('名称'), name), el('label', { className: 'glabel' }, i18n('作者'), author),
    el('label', { className: 'gopt' }, links, i18n('保留网站和书签链接（网址里的 token、key 这类参数会去掉）')),
    hasCss ? el('label', { className: 'gopt' }, css, i18n('带上自定义 CSS')) : null, out);
  groupOverlay(i18n('分享这个布局'), body, el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), go));
  paint(); name.focus(); name.select();
}
/* ================= 布局截图分享（HB-040，纯函数在 core/shot.js） =================
   截图时临时用「全部藏起来」的隐私模式重画一遍（和自己的隐私模式设置无关，也不联网），只取背景和页面，
   克隆进 SVG 的 foreignObject 画成 PNG；画好先自查（私人网址、自己写的字、被藏的模块里只有占位），再给看、再下载 */
let lastShot = null; // { mode, markup, blob, w, h, leaks }：测试读
const sleepMs = (ms) => new Promise(r => setTimeout(r, ms));
async function renderSettled() { await render(); while (rendering) await sleepMs(30); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }
async function asDataUrl(src) {
  try { const b = await (await fetch(src)).blob(); return await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => ok(''); f.readAsDataURL(b); }); }
  catch (_) { return ''; }
}
async function captureLayout(mode) {
  const saved = privacy, r = document.documentElement;
  privacy = { ...HBPrivacy.clean(null), on: true, skeleton: mode === 'preview' };
  r.classList.add('shooting');
  try {
    await renderSettled();
    const S = HBShot.size(r.clientWidth, Math.max(innerHeight, $('#page').scrollHeight), window.devicePixelRatio);
    const css = HBShot.cleanCss([...document.styleSheets].map(s => { try { return [...s.cssRules].map(x => x.cssText).join('\n'); } catch (_) { return ''; } }).join('\n'));
    const html = r.cloneNode(false), body = document.body.cloneNode(false);
    html.style.width = S.w + 'px'; html.style.height = S.h + 'px'; html.style.overflow = 'hidden';
    body.append($('#bg').cloneNode(true), $('#page').cloneNode(true)); // 只要背景和页面：编辑面板、弹窗、提示、浮动按钮都不要
    const src = [...$('#page').querySelectorAll('textarea')], dst = [...body.querySelectorAll('#page textarea')];
    dst.forEach((t, i) => { t.textContent = src[i]?.value || ''; });
    for (const x of body.querySelectorAll('input')) x.removeAttribute('value');
    for (const x of body.querySelectorAll('[href],[title],[srcset]')) { x.removeAttribute('href'); x.removeAttribute('title'); x.removeAttribute('srcset'); }
    for (const x of body.querySelectorAll('[style]')) x.setAttribute('style', HBShot.cleanCss(x.getAttribute('style')));
    for (const img of body.querySelectorAll('img')) {
      const s = img.getAttribute('src') || '';
      const own = s.startsWith(location.origin + '/') || (!/^[a-z][a-z0-9+.-]*:/i.test(s) && s);
      const d = HBShot.cleanUrl(s) || (own ? await asDataUrl(img.src) : '');
      if (d) img.setAttribute('src', d); else { img.removeAttribute('src'); img.style.visibility = 'hidden'; }
    }
    html.append(el('head', {}, el('style', { textContent: css })), body);
    const markup = HBShot.wrap(new XMLSerializer().serializeToString(html), S.w, S.h);
    // 自查：私人网址和自己写的字不能出现；被藏起来的模块里只能有占位
    const leaks = HBShot.findLeaks(markup, HBShot.privateStrings(root, page, HBBackup.PRIVATE_FIELDS));
    walk(root, n => {
      if (!HBPrivacy.hideCat(n, privacy)) return;
      const w = body.querySelector(`.node[data-id="${CSS.escape(n.id)}"]`), ph = w?.querySelector('.priv-ph');
      if (w && (!ph || w.textContent.trim() !== ph.textContent.trim())) leaks.push('module:' + n.type);
    });
    if (leaks.length) { lastShot = { mode, markup, blob: null, leaks }; throw Object.assign(new Error('leak'), { leaks }); }
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
    await img.decode();
    const cv = el('canvas', { width: S.pw, height: S.ph }), cx = cv.getContext('2d');
    cx.scale(S.dpr, S.dpr); cx.drawImage(img, 0, 0, S.w, S.h);
    const blob = await new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('toBlob')), 'image/png'));
    lastShot = { mode, markup, blob, w: S.pw, h: S.ph, leaks: [] };
    return lastShot;
  } finally {
    privacy = saved;
    r.classList.remove('shooting');
    await renderSettled();
  }
}
let shotMode = 'shot';
async function shotDlg() {
  if (editing) setEditing(false);
  const out = el('div', { className: 'shot-pv', role: 'status' }, el('p', { className: 'ghint', textContent: i18n('正在生成截图…') }));
  const dl = el('button', { type: 'button', className: 'primary', textContent: i18n('下载 PNG'), disabled: true });
  const cp = el('button', { type: 'button', textContent: i18n('复制图片'), disabled: true });
  const MODES = [['shot', i18n('页面截图')], ['preview', i18n('只导出结构预览')]];
  const segs = MODES.map(([k, t]) => el('button', { type: 'button', className: 'b', textContent: t, onclick: () => { if (shotMode !== k) { shotMode = k; make(); } } }));
  const desc = el('p', { className: 'ghint' });
  let cur = null;
  async function make() {
    segs.forEach((b, i) => b.setAttribute('aria-pressed', String(MODES[i][0] === shotMode)));
    desc.textContent = shotMode === 'preview' ? i18n('每个模块都只写名字，看得出布局，看不到任何内容。') : i18n('页面原样截下来，但便签、待办、网站、书签、城市、订阅、头像、标题、背景图都换成占位（不管隐私模式怎么设）。');
    dl.disabled = cp.disabled = true; cur = null;
    out.replaceChildren(el('p', { className: 'ghint', textContent: i18n('正在生成截图…') }));
    try {
      const s = await captureLayout(shotMode);
      cur = s;
      const url = URL.createObjectURL(s.blob);
      out.replaceChildren(el('img', { src: url, alt: i18n('截图预览') }), el('p', { className: 'ghint', textContent: i18nf('{0} × {1} 像素 · {2} KB · 先看一眼再下载', s.w, s.h, Math.max(1, Math.round(s.blob.size / 1024))) }));
      dl.disabled = cp.disabled = false;
    } catch (e) {
      out.replaceChildren(el('p', { className: 'ghint shot-err', textContent: e.message === 'leak' ? i18n('截图里发现了没藏住的私人内容，已经停下，没有生成。') : i18nf('截图没有生成：{0}', e.message || String(e)) }));
    }
  }
  dl.onclick = () => {
    if (!cur) return;
    const a = el('a', { href: URL.createObjectURL(cur.blob), download: HBShot.fileName(cur.mode) });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    closeGroupDlg(); toast(i18n('截图已下载'));
  };
  cp.onclick = async () => {
    if (!cur) return;
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': cur.blob })]); toast(i18n('截图已复制，可以直接粘贴')); }
    catch (_) { toast(i18n('复制不了图片，请用「下载 PNG」')); }
  };
  groupOverlay(i18n('分享截图'), el('div', {},
    el('div', { className: 'cat-seg', role: 'group', ariaLabel: i18n('截图方式') }, segs), desc, out),
    el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), cp, dl));
  segs.find((b, i) => MODES[i][0] === shotMode)?.focus();
  await make();
}
function exportCfg() {
  download(`homebase-backup-${new Date().toISOString().slice(0, 10)}.json`, HBBackup.buildBackup({ page, root, bgImage, avatarImage, myTpl, myThemes, spaces: HBSpaces.forBackup(spaces), shelf }, { appVersion: appVersion() }));
}
function importCfg() {
  pickFile('application/json,.json', async (file) => {
    let d;
    try { d = JSON.parse(await file.text()); } catch (_) { return importFailed(i18n('文件不是有效的 JSON')); }
    // 先校验、算出导入后的样子（HB-036）；不行就直接说原因，什么都不改
    let prep;
    try { prep = prepareImport(d); } catch (err) { return importFailed(err.message || String(err)); }
    const run = async () => { try { await commitImport(prep); } catch (err) { importFailed(err.message || String(err)); } };
    // 布局模板和备份（HB-034）：不认识的模块、要求更新的版本、要权限、CSS 从网上加载的网站，和改动一起列出来
    const k = HBTpl.kindOf(d).kind;
    let r = null;
    if (k === 'layout' || (k === 'backup' && d.root && typeof d.root === 'object')) {
      r = HBTpl.inspect(k === 'layout' ? d : { kind: 'layout', page: d.page, root: d.root }, tplCtx());
      if (r.ok) r.own = k === 'backup';
    }
    importPreview(prep, r, run);
  });
}
function importFailed(msg) {
  $('#sideBody')?.prepend(el('p', { className: 'hint', style: { color: '#d93025' }, textContent: i18n('导入失败：') + msg }));
  toast(i18n('导入失败：') + msg, null, 5000);
}
/* 导入：先完整校验，再用一次存储写入换掉所有数据（要么全部成功，要么什么都不变），成功后才换掉页面上的。
   导入前的布局、图片、模板存在 importBackup 里，可以一键撤销整个导入 */
/* 导入分两步（HB-036）：prepareImport 只校验、算出导入后的样子（不改任何东西，失败就抛出原因）；commitImport 一次写入。
   importData 两步连着做（测试和旧的调用用）；「导入配置」在两步之间先显示会改变什么 */
async function importData(d) { return commitImport(prepareImport(d)); }
function prepareImport(d) {
  const P = HBBackup.parseBackup(d);
  if (!P.ok) throw new Error({
    'is-module': i18n('这是单个模块的文件，请在「添加模块」里用「从文件导入模块」'),
    'is-theme': i18n('这是主题文件，请在「主题」里用「导入主题文件」'),
    'too-new': i18n('这个备份来自更新版本的 Homebase，请先更新扩展'),
  }[P.error] || i18n('不是 Homebase 的配置文件'));
  let v = null;
  try { v = toV4(P.layout); } catch (_) {}
  if (!v) throw new Error(i18n('文件里的布局无法读取'));
  const themes = P.myThemes && HBTheme.cleanLibrary(P.myThemes, themeCtx());
  // 工作空间：备份里有就整个换成备份里的（文件里的 page / root 是它的当前空间）；旧备份没有，只换当前空间，其他空间不动
  const sc = P.spaces && HBSpaces.clean(P.spaces);
  const shc = P.shelf !== undefined ? HBShelf.clean(P.shelf) : null; // 继续工作（HB-033）：备份里有才换，旧备份不动
  const spFix = P.spaces ? (sc ? sc.fixes.filter(f => f === 'bad-entry' || f === 'bad-data').length : 1) : 0;
  const fixed = lastFixes.filter(f => f.lv === 'lossy').length + P.warnings.length + (themes ? P.myThemes.length - themes.length : 0) + spFix + (shc && shc.fixes.length ? 1 : 0);
  const next = { page: v.page, root: v.root, bgImage: P.bgImage ?? bgImage, avatarImage: P.avatarImage ?? avatarImage, myTpl: P.myTpl ?? myTpl, myThemes: themes ?? myThemes, spaces: sc ? sc.spaces : spaces, shelf: shc ? shc.shelf : undefined };
  return { next, fixed };
}
async function commitImport({ next, fixed }) {
  // 写入前重新取一次当前的样子：预览对话框开着的时候，页面上可能又改了
  const before = { layout: copyOf(), bgImage, avatarImage, myTpl: clone(myTpl), myThemes: clone(myThemes), spaces: clone(spaces), shelf: clone(shelf) };
  takeSnapshot('import');
  const at = Date.now();
  await applyAll(next, { importBackup: { at, ...before }, importUndoMeta: { at, redo: false } });
  importUndo = { at, redo: false }; renderSide();
  toast(fixed ? i18nf('已导入；有 {0} 处数据读不懂，已改成默认值或跳过', fixed) : i18n('已导入'), { t: i18n('撤销导入'), run: undoImport }, 10000);
}
/* 导入前显示会改变什么（HB-036），加上模板检查要说的（HB-034），按「导入」才写入 */
const LOOK_NAME = { mode: () => i18n('明暗模式'), accent: () => i18n('强调色'), tint: () => i18n('主题色'), font: () => i18n('字体'), radius: () => i18n('圆角'), glass: () => i18n('毛玻璃'),
  bgType: () => i18n('背景'), bgColor: () => i18n('背景'), bgColor2: () => i18n('背景'), bgFx: () => i18n('背景'), colors: () => i18n('自定义颜色'), css: () => i18n('自定义 CSS') };
function importChanges(D) {
  const tn = (o) => Object.entries(o).map(([t, c]) => (TYPES[t]?.name || t) + (c > 1 ? ' ×' + c : '')).join(listSep());
  const items = [];
  const img = { add: i18n('会加上'), replace: i18n('会换成文件里的'), remove: i18n('会被去掉') }, en = window.HB_LANG === 'en', sp = en ? ' ' : '', semi = en ? '; ' : '；';
  if (D.same) return [{ t: i18n('文件和现在的一样，导入不会改变什么。') }];
  const M = D.modules;
  items.push({ t: i18nf('这个空间的模块：{0} 个 → {1} 个', M.before, M.after) + (Object.keys(M.added).length ? semi + i18nf('新增 {0}', tn(M.added)) : '') + (Object.keys(M.removed).length ? semi + i18nf('去掉 {0}', tn(M.removed)) : '') });
  const L = D.lost, lost = [L.content && i18nf('自己写的内容 {0} 处', L.content), L.links && i18nf('网站和书签 {0} 处', L.links), L.place && i18n('天气的城市'), L.avatar && i18n('头像'), L.feeds && i18nf('订阅地址 {0} 处', L.feeds)].filter(Boolean);
  if (lost.length) items.push({ t: i18nf('现在的这些内容会被换掉：{0}', lost.join(listSep())), warn: true });
  const look = [...new Set(D.look.map(k => LOOK_NAME[k]?.() || k))];
  if (look.length) items.push({ t: i18nf('外观会变：{0}', look.join(listSep())) });
  if (D.title) items.push({ t: i18n('标签页标题会变') });
  if (D.spaces) {
    const nm = (x) => spaceName(x);
    if (D.spaces.removed.length) items.push({ t: i18nf('这些工作空间会被换掉：{0}', D.spaces.removed.map(nm).join(listSep())), warn: true });
    if (D.spaces.added.length) items.push({ t: i18nf('会加上这些工作空间：{0}', D.spaces.added.map(nm).join(listSep())) });
  }
  if (D.images.bg !== 'same') items.push({ t: i18n('背景图片') + sp + img[D.images.bg], warn: D.images.bg === 'remove' });
  if (D.images.avatar !== 'same') items.push({ t: i18n('头像图片') + sp + img[D.images.avatar], warn: D.images.avatar === 'remove' });
  if (D.myTpl) items.push({ t: i18nf('我的模板：{0} 个 → {1} 个', D.myTpl.before, D.myTpl.after), warn: D.myTpl.after < D.myTpl.before });
  if (D.myThemes) items.push({ t: i18nf('我的主题：{0} 个 → {1} 个', D.myThemes.before, D.myThemes.after), warn: D.myThemes.after < D.myThemes.before });
  if (D.shelf) items.push({ t: i18nf('继续工作：会话 {0} → {1} 个，稍后读 {2} → {3} 条', D.shelf.sessions[0], D.shelf.sessions[1], D.shelf.later[0], D.shelf.later[1]) });
  return items;
}
function importPreview(prep, r, run, { title = i18n('导入配置'), extra = [] } = {}) {
  const D = HBBackup.importDiff({ page, root, bgImage, avatarImage, myTpl, myThemes, spaces, shelf }, prep.next);
  const notes = [...((r && r.ok && tplNotes(r, { own: r.own })) || []), ...extra]; // tplNotes 没什么要说时是 null
  const who = r?.meta ? [r.meta.name ? i18nf('「{0}」', r.meta.name) : '', r.meta.author ? i18nf('作者 {0}', r.meta.author) : ''].filter(Boolean).join(' · ') : '';
  const ok = el('button', { type: 'button', className: 'primary', textContent: i18n('导入'), onclick: () => { closeGroupDlg(); run(); } });
  const body = el('div', {}, who ? el('p', { className: 'ghint', textContent: who }) : null,
    el('h4', { className: 'imp-h', textContent: i18n('导入后') }),
    el('ul', { className: 'tpl-notes imp-changes' }, importChanges(D).map(x => el('li', { className: x.warn ? 'warn' : '', textContent: x.t }))),
    notes.length ? el('h4', { className: 'imp-h', textContent: i18n('还要注意') }) : null,
    notes.length ? el('ul', { className: 'tpl-notes' }, notes.map(t => el('li', { textContent: t }))) : null,
    el('p', { className: 'ghint', textContent: i18n('导入前的样子会保留：导入后可以在「更多 › 备份与迁移」里撤销，也能在「以前的版本」里找回。') }));
  groupOverlay(title, body, el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), ok));
  ok.focus();
}

/* ---------- 用 AI 写布局（HB-051）：扩展不连任何 AI、不上传数据。生成提示词 → 用户自己问 AI → 粘回来 → 按白名单检查 → 导入预览 → 确认后换、可撤销 ---------- */
const AI_SKIP_TYPES = new Set(['tabs', 'box', 'widget', 'data', 'bmbar', 'link', 'apps', 'avatar']); // 容器、要写规则或要网站权限的、顶栏里的
const AI_SKIP_FIELDS = { rss: ['feeds'], search: ['custom'] };                                      // 网址：不让 AI 编
const AI_LOOK = ['mode', 'tint', 'accent', 'font', 'radius', 'glass', 'bgType', 'bgColor', 'bgColor2', 'bgAngle', 'bgFx'];
let aiWant = '', aiAnswer = '';
/* 模块和外观的说明：直接从模块注册表和设置项来，加了模块或设置不用改这里。同名的字段（按条件显示的两份）合并选项 */
function aiFields(list, skip = []) {
  const out = new Map();
  for (const f of list || []) {
    if (!f || skip.includes(f.k) || !HBAiPlan.KINDS.includes(f.t)) continue;
    const g = { k: f.k, label: f.label, t: f.t, opts: f.opts, min: f.min, max: f.max, step: f.step }, had = out.get(f.k);
    if (had && Array.isArray(had.opts) && Array.isArray(g.opts)) { const seen = new Set(had.opts.map(o => o[0])); had.opts = [...had.opts, ...g.opts.filter(o => !seen.has(o[0]))]; }
    else if (!had) out.set(f.k, g);
  }
  return [...out.values()];
}
function aiCatalog() {
  const modules = Object.entries(TYPES).filter(([t, T]) => !T.container && !AI_SKIP_TYPES.has(t))
    .map(([t, T]) => ({ type: t, name: T.name, desc: T.desc || '', span: TYPE_LAY[t]?.span || 12, fields: aiFields(T.fields, AI_SKIP_FIELDS[t]) }));
  const look = aiFields(PAGE_FIELDS.flatMap(([, fs]) => fs).filter(f => AI_LOOK.includes(f.k)))
    .map(f => f.k === 'bgType' ? { ...f, opts: f.opts.filter(o => o[0] !== 'image') } : f.k === 'bgFx' ? { ...f, opts: f.opts.filter(o => o[0] !== 'video') } : f); // 图片、视频要用户自己的文件
  return { modules, look };
}
function aiDlg() {
  const want = el('textarea', { value: aiWant, rows: 3, maxLength: HBAiPlan.MAX_WANT, placeholder: i18n('比如：学习用的首页，大时钟、待办、到考试那天的倒计时，深色'),
    oninput: () => { aiWant = want.value; } });
  const ans = el('textarea', { value: aiAnswer, rows: 6, placeholder: i18n('把 AI 的回答整段粘到这里'), oninput: () => { aiAnswer = ans.value; } });
  const err = el('p', { className: 'hint ai-err', role: 'alert' });
  const copy = el('button', { type: 'button', className: 'b', textContent: i18n('复制提示词'), onclick: () => copyText(HBAiPlan.prompt(want.value, aiCatalog(), { lang: LANG === 'en' ? 'en' : 'zh' })) });
  const go = el('button', { type: 'button', className: 'primary', textContent: i18n('预览'), onclick: () => aiPreview(ans.value, err) });
  groupOverlay(i18n('用 AI 写布局'), el('div', { className: 'ai-dlg' },
    el('p', { className: 'ghint', textContent: i18n('Homebase 不连接任何 AI，也不上传你的数据。写下想要的样子，复制提示词，粘到你自己用的 AI 聊天里，再把它的回答粘回来。导入前会先列出会改变什么，导入后可以撤销。') }),
    el('label', { className: 'glabel' }, i18n('1. 想要什么样的首页'), want), el('div', { className: 'ai-copy' }, copy),
    el('label', { className: 'glabel' }, i18n('2. 粘贴 AI 的回答'), ans), err),
    el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), go));
  setTimeout(() => (aiWant ? ans : want).focus(), 30);
}
function aiNotes(notes) {
  const by = (w) => notes.filter(x => x.what === w), out = [];
  const types = [...new Set(by('unknown-type').map(x => x.type))];
  if (types.length) out.push(i18nf('去掉了不认识的模块：{0}', types.join(listSep())));
  if (by('too-many').length) out.push(i18nf('只用了前 {0} 个模块', HBAiPlan.MAX_MODULES));
  const bad = by('unknown-field').length + by('bad-value').length + by('bad-module').length + by('bad-look').length;
  if (bad) out.push(i18nf('去掉了 {0} 处不认识或不合格的设置', bad));
  const fixed = by('fixed-value').length;
  if (fixed) out.push(i18nf('{0} 个值超出范围，改成了最接近的', fixed));
  return out;
}
function aiPreview(text, err) {
  const say = (m) => { err.textContent = m; };
  const x = HBAiPlan.extract(text);
  if (!x.ok) return say(x.error === 'empty' ? i18n('先把 AI 的回答粘进来') : i18n('回答里找不到 JSON。请让 AI 只回复 JSON。'));
  const r = HBAiPlan.fromPlan(x.data, aiCatalog(), { page, root });
  if (!r.ok) return say(r.error === 'empty' ? i18n('回答里没有能用的模块') : i18n('这不是布局计划。请用「复制提示词」重新问一次。'));
  // AI 给的模块由 prepareImport 用默认值补齐（id、没写的设置、网格和卡片的样式），和「添加模块」得到的一样
  const d = { app: 'Homebase', kind: 'layout', tpl: 1, v: 4, meta: r.name ? { name: r.name } : {}, page: r.layout.page, root: r.layout.root };
  let prep;
  try { prep = prepareImport(d); } catch (e) { return say(e.message || String(e)); }
  const insp = HBTpl.inspect(d, tplCtx());
  importPreview(prep, insp, async () => { try { await commitImport(prep); aiAnswer = ''; } catch (e) { importFailed(e.message || String(e)); } },
    { title: i18n('用 AI 写布局'), extra: aiNotes(r.notes) });
}
/* 撤销上次导入：换回导入前的样子，同时把现在的样子存起来，再点一次就是「恢复刚才撤销的导入」（HB-036） */
async function undoImport() {
  const { importBackup: B, importUndoMeta: meta } = await chrome.storage.local.get(['importBackup', 'importUndoMeta']);
  if (!B?.layout?.root) return toast(i18n('没有可以撤销的导入'));
  const redo = !!meta?.redo;
  const now = { at: Date.now(), layout: copyOf(), bgImage, avatarImage, myTpl: clone(myTpl), myThemes: clone(myThemes), spaces: clone(spaces), shelf: clone(shelf) };
  try { await applyAll({ page: B.layout.page, root: B.layout.root, bgImage: B.bgImage || '', avatarImage: B.avatarImage || '', myTpl: Array.isArray(B.myTpl) ? B.myTpl : [],
    myThemes: Array.isArray(B.myThemes) ? HBTheme.cleanLibrary(B.myThemes, themeCtx()) : myThemes, spaces: HBSpaces.clean(B.spaces)?.spaces || spaces, shelf: B.shelf !== undefined ? HBShelf.clean(B.shelf).shelf : undefined },
    { importBackup: now, importUndoMeta: { at: now.at, redo: !redo } });
    importUndo = { at: now.at, redo: !redo }; renderSide();
    toast(redo ? i18n('已恢复刚才撤销的导入') : i18n('已撤销导入'), { t: redo ? i18n('撤销导入') : i18n('恢复导入'), run: undoImport }, 8000); }
  catch (err) { toast(i18n('撤销失败：') + (err.message || err)); }
}
/* 一次写入布局、图片、模板（extra 一起写），成功后才换掉页面上的状态；导入前的布局可以用「撤销」回来 */
let applyingAt = 0; // 正在写入的导入的 savedAt
async function applyAll(x, extra = {}) {
  if (saveT) flushSave();
  endThemePreview();
  const at = Date.now();
  const sp = x.spaces || spaces, before = lastSnap;
  const otherSpaces = sp.active !== shown || JSON.stringify(sp) !== JSON.stringify(spaces);
  applyingAt = at;
  await chrome.storage.local.set({ ...extra, layout: { v: 4, page: x.page, root: x.root, savedAt: at, space: sp.active }, bgImage: x.bgImage, avatarImage: x.avatarImage, myTpl: x.myTpl, myThemes: x.myThemes, spaces: sp, ...(x.shelf ? { shelf: x.shelf } : {}) });
  if (x.shelf) shelf = clone(x.shelf);
  spaces = clone(sp); spacesStored = true; shown = sp.active; selId = null; renderSpaceUI();
  if (otherSpaces) undoStack = [IMPORT_STEP]; else if (before) { undoStack.push(before); if (undoStack.length > 100) undoStack.shift(); }
  redoStack = []; extLocal = extSync = null;
  page = clone(x.page); root = clone(x.root); bgImage = x.bgImage; avatarImage = x.avatarImage; myTpl = clone(x.myTpl); myThemes = clone(x.myThemes);
  savedAt = at; lastSnap = snap(); selId = null;
  queueSync(); updateUndoBtns(); render(); renderSide();
}

/* 先播放淡出动画再隐藏 */
function hideAnim(n, ms = 170) {
  if (n.hidden || n.classList.contains('closing')) return;
  n.classList.add('closing');
  clearTimeout(n._hideT);
  n._hideT = setTimeout(() => { n.hidden = true; n.classList.remove('closing'); }, ms);
}
function showAnim(n) { clearTimeout(n._hideT); n.classList.remove('closing'); n.hidden = false; }
const closeModal = () => hideAnim($('#modal'));
/* 侧边面板切换内容时轻轻淡入 */
function swapSide() { const sb = $('#sideBody'); sb.classList.remove('swap'); void sb.offsetWidth; sb.classList.add('swap'); }

/* ================= 编辑模式开关 ================= */
function setEditing(on) {
  if (on && privacy.on) { toast(i18n('隐私模式下不能编辑'), { t: i18n('退出隐私模式'), run: () => setPrivacy(false) }); return; } // 编辑面板会露出内容
  if (!on) endThemePreview();
  if (!on && pvNarrow) { pvWidth = 0; pvNarrow = false; document.documentElement.classList.remove('pv-narrow'); document.documentElement.style.removeProperty('--pv-w'); setTimeout(checkNarrow, 50); }
  editing = on;
  if (!on) settleExternal();
  document.body.classList.toggle('editing', on);
  applySideMin();
  if (on) showAnim($('#side')); else hideAnim($('#side'), 220);
  setTimeout(fitBars, 320);
  if (!on) { selId = null; treeQ = ''; multi = []; }
  render(); renderSide();
  if (!on) setTimeout(checkDayNight, 0); // 编辑时到了切换时间：退出编辑后再换（HB-023）
  if (!on) setTimeout(checkAuto, 0); // 按时间切换空间：编辑时到点或改了规则，退出编辑后再换（HB-032）
  if (!on && spPullLater) { spPullLater = false; setTimeout(pullSpaces, 0); } // 编辑时同步来的当前空间的更新（HB-026）
}
$('#editBtn').onclick = () => setEditing(true);
$('#doneBtn').onclick = () => setEditing(false);
$('#undoBtn').onclick = undo;
$('#redoBtn').onclick = redo;
document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  const typing = e.target.matches?.('textarea, select, [contenteditable=true], [contenteditable=plaintext-only], input:not([type=range]):not([type=color]):not([type=checkbox]):not([type=file])');
  // 命令面板（HB-027）：⌘K / Ctrl+K。Mac 上文字框里的 Ctrl+K 是删到行尾，留给系统
  if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyK' && !imeBusy(e) && !(IS_MAC && e.ctrlKey && !e.metaKey && typing && !pal)) { e.preventDefault(); openPalette(); return; }
  if (pal) return; // 面板开着时其他快捷键不管
  if (grpDlg || !$('#modal').hidden) return; // 对话框开着时也不管：不然按退格会删掉后面选中的模块
  if (mod && e.shiftKey && !e.altKey && e.code === 'Period' && !imeBusy(e)) { e.preventDefault(); setPrivacy(!privacy.on); return; } // 隐私模式（HB-039）
  if (mod && !e.altKey && e.key.toLowerCase() === 'z' && editing && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y' && editing && !typing) { e.preventDefault(); redo(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && editing && !typing && multiOn()) { e.preventDefault(); batch('remove'); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && editing && !typing && selId && selId !== 'root') { e.preventDefault(); remove(selId); return; }
  // 复制 / 粘贴样式：⌥⌘C / ⌥⌘V（Windows、Linux 上 Ctrl+Alt+C / V）（HB-022）
  if (mod && e.altKey && editing && !typing && (e.code === 'KeyC' || e.code === 'KeyV')) {
    e.preventDefault();
    if (e.code === 'KeyC') { if (selId && !multiOn()) copyStyleOf(selId); } else pasteStyleTo(selId);
    return;
  }
  if (e.key === '/' && !mod && !typing && $('#modal').hidden) {
    const inp = $('.search input');
    if (inp) { e.preventDefault(); inp.focus(); inp.select(); }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || imeBusy(e)) return; // 输入法选词时的 Esc 是取消选词
  if (grpDlg) { closeGroupDlg(); return; }
  if (pal) { closePalette(); return; }
  if (menus.length) { closeMenus(0); return; }
  if (themePv) { endThemePreview(); toast(i18n('已取消预览，外观没有改')); return; }
  if ($('#modal').hidden && editing && endMulti()) return; // 先结束多选，再按一次才退出编辑（HB-022）
  if (!$('#modal').hidden) closeModal();
  else if (editing) setEditing(false);
});
// 编辑时点页面上的链接不跳转，只选中模块
$('#page').addEventListener('click', (e) => { if (editing && e.target.closest('a[href]')) e.preventDefault(); }, true);

/* ================= 命令面板（HB-027、HB-028） =================
   ⌘K / Ctrl+K 打开：搜命令、主页上的链接、书签和工作空间，输入的内容也可以直接搜索或打开网址。
   只用书签和主页自己的数据，不读浏览记录。打分、模糊匹配、去重和最近使用在 core/palette.js */
let pal = null; // { back, input, list, live, items, sel, token, prev, timer, armed, ms }
let palRecent = []; // 最近使用（HB-028）：只存在这台电脑上（palRecent），不同步、不进备份
chrome.storage.local.get('palRecent').then(({ palRecent: r }) => { palRecent = HBPalette.cleanRecent(r); }).catch(() => {});
function palUsed(entry) { palRecent = HBPalette.recentAdd(palRecent, entry); chrome.storage.local.set({ palRecent }).catch(() => {}); }
/* 恢复默认（当前空间）：先存一份「以前的版本」 */
function resetPage() {
  takeSnapshot('reset', true);
  page = clone(DEFAULT_PAGE); root = defaultTree(); selId = null;
  // 背景图所有空间共用：别的空间还在用就留着
  if (!Object.entries(spaces.data || {}).some(([id, L]) => id !== shown && L?.page?.bgType === 'image')) { bgImage = ''; chrome.storage.local.remove('bgImage'); }
  save(); render(); if (editing) renderSide();
}
/* 命令注册表（HB-028）：id 不变（最近使用按 id 记）；when 为 false 时不出现；danger 的要确认一次 */
function palCommands() {
  const en = window.HB_LANG === 'en';
  const L = [
    { id: 'edit', t: i18n('编辑主页'), k: 'edit customize settings 编辑 自定义 设置', i: 'pencil', when: !editing, run: () => setEditing(true) },
    { id: 'done', t: i18n('完成编辑'), k: 'done finish exit 退出编辑 保存', i: 'check', when: editing, run: () => setEditing(false) },
    { id: 'undo', t: i18n('撤销'), k: 'undo', i: 'undo', when: editing && undoStack.length > 0, run: undo },
    { id: 'redo', t: i18n('重做'), k: 'redo', i: 'redo', when: editing && redoStack.length > 0, run: redo },
    { id: 'new-space', t: i18n('新建工作空间'), k: 'new space workspace 空间', i: 'plus', when: HBSpaces.live(spaces).length < HBSpaces.MAX_SPACES, run: () => createSpace(false) },
    { id: 'dup-space', t: i18n('复制当前空间'), k: 'duplicate copy space workspace 空间', i: 'copy', when: HBSpaces.live(spaces).length < HBSpaces.MAX_SPACES, run: () => createSpace(true) },
    { id: 'mode-dark', t: i18n('配色：深色'), k: 'dark theme night 暗色 夜间 主题', i: 'palette', when: page.mode !== 'dark', run: () => palMode('dark') },
    { id: 'mode-light', t: i18n('配色：浅色'), k: 'light theme day 亮色 白天 主题', i: 'sun', when: page.mode !== 'light', run: () => palMode('light') },
    { id: 'mode-auto', t: i18n('配色：跟随系统'), k: 'auto system theme 自动 主题', i: 'palette', when: page.mode !== 'auto', run: () => palMode('auto') },
    { id: 'mode-tint', t: i18n('配色：主题色'), k: 'tint accent theme color 主题', i: 'palette', when: page.mode !== 'tint', run: () => palMode('tint') },
    { id: 'sync', t: i18n('同步设置'), k: 'sync account chrome 账号', i: 'spaces', run: openSyncPanel },
    { id: 'snapshots', t: i18n('以前的版本'), k: 'history versions snapshot restore backup 恢复 历史 版本', i: 'clock', run: openSnapshots },
    { id: 'export', t: i18n('导出配置'), k: 'export backup save file 备份 导出', i: 'download', run: exportCfg },
    { id: 'privacy', t: privacy.on ? i18n('退出隐私模式') : i18n('进入隐私模式'), k: 'privacy demo presentation screen share hide 隐私 演示 录屏 隐藏', i: 'eyeoff', run: () => setPrivacy(!privacy.on) },
    { id: 'catalog', t: i18n('模板目录…'), k: 'catalog gallery templates themes recipes 模板 目录 主题 配方', i: 'grid', run: catalogDlg },
    { id: 'version', t: i18n('存为命名版本…'), k: 'version snapshot history save name restore 版本 快照 历史 命名 恢复', i: 'archive', run: saveVersionCmd },
    { id: 'shot', t: i18n('分享截图…'), k: 'screenshot image png picture share 截图 图片 分享', i: 'download', run: shotDlg },
    { id: 'share', t: i18n('分享布局…'), k: 'share layout template export 分享 布局 模板 导出', i: 'download', run: shareDlg },
    { id: 'import', t: i18n('导入配置…'), k: 'import restore backup file 备份 导入', i: 'paste', run: importCfg },
    { id: 'ai-layout', t: i18n('用 AI 写布局…'), k: 'ai layout prompt chatgpt claude gemini generate 生成 布局 提示词', i: 'paste', run: aiDlg },
    // 语言名称用那种语言自己写，不翻译
    { id: 'lang', t: en ? '界面语言：中文' : 'Interface language: English', k: 'language lang english chinese 语言 英文 中文', i: 'globe', run: () => { page.lang = en ? 'zh' : 'en'; save(); switchLang(page.lang); } },
    { id: 'reset', t: i18n('恢复默认（当前空间）'), k: 'reset default factory 重置 默认', i: 'reset', danger: true, run: () => { resetPage(); toast(i18n('已恢复默认。原来的布局存在「以前的版本」里'), { t: i18n('查看'), run: openSnapshots }, 8000); } },
    { id: 'clear-recent', t: i18n('清除命令面板的最近使用'), k: 'clear recent history 清除 最近 记录', i: 'x', danger: true, when: palRecent.length > 0, run: () => { palRecent = []; chrome.storage.local.remove('palRecent'); toast(i18n('已清除命令面板的最近使用')); } },
  ];
  // 继续工作（HB-033）：保存这个窗口；当前空间保存的会话
  L.push({ id: 'save-session', t: i18n('把这个窗口存成会话'), k: 'save session window tabs 会话 保存 窗口 标签页', i: 'shelf', run: saveWindowSession });
  if (!HBPrivacy.hides('history', privacy)) for (const s of HBShelf.sessionsFor(shelf, shown)) L.push({ id: 'ses-' + s.id, t: i18nf('打开会话「{0}」', s.name || i18n('未命名会话')), k: 'session open 会话 ' + s.links.map(l => (l.title || '') + ' ' + HBLinks.hostOf(l.url)).join(' '), i: 'shelf', run: () => openSession(s) });
  // 入口组（HB-031）：当前空间里所有来源是「快捷方式」的网站图标里的组，选了先弹出打开前的确认
  if (!HBPrivacy.hides('links', privacy)) walk(root, n => { if (n.type === 'shortcuts' && (n.source || 'list') === 'list' && Array.isArray(n.groups)) for (const g of n.groups) L.push({ id: 'grp-' + g.id, t: i18nf('打开入口组「{0}」', g.title || i18n('入口组')), k: 'group open tabs 入口组 批量 ' + g.links.map(l => (l.title || '') + ' ' + HBLinks.hostOf(l.url)).join(' '), i: 'grid', run: () => openGroup(g) }); });
  return L.filter(c => c.when !== false).map(c => ({ ...c, title: c.t, url: '', keys: c.k, rk: HBPalette.recentKey.cmd(c.id) }));
}
function palMode(m) { page.mode = m; save(); applyPage(); if (editing) renderSide(); }
function palEngine() {
  let s = null;
  (function w(n) { if (s || !n) return; if (n.type === 'search') s = n; (n.kids || []).forEach(w); })(root);
  const key = s && ENGINES[s.engine] && (s.engine !== 'custom' || (s.custom || '').includes('%s')) ? s.engine : 'google';
  return { name: ENGINES[key][0], tpl: key === 'custom' ? s.custom : ENGINES[key][1], hist: !!s?.history };
}
function openPalette() {
  if (pal) { closePalette(); return; }
  if (!$('#modal').hidden) return;
  closeMenus(0);
  const input = el('input', { type: 'text', className: 'pal-in', placeholder: i18n('搜索链接、书签、工作空间和命令，或输入网址'), autocomplete: 'off', spellcheck: false, role: 'combobox', ariaLabel: i18n('命令面板'), ariaExpanded: 'true', ariaAutoComplete: 'list' });
  input.setAttribute('aria-controls', 'palList');
  const list = el('div', { id: 'palList', className: 'pal-list', role: 'listbox', ariaLabel: i18n('结果') });
  const live = el('div', { className: 'sr-only', role: 'status', ariaLive: 'polite' }); // 读屏软件：要确认时读出来
  const keys = IS_MAC ? '⌘' : 'Ctrl+';
  const box = el('div', { className: 'pal', role: 'dialog', ariaModal: 'true', ariaLabel: i18n('命令面板') }, input, list, live,
    el('div', { className: 'pal-foot' }, i18nf('↑↓ 选择 · Enter 打开 · {0}Enter 在新标签页打开 · Esc 关闭', keys)));
  const back = el('div', { className: 'pal-back', onmousedown: (e) => { if (e.target === back) { e.preventDefault(); closePalette(); } } }, box);
  pal = { back, input, list, live, items: [], sel: -1, token: 0, prev: document.activeElement, timer: 0, armed: null, ms: 0, bm: null };
  // 书签：打开时读一次整棵树，之后在这里排序（Chrome 自己的书签搜索只认连着的字，模糊匹配要自己做）
  const me = pal;
  pal.bmLoad = (BM?.getTree ? BM.getTree() : Promise.resolve([])).then(t => {
    const out = []; (function w(n) { if (n.url) out.push({ id: n.id, title: n.title, url: n.url }); (n.children || []).forEach(w); })({ children: t });
    me.bm = out;
  }).catch(() => { me.bm = []; });
  input.addEventListener('input', () => { clearTimeout(pal.timer); pal.timer = setTimeout(palRender, 60); });
  input.addEventListener('keydown', palKey);
  document.body.append(back);
  input.focus();
  palRender();
}
function closePalette() {
  if (!pal) return;
  const { back, prev, timer } = pal; clearTimeout(timer); pal = null;
  back.remove();
  if (prev && prev.isConnected && prev !== document.body) prev.focus?.({ preventScroll: true });
}
function palKey(e) {
  if (imeBusy(e)) return; // 输入法正在选词：方向键和回车留给输入法
  const n = pal.items.length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palMark(HBPalette.step(pal.sel, n, e.key === 'ArrowDown' ? 1 : -1)); }
  else if (e.key === 'Home' && n && e.ctrlKey) { e.preventDefault(); palMark(0); }
  else if (e.key === 'End' && n && e.ctrlKey) { e.preventDefault(); palMark(n - 1); }
  else if (e.key === 'Enter') { e.preventDefault(); const it = pal.items[pal.sel >= 0 ? pal.sel : 0]; if (it) palFire(it, e.metaKey || e.ctrlKey); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  else if (e.key === 'Tab') e.preventDefault(); // 焦点留在面板里
}
function palMark(i) {
  if (pal.armed && pal.armed !== pal.items[i]) palDisarm(); // 换了一项：取消确认
  pal.sel = i;
  pal.items.forEach((it, k) => { it.node.classList.toggle('on', k === i); it.node.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
  const it = pal.items[i];
  if (it) { pal.input.setAttribute('aria-activedescendant', it.node.id); it.node.scrollIntoView({ block: 'nearest' }); }
  else pal.input.removeAttribute('aria-activedescendant');
}
/* 危险命令（HB-028）：第一次只提示「再按一次确认」，同一项再按一次才执行 */
function palFire(it, newTab) {
  if (it.danger && pal.armed !== it) {
    palDisarm(); pal.armed = it;
    it.node.classList.add('armed'); it.sub.textContent = i18n('再按一次 Enter 确认（或再点一次）');
    pal.live.textContent = i18nf('「{0}」：再按一次 Enter 确认', it.title);
    return;
  }
  it.act(newTab);
}
function palDisarm() {
  const a = pal?.armed; if (!a) return;
  pal.armed = null; a.node.classList.remove('armed'); a.sub.textContent = a.subText; pal.live.textContent = '';
}
function palGo(url, newTab) {
  closePalette();
  if (saveT) flushSave(); // 只在真有改动时保存：不然打开一个网址也会让这台电脑的布局显得最新，盖掉别的电脑的
  openUrl(url, newTab ? 'new' : page.linkTarget);
}
async function palRender() {
  if (!pal) return;
  const t0 = performance.now();
  const v = pal.input.value.trim(), my = ++pal.token, rec = palRecent;
  const cmds = palCommands();
  const live = HBSpaces.live(spaces).map(e => ({ id: e.id, name: spaceName(e) }));
  const hideL = HBPrivacy.hides('links', privacy); // 隐私模式：不列主页上的网站、书签、最近打开的网址
  const allLinks = hideL ? [] : HBPalette.homeLinks(root);
  const S = { v, cmds: [], recent: [], links: [], bms: hideL ? [] : null, sp: [] };
  if (v) {
    S.cmds = HBPalette.rank(cmds, v, 5, rec);
    S.links = HBPalette.rank(allLinks, v, 6, rec);
    S.sp = HBPalette.spaces(live, v, 6, rec);
  } else {
    // 没输入：最近使用（还在的）、主页上的链接、工作空间、常用命令；最近使用里有的不重复列
    const byK = new Map([...cmds.map(c => [c.rk, { kind: 'cmd', x: c }]), ...live.map(x => [HBPalette.recentKey.space(x.id), { kind: 'space', x }])]);
    for (const r of rec) {
      if (S.recent.length >= 5) break;
      if (r.k[0] === 'u') { if (!hideL) S.recent.push({ kind: 'url', x: { title: r.title, url: r.url, rk: r.k } }); }
      else if (byK.has(r.k)) S.recent.push(byK.get(r.k));
    }
    const used = new Set(S.recent.map(r => r.x.rk || HBPalette.recentKey.space(r.x.id)));
    S.links = allLinks.filter(l => !used.has(l.rk)).slice(0, 8);
    S.sp = live.length > 1 ? live.filter(x => !used.has(HBPalette.recentKey.space(x.id))).slice(0, 6) : [];
    S.cmds = cmds.filter(c => !used.has(c.rk)).slice(0, 4);
  }
  palDraw(S);
  pal.ms = performance.now() - t0;
  if (!v || hideL) return;
  if (!pal.bm) await pal.bmLoad;
  if (!pal || my !== pal.token) return;
  S.bms = HBPalette.bookmarks(pal.bm, v, 8, allLinks, rec);
  palDraw(S, true);
  pal.ms = performance.now() - t0; // 从开始找到书签结果画出来（测量用，HB-028）
}
function palDraw(S, keepSel) {
  const { v } = S, rows = [], items = [];
  const was = keepSel && pal.items[pal.sel] ? pal.items[pal.sel].key : null;
  pal.armed = null; pal.live.textContent = '';
  const row = (icon, text, sub, act, extra = {}) => {
    const it = { act, title: text, subText: sub || '', key: extra.key || 'i' + items.length, danger: !!extra.danger };
    it.sub = el('span', { className: 'sg-sub', textContent: sub || '' });
    it.node = el('div', { className: 'sg' + (it.danger ? ' danger' : ''), id: 'pal-o' + items.length, role: 'option', ariaSelected: 'false',
      onmousedown: (e) => e.preventDefault(), onclick: (e) => palFire(it, e.metaKey || e.ctrlKey),
      onmousemove: () => { const k = items.indexOf(it); if (pal && pal.sel !== k) palMark(k); } },
      el('span', { className: 'sg-i' }, icon),
      el('span', { className: 'sg-t' }, el('span', { className: 'sg-main', textContent: text }), it.sub));
    items.push(it); rows.push(it.node);
  };
  const head = (t) => rows.push(el('div', { className: 'sg-head', role: 'presentation', textContent: t }));
  const linkRow = (l, from) => row(smallIcon(l.url, l.title), l.title || prettyUrl(l.url), prettyUrl(l.url), (nt) => { palUsed({ k: HBPalette.recentKey.url(l.url), title: l.title, url: l.url }); palGo(l.url, nt); }, { key: from + l.url });
  const cmdRow = (c) => row(icoEl(c.i), c.title, c.danger ? i18n('需要确认') : '', () => { palUsed({ k: c.rk }); closePalette(); c.run(); }, { key: 'c' + c.id, danger: c.danger });
  const spaceRow = (x) => row(icoEl('spaces'), x.name, x.id === shown ? i18n('当前空间') : i18n('换到这个空间'), () => { palUsed({ k: HBPalette.recentKey.space(x.id) }); closePalette(); if (x.id !== shown) goSpace(x.id); }, { key: 's' + x.id });
  if (v) {
    const u = HBPalette.toUrl(v);
    if (u) row(icoEl('globe'), v, i18n('打开网址'), (nt) => palGo(u, nt), { key: 'go' });
    const eng = palEngine();
    row(icoEl('search'), v, i18nf('用 {0} 搜索', eng.name), (nt) => {
      const url = eng.tpl.replace('%s', encodeURIComponent(v));
      if (eng.hist) addHist(v).finally(() => palGo(url, nt)); else palGo(url, nt);
    }, { key: 'web' });
  }
  if (S.recent.length) {
    head(i18n('最近使用'));
    S.recent.forEach(r => r.kind === 'url' ? linkRow(r.x, 'r') : r.kind === 'cmd' ? cmdRow(r.x) : spaceRow(r.x));
  }
  if (v && S.cmds.length) { head(i18n('命令')); S.cmds.forEach(cmdRow); }
  if (S.links.length) { head(i18n('主页上的链接')); S.links.forEach(l => linkRow(l, 'l')); }
  if (S.bms?.length) { head(i18n('书签')); S.bms.forEach(b => linkRow(b, 'b')); }
  if (S.sp.length) { head(i18n('工作空间')); S.sp.forEach(spaceRow); }
  if (!v && S.cmds.length) { head(i18n('命令')); S.cmds.forEach(cmdRow); }
  if (!items.length) rows.push(el('div', { className: 'pal-empty', role: 'presentation', textContent: v ? i18n('没有找到') : i18n('主页上还没有链接。输入文字搜索书签，或输入网址。') }));
  if (v && S.bms === null) rows.push(el('div', { className: 'pal-empty pal-wait', role: 'presentation', textContent: i18n('正在搜索书签…') }));
  pal.items = items;
  pal.list.replaceChildren(...rows);
  // 书签结果晚到时，选中的那一项不跳走
  const keep = was ? items.findIndex(it => it.key === was) : -1;
  pal.sel = -1;
  palMark(keep >= 0 ? keep : items.length ? 0 : -1);
}

/* ================= 链接打开方式 ================= */
function openUrl(url, where) {
  if (where === 'new') {
    if (chrome.tabs?.create) chrome.tabs.create({ url, active: true });
    else window.open(url, '_blank', 'noopener');
  } else if (!/^https?:/i.test(url) && chrome.tabs?.update) chrome.tabs.update({ url }); // chrome:// 这类页面不能用 location 打开
  else location.href = url;
}
// 捕获阶段处理：书签菜单、应用面板会阻止冒泡
window.addEventListener('click', (e) => {
  if (e.defaultPrevented || editing || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href]');
  if (!a || a.closest('#side, #modal') || (a.getAttribute('href') || '').startsWith('#')) return;
  const url = a.href;
  if (!/^(https?|chrome|file|ftp):/i.test(url)) return;
  e.preventDefault();
  if (typeof closeMenus === 'function' && menus.length) closeMenus(0);
  openUrl(url, page.linkTarget);
}, true);


/* ================= 右击菜单 ================= */
const copyText = async (s) => { try { await navigator.clipboard.writeText(s); toast(i18n('已复制')); } catch (_) { toast(i18n('复制失败')); } };
const canSelect = (n) => n.lay.us === 'on' || (n.lay.us !== 'off' && !page.nosel);
/* 每种模块自己的菜单项：返回 [{t, i, run, on, dis, danger}]，'-' 是分隔线 */
const CTX = {
  clock: (b) => [
    ...[['digital', i18n('数字')], ['lcd', i18n('数码管')], ['analog', i18n('指针')]].map(([k, t]) => ({ t, radio: true, on: (b.face || 'digital') === k, run: () => { b.face = k; commit(); } })),
    '-',
    { t: i18n('24 小时制'), on: !!b.hour24, run: () => { b.hour24 = !b.hour24; commit(); } },
    { t: i18n('显示秒'), on: !!b.seconds, run: () => { b.seconds = !b.seconds; commit(); } },
    { t: i18n('显示日期'), on: !!b.showDate, run: () => { b.showDate = !b.showDate; commit(); } },
  ],
  quote: (b, e) => [
    { t: i18n('换一句'), i: 'reset', run: () => { quoteIdx[b.id] = (quoteIdx[b.id] || 0) + 1; renderSoon(); } },
    { t: i18n('复制这句'), i: 'copy', run: () => { const f = e.target.closest('.quote'); copyText([f?.querySelector('blockquote')?.textContent, f?.querySelector('figcaption')?.textContent].filter(Boolean).join(' ')); } },
  ],
  note: (b) => [{ t: i18n('复制全部文字'), i: 'copy', dis: !b.text, run: () => copyText(b.text || '') }],
  text: (b) => [{ t: i18n('复制文字'), i: 'copy', dis: !b.text, run: () => copyText(b.text || '') }],
  todo: (b) => {
    const it = b.items || [], done = it.filter(x => x.done).length;
    return [
      { t: i18n('复制清单'), i: 'copy', dis: !it.length, run: () => copyText(it.map(x => (x.done ? '☑ ' : '☐ ') + x.text).join('\n')) },
      { t: i18nf('清除已完成（{0}）', done), i: 'check', dis: !done, run: () => { b.items = it.filter(x => !x.done); commit(); } },
    ];
  },
  focus: (b) => {
    const f = b.focus && b.focus.date === todayKey() && b.focus.text ? b.focus : null;
    return [
      { t: f?.done ? i18n('标为未完成') : i18n('标为完成'), i: 'check', dis: !f, run: () => { f.done = !f.done; commit(); } },
      { t: i18n('清除今天的专注'), i: 'x', dis: !f, run: () => { b.focus = null; commit(); } },
    ];
  },
  weather: (b) => [{ t: i18n('刷新天气'), i: 'reset', dis: !(b.city || '').trim(), run: async () => {
    const k = wxKey(b); delete wxMem[k];
    const st = (await chrome.storage.local.get('wxCache')).wxCache; if (st?.[k]) { delete st[k]; await chrome.storage.local.set({ wxCache: st }); }
    renderSoon();
  } }],
  rss: (b) => [{ t: i18n('立即刷新'), i: 'reset', dis: !feedList(b).length, run: async () => {
    rssStore = rssStore || (await chrome.storage.local.get('rssCache')).rssCache || {};
    for (const u of feedList(b)) delete rssStore[u];
    await chrome.storage.local.set({ rssCache: rssStore }); renderSoon();
  } }],
  calendar: (b) => [
    { t: i18n('上个月'), i: 'chevl', run: () => { calShift[b.id] = (calShift[b.id] || 0) - 1; renderSoon(); } },
    { t: i18n('下个月'), i: 'chevr', run: () => { calShift[b.id] = (calShift[b.id] || 0) + 1; renderSoon(); } },
    { t: i18n('回到今天'), i: 'calmod', dis: !calShift[b.id], run: () => { calShift[b.id] = 0; renderSoon(); } },
  ],
  tabs: (n) => {
    const ps = tabPages(n), cur = tabActive(n);
    return [
      ...ps.map((p, i) => ({ t: nodeName(p), radio: true, on: i === cur, run: () => setTab(n, i) })),
      '-',
      { t: i18n('添加一页'), i: 'plus', run: () => { if (lockStop('into', n.id)) return; n.kids.push(pageBox(i18nf('页面 {0}', n.kids.length + 1))); tabState[n.id] = n.kids[n.kids.length - 1].id; try { localStorage.setItem('hbTabs', JSON.stringify(tabState)); } catch (_) {} commit(); } },
    ];
  },
};

function ctxLink(a, e) {
  const url = a.href, tile = a.closest('.tile[data-id]'), src = tile?._src, l = tile?._l;
  const items = [
    { t: i18n('在新标签页打开'), i: 'arrowup', run: () => openUrl(url, 'new') },
    { t: i18n('在当前标签页打开'), i: 'link', run: () => openUrl(url, 'same') },
    { t: i18n('复制链接'), i: 'copy', run: () => copyText(url) },
  ];
  if (src && l && !src.readOnly) items.push('-',
    { t: i18n('修改网站…'), i: 'pencil', run: () => openTileModal(i18n('修改网站'), l.title, l.url, (t, u, x) => src.update(l.id, t, u, x), src.meta ? (l.meta || {}) : null) },
    { t: i18n('删除这个网站'), i: 'trash', danger: true, run: async () => { await src.remove(l.id); if (src.meta) toast(i18n('已删除')); } });
  return items;
}

function nodeCtx(n) {
  const L = locate(n.id), items = [];
  if (n.id === 'root') return [
    { t: editing ? i18n('页面设置') : i18n('编辑主页'), i: 'sliders', run: () => { if (!editing) setEditing(true); selId = null; tab = 'page'; renderSide(); } },
    { t: i18n('页面文字可以选中'), on: !page.nosel, run: () => { page.nosel = !page.nosel; applyPage(); save(); if (editing) renderSide(); } },
    '-',
    { t: i18n('背景右击改用浏览器菜单'), i: 'reset', run: () => { page.bgMenu = 'browser'; save(); if (editing) renderSide(); toast(i18n('可在「页面 › 其他 › 背景右击」里改回')); } },
  ];
  items.push({ t: editing ? i18n('选中并编辑') : i18n('编辑这个模块'), i: 'sliders', run: () => { if (!editing) setEditing(true); select(n.id); } });
  items.push({ t: i18n('可以选中文字'), on: canSelect(n), run: () => { n.lay.us = canSelect(n) ? 'off' : 'on'; commit(); } });
  items.push('-',
    { t: i18n('复制一份'), i: 'copy', run: () => { dup(n.id); toast(i18n('已复制一份')); } },
    { t: i18n('存为我的模板'), i: 'star', run: () => saveTpl(n) },
    { t: i18n('导出为文件'), i: 'download', run: () => exportNode(n) });
  if (editing && L?.p) items.push('-',
    { t: i18n('上移'), i: 'arrowup', dis: L.i === 0, run: () => moveBy(n.id, -1) },
    { t: i18n('下移'), i: 'arrowdown', dis: L.i === L.p.kids.length - 1, run: () => moveBy(n.id, 1) },
    { t: i18n('放进新容器'), i: 'wrap', run: () => wrapInBox(n.id) },
    ...(n.type === 'box' && !n.role ? [{ t: i18n('拆开容器'), i: 'unwrap', run: () => unwrap(n.id) }] : []));
  items.push('-',
    { t: i18n('右击改用浏览器菜单'), i: 'reset', run: () => { n.lay.ctx = 'off'; commit(); toast(i18n('可在这个模块的「外观 › 右击菜单」里改回')); } },
    { t: i18n('隐藏'), i: 'eyeoff', run: () => { n.lay.hide = true; commit(); toast(i18n('已隐藏，可在「编辑 › 结构」里点眼睛重新显示'), { t: i18n('撤销'), run: undo }); } });
  if (!n.role) items.push({ t: i18n('删除'), i: 'trash', danger: true, run: () => { remove(n.id); toast(i18n('已删除'), { t: i18n('撤销'), run: undo }); } });
  return items;
}

function showCtx(groups, x, y) {
  closeMenus(0); closeApps?.();
  const m = el('div', { className: 'bm-menu ctx', role: 'menu', onclick: (e) => e.stopPropagation(), oncontextmenu: (e) => e.preventDefault() });
  const flat = [];
  for (const g of groups.filter(g => g && g.items.length)) {
    if (flat.length) flat.push('-');
    if (g.title) flat.push({ head: g.title });
    flat.push(...g.items);
  }
  for (const it of flat) {
    if (it === '-') { if (m.lastChild?.classList.contains('ctx-i')) m.append(el('div', { className: 'ctx-sep' })); continue; }
    if (it.head) { m.append(el('div', { className: 'ctx-h', textContent: it.head })); continue; }
    const mark = it.on !== undefined ? (it.on ? (it.radio ? '<span class="ctx-dot"></span>' : ico('check')) : '') : (it.i ? ico(it.i) : '');
    m.append(el('button', { className: 'bm-item ctx-i' + (it.danger ? ' danger' : '') + (it.dis ? ' dis' : ''), role: 'menuitem', disabled: !!it.dis,
      onclick: (e) => { e.stopPropagation(); closeMenus(0); it.run(); } },
      el('span', { className: 'ctx-ic' + (it.on ? ' on' : ''), innerHTML: mark }), el('span', { className: 't', textContent: it.t })));
  }
  while (m.lastChild?.classList.contains('ctx-sep')) m.lastChild.remove();
  m.style.visibility = 'hidden';
  document.body.append(m);
  const r = m.getBoundingClientRect();
  const left = x + r.width > innerWidth - 8 ? Math.max(8, x - r.width) : x;
  const top = y + r.height > innerHeight - 8 ? Math.max(8, innerHeight - r.height - 8) : y;
  Object.assign(m.style, { left: left + 'px', top: top + 'px', visibility: '' });
  m.style.transformOrigin = `${x - left}px ${y - top}px`;
  menus[0] = { el: m, nodeId: 'ctx' };
}

document.addEventListener('contextmenu', (e) => {
  if (page.ctxMenu === false || e.shiftKey) return; // 按住 Shift 右击：浏览器自己的菜单
  const t = e.target;
  if (!t.closest || t.closest('#side, #modal, .bm-menu, .apps, .suggest')) return;
  if (t.closest('input, textarea, select, [contenteditable=true], [contenteditable=plaintext-only]')) return;
  const sel = getSelection();
  if (sel && !sel.isCollapsed && String(sel).trim() && sel.containsNode(t, true)) return; // 选中了文字：留给浏览器（复制、查词）
  const w = t.closest('.node[data-id]');
  const n = w ? locate(w.dataset.id)?.n : root;
  if (!n) return;
  // 离得最近的明确设置说了算；没有设置时：背景看页面设置，容器空白处只在编辑时用模块菜单，其余模块都用
  const pick = t.closest('.node[data-ctx]')?.dataset.ctx;
  const use = pick ? pick === 'on' : n.id === 'root' ? page.bgMenu === 'page' : n.type === 'box' && !t.closest('a[href]') ? editing : true;
  if (!use) return;
  e.preventDefault();
  if (editing && n.id !== 'root' && selId !== n.id) select(n.id);
  const groups = [];
  const a = t.closest('a[href]');
  if (a && /^(https?|chrome|file|ftp):/i.test(a.href)) groups.push({ title: a.closest('.tile')?.title || a.title?.split('\n')[0] || prettyUrl(a.href), items: ctxLink(a, e) });
  const own = n.id !== 'root' && CTX[n.type] ? CTX[n.type](n, e) : [];
  if (n.type === 'shortcuts' && !a) {
    const any = w.querySelector('.tile[data-id]')?._src;
    if (any && !any.readOnly) own.push({ t: i18n('添加网站…'), i: 'plus', run: () => openTileModal(i18n('添加网站'), '', '', (tt, u) => any.add(tt, u)) });
  }
  groups.push({ title: nodeName(n), items: [...own, ...(own.length ? ['-'] : []), ...nodeCtx(n)] });
  if (n.id === 'root' && HBSpaces.live(spaces).length > 1) groups.push({ title: i18n('工作空间'), items: spaceItems() });
  if (n.id === 'root') groups.push({ items: [{ t: i18nf('命令面板（{0}）', IS_MAC ? '⌘K' : 'Ctrl+K'), i: 'search', run: openPalette }] });
  showCtx(groups, e.clientX, e.clientY);
});
addEventListener('scroll', () => { if (menus[0]?.nodeId === 'ctx') closeMenus(0); }, true);

/* 快捷键提示按系统写（HB-014）：Mac 上 ⌘Z / ⇧⌘Z，其他系统 Ctrl+Z / Ctrl+Y（两种按法在所有系统上都能用） */
const IS_MAC = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform || '');
const KEYS = IS_MAC ? { undo: '⌘Z', redo: '⇧⌘Z', copyStyle: '⌥⌘C', pasteStyle: '⌥⌘V', privacy: '⇧⌘.' } : { undo: 'Ctrl+Z', redo: 'Ctrl+Y', copyStyle: 'Ctrl+Alt+C', pasteStyle: 'Ctrl+Alt+V', privacy: 'Ctrl+Shift+.' };
$('#undoBtn').title = i18nf('撤销（{0}）', KEYS.undo);
$('#redoBtn').title = i18nf('重做（{0}）', KEYS.redo);
/* 输入法正在选词时的按键（中文、日文输入时按回车是确认候选词，不是提交） */
const imeBusy = (e) => e.isComposing || e.keyCode === 229;

/* ================= 安全模式和以前的版本（HB-012） =================
   安全模式：地址带 ?safe（工具栏弹窗里「安全模式打开」），或者连续两次启动没完成（页面崩溃、卡死）时自动进入。
   这时不套用自定义 CSS、不隐藏编辑按钮，顶上有提示条：可以停用自定义 CSS（保留内容）、恢复以前的版本、退出安全模式。
   启动计数存在 localStorage.hbBootFail：开始启动时 +1，画完第一屏清零；启动中途关掉标签页不算失败 */
let bootFail = 0;
try { bootFail = +localStorage.getItem('hbBootFail') || 0; localStorage.setItem('hbBootFail', String(bootFail + 1)); } catch (_) {}
const SAFE_ASKED = /[?&]safe\b/.test(location.search);
const SAFE = SAFE_ASKED || bootFail >= 2;
addEventListener('pagehide', () => { if (!booted) try { localStorage.setItem('hbBootFail', String(bootFail)); } catch (_) {} });
function bootDone() {
  try { localStorage.setItem('hbBootFail', '0'); } catch (_) {}
  if (SAFE) safeBar();
  takeSnapshot('open');
}
/* 启动时出了没有预料到的错：显示原因和恢复入口，不保存任何东西 */
function bootFailed(err) {
  console.error('Homebase: 启动失败', err);
  safeBar(i18nf('主页没能正常加载：{0}', (err && err.message) || String(err)));
}
function safeBar(msg) {
  $('#safeBar')?.remove();
  const btns = [];
  if (booted && page.css && !page.cssOff) btns.push(el('button', { textContent: i18n('停用自定义 CSS'), onclick: () => { page.cssOff = true; flushSave(); safeBar(msg); toast(i18n('已停用自定义 CSS，内容还在，可以在「页面 → 自定义 CSS」里修改或重新启用')); } }));
  if (booted) btns.push(el('button', { textContent: i18n('以前的版本'), onclick: openSnapshots }));
  btns.push(SAFE ? el('button', { textContent: i18n('退出安全模式'), onclick: () => { location.href = location.pathname; } })
    : el('button', { textContent: i18n('用安全模式打开'), onclick: () => { location.href = location.pathname + '?safe'; } }));
  const text = msg || (SAFE_ASKED ? i18n('安全模式：自定义 CSS 没有生效。') : i18n('上次打开主页时没能完成加载，这次用安全模式打开：自定义 CSS 没有生效。'));
  document.body.append(el('div', { id: 'safeBar', role: 'alert' }, el('span', { textContent: text }), ...btns));
}
function openSnapshots() { if (!editing) setEditing(true); selId = null; tab = 'more'; renderSide(); setTimeout(() => $('#snapList')?.scrollIntoView({ block: 'center' }), 50); }

/* 存一份当前布局的快照。withBg：同时存背景图（只有「恢复默认」会删背景图）；name：命名的版本（HB-041）
   返回 'ok' | 'same'（不需要存）| 'full'（命名的版本满了）| 'error' | 'no'（还没启动） */
async function takeSnapshot(reason, withBg, name) {
  if (!booted || !root) return 'no';
  // 打开主页时的快照：30 分钟内存过就不再读存储（快照可能有几百 KB）
  let last = 0; try { last = +localStorage.getItem('hbSnapAt') || 0; } catch (_) {}
  if (reason === 'open' && Date.now() - last < HBBackup.SNAP_GAP) return 'same';
  const entry = { at: Date.now(), reason, space: shown, layout: { v: 4, page: clone(page), root: clone(root) } };
  if (name) entry.name = name;
  if (withBg && HBBackup.isImageData(bgImage)) entry.bgImage = bgImage;
  try {
    const { layoutSnapshots: old } = await chrome.storage.local.get('layoutSnapshots');
    const next = HBBackup.addSnapshot(old, entry);
    if (reason === 'open') try { localStorage.setItem('hbSnapAt', String(Date.now())); } catch (_) {}
    if (!next) return name && HBBackup.namedCount(old) >= HBBackup.NAMED_MAX ? 'full' : 'same';
    await chrome.storage.local.set({ layoutSnapshots: next });
    return 'ok';
  } catch (err) { console.warn('Homebase: 保存快照失败', err); return 'error'; }
}
const SNAP_REASON = { open: '打开主页时', preset: '套用模板之前', theme: '换主题之前', recipe: '套用主页配方之前', reset: '恢复默认之前', restore: '恢复以前的版本之前', import: '导入之前', named: '命名的版本',
  'c-tab': '另一个标签页同时改的那一份', 'c-sync': '两台电脑都改了时，没用上的那一份', 'c-swap': '换成另一份之前' };
const snapWhen = (s) => new Date(s.at).toLocaleString(window.HB_LANG === 'en' ? 'en' : 'zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const snapLabel = (s) => s.name ? i18nf('「{0}」', s.name) : snapWhen(s) + ' ' + i18n(SNAP_REASON[s.reason] || s.reason);
async function snapStore(fn) {
  const { layoutSnapshots: L } = await chrome.storage.local.get('layoutSnapshots');
  const next = fn(L);
  if (next) await chrome.storage.local.set({ layoutSnapshots: next });
  return { before: L, next };
}
/* 以前的版本（HB-012）：这个空间的命名版本和自动保存的版本；存命名版本、改名、删除、比较后恢复（HB-041） */
function snapshotList() {
  const ul = el('ul', { id: 'snapList', className: 'snaps' });
  const name = el('input', { id: 'snapName', type: 'text', maxLength: HBBackup.SNAP_NAME_MAX, placeholder: i18n('给现在的样子起个名字'), ariaLabel: i18n('版本名字') });
  const form = el('form', { className: 'snap-new', onsubmit: async (e) => {
    e.preventDefault();
    const n = HBBackup.cleanSnapName(name.value);
    if (!n) { toast(i18n('先起个名字')); name.focus(); return; }
    if (saveT) flushSave();
    const r = await takeSnapshot('named', false, n);
    if (r === 'ok') { name.value = ''; toast(i18nf('已存为版本「{0}」', n)); fill(); }
    else if (r === 'full') toast(i18nf('命名的版本最多 {0} 份，先删掉几份再存', HBBackup.NAMED_MAX), null, 6000);
    else toast(i18n('没能存下这个版本'));
  } }, name, el('button', { type: 'submit', className: 'b', textContent: i18n('存为版本') }));
  const wrap = el('div', { className: 'snap-box' }, form, ul, el('p', { className: 'hint', textContent: i18n('打开主页时（最多每 30 分钟一次）、套用模板和恢复默认之前会自动存一份，每个空间保留最近 10 份。起了名字的版本不会被自动保存挤掉。恢复前会先列出会变什么。') }));
  const row = (s, orph) => {
    let n = 0; try { walk(s.layout.root, () => n++); } catch (_) {}
    const info = ' · ' + i18nf('{0} 个模块', n) + (s.bgImage ? ' · ' + i18n('含背景图') : '');
    const btns = [el('button', { className: 'b', textContent: i18n('恢复'), ariaLabel: i18n('恢复') + ' ' + snapLabel(s), onclick: () => restoreSnapshot(s) })];
    if (s.name || orph) btns.push(
      ...(s.name ? [el('button', { className: 'b', textContent: i18n('改名'), ariaLabel: i18n('改名') + ' ' + snapLabel(s), onclick: () => renameSnapDlg(s, fill) })] : []),
      el('button', { className: 'b', textContent: i18n('删除'), ariaLabel: i18n('删除') + ' ' + snapLabel(s), onclick: () => deleteSnap(s, fill) }));
    return el('li', { className: s.name ? 'named' : '', dataset: { at: String(s.at) } },
      s.name ? el('span', {}, el('b', { textContent: s.name }), el('small', { textContent: ' · ' + snapWhen(s) + info }))
        : el('span', {}, el('b', { textContent: snapWhen(s) }), ' ', i18n(SNAP_REASON[s.reason] || s.reason), el('small', { textContent: info })),
      ...btns);
  };
  /* 冲突副本（HB-004）：以前只有当时那条提示能换回去，错过就找不到了 */
  const confRow = (c) => {
    const s = { at: c.at, reason: 'c-' + c.reason, layout: c.layout }, li = row(s);
    li.append(el('button', { className: 'b', textContent: i18n('删除'), ariaLabel: i18n('删除') + ' ' + snapLabel(s), onclick: async () => {
      const { layoutConflicts: old } = await chrome.storage.local.get('layoutConflicts'), same = (x) => x?.at === c.at && bodyOf(x.layout) === bodyOf(c.layout);
      await chrome.storage.local.set({ layoutConflicts: (Array.isArray(old) ? old : []).filter(x => !same(x)) }); fill();
      toast(i18n('已删除这份副本'), { t: i18n('撤销'), run: async () => {
        const { layoutConflicts: now } = await chrome.storage.local.get('layoutConflicts');
        await chrome.storage.local.set({ layoutConflicts: [...(Array.isArray(now) ? now : []), c].sort((a, b) => a.at - b.at).slice(-10) }); fill();
      } }, 8000);
    } }));
    return li;
  };
  /* 读不了的、修正过的布局原样留着：不能直接恢复，下载下来可以手工修，或者反馈问题时用 */
  const rawRow = ([x, key, name]) => el('li', { dataset: { raw: key } }, el('span', {}, el('b', { textContent: name }), el('small', { textContent: Number.isFinite(x.at) ? ' · ' + snapWhen(x) : '' })),
    el('button', { className: 'b', textContent: i18n('下载'), ariaLabel: i18n('下载') + ' ' + name, onclick: () => download(`homebase-${key === 'layoutBroken' ? 'broken' : 'before-fix'}.json`, x.layout) }));
  function fill() {
    chrome.storage.local.get(['layoutSnapshots', 'layoutConflicts', 'layoutBroken', 'layoutBackup']).then(({ layoutSnapshots: L, layoutConflicts: C, layoutBroken: broken, layoutBackup: fixedFrom }) => {
      const { named, auto, orphan } = HBBackup.snapshotsFor(L, shown || HBSpaces.DEFAULT_ID, (spaces?.list || []).map(x => x.id)); // 只列这个空间的（HB-025）
      const conf = (Array.isArray(C) ? C : []).filter(c => c?.layout?.root && Number.isFinite(c.at) && (c.space || HBSpaces.DEFAULT_ID) === (shown || HBSpaces.DEFAULT_ID)).reverse();
      const raw = [[broken, 'layoutBroken', i18n('读不了的布局')], [fixedFrom, 'layoutBackup', i18n('修正之前的布局')]].filter(([x]) => x?.layout);
      if (!named.length && !auto.length && !orphan.length && !conf.length && !raw.length) { ul.replaceChildren(el('li', { className: 'empty', textContent: i18n('还没有保存的版本。') })); return; }
      ul.replaceChildren(
        ...(named.length ? [el('li', { className: 'snap-h', textContent: i18n('命名的版本') }), ...named.map(s => row(s))] : []),
        ...(conf.length ? [el('li', { className: 'snap-h', textContent: i18n('同时改动时留下的副本') }), ...conf.map(confRow)] : []),
        ...(auto.length ? [el('li', { className: 'snap-h', textContent: i18n('自动保存') }), ...auto.map(s => row(s))] : []),
        ...(orphan.length ? [el('li', { className: 'snap-h', textContent: i18n('已删除空间的版本') }), ...orphan.map(s => row(s, true))] : []),
        ...(raw.length ? [el('li', { className: 'snap-h', textContent: i18n('出问题时留下的原数据') }), ...raw.map(rawRow)] : []));
    }).catch(() => {});
  }
  fill();
  return wrap;
}
function renameSnapDlg(s, done) {
  const inp = el('input', { type: 'text', value: s.name, maxLength: HBBackup.SNAP_NAME_MAX, ariaLabel: i18n('版本名字') });
  const go = async () => {
    const n = HBBackup.cleanSnapName(inp.value);
    if (!n) { inp.focus(); return toast(i18n('先起个名字')); }
    const { next } = await snapStore(L => HBBackup.renameSnapshot(L, s.at, n));
    closeGroupDlg();
    if (!next) return toast(i18n('这个版本已经不在了'));
    toast(i18nf('已改名为「{0}」', n)); done && done();
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !imeBusy(e)) { e.preventDefault(); go(); } });
  groupOverlay(i18n('给版本改名'), el('div', {}, inp), el('div', { className: 'row' },
    el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }),
    el('button', { type: 'button', className: 'primary', textContent: i18n('保存'), onclick: go })));
  inp.focus(); inp.select();
}
async function deleteSnap(s, done) {
  const { next } = await snapStore(L => HBBackup.deleteSnapshot(L, s.at));
  if (!next) return toast(i18n('这个版本已经不在了'));
  done && done();
  toast(i18nf('已删除版本「{0}」', s.name || snapWhen(s)), { t: i18n('撤销'), run: async () => {
    const { next: back } = await snapStore(L => { const arr = (Array.isArray(L) ? L : []).filter(HBBackup.isSnapshot); if (arr.some(x => x.at === s.at)) return null; return [...arr, s].sort((a, b) => a.at - b.at); });
    if (back) toast(i18n('已找回这个版本'));
    done && done();
  } }, 8000);
}
/* 恢复前先比较（HB-041）：列出会变什么；可以把现在的样子另存为命名版本 */
function restoreSnapshot(s) {
  if (saveT) flushSave();
  const D = HBBackup.importDiff({ page, root, bgImage }, { page: s.layout.page, root: s.layout.root, bgImage: s.bgImage });
  const items = D.same ? [{ t: i18n('这个版本和现在的一样，恢复不会改变什么。') }] : importChanges(D);
  const keep = el('input', { type: 'checkbox', id: 'snapKeep' });
  const ok = el('button', { type: 'button', className: 'primary', textContent: i18n('恢复'), onclick: () => { closeGroupDlg(); doRestoreSnapshot(s, keep.checked); } });
  const body = el('div', {},
    el('p', { className: 'ghint', textContent: snapLabel(s) + (s.name ? ' · ' + snapWhen(s) : '') }),
    el('h4', { className: 'imp-h', textContent: i18n('恢复后') }),
    el('ul', { className: 'tpl-notes imp-changes' }, items.map(x => el('li', { className: x.warn ? 'warn' : '', textContent: x.t }))),
    el('label', { className: 'snap-keep' }, keep, el('span', { textContent: i18n('把现在的样子另存为命名版本（不会被自动保存挤掉）') })),
    el('p', { className: 'ghint', textContent: i18n('只换这个空间的布局和设置；恢复前的样子也会自动存一份，恢复后可以撤销。') }));
  groupOverlay(i18n('恢复以前的版本'), body, el('div', { className: 'row' }, el('button', { type: 'button', textContent: i18n('取消'), onclick: closeGroupDlg }), ok));
  ok.focus();
}
async function doRestoreSnapshot(s, keep) {
  if (saveT) flushSave();
  let kept = null;
  if (keep) kept = await takeSnapshot('named', false, HBBackup.cleanSnapName(i18nf('恢复「{0}」之前', s.name || snapWhen(s))));
  await takeSnapshot('restore');
  if (!adoptLayout({ ...s.layout })) return toast(i18n('这个版本无法读取'));
  selId = null;
  if (s.bgImage) { bgImage = s.bgImage; chrome.storage.local.set({ bgImage }); }
  flushSave(); render(); renderSide();
  const note = kept === 'full' ? ' · ' + i18nf('命名的版本最多 {0} 份，这次没有另存', HBBackup.NAMED_MAX) : '';
  toast(i18n('已恢复到以前的版本') + note, { t: i18n('撤销'), run: undo }, 6000);
}
function saveVersionCmd() { openSnapshots(); setTimeout(() => $('#snapName')?.focus(), 80); }

/* ================= 启动 ================= */
['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered'].forEach(ev => BM[ev].addListener(renderSoon));
function switchLang(l) {
  try { localStorage.setItem('hbLang', l || 'auto'); } catch (_) {}
  flushSave();
  setTimeout(() => { history.replaceState(null, '', location.pathname + (editing ? '#edit' : '')); location.reload(); }, 200);
}
window.hbTranslateDom?.(document.body);
chrome.storage.local.get(['layout', 'bgImage', 'cfg', 'avatarImage', 'myTpl', 'myThemes', 'syncPushedAt', 'syncVV', 'syncDev', 'spaces', 'layoutV4Backup', 'shelf', 'importUndoMeta', 'privacy', 'onboard']).then(async ({ layout, bgImage: img, cfg, avatarImage: av, myTpl: tp, myThemes: th, syncPushedAt: sp, syncVV: vvRaw, syncDev: devRaw, spaces: spRaw, layoutV4Backup: v4b, shelf: shRaw, importUndoMeta: ium, privacy: pvRaw, onboard: onbRaw }) => {
  const has = (L) => !!(L && (L.root || Array.isArray(L.blocks)));
  shelf = HBShelf.clean(shRaw).shelf; // 继续工作（HB-033）
  privacy = HBPrivacy.clean(pvRaw); privBar(); // 在第一次画之前：隐私模式开着时私人内容一次也不画出来
  importUndo = ium && Number.isFinite(ium.at) ? { at: ium.at, redo: ium.redo === true } : null; // 撤销上次导入（HB-036）
  /* 第一次打开时，如果扩展文件夹里有 import.local.json（导出的配置），自动导入。换文件夹 / 换电脑时用 */
  if (!has(layout) && !cfg) {
    const d = await fetch('import.local.json').then(r => r.ok ? r.json() : null).catch(() => null);
    const P = has(d) ? HBBackup.parseBackup(d) : null;
    if (P?.ok) {
      layout = { ...P.layout, savedAt: Date.now() };
      if (P.bgImage) { img = P.bgImage; chrome.storage.local.set({ bgImage: img }); }
      if (P.avatarImage) { av = P.avatarImage; chrome.storage.local.set({ avatarImage: av }); }
      if (P.myTpl) { tp = P.myTpl; chrome.storage.local.set({ myTpl: tp }); }
      if (P.myThemes) { th = HBTheme.cleanLibrary(P.myThemes, themeCtx()); chrome.storage.local.set({ myThemes: th }); }
      if (Array.isArray(d.searchHist)) chrome.storage.local.set({ searchHist: d.searchHist });
      chrome.storage.local.set({ layout });
    }
  }
  const local = layout;
  // 工作空间（HB-024）：第一次用这个版本时，现有的布局变成默认空间，并把原样的布局存一份 layoutV4Backup。幂等；全新安装不写
  const M = HBSpaces.migrate({ layout: local, spaces: spRaw, layoutV4Backup: v4b });
  spaces = M.spaces; spacesStored = spRaw != null || !!M.write.spaces; shown = spaces.active;
  if (Object.keys(M.write).length) chrome.storage.local.set(M.write);
  if (M.fixes.length && !M.fixes.includes('migrated')) console.warn('Homebase: 工作空间索引有问题，已修正', M.fixes);
  // 以前的版本没记录推送时间：当作已经推送过（和以前的行为一样，不会凭空产生冲突副本）
  pushedAt = typeof sp === 'number' ? sp : (local?.savedAt || 0);
  syncVV = HBSync.cleanVV(vvRaw); syncDev = typeof devRaw === 'string' && /^[a-z0-9]{4,12}$/.test(devRaw) ? devRaw : '';
  let remote = null, pushLater = false, unpushed = null;
  if (local?.page?.sync !== false && shown === HBSpaces.DEFAULT_ID) {
    remote = await pullSync();
    if (remote && remote.savedAt > (local?.savedAt || 0)) {
      layout = remote;
      if (has(local) && ((local.savedAt || 0) > pushedAt || HBSync.missesMine(remote.vv, syncVV, syncDev))) unpushed = local; // 本地有没推送的改动，同步里却有更新的版本
    }
    else if (has(local) && (!remote || remote.savedAt < (local.savedAt || 0))) pushLater = true;
  }
  avatarImage = av || '';
  myTpl = Array.isArray(tp) ? tp.filter(HBBackup.isTemplate) : []; // 坏掉的模板项会让模板列表打不开
  myThemes = HBTheme.cleanLibrary(th, themeCtx());
  const fresh = local == null && !cfg;
  await barsReady;
  let adopted = has(layout) && adoptLayout(layout);
  if (!adopted && layout === remote && has(local)) { layout = local; adopted = adoptLayout(local); } // 同步的版本坏了：退回本地
  if (!adopted && local != null) {
    // 本地存的布局读不了：原样备份，显示默认布局；在用户自己改动之前不保存、不同步，不覆盖任何数据
    const { layoutBroken: old } = await chrome.storage.local.get('layoutBroken');
    if (JSON.stringify(old?.layout) !== JSON.stringify(local)) chrome.storage.local.set({ layoutBroken: { at: Date.now(), layout: local } });
    setTimeout(() => toast(i18n('保存的布局无法读取，先显示默认布局；原数据已备份')), 800);
  }
  if (adopted) {
    if (pushLater && layout === local) setTimeout(() => { if (remoteMeta?.savedAt !== savedAt) pushSync(); }, 3000); // 这 3 秒里可能已经推送过，或者用了同步来的
    savedAt = layout.savedAt || 0;
    if (layout === remote) {
      // 用了同步来的版本：存到本地，并记下推送时间，下次打开不会再把本地的旧版本当成冲突
      markPushed(remote.savedAt, remote.vv);
      chrome.storage.local.set({ layout: layoutObj() });
      if (unpushed && bodyOf(unpushed) !== snap()) keepConflicts([{ reason: 'sync', layout: unpushed }], 'mine');
    }
    // 读取时修正过的数据：丢了信息的（读不懂的值换成默认、危险地址清空、去掉未知模块）先把原数据备份到 layoutBackup，再保存；
    // 只补了 ID 等结构修复的直接保存，这样 ID 以后不再变化；只是 "300" → 300 这种的不保存
    const lossy = lastFixes.filter(f => f.lv === 'lossy');
    if (lossy.length) {
      console.warn('Homebase: 读取布局时修正了这些数据，原数据已备份到 layoutBackup', lossy.map(f => f.m));
      chrome.storage.local.set({ layoutBackup: { at: Date.now(), fixes: lossy.slice(0, 50).map(f => f.m), layout } });
    }
    if (!layout.root || lossy.length || lastFixes.some(f => f.lv === 'save')) setTimeout(save, 0); // 旧格式迁移、修正过的数据：马上存成新格式
  } else if (cfg && local == null) { // 从第一版迁移
    const kids = [P('clock'), P('search'), P('shortcuts', { source: 'bookmarks', folder: cfg.folder || '' })];
    if (cfg.showFolders !== false) kids.push(P('folders', { exclude: cfg.folder || '' }));
    root = rootBox([headerBox(), mainBox(kids)]);
    setTimeout(save, 0);
  }
  // 全新安装：默认主页的网站换成用户自己的——先放书签栏里的，再用最常访问的补（有权限时）；都没有就用自带的几个。
  // 只是复制一份，在主页上改不影响书签。和默认布局一样先不保存，第一次改动时才存（这样别的电脑同步过来的布局还能直接用）
  if (fresh && !adopted) {
    let sb = null; walk(root, n => { if (!sb && n.type === 'shortcuts' && n.source === 'list') sb = n; });
    if (sb) {
      const [bar, top] = await Promise.all([
        BM?.getSubTree ? Promise.all(BARS.map(id => BM.getSubTree(id).then(t => t?.[0]?.children || []).catch(() => []))).then(x => x.flat()) : [],
        chrome.topSites ? chrome.topSites.get().catch(() => []) : []]);
      seeded = HBOnboard.seedLinks(bar, top, 10);
      if (seeded.links.length) sb.links = seeded.links;
    }
  }
  bgImage = img || '';
  lastSnap = snap(); updateUndoBtns();
  // 另一台电脑上改了界面语言，同步过来后跟着换
  let cur = 'auto'; try { cur = localStorage.getItem('hbLang') || 'auto'; } catch (_) {}
  if ((page.lang || 'auto') !== cur) { try { localStorage.setItem('hbLang', page.lang || 'auto'); } catch (_) {} if (!sessionStorage.hbLangReload) { sessionStorage.hbLangReload = 1; return location.reload(); } }
  await loadIconStore().catch(() => {});
  booted = true;
  // 按时间切换空间（HB-032）：打开时时段变了，先换好再画（之后的日夜主题按换过去的空间算）
  let autoFrom = null;
  const due = document.hidden ? null : HBSpaces.autoDue(spaces);
  if (due) { const from = shown; spaces = HBSpaces.autoMark(spaces, due.key); if (due.go && await goSpace(due.go, { quiet: true })) autoFrom = from; else await putSpaces(spaces); }
  const dn = document.hidden ? null : dayNightSwitch(); // 日夜主题规则：打开时时段变了就先换好再画（HB-023）
  if (dn && adopted && layout === remote) { lastSnap = snap(); chrome.storage.local.set({ layout: layoutObj() }); } // 刚用了同步来的版本：只在这台电脑上换，不推送
  else if (dn) setTimeout(save, 0);
  await render();
  bootDone();
  // 首次安装的三步引导（HB-017）：全新安装、没从同步拿到别的电脑的布局、以前没完成也没跳过过
  if (!SAFE && location.hash !== '#edit' && HBOnboard.should({ fresh, fromRemote: !!remote && layout === remote, state: onbRaw })) setTimeout(onboardDlg, 250);
  if (dn) dayNightToast(dn);
  if (autoFrom) autoToast(autoFrom);
  scheduleDayNight(); scheduleAuto();
  if (!HBOnboard.should({ fresh, fromRemote: !!remote && layout === remote, state: onbRaw })) takePending(); // 引导要显示时等它关了再加
  // 启动期间别处写入的更新：比这里读到的新，就采用（这里有没保存的改动时，保存时会把那一份存成冲突副本）
  if (spacesWhileBoot) { const c = HBSpaces.clean(spacesWhileBoot); spacesWhileBoot = null; if (c) spaces = c.spaces; }
  renderSpaceUI();
  if (extLocal && (extLocal.space || HBSpaces.DEFAULT_ID) !== shown) { const L = extLocal; extLocal = null; followSpace(L); } // 启动期间别的标签页换了空间
  else { if (extLocal && !(extLocal.savedAt > savedAt)) extLocal = null; settleExternal(); }
  if (syncWhileBoot) { syncWhileBoot = false; chrome.storage.sync?.get('syncMeta').then(({ syncMeta: m }) => m && onSyncMeta(m)).catch(() => {}); }
  setTimeout(() => { spPullLater = false; pullSpaces(); }, 1200); // 其他空间的同步（HB-026）：打开时看一遍，顺便推送上次没推出去的
  setTimeout(() => dataSecretsPrune().catch(() => {}), 5000); // 删掉的数据卡留下的本机密钥（HB-047）
  if (location.hash === '#edit') { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => setEditing(true), 150); }
}).catch(bootFailed);
