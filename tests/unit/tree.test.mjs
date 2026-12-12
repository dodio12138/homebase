// core/tree.js 的单元测试（HB-002）。运行：node --test tests/unit/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../../extension/core/tree.js');

/* 一个很小的 schema，够测试用；真实的 TYPES 在 app.js 里，由浏览器回归测试覆盖 */
const SCHEMA = {
  types: {
    box: { def: { name: '' }, container: true },
    tabs: { def: {}, container: true },
    clock: { def: { size: 64, opts: { a: 1 } } },
    note: { def: { text: '' } },
  },
  layDef: { span: 12, w: 'auto', grow: 0, hide: false },
  typeLay: { note: { card: true } },
};
let counter = 0;
const seqId = () => 'n' + (++counter);
const norm = T.createNorm({ ...SCHEMA, newId: seqId });

/* 根 → [头部 box(role header) → [clock a], 主体 box(role main) → [note b, box c → [clock d, note e]], tabs t → [box p1 → [], box p2 → []]] */
function sample() {
  return norm({ id: 'root', type: 'box', role: 'root', kids: [
    { id: 'h', type: 'box', role: 'header', kids: [{ id: 'a', type: 'clock' }] },
    { id: 'm', type: 'box', role: 'main', kids: [
      { id: 'b', type: 'note', text: 'hello' },
      { id: 'c', type: 'box', lay: { span: 6, w: 'fill', grow: 1 }, kids: [{ id: 'd', type: 'clock' }, { id: 'e', type: 'note' }] },
    ] },
    { id: 't', type: 'tabs', kids: [{ id: 'p1', type: 'box', kids: [] }, { id: 'p2', type: 'box', kids: [] }] },
  ] });
}
const ids = (n) => { const out = []; T.walk(n, x => out.push(x.id)); return out; };
const kidIds = (root, id) => T.locate(root, id).n.kids.map(k => k.id);

/* ---------- 遍历和查找 ---------- */
test('walk 按深度优先顺序访问，并给出父节点', () => {
  const r = sample(), seen = [];
  T.walk(r, (n, p) => seen.push(n.id + '<' + (p ? p.id : '-')));
  assert.deepEqual(seen, ['root<-', 'h<root', 'a<h', 'm<root', 'b<m', 'c<m', 'd<c', 'e<c', 't<root', 'p1<t', 'p2<t']);
});
test('locate 返回节点、父节点和位置；根的父节点是 null；找不到返回 null', () => {
  const r = sample();
  const L = T.locate(r, 'e');
  assert.equal(L.n.id, 'e'); assert.equal(L.p.id, 'c'); assert.equal(L.i, 1);
  assert.deepEqual([T.locate(r, 'root').p, T.locate(r, 'root').i], [null, -1]);
  assert.equal(T.locate(r, 'nope'), null);
});
test('findRole 和 contains', () => {
  const r = sample();
  assert.equal(T.findRole(r, 'main').id, 'm');
  assert.equal(T.findRole(r, 'nope'), null);
  assert.ok(T.contains(T.locate(r, 'm').n, 'e'));
  assert.ok(T.contains(T.locate(r, 'c').n, 'c'));
  assert.ok(!T.contains(T.locate(r, 'c').n, 'b'));
});
test('reId 给整棵子树换新 ID 并去掉 role', () => {
  const r = sample(); const m = T.clone(T.locate(r, 'm').n);
  T.reId(m, seqId);
  const after = ids(m);
  assert.equal(new Set(after).size, after.length);
  assert.ok(after.every(id => !ids(r).includes(id)));
  let roles = 0; T.walk(m, n => { if (n.role) roles++; }); assert.equal(roles, 0);
});
test('duplicateIds 找出重复的 ID', () => {
  const r = sample(); assert.deepEqual(T.duplicateIds(r), []);
  T.locate(r, 'e').n.id = 'd';
  assert.deepEqual(T.duplicateIds(r), ['d']);
});

