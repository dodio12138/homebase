/* 继续工作：保存的会话和稍后读（HB-033）。纯函数，不碰 DOM、不读写存储：输入存储里读到的东西，返回要写回去的东西。
 * 页面和工具栏弹窗里是 HBShelf，Node 里 require 进来做单元测试。
 *
 * 存储（chrome.storage.local 的 shelf，只在这台电脑上，不跟着同步；跟着完整备份走）：
 *   { v: 1,
 *     sessions: [{ id, name, space, at, links: [{ title, url }] }],   手动保存的一组网页，属于保存时的工作空间
 *     later:    [{ id, url, title, at, pinned, done, note, doneAt? }] }   稍后读，所有空间共用；doneAt：标为已读的时间（HB-050，阅读台算「本周读完」，以前标的没有）
 * 只存网址、标题和自己写的备注；不读网页正文，也不发到任何地方。只收 http(s) 网址。 */
(function (g) {
  const V = 1, MAX_SESSIONS = 60, MAX_SESSION_LINKS = 50, MAX_LATER = 300, MAX_NAME = 60, MAX_TITLE = 200, MAX_NOTE = 300, MAX_URL = 2048;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const clone = (o) => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  const SPACE = /^[a-z0-9][a-z0-9-]{0,39}$/, ID = /^[\w-]{1,40}$/;
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  function isWeb(u) {
    if (typeof u !== 'string' || u.length > MAX_URL || !/^https?:\/\//i.test(u)) return false;
    try { const x = new URL(u); return (x.protocol === 'http:' || x.protocol === 'https:') && !!x.hostname; } catch (_) { return false; }
  }
  /* 比较是不是同一个网页：去掉 #后面的部分和结尾的 / */
  const norm = (u) => { try { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); } catch (_) { return u; } };
  const newId = (p, taken) => { let id; do id = p + Math.random().toString(36).slice(2, 9); while (taken.has(id)); return id; };
  const empty = () => ({ v: V, sessions: [], later: [] });

  /* 校验读进来的数据。不修改输入。返回 { shelf, fixes }；fixes 不为空表示有东西被去掉或修正 */
  function clean(raw) {
    const fixes = [], out = empty();
    if (raw == null) return { shelf: out, fixes };
    if (!isObj(raw)) return { shelf: out, fixes: ['not-object'] };
    const ids = new Set();
    const idOf = (x, p) => { const id = typeof x.id === 'string' && ID.test(x.id) && !ids.has(x.id) ? x.id : (fixes.push('id'), newId(p, ids)); ids.add(id); return id; };
    for (const s of Array.isArray(raw.sessions) ? raw.sessions : []) {
      if (!isObj(s) || out.sessions.length >= MAX_SESSIONS) { fixes.push('session'); continue; }
      const links = (Array.isArray(s.links) ? s.links : []).filter(l => isObj(l) && isWeb(l.url)).slice(0, MAX_SESSION_LINKS)
        .map(l => ({ title: str(l.title, MAX_TITLE), url: l.url }));
      if (links.length !== (Array.isArray(s.links) ? s.links.length : -1)) fixes.push('session-links');
      if (!links.length) { fixes.push('session-empty'); continue; }
      out.sessions.push({ id: idOf(s, 's'), name: str(s.name, MAX_NAME), space: typeof s.space === 'string' && SPACE.test(s.space) ? s.space : 'default',
        at: Number.isFinite(s.at) && s.at > 0 ? s.at : 0, links });
    }
    if (raw.sessions != null && !Array.isArray(raw.sessions)) fixes.push('sessions');
    const seen = new Set();
    for (const x of Array.isArray(raw.later) ? raw.later : []) {
      if (!isObj(x) || !isWeb(x.url) || out.later.length >= MAX_LATER || seen.has(norm(x.url))) { fixes.push('later'); continue; }
      seen.add(norm(x.url));
      out.later.push({ id: idOf(x, 'l'), url: x.url, title: str(x.title, MAX_TITLE), at: Number.isFinite(x.at) && x.at > 0 ? x.at : 0,
        pinned: x.pinned === true, done: x.done === true, note: str(x.note, MAX_NOTE) });
      if (x.done === true && Number.isFinite(x.doneAt) && x.doneAt > 0) out.later[out.later.length - 1].doneAt = x.doneAt;
    }
    if (raw.later != null && !Array.isArray(raw.later)) fixes.push('later-list');
    return { shelf: out, fixes };
  }
  const C = (shelf) => clean(shelf).shelf;
  const taken = (s) => new Set([...s.sessions.map(x => x.id), ...s.later.map(x => x.id)]);

  /* 当前窗口的标签页 → 要保存的网页。self：新标签页自己的网址（不存）。不是 http(s) 的（chrome://、扩展页、file://）和重复的跳过。
   * 没有读取标签页的权限时 tab 上没有 url，算 noAccess */
  function fromTabs(tabs, self = '') {
    const links = [], skipped = [], seen = new Set();
    let noAccess = 0;
    for (const t of Array.isArray(tabs) ? tabs : []) {
      if (!t || typeof t.url !== 'string' || !t.url) { noAccess++; continue; }
      if (self && t.url.startsWith(self)) continue;
      if (!isWeb(t.url)) { skipped.push({ title: str(t.title, MAX_TITLE), url: t.url, why: 'scheme' }); continue; }
      if (seen.has(norm(t.url))) { skipped.push({ title: str(t.title, MAX_TITLE), url: t.url, why: 'dup' }); continue; }
      if (links.length >= MAX_SESSION_LINKS) { skipped.push({ title: str(t.title, MAX_TITLE), url: t.url, why: 'limit' }); continue; }
      seen.add(norm(t.url)); links.push({ title: str(t.title, MAX_TITLE), url: t.url });
    }
    return { links, skipped, noAccess };
  }

  /* 新会话放在最前面。满了或没有网页时返回 null */
  function addSession(shelf, { name = '', space = 'default', links = [], now = Date.now() } = {}) {
    const s = C(shelf), ok = (links || []).filter(l => l && isWeb(l.url)).slice(0, MAX_SESSION_LINKS).map(l => ({ title: str(l.title, MAX_TITLE), url: l.url }));
    if (!ok.length || s.sessions.length >= MAX_SESSIONS) return null;
    const id = newId('s', taken(s));
    s.sessions.unshift({ id, name: str(name.trim(), MAX_NAME), space: SPACE.test(space) ? space : 'default', at: now, links: ok });
    return { shelf: s, id };
  }
  function renameSession(shelf, id, name) {
    const s = C(shelf), x = s.sessions.find(y => y.id === id);
    if (!x || typeof name !== 'string') return null;
    x.name = str(name.trim(), MAX_NAME); return s;
  }
  /* 删除：返回 { shelf, removed }，removed 交给 putBack 撤销（会话和稍后读共用） */
  function remove(shelf, kind, id) {
    const s = C(shelf), list = kind === 'session' ? s.sessions : s.later, i = list.findIndex(y => y.id === id);
    if (i < 0) return null;
    const item = list.splice(i, 1)[0];
    return { shelf: s, removed: { kind, item, index: i } };
  }
  function putBack(shelf, removed) {
    if (!removed || !isObj(removed.item)) return null;
    const s = C(shelf), list = removed.kind === 'session' ? s.sessions : s.later;
    if (list.some(y => y.id === removed.item.id)) return null;
    if (removed.kind === 'later' && list.some(y => norm(y.url) === norm(removed.item.url))) return null;
    list.splice(Math.min(removed.index, list.length), 0, clone(removed.item));
    return C(s);
  }
  /* 加到稍后读。已经有同一个网页时不重复加，返回 { shelf, item, dup: true }（原来那条做完了的话重新标成没读）。满了返回 null */
  function addLater(shelf, { url, title = '', now = Date.now() } = {}) {
    if (!isWeb(url)) return null;
    const s = C(shelf), old = s.later.find(y => norm(y.url) === norm(url));
    if (old) { old.done = false; return { shelf: s, item: clone(old), dup: true }; }
    if (s.later.length >= MAX_LATER) return null;
    const item = { id: newId('l', taken(s)), url, title: str(title, MAX_TITLE), at: now, pinned: false, done: false, note: '' };
    s.later.unshift(item);
    return { shelf: s, item: clone(item), dup: false };
  }
  /* 改一条稍后读：pinned / done / note / title */
  function updateLater(shelf, id, patch = {}) {
    const s = C(shelf), x = s.later.find(y => y.id === id);
    if (!x) return null;
    if (typeof patch.pinned === 'boolean') x.pinned = patch.pinned;
    if (typeof patch.done === 'boolean' && patch.done !== x.done) {
      x.done = patch.done;
      if (x.done) x.doneAt = Number.isFinite(patch.now) ? patch.now : Date.now(); else delete x.doneAt;
    }
    if (typeof patch.note === 'string') x.note = patch.note.trim().slice(0, MAX_NOTE);
    if (typeof patch.title === 'string') x.title = patch.title.trim().slice(0, MAX_TITLE);
    return s;
  }
  /* 显示的顺序。会话：这个空间的（all 为真时是所有空间的），新的在前。稍后读：固定的在前，没读的在已读前面，新的在前 */
  function sessionsFor(shelf, space, all = false) {
    return C(shelf).sessions.filter(x => all || x.space === space).sort((a, b) => b.at - a.at);
  }
  function laterView(shelf, { hideDone = false } = {}) {
    return C(shelf).later.filter(x => !(hideDone && x.done))
      .sort((a, b) => (b.pinned - a.pinned) || (a.done - b.done) || (b.at - a.at));
  }
  /* 这个网页在不在稍后读里（工具栏弹窗用） */
  const hasLater = (shelf, url) => C(shelf).later.some(y => norm(y.url) === norm(url));

  const HBShelf = { V, MAX_SESSIONS, MAX_SESSION_LINKS, MAX_LATER, MAX_NAME, MAX_NOTE, isWeb, norm, empty, clean, fromTabs,
    addSession, renameSession, remove, putBack, addLater, updateLater, sessionsFor, laterView, hasLater };
  g.HBShelf = HBShelf;
  if (typeof module === 'object' && module.exports) module.exports = HBShelf;
})(typeof globalThis !== 'undefined' ? globalThis : this);
