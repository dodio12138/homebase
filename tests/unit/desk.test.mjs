// 阅读台、项目卡、专注计时（HB-050）的纯逻辑
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const D = require('../../extension/core/desk.js');
const S = require('../../extension/core/shelf.js');
const L = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();

test('阅读台：只排没读的；三种顺序；本周读完（周一起、只算有时间的）', () => {
  const later = [
    { id: 'a', url: 'https://a.com', at: 3, pinned: false, done: false }, { id: 'b', url: 'https://b.com', at: 1, pinned: true, done: false },
    { id: 'c', url: 'https://c.com', at: 5, pinned: false, done: false }, { id: 'd', url: 'https://d.com', at: 9, done: true }, null, 'x'];
  assert.deepEqual(D.queue(later).map(x => x.id), ['b', 'c', 'a']);
  assert.deepEqual(D.queue(later, 'oldest').map(x => x.id), ['b', 'a', 'c']);
  assert.deepEqual(D.queue(later, 'newest').map(x => x.id), ['c', 'a', 'b']);
  assert.deepEqual(D.queue(null), []);
  const now = L(2026, 12, 16, 10); // 周三
  assert.equal(D.weekStart(now), L(2026, 12, 14));
  assert.equal(D.weekStart(L(2026, 12, 20, 23)), L(2026, 12, 14), '周日还算这周');
  assert.equal(D.weekStart(L(2026, 12, 21, 0, 1)), L(2026, 12, 21));
  const w = [{ done: true, doneAt: L(2026, 12, 14, 0, 0) }, { done: true, doneAt: L(2026, 12, 13, 23, 59) }, { done: true }, { done: false, doneAt: now }, { done: true, doneAt: now + 3600e3 }, { done: true, doneAt: now - 1 }];
  assert.equal(D.weekDone(w, now), 2);
});

test('稍后读的 doneAt（HB-050）：标为已读时记下时间，标回没读时去掉；旧数据照常读', () => {
  let s = S.addLater(S.empty(), { url: 'https://x.com/a', now: 1 }).shelf ?? S.addLater(S.empty(), { url: 'https://x.com/a', now: 1 });
  s = s.shelf || s;
  const id = s.later[0].id;
  const s1 = S.updateLater(s, id, { done: true, now: 1000 });
  assert.equal(s1.later[0].doneAt, 1000);
  assert.equal(S.updateLater(s1, id, { done: true, now: 2000 }).later[0].doneAt, 1000, '已经是已读：时间不变');
  assert.equal('doneAt' in S.updateLater(s1, id, { done: false }).later[0], false);
  const c = S.clean({ later: [{ id: 'l1', url: 'https://y.com', done: true, doneAt: 5 }, { id: 'l2', url: 'https://z.com', done: false, doneAt: 5 }, { id: 'l3', url: 'https://w.com', done: true, doneAt: 'x' }] }).shelf;
  assert.deepEqual(c.later.map(x => x.doneAt), [5, undefined, undefined]);
});

test('项目卡：校验、补齐、长度和个数上限、链接只收 http(s)', () => {
  const p = D.project({ name: '  Homebase  ', status: 'weird', next: 'x'.repeat(300), due: '2026-02-30x',
    steps: [{ id: 's1', t: 'one', done: true }, { id: 's1', t: 'dup id' }, { t: '' }, { t: 'y'.repeat(200) }, null],
    links: [{ t: 'Repo', u: 'https://github.com/x' }, { u: 'javascript:alert(1)' }, { u: ['https://u:p', 'x.com'].join('@') }, { u: 'ftp://x' }] });
  assert.equal(p.name, 'Homebase'); assert.equal(p.status, 'active'); assert.equal(p.next.length, 200); assert.equal(p.due, '');
  assert.equal(p.steps.length, 3); assert.equal(new Set(p.steps.map(s => s.id)).size, 3); assert.equal(p.steps[2].t.length, 120);
  assert.deepEqual(p.links, [{ t: 'Repo', u: 'https://github.com/x' }]);
  assert.deepEqual(D.project(null), { name: '', status: 'active', next: '', due: '', steps: [], links: [] });
  assert.equal(D.project({ due: '2026-12-20' }).due, '2026-12-20');
  const many = D.project({ steps: Array.from({ length: 50 }, (_, i) => ({ t: 's' + i })), links: Array.from({ length: 20 }, (_, i) => ({ u: 'https://x.com/' + i })) });
  assert.equal(many.steps.length, 30); assert.equal(many.links.length, 8);
  const raw = { steps: [{ t: 'a' }] }; D.project(raw); assert.deepEqual(raw, { steps: [{ t: 'a' }] }, '不修改输入');
  const p0 = D.project({ name: 'P', steps: [{ id: 's1', t: 'a' }], links: [] }), snap = JSON.stringify(p0);
  D.addStep(p0, 'b'); D.toggleStep(p0, 's1'); D.moveStep(p0, 's1', 1); D.addLink(p0, { u: 'https://x.com' }); D.removeStep(p0, 's1');
  assert.equal(JSON.stringify(p0), snap, '改动都返回新的，不改输入');
});

