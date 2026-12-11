/* 每个页面开始时注入：记录「第一次完整渲染完成」的时间，并提供读取当前状态的 __hbState()。
 * 只读取 app.js 的全局变量（page、root、rendering、lastSnap…），不修改它们。 */
(() => {
  const T = window.__hbT = { ready: null, searchReady: null, longTasks: 0, longTaskMs: 0 };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { T.longTasks++; T.longTaskMs += e.duration; } }).observe({ type: 'longtask', buffered: true });
  } catch (_) {}
  const check = () => {
    try {
      // typeof 访问还没初始化的 let 变量会抛错，这里吞掉，继续等
      if (T.searchReady === null && document.querySelector('#page .search input')) T.searchReady = performance.now();
      if (typeof rendering !== 'undefined' && lastSnap !== null && !rendering && document.querySelector('#page > .node')) {
        T.ready = performance.now();
        return true;
      }
    } catch (_) {}
    return false;
  };
  (function poll() { if (!check()) setTimeout(poll, 2); })();
  window.__hbWaitReady = (timeout = 20000) => new Promise((ok) => {
    const t0 = Date.now();
    (function w() { if (T.ready !== null || Date.now() - t0 > timeout) ok(T.ready); else setTimeout(w, 10); })();
  });

  window.__hbState = () => {
    const nodes = [], ids = new Map();
    let maxDepth = 0;
    (function w(n, d) {
      nodes.push(n); maxDepth = Math.max(maxDepth, d);
      ids.set(n.id, (ids.get(n.id) || 0) + 1);
      (n.kids || []).forEach(k => w(k, d + 1));
    })(root, 0);
    const known = Object.keys(TYPES);
    const bad = nodes.filter(n => !known.includes(n.type)).map(n => n.type);
    const containerIssues = nodes.filter(n => (!!TYPES[n.type]?.container) !== Array.isArray(n.kids)).map(n => n.id);
    // 规范化是否幂等：把当前状态再走一遍 toV4，结果应完全一样
    const again = toV4({ v: 4, page: JSON.parse(JSON.stringify(page)), root: JSON.parse(JSON.stringify(root)) });
    const fatal = [...document.querySelectorAll('#page .empty')].map(e => e.textContent).filter(t => /页面出错|Page error/.test(t));
    return {
      lang: window.HB_LANG,
      pageFull: JSON.parse(JSON.stringify(page)),
      storedJson: JSON.stringify(window.__hbMock?.local?.layout ?? null),
      localKeys: Object.keys(window.__hbMock?.local || {}).sort(),
      fixes: typeof lastFixes === 'undefined' ? [] : lastFixes.filter(f => f.lv !== 'safe').map(f => f.lv + ' ' + f.m),
      unsafeHrefs: [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')).filter(h => /^(javascript|vbscript|data):/i.test(h.replace(/[\u0000-\u0020\u007f]/g, ''))),
      page: { mode: page.mode, tint: page.tint, accent: page.accent, bgType: page.bgType, v23: page.v23, sync: page.sync, lang: page.lang },
      rootId: root.id, rootType: root.type, rootRole: root.role,
      treeNodes: nodes.length, maxDepth,
      types: [...new Set(nodes.map(n => n.type))].sort(),
      duplicateIds: [...ids].filter(([, c]) => c > 1).map(([id]) => id),
      unknownTypes: bad, containerIssues,
      idempotent: JSON.stringify(again.root) === JSON.stringify(root) && JSON.stringify(again.page) === JSON.stringify(page),
      domNodes: document.querySelectorAll('#page .node').length,
      hasSearch: !!document.querySelector('#page .search input'),
      fatal,
      treeJson: JSON.stringify(root),
      pageJson: JSON.stringify(page),
      stored: (() => { const L = window.__hbMock?.local?.layout; return L ? { v: L.v ?? null, hasRoot: !!L.root, hasBlocks: Array.isArray(L.blocks) } : null; })(),
    };
  };
})();
