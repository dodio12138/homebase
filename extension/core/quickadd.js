/* 工具栏弹窗的「添加到主页」（HB-029）：可以加到任意一个工作空间里的任意一个「网站图标」模块（来源是「快捷方式」，自己的列表）。
 * 弹窗里是 HBQuick，Node 里 require 进来做单元测试。不碰 DOM、不读写存储：输入读到的 layout / spaces，返回改好的副本。
 *
 * 目标（target）：{ space, node, spaceName, label, count }
 *   space —— 空间 id（没有 spaces 索引的旧数据只有一个空间，id 用 'default'）
 *   node  —— 模块 id（旧版 blocks 格式里是块的 id；没有 id 时用 '#序号'）
 * 记住上一次加到哪里（chrome.storage.local 的 popupTarget：{ space, node }），下次默认选它；不在了就选当前空间的第一个。 */
(function (g) {
  'use strict';

  const DEFAULT_ID = 'default';
  const isList = (n) => !!n && n.type === 'shortcuts' && (n.source || 'list') === 'list';
  /* 网址比较：去掉 #后面的部分和结尾的 /，主机名小写（和弹窗原来的判断一样，只多了主机名小写） */
  function normUrl(u) {
    try { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); } catch (_) { return String(u || '').replace(/\/$/, ''); }
  }

  /* 一份布局里的所有模块（v4 是树，旧版是 blocks 数组） */
  function nodes(L) {
    const out = [];
    const w = (n) => { if (!n || typeof n !== 'object') return; out.push(n); (Array.isArray(n.kids) ? n.kids : []).forEach(w); };
    if (L?.root) w(L.root); else if (Array.isArray(L?.blocks)) L.blocks.forEach(b => b && out.push(b));
    return out;
  }
  const nodeKey = (L, n) => n.id != null ? String(n.id) : '#' + nodes(L).indexOf(n);
  function findNode(L, key) { return nodes(L).find(n => isList(n) && nodeKey(L, n) === key) || null; }

  /* 所有能加的目标：当前空间在前，其他没归档的空间按索引里的顺序。
   * names(entry) 给出空间的显示名字（翻译过的默认名字由弹窗传进来）；label(n, i) 给出模块的显示名字 */
  function targets(layout, spaces, { names = (e) => e?.name || '', label = (n, i) => n.title || String(i + 1) } = {}) {
    const out = [];
    const push = (space, L, name) => {
      const list = nodes(L).filter(isList);
      list.forEach((n, i) => out.push({ space, node: nodeKey(L, n), spaceName: name, label: label(n, i, list.length), count: Array.isArray(n.links) ? n.links.length : 0 }));
    };
    const ok = spaces && Array.isArray(spaces.list) && spaces.data && typeof spaces.data === 'object';
    if (!ok) { push(layout?.space || DEFAULT_ID, layout, names({ id: layout?.space || DEFAULT_ID, name: '' })); return out; }
    const active = spaces.list.find(e => e && e.id === spaces.active);
    push(spaces.active, layout, names(active || { id: spaces.active, name: '' }));
    for (const e of spaces.list) {
      if (!e || e.id === spaces.active || e.archived) continue;
      const L = spaces.data[e.id];
      if (L) push(e.id, L, names(e));
    }
    return out;
  }

  /* 某个目标的布局：当前空间在 layout 里，其他空间在 spaces.data 里 */
  function layoutOf(layout, spaces, space) {
    if (!spaces || !Array.isArray(spaces.list) || space === spaces.active) return layout;
    return spaces.data?.[space] || null;
  }

  /* 这个网址已经在哪些目标里了 */
  function hits(layout, spaces, list, url) {
    const u = normUrl(url);
    return list.filter(t => {
      const L = layoutOf(layout, spaces, t.space), n = L && findNode(L, t.node);
      return !!n && Array.isArray(n.links) && n.links.some(l => l && normUrl(l.url) === u);
    });
  }

  /* 默认目标：上一次用的（还在的话），否则当前空间的第一个，再否则第一个 */
  function pick(list, last, active) {
    if (last && list.some(t => t.space === last.space && t.node === last.node)) return list.find(t => t.space === last.space && t.node === last.node);
    return list.find(t => t.space === active) || list[0] || null;
  }

  const clone = (x) => JSON.parse(JSON.stringify(x));
  /* 加进去或从里面移除；返回 { layout, spaces }（改过的那份是新的副本，另一份原样），找不到目标返回 null。
   * 改的那份布局 savedAt 更新为 now，主页和同步据此知道它变了 */
  function apply(layout, spaces, t, fn, now = Date.now()) {
    const inSpaces = !!(spaces && Array.isArray(spaces.list) && t.space !== spaces.active);
    const src = inSpaces ? spaces.data?.[t.space] : layout;
    const L = src && typeof src === 'object' ? clone(src) : null;
    const n = L && findNode(L, t.node);
    if (!n) return null;
    if (!Array.isArray(n.links)) n.links = [];
    fn(n);
    L.savedAt = Math.max(now, (L.savedAt || 0) + 1);
    if (!inSpaces) return { layout: L, spaces, changed: 'layout' };
    const S = clone(spaces); S.data[t.space] = L;
    return { layout, spaces: S, changed: 'spaces' };
  }
  const add = (layout, spaces, t, link, now) => apply(layout, spaces, t, (n) => {
    if (!n.links.some(l => l && normUrl(l.url) === normUrl(link.url))) n.links.push({ title: String(link.title || '').slice(0, 200), url: String(link.url), added: now || Date.now() }); // added：智能收藏按「最近添加」排序用（HB-030）
  }, now);
  const remove = (layout, spaces, t, url, now) => apply(layout, spaces, t, (n) => { n.links = n.links.filter(l => !l || normUrl(l.url) !== normUrl(url)); }, now);
  const rename = (layout, spaces, t, url, title, now) => apply(layout, spaces, t, (n) => { const l = n.links.find(x => x && normUrl(x.url) === normUrl(url)); if (l && title) l.title = String(title).slice(0, 200); }, now);

  const HBQuick = { DEFAULT_ID, normUrl, nodes, isList, targets, layoutOf, hits, pick, add, remove, rename };
  g.HBQuick = HBQuick;
  if (typeof module === 'object' && module.exports) module.exports = HBQuick;
})(typeof globalThis !== 'undefined' ? globalThis : this);
