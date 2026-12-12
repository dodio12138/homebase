/* Homebase 模块树的纯函数（HB-002）：只操作传进来的树，不碰 DOM、存储和界面状态。
 * 在页面里是普通脚本，挂到 globalThis.HBTree；在 Node 里可以 require，给单元测试用。
 * 节点：{ id, type, ...属性, lay: {...}, kids?: [...] }，只有容器有 kids。
 * 改动类的函数直接修改传进来的树，成功时返回有用的结果，不适用时返回 null / false 且不改树。 */
(function (g) {
  'use strict';

  const uid = () => Math.random().toString(36).slice(2, 9);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /* ---------- 遍历和查找 ---------- */
  function walk(n, fn, par = null) { fn(n, par); (n.kids || []).forEach(k => walk(k, fn, n)); }
  /* 找到 id 对应的节点：{ n: 节点, p: 父节点（根是 null）, i: 在父节点里的位置（根是 -1） } */
  function locate(root, id) {
    let r = null;
    walk(root, (n, p) => { if (!r && n.id === id) r = { n, p, i: p ? p.kids.indexOf(n) : -1 }; });
    return r;
  }
  function findRole(root, role) { let r = null; walk(root, n => { if (!r && n.role === role) r = n; }); return r; }
  /* a 自己或它的子孙里有没有 id */
  function contains(a, id) { let f = false; walk(a, n => { if (n.id === id) f = true; }); return f; }
  /* 给整棵子树换新 ID，并去掉 role（复制出来的容器不能再是「顶栏」「主体」） */
  function reId(n, newId = uid) { walk(n, x => { x.id = newId(); delete x.role; }); return n; }
  function duplicateIds(root) {
    const seen = new Map();
    walk(root, n => seen.set(n.id, (seen.get(n.id) || 0) + 1));
    return [...seen].filter(([, c]) => c > 1).map(([id]) => id);
  }

  /* ---------- 规范化 ----------
   * schema: { types: { [type]: { def, container, enums? } }, layDef, typeLay: { [type]: {...} }, newId }
   * 返回 norm(n)：未知类型返回 null；补齐默认属性和布局；容器的 kids 逐个规范化并去掉无效的；非容器去掉 kids。
   * 不修改传进来的对象。
   * 传了 check（core/schema.js 的 HBSchema）时，还会按默认值修正字段类型、清空危险的 URL，并通过 onFix(说明, 级别) 报告。 */
  function createNorm({ types, layDef, typeLay = {}, newId = uid, check = null, onFix = null }) {
    const fix = (m, lv) => { if (onFix) onFix(m, lv); };
    return function norm(n) {
      const T = types[n?.type]; if (!T) return null;
      if (check && !n.id && n.id !== 0) fix(`${n.type} 缺少 id`, 'save');
      const o = { ...clone(T.def || {}), ...n, id: n.id || newId() };
      const lay = isObj(n.lay) ? n.lay : {}; // 损坏的数据：lay 不是对象就忽略
      if (check && n.lay != null && !isObj(n.lay)) fix(`${n.type}#${o.id}.lay 不是对象，已忽略`, 'lossy');
      o.lay = { ...layDef, ...(typeLay[n.type] || {}), ...lay };
      if (n.type === 'box' && lay.stack === undefined) o.lay.stack = n.role === 'main'; // v2.0 的容器
      if (check) {
        const where = `${n.type}#${o.id}.`;
        check.coerceFields(o, T.def || {}, { enums: T.enums, onFix: fix, where });
        check.coerceFields(o.lay, layDef, { onFix: fix, where: where + 'lay.' });
        check.fixUrls(o, fix, where);
        if (T.container && n.kids != null && !Array.isArray(n.kids)) fix(`${where}kids 不是数组，按空处理`, 'lossy');
        if (!T.container && Array.isArray(n.kids) && n.kids.length) fix(`${where}不是容器，去掉它下面的 ${n.kids.length} 个子模块`, 'lossy');
      }
      if (T.container) {
        o.kids = (Array.isArray(n.kids) ? n.kids : []).map(k => {
          const r = norm(k);
          if (!r && check) fix(`${n.type}#${o.id}: 去掉无法识别的子模块 ${JSON.stringify(k?.type ?? k)?.slice(0, 40)}`, 'lossy');
          return r;
        }).filter(Boolean);
      } else delete o.kids;
      return o;
    };
  }

  /* ---------- 改动 ---------- */
  /* 复制一份放在原节点后面，返回副本（根不能复制） */
  function dupNode(root, id, newId = uid) {
    const L = locate(root, id); if (!L?.p) return null;
    const c = reId(clone(L.n), newId);
    L.p.kids.splice(L.i + 1, 0, c);
    return c;
  }
  /* 删除，返回被删的节点（根不能删） */
  function removeNode(root, id) {
    const L = locate(root, id); if (!L?.p) return null;
    return L.p.kids.splice(L.i, 1)[0];
  }
  /* 和前 / 后一个兄弟交换位置，d = -1 或 1 */
  function moveBy(root, id, d) {
    const L = locate(root, id); if (!L?.p) return false;
    const j = L.i + d; if (j < 0 || j >= L.p.kids.length) return false;
    [L.p.kids[L.i], L.p.kids[j]] = [L.p.kids[j], L.p.kids[L.i]];
    return true;
  }
  /* 把 id 移到 tid 的前面 / 后面 / 里面（zone: 'before' | 'after' | 'in'）。
   * 不能移动根，不能移到自己或自己的子孙里（防环），目标不存在时什么都不做。
   * intoTabs(tabsNode, node)：放进「分页」时，决定放进哪一页（返回一个容器）；默认放在分页节点本身。 */
  function moveNode(root, id, tid, zone, { intoTabs = (t) => t } = {}) {
    if (id === tid || id === root.id) return false;
    const S = locate(root, id); if (!S?.p || contains(S.n, tid)) return false;
    if (!locate(root, tid)) return false;
    S.p.kids.splice(S.i, 1);
    const T = locate(root, tid);
    if (zone === 'in' && T.n.type === 'tabs') intoTabs(T.n, S.n).kids.push(S.n);
    else if (zone === 'in' && T.n.kids) T.n.kids.push(S.n);
    else if (T.p) T.p.kids.splice(T.i + (zone === 'after' ? 1 : 0), 0, S.n);
    else root.kids.push(S.n);
    return true;
  }
  /* 用一个新容器把节点包起来，容器沿用节点的 span / w / grow。makeBox(keep, kids) 负责造容器。返回新容器 */
  function wrapNode(root, id, makeBox) {
    const L = locate(root, id); if (!L?.p) return null;
    const keep = { span: L.n.lay.span, w: L.n.lay.w, grow: L.n.lay.grow };
    const b = makeBox(keep, [L.n]);
    L.p.kids.splice(L.i, 1, b);
    return b;
  }
  /* 拆开容器：子节点放回原位置。返回之后应该选中的 id（第一个子节点，没有就是父节点） */
  function unwrapNode(root, id) {
    const L = locate(root, id); if (!L?.p || !L.n.kids) return null;
    L.p.kids.splice(L.i, 1, ...L.n.kids);
    return L.n.kids[0]?.id || L.p.id;
  }

  /* ---------- 锁定（HB-019） ----------
   * lay.lock === true 的节点是「锁定」的：编辑时不能把它拖走、移动或删除；它是容器时，里面的模块也一起锁定，
   * 不能放进、移出、调整顺序。只管编辑操作，跟显示无关（隐藏是 lay.hide，两者互不影响）；属性和模块内容照常能改。
   * 这里只回答「会不会被锁挡住」，返回挡住它的那个锁定节点，没挡住返回 null；真正的改动仍由上面的函数做。 */
  const isLocked = (n) => !!n && isObj(n.lay) && n.lay.lock === true;
  /* 从根到 id 的节点列表（找不到是 null） */
  function pathTo(root, id) {
    const path = [];
    const go = (n) => { path.push(n); if (n.id === id) return true; for (const k of n.kids || []) if (go(k)) return true; path.pop(); return false; };
    return go(root) ? path : null;
  }
  /* 节点自己锁定，或者在锁定的容器里：返回最近的那个锁定节点 */
  function lockOf(root, id) {
    const path = pathTo(root, id); if (!path) return null;
    for (let i = path.length - 1; i >= 0; i--) if (isLocked(path[i])) return path[i];
    return null;
  }
  /* 子树里（含自己）第一个锁定的节点 */
  function lockedIn(n) { let r = null; walk(n, x => { if (!r && isLocked(x)) r = x; }); return r; }
  /* 某个操作会不会被锁挡住。op：
   *   'move'   拖动 / 上移下移 / 包进新容器：节点自己或外层锁定
   *   'remove' 删除：节点自己或外层锁定，或者里面有锁定的模块（删掉会连它一起删）
   *   'unwrap' 拆开容器：容器自己或外层锁定，或者直接的子模块锁定（它们会换到外层）
   *   'dup'    复制：副本放在同一个父容器里，父容器不能是锁定的
   *   'into'   往容器 id 里放进模块：容器自己或外层锁定 */
  function lockBlocker(root, op, id) {
    const L = locate(root, id); if (!L) return null;
    if (op === 'move') return lockOf(root, id);
    if (op === 'remove') return lockOf(root, id) || lockedIn(L.n);
    if (op === 'unwrap') return lockOf(root, id) || (L.n.kids || []).find(isLocked) || null;
    if (op === 'dup') return L.p ? lockOf(root, L.p.id) : null;
    if (op === 'into') return lockOf(root, id);
    return null;
  }
  /* moveNode(root, id, tid, zone) 会不会被锁挡住：拖的节点不能锁定，放进去的那个容器也不能锁定。
   * pickTab(tabs, node)：放进「分页」时会放进哪个容器；必须不改树（moveNode 的 intoTabs 可能会新建一页）。 */
  function moveBlocker(root, id, tid, zone, pickTab = (t) => t) {
    const b = lockBlocker(root, 'move', id); if (b) return b;
    const T = locate(root, tid); if (!T) return null;
    const host = zone === 'in' && T.n.type === 'tabs' ? (pickTab(T.n, locate(root, id)?.n) || T.n) : zone === 'in' && T.n.kids ? T.n : T.p || root;
    return lockOf(root, host.id);
  }

  /* ---------- 拖放落点（HB-020） ----------
   * moveNode(root, id, tid, zone) 做之前先算清楚：会放进哪个容器（host）、排第几个（index，移动之后的位置），
   * 是不是原地不动（noop），或者为什么不能放（bad：'self' 放进自己或自己里面，'lock' 被锁挡住，blocker 是锁定的节点）。
   * pickTab 同 moveBlocker（不能改树）。找不到节点、拖的是根时返回 null。只计算，不改树。 */
  function planMove(root, id, tid, zone, pickTab = (t) => t) {
    const S = locate(root, id), T = locate(root, tid);
    if (!S || !T || !S.p) return null;
    if (id === tid || contains(S.n, tid)) return { bad: 'self' };
    const blocker = moveBlocker(root, id, tid, zone, pickTab);
    if (blocker) return { bad: 'lock', blocker };
    let host, index;
    if (zone === 'in' && T.n.type === 'tabs') { host = pickTab(T.n, S.n) || T.n; index = host.kids.length; }
    else if (zone === 'in' && T.n.kids) { host = T.n; index = host.kids.length; }
    else if (T.p) { host = T.p; index = T.i + (zone === 'after' ? 1 : 0); }
    else { host = root; index = root.kids.length; }
    if (S.p === host && S.i < index) index--; // 先从原位置拿走，后面的往前挪一位
    return { host, index, noop: S.p === host && S.i === index };
  }

  /* ---------- 多选和批量操作（HB-022） ----------
   * 多选只能是同一个容器里的模块（不含根）：这样分组、复制、删除都不会跨层级移动。
   * siblingSet 返回 { p, list }，list 按在容器里的位置排好；不合格（有不存在的、有根、不在同一个容器里）返回 null。 */
  function siblingSet(root, ids) {
    if (!Array.isArray(ids) || !ids.length) return null;
    let p = null; const list = [];
    for (const id of new Set(ids)) {
      const L = locate(root, id); if (!L || !L.p) return null;
      if (p && L.p !== p) return null;
      p = L.p; list.push(L);
    }
    list.sort((x, y) => x.i - y.i);
    return { p, list };
  }
  /* 批量操作会不会被锁挡住：任何一个挡住就整批不做，返回挡住的那个锁定节点。op 同 lockBlocker，'group' 按 'move' 算 */
  function batchBlocker(root, op, ids) {
    for (const id of ids) { const b = lockBlocker(root, op === 'group' ? 'move' : op, id); if (b) return b; }
    return null;
  }
  /* 把几个兄弟节点按原来的顺序包进一个新容器，容器放在第一个的位置，沿用第一个的 span / w / grow。返回新容器 */
  function groupNodes(root, ids, makeBox) {
    const S = siblingSet(root, ids); if (!S) return null;
    const first = S.list[0];
    const b = makeBox({ span: first.n.lay.span, w: first.n.lay.w, grow: first.n.lay.grow }, S.list.map(x => x.n));
    for (let k = S.list.length - 1; k >= 0; k--) S.p.kids.splice(S.list[k].i, 1);
    S.p.kids.splice(first.i, 0, b);
    return b;
  }
  /* 复制几个兄弟节点，副本按原来的顺序放在最后一个后面。返回副本 */
  function dupNodes(root, ids, newId = uid) {
    const S = siblingSet(root, ids); if (!S) return null;
    const copies = S.list.map(x => reId(clone(x.n), newId));
    S.p.kids.splice(S.list[S.list.length - 1].i + 1, 0, ...copies);
    return copies;
  }
  /* 删除几个兄弟节点，返回被删的节点 */
  function removeNodes(root, ids) {
    const S = siblingSet(root, ids); if (!S) return null;
    for (let k = S.list.length - 1; k >= 0; k--) S.p.kids.splice(S.list[k].i, 1);
    return S.list.map(x => x.n);
  }
  /* 样式只含外观：卡片背景、内边距、磨砂底（只对容器）、CSS 类名、内容对齐（只对模块）、颜色。
   * 不含位置、尺寸、占几列、外边距、隐藏和锁定 */
  const STYLE_LAY = ['card', 'p', 'frost', 'cls'];
  function copyStyle(n) {
    const lay = {};
    for (const k of STYLE_LAY) if (isObj(n.lay) && k in n.lay) lay[k] = clone(n.lay[k]);
    const st = { lay, colors: clone(isObj(n.colors) ? n.colors : {}) };
    if (!n.kids && 'align' in n) st.align = n.align;
    return st;
  }
  /* 把样式贴到节点上，返回有没有改动 */
  function pasteStyle(n, st) {
    if (!isObj(st) || !isObj(n.lay)) return false;
    const before = JSON.stringify([n.lay, n.colors, n.align]);
    for (const k of STYLE_LAY) { if (k === 'frost' && !n.kids) continue; if (isObj(st.lay) && k in st.lay) n.lay[k] = clone(st.lay[k]); }
    const cols = isObj(st.colors) ? st.colors : {};
    if (Object.keys(cols).length) n.colors = clone(cols); else delete n.colors;
    if (!n.kids && 'align' in st) n.align = st.align;
    return JSON.stringify([n.lay, n.colors, n.align]) !== before;
  }

  const HBTree = { uid, clone, walk, locate, findRole, contains, reId, duplicateIds, createNorm, dupNode, removeNode, moveBy, moveNode, wrapNode, unwrapNode,
    isLocked, pathTo, lockOf, lockedIn, lockBlocker, moveBlocker, planMove,
    siblingSet, batchBlocker, groupNodes, dupNodes, removeNodes, copyStyle, pasteStyle, STYLE_LAY };
  g.HBTree = HBTree;
  if (typeof module === 'object' && module.exports) module.exports = HBTree;
})(typeof globalThis !== 'undefined' ? globalThis : this);