/* ---------- 规范化 ---------- */
test('norm：未知类型和非对象返回 null', () => {
  for (const x of [null, undefined, 7, 'text', {}, { type: 'mystery' }]) assert.equal(norm(x), null);
});
test('norm：补默认属性和布局，顺序是 layDef < typeLay < 自己的 lay', () => {
  const n = norm({ id: 'x', type: 'note', lay: { span: 4 } });
  assert.deepEqual(n, { text: '', id: 'x', type: 'note', lay: { span: 4, w: 'auto', grow: 0, hide: false, card: true } });
});
test('norm：没有 ID 时生成一个，有就保留', () => {
  assert.equal(norm({ id: 'keep', type: 'clock' }).id, 'keep');
  assert.match(norm({ type: 'clock' }).id, /^n\d+$/);
});
test('norm：lay 不是对象就忽略（字符串、数组、null）', () => {
  for (const lay of ['oops', [1, 2], null, 5]) assert.deepEqual(norm({ id: 'x', type: 'clock', lay }).lay, SCHEMA.layDef);
});
test('norm：容器的 kids 逐个规范化，去掉无效的；kids 不是数组按空处理', () => {
  const n = norm({ id: 'b', type: 'box', kids: [null, 'x', { type: 'mystery' }, { id: 'k', type: 'clock' }] });
  assert.deepEqual(n.kids.map(k => k.id), ['k']);
  for (const kids of ['nope', 5, { 0: 1 }, null, undefined]) assert.deepEqual(norm({ id: 'b', type: 'box', kids }).kids, []);
});
test('norm：非容器去掉 kids', () => {
  assert.equal('kids' in norm({ id: 'c', type: 'clock', kids: [{ id: 'k', type: 'clock' }] }), false);
});
test('norm：box 没写 stack 时，主体容器默认竖排，其他容器不竖排', () => {
  assert.equal(norm({ id: 'a', type: 'box', role: 'main' }).lay.stack, true);
  assert.equal(norm({ id: 'a', type: 'box' }).lay.stack, false);
  assert.equal(norm({ id: 'a', type: 'box', role: 'main', lay: { stack: false } }).lay.stack, false);
});
test('norm：幂等，不修改输入，默认值不共享引用', () => {
  const input = { id: 'r', type: 'box', lay: 'bad', kids: [{ id: 'c', type: 'clock' }, { type: 'note' }, 'junk'] };
  const before = JSON.stringify(input);
  const once = norm(input);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(norm(T.clone(once)), once);
  const c1 = norm({ id: 'x', type: 'clock' }), c2 = norm({ id: 'y', type: 'clock' });
  c1.opts.a = 99; assert.equal(c2.opts.a, 1); assert.equal(SCHEMA.types.clock.def.opts.a, 1);
});

