// core/spaces.js 的单元测试（HB-024）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../../extension/core/spaces.js');

const L = (text = '便签', extra = {}) => ({ v: 4, page: { title: 'x' }, root: { id: 'root', type: 'box', kids: [{ id: 'n1', type: 'note', text }] }, savedAt: 5, ...extra });
const NOW = 1000;

test('migrate：以前的版本（没有索引）→ 当前布局变成默认空间，写索引和一次原样备份；布局本身不动', () => {
  const layout = L();
  const before = JSON.stringify(layout);
  const r = S.migrate({ layout }, { now: NOW });
  assert.deepEqual(r.spaces, { v: 1, active: 'default', list: [{ id: 'default', name: '', at: NOW, archived: false }], data: {} });
  assert.deepEqual(Object.keys(r.write).sort(), ['layoutV4Backup', 'spaces']);
  assert.deepEqual(r.write.layoutV4Backup, { at: NOW, layout });
  assert.equal(JSON.stringify(layout), before, '不修改输入（节点 id 和内容不变）');
  r.write.layoutV4Backup.layout.root.kids[0].text = '改了';
  assert.equal(layout.root.kids[0].text, '便签', '备份是副本');
});
test('migrate：幂等；已有备份不覆盖；全新安装什么都不写', () => {
  const layout = L();
  const first = S.migrate({ layout }, { now: NOW });
  const second = S.migrate({ layout, spaces: first.write.spaces, layoutV4Backup: first.write.layoutV4Backup }, { now: NOW + 5 });
  assert.deepEqual(second.write, {}, '第二次不再写');
  assert.deepEqual(second.spaces, first.spaces);
  const again = S.migrate({ layout, layoutV4Backup: { at: 1, layout: L('更早的') } }, { now: NOW });
  assert.equal('layoutV4Backup' in again.write, false, '已经有回退备份时不覆盖');
  const fresh = S.migrate({}, { now: NOW });
  assert.deepEqual(fresh.write, {}, '全新安装不写存储');
  assert.equal(fresh.spaces.active, 'default');
  assert.deepEqual(S.migrate({ layout: { v: 4, page: {} } }, { now: NOW }).write, {}, '读不了的布局不算有布局');
});
test('migrate：布局上的 space 和索引不一致时以布局为准；索引里这个空间的旧布局留成另一个空间', () => {
  const spaces = { v: 1, active: 'a', list: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], data: { b: L('B 的旧布局') } };
  const r = S.migrate({ layout: L('B 的新布局', { space: 'b' }), spaces }, { now: NOW });
  assert.equal(r.spaces.active, 'b');
  assert.equal(r.spaces.data.b, undefined, '当前空间不在 data 里');
  const kept = Object.entries(r.spaces.data).find(([, x]) => x.root.kids[0].text === 'B 的旧布局');
  assert.ok(kept && kept[0] !== 'a' && kept[0] !== 'b', '旧布局留成新的空间：' + JSON.stringify(Object.keys(r.spaces.data)));
  assert.equal(r.spaces.list.find(x => x.id === kept[0]).name, 'B');
  assert.ok(r.fixes.includes('tag') && r.write.spaces);
  const unknown = S.migrate({ layout: L('x', { space: 'zzz' }), spaces: { v: 1, active: 'a', list: [{ id: 'a' }], data: {} } }, { now: NOW });
  assert.deepEqual(unknown.spaces.list.map(x => x.id), ['a', 'zzz']);
  assert.equal(unknown.spaces.active, 'zzz');
});
test('migrate：索引坏了（不是对象、版本不对）→ 原样备份进 spacesBroken，重建', () => {
  for (const bad of ['x', 42, { v: 2, list: [] }, { v: 1 }, []]) {
    const r = S.migrate({ layout: L(), spaces: bad }, { now: NOW });
    assert.deepEqual(r.write.spacesBroken, { at: NOW, spaces: bad }, JSON.stringify(bad));
    assert.equal(r.spaces.active, 'default');
    assert.equal(r.fixes[0], 'broken');
  }
});
test('clean：坏条目、重复 id 去掉；data 里有 list 里没有的补条目（不丢布局）；当前空间不存在或已归档时修正', () => {
  const raw = { v: 1, active: 'gone', list: [{ id: 'a', name: '  工作  ', at: 3 }, { id: 'a' }, { id: 'BAD ID' }, null, { id: 'c', archived: true }], data: { b: L('孤儿'), c: L('C'), x: 'not layout', 'Bad Key': L() } };
  const { spaces, fixes } = S.clean(raw);
  assert.deepEqual(spaces.list.map(x => x.id), ['a', 'c', 'b']);
  assert.equal(spaces.list[0].name, '工作');
  assert.equal(spaces.active, 'a', '当前空间不存在时用第一个没归档的');
  assert.deepEqual(Object.keys(spaces.data).sort(), ['b', 'c']);
  assert.ok(['bad-entry', 'bad-data', 'orphan', 'active'].every(f => fixes.includes(f)), fixes.join());
  const arch = S.clean({ v: 1, active: 'c', list: [{ id: 'c', archived: true }], data: {} });
  assert.equal(arch.spaces.list[0].archived, false, '当前空间不能是归档的');
  const empty = S.clean({ v: 1, active: 'q', list: [], data: {} });
  assert.deepEqual(empty.spaces.list.map(x => x.id), ['default']);
  assert.equal(S.clean({ v: 1, list: [{ id: 'a' }], data: {} }).spaces.active, 'a');
  assert.equal(S.clean(null), null);
});
test('clean：data 里有当前空间的布局时换个 id 留着；名字截到 40 字；幂等；不修改输入', () => {
  const raw = { v: 1, active: 'a', list: [{ id: 'a', name: 'x'.repeat(60) }], data: { a: L('多出来的') } };
  const before = JSON.stringify(raw);
  const { spaces, fixes } = S.clean(raw);
  assert.equal(spaces.data.a, undefined);
  assert.equal(Object.values(spaces.data)[0].root.kids[0].text, '多出来的');
  assert.ok(fixes.includes('active-data'));
  assert.equal(spaces.list[0].name.length, 40);
  assert.equal(JSON.stringify(raw), before);
  const twice = S.clean(spaces);
  assert.deepEqual(twice.spaces, spaces); assert.deepEqual(twice.fixes, []);
});
test('newId / forBackup / activeEntry', () => {
  const taken = new Set(['s-aaaaaa']);
  const id = S.newId(taken);
  assert.ok(S.isId(id) && !taken.has(id));
  const sp = S.migrate({ layout: L() }, { now: NOW }).spaces;
  assert.equal(S.activeEntry(sp).id, 'default');
  const b = S.forBackup(sp); b.list[0].name = 'x';
  assert.equal(sp.list[0].name, '', 'forBackup 是副本');
});
