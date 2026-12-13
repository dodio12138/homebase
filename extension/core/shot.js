/* 布局截图分享（HB-040）：把页面画成 PNG 的纯函数部分。
 * 截图在页面里自己画：克隆页面 → 放进 SVG 的 foreignObject → 画到 canvas → PNG。不用截屏权限，也不联网。
 * SVG 当图片用时不会去加载任何外部资源；这里再把外部地址都去掉，免得图片里留下网址，也免得画布被「污染」不能导出。
 *
 *   HBShot.cleanCss(css)          去掉 @import 和不是 data: 的 url(…)（换成 none）
 *   HBShot.cleanUrl(u)            data:image/… 留下，其他返回 ''
 *   HBShot.size(w, h, dpr)        截图尺寸：宽高取整，高最多 MAX_H，像素比 1–2
 *   HBShot.wrap(xhtml, w, h)      包成 SVG 字符串
 *   HBShot.fileName(mode, date)   homebase-screenshot-2026-12-13.png / homebase-preview-…
 *   HBShot.findLeaks(markup, list) 列出 markup 里出现的字符串（测试和下载前自查用）
 *   HBShot.privateStrings(root, page, fields) 布局里的私人字符串：网址整条；自己写的文字按行、至少 MIN_TEXT 个字（太短的会和界面文字撞上）。
 *     列表里的对象（网站、待办）只取网址和 text，不取网站名字（「Google」这种名字界面上本来就有）
 *     fields 是 HBBackup.PRIVATE_FIELDS（{ 模块类型: [字段] }）；截图的 markup 里出现其中任何一条就不给下载
 * 页面里是 HBShot；Node 里 require。 */
(function (g) {
  'use strict';
  const MAX_H = 4000;
  const DATA_IMG = /^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i;
  const cleanUrl = (u) => typeof u === 'string' && DATA_IMG.test(u.trim()) ? u.trim() : '';
  function cleanCss(css) {
    if (typeof css !== 'string') return '';
    return css
      .replace(/@import[^;]*;?/gi, '')
      .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (m, q, u) => (cleanUrl(u) ? m : 'none'));
  }
  function size(w, h, dpr) {
    const W = Math.max(1, Math.round(+w || 0)), H = Math.max(1, Math.min(MAX_H, Math.round(+h || 0)));
    const r = Math.min(2, Math.max(1, +dpr || 1));
    return { w: W, h: H, dpr: r, pw: Math.round(W * r), ph: Math.round(H * r) };
  }
  const wrap = (xhtml, w, h) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
  function fileName(mode, date = new Date()) {
    const d = new Date(date), p = (n) => String(n).padStart(2, '0');
    const day = isNaN(d) ? 'shot' : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    return `homebase-${mode === 'preview' ? 'preview' : 'screenshot'}-${day}.png`;
  }
  const MIN_TEXT = 6;
  function privateStrings(root, page, fields) {
    const out = new Set();
    const add = (s) => {
      if (typeof s !== 'string') return;
      for (const line of s.split(/\r?\n/)) {
        const t = line.trim();
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) out.add(t);
        else if (t.length >= MIN_TEXT) out.add(t);
      }
    };
    const isUrl = (s) => typeof s === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(s.trim());
    const deep = (v, d = 0) => {
      if (d > 4 || v == null) return;
      if (typeof v === 'string') return add(v);
      if (Array.isArray(v)) return v.forEach(x => deep(x, d + 1));
      if (typeof v === 'object') for (const [k, x] of Object.entries(v)) {
        if (k === 'text' || isUrl(x)) add(x); else if (x && typeof x === 'object') deep(x, d + 1);
      }
    };
    const walk = (n, d = 0) => {
      if (!n || typeof n !== 'object' || d > 60) return;
      for (const k of (fields && fields[n.type]) || []) deep(n[k]);
      if (Array.isArray(n.kids)) n.kids.forEach(k => walk(k, d + 1));
    };
    walk(root);
    if (page && typeof page.title === 'string') add(page.title);
    return [...out];
  }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const findLeaks = (markup, list) => { const m = String(markup); return (Array.isArray(list) ? list : []).filter(x => typeof x === 'string' && x && (m.includes(x) || m.includes(esc(x)))); };
  const api = { MAX_H, MIN_TEXT, cleanCss, cleanUrl, size, wrap, fileName, findLeaks, privateStrings };
  g.HBShot = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