/* ---------- 改动 ---------- */
test('dupNode：副本放在原节点后面，ID 全新且唯一，和原节点互不影响', () => {
  const r = sample();
  const c = T.dupNode(r, 'c', seqId);
  assert.deepEqual(kidIds(r, 'm'), ['b', 'c', c.id]);
  assert.deepEqual(T.duplicateIds(r), []);
  c.kids[0].size = 1; assert.equal(T.locate(r, 'd').n.size, 64);
});
test('dupNode：复制「主体」时副本不带 role', () => {
  const r = sample(); const c = T.dupNode(r, 'm', seqId);
  assert.equal(c.role, undefined); assert.equal(T.findRole(r, 'main').id, 'm');
});
test('dupNode / removeNode：根和不存在的节点不处理', () => {
  const r = sample(), before = JSON.stringify(r);
  for (const id of ['root', 'nope']) { assert.equal(T.dupNode(r, id, seqId), null); assert.equal(T.removeNode(r, id), null); }
  assert.equal(JSON.stringify(r), before);
});
test('removeNode：删掉并返回整棵子树', () => {
  const r = sample(); const gone = T.removeNode(r, 'c');
  assert.equal(gone.id, 'c'); assert.deepEqual(kidIds(r, 'm'), ['b']);
  assert.equal(T.locate(r, 'd'), null);
});
test('moveBy：和兄弟交换；越界、根、不存在时不处理', () => {
  const r = sample();
  assert.equal(T.moveBy(r, 'b', 1), true); assert.deepEqual(kidIds(r, 'm'), ['c', 'b']);
  assert.equal(T.moveBy(r, 'b', 1), false);
  assert.equal(T.moveBy(r, 'c', -1), false);
  assert.equal(T.moveBy(r, 'root', 1), false);
  assert.equal(T.moveBy(r, 'nope', 1), false);
  assert.deepEqual(kidIds(r, 'm'), ['c', 'b']);
});
test('moveNode：放到前面 / 后面 / 容器里面', () => {
  let r = sample();
  assert.ok(T.moveNode(r, 'a', 'b', 'before')); assert.deepEqual(kidIds(r, 'm'), ['a', 'b', 'c']); assert.deepEqual(kidIds(r, 'h'), []);
  r = sample();
  assert.ok(T.moveNode(r, 'a', 'b', 'after')); assert.deepEqual(kidIds(r, 'm'), ['b', 'a', 'c']);
  r = sample();
  assert.ok(T.moveNode(r, 'b', 'c', 'in')); assert.deepEqual(kidIds(r, 'c'), ['d', 'e', 'b']);
});
test('moveNode：「放进」非容器时放到它前面（现有行为）', () => {
  const r = sample();
  assert.ok(T.moveNode(r, 'a', 'b', 'in')); assert.deepEqual(kidIds(r, 'm'), ['a', 'b', 'c']);
});
test('moveNode：不能移到自己或自己的子孙里（防环），不能移动根', () => {
  const r = sample(), before = JSON.stringify(r);
  assert.equal(T.moveNode(r, 'm', 'd', 'in'), false);
  assert.equal(T.moveNode(r, 'c', 'c', 'in'), false);
  assert.equal(T.moveNode(r, 'm', 'c', 'after'), false);
  assert.equal(T.moveNode(r, 'root', 'b', 'after'), false);
  assert.equal(JSON.stringify(r), before);
});
test('moveNode：目标不存在时什么都不改（以前会先删掉节点再出错，模块丢失）', () => {
  const r = sample(), before = JSON.stringify(r);
  assert.equal(T.moveNode(r, 'b', 'nope', 'after'), false);
  assert.equal(T.moveNode(r, 'nope', 'b', 'after'), false);
  assert.equal(JSON.stringify(r), before);
});
test('moveNode：放到根的前后时，放进根的末尾', () => {
  const r = sample();
  assert.ok(T.moveNode(r, 'b', 'root', 'after'));
  assert.equal(r.kids.at(-1).id, 'b');
});
test('moveNode：放进分页时由 intoTabs 决定放进哪一页；默认放在分页本身', () => {
  let r = sample();
  assert.ok(T.moveNode(r, 'a', 't', 'in', { intoTabs: (tabs) => tabs.kids[1] }));
  assert.deepEqual(kidIds(r, 'p2'), ['a']);
  r = sample();
  assert.ok(T.moveNode(r, 'a', 't', 'in'));
  assert.deepEqual(kidIds(r, 't'), ['p1', 'p2', 'a']);
});
test('wrapNode：用新容器包起来，沿用 span / w / grow，位置不变', () => {
  const r = sample();
  const b = T.wrapNode(r, 'c', (keep, kids) => norm({ id: 'w', type: 'box', lay: keep, kids }));
  assert.equal(b.id, 'w'); assert.deepEqual(kidIds(r, 'm'), ['b', 'w']); assert.deepEqual(kidIds(r, 'w'), ['c']);
  assert.deepEqual([b.lay.span, b.lay.w, b.lay.grow], [6, 'fill', 1]);
  assert.equal(T.wrapNode(r, 'root', () => assert.fail('不应该调用')), null);
});
test('unwrapNode：子节点放回原位置；返回第一个子节点，空容器返回父节点；非容器和根不处理', () => {
  let r = sample();
  assert.equal(T.unwrapNode(r, 'c'), 'd'); assert.deepEqual(kidIds(r, 'm'), ['b', 'd', 'e']);
  r = sample();
  assert.equal(T.unwrapNode(r, 'p1'), 't'); assert.deepEqual(kidIds(r, 't'), ['p2']);
  assert.equal(T.unwrapNode(r, 'b'), null);
  assert.equal(T.unwrapNode(r, 'root'), null);
});