test('项目卡：进度、加减步骤、移动、链接、截止日期', () => {
  let p = D.project({ name: 'P' });
  assert.deepEqual(D.progress(p), { done: 0, total: 0, pct: 0 });
  p = D.addStep(p, ' 写文档 '); p = D.addStep(p, '测试'); p = D.addStep(p, '发布');
  assert.deepEqual(p.steps.map(s => s.t), ['写文档', '测试', '发布']);
  assert.equal(D.addStep(p, '   '), null);
  const [a, b2, c] = p.steps.map(s => s.id);
  p = D.toggleStep(p, b2);
  assert.deepEqual(D.progress(p), { done: 1, total: 3, pct: 33 });
  assert.equal(D.progress(D.toggleStep(p, c)).pct, 67, '四舍五入');
  p = D.moveStep(p, c, -5); assert.deepEqual(p.steps.map(s => s.id), [c, a, b2]);
  p = D.moveStep(p, c, 1); assert.deepEqual(p.steps.map(s => s.id), [a, c, b2]);
  p = D.removeStep(p, a); assert.equal(p.steps.length, 2);
  assert.equal(D.toggleStep(p, 'nope'), null);
  p = D.addLink(p, { t: 'Docs', u: ' https://example.com/docs ' }); assert.deepEqual(p.links, [{ t: 'Docs', u: 'https://example.com/docs' }]);
  assert.equal(D.addLink(p, { u: 'javascript:alert(1)' }), null);
  assert.equal(D.removeLink(p, 5), null); assert.equal(D.removeLink(p, 0).links.length, 0);
  let full = D.project({ steps: Array.from({ length: 30 }, (_, i) => ({ t: 's' + i })) });
  assert.equal(D.addStep(full, 'more'), null);
  const now = L(2026, 12, 16, 22);
  assert.equal(D.dueIn({ due: '2026-12-16' }, now), 0);
  assert.equal(D.dueIn({ due: '2026-12-20' }, now), 4);
  assert.equal(D.dueIn({ due: '2026-12-10' }, now), -6);
  assert.equal(D.dueIn({ due: '2027-03-31' }, now), 105, '跨夏令时的时区也按整天算');
  assert.equal(D.dueIn({}, now), null);
});

test('专注计时：开始、剩余时间按时间戳算、暂停、继续、到时间、计数只算一次、重置', () => {
  const t0 = L(2026, 12, 16, 9);
  let st = D.timer(null, t0);
  assert.deepEqual(D.timerView(st, t0), { phase: 'idle', kind: 'work', left: 25 * 60e3, total: 25 * 60e3, count: 0 });
  st = D.start(st, t0, 25);
  assert.equal(D.timerView(st, t0 + 60e3).left, 24 * 60e3);
  assert.equal(D.timerView(st, t0 - 3600e3).left, 25 * 60e3, '电脑时间往回调：不会多出来');
  st = D.pause(st, t0 + 10 * 60e3);
  assert.equal(st.phase, 'pause');
  assert.equal(D.timerView(st, t0 + 99 * 60e3).left, 15 * 60e3, '暂停时不走');
  st = D.resume(st, t0 + 30 * 60e3);
  assert.equal(D.timerView(st, t0 + 40 * 60e3).left, 5 * 60e3);
  const v = D.timerView(st, t0 + 46 * 60e3);
  assert.deepEqual([v.phase, v.left, v.count], ['done', 0, 1], '到时间：看上去已经算上');
  st = D.settle(st, t0 + 46 * 60e3);
  assert.deepEqual([st.phase, st.count], ['done', 1]);
  assert.equal(D.settle(st, t0 + 50 * 60e3).count, 1, '只计一次');
  assert.equal(D.timerView(st, t0 + 50 * 60e3).count, 1);
  st = D.start(st, t0 + 50 * 60e3, 5, 'break');
  st = D.settle(st, t0 + 56 * 60e3);
  assert.deepEqual([st.phase, st.kind, st.count], ['done', 'break', 1], '休息不计数');
  st = D.reset(st, t0 + 57 * 60e3);
  assert.deepEqual([st.phase, st.count], ['idle', 1]);
  assert.equal(D.pause(D.reset(st, t0), t0).phase, 'idle', '没在走时暂停不做什么');
  assert.equal(D.resume(st, t0).phase, 'idle');
});

test('专注计时：跨天清零；坏数据补齐；时长范围', () => {
  const t0 = L(2026, 12, 16, 23, 50);
  let st = D.settle(D.start(D.timer(null, t0), t0, 5), t0 + 6 * 60e3);
  assert.equal(st.count, 1);
  assert.equal(D.timer(st, L(2026, 12, 17, 8)).count, 0, '第二天清零');
  const bad = D.timer({ phase: 'run', kind: 'nap', total: -5, endsAt: 'x', left: 1e12, day: 'y', count: 1e6 }, t0);
  assert.deepEqual([bad.phase, bad.kind, bad.total, bad.left], ['idle', 'work', 25 * 60e3, 0]);
  assert.equal(D.start(null, t0, 999).total, 25 * 60e3, '太长用默认');
  assert.equal(D.start(null, t0, 180).total, 180 * 60e3);
  assert.equal(D.start(null, t0, 0.5).total, 30e3);
  assert.equal(D.start(null, t0, 'abc').total, 25 * 60e3);
  assert.equal(D.dayOf(L(2026, 1, 2, 3)), 20260102);
});
