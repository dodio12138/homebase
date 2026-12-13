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

/* ---------- HB-025：操作 ---------- */
const base = () => S.migrate({ layout: L('默认的') }, { now: NOW }).spaces;
test('add：新空间的布局进 data（去掉 space 标记、savedAt 是创建时间）；after 决定位置；不修改输入；到上限返回 null', () => {
  const sp = base(), before = JSON.stringify(sp);
  const r = S.add(sp, { name: '  工作 ', layout: L('新的', { space: 'default' }), now: 7 });
  assert.equal(JSON.stringify(sp), before);
  assert.ok(S.isId(r.id) && r.id !== 'default');
  assert.deepEqual(r.spaces.list.map(x => x.name), ['', '工作']);
  assert.equal(r.spaces.data[r.id].root.kids[0].text, '新的');
  assert.equal(r.spaces.data[r.id].savedAt, 7);
  assert.equal('space' in r.spaces.data[r.id], false);
  assert.equal(r.spaces.active, 'default', '新建不换过去');
  const r2 = S.add(r.spaces, { name: '中间', layout: L(), after: 'default' });
  assert.deepEqual(r2.spaces.list.map(x => x.name), ['', '中间', '工作']);
  assert.equal(S.add(sp, { layout: { nope: 1 } }), null);
  let big = sp; for (let i = 1; i < S.MAX_SPACES; i++) big = S.add(big, { layout: L() }).spaces;
  assert.equal(big.list.length, S.MAX_SPACES); assert.equal(S.add(big, { layout: L() }), null);
});
test('switchTo：当前布局存进 data，目标布局拿出来；来回换内容不变；不能换到归档的、不存在的、当前的', () => {
  const a = S.add(base(), { name: 'W', layout: L('W 的') });
  const cur = L('默认的', { space: 'default', savedAt: 9 });
  const r = S.switchTo(a.spaces, a.id, cur);
  assert.equal(r.spaces.active, a.id);
  assert.equal(r.layout.root.kids[0].text, 'W 的');
  assert.equal(r.spaces.data[a.id], undefined);
  assert.equal(r.spaces.data.default.root.kids[0].text, '默认的');
  assert.equal(r.spaces.data.default.savedAt, 9);
  assert.equal('space' in r.spaces.data.default, false);
  const back = S.switchTo(r.spaces, 'default', { ...r.layout, space: a.id });
  assert.equal(back.layout.root.kids[0].text, '默认的');
  assert.equal(back.spaces.data[a.id].root.kids[0].text, 'W 的');
  assert.deepEqual(S.clean(back.spaces).fixes, [], '换完以后索引是干净的');
  assert.equal(S.switchTo(a.spaces, 'default', cur), null, '已经是当前空间');
  assert.equal(S.switchTo(a.spaces, 'nope', cur), null);
  assert.equal(S.switchTo(S.archive(a.spaces, a.id), a.id, cur), null, '归档的不能换过去');
  assert.equal(S.switchTo(a.spaces, a.id, null), null, '当前布局读不了时不换（不能把它丢了）');
});
test('rename / archive / unarchive / remove / putBack / move', () => {
  let sp = S.add(base(), { name: 'A', layout: L('A') }).spaces;
  const A = sp.list[1].id;
  sp = S.add(sp, { name: 'B', layout: L('B') }).spaces; const B = sp.list[2].id;
  assert.equal(S.rename(sp, A, ' x'.repeat(30)).list[1].name.length, 40);
  assert.equal(S.rename(sp, 'nope', 'x'), null);
  assert.equal(S.archive(sp, 'default'), null, '当前空间不能归档');
  const ar = S.archive(sp, A);
  assert.equal(ar.list[1].archived, true); assert.ok(ar.data[A], '归档不删数据');
  assert.deepEqual(S.live(ar).map(x => x.id), ['default', B]);
  assert.equal(S.unarchive(ar, A).list[1].archived, false);
  assert.equal(S.remove(sp, A), null, '没归档的不能删');
  const rm = S.remove(ar, A);
  assert.deepEqual(rm.spaces.list.map(x => x.id), ['default', B]); assert.equal(rm.spaces.data[A], undefined);
  const pb = S.putBack(rm.spaces, rm.removed);
  assert.deepEqual(pb, ar, '撤销删除后和删除前一样');
  assert.equal(S.putBack(pb, rm.removed), null, '已经在了');
  assert.deepEqual(S.move(sp, B, -1).list.map(x => x.id), ['default', B, A]);
  assert.equal(S.move(sp, 'default', -1), null); assert.equal(S.move(sp, B, 1), null);
  assert.deepEqual(S.move(ar, B, -1).list.map(x => x.id), [B, A, 'default'], '跳过归档的：B 和默认空间换位置，归档的 A 不动');
});
test('clean / forBackup 保留「不显示切换按钮」', () => {
  const sp = { ...base(), chip: false };
  assert.equal(S.clean(sp).spaces.chip, false);
  assert.equal(S.forBackup(sp).chip, false);
  assert.equal('chip' in S.clean(base()).spaces, false);
});

