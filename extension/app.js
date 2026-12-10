/* 我的主页 v2 —— 可视化编辑的新标签页 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BM = chrome.bookmarks;
const BAR = '1';
const uid = () => Math.random().toString(36).slice(2, 9);
const clone = (o) => JSON.parse(JSON.stringify(o));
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
  baidu: ['百度', 'https://www.baidu.com/s?wd=%s'],
  ddg: ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'],
  perplexity: ['Perplexity', 'https://www.perplexity.ai/search?q=%s'],
  custom: ['自定义', ''],
};
const FONTS = {
  system: ['系统', '-apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif'],
  serif: ['宋体 / 衬线', '"Songti SC","Noto Serif SC","Source Han Serif SC",Georgia,serif'],
  kai: ['楷体', '"Kaiti SC","STKaiti","KaiTi",serif'],
  round: ['圆体', '"Yuanti SC","PingFang SC",sans-serif'],
  mono: ['等宽', '"SF Mono",Menlo,Consolas,monospace'],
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
  '--fg': ['文字', null], '--muted': ['次要文字', null], '--card': ['卡片 / 面板底色', null], '--line': ['边框', null], '--hover': ['悬停高亮', null],
  '--tile': ['图标底色', '--card'], '--tile-fg': ['图标名称', '--fg'], '--title-fg': ['模块标题', '--muted'],
  '--search-bg': ['搜索框底色', '--card'], '--search-line': ['搜索框边框', '--line'], '--search-fg': ['搜索框文字', '--fg'],
  '--clock-fg': ['时间', '--fg'],
  '--topbar-bg': ['顶栏底色', null], '--topbar-fg': ['顶栏文字 / 图标', '--fg'], '--bm-bg': ['书签按钮底色', null], '--bm-fg': ['书签按钮文字', '--fg'], '--folder-fg': ['文件夹图标', '--muted'],
  '--menu-bg': ['菜单底色', '--card'], '--menu-fg': ['菜单文字', '--fg'],
  '--chip-bg': ['文件夹按钮底色', '--card'], '--chip-fg': ['文件夹按钮文字', '--fg'], '--chip-line': ['文件夹按钮边框', '--line'], '--panel-bg': ['展开面板底色', '--card'],
  '--fab-bg': ['编辑按钮底色', '--card'], '--fab-fg': ['编辑按钮图标', '--muted'],
};
const CV_GROUPS = [
  ['基础', ['--fg', '--muted', '--card', '--line', '--hover']],
  ['网站图标', ['--tile', '--tile-fg', '--title-fg']],
  ['搜索框', ['--search-bg', '--search-line', '--search-fg']],
  ['时钟', ['--clock-fg']],
  ['顶栏与书签栏', ['--topbar-bg', '--topbar-fg', '--bm-bg', '--bm-fg', '--folder-fg']],
  ['下拉菜单 / 应用面板', ['--menu-bg', '--menu-fg']],
  ['书签文件夹模块', ['--chip-bg', '--chip-fg', '--chip-line', '--panel-bg']],
  ['编辑按钮', ['--fab-bg', '--fab-fg']],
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
  grip: '<circle cx="9" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.5" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.5" fill="currentColor" stroke="none"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.5"/><circle cx="10" cy="17" r="2.5"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  pencil: '<path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.35-5.65"/><path d="M4 4v4h4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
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
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  todo: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 5 9 5 9 8.5s-9 3.5-9 8.5M16.5 3.5c0 5-9 5-9 8.5s9 3.5 9 8.5"/>',
  cards: '<path d="M7 4h10a1.5 1.5 0 0 1 1.5 1.5V20l-6.5-4-6.5 4V5.5A1.5 1.5 0 0 1 7 4z"/>',
  logo: '<path d="M4 18 9 6l5 12M6 14h6M16 9.5h4M16 13.5h4M16 17.5h4"/>',
  text: '<path d="M5 6.5V5h14v1.5M12 5v14M9.5 19h5"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z"/>',
};
const ico = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
const icoEl = (n, cls = '') => el('span', { className: cls, innerHTML: ico(n) });
const TYPE_ICON = { clock: 'clock', search: 'search', shortcuts: 'grid', folders: 'folder', note: 'note', weather: 'sun', todo: 'todo', countdown: 'hourglass', bmcards: 'cards', logo: 'logo', text: 'text' };
const typeIco = (k) => icoEl(TYPE_ICON[k] || 'blocks', 'ti');
const SWATCHES = ['#3a6df0', '#0f9d58', '#e8710a', '#d93025', '#9334e6', '#00897b', '#1f1f1f'];

const DEFAULT_PAGE = {
  mode: 'tint', tint: '#199da9', accent: '#199da9', v23: true, colors: {}, sync: true, iconSrc: 'site', linkTarget: 'new', searchTarget: 'same', font: 'system', radius: 14, width: 880, top: 12, gap: 28, glass: false,
  bgType: 'theme', bgColor: '#e9e4da', bgColor2: '#c9d6ff', bgAngle: 135, dim: 0, blur: 0,
  hideFab: false, title: '新标签页',
  topbar: { show: true, bookmarks: true, gmail: true, images: true, apps: true, avatar: true, avatarType: 'letter', avatarUrl: '', letter: '' },
};
const PERSON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="9" r="3.6"/><path d="M5.5 19.5c1.2-3.3 3.6-5 6.5-5s5.3 1.7 6.5 5"/></svg>';
const avatarSrc = () => { const t = page.topbar; return t.avatarType === 'custom' ? avatarImage : t.avatarType === 'url' ? (t.avatarUrl || '').trim() : ''; };
const avatarFace = () => { const l = (page.topbar.letter || '').trim().slice(0, 1); return l ? el('span', { textContent: l }) : el('span', { className: 'person', innerHTML: PERSON_SVG }); };
const GP = 'https://www.gstatic.com/images/branding/product/2x/';
/* Google 应用：用官方图标（这些网站自己的 /favicon.ico 有的返回网页、有的 404，文档/表格/幻灯片还都是同一个图标） */
const GOOGLE_APPS = [
  ['账号', 'https://myaccount.google.com/', 'avatar'], ['搜索', 'https://www.google.com/', GP + 'googleg_48dp.png'], ['地图', 'https://maps.google.com/', GP + 'maps_48dp.png'],
  ['YouTube', 'https://www.youtube.com/', GP + 'youtube_48dp.png'], ['Gemini', 'https://gemini.google.com/', GP + 'gemini_48dp.png'], ['Gmail', 'https://mail.google.com/mail/', GP + 'gmail_2020q4_48dp.png'],
  ['云端硬盘', 'https://drive.google.com/', GP + 'drive_2020q4_48dp.png'], ['日历', 'https://calendar.google.com/', 'calendar'], ['相册', 'https://photos.google.com/', GP + 'photos_48dp.png'],
  ['文档', 'https://docs.google.com/document/', GP + 'docs_2020q4_48dp.png'], ['表格', 'https://docs.google.com/spreadsheets/', GP + 'sheets_2020q4_48dp.png'], ['幻灯片', 'https://docs.google.com/presentation/', GP + 'slides_2020q4_48dp.png'],
  ['翻译', 'https://translate.google.com/', GP + 'translate_48dp.png'], ['Meet', 'https://meet.google.com/', GP + 'meet_2020q4_48dp.png'], ['Keep', 'https://keep.google.com/', GP + 'keep_2020q4_48dp.png'],
  ['新闻', 'https://news.google.com/', GP + 'google_news_48dp.png'], ['Play', 'https://play.google.com/', GP + 'play_prism_48dp.png'], ['地球', 'https://earth.google.com/', GP + 'earth_48dp.png'],
];
function appIcon(n, u, ic) {
  const src = ic === 'avatar' ? (avatarSrc() || GP + 'avatar_square_blue_48dp.png')
    : ic === 'calendar' ? `https://ssl.gstatic.com/calendar/images/dynamiclogo_2020q4/calendar_${new Date().getDate()}_2x.png` : ic;
  const backup = ic === 'avatar' ? GP + 'avatar_square_blue_48dp.png' : ic === 'calendar' ? GP + 'calendar_2020q4_48dp.png' : '';
  const img = el('img', { src, alt: '', referrerPolicy: 'no-referrer', className: ic === 'avatar' ? 'round' : '' });
  img.onerror = () => { if (backup && img.src !== backup) img.src = backup; else img.replaceWith(smartIcon(u, 64, () => letterBadge(n, u, 'lb big'))); };
  return img;
}

