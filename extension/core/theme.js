/* 主题（HB-008）：把视觉设置和布局、内容分开。
 *
 * 主题只管 page 上的视觉字段（THEME_KEYS）：配色模式、主题色、强调色、字体、圆角、毛玻璃、背景、整页的部件颜色（page.colors）。
 * 不管：模块树（模块、位置、快捷方式、便签、待办）、模块自己的颜色（node.colors）、自定义 CSS、界面语言、
 * 链接打开方式等其他设置、背景图片文件本身。
 *
 * 主题文件格式 v1：
 *   { kind: 'theme', v: 1, id?: 'a-z0-9-', name?: string,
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
    tint: { color: true }, accent: { color: true },
    font: { font: true },
    radius: { num: [0, 28] },
    glass: { bool: true },
    bgType: { enum: ['theme', 'color', 'gradient', 'image'] },
    bgColor: { color: true }, bgColor2: { color: true },
    bgAngle: { num: [0, 360] }, dim: { num: [0, 80] }, blur: { num: [0, 30] },
    colors: { vars: true },
  };
  const DEFAULT_FONTS = ['system', 'serif', 'kai', 'round', 'mono'];
  const MAX_NAME = 60;

  /* 随扩展一起提供的主题（离线可用）。名字是中文原文，界面上经 i18n 翻译。
     深色主题的强调色要同时满足：在深色卡片上当文字用 ≥ 4.5，加深 25% 后当白字底色 ≥ 4.5（场景测试 theme-contrast 检查） */
  const BUILTIN = [
    { kind: 'theme', v: 1, id: 'classic', name: '默认', tokens: { mode: 'tint', tint: '#199da9', accent: '#199da9', font: 'system', radius: 14, glass: false, bgType: 'theme' } },
    { kind: 'theme', v: 1, id: 'night', name: '夜间', tokens: { mode: 'dark', accent: '#2fa8b5', font: 'system', radius: 14, glass: false, bgType: 'theme' } },
    { kind: 'theme', v: 1, id: 'paper', name: '纸张', tokens: { mode: 'tint', tint: '#a67c52', accent: '#9c4a1f', font: 'serif', radius: 4, glass: false, bgType: 'theme' } },
    { kind: 'theme', v: 1, id: 'glass', name: '毛玻璃', tokens: { mode: 'dark', accent: '#6b9cf0', font: 'system', radius: 18, glass: true, bgType: 'gradient', bgColor: '#1e3c72', bgColor2: '#6a3093', bgAngle: 135 } },
  ];

  /* 颜色只接受：#rgb / #rgba / #rrggbb / #rrggbbaa、rgb() / rgba() / hsl() / hsla()（括号里只有数字、%、deg、空格、逗号、斜杠）、transparent。
     url()、var()、分号、花括号这类能把 CSS 带偏的写法都不接受 */
  const COLOR = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|(rgba?|hsla?)\((\s*[-+]?[0-9.]+(%|deg)?\s*[,/]?){3,4}\s*\)|transparent)$/i;
  const isColor = (v) => typeof v === 'string' && v.length <= 80 && COLOR.test(v.trim());
  const VAR = /^--[a-z][a-z0-9-]{0,30}$/;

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
      else if (s.color) { if (isColor(v)) tokens[k] = v.trim(); else errors.push(`${k} 不是颜色`); }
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

  return { THEME_KEYS, BG_KEYS, BUILTIN, isColor, extract, validate, apply, matches, moduleColorCount, clearModuleColors, toFile };
});
