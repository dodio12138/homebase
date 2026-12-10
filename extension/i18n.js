/* 界面语言：在 app.js / popup.js 之前加载。
   语言优先用「更多 › 界面语言」里的选择（存在 localStorage），否则跟随浏览器。 */
(() => {
  let pref = 'auto';
  try { pref = localStorage.getItem('hbLang') || 'auto'; } catch (_) {}
  const nav = (navigator.language || 'en').toLowerCase();
  const lang = pref === 'zh' || pref === 'en' ? pref : nav.startsWith('zh') ? 'zh' : 'en';
  window.HB_LANG = lang;
  window.HB_I18N = lang === 'en' ? (window.HB_EN || null) : null;
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  /* 把 HTML 里写死的中文换成当前语言 */
  const CJK = /[㐀-鿿]/;
  window.hbTranslateDom = (root) => {
    const dict = window.HB_I18N; if (!dict) return;
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (tw.nextNode()) if (CJK.test(tw.currentNode.nodeValue)) nodes.push(tw.currentNode);
    for (const n of nodes) { const s = n.nodeValue.trim(); if (dict[s]) n.nodeValue = n.nodeValue.replace(s, dict[s]); }
    for (const e of root.querySelectorAll('[title],[placeholder],[aria-label]')) {
      for (const a of ['title', 'placeholder', 'aria-label']) { const v = e.getAttribute(a); if (v && dict[v]) e.setAttribute(a, dict[v]); }
    }
  };
})();