/* 每种模块的默认值和可调项 */
const COMMON = [
  { k: 'width', label: '宽度', t: 'seg', opts: [[4, '1/3'], [6, '1/2'], [8, '2/3'], [12, '整行']] },
  { k: 'align', label: '对齐', t: 'seg', opts: [['left', '左'], ['center', '中'], ['right', '右']] },
  { k: 'boxed', label: '卡片背景', t: 'toggle' },
  { k: 'mt', label: '上方留白', t: 'range', min: 0, max: 160, unit: 'px' },
];
const TYPES = {
  clock: {
    name: '时钟', desc: '时间、日期、问候语',
    def: { width: 12, align: 'center', boxed: false, mt: 0, size: 64, hour24: true, seconds: false, showDate: true, greeting: true },
    fields: [
      { k: 'size', label: '字号', t: 'range', min: 24, max: 160, unit: 'px' },
      { k: 'hour24', label: '24 小时制', t: 'toggle' },
      { k: 'seconds', label: '显示秒', t: 'toggle' },
      { k: 'showDate', label: '显示日期', t: 'toggle' },
      { k: 'greeting', label: '显示问候', t: 'toggle' },
    ],
  },
  search: {
    name: '搜索框', desc: '搜索或直接输入网址',
    def: { width: 12, align: 'center', boxed: false, mt: 0, engine: 'google', custom: '', maxWidth: 600, height: 50, placeholder: '搜索或输入网址', showEngine: true, engineIcon: true, history: true, histCount: 8, recentCount: 0, suggest: true, suggestSrc: 'auto' },
    fields: [
      { k: 'engine', label: '搜索引擎', t: 'select', opts: Object.entries(ENGINES).map(([k, v]) => [k, v[0]]) },
      { k: 'custom', label: '搜索网址', t: 'text', ph: 'https://example.com/?q=%s', when: b => b.engine === 'custom' },
      { k: 'placeholder', label: '提示文字', t: 'text' },
      { k: 'maxWidth', label: '最大宽度', t: 'range', min: 240, max: 1000, step: 10, unit: 'px' },
      { k: 'height', label: '高度', t: 'range', min: 36, max: 72, unit: 'px' },
      { k: 'engineIcon', label: '引擎切换按钮', t: 'toggle' },
      { k: 'showEngine', label: '右侧显示引擎名', t: 'toggle' },
      { k: 'suggest', label: '打字联想', t: 'toggle' },
      { k: 'suggestSrc', label: '联想来源', t: 'select', opts: [['auto', '跟随搜索引擎'], ['google', 'Google'], ['bing', 'Bing'], ['baidu', '百度'], ['ddg', 'DuckDuckGo']], when: b => b.suggest },
      { k: 'history', label: '搜索历史', t: 'toggle' },
      { k: 'histCount', label: '最近搜索条数', t: 'range', min: 0, max: 15, when: b => b.history },
      { k: 'recentCount', label: '最近访问条数', t: 'range', min: 0, max: 12, when: b => b.history },
    ],
  },
  shortcuts: {
    name: '网站图标', desc: '快捷方式、书签或最常访问',
    def: { width: 12, align: 'center', boxed: false, mt: 0, source: 'list', links: DEFAULT_LINKS, folder: '', title: '', sub: false, limit: 0, iconSize: 52, tileW: 96, cols: 0, style: 'card', names: true },
    fields: [
      { k: 'source', label: '网站来源', t: 'seg', opts: [['list', '快捷方式'], ['bookmarks', '书签'], ['top', '最常访问']] },
      { k: 'folder', label: '书签文件夹', t: 'folder', when: b => b.source === 'bookmarks' },
      { k: 'sub', label: '含子文件夹', t: 'toggle', when: b => b.source === 'bookmarks' },
      { k: 'title', label: '标题', t: 'text', ph: '不填则不显示' },
      { k: 'limit', label: '最多显示', t: 'range', min: 0, max: 60, unit: '个', zero: '全部' },
      { k: 'style', label: '图标样式', t: 'seg', opts: [['card', '方块'], ['circle', '圆形'], ['plain', '无底']] },
      { k: 'iconSize', label: '图标大小', t: 'range', min: 28, max: 96, unit: 'px' },
      { k: 'tileW', label: '格子宽度', t: 'range', min: 56, max: 160, unit: 'px' },
      { k: 'cols', label: '每行个数', t: 'range', min: 0, max: 12, unit: '个', zero: '自动' },
      { k: 'names', label: '显示名称', t: 'toggle' },
    ],
  },
  folders: {
    name: '书签文件夹', desc: '一排按钮，点开看里面的链接',
    def: { width: 12, align: 'center', boxed: false, mt: 0, exclude: '' },
    fields: [
      { k: 'exclude', label: '不显示', t: 'text', ph: '文件夹名，用逗号隔开' },
    ],
  },
  note: {
    name: '便签', desc: '随手记，自动保存',
    def: { width: 6, align: 'left', boxed: true, mt: 0, title: '便签', text: '', rows: 6 },
    fields: [
      { k: 'title', label: '标题', t: 'text' },
      { k: 'rows', label: '高度', t: 'range', min: 2, max: 30, unit: '行' },
    ],
  },
  weather: {
    name: '天气', desc: '当前天气和未来几天',
    def: { width: 6, align: 'left', boxed: true, mt: 0, city: '', days: 4, unit: 'c', detail: true },
    fields: [
      { k: 'city', label: '城市', t: 'text', ph: '例如：伦敦、上海、Tokyo' },
      { k: 'days', label: '预报天数', t: 'range', min: 0, max: 6, unit: ' 天', zero: '不显示' },
      { k: 'unit', label: '温度单位', t: 'seg', opts: [['c', '°C'], ['f', '°F']] },
      { k: 'detail', label: '体感 / 湿度 / 风', t: 'toggle' },
    ],
  },
  todo: {
    name: '待办', desc: '可以打勾的清单',
    def: { width: 6, align: 'left', boxed: true, mt: 0, title: '待办', items: [], hideDone: false },
    fields: [
      { k: 'title', label: '标题', t: 'text' },
      { k: 'hideDone', label: '隐藏已完成', t: 'toggle' },
    ],
  },
  countdown: {
    name: '倒计时', desc: '距离某天还有几天 / 已经几天',
    def: { width: 4, align: 'center', boxed: true, mt: 0, title: '新年', date: `${new Date().getFullYear() + 1}-01-01`, size: 48 },
    fields: [
      { k: 'title', label: '名称', t: 'text' },
      { k: 'date', label: '日期', t: 'date' },
      { k: 'size', label: '数字大小', t: 'range', min: 20, max: 120, unit: 'px' },
    ],
  },
  bmcards: {
    name: '书签卡片', desc: '把书签文件夹铺成卡片',
    def: { width: 12, align: 'left', boxed: false, mt: 0, folders: [], cols: 3, limit: 8 },
    fields: [
      { k: 'folders', label: '文件夹', t: 'folders' },
      { k: 'cols', label: '每行卡片', t: 'range', min: 1, max: 6, unit: ' 张' },
      { k: 'limit', label: '每张显示', t: 'range', min: 3, max: 30, unit: ' 个' },
    ],
  },
  logo: {
    name: 'Google 标志', desc: '搜索框上方的彩色标志',
    def: { width: 12, align: 'center', boxed: false, mt: 0, size: 88, tone: 'color', l1: '#4285F4', l2: '#EA4335', l3: '#FBBC05', l4: '#4285F4', l5: '#34A853', l6: '#EA4335', mono: '' },
    fields: [
      { k: 'size', label: '大小', t: 'range', min: 32, max: 160, unit: 'px' },
      { k: 'tone', label: '颜色', t: 'seg', opts: [['color', '彩色'], ['mono', '单色']] },
      { k: 'mono', label: '单色颜色', t: 'color', clear: true, when: b => b.tone === 'mono' },
      ...[1, 2, 3, 4, 5, 6].map(i => ({ k: 'l' + i, label: `字母 ${'Google'[i - 1]}（第 ${i} 个）`, t: 'color', when: b => b.tone === 'color' })),
    ],
  },
  text: {
    name: '文字', desc: '一句话、标语或标题',
    def: { width: 12, align: 'center', boxed: false, mt: 0, text: '今天也要加油', size: 20, weight: 400, color: '' },
    fields: [
      { k: 'text', label: '内容', t: 'textarea' },
      { k: 'size', label: '字号', t: 'range', min: 12, max: 96, unit: 'px' },
      { k: 'weight', label: '粗细', t: 'seg', opts: [[300, '细'], [400, '常规'], [600, '粗']] },
      { k: 'color', label: '颜色', t: 'color', clear: true },
    ],
  },
};
const mk = (type, extra = {}) => ({ id: uid(), type, ...clone(TYPES[type].def), ...extra });

const PRESETS = {
  'Chrome 风格': () => [
    mk('logo', { mt: 30 }),
    mk('search', { maxWidth: 584, height: 46, showEngine: false, placeholder: '在 Google 中搜索，或输入网址' }),
    mk('shortcuts', { style: 'circle', iconSize: 48, tileW: 112, cols: 5, mt: 8 }),
  ],
  '居中经典': () => [mk('clock'), mk('search'), mk('shortcuts'), mk('folders')],
  '极简': () => [mk('clock', { size: 96, mt: 60 }), mk('search', { maxWidth: 520 })],
  '左右分栏': () => [
    mk('clock', { width: 6, align: 'left', size: 56 }),
    mk('search', { width: 6, align: 'right', mt: 24, maxWidth: 420 }),
    mk('shortcuts', { width: 8, align: 'left', boxed: true, title: '快捷方式' }),
    mk('note', { width: 4 }),
    mk('folders', { align: 'left' }),
  ],
  '卡片仪表盘': () => [
    mk('text', { text: '你好', size: 30, weight: 600, align: 'left', width: 8 }),
    mk('clock', { width: 4, align: 'right', size: 32, greeting: false }),
    mk('search', { maxWidth: 1000 }),
    mk('shortcuts', { width: 8, boxed: true, align: 'left', title: '快捷方式', iconSize: 44, tileW: 84 }),
    mk('note', { width: 4, rows: 9 }),
    mk('folders', { boxed: true, align: 'left' }),
  ],
};

/* ================= 状态 ================= */
let page = clone(DEFAULT_PAGE);
let blocks = PRESETS['Chrome 风格']();
let bgImage = '';
let editing = false, selId = null, tab = 'page';
const openFolder = {};

let saveT = null, lastSnap = null, undoStack = [], redoStack = [], savedAt = 0;
const snap = () => JSON.stringify({ page, blocks });
function writeLocal() { savedAt = Date.now(); chrome.storage.local.set({ layout: { page, blocks, savedAt } }); queueSync(); }
function flushSave() {
  clearTimeout(saveT); saveT = null;
  const s = snap();
  if (lastSnap !== null && s !== lastSnap) {
    undoStack.push(lastSnap); if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
  }
  lastSnap = s; updateUndoBtns();
  writeLocal();
}
function restoreSnap(s) {
  const o = JSON.parse(s);
  page = o.page; blocks = o.blocks; lastSnap = s;
  if (selId && !blocks.some(b => b.id === selId)) selId = null;
  writeLocal(); render(); renderSide(); updateUndoBtns();
}
function undo() { if (saveT) flushSave(); const s = undoStack.pop(); if (!s) return toast('没有可以撤销的了'); redoStack.push(lastSnap); restoreSnap(s); toast('已撤销'); }
function redo() { if (saveT) flushSave(); const s = redoStack.pop(); if (!s) return toast('没有可以重做的了'); undoStack.push(lastSnap); restoreSnap(s); toast('已重做'); }
function updateUndoBtns() {
  const u = $('#undoBtn'), r = $('#redoBtn');
  if (u) u.disabled = !undoStack.length && !saveT;
  if (r) r.disabled = !redoStack.length;
}
function toast(msg) {
  $$('.toast').forEach(t => t.remove());
  const t = el('div', { className: 'toast', textContent: msg });
  document.body.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 220); }, 1400);
}