/* ---------- HB-026：同步 ---------- */
const same = (a, b) => JSON.stringify({ p: a.page, r: a.root }) === JSON.stringify({ p: b.page, r: b.root });
test('entry 只在打开同步时带 sync / rev / pushedAt；clean 保留', () => {
  assert.deepEqual(S.entry('x', { sync: true, rev: 3, pushedAt: 9 }), { id: 'x', name: '', at: 0, archived: false, sync: true, rev: 3, pushedAt: 9 });
  assert.deepEqual(S.entry('x', { sync: false, rev: 3, pushedAt: 9 }), { id: 'x', name: '', at: 0, archived: false });
  assert.deepEqual(S.entry('x', { sync: true, rev: -1, pushedAt: 'x' }), { id: 'x', name: '', at: 0, archived: false, sync: true });
  const c = S.clean({ v: 1, active: 'default', list: [{ id: 'default' }, { id: 'w', sync: true, rev: 2, pushedAt: 7 }], data: { w: L() } });
  assert.deepEqual(c.spaces.list[1], { id: 'w', name: '', at: 0, archived: false, sync: true, rev: 2, pushedAt: 7 });
});
test('syncPull：新空间、关了同步、看过的版本、内容一样、直接用、两边都改了（按保存时间决定谁留下）', () => {
  const R = (text, rev, savedAt) => ({ rev, savedAt, layout: L(text) });
  const e = { id: 'w', sync: true, rev: 2, pushedAt: 100 };
  const local = (text, savedAt) => ({ ...L(text), savedAt });
  assert.equal(S.syncPull(undefined, null, R('x', 1, 5), same), 'create');
  assert.equal(S.syncPull({ ...e, sync: false }, local('a', 100), R('x', 3, 200), same), 'ignore');
  assert.equal(S.syncPull(e, local('a', 100), R('x', 2, 100), same), 'seen', '自己推送的那一版');
  assert.equal(S.syncPull(e, local('a', 100), R('x', 2, 150), same), 'conflict-take', '修订号一样但不是同一版：另一台电脑同时推送，盖掉了这里推送的那份，两份都要留');
  assert.equal(S.syncPull(e, local('a', 100), R('x', 1, 90), same), 'conflict-keep', '修订号更小、不是看过的版本：同样是被盖掉了；这里的更新就留这里的');
  assert.equal(S.syncPull(e, local('a', 100), R('a', 1, 90), same), 'same', '内容一样就不算冲突');
  assert.equal(S.syncPull(e, local('a', 100), R('a', 3, 200), same), 'same');
  assert.equal(S.syncPull(e, local('a', 100), R('b', 3, 200), same), 'take', '本地没改：直接用');
  assert.equal(S.syncPull(e, local('a', 150), R('b', 3, 200), same), 'conflict-take', '两边都改了，同步来的更新');
  assert.equal(S.syncPull(e, local('a', 250), R('b', 3, 200), same), 'conflict-keep', '两边都改了，本地的更新');
  assert.equal(S.syncPull(e, local('a', 50), R('b', 3, 10), same), 'take', '时钟往回调了也看修订号：本地没改就用同步来的');
  assert.equal(S.syncPull({ ...e, pushedAt: undefined }, local('a', 1), R('b', 3, 200), same), 'conflict-take', '没推送过的本地内容算改过');
  assert.equal(S.syncPull(e, local('a', 100), { rev: 3, savedAt: 1, layout: { nope: 1 } }, same), 'ignore', '读不了的不用');
});
test('syncDirty', () => {
  const l = (savedAt) => ({ ...L(), savedAt });
  assert.equal(S.syncDirty({ sync: true, pushedAt: 5 }, l(5)), false);
  assert.equal(S.syncDirty({ sync: true, pushedAt: 5 }, l(6)), true);
  assert.equal(S.syncDirty({ sync: true }, l(1)), true, '没推送过');
  assert.equal(S.syncDirty({ sync: false }, l(9)), false);
  assert.equal(S.syncDirty(undefined, l(9)), false);
});

