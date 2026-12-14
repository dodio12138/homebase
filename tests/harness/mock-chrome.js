/* 测试用的 chrome.* 模拟：数据全是虚构的，不含任何真实书签或个人信息。
 * 初始数据来自 window.__HB_SEED（测试脚本在页面开始前注入），之后存在 localStorage，刷新页面后还在，
 * 这样可以测「保存 → 刷新 → 读回」。每个测试用例用新的浏览器上下文，互不影响。 */
(() => {
  const SEED = window.__HB_SEED || {};
  // SEED.platform：模拟别的系统（比如 'Win32'），检查快捷键提示写的是 Ctrl 还是 ⌘
  if (SEED.platform) { Object.defineProperty(Navigator.prototype, 'platform', { get: () => SEED.platform }); try { Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined }); } catch (_) {} }
  const KEY = '__hbMock';
  let st = null;
  try { st = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) {}
  if (!st) {
    // 首次安装的引导（HB-017）会挡住页面：测试默认当作已经跳过过；SEED.onboard 为 true 时才显示（场景 onboarding）
    const ONB = SEED.onboard ? {} : { onboard: { v: 1, at: 0, done: 'skip', start: 'chrome', sites: 'default', mode: 'keep', secs: null } };
    st = { local: { ...ONB, ...(SEED.local || {}) }, sync: SEED.sync || {}, bookmarks: SEED.bookmarks || defaultTree(), granted: SEED.granted || [], nid: 100000 };
    // SEED.ls：页面自己的 localStorage 里预先放的值（比如上次启动失败的计数）
    for (const [k, v] of Object.entries(SEED.ls || {})) { try { localStorage.setItem(k, v); } catch (_) {} }
  }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { console.warn('mock storage full', e); } };
  persist();
  window.__hbMock = st;
  /* 多个标签页共用一份存储（和真实的 chrome.storage 一样）：每次读写前先从 localStorage 取最新的，
     别的标签页写了之后，通过 storage 事件在这里触发 chrome.storage.onChanged */
  /* 取到别的标签页写入的新数据时，不管是在 storage 事件里还是在自己读写之前取到的，都触发 onChanged（和真实的 Chrome 一样：
     别处写入的每一次改动都会通知到这里）。以前只在 storage 事件里比较，如果这个标签页先读写了一次、已经取到了新数据，
     事件里就比较不出差别，onChanged 就丢了（HB-014 排查 save-close-fast 偶发失败时发现） */
  const reload = () => {
    let s = null; try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) {}
    if (!s) return;
    const before = { local: st.local, sync: st.sync };
    for (const k of Object.keys(s)) st[k] = s[k];
    reindex();
    for (const name of ['local', 'sync']) {
      if (!before[name] || !st[name]) continue;
      const changes = {};
      for (const k of new Set([...Object.keys(before[name]), ...Object.keys(st[name])])) {
        if (JSON.stringify(before[name][k]) !== JSON.stringify(st[name][k])) changes[k] = { oldValue: before[name][k], newValue: st[name][k] };
      }
      if (Object.keys(changes).length) setTimeout(() => fire('storage', changes, name), 0);
    }
  };
  window.addEventListener('storage', (e) => { if (e.key === KEY) reload(); });

  function defaultTree() {
    const L = (id, title, url) => ({ id: String(id), title, url });
    const F = (id, title, children) => ({ id: String(id), title, children });
    return F(0, '', [
      F(1, '书签栏', [
        F(10, '常用', [L(11, 'Example', 'https://example.com/'), L(12, 'Wikipedia', 'https://www.wikipedia.org/'), L(13, 'MDN', 'https://developer.mozilla.org/'),
          L(14, 'GitHub', 'https://github.com/'), L(15, 'Stack Overflow', 'https://stackoverflow.com/'), L(16, 'Hacker News', 'https://news.ycombinator.com/')]),
        F(20, '工作', [L(21, 'Docs', 'https://docs.example.org/'), F(22, '项目', [L(23, 'Board', 'https://board.example.org/'), L(24, 'Wiki', 'https://wiki.example.org/')])]),
        F(30, '阅读', [L(31, 'Arxiv', 'https://arxiv.org/'), L(32, 'Blog', 'https://blog.example.net/')]),
        L(40, 'Search', 'https://search.example.com/'),
      ]),
      F(2, '其他书签', []),
    ]);
  }
  const index = {};
  const reindex = () => { for (const k in index) delete index[k]; (function w(n, p) { if (p) n.parentId = p.id; index[n.id] = n; (n.children || []).forEach(c => w(c, n)); })(st.bookmarks, null); };
  reindex();
  const strip = (n) => { const o = { ...n }; delete o.children; return o; };
  const deep = (n) => JSON.parse(JSON.stringify(n));
  const listeners = {};
  const ev = (name) => ({ addListener: (f) => (listeners[name] = listeners[name] || []).push(f), removeListener() {} });
  const fire = (name, ...a) => (listeners[name] || []).forEach(f => { try { f(...a); } catch (e) { console.error(e); } });
  const later = (v) => new Promise(r => setTimeout(() => r(v), 0));

  /* chrome.storage.sync 的配额和错误信息，和真实的 Chrome 158 一样：总共 102400 字节、每项 8192 字节、最多 512 项、每分钟 120 次写入。
     SEED.syncFail = { error, times }：接下来 times 次写入用这个错误失败（模拟限流、网络等问题） */
  const SYNC_LIMIT = { total: 102400, perItem: 8192, items: 512, perMinute: 120 };
  let syncFail = SEED.syncFail ? { ...SEED.syncFail } : null, syncWrites = [];
  window.__hbSyncFail = (f) => { syncFail = f; };
  window.__hbSyncWrites = () => syncWrites.length;
  function syncCheck(o) {
    const now = Date.now(); syncWrites = syncWrites.filter(t => now - t < 60000);
    if (syncFail && syncFail.times > 0) { syncFail.times--; return syncFail.error; }
    if (syncWrites.length >= SYNC_LIMIT.perMinute) return 'Resource::kMaxWriteOperationsPerMinute quota exceeded';
    const next = { ...st.sync, ...o };
    let total = 0;
    for (const [k, v] of Object.entries(next)) {
      const b = k.length + JSON.stringify(v).length;
      if (k in o && b > SYNC_LIMIT.perItem) return 'Resource::kQuotaBytesPerItem quota exceeded';
      total += b;
    }
    if (Object.keys(next).length > SYNC_LIMIT.items) return 'Resource::kMaxItems quota exceeded';
    if (total > SYNC_LIMIT.total) return 'Resource::kQuotaBytes quota exceeded';
    syncWrites.push(now);
    return null;
  }

  function area(name) {
    let failGet = name === 'local' && SEED.failStartup ? 1 : 0; // SEED.failStartup：启动时第一次读取就出错（模拟没有预料到的启动错误）
    // SEED.writeDuringBoot：启动时第一次读取之后，马上像别的标签页一样写入这份更新的布局（这时页面还没启动完）
    let boot = name === 'local' && SEED.writeDuringBoot ? SEED.writeDuringBoot : null;
    const get = (keys) => {
      if (failGet && Array.isArray(keys)) { failGet--; return Promise.reject(new Error('模拟的启动错误')); }
      if (boot && Array.isArray(keys)) {
        const L = boot; boot = null;
        const r = later(deep(Object.fromEntries(keys.filter(k => k in st[name]).map(k => [k, st[name][k]]))));
        setTimeout(() => { const old = st.local.layout; st.local.layout = deep(L); persist(); fire('storage', { layout: { oldValue: old, newValue: deep(L) } }, 'local'); }, 0);
        return r;
      }
      reload();
      const all = st[name];
      if (keys == null) return later(deep(all));
      if (typeof keys === 'string') keys = [keys];
      if (Array.isArray(keys)) return later(Object.fromEntries(keys.filter(k => k in all).map(k => [k, deep(all[k])])));
      return later(Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in all ? deep(all[k]) : d])));
    };
    const set = (o) => {
      reload();
      if (name === 'sync') { const err = syncCheck(o); if (err) return Promise.reject(new Error(err)); }
      const changes = {};
      for (const [k, v] of Object.entries(o)) { changes[k] = { oldValue: st[name][k], newValue: deep(v) }; st[name][k] = deep(v); }
      persist();
      setTimeout(() => fire('storage', changes, name), 0);
      return later();
    };
    const remove = (keys) => {
      reload();
      const changes = {};
      for (const k of [].concat(keys)) if (k in st[name]) { changes[k] = { oldValue: st[name][k] }; delete st[name][k]; }
      persist();
      setTimeout(() => fire('storage', changes, name), 0);
      return later();
    };
    return { get, set, remove, clear: () => remove(Object.keys(st[name])) };
  }

  const bmEvents = ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered'];
  const bookmarks = {
    getTree: () => later([deep(st.bookmarks)]),
    getChildren: (id) => later((index[id]?.children || []).map(strip)),
    getSubTree: (id) => later(index[id] ? [deep(index[id])] : []),
    get: (id) => later([].concat(id).map(i => index[i]).filter(Boolean).map(strip)),
    search: (q) => later(Object.values(index).filter(n => n.url && ((n.title || '') + n.url).toLowerCase().includes(String(q.query ?? q).toLowerCase())).map(strip)),
    create: (o) => {
      const n = { id: String(st.nid++), title: o.title || '', ...(o.url ? { url: o.url } : { children: [] }) };
      const p = index[o.parentId || '1'];
      o.index == null ? p.children.push(n) : p.children.splice(o.index, 0, n);
      reindex(); persist(); fire('onCreated', n.id, strip(n)); return later(strip(n));
    },
    update: (id, o) => { Object.assign(index[id], o); persist(); fire('onChanged', id, o); return later(strip(index[id])); },
    remove: (id) => { const n = index[id], p = index[n.parentId]; p.children.splice(p.children.indexOf(n), 1); reindex(); persist(); fire('onRemoved', id, {}); return later(); },
    removeTree: (id) => bookmarks.remove(id),
    move: (id, o) => {
      const n = index[id], p = index[n.parentId], old = p.children.indexOf(n); p.children.splice(old, 1);
      const to = index[o.parentId || n.parentId]; let i = o.index ?? to.children.length; if (to === p && i > old) i--;
      to.children.splice(i, 0, n); reindex(); persist(); fire('onMoved', id, {}); return later(strip(n));
    },
  };
  bmEvents.forEach(e => { bookmarks[e] = ev(e); });

  window.chrome = {
    runtime: { id: 'homebase-test', getURL: (p) => '/ext/' + String(p).replace(/^\//, ''), getManifest: () => ({ version: 'test' }), lastError: undefined },
    storage: { local: area('local'), sync: area('sync'), onChanged: ev('storage') },
    bookmarks,
    topSites: { get: () => later([
      { url: 'https://example.com/', title: 'Example Domain' }, { url: 'https://www.wikipedia.org/', title: 'Wikipedia' },
      { url: 'https://github.com/', title: 'GitHub' }, { url: 'chrome://settings/', title: 'Settings' }]) },
    history: { search: () => later([]) },
    permissions: {
      // tabs（HB-033）：chrome.tabs 一直都在，权限只决定 tabs.query 返回的标签页有没有网址和标题，记在 granted 里（'perm:tabs'）
      contains: (o) => later((o.origins || []).every(x => st.granted.includes(x)) && (o.permissions || []).every(p => p === 'tabs' ? st.granted.includes('perm:tabs') : !!window.chrome[p])),
      // SEED.deny：用户在权限对话框里点了「拒绝」。授予 history / topSites 后，对应的 API 出现（和真实的 Chrome 一样）
      request: (o) => {
        if (SEED.deny) return later(false);
        st.granted.push(...(o.origins || []), ...(o.permissions || []).filter(p => p === 'tabs').map(p => 'perm:' + p)); persist();
        for (const p of o.permissions || []) if (removed[p]) window.chrome[p] = removed[p];
        return later(true);
      },
      remove: () => later(true),
    },
    // tabs.query：工具栏弹窗问「当前标签页」，测试在页面开始前放进 window.__HB_TAB（HB-029）
    // windows.create：入口组「在新窗口里打开」（HB-031），记在 __hbWindows
    windows: { create: (o) => { window.__hbWindows = (window.__hbWindows || []).concat([o.url]); return later({}); } },
    tabs: { create: (o) => { window.__hbOpened = (window.__hbOpened || []).concat(o.url); return later({}); }, query: (q = {}) => later(q.active ? (window.__HB_TAB ? [window.__HB_TAB] : [])
      // 这个窗口的标签页：测试放进 window.__HB_TABS；没有 tabs 权限时没有 url / title（和真实的 Chrome 一样）
      : (window.__HB_TABS || []).map(t => st.granted.includes('perm:tabs') ? { ...t } : { id: t.id, active: !!t.active })) },
  };
  // SEED.without：模拟没有这些权限（比如以后改成可选权限、用户没有授予），对应的 API 不存在
  const removed = {};
  for (const k of SEED.without || []) { removed[k] = window.chrome[k]; delete window.chrome[k]; }
})();