/* 跟随 Chrome 账号同步：布局和颜色分块存进 chrome.storage.sync（背景图和头像太大，不同步） */
const SYNC_CHUNK = 3800;
let syncT = null, syncErr = '';
function queueSync() {
  if (page.sync === false || !chrome.storage.sync) return;
  clearTimeout(syncT); syncT = setTimeout(pushSync, 4000);
}
async function pushSync() {
  if (page.sync === false || !chrome.storage.sync) return;
  const s = JSON.stringify({ page, blocks }).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const parts = [];
  for (let i = 0; i < s.length; i += SYNC_CHUNK) parts.push(s.slice(i, i + SYNC_CHUNK));
  const o = { syncMeta: { n: parts.length, savedAt: savedAt || Date.now() } };
  parts.forEach((p, i) => { o['sync_' + i] = p; });
  try {
    await chrome.storage.sync.set(o);
    const old = Object.keys(await chrome.storage.sync.get(null)).filter(k => /^sync_\d+$/.test(k) && +k.slice(5) >= parts.length);
    if (old.length) await chrome.storage.sync.remove(old);
    syncErr = '';
  } catch (err) { syncErr = err.message || String(err); }
}
async function pullSync() {
  if (!chrome.storage.sync) return null;
  try {
    const all = await chrome.storage.sync.get(null);
    const m = all.syncMeta; if (!m) return null;
    let s = '';
    for (let i = 0; i < m.n; i++) { if (typeof all['sync_' + i] !== 'string') return null; s += all['sync_' + i]; }
    const o = JSON.parse(s);
    return Array.isArray(o.blocks) ? { ...o, savedAt: m.savedAt } : null;
  } catch (_) { return null; }
}
function adoptLayout(L) {
  page = { ...clone(DEFAULT_PAGE), ...L.page };
  page.topbar = { ...clone(DEFAULT_PAGE.topbar), ...(L.page?.topbar || {}) };
  blocks = L.blocks.filter(b => TYPES[b.type]).map(b => ({ ...clone(TYPES[b.type].def), ...b }));
}
chrome.storage.onChanged?.addListener((ch, area) => {
  const L = ch.layout?.newValue;
  if (area !== 'local' || !L || !(L.savedAt > savedAt) || editing) return;
  adoptLayout(L); savedAt = L.savedAt; lastSnap = snap(); render(); queueSync();
});
chrome.storage.onChanged?.addListener((ch, area) => {
  if (area !== 'sync' || !ch.syncMeta?.newValue || page.sync === false || editing) return;
  if (ch.syncMeta.newValue.savedAt <= savedAt) return;
  pullSync().then(L => {
    if (!L || L.savedAt <= savedAt || editing) return;
    adoptLayout(L); savedAt = L.savedAt; lastSnap = snap(); undoStack = []; redoStack = [];
    chrome.storage.local.set({ layout: { page, blocks, savedAt } }); render();
  });
});

function save() {
  clearTimeout(saveT);
  saveT = setTimeout(flushSave, 250);
}

/* ================= 页面外观 ================= */
const mq = matchMedia('(prefers-color-scheme: dark)');
mq.addEventListener('change', () => applyPage());
function hexRgb(h) { const n = parseInt((h || '#888888').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(h, w, t) { const a = hexRgb(h), b = hexRgb(w); return '#' + a.map((x, i) => Math.round(x * (1 - t) + b[i] * t).toString(16).padStart(2, '0')).join(''); }
const TINT_VARS = ['--base', '--card', '--tile', '--line', '--hover', '--muted', '--fg'];
function applyPage() {
  const r = document.documentElement, s = r.style;
  r.dataset.mode = page.mode === 'auto' ? (mq.matches ? 'dark' : 'light') : page.mode === 'tint' ? 'light' : page.mode;
  TINT_VARS.forEach(v => s.removeProperty(v));
  if (page.mode === 'tint') {
    const t = page.tint || '#199da9', [R, G, B] = hexRgb(t);
    s.setProperty('--base', mix(t, '#ffffff', 0.9));
    s.setProperty('--card', '#ffffff');
    s.setProperty('--tile', mix(t, '#ffffff', 0.8));
    s.setProperty('--line', mix(t, '#ffffff', 0.72));
    s.setProperty('--hover', `rgba(${R},${G},${B},.12)`);
    s.setProperty('--fg', mix(t, '#000000', 0.82));
    s.setProperty('--muted', mix(t, '#000000', 0.55));
  }
  s.setProperty('--accent', page.accent);
  s.setProperty('--radius', page.radius + 'px');
  s.setProperty('--width', page.width + 'px');
  s.setProperty('--top', page.top + 'vh');
  s.setProperty('--gap', page.gap + 'px');
  s.setProperty('--font', FONTS[page.font]?.[1] || FONTS.system[1]);
  for (const k of Object.keys(CV)) if (!TINT_VARS.includes(k)) s.removeProperty(k);
  for (const [k, v] of Object.entries(page.colors || {})) if (v) s.setProperty(k, v);
  r.classList.toggle('glass', !!page.glass);
  r.classList.toggle('hide-fab', !!page.hideFab);
  const bg = $('#bg');
  const img = page.bgType === 'image' && bgImage;
  r.classList.toggle('has-image', !!img);
  bg.style.background = page.bgType === 'color' ? page.bgColor
    : page.bgType === 'gradient' ? `linear-gradient(${page.bgAngle}deg, ${page.bgColor}, ${page.bgColor2})`
    : img ? `center / cover no-repeat url("${bgImage}")` : 'var(--base)';
  bg.style.filter = page.blur ? `blur(${page.blur}px)` : '';
  bg.style.setProperty('--dim', (page.dim / 100).toString());
  document.title = page.title || '新标签页';
  try {
    localStorage.setItem('boot', JSON.stringify({
      style: r.getAttribute('style') || '', mode: r.dataset.mode,
      cls: ['glass', 'hide-fab'].filter(c => r.classList.contains(c)),
      bg: img ? '' : bg.style.background,
    }));
  } catch (_) {}
}

/* ================= 工具函数 ================= */
const fav = (url, size = 64) => `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(url)}&size=${size}`;
const siteIcon = (url) => {
  if (page.iconSrc !== 'google') return fav(url);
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
const iconSrcMode = () => page.iconSrc || 'site';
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
  return el('span', { className: cls, textContent: ch, style: { background: `hsl(${h % 360} 50% 48%)` } });
}
const smallIcon = (url, title) => smartIcon(url, 32, () => letterBadge(title, url));
const GENERIC = /^(discover|home|首页|主页|welcome|index)$/i;
function shortName(t, url) {
  const parts = (t || '').split(/\s+[-–—|｜:：]\s+|【|\s*[|｜]\s*|-(?=[一-鿿])/).map(s => s.trim()).filter(Boolean);
  let n = parts.find(p => !GENERIC.test(p)) || parts[0];
  if (!n) { try { n = new URL(url).hostname.replace(/^www\./, ''); } catch { n = url; } }
  return n;
}
async function topFolders() { return (await BM.getChildren(BAR)).filter(k => !k.url); }
async function folderByName(name) { return (await topFolders()).find(f => f.title === name) || null; }
function greet(h) { return h < 5 ? '夜深了' : h < 11 ? '早上好' : h < 13 ? '中午好' : h < 18 ? '下午好' : '晚上好'; }

/* ================= 各模块的渲染 ================= */
const R = {};

R.clock = (b) => {
  const box = el('div', {}, el('div', { className: 'clock', style: { fontSize: b.size + 'px' } }), b.showDate || b.greeting ? el('div', { className: 'date' }) : null);
  box.dataset.clock = JSON.stringify({ h24: b.hour24, s: b.seconds, d: b.showDate, g: b.greeting });
  return box;
};
function tick() {
  const d = new Date();
  for (const box of $$('[data-clock]')) {
    const o = JSON.parse(box.dataset.clock);
    $('.clock', box).textContent = d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: o.s ? '2-digit' : undefined, hour12: !o.h24 });
    const dt = $('.date', box);
    if (dt) dt.textContent = [o.d && d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }), o.g && greet(d.getHours())].filter(Boolean).join(' · ');
  }
}
setInterval(tick, 1000);