// ---------- 按时间切换（HB-032） ----------
const L4 = { v: 4, page: {}, root: { id: 'root', kids: [] } };
const idx = (auto, extra = {}) => ({ v: 1, active: 'default', list: [{ id: 'default', name: '', at: 0, archived: false }, { id: 'work', name: '工作', at: 0, archived: false }, { id: 'old', name: '旧', at: 0, archived: true }], data: { work: L4, old: L4 }, auto, ...extra });
// 2027-06-07 是星期一
const at = (day, h, m = 0) => new Date(2027, 5, day, h, m);
const WORK = { id: 'w', space: 'work', days: [1, 2, 3, 4, 5], from: '09:00', to: '18:00' };

test('cleanAuto：默认关闭；坏的规则去掉，时间换成默认，重复 id 换掉，最多 12 条，last 只认存在的规则', () => {
  assert.deepEqual(S.cleanAuto(undefined), { on: false, rules: [], rest: '', last: '' });
  assert.deepEqual(S.cleanAuto('x'), S.AUTO_DEF);
  const a = S.cleanAuto({ on: 'yes', rules: [WORK, { id: 'w', space: 'work', days: [6, 0, 0, 9], from: '25:00', to: 'x' }, { space: 'BAD SPACE', days: [1] }, { space: 'work', days: [] }, 'x'], rest: 'nope!', last: 'gone' });
  assert.equal(a.on, false);
  assert.equal(a.rules.length, 2);
  assert.notEqual(a.rules[1].id, 'w');
  assert.deepEqual(a.rules[1].days, [0, 6]);
  assert.deepEqual([a.rules[1].from, a.rules[1].to], ['09:00', '18:00']);
  assert.equal(a.rest, ''); assert.equal(a.last, '');
  assert.equal(S.cleanAuto({ rules: Array.from({ length: 20 }, () => ({ ...WORK, id: undefined })) }).rules.length, S.MAX_RULES);
  assert.equal(S.cleanAuto({ rules: [WORK], last: 'w@2027-06-07' }).last, 'w@2027-06-07');
  assert.equal(S.cleanAuto({ rules: [WORK], last: 'w' }).last, '', '旧格式 / 坏的时段丢掉');
  assert.equal(S.cleanAuto({ rules: [WORK], last: 'x@2027-06-07' }).last, '', '不存在的规则');
  assert.equal(S.cleanAuto({ rules: [{ ...WORK, id: 'rest' }] }).rules[0].id === 'rest', false, '规则 id 不能和「其余时间」一样');
});

test('clean / forBackup：auto 留着并校验；没设过的不加', () => {
  const c = S.clean(idx({ on: true, rules: [WORK], rest: 'default', last: 'w@2027-06-07' }));
  assert.deepEqual(c.fixes, []);
  assert.deepEqual(c.spaces.auto.rules, [WORK]);
  assert.deepEqual(S.forBackup(c.spaces).auto, c.spaces.auto);
  assert.equal('auto' in S.clean(idx(undefined)).spaces, false);
  assert.equal('auto' in S.forBackup(S.clean(idx(undefined)).spaces), false);
  const bad = S.clean(idx({ on: true, rules: 'x' }));
  assert.deepEqual(bad.fixes, ['auto']); assert.deepEqual(bad.spaces.auto.rules, []);
});