/* ---------- 随机操作：不变量 ---------- */
test('随机做 2000 次操作后：ID 唯一、没有节点出现两次、只有容器有 kids、移动不丢节点', () => {
  let seed = 42; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const r = sample();
  const makeBox = (keep, kids) => norm({ type: 'box', lay: keep, kids });
  for (let i = 0; i < 2000; i++) {
    const all = ids(r), id = pick(all), tid = pick(all);
    const countBefore = all.length;
    const op = pick(['dup', 'remove', 'moveBy', 'move', 'move', 'move', 'wrap', 'unwrap']);
    if (op === 'dup' && countBefore < 150) T.dupNode(r, id, seqId);
    else if (op === 'remove' && countBefore > 20) T.removeNode(r, id);
    else if (op === 'moveBy') T.moveBy(r, id, pick([-1, 1]));
    else if (op === 'move') { T.moveNode(r, id, tid, pick(['before', 'after', 'in'])); assert.equal(ids(r).length, countBefore, '移动后节点数变了'); }
    else if (op === 'wrap' && countBefore < 150) T.wrapNode(r, id, makeBox);
    else if (op === 'unwrap') T.unwrapNode(r, id);
    assert.deepEqual(T.duplicateIds(r), [], `第 ${i} 次（${op}）后出现重复 ID`);
    const objs = new Set(); let ok = true;
    T.walk(r, (n) => { if (objs.has(n)) ok = false; objs.add(n); if (!!SCHEMA.types[n.type].container !== Array.isArray(n.kids)) ok = false; });
    assert.ok(ok, `第 ${i} 次（${op}）后树结构不对`);
    assert.equal(r.id, 'root');
  }
});