let focusedOnce = false;
const ENGINE_HOME = { google: 'https://www.google.com/', bing: 'https://www.bing.com/', baidu: 'https://www.baidu.com/', ddg: 'https://duckduckgo.com/', perplexity: 'https://www.perplexity.ai/' };
function engIcon(key, b) {
  const url = key === 'custom' ? (b.custom || '').replace('%s', '') : ENGINE_HOME[key];
  const fb = el('span', { className: 'eng-fb', textContent: (ENGINES[key]?.[0] || '?')[0] });
  if (!url) return fb;
  return smartIcon(url, 32, () => el('span', { className: 'eng-fb', textContent: (ENGINES[key]?.[0] || '?')[0] }));
}
/* 搜索记录：只存在本机（chrome.storage.local），可以逐条删除或清空 */
let searchHist = null;
async function getHist() {
  if (!searchHist) searchHist = (await chrome.storage.local.get('searchHist')).searchHist || [];
  return searchHist;
}
async function addHist(q) {
  const h = await getHist();
  searchHist = [q, ...h.filter(x => x !== q)].slice(0, 50);
  await chrome.storage.local.set({ searchHist });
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
  searchHist = (await getHist()).filter(x => x !== q);
  const hid = await getHidden();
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
  const k = src + '\n' + v;
  if (sugCache.has(k)) return sugCache.get(k);
  const [url, pick] = SUGGEST[src];
  let out = [];
  try {
    const r = await fetch(url(encodeURIComponent(v)), { credentials: 'omit' });
    if (r.ok && r.status !== 204) out = (pick(await r.json()) || []).filter(x => typeof x === 'string' && x.trim());
  } catch (_) {}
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
  const isUrl = (v) => /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(v) || /^localhost(:\d+)?/.test(v);
  const go = (v) => {
    if (isUrl(v)) { openUrl(/^https?:\/\//.test(v) ? v : 'https://' + v, page.searchTarget); return; }
    const tpl = key === 'custom' ? b.custom : eng[1];
    const nav = () => { openUrl(tpl.replace('%s', encodeURIComponent(v)), page.searchTarget); };
    if (b.history) addHist(v).finally(nav); else nav();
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
      onmouseenter: () => { sel = items.indexOf(item); mark(); } },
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
    show([el('div', { className: 'sg-head', textContent: '切换搜索引擎' }),
      ...keys.map(k => row(engIcon(k, b), ENGINES[k][0], '', () => {
        close();
        if (k !== b.engine) { b.engine = k; save(); focusedOnce = editing; render(); if (editing) renderSide(); }
        else input.focus();
      }, k === key ? icoEl('check', 'sg-check') : null))], 'eng');
  };

  // 输入的部分正常显示，联想补出来的部分加粗
  const hl = (text, v) => text.toLowerCase().startsWith(v.toLowerCase()) && text.length > v.length
    ? [text.slice(0, v.length), el('b', { textContent: text.slice(v.length) })] : [text];
  const fillBtn = (s) => el('button', { type: 'button', className: 'sg-x', title: '填入搜索框', innerHTML: ico('fill'),
    onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.stopPropagation(); input.value = s + ' '; suggest(); } });

  const suggest = async () => {
    typed = input.value;
    const v = typed.trim(), q = v.toLowerCase();
    const my = ++token;
    clearTimeout(timer);
    if (!b.history && !(v && b.suggest)) { if (mode === 'sg') close(); return; }
    const hist = b.history ? await getAllSearches() : [];
    const qs = v ? hist.filter(h => h !== v && h.toLowerCase().includes(q)).slice(0, 4) : hist.slice(0, b.histCount ?? 8);
    let pages = [];
    if (b.history && chrome.history?.search) {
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
      if (v) rows.push(row(icoEl(isUrl(v) ? 'globe' : 'search'), v, isUrl(v) ? '打开网址' : eng[0] + ' 搜索', () => go(v), null, v));
      if (!v && qs.length) rows.push(el('div', { className: 'sg-head' }, '最近搜索', el('button', { type: 'button', className: 'sg-clear', textContent: '全部清除',
        onmousedown: (e) => e.preventDefault(), onclick: async (e) => { e.stopPropagation(); await clearHist(); suggest(); } })));
      qs.forEach(h => rows.push(row(icoEl('clock'), v ? hl(h, v) : h, '', () => { input.value = h; go(h); },
        el('button', { type: 'button', className: 'sg-x', title: '删除这条记录', innerHTML: ico('x'),
          onmousedown: (e) => e.preventDefault(), onclick: async (e) => { e.stopPropagation(); await delHist(h); suggest(); } }), h)));
      if (v && remote?.length) {
        const seen = new Set([q, ...qs.map(x => x.toLowerCase())]);
        remote.filter(s => { const k = s.toLowerCase().trim(); if (seen.has(k)) return false; seen.add(k); return true; })
          .slice(0, Math.max(3, 8 - qs.length))
          .forEach(s => rows.push(row(icoEl('search'), hl(s, v), '', () => { input.value = s; go(s); }, fillBtn(s), s)));
      }
      if (pages.length) {
        rows.push(el('div', { className: 'sg-head', textContent: v ? '浏览记录' : '最近访问' }));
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
    form.append(el('button', { type: 'button', className: 'eng-btn', title: `搜索引擎：${eng[0]}（点击切换）`,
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
  if (!editing && !focusedOnce) { focusedOnce = true; setTimeout(() => { autoFocus = true; input.focus(); setTimeout(() => { autoFocus = false; }, 0); }, 0); }
  return form;
};

/* 网站图标的三种来源：我的快捷方式（主页自己的列表）、书签文件夹、最常访问 */
async function linkSource(b) {
  if (b.source === 'top') {
    if (!chrome.topSites) return { links: [], note: '当前环境读不到「最常访问」。' };
    const top = await chrome.topSites.get();
    return { links: top.map((t, i) => ({ id: 'T' + i, title: t.title, url: t.url })), readOnly: true };
  }
  if (b.source === 'bookmarks') {
    const f = b.folder ? await folderByName(b.folder) : { id: BAR };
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
      remove: (id) => BM.remove(id),
      reorder: async (order, movedId) => {
        const next = order[order.indexOf(movedId) + 1];
        const kids = await BM.getChildren(f.id);
        const target = next ? kids.findIndex(k => k.id === next) : kids.length;
        const cur = kids.findIndex(k => k.id === movedId);
        if (cur !== -1 && target !== cur && target !== cur + 1) await BM.move(movedId, { parentId: f.id, index: target });
      },
    };
  }
  // 默认：主页自己的快捷方式列表
  b.links = b.links || [];
  const done = () => { save(); renderSoon(); };
  return {
    links: b.links.map((l, i) => ({ id: 'L' + i, title: l.title, url: l.url })), canSort: true,
    add: (t, u) => { b.links.push({ title: t, url: u }); done(); },
    update: (id, t, u) => { b.links[+id.slice(1)] = { title: t, url: u }; done(); },
    remove: (id) => { b.links.splice(+id.slice(1), 1); done(); },
    reorder: (order) => { const old = b.links.slice(); b.links = order.map(id => old[+id.slice(1)]); done(); },
  };
}

R.shortcuts = async (b) => {
  const box = el('div', { style: { width: '100%' } });
  if (b.title) box.append(el('h4', { className: 'sc-title', textContent: b.title }));
  const src = await linkSource(b);
  if (src.missing) {
    box.append(el('div', { className: 'empty' }, `书签栏上没有「${src.missing}」文件夹。`,
      editing ? el('button', { className: 'chip', style: { marginLeft: '8px' }, textContent: '新建它', onclick: async (e) => { e.stopPropagation(); await BM.create({ parentId: BAR, title: src.missing }); } }) : null));
    return box;
  }
  let links = src.links;
  if (b.limit) links = links.slice(0, b.limit);
  const editable = editing && !src.readOnly;

  const grid = el('div', { className: 'grid', style: {
    gridTemplateColumns: b.cols ? `repeat(${b.cols}, ${b.tileW}px)` : `repeat(auto-fill, ${b.tileW}px)`,
    justifyContent: { left: 'start', center: 'center', right: 'end' }[b.align],
  } });
  const iconCss = { width: b.iconSize + 'px', height: b.iconSize + 'px', fontSize: Math.round(b.iconSize * 0.38) + 'px' };
  const canSort = editable && src.canSort;
  for (const l of links) {
    const img = smartIcon(l.url, 64, () => el('span', { className: 'tl', textContent: shortName(l.title, l.url).slice(0, 1).toUpperCase() }));
    const name = b.names ? el('span', { className: 'name', textContent: shortName(l.title, l.url), title: l.title,
      onclick: (e) => { if (!editable) return; e.preventDefault(); e.stopPropagation(); openTileModal('修改网站', l.title, l.url, (t, u) => src.update(l.id, t, u)); } }) : null;
    const del = editable ? el('button', { className: 'del', textContent: '×', title: '删除', onclick: async (e) => { e.preventDefault(); e.stopPropagation(); await src.remove(l.id); } }) : null;
    const a = el('a', { className: 'tile', href: l.url, title: l.title, draggable: canSort,
      onclick: (e) => { if (editing) e.preventDefault(); } },
      el('div', { className: 'icon ' + b.style, style: iconCss }, img), name, del);
    a.dataset.id = l.id;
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
  if (editable) {
    grid.append(el('a', { className: 'tile add', href: '#', onclick: (e) => { e.preventDefault(); e.stopPropagation(); openTileModal('添加网站', '', '', (t, u) => src.add(t, u)); } },
      el('div', { className: 'icon', style: iconCss }, '+'), b.names ? el('span', { className: 'name', textContent: '添加' }) : null));
  }
  grid.addEventListener('dragover', (e) => {
    if (drag?.kind !== 'tile' || drag.grid !== grid) return;
    e.preventDefault(); e.stopPropagation();
    const d = $('.dragging', grid), over = e.target.closest('.tile[data-id]');
    if (!d || !over || over === d) return;
    const r = over.getBoundingClientRect();
    grid.insertBefore(d, e.clientX > r.left + r.width / 2 ? over.nextSibling : over);
  });
  if (!links.length && !editing) grid.append(el('div', { className: 'empty' }, src.note || '这里还没有网站，点右下角「编辑」来添加。'));
  box.append(grid);
  return box;
};

R.folders = async (b) => {
  const ex = b.exclude.split(/[,，、\s]+/).filter(Boolean);
  const fs = (await topFolders()).filter(f => !ex.includes(f.title));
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
    if (!groups.length) panel.append(el('div', { className: 'empty' }, '这个文件夹是空的'));
    box.append(panel);
  }
  return box;
};

/* ---------- 天气（Open-Meteo，免费、无需账号；30 分钟内用缓存） ---------- */
const WMO = { 0: ['☀️', '晴'], 1: ['🌤️', '晴间多云'], 2: ['⛅', '多云'], 3: ['☁️', '阴'], 45: ['🌫️', '雾'], 48: ['🌫️', '雾凇'],
  51: ['🌦️', '毛毛雨'], 53: ['🌦️', '毛毛雨'], 55: ['🌧️', '毛毛雨'], 56: ['🌧️', '冻毛毛雨'], 57: ['🌧️', '冻毛毛雨'],
  61: ['🌦️', '小雨'], 63: ['🌧️', '中雨'], 65: ['🌧️', '大雨'], 66: ['🌧️', '冻雨'], 67: ['🌧️', '冻雨'],
  71: ['🌨️', '小雪'], 73: ['🌨️', '中雪'], 75: ['❄️', '大雪'], 77: ['🌨️', '雪粒'], 80: ['🌦️', '阵雨'], 81: ['🌧️', '阵雨'], 82: ['⛈️', '强阵雨'],
  85: ['🌨️', '阵雪'], 86: ['❄️', '强阵雪'], 95: ['⛈️', '雷雨'], 96: ['⛈️', '雷雨冰雹'], 99: ['⛈️', '强雷雨冰雹'] };
const wmo = (c, day = 1) => { const w = WMO[c] || ['🌡️', '—']; return !day && (c === 0 || c === 1) ? ['🌙', w[1]] : w; };
const WX_TTL = 30 * 60e3, wxMem = {}, wxTimers = {};
async function wxLoad(city) {
  const key = city.trim().toLowerCase();
  if (wxMem[key] && Date.now() - wxMem[key].at < WX_TTL) return wxMem[key];
  const st = (await chrome.storage.local.get('wxCache')).wxCache || {};
  if (st[key] && Date.now() - st[key].at < WX_TTL) return (wxMem[key] = st[key]);
  try {
    const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city.trim())}&count=10&language=zh&format=json`)).json();
    const p = (g.results || []).sort((a, b) => (b.population || 0) - (a.population || 0))[0];
    if (!p) throw new Error('找不到「' + city.trim() + '」，换个写法试试');
    const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=7`)).json();
    if (!w.current) throw new Error(w.reason || '天气服务没有返回数据');
    const rec = { at: Date.now(), place: [p.name, p.country].filter(Boolean).join(' · '), w };
    wxMem[key] = rec; st[key] = rec;
    for (const k of Object.keys(st).sort((a, b) => st[b].at - st[a].at).slice(5)) delete st[k];
    chrome.storage.local.set({ wxCache: st });
    return rec;
  } catch (err) {
    if (st[key]) return (wxMem[key] = { ...st[key], stale: true });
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
        el('div', { className: 'wx-d', textContent: `${desc} · ${rec.place}${rec.stale ? '（离线，显示上次的数据）' : ''}` }))),
    b.detail ? el('div', { className: 'wx-meta', textContent: `体感 ${T(c.apparent_temperature)}　湿度 ${c.relative_humidity_2m}%　风 ${Math.round(c.wind_speed_10m)} km/h` }) : null,
    b.days ? el('div', { className: 'wx-days' }, d.time.slice(1, 1 + b.days).map((t, i) => el('div', { className: 'wx-day' },
      el('span', { className: 'wd', textContent: new Date(t + 'T12:00').toLocaleDateString('zh-CN', { weekday: 'short' }) }),
      el('span', { className: 'wx-di', textContent: wmo(d.weather_code[i + 1])[0], title: wmo(d.weather_code[i + 1])[1] }),
      el('span', {}, T(d.temperature_2m_max[i + 1]), el('span', { className: 'lo', textContent: ' ' + T(d.temperature_2m_min[i + 1]) }))))) : null,
  ];
}
R.weather = (b) => {
  const box = el('div', { className: 'wx' });
  const city = (b.city || '').trim();
  if (!city) { box.append(el('div', { className: 'empty', textContent: editing ? '在右侧「城市」里填写城市名' : '还没设置城市：点右下角 ✎，选中这个模块，填写城市' })); return box; }
  const m = wxMem[city.toLowerCase()];
  if (m && Date.now() - m.at < WX_TTL) { box.append(...wxView(m, b).filter(Boolean)); return box; }
  box.append(el('div', { className: 'wx-loading', textContent: '正在获取天气…' }));
  clearTimeout(wxTimers[b.id]);
  wxTimers[b.id] = setTimeout(async () => {
    try { const rec = await wxLoad(city); if ((b.city || '').trim() === city) box.replaceChildren(...wxView(rec, b).filter(Boolean)); }
    catch (err) { box.replaceChildren(el('div', { className: 'empty', textContent: '天气获取失败：' + err.message })); }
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
    const cb = el('button', { className: 'todo-cb' + (it.done ? ' on' : ''), innerHTML: ico('check'), title: it.done ? '标为未完成' : '完成',
      onclick: (e) => { e.stopPropagation(); it.done = !it.done; cb.classList.toggle('on', it.done); row.classList.toggle('done', it.done); save(); setTimeout(renderSoon, b.hideDone ? 450 : 250); } });
    const tx = el('span', { className: 'todo-t', textContent: it.text, contentEditable: 'plaintext-only', spellcheck: false, onclick: stop,
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); tx.blur(); } },
      onblur: () => { const t = tx.textContent.trim(); if (!t) { b.items = b.items.filter(x => x !== it); save(); renderSoon(); } else if (t !== it.text) { it.text = t; save(); } } });
    const x = el('button', { className: 'todo-x', innerHTML: ico('x'), title: '删除',
      onclick: (e) => { e.stopPropagation(); row.classList.add('gone'); setTimeout(() => { b.items = b.items.filter(y => y !== it); save(); renderSoon(); }, 200); } });
    row.append(cb, tx, x); list.append(row);
  }
  const add = el('input', { className: 'todo-add', placeholder: '＋ 添加待办，回车确认', onclick: stop,
    onkeydown: (e) => { if (e.key === 'Enter' && add.value.trim()) { b.items.push({ id: uid(), text: add.value.trim(), done: false }); todoFocus = b.id; save(); renderSoon(); } } });
  if (todoFocus === b.id) { todoFocus = null; setTimeout(() => add.focus(), 0); }
  const left = b.items.filter(x => !x.done).length, done = b.items.length - left;
  box.append(list, add);
  if (b.items.length) box.append(el('div', { className: 'todo-foot' }, el('span', { textContent: left ? `还剩 ${left} 项` : '全部完成 🎉' }),
    done ? el('button', { textContent: `清除已完成（${done}）`, onclick: (e) => { e.stopPropagation(); b.items = b.items.filter(x => !x.done); save(); renderSoon(); } }) : null));
  return box;
};

