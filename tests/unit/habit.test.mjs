// 习惯追踪（HB-052 拆出来的第一项）的纯逻辑
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const H = require('../../extension/core/habit.js');
const L = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();

test('天号：本机日期，一天之内都一样，跨月跨年连续；坏日期不收', () => {
  const t = H.dayNum(L(2026, 12, 14, 0, 0));
  assert.equal(H.dayNum(L(2026, 12, 14, 23, 59)), t);
  assert.equal(H.dayNum(L(2026, 12, 15, 0, 0)), t + 1);
  assert.equal(H.dayNum(L(2027, 1, 1, 12)), t + 18);
  assert.equal(H.dayNum(L(2026, 3, 9, 12)) - H.dayNum(L(2026, 3, 7, 12)), 2, '跨夏令时也是整天');
  assert.equal(H.dayStr(t), '2026-12-14');
  assert.equal(H.strDay('2026-12-14'), t);
  // 天号按本机日期，不是 UTC 日期：换几个时区各开一个进程算（这台电脑可能正好是 UTC+0）
  const lib = require.resolve('../../extension/core/habit.js');
  for (const tz of ['Asia/Shanghai', 'America/New_York']) {
    const out = execFileSync(process.execPath, ['-e', `const H = require(${JSON.stringify(lib)}); const L = (h) => new Date(2026, 11, 14, h, 30).getTime();
      console.log([H.dayNum(L(0)), H.dayNum(L(23)), H.strDay('2026-12-14')].join(','))`], { env: { ...process.env, TZ: tz }, encoding: 'utf8' }).trim().split(',').map(Number);
    assert.deepEqual(out, [out[2], out[2], out[2]], tz + '：本机 12 月 14 日的 0:30 和 23:30 都是 12 月 14 日');
  }
  for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '', null, 5, '2026-12-14T00:00']) assert.equal(H.strDay(bad), null, String(bad));
});

test('记录的编码：往返一样；最近一年之外的去掉；末尾的 0 去掉；坏的当作没有', () => {
  const end = H.strDay('2026-12-14');
  const days = new Set([end, end - 1, end - 5, end - 370, end - 371, end + 1]);
  const hex = H.encode(days, end);
  assert.match(hex, /^[0-9a-f]*[1-9a-f]$/);
  assert.equal(hex.length, Math.ceil(371 / 4));
  assert.deepEqual([...H.decode(hex, end)].sort((a, b) => a - b), [end - 370, end - 5, end - 1, end]);
  assert.equal(H.encode(new Set(), end), '');
  assert.equal(H.encode(new Set([end - 4]), end), '01');
  assert.deepEqual([...H.decode('3', end)].sort(), [end - 1, end].sort());
  assert.equal(H.decode('zz', end).size, 0);
  assert.equal(H.decode('1z', end).size, 0, '有一个坏字符，整条当作没有');
  assert.equal(H.decode('1', null).size, 0);
  assert.equal(H.decode('f'.repeat(500), end).size, 371, '太长的只读最近一年');
});

test('读和写：校验并补齐、不修改输入、按 logEnd 对齐；过了几天再写，旧的打卡日期不变', () => {
  const b = { logEnd: '2026-12-10', habits: [
    { id: 'a', t: '  跑步  ', log: '3' }, { id: 'a', t: '读书', log: '1' }, { t: '' }, null, 'x', { id: 'bad id!', t: '冥想', log: 'zz' },
    ...Array.from({ length: 20 }, (_, i) => ({ id: 'n' + i, t: '习惯' + i })) ] };
  const before = JSON.stringify(b);
  const list = H.read(b);
  assert.equal(JSON.stringify(b), before, '不修改输入');
  assert.equal(list.length, H.MAX_HABITS);
  assert.equal(list[0].t, '跑步');
  assert.equal(new Set(list.map(h => h.id)).size, list.length, 'id 不重复');
  assert.equal(list[0].id, 'a'); assert.notEqual(list[1].id, 'a'); assert.match(list[2].id, /^h[a-z0-9]+$/);
  const d10 = H.strDay('2026-12-10');
  assert.deepEqual([...list[0].days].sort(), [d10 - 1, d10].sort());
  assert.equal(list[2].days.size, 0);
  const today = d10 + 4, w = H.write(list, today);
  assert.equal(w.logEnd, '2026-12-14');
  assert.deepEqual([...H.read(w)[0].days].sort(), [d10 - 1, d10].sort(), '过了 4 天再写，打卡的日期不变');
  assert.equal(H.read({ habits: [{ t: '没有 logEnd', log: 'f' }] })[0].days.size, 0);
  assert.deepEqual(H.read(null), []);
  assert.equal(H.read({ habits: [{ t: 'x'.repeat(99) }] })[0].t.length, H.MAX_NAME);
  const fut = H.write([{ id: 'a', t: 'x', days: new Set([today + 1, today]) }], today);
  assert.deepEqual([...H.read(fut)[0].days], [today], '以后的日子不写');
});

test('加、改名、删、移动、打卡：返回新的，不修改输入；做不了返回 null', () => {
  const today = H.strDay('2026-12-14');
  let l = H.add([], '  早睡 ');
  assert.equal(l.length, 1); assert.equal(l[0].t, '早睡');
  assert.equal(H.add(l, '   '), null);
  const l2 = H.add(l, '喝水');
  assert.equal(l.length, 1, '不修改输入');
  const id = l2[0].id, id2 = l2[1].id;
  const t1 = H.toggle(l2, id, today, today);
  assert.ok(t1[0].days.has(today)); assert.ok(!l2[0].days.has(today), '不修改输入');
  assert.ok(!H.toggle(t1, id, today, today)[0].days.has(today), '再点一次取消');
  assert.ok(H.toggle(l2, id, today - 3, today)[0].days.has(today - 3), '可以补前几天');
  assert.equal(H.toggle(l2, id, today + 1, today), null, '以后的日子不能打');
  assert.equal(H.toggle(l2, id, today - H.WINDOW, today), null);
  assert.equal(H.toggle(l2, id, 1.5, today), null);
  assert.equal(H.toggle(l2, 'nope', today, today), null);
  assert.equal(H.rename(l2, id, ' 十一点前睡 ')[0].t, '十一点前睡');
  assert.deepEqual(H.rename(l2, id, '  ').map(h => h.id), [id2], '改成空就是删掉');
  assert.deepEqual(H.remove(l2, id2).map(h => h.id), [id]);
  assert.equal(H.remove(l2, 'nope'), null);
  assert.deepEqual(H.move(l2, id2, -1).map(h => h.id), [id2, id]);
  assert.deepEqual(H.move(l2, id, -5).map(h => h.id), [id, id2]);
  let full = [];
  for (let i = 0; i < H.MAX_HABITS; i++) full = H.add(full, 'x' + i);
  assert.equal(H.add(full, 'more'), null, '最多 12 个');
});

test('连续天数、最长、最近 n 天', () => {
  const t = 1000, s = (...ks) => new Set(ks.map(k => t - k));
  assert.equal(H.streak(s(0, 1, 2, 4), t), 3);
  assert.equal(H.streak(s(1, 2, 4), t), 2, '今天还没打，不算断');
  assert.equal(H.streak(s(2, 3), t), 0, '昨天没打就断了');
  assert.equal(H.streak(new Set(), t), 0);
  assert.equal(H.best(s(0, 1, 2, 4, 5, 6, 7, 9)), 4);
  assert.equal(H.best(new Set()), 0);
  assert.equal(H.count(s(0, 1, 6, 7, 30), t, 7), 3);
  assert.equal(H.count(s(0, 1, 6, 7, 30), t, 28), 4);
});