/* ---------- 锁定（HB-019） ---------- */
const lock = (r, id) => { T.locate(r, id).n.lay.lock = true; return r; };
test('isLocked：只认 lay.lock === true；norm 保留 lock，也不给没锁的节点加这个字段', () => {
  const r = norm({ id: 'root', type: 'box', kids: [{ id: 'x', type: 'note', lay: { lock: true } }, { id: 'y', type: 'note', lay: { lock: 'true' } }, { id: 'z', type: 'note' }] });
  assert.equal(T.isLocked(T.locate(r, 'x').n), true);
  assert.equal(T.isLocked(T.locate(r, 'y').n), false);
  assert.equal('lock' in T.locate(r, 'z').n.lay, false);
  assert.equal(T.isLocked(null), false);
  assert.equal(T.isLocked({ lay: null }), false);
});
test('pathTo / lockOf / lockedIn：最近的锁定节点；容器锁定时里面的模块也算锁定', () => {
  const r = lock(sample(), 'c');
  assert.deepEqual(T.pathTo(r, 'd').map(n => n.id), ['root', 'm', 'c', 'd']);
  assert.equal(T.pathTo(r, 'nope'), null);
  assert.equal(T.lockOf(r, 'd').id, 'c');
  assert.equal(T.lockOf(r, 'c').id, 'c');
  assert.equal(T.lockOf(r, 'b'), null);
  assert.equal(T.lockOf(r, 'm'), null, '外层不受里面的锁影响');
  lock(r, 'd');
  assert.equal(T.lockOf(r, 'd').id, 'd', '取最近的');
  assert.equal(T.lockedIn(T.locate(r, 'm').n).id, 'c');
  assert.equal(T.lockedIn(T.locate(r, 'h').n), null);
});
test('lockBlocker：拖动 / 删除 / 拆开 / 复制 / 放进去，各自被哪个锁挡住', () => {
  const r = lock(sample(), 'c');
  const b = (op, id) => T.lockBlocker(r, op, id)?.id ?? null;
  assert.equal(b('move', 'c'), 'c'); assert.equal(b('move', 'd'), 'c'); assert.equal(b('move', 'b'), null);
  assert.equal(b('move', 'm'), null, '可以整体移动外层（锁定的模块跟着走，位置关系不变）');
  assert.equal(b('remove', 'm'), 'c', '删外层会连锁定的模块一起删');
  assert.equal(b('remove', 'b'), null);
  assert.equal(b('unwrap', 'c'), 'c');
  assert.equal(b('dup', 'd'), 'c', '副本会放进锁定的容器');
  assert.equal(b('dup', 'c'), null, '锁定的模块本身可以复制，副本放在外层');
  assert.equal(b('into', 'c'), 'c'); assert.equal(b('into', 'm'), null);
  assert.equal(b('move', 'nope'), null);
  const r2 = lock(sample(), 'd');
  assert.equal(T.lockBlocker(r2, 'unwrap', 'c').id, 'd', '直接的子模块锁定时不能拆开');
  assert.equal(T.lockBlocker(r2, 'unwrap', 'm'), null, '更深的锁不受影响');
});
test('moveBlocker：拖的节点锁定，或者目标容器锁定，都不能放', () => {
  const r = lock(sample(), 'c');
  const mb = (...a) => T.moveBlocker(r, ...a)?.id ?? null;
  assert.equal(mb('d', 'b', 'before'), 'c', '从锁定的容器里拖出来');
  assert.equal(mb('b', 'c', 'in'), 'c', '放进锁定的容器');
  assert.equal(mb('b', 'd', 'after'), 'c', '放到锁定容器里的模块旁边，等于放进那个容器');
  assert.equal(mb('b', 'c', 'after'), null, '放到锁定容器的旁边可以');
  assert.equal(mb('a', 'b', 'before'), null);
  const r2 = lock(sample(), 'p2');
  const pick = (t) => t.kids[1];
  assert.equal(T.moveBlocker(r2, 'b', 't', 'in', pick)?.id, 'p2', '放进分页时看实际放进的那一页');
  assert.equal(T.moveBlocker(r2, 'b', 't', 'in'), null);
  const before = JSON.stringify(r2); T.moveBlocker(r2, 'b', 't', 'in', pick); assert.equal(JSON.stringify(r2), before, '只检查，不改树');
});