/* ---------- 倒计时 ---------- */
R.countdown = (b) => {
  const t = b.date ? new Date(b.date + 'T00:00') : null;
  const box = el('div', { className: 'cd' }, b.title ? el('div', { className: 'cd-title', textContent: b.title }) : null);
  if (!t || isNaN(t)) { box.append(el('div', { className: 'empty', textContent: '在右侧选一个日期' })); return box; }
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const n = Math.round((t - today) / 864e5);
  const num = (x, unit) => el('div', { className: 'cd-num', style: { fontSize: b.size + 'px' } }, String(x), el('small', { textContent: unit }));
  if (n > 0) box.append(el('div', { className: 'cd-pre', textContent: '还有' }), num(n, '天'));
  else if (n < 0) box.append(el('div', { className: 'cd-pre', textContent: '已经' }), num(-n, '天'));
  else box.append(el('div', { className: 'cd-num', style: { fontSize: Math.round(b.size * 0.7) + 'px' }, textContent: '就是今天 🎉' }));
  box.append(el('div', { className: 'cd-date', textContent: t.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }) }));
  return box;
};

/* ---------- 书签卡片 ---------- */
const cardOpen = {};
R.bmcards = async (b) => {
  let fs = await topFolders();
  if (Array.isArray(b.folders) && b.folders.length) fs = b.folders.map(id => fs.find(f => f.id === id)).filter(Boolean);
  const grid = el('div', { className: 'bmc', style: { gridTemplateColumns: `repeat(${b.cols}, minmax(0, 1fr))` } });
  if (!fs.length) { grid.append(el('div', { className: 'empty', textContent: '书签栏里没有文件夹' })); return grid; }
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
    if (!links.length) card.append(el('div', { className: 'empty', textContent: '空文件夹' }));
    if (links.length > b.limit) card.append(el('button', { className: 'bmc-more', textContent: open ? '收起' : `还有 ${links.length - b.limit} 个…`,
      onclick: (e) => { e.stopPropagation(); cardOpen[b.id + f.id] = !open; renderSoon(); } }));
    grid.append(card);
  }
  return grid;
};

R.note = (b) => {
  const ta = el('textarea', { value: b.text, rows: b.rows, placeholder: '写点什么…',
    oninput: () => { b.text = ta.value; save(); }, onclick: (e) => e.stopPropagation() });
  return el('div', { className: 'note' }, b.title ? el('h4', { textContent: b.title }) : null, ta);
};

R.logo = (b) => {
  const cols = ['#4285F4', '#EA4335', '#FBBC05', '#4285F4', '#34A853', '#EA4335'];
  return el('div', { className: 'logo', style: { fontSize: b.size + 'px' } },
    [...'Google'].map((c, i) => el('span', { textContent: c, style: { color: b.tone === 'color' ? (b['l' + (i + 1)] || cols[i]) : (b.mono || 'var(--fg)') } })));
};

R.text = (b) => el('div', { className: 'txt', textContent: b.text, style: { fontSize: b.size + 'px', fontWeight: b.weight, color: b.color || '' } });