test('ruleOn / autoSlot：星期、开始包含结束不包含、跨午夜算开始那天、全天、第一条符合的优先', () => {
  assert.equal(S.ruleOn(WORK, at(7, 9, 0)), true);
  assert.equal(S.ruleOn(WORK, at(7, 8, 59)), false);
  assert.equal(S.ruleOn(WORK, at(7, 18, 0)), false);
  assert.equal(S.ruleOn(WORK, at(12, 10)), false, '星期六');
  const night = { id: 'n', space: 'default', days: [5], from: '22:00', to: '02:00' }; // 星期五晚上
  assert.equal(S.ruleOn(night, at(11, 23)), true);
  assert.equal(S.ruleOn(night, at(12, 1, 30)), true, '星期六凌晨算星期五的');
  assert.equal(S.ruleOn(night, at(12, 2)), false);
  assert.equal(S.ruleOn(night, at(11, 1)), false, '星期五凌晨是星期四的');
  assert.equal(S.ruleOn({ ...WORK, from: '00:00', to: '00:00', days: [0] }, at(13, 23, 59)), true, '全天');
  assert.equal(S.ruleOn({ ...WORK, from: '00:00', to: '00:00', days: [0] }, at(14, 10)), false, '全天也只在选的那几天');
  const a = { rules: [{ ...WORK, id: 'lunch', space: 'default', from: '12:00', to: '13:00' }, WORK], rest: 'default' };
  assert.deepEqual(S.autoSlot(a, at(7, 12, 30)), { key: 'lunch@2027-06-07', space: 'default' });
  assert.deepEqual(S.autoSlot(a, at(7, 14)), { key: 'w@2027-06-07', space: 'work' });
  assert.equal(S.autoSlot({ rules: [night] }, at(12, 1)).key, 'n@2027-06-11', '跨午夜的时段算开始那天');
  assert.equal(S.autoSlot({ rules: [night] }, at(11, 23)).key, 'n@2027-06-11');
  assert.deepEqual(S.autoSlot(a, at(12, 14)), { key: 'rest', space: 'default' });
  assert.deepEqual(S.autoSlot({ rules: [] }, at(7, 9)), { key: 'rest', space: '' });
});

test('autoDue / autoMark：关闭时不换；时段没变不换（手动换的保留）；已经在那里、空间归档或不在时只记时段', () => {
  const on = (x) => idx({ on: true, rules: [WORK], rest: 'default', last: '', ...x });
  assert.equal(S.autoDue(idx({ on: false, rules: [WORK] }), at(7, 10)), null);
  assert.equal(S.autoDue(idx(undefined), at(7, 10)), null);
  assert.deepEqual(S.autoDue(on(), at(7, 10)), { key: 'w@2027-06-07', space: 'work', go: 'work' });
  assert.equal(S.autoDue(on({ last: 'w@2027-06-07' }), at(7, 10)), null, '这个时段已经换过：手动换回来的保留');
  assert.deepEqual(S.autoDue(on({ last: 'w@2027-06-07' }), at(8, 10)).go, 'work', '第二天是新的时段（中间没看到「其余时间」也一样）');
  assert.deepEqual(S.autoDue(on({ last: 'w@2027-06-07' }), at(7, 19)), { key: 'rest', space: 'default', go: null }, '已经在默认空间');
  assert.deepEqual(S.autoDue(on({ rules: [{ ...WORK, space: 'old' }] }), at(7, 10)), { key: 'w@2027-06-07', space: 'old', go: null }, '归档的空间不换过去');
  assert.deepEqual(S.autoDue(on({ rules: [{ ...WORK, space: 'gone' }] }), at(7, 10)).go, null);
  assert.deepEqual(S.autoDue(on({ rest: '' }), at(12, 10)), { key: 'rest', space: '', go: null });
  const sp = on(), m = S.autoMark(sp, 'w@2027-06-07');
  assert.equal(m.auto.last, 'w@2027-06-07'); assert.equal(sp.auto.last, '', '不修改输入');
  assert.equal(S.autoDue(m, at(7, 17)), null);
});

test('autoNext：到下一次真的换时段的毫秒（看星期，跳过不变的时间点）；关闭或没有规则时 null；至少 1 秒', () => {
  const a = { on: true, rules: [WORK] }, H = 60 * 60e3;
  assert.equal(S.autoNext(a, at(7, 8, 0)), H);
  assert.equal(S.autoNext(a, at(7, 10, 0)), 8 * H);
  assert.equal(S.autoNext(a, at(7, 20, 0)), 13 * H, '星期一晚上 → 星期二 9 点（午夜时段不变）');
  assert.equal(S.autoNext(a, at(11, 20, 0)), (4 + 24 * 2 + 9) * H, '星期五晚上 → 下星期一 9 点');
  const full = { on: true, rules: [{ ...WORK, from: '00:00', to: '00:00', days: [1, 2] }] };
  assert.equal(S.autoNext(full, at(7, 20, 0)), 4 * H, '全天规则：第二天是新的时段');
  assert.equal(S.autoNext({ ...a, on: false }, at(7, 8)), null);
  assert.equal(S.autoNext({ on: true, rules: [] }, at(7, 8)), null);
  const t = at(7, 8, 59); t.setSeconds(59, 900);
  assert.equal(S.autoNext(a, t), 1000);
});