/* ---------- 拖放落点（HB-020） ---------- */
test('planMove：放进哪个容器、排第几个、原地不动、不能放的原因', () => {
  const r = sample();
  const pm = (...a) => { const p = T.planMove(r, ...a); return p && (p.bad ? p.bad : `${p.host.id}#${p.index}${p.noop ? ' noop' : ''}`); };
  assert.equal(pm('b', 'c', 'in'), 'c#2', '放进容器：排在最后');
  assert.equal(pm('b', 'c', 'after'), 'm#1', '同一个容器里往后放：先拿走自己，位置减一');
  assert.equal(pm('b', 'c', 'before'), 'm#0 noop', '放到紧挨着的后一个前面：原地不动');
  assert.equal(pm('c', 'b', 'after'), 'm#1 noop');
  assert.equal(pm('c', 'b', 'before'), 'm#0');
  assert.equal(pm('e', 'c', 'in'), 'c#1 noop', '已经在最后，再放进同一个容器');
  assert.equal(pm('d', 'a', 'after'), 'h#1');
  assert.equal(pm('c', 'd', 'in'), 'self', '放进自己里面');
  assert.equal(pm('c', 'c', 'before'), 'self');
  assert.equal(pm('m', 'root', 'in'), 'root#2', '放进根：根的最后');
  assert.equal(pm('root', 'm', 'in'), null, '根不能拖');
  assert.equal(pm('b', 'nope', 'in'), null);
  assert.equal(T.planMove(r, 'b', 't', 'in', (t) => t.kids[1]).host.id, 'p2', '放进分页时看实际放进的那一页');
  T.locate(r, 'c').n.lay.lock = true;
  const lk = T.planMove(r, 'b', 'c', 'in'); assert.equal(lk.bad, 'lock'); assert.equal(lk.blocker.id, 'c');
  assert.equal(pm('d', 'b', 'before'), 'lock', '从锁定的容器里拖出来');
});
test('planMove 和 moveNode 一致：随机 3000 次，算出来的容器和位置就是实际移动后的位置；原地不动时树不变；不能放时 moveNode 也不改（防环）', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const r = sample();
  for (let i = 0; i < 3000; i++) {
    const all = ids(r), id = all[Math.floor(rnd() * all.length)], tid = all[Math.floor(rnd() * all.length)];
    const zone = ['before', 'after', 'in'][Math.floor(rnd() * 3)];
    const p = T.planMove(r, id, tid, zone);
    const before = JSON.stringify(r);
    const ok = T.moveNode(r, id, tid, zone);
    if (!p) { assert.equal(ok, false); continue; }
    if (p.bad) { assert.equal(ok, false, `${id} → ${tid} ${zone} 应该不能放`); assert.equal(JSON.stringify(r), before); continue; }
    assert.ok(ok);
    const L = T.locate(r, id);
    assert.equal(L.p, p.host, `${id} → ${tid} ${zone}：容器不对`);
    assert.equal(L.i, p.index, `${id} → ${tid} ${zone}：位置不对`);
    if (p.noop) assert.equal(JSON.stringify(r), before, `${id} → ${tid} ${zone}：原地不动但树变了`);
  }
});