/* ================= 顶栏（Gmail、图片、应用、头像） ================= */
let appsOpen = false, avatarImage = '', folderAnim = null;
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
  if (!kids.length) m.append(el('div', { className: 'bm-item muted', textContent: '（空）' }));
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
  const items = await BM.getChildren(BAR);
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
  const more = el('button', { className: 'bm-btn bm-more', title: '更多书签', textContent: '»' });
  box.append(more);
  for (let i = btns.length - 1; i >= 0 && box.scrollWidth > box.clientWidth + 1; i--) btns[i].hidden = true;
  const rest = btns.filter(x => x.hidden).map(x => x._node);
  const show = () => { $$('.bm-btn.on').forEach(x => x.classList.remove('on')); more.classList.add('on'); const r = more.getBoundingClientRect(); openMenu(rest, r.left, r.bottom + 4, 0); };
  more.addEventListener('click', (e) => { e.stopPropagation(); if (menus[0]?.nodeId === 'more') closeMenus(0); else show(); });
  more.addEventListener('mouseenter', () => { if (menus[0] && menus[0].nodeId !== 'more') show(); });
}
addEventListener('scroll', () => document.documentElement.classList.toggle('scrolled', scrollY > 4), { passive: true });
let fitT = null;
addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(() => fitBar($('.tb-left')), 80); });
function renderTopbar() {
  const t = page.topbar, bar = $('#topbar');
  bar.hidden = !t.show;
  if (!t.show) return;
  const left = el('div', { className: 'tb-left' });
  if (t.bookmarks) fillBookmarkBar(left);
  const kids = [];
  if (t.gmail) kids.push(el('a', { className: 'tb-link', href: 'https://mail.google.com/mail/', textContent: 'Gmail' }));
  if (t.images) kids.push(el('a', { className: 'tb-link', href: 'https://www.google.com/imghp', textContent: '图片' }));
  if (t.apps) {
    const btn = el('button', { className: 'tb-icon', title: 'Google 应用', onclick: (e) => { e.stopPropagation(); appsOpen = !appsOpen; renderTopbar(); } });
    btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"/></svg>';
    kids.push(btn);
  }
  if (t.avatar) {
    const src = avatarSrc();
    const face = src ? el('img', { src, alt: '', referrerPolicy: 'no-referrer' }) : avatarFace();
    if (src) face.onerror = () => face.replaceWith(avatarFace());
    kids.push(el('a', { className: 'tb-avatar', href: 'https://myaccount.google.com/', title: 'Google 账号' }, face));
  }
  bar.replaceChildren(left, el('div', { className: 'tb-right' }, kids));
  if (appsOpen && t.apps) {
    bar.append(el('div', { className: 'apps glassy', onclick: (e) => e.stopPropagation() },
      GOOGLE_APPS.map(([n, u, ic]) => el('a', { href: u, className: 'app' },
        appIcon(n, u, ic), el('span', { textContent: n })))));
  }
}
document.addEventListener('click', () => { closeMenus(0); if (appsOpen) { appsOpen = false; renderTopbar(); } });
addEventListener('blur', () => closeMenus(0));
addEventListener('resize', () => closeMenus(0));

/* ================= 整页渲染 ================= */
let drag = null;
let renderT = null, rendering = false, again = false;
function renderSoon() { clearTimeout(renderT); renderT = setTimeout(render, 30); }
async function render() {
  if (rendering) { again = true; return; }
  rendering = true;
  applyPage();
  const nodes = [];
  for (const b of blocks) {
    try { nodes.push(await blockEl(b)); }
    catch (err) { nodes.push(el('div', { className: 'block', style: { gridColumn: 'span 12' } }, el('div', { className: 'empty' }, `模块出错：${err.message}`))); }
  }
  if (!blocks.length) nodes.push(el('div', { className: 'empty', style: { gridColumn: 'span 12', textAlign: 'center' } }, '页面是空的。点右下角「编辑」，在「模块」里添加内容。'));
  if (!window.__introDone) {
    window.__introDone = true;
    document.documentElement.classList.add('intro');
    setTimeout(() => document.documentElement.classList.remove('intro'), 1400);
  }
  $('#page').replaceChildren(...nodes);
  renderTopbar();
  tick();
  rendering = false;
  if (again) { again = false; render(); }
}

async function blockEl(b) {
  const inner = el('div', { className: 'inner' }, await R[b.type](b));
  const wrap = el('div', {
    className: `block al-${b.align}${b.boxed ? ' boxed' : ''}${editing && selId === b.id ? ' sel' : ''}`,
    style: { gridColumn: `span ${b.width}`, marginTop: (b.mt || 0) + 'px' },
    onclick: () => { if (editing) select(b.id); },
  }, inner);
  wrap.dataset.id = b.id;
  for (const [k, v] of Object.entries(b.colors || {})) if (v) wrap.style.setProperty(k, v);
  if (b.boxed) inner.classList.add('glassy');
  if (editing) {
    const handle = el('button', { className: 'handle', innerHTML: ico('grip'), title: '按住拖动换位置',
      onmousedown: () => { wrap.draggable = true; }, onmouseup: () => { wrap.draggable = false; } });
    wrap.append(el('div', { className: 'tools' }, el('span', { className: 'label', textContent: TYPES[b.type].name }), handle,
      el('button', { innerHTML: ico('sliders'), title: '设置', onclick: (e) => { e.stopPropagation(); select(b.id); } }),
      el('button', { innerHTML: ico('copy'), title: '复制', onclick: (e) => { e.stopPropagation(); dup(b.id); } }),
      el('button', { className: 'danger', innerHTML: ico('trash'), title: '删除', onclick: (e) => { e.stopPropagation(); remove(b.id); } })));
    wrap.addEventListener('dragstart', (e) => { if (drag?.kind === 'tile') return; drag = { kind: 'block', id: b.id }; e.dataTransfer.effectAllowed = 'move'; wrap.style.opacity = '.4'; });
    wrap.addEventListener('dragend', () => { wrap.draggable = false; wrap.style.opacity = ''; drag = null; clearDrop(); });
  }
  return wrap;
}

