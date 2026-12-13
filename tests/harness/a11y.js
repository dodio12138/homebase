/* 无障碍检查（HB-014）：在页面里运行，返回发现的问题。测试场景和手动检查都用它。
 *   __hbA11y.unnamed(root)    可以操作、却没有可读名称的元素（读屏软件只会念「按钮」）
 *   __hbA11y.noAlt(root)      没有 alt 的图片
 *   __hbA11y.focusRing(el)    键盘聚焦时有没有看得见的焦点框
 *   __hbA11y.lowContrast(root, min)  文字和背景的对比度低于 min 的元素（WCAG AA 正文是 4.5）
 *   __hbA11y.overflowX()      页面是否横向溢出 */
(function () {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden],[aria-hidden=true],[inert]'); };
  const desc = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') +
    (el.closest('.node') ? ' @' + el.closest('.node').dataset.type : '');
  function nameOf(el) {
    const by = el.getAttribute('aria-labelledby');
    if (by) return by.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
    const n = el.getAttribute('aria-label') || el.getAttribute('title') || '';
    if (n.trim()) return n.trim();
    if (el.labels && el.labels.length) return [...el.labels].map(l => l.textContent).join(' ').trim();
    // 下拉框的名字来自标签，不是选项文字（读屏软件不会把选项当名字念）
    const t = el.tagName === 'SELECT' ? '' : (el.innerText || el.textContent || '').trim();
    if (t) return t;
    const img = el.querySelector('img[alt]:not([alt=""]), svg[aria-label]');
    if (img) return img.getAttribute('alt') || img.getAttribute('aria-label');
    if (el.placeholder) return el.placeholder;
    return '';
  }
  const SEL = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=menuitem], [role=tab], [tabindex]:not([tabindex="-1"])';
  function unnamed(root = document) { return [...root.querySelectorAll(SEL)].filter(el => vis(el) && !nameOf(el)).map(desc); }
  function noAlt(root = document) { return [...root.querySelectorAll('img:not([alt])')].filter(vis).map(desc); }
  function focusRing(el) {
    const s = getComputedStyle(el);
    const ow = parseFloat(s.outlineWidth) || 0;
    return (s.outlineStyle !== 'none' && ow > 0) || (s.boxShadow && s.boxShadow !== 'none');
  }
  // 相对亮度、对比度（WCAG 2）
  // rgb()/rgba()，以及 color-mix() 算出来的 color(srgb r g b / a)（0–1）
  const parse = (c) => {
    let m = c.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; }
    m = c.match(/color\(srgb ([^)]+)\)/);
    if (m) { const p = m[1].split(/[\s\/]+/).filter(Boolean).map(Number); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p[3] ?? 1 }; }
    return null;
  };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const mix = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
  /* 页面背景（#bg，在 body 后面）。纯色返回 [颜色]；渐变返回各个颜色（逐个算，取最差的）；图片返回 null（算不了）；没有 #bg 返回 undefined */
  function pageBg() {
    const g = document.querySelector('#bg'); if (!g) return undefined;
    const s = getComputedStyle(g);
    if (s.backgroundImage && s.backgroundImage !== 'none') {
      if (!/gradient/.test(s.backgroundImage)) return null;
      return (s.backgroundImage.match(/rgba?\([^)]+\)|color\(srgb [^)]+\)/g) || []).map(parse).filter(Boolean);
    }
    const c = parse(s.backgroundColor); return c && c.a > 0 ? [c] : undefined;
  }
  /* 文字下面的背景色。可能有几种（渐变背景），返回数组；算不了返回 null */
  function bgOf(el) {
    const stack = [];
    let under;
    for (let e = el; e; e = e.parentElement) {
      if (e === document.body) { under = pageBg(); if (under === null) return null; if (under) break; }
      const s = getComputedStyle(e);
      if (s.backgroundImage && s.backgroundImage !== 'none' && !/gradient/.test(s.backgroundImage)) return null; // 背景是图片：算不了
      const c = parse(s.backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; }
    }
    let bases = under;
    if (!bases) { const root = parse(getComputedStyle(document.documentElement).backgroundColor); bases = [root && root.a ? root : { r: 255, g: 255, b: 255, a: 1 }]; }
    stack.reverse();
    return bases.map(b0 => { let bg = mix(b0, { r: 255, g: 255, b: 255, a: 1 }); for (const c of stack) bg = mix(c, bg); return bg; });
  }
  function contrast(el) {
    const s = getComputedStyle(el); const fg = parse(s.color); const bgs = bgOf(el);
    if (!fg || !bgs || !bgs.length) return null;
    return Math.min(...bgs.map(bg => {
      const f = mix({ ...fg, a: fg.a * (parseFloat(s.opacity) || 1) }, bg);
      const [a, b] = [lum(f), lum(bg)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    }));
  }
  function lowContrast(root = document, min = 4.5) {
    const out = [], seen = new Set();
    const walker = document.createTreeWalker(root === document ? document.body : root, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const el = t.parentElement; if (!el || seen.has(el) || !t.textContent.trim() || !vis(el)) continue;
      seen.add(el);
      // 标志（logo 模块的彩色字母）按 WCAG 不算正文，不检查
      if (el.closest('.hid, #bg, .tile-ph, [data-type=logo]')) continue;
      const c = contrast(el); if (c == null) continue;
      const big = parseFloat(getComputedStyle(el).fontSize) >= 24 || (parseFloat(getComputedStyle(el).fontSize) >= 18.66 && +getComputedStyle(el).fontWeight >= 700);
      if (c < (big ? 3 : min)) out.push(`${desc(el)} 「${t.textContent.trim().slice(0, 12)}」 ${c.toFixed(2)}`);
    }
    return out;
  }
  const overflowX = () => document.documentElement.scrollWidth - innerWidth;
  window.__hbA11y = { nameOf, unnamed, noAlt, focusRing, contrast, lowContrast, overflowX, desc };
})();