/* ---------- 多选和批量操作（HB-022） ---------- */
test('siblingSet：只接受同一个容器里的节点，按位置排好；有根、不存在、跨容器、空时返回 null', () => {
  const r = sample();
  assert.deepEqual(T.siblingSet(r, ['c', 'b']).list.map(x => x.n.id), ['b', 'c']);
  assert.equal(T.siblingSet(r, ['b', 'c', 'b']).list.length, 2, '重复的只算一次');
  assert.equal(T.siblingSet(r, ['b', 'd']), null, '跨层级');
  assert.equal(T.siblingSet(r, ['h', 'b']), null, '不同容器');
  assert.equal(T.siblingSet(r, ['root']), null);
  assert.equal(T.siblingSet(r, ['b', 'nope']), null);
  assert.equal(T.siblingSet(r, []), null);
});
test('groupNodes：按原顺序包进新容器，放在第一个的位置；跨容器时不改树', () => {
  const r = sample();
  const mk = (keep, kids) => ({ id: 'g', type: 'box', lay: { ...keep }, kids });
  T.locate(r, 'h').n.kids.push(...norm({ id: 'x', type: 'box', kids: [{ id: 'y', type: 'clock' }, { id: 'z', type: 'note' }] }).kids);
  // h: a, y, z
  const g = T.groupNodes(r, ['z', 'a'], mk);
  assert.equal(g.id, 'g');
  assert.deepEqual(kidIds(r, 'h'), ['g', 'y']);
  assert.deepEqual(kidIds(r, 'g'), ['a', 'z']);
  const before = JSON.stringify(r);
  assert.equal(T.groupNodes(r, ['b', 'd'], mk), null);
  assert.equal(JSON.stringify(r), before);
});
test('dupNodes / removeNodes：副本按顺序放在最后一个后面、id 全新；删除只删选中的', () => {
  const r = sample();
  let n = 0; const copies = T.dupNodes(r, ['c', 'b'], () => 'n' + (++n));
  assert.deepEqual(copies.map(c => c.id), ['n1', 'n2']);
  assert.deepEqual(kidIds(r, 'm'), ['b', 'c', 'n1', 'n2']);
  assert.equal(T.duplicateIds(r).length, 0);
  assert.deepEqual(T.removeNodes(r, ['n2', 'b']).map(x => x.id), ['b', 'n2']);
  assert.deepEqual(kidIds(r, 'm'), ['c', 'n1']);
  assert.equal(T.removeNodes(r, ['c', 'a']), null);
  assert.deepEqual(kidIds(r, 'm'), ['c', 'n1']);
});
test('batchBlocker：任何一个被锁挡住就返回锁定的节点', () => {
  const r = sample();
  assert.equal(T.batchBlocker(r, 'group', ['b', 'c']), null);
  T.locate(r, 'c').n.lay.lock = true;
  assert.equal(T.batchBlocker(r, 'group', ['b', 'c']).id, 'c');
  assert.equal(T.batchBlocker(r, 'remove', ['b']), null);
  T.locate(r, 'c').n.lay.lock = false; T.locate(r, 'e').n.lay.lock = true;
  assert.equal(T.batchBlocker(r, 'remove', ['b', 'c']).id, 'e', '删除时看里面的锁');
  assert.equal(T.batchBlocker(r, 'group', ['b', 'c']), null, '分组不看里面的锁');
});
test('copyStyle / pasteStyle：只复制外观，不碰位置、尺寸、外边距、隐藏、锁定；磨砂只贴到容器，内容对齐只贴到模块', () => {
  const r = sample();
  const b = T.locate(r, 'b').n, c = T.locate(r, 'c').n, e = T.locate(r, 'e').n;
  Object.assign(b.lay, { card: true, p: [1, 2, 3, 4], cls: 'k', span: 3, m: [9, 9, 9, 9], hide: true, lock: true, frost: true });
  b.colors = { '--card': '#112233' }; b.align = 'right';
  const st = T.copyStyle(b);
  assert.deepEqual(Object.keys(st.lay).sort(), ['card', 'cls', 'frost', 'p']);
  assert.equal(st.align, 'right');
  const keep = JSON.stringify({ span: e.lay.span, m: e.lay.m, hide: e.lay.hide, w: e.lay.w, lock: e.lay.lock });
  assert.equal(T.pasteStyle(e, st), true);
  assert.deepEqual([e.lay.card, e.lay.p, e.lay.cls, e.colors['--card'], e.align], [true, [1, 2, 3, 4], 'k', '#112233', 'right']);
  assert.notEqual(e.lay.frost, true, '磨砂底不贴到模块上');
  assert.equal(JSON.stringify({ span: e.lay.span, m: e.lay.m, hide: e.lay.hide, w: e.lay.w, lock: e.lay.lock }), keep);
  e.lay.p[0] = 99; assert.equal(b.lay.p[0], 1, '贴上去的是副本'); assert.equal(st.lay.p[0], 1, '贴上去的不是复制下来的那一份');
  assert.equal(T.pasteStyle(e, T.copyStyle(e)), false, '贴自己的样式没有改动');
  T.pasteStyle(c, st);
  c.lay.p[1] = 77; assert.equal(e.lay.p[1], 2, '贴到两个模块上的不是同一份');
  assert.equal(c.lay.frost, true); assert.equal('align' in c, false);
  const plain = T.copyStyle(T.locate(r, 'd').n);
  T.pasteStyle(e, plain); assert.equal('colors' in e, false, '没有颜色的样式会清掉颜色');
});