/* 模块拖动 */
function clearDrop() { $$('.drop-before,.drop-after,.drop-top,.drop-bottom').forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-top', 'drop-bottom')); }
function dropPos(target, e) {
  const r = target.getBoundingClientRect();
  const full = r.width > $('#page').clientWidth * 0.8;
  return full ? (e.clientY < r.top + r.height / 2 ? 'top' : 'bottom') : (e.clientX < r.left + r.width / 2 ? 'before' : 'after');
}
$('#page').addEventListener('dragover', (e) => {
  if (drag?.kind !== 'block') return;
  e.preventDefault();
  const t = e.target.closest('.block'); clearDrop();
  if (!t || t.dataset.id === drag.id) return;
  t.classList.add('drop-' + dropPos(t, e));
});
$('#page').addEventListener('drop', (e) => {
  if (drag?.kind !== 'block') return;
  e.preventDefault();
  const t = e.target.closest('.block'); clearDrop();
  if (!t || t.dataset.id === drag.id) return;
  const pos = dropPos(t, e);
  const from = blocks.findIndex(x => x.id === drag.id);
  const [m] = blocks.splice(from, 1);
  let to = blocks.findIndex(x => x.id === t.dataset.id);
  if (pos === 'after' || pos === 'bottom') to++;
  blocks.splice(to, 0, m);
  save(); render(); renderSide();
});

/* 模块操作 */
function select(id) { if (selId !== id) setTimeout(swapSide, 0); selId = id; tab = 'block'; $$('.block').forEach(x => x.classList.toggle('sel', x.dataset.id === id)); renderSide(); }
function dup(id) { const i = blocks.findIndex(x => x.id === id); const c = { ...clone(blocks[i]), id: uid() }; blocks.splice(i + 1, 0, c); selId = c.id; save(); render(); renderSide(); }
function remove(id) { blocks = blocks.filter(x => x.id !== id); if (selId === id) selId = null; save(); render(); renderSide(); }
function moveBy(id, d) { const i = blocks.findIndex(x => x.id === id), j = i + d; if (j < 0 || j >= blocks.length) return; [blocks[i], blocks[j]] = [blocks[j], blocks[i]]; save(); render(); renderSide(); }
function addBlock(type) { const b = mk(type); const i = selId ? blocks.findIndex(x => x.id === selId) + 1 : blocks.length; blocks.splice(i, 0, b); selId = b.id; tab = 'block'; save(); render(); renderSide(); setTimeout(() => $(`.block[data-id="${b.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80); }

/* ================= 网站添加 / 修改弹窗 ================= */
let tileSave = null;
function openTileModal(title, name, url, onSave) {
  tileSave = onSave;
  $('#modalTitle').textContent = title;
  $('#fName').value = name; $('#fUrl').value = url;
  showAnim($('#modal')); $('#fName').focus();
}
$('#cancel').onclick = () => { closeModal(); };
$('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
$('#tileForm').onsubmit = async (e) => {
  e.preventDefault();
  let url = $('#fUrl').value.trim(); const title = $('#fName').value.trim();
  if (!/^[a-z]+:\/\//i.test(url)) url = 'https://' + url;
  await tileSave(title, url);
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
      ctl = el('button', { className: 'sw' + (v ? ' on' : ''), title: v ? '开' : '关', onclick: (e) => { e.currentTarget.classList.toggle('on'); setTimeout(() => set(!v), 170); } });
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
        spec.clear && v ? el('button', { className: 'mini', title: '恢复默认', innerHTML: ico('reset'), onclick: () => set('') }) : null);
      break;
    }
    case 'cvar': {
      const scope = spec.scope || document.documentElement;
      const cur = v || resolveColor(spec.k, scope);
      const val = el('span', { className: 'val' + (v ? '' : ' def'), textContent: v ? v : '默认' });
      const c = el('input', { type: 'color', value: cur, oninput: () => { val.textContent = c.value; val.classList.remove('def'); set(c.value, true); } });
      ctl = el('div', { className: 'cv' }, c, val, v ? el('button', { className: 'mini', title: '恢复默认', innerHTML: ico('reset'), onclick: () => { delete obj[spec.k]; onChange(spec, false); } }) : null);
      break;
    }
    case 'date':
      ctl = el('input', { type: 'date', value: v || '', onchange: (e) => set(e.target.value) });
      break;
    case 'folders': {
      const cur = Array.isArray(v) ? v : [];
      ctl = el('div', { className: 'fchips' });
      topFolders().then(fs => ctl.replaceChildren(
        el('button', { className: 'fchip' + (cur.length ? '' : ' on'), textContent: '全部', onclick: () => set([]) }),
        ...fs.map(f => el('button', { className: 'fchip' + (cur.includes(f.id) ? ' on' : ''), textContent: f.title,
          onclick: () => set(cur.includes(f.id) ? cur.filter(x => x !== f.id) : [...cur, f.id]) }))));
      break;
    }
    case 'textarea':
      ctl = el('textarea', { value: v, oninput: (e) => set(e.target.value, true) });
      break;
    default:
      ctl = el('input', { type: 'text', value: v ?? '', placeholder: spec.ph || '', oninput: (e) => set(e.target.value, true) });
  }
  return el('div', { className: 'f' }, el('span', { textContent: spec.label }), ctl);
}

const PAGE_FIELDS = [
  ['布局', [
    { k: 'width', label: '内容宽度', t: 'range', min: 480, max: 1600, step: 20, unit: 'px' },
    { k: 'top', label: '顶部距离', t: 'range', min: 0, max: 40, unit: 'vh' },
    { k: 'gap', label: '模块间距', t: 'range', min: 4, max: 80, unit: 'px' },
  ]],
  ['外观', [
    { k: 'mode', label: '配色', t: 'seg', opts: [['tint', '主题色'], ['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']] },
    { k: 'tint', label: '主题色', t: 'color', swatches: ['#199da9', '#3a6df0', '#0f9d58', '#e8710a', '#c2185b', '#7e57c2', '#5f6368'], when: p => p.mode === 'tint' },
    { k: 'accent', label: '强调色', t: 'color', swatches: SWATCHES },
    { k: 'font', label: '字体', t: 'select', opts: Object.entries(FONTS).map(([k, v]) => [k, v[0]]) },
    { k: 'radius', label: '圆角', t: 'range', min: 0, max: 28, unit: 'px' },
    { k: 'glass', label: '毛玻璃卡片', t: 'toggle' },
  ]],
  ['背景', [
    { k: 'bgType', label: '类型', t: 'seg', opts: [['theme', '默认'], ['color', '纯色'], ['gradient', '渐变'], ['image', '图片']] },
    { k: 'bgColor', label: '颜色', t: 'color', when: p => p.bgType === 'color' || p.bgType === 'gradient' },
    { k: 'bgColor2', label: '渐变到', t: 'color', when: p => p.bgType === 'gradient' },
    { k: 'bgAngle', label: '渐变角度', t: 'range', min: 0, max: 360, step: 5, unit: '°', when: p => p.bgType === 'gradient' },
    { k: 'dim', label: '压暗', t: 'range', min: 0, max: 80, unit: '%', when: p => p.bgType === 'image' },
    { k: 'blur', label: '模糊', t: 'range', min: 0, max: 30, unit: 'px', when: p => p.bgType === 'image' },
  ]],
  ['顶栏', null],
  ['其他', [
    { k: 'title', label: '标签页标题', t: 'text' },
    { k: 'hideFab', label: '隐藏编辑按钮', t: 'toggle' },
    { k: 'linkTarget', label: '点击网站 / 书签', t: 'seg', opts: [['new', '新标签页'], ['same', '当前标签页']] },
    { k: 'searchTarget', label: '搜索结果', t: 'seg', opts: [['same', '当前标签页'], ['new', '新标签页']] },
    { k: 'iconSrc', label: '缺图标时', t: 'seg', render: true, opts: [['local', '用字母'], ['site', '向网站获取'], ['google', '再用 Google']] },
  ]],
];

function blockColorFields(b, ch) {
  const keys = [...new Set([...(BLOCK_CV[b.type] || []), ...(b.boxed ? ['--card', '--line'] : [])])];
  if (!keys.length) return null;
  b.colors = b.colors || {};
  const scope = $(`.block[data-id="${b.id}"]`) || document.documentElement;
  return [
    el('h5', { textContent: '颜色（只影响这个模块）' }),
    ...keys.map(k => field({ k, label: CV[k][0], t: 'cvar', scope }, b.colors, ch)),
    Object.keys(b.colors).length ? el('div', { className: 'btns' }, el('button', { className: 'b', textContent: '这个模块恢复默认颜色', onclick: () => { b.colors = {}; ch({}, false); } })) : null,
  ];
}
function renderSide() {
  if (!editing) return;
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const body = $('#sideBody'); body.replaceChildren();
  const put = (...xs) => body.append(...xs.flat().filter(x => x != null));
  const pageChange = (spec, live) => { save(); applyPage(); if (spec.render) { iconMemo.clear(); renderSoon(); renderTopbar(); } if (!live) renderSide(); };

  if (tab === 'page') {
    put(el('h5', { textContent: '布局模板' }),
      el('div', { className: 'btns' }, Object.keys(PRESETS).map(n => el('button', { className: 'b', textContent: n, onclick: () => { blocks = PRESETS[n](); selId = null; save(); render(); } }))),
      el('p', { className: 'hint', textContent: '套用模板会替换当前所有模块（背景和配色不变），便签内容也会清空。' }));
    for (const [g, fs] of PAGE_FIELDS) {
      put(el('h5', { textContent: g }));
      if (g === '顶栏') {
        const t = page.topbar;
        const tch = (spec, live) => { save(); renderTopbar(); if (!live) renderSide(); };
        const TF = [
          { k: 'show', label: '显示顶栏', t: 'toggle' },
          { k: 'bookmarks', label: '书签栏', t: 'toggle', when: x => x.show },
          { k: 'gmail', label: 'Gmail', t: 'toggle', when: x => x.show },
          { k: 'images', label: '图片', t: 'toggle', when: x => x.show },
          { k: 'apps', label: '应用菜单', t: 'toggle', when: x => x.show },
          { k: 'avatar', label: '头像', t: 'toggle', when: x => x.show },
          { k: 'avatarType', label: '头像图片', t: 'seg', opts: [['url', '图片链接'], ['custom', '自己上传'], ['letter', '文字']], when: x => x.show && x.avatar },
          { k: 'avatarUrl', label: '图片链接', t: 'text', ph: 'https://…', when: x => x.show && x.avatar && x.avatarType === 'url' },
          { k: 'letter', label: '头像文字', t: 'text', ph: '不填显示人像图标', when: x => x.show && x.avatar && x.avatarType === 'letter' },
        ];
        for (const s of TF) if (!s.when || s.when(t)) put(field(s, t, tch));
        if (t.show && t.avatar && t.avatarType === 'custom') put(el('div', { className: 'btns' }, el('button', { className: 'b', textContent: avatarImage ? '更换头像' : '选择图片…', onclick: pickAvatar })));
        continue;
      }
      for (const s of fs) if (!s.when || s.when(page)) put(field(s, page, pageChange));
      if (g === '背景' && page.bgType === 'image') {
        put(el('div', { className: 'btns' },
          el('button', { className: 'b', textContent: bgImage ? '更换图片' : '选择图片…', onclick: pickImage }),
          bgImage ? el('button', { className: 'b danger', textContent: '移除图片', onclick: () => { bgImage = ''; chrome.storage.local.remove('bgImage'); applyPage(); renderSide(); } }) : null));
        if (!bgImage) put(el('p', { className: 'hint', textContent: '图片只存在这台电脑上，不会上传。' }));
      }
    }
  }

  if (tab === 'block') {
    const b = blocks.find(x => x.id === selId);
    if (!b) {
      put(el('h5', { textContent: '添加模块' }),
        el('div', { className: 'typegrid' }, Object.entries(TYPES).map(([k, t]) => el('button', { className: 'b', onclick: () => addBlock(k) }, typeIco(k), el('span', { className: 'tn', textContent: t.name }), el('small', { textContent: t.desc })))),
        el('h5', { textContent: '页面上的模块（点击设置）' }),
        el('ul', { className: 'blist' }, blocks.map((x, i) => el('li', { onclick: () => select(x.id) }, typeIco(x.type), TYPES[x.type].name, el('small', { textContent: x.type === 'shortcuts' ? ({ list: '我的快捷方式', top: '最常访问' }[x.source] || x.folder) : x.type === 'text' ? x.text.slice(0, 8) : '' })))),
        el('p', { className: 'hint', textContent: '也可以直接点页面上的模块来选中它；按住模块上方的「⠿ 拖动」可以换位置。' }));
    } else {
      const ch = (spec, live) => { save(); renderSoon(); if (!live) renderSide(); };
      put(
        el('div', { className: 'btns', style: { justifyContent: 'space-between', marginTop: '12px' } },
          el('button', { className: 'b', textContent: '‹ 所有模块', onclick: () => { selId = null; $$('.block.sel').forEach(x => x.classList.remove('sel')); renderSide(); } }),
          el('strong', { textContent: TYPES[b.type].name, style: { alignSelf: 'center' } })),
        el('h5', { textContent: '位置与大小' }), COMMON.map(s => field(s, b, ch)),
        el('h5', { textContent: '内容' }), TYPES[b.type].fields.filter(s => !s.when || s.when(b)).map(s => field(s, b, ch)),
        b.type === 'shortcuts' ? el('p', { className: 'hint', textContent: b.source === 'top' ? '「最常访问」由 Chrome 根据浏览记录自动生成，不能手动编辑。' : b.source === 'bookmarks' ? '在页面上拖动排序、点 × 删除、点名字改名、点「+」添加，改动会同步到这个书签文件夹。' : '「我的快捷方式」是主页自己的列表，跟书签互不影响。在页面上拖动排序、点 × 删除、点名字改名、点「+」添加。' }) : null,
        blockColorFields(b, ch),
        el('h5', { textContent: '操作' }),
        el('div', { className: 'btns' },
          el('button', { className: 'b', textContent: '上移', onclick: () => moveBy(b.id, -1) }),
          el('button', { className: 'b', textContent: '下移', onclick: () => moveBy(b.id, 1) }),
          el('button', { className: 'b', textContent: '复制', onclick: () => dup(b.id) }),
          el('button', { className: 'b danger', textContent: '删除', onclick: () => remove(b.id) })));
    }
  }

  if (tab === 'colors') {
    page.colors = page.colors || {};
    const cch = (spec, live) => { save(); applyPage(); if (!live) renderSide(); };
    put(el('p', { className: 'hint', style: { marginTop: '14px' }, textContent: '这里改的是整页的颜色。显示「默认」的项跟随上面的配色方案；单个模块还可以在「模块」里另外设置自己的颜色。' }),
      el('h5', { textContent: '强调色' }), field({ k: 'accent', label: '强调色', t: 'color', swatches: SWATCHES }, page, cch));
    for (const [g, keys] of CV_GROUPS) {
      put(el('h5', { textContent: g }), keys.map(k => field({ k, label: CV[k][0], t: 'cvar' }, page.colors, cch)));
    }
    let armed = false;
    const reset = el('button', { className: 'b danger', textContent: '所有颜色恢复默认', onclick: () => {
      if (!armed) { armed = true; reset.textContent = '再点一次确认'; setTimeout(() => { armed = false; reset.textContent = '所有颜色恢复默认'; }, 3000); return; }
      page.colors = {}; blocks.forEach(b => { b.colors = {}; }); save(); render(); renderSide();
    } });
    put(el('h5', { textContent: '重置' }), el('div', { className: 'btns' }, reset));
  }

  if (tab === 'more') {
    let armed = false;
    const reset = el('button', { className: 'b danger', textContent: '恢复默认', onclick: () => {
      if (!armed) { armed = true; reset.textContent = '再点一次确认'; setTimeout(() => { armed = false; reset.textContent = '恢复默认'; }, 3000); return; }
      page = clone(DEFAULT_PAGE); blocks = PRESETS['Chrome 风格'](); bgImage = ''; selId = null;
      chrome.storage.local.remove('bgImage'); save(); render(); renderSide();
    } });
    put(
      el('h5', { textContent: '备份与迁移' }),
      el('div', { className: 'btns' },
        el('button', { className: 'b', textContent: '导出配置', onclick: exportCfg }),
        el('button', { className: 'b', textContent: '导入配置…', onclick: importCfg })),
      el('p', { className: 'hint', textContent: '导出的文件包含布局、配色、便签、待办和背景图，可以在别的电脑上导入。' }),
      el('h5', { textContent: '同步' }),
      field({ k: 'sync', label: '跟随账号同步', t: 'toggle' }, page, () => { save(); if (page.sync) setTimeout(pushSync, 300); renderSide(); }),
      el('p', { className: 'hint', textContent: '打开后，布局、配色、快捷方式、便签和待办会通过 Chrome 账号同步（背景图和头像太大，不同步）。另一台电脑需要登录同一个 Chrome 账号，并从同样的位置（文稿 › 我的主页）加载这个扩展。' + (syncErr ? '　上次同步失败：' + syncErr : '') }),
      el('h5', { textContent: '重置' }), el('div', { className: 'btns' }, reset),
      el('h5', { textContent: '关于' }),
      el('div', { className: 'about' }, el('img', { src: 'icons/icon48.png', alt: '' }), el('div', {},
        el('strong', { textContent: 'Homebase' }), el('small', { textContent: `版本 ${chrome.runtime.getManifest?.().version || ''} · 点工具栏上的图标可以把当前网页加到主页` }))),
      el('h5', { textContent: '快捷键' }),
      el('p', { className: 'hint', textContent: '/ ：跳到搜索框　　⌘Z / ⇧⌘Z：撤销 / 重做（编辑时）　　Esc：关闭弹窗 / 退出编辑　　搜索框里：↑ ↓ 选择，Tab 补全' }));
  }
}
const TAB_ICON = { page: 'layout', block: 'blocks', colors: 'palette', more: 'more' };
$$('.tabs button').forEach(b => b.prepend(icoEl(TAB_ICON[b.dataset.tab])));
$$('.tabs button').forEach(b => b.onclick = () => { if (tab === b.dataset.tab) return; tab = b.dataset.tab; renderSide(); swapSide(); });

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
    shrinkImage(file, 160, 160).then(url => { avatarImage = url; chrome.storage.local.set({ avatarImage }); renderTopbar(); renderSide(); });
  });
}
function pickImage() {
  pickFile('image/*', (file) => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    shrinkImage(file, screen.width * dpr, screen.height * dpr).then(url => {
      bgImage = url; page.bgType = 'image'; chrome.storage.local.set({ bgImage }); save(); applyPage(); renderSide();
      const after = Math.round(url.length * 0.75);
      if (after < file.size * 0.9) toast(`背景图已压缩：${kb(file.size)} → ${kb(after)}`);
    });
  });
}
function exportCfg() {
  const blob = new Blob([JSON.stringify({ app: 'Homebase', v: 2, page, blocks, bgImage }, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'homebase-config.json' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function importCfg() {
  pickFile('application/json,.json', async (file) => {
    try {
      const d = JSON.parse(await file.text());
      if (!Array.isArray(d.blocks)) throw new Error('不是 Homebase 的配置文件');
      page = { ...clone(DEFAULT_PAGE), ...d.page };
      page.topbar = { ...clone(DEFAULT_PAGE.topbar), ...(d.page?.topbar || {}) };
      blocks = d.blocks.filter(b => TYPES[b.type]).map(b => ({ ...clone(TYPES[b.type].def), ...b, id: b.id || uid() }));
      bgImage = d.bgImage || '';
      bgImage ? chrome.storage.local.set({ bgImage }) : chrome.storage.local.remove('bgImage');
      selId = null; save(); render(); renderSide();
    } catch (err) {
      $('#sideBody').prepend(el('p', { className: 'hint', style: { color: '#d93025' }, textContent: '导入失败：' + err.message }));
    }
  });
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
  editing = on;
  document.body.classList.toggle('editing', on);
  if (on) showAnim($('#side')); else hideAnim($('#side'), 220);
  setTimeout(() => fitBar($('.tb-left')), 320);
  if (!on) selId = null;
  render(); renderSide();
}
$('#editBtn').onclick = () => setEditing(true);
$('#doneBtn').onclick = () => setEditing(false);
$('#undoBtn').onclick = undo;
$('#redoBtn').onclick = redo;
document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  const typing = e.target.matches?.('textarea, select, [contenteditable=true], [contenteditable=plaintext-only], input:not([type=range]):not([type=color]):not([type=checkbox]):not([type=file])');
  if (mod && !e.altKey && e.key.toLowerCase() === 'z' && editing && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y' && editing && !typing) { e.preventDefault(); redo(); return; }
  if (e.key === '/' && !mod && !typing && $('#modal').hidden) {
    const inp = $('.search input');
    if (inp) { e.preventDefault(); inp.focus(); inp.select(); }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (menus.length) { closeMenus(0); return; }
  if (!$('#modal').hidden) closeModal();
  else if (editing) setEditing(false);
});
$('#page').addEventListener('click', (e) => { if (editing && !e.target.closest('.block')) { selId = null; $$('.block.sel').forEach(x => x.classList.remove('sel')); renderSide(); } });

/* ================= 链接打开方式 ================= */
function openUrl(url, where) {
  if (where === 'new') {
    if (chrome.tabs?.create) chrome.tabs.create({ url, active: true });
    else window.open(url, '_blank', 'noopener');
  } else location.href = url;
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

/* ================= 启动 ================= */
['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered'].forEach(ev => BM[ev].addListener(renderSoon));
chrome.storage.local.get(['layout', 'bgImage', 'cfg', 'avatarImage']).then(async ({ layout, bgImage: img, cfg, avatarImage: av }) => {
  /* 第一次打开时，如果扩展文件夹里有 import.local.json（导出的配置），自动导入。换文件夹 / 换电脑时用 */
  if (!layout?.blocks && !cfg) {
    const d = await fetch('import.local.json').then(r => r.ok ? r.json() : null).catch(() => null);
    if (d && Array.isArray(d.blocks)) {
      layout = { page: d.page, blocks: d.blocks, savedAt: Date.now() };
      if (d.bgImage) { img = d.bgImage; chrome.storage.local.set({ bgImage: img }); }
      if (d.avatarImage) { av = d.avatarImage; chrome.storage.local.set({ avatarImage: av }); }
      if (Array.isArray(d.searchHist)) chrome.storage.local.set({ searchHist: d.searchHist });
      chrome.storage.local.set({ layout });
    }
  }
  if (layout?.page?.sync !== false) {
    const remote = await pullSync();
    if (remote && remote.savedAt > (layout?.savedAt || 0)) { layout = remote; setTimeout(() => chrome.storage.local.set({ layout: { page, blocks, savedAt } }), 0); }
    else if (layout?.blocks && (!remote || remote.savedAt < (layout.savedAt || 0))) setTimeout(pushSync, 3000);
  }
  savedAt = layout?.savedAt || 0;
  avatarImage = av || '';
  if (layout?.blocks) {
    page = { ...clone(DEFAULT_PAGE), ...layout.page };
    page.topbar = { ...clone(DEFAULT_PAGE.topbar), ...(layout.page?.topbar || {}) };
    if (!layout.page?.v23) { Object.assign(page, { mode: 'tint', tint: '#199da9', accent: '#199da9', bgType: 'theme', v23: true }); setTimeout(save, 0); }
    blocks = layout.blocks.filter(b => TYPES[b.type]).map(b => ({ ...clone(TYPES[b.type].def), ...b, ...(b.type === 'shortcuts' && !b.source ? { source: 'list', links: clone(DEFAULT_LINKS) } : {}) }));
    blocks.forEach(b => { if (b.type === 'search' && !b.v28) { b.recentCount = 0; b.v28 = true; } });
    if (layout.savedAt) savedAt = layout.savedAt;
    if (page.topbar.avatarType === 'google') page.topbar.avatarType = 'url';
    if (page.netIcons) page.iconSrc = 'google';
    delete page.netIcons;
  } else if (cfg) { // 从第一版迁移
    blocks = [mk('clock'), mk('search'), mk('shortcuts', { source: 'bookmarks', folder: cfg.folder || '' })];
    if (cfg.showFolders !== false) blocks.push(mk('folders', { exclude: cfg.folder || '' }));
  }
  if (!layout?.blocks && !cfg && chrome.topSites) {
    try {
      const top = (await chrome.topSites.get()).filter(t => /^https?:/.test(t.url)).slice(0, 10);
      const sb = blocks.find(b => b.type === 'shortcuts' && b.source === 'list');
      if (sb && top.length) sb.links = top.map(t => ({ title: (t.title || new URL(t.url).hostname).split(/ [-–—|·] /)[0].slice(0, 24), url: t.url }));
      setTimeout(save, 0);
    } catch (_) {}
  }
  bgImage = img || '';
  lastSnap = snap(); updateUndoBtns();
  await loadIconStore().catch(() => {});
  render();
  if (location.hash === '#edit') { history.replaceState(null, '', location.pathname); setTimeout(() => setEditing(true), 150); }
});
