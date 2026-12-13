/* 主题（HB-008）：把视觉设置和布局、内容分开。
 *
 * 主题只管 page 上的视觉字段（THEME_KEYS）：配色模式、主题色、强调色、字体、圆角、毛玻璃、背景、整页的部件颜色（page.colors）。
 * 不管：模块树（模块、位置、快捷方式、便签、待办）、模块自己的颜色（node.colors）、自定义 CSS、界面语言、
 * 链接打开方式等其他设置、背景图片文件本身。
 *
 * 主题文件格式 v1：
 *   { kind: 'theme', v: 1, id?: 'a-z0-9-', name?: string, desc?: string,
 *     tokens: { mode, tint, accent, font, radius, glass, bgType, bgColor, bgColor2, bgAngle, dim, blur, colors } }
 * tokens 里没写的字段用默认值：套用一个主题的结果只取决于这个主题，不会留下上一个主题的设置。
 *
 * 页面和 Node 测试共用：浏览器里是 globalThis.HBTheme，Node 里 require。不依赖 DOM 和 chrome.*。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HBTheme = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const THEME_KEYS = ['mode', 'tint', 'accent', 'font', 'radius', 'glass', 'bgType', 'bgColor', 'bgColor2', 'bgAngle', 'dim', 'blur', 'colors'];
  const BG_KEYS = ['bgType', 'bgColor', 'bgColor2', 'bgAngle', 'dim', 'blur'];
  const SPEC = {
    mode: { enum: ['tint', 'auto', 'light', 'dark'] },
    tint: { hex: true }, accent: { hex: true },
    font: { font: true },
    radius: { num: [0, 28] },
    glass: { bool: true },
    bgType: { enum: ['theme', 'color', 'gradient', 'image'] },
    bgColor: { hex: true }, bgColor2: { hex: true },
    bgAngle: { num: [0, 360] }, dim: { num: [0, 80] }, blur: { num: [0, 30] },
    colors: { vars: true },
  };
  const DEFAULT_FONTS = ['system', 'serif', 'kai', 'round', 'mono'];
  const MAX_NAME = 60, MAX_DESC = 200;

  /* 随扩展一起提供的主题（离线可用）。名字和说明是中文原文，界面上经 i18n 翻译。
     深色主题的强调色要同时满足：在深色卡片上当文字用 ≥ 4.5，加深 25% 后当白字底色 ≥ 4.5（场景测试 theme-contrast 检查） */
  const BUILTIN = [
    { kind: 'theme', v: 1, id: 'default', name: '默认', desc: '青色调，Homebase 的默认样子', tokens: { mode: 'tint', tint: '#199da9', accent: '#199da9', font: 'system', radius: 14, glass: false, bgType: 'theme' } },
    { kind: 'theme', v: 1, id: 'classic', name: '经典', desc: '白底蓝色，接近 Chrome 自带的新标签页', tokens: { mode: 'light', accent: '#1a73e8', font: 'system', radius: 12, glass: false, bgType: 'color', bgColor: '#ffffff',
      colors: { '--fg': '#202124', '--muted': '#5f6368', '--card': '#ffffff', '--line': '#dadce0', '--tile': '#f1f3f4', '--hover': 'rgba(60,64,67,.08)' } } },
    { kind: 'theme', v: 1, id: 'night', name: '夜间', desc: '深灰底，晚上不刺眼', tokens: { mode: 'dark', accent: '#2fa8b5', font: 'system', radius: 14, glass: false, bgType: 'theme' } },
    { kind: 'theme', v: 1, id: 'paper', name: '纸张', desc: '暖色纸面、衬线字体', tokens: { mode: 'tint', tint: '#a67c52', accent: '#9c4a1f', font: 'serif', radius: 4, glass: false, bgType: 'theme' } },
    { kind: 'theme', v: 1, id: 'glass', name: '毛玻璃', desc: '渐变背景上的半透明卡片', tokens: { mode: 'dark', accent: '#6b9cf0', font: 'system', radius: 18, glass: true, bgType: 'gradient', bgColor: '#1e3c72', bgColor2: '#6a3093', bgAngle: 135,
      colors: { '--muted': '#cfcfe0' } } }, // 直接放在渐变上的次要文字：默认灰色在紫色那头只有 3.3
    { kind: 'theme', v: 1, id: 'swiss', name: '瑞士网格', desc: '黑白排版、细黑边框、直角，只用一种红色强调', tokens: { mode: 'light', accent: '#d52b1e', font: 'system', radius: 0, glass: false, bgType: 'color', bgColor: '#ffffff',
      colors: { '--fg': '#111111', '--muted': '#595959', '--card': '#ffffff', '--line': '#111111', '--tile': '#f2f2f2', '--hover': 'rgba(0,0,0,.06)' } } },
    { kind: 'theme', v: 1, id: 'terminal', name: '终端', desc: '黑底绿字、等宽字体，像命令行', tokens: { mode: 'dark', accent: '#37a35f', font: 'mono', radius: 2, glass: false, bgType: 'color', bgColor: '#0b0d0b',
      colors: { '--fg': '#c9f2c9', '--muted': '#8fbf8f', '--card': '#121812', '--line': '#2a3d2a', '--tile': '#172117', '--hover': 'rgba(55,163,95,.14)' } } },
  ];

  /* 颜色只接受：#rgb / #rgba / #rrggbb / #rrggbbaa、rgb() / rgba() / hsl() / hsla()（括号里只有数字、%、deg、空格、逗号、斜杠）、transparent。
     url()、var()、分号、花括号这类能把 CSS 带偏的写法都不接受 */
  const COLOR = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|(rgba?|hsla?)\((\s*[-+]?[0-9.]+(%|deg)?\s*[,/]?){3,4}\s*\)|transparent)$/i;
  const isColor = (v) => typeof v === 'string' && v.length <= 80 && COLOR.test(v.trim());
  const VAR = /^--[a-z][a-z0-9-]{0,30}$/;
  /* 主题色、强调色、背景色要用 #rrggbb：页面上的取色器只认这种写法，主题色还要拿来算浅色和深色 */
  const HEX6 = /^#[0-9a-f]{6}$/i;

  const clone = (o) => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  const pick = (page, keys) => { const t = {}; for (const k of keys) if (page && page[k] !== undefined) t[k] = clone(page[k]); return t; };

  /* 当前页面的视觉字段 */
  const extract = (page) => pick(page, THEME_KEYS);

  /* 校验主题文件：返回 { ok, theme, errors }。opts.fonts：可用的字体；opts.cssVars：可以改的 CSS 变量。
     不认识的字段、不合格的值丢掉并记进 errors（不整个拒绝）；一个能用的字段都没有时 ok 为 false */
  function validate(obj, opts = {}) {
    const errors = [];
    const fonts = opts.fonts || DEFAULT_FONTS;
    const vars = opts.cssVars ? new Set(opts.cssVars) : null;
    const no = (m) => ({ ok: false, theme: null, errors: [m] });
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return no('不是主题文件');
    if (obj.kind !== 'theme') return no('不是主题文件（kind 不是 theme）');
    if (obj.v !== 1) return no(`不支持的主题版本：${String(obj.v).slice(0, 20)}`);
    const src = obj.tokens;
    if (!src || typeof src !== 'object' || Array.isArray(src)) return no('主题里没有 tokens');
    const tokens = {};
    for (const [k, v] of Object.entries(src)) {
      const s = SPEC[k];
      if (!s) { errors.push(`不认识的字段：${k.slice(0, 30)}`); continue; }
      if (s.enum) { if (s.enum.includes(v)) tokens[k] = v; else errors.push(`${k} 的值不对`); }
      else if (s.hex) { if (typeof v === 'string' && HEX6.test(v.trim())) tokens[k] = v.trim().toLowerCase(); else errors.push(`${k} 不是 #rrggbb 颜色`); }
      else if (s.font) { if (fonts.includes(v)) tokens[k] = v; else errors.push('没有这个字体'); }
      else if (s.num) { if (typeof v === 'number' && Number.isFinite(v)) tokens[k] = Math.min(s.num[1], Math.max(s.num[0], v)); else errors.push(`${k} 不是数字`); }
      else if (s.bool) { if (typeof v === 'boolean') tokens[k] = v; else errors.push(`${k} 不是 true / false`); }
      else if (s.vars) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) { errors.push('colors 不是对象'); continue; }
        const c = {};
        for (const [n, cv] of Object.entries(v)) {
          if (!VAR.test(n) || (vars && !vars.has(n))) { errors.push(`不能改的颜色：${n.slice(0, 30)}`); continue; }
          if (cv === '' || cv == null) continue;
          if (isColor(cv)) c[n] = cv.trim(); else errors.push(`${n} 不是颜色`);
        }
        tokens.colors = c;
      }
    }
    if (!Object.keys(tokens).length) return { ok: false, theme: null, errors: errors.length ? errors : ['主题是空的'] };
    const theme = { kind: 'theme', v: 1, tokens };
    if (typeof obj.id === 'string' && /^[a-z0-9-]{1,40}$/.test(obj.id)) theme.id = obj.id;
    if (typeof obj.name === 'string' && obj.name.trim()) theme.name = obj.name.trim().slice(0, MAX_NAME);
    if (typeof obj.desc === 'string' && obj.desc.trim()) theme.desc = obj.desc.trim().slice(0, MAX_DESC);
    return { ok: true, theme, errors };
  }

  /* 套用主题，返回新的 page；不修改传入的 page。
     只换 THEME_KEYS（主题没写的用 defaults 里的值），其他字段原样保留。
     opts.keepBackground：保留现在的背景（用户自己的背景图片）。
     主题文件不带图片：主题要「图片背景」而这里没有在用图片时，换成默认背景 */
  function apply(page, theme, defaults, opts = {}) {
    const out = clone(page) || {};
    const base = pick(defaults || {}, THEME_KEYS);
    const tk = (theme && theme.tokens) || {};
    for (const k of THEME_KEYS) {
      if (opts.keepBackground && BG_KEYS.includes(k)) continue;
      if (tk[k] !== undefined) out[k] = clone(tk[k]);
      else if (base[k] !== undefined) out[k] = clone(base[k]);
    }
    if (out.bgType === 'image' && (page || {}).bgType !== 'image') out.bgType = 'theme';
    return out;
  }

  /* 现在的页面是不是这个主题（opts 同 apply） */
  function matches(page, theme, defaults, opts = {}) {
    return stable(extract(apply(page, theme, defaults, opts))) === stable(extract(page));
  }
  function stable(o) {
    if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
    if (o && typeof o === 'object') return '{' + Object.keys(o).sort().filter(k => o[k] !== '' && o[k] != null).map(k => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
    return JSON.stringify(o);
  }

  /* 模块自己的颜色（node.colors）。默认套用主题时不动；用户勾选「同时清除」时才清。不用递归，深的树也不会栈溢出 */
  function eachNode(root, fn) {
    const stack = root ? [root] : [];
    while (stack.length) {
      const n = stack.pop();
      if (!n || typeof n !== 'object') continue;
      fn(n);
      if (Array.isArray(n.kids)) for (const k of n.kids) stack.push(k);
    }
  }
  const hasColors = (n) => !!n.colors && typeof n.colors === 'object' && Object.values(n.colors).some(Boolean);
  function moduleColorCount(root) { let c = 0; eachNode(root, n => { if (hasColors(n)) c++; }); return c; }
  function clearModuleColors(root) { let c = 0; eachNode(root, n => { if (hasColors(n)) { n.colors = {}; c++; } }); return c; }

  /* 当前页面导出成主题文件（主题库、导入导出用，HB-016）。不带背景图片 */
  function toFile(page, { id, name } = {}) {
    const t = { kind: 'theme', v: 1, tokens: extract(page) };
    if (t.tokens.bgType === 'image') { t.tokens.bgType = 'theme'; delete t.tokens.dim; delete t.tokens.blur; }
    if (id) t.id = id;
    if (name) t.name = String(name).slice(0, MAX_NAME);
    return t;
  }

  /* ---------- 主题库（HB-016） ---------- */

  /* 导入的文件是什么：'theme' 主题文件；'too-new' 更新版本的主题文件；'backup' 完整备份；'module' 单个模块；'other' 别的 */
  function classify(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return 'other';
    if (d.kind === 'theme') return (typeof d.v === 'number' && d.v > 1) || (typeof d.tpl === 'number' && d.tpl > 1) ? 'too-new' : 'theme';
    if (d.kind === 'module' || d.kind === 'component') return 'module'; // component：HB-034 的组件模板
    if (d.kind === 'backup' || (d.root && typeof d.root === 'object') || Array.isArray(d.blocks)) return 'backup';
    return 'other';
  }

  /* 我的主题：存在 chrome.storage.local 的 myThemes 里，每项是校验过的主题文件，再加 at（保存时间）。
     id 以 u- 开头，不和内置主题重名，也不互相重复 */
  const MAX_LIB = 50;
  const newId = (taken) => { let id; do id = 'u-' + Math.random().toString(36).slice(2, 10); while (taken.has(id)); return id; };
  function libraryEntry(theme, { name, at = 0, taken = new Set() } = {}) {
    const e = { kind: 'theme', v: 1, id: theme.id && /^u-/.test(theme.id) && !taken.has(theme.id) ? theme.id : newId(taken),
      name: String(name || theme.name || '').trim().slice(0, MAX_NAME) };
    if (theme.desc) e.desc = theme.desc;
    e.tokens = clone(theme.tokens); e.at = Number.isFinite(at) ? at : 0;
    return e;
  }
  /* 读进来的列表（存储里的、备份里的）：重新校验每一项，坏掉的丢掉，重复的 id 换新，最多 MAX_LIB 项 */
  function cleanLibrary(list, opts = {}) {
    if (!Array.isArray(list)) return [];
    const out = [], taken = new Set();
    for (const x of list) {
      if (out.length >= MAX_LIB) break;
      const r = validate(x, opts);
      if (!r.ok) continue;
      const e = libraryEntry(r.theme, { name: r.theme.name, at: x.at, taken });
      if (!e.name) e.name = 'Theme';
      taken.add(e.id); out.push(e);
    }
    return out;
  }
  /* 导出成文件：去掉只在这台电脑上有意义的 at */
  const entryFile = (e) => { const f = clone(e); delete f.at; return f; };

  /* ---------- 日夜主题规则（HB-023） ----------
   * 存在 page.dayNight（跟布局一起保存、同步），默认关闭：
   *   { on, by: 'system' 跟随系统深浅色 | 'time' 按时间, dayAt, nightAt: 'HH:MM', day, night, last }
   * day / night：内置主题的 id，或者一份主题副本 { id, name, tokens }（我的主题只存在这台电脑上，存副本才能在别的电脑上用）。
   * last：上一次按规则切到的是 'day' 还是 'night'。只有算出来的时段和 last 不一样时才切换，
   * 所以中间手动换的主题一直保留到下一次切换（手动覆盖）。 */
  const RULE_DEF = { on: false, by: 'system', dayAt: '07:00', nightAt: '19:00', day: 'default', night: 'night', last: '' };
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  function ruleTheme(v, opts) {
    if (typeof v === 'string') return BUILTIN.some(t => t.id === v) ? v : null;
    if (!isObj(v)) return null;
    const r = validate({ kind: 'theme', v: 1, id: v.id, name: v.name, tokens: v.tokens }, opts);
    if (!r.ok) return null;
    return { id: r.theme.id || '', name: r.theme.name || '', tokens: r.theme.tokens };
  }
  /* 读进来的规则：不合格的字段换成默认值；不是对象时返回默认（关闭） */
  function cleanRule(r, opts = {}) {
    const o = clone(RULE_DEF);
    if (!isObj(r)) return o;
    if (typeof r.on === 'boolean') o.on = r.on;
    if (r.by === 'system' || r.by === 'time') o.by = r.by;
    for (const k of ['dayAt', 'nightAt']) if (typeof r[k] === 'string' && HHMM.test(r[k])) o[k] = r[k];
    for (const k of ['day', 'night']) { const t = ruleTheme(r[k], opts); if (t) o[k] = t; }
    if (r.last === 'day' || r.last === 'night') o.last = r.last;
    return o;
  }
  const minutes = (hhmm) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3);
  /* 现在是白天还是夜间。now：Date；dark：系统是不是深色（by 为 system 时用）。
   * 按时间时：白天从 dayAt 开始，到 nightAt 结束；可以跨午夜（dayAt 晚于 nightAt）；两个时间一样时一直是白天 */
  function slotAt(rule, { now = new Date(), dark = false } = {}) {
    if (rule.by === 'system') return dark ? 'night' : 'day';
    const m = now.getHours() * 60 + now.getMinutes(), d = minutes(rule.dayAt), n = minutes(rule.nightAt);
    if (d === n) return 'day';
    const inDay = d < n ? m >= d && m < n : m >= d || m < n;
    return inDay ? 'day' : 'night';
  }
  /* 按时间时，到下一次切换还有多少毫秒（至少 1 秒）；跟随系统或两个时间一样时返回 null */
  function nextSwitch(rule, now = new Date()) {
    if (rule.by !== 'time' || rule.dayAt === rule.nightAt) return null;
    let best = null;
    for (const t of [rule.dayAt, rule.nightAt]) {
      const at = new Date(now); at.setHours(+t.slice(0, 2), +t.slice(3), 0, 0);
      if (at <= now) at.setDate(at.getDate() + 1);
      const ms = at - now; if (best == null || ms < best) best = ms;
    }
    return Math.max(1000, best);
  }
  /* 现在要不要按规则切换：返回要换的时段（'day' | 'night'），不用换时返回 null */
  function dueSlot(rule, env) {
    if (!rule || !rule.on) return null;
    const s = slotAt(rule, env);
    return s === rule.last ? null : s;
  }
  /* 规则里的主题 → 主题文件（内置主题按 id 找；找不到返回 null） */
  function ruleThemeFile(v) {
    if (typeof v === 'string') return BUILTIN.find(t => t.id === v) || null;
    return isObj(v) && isObj(v.tokens) ? { kind: 'theme', v: 1, id: v.id, name: v.name, tokens: v.tokens } : null;
  }

  return { THEME_KEYS, BG_KEYS, BUILTIN, MAX_LIB, isColor, extract, validate, apply, matches, moduleColorCount, clearModuleColors, toFile,
    classify, libraryEntry, cleanLibrary, entryFile, RULE_DEF, cleanRule, slotAt, nextSwitch, dueSlot, ruleThemeFile };
});
