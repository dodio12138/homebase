// core/shelf.js 的单元测试（HB-033）：保存的会话和稍后读。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../../extension/core/shelf.js');
const L = (n, host = 'a') => Array.from({ length: n }, (_, i) => ({ title: 'p' + i, url: `https://${host}${i}.example/` }));

test('clean：没有数据时是空的；坏的会话和条目去掉，只留 http(s)，重复 id 换掉，限制数量和长度', () => {
  assert.deepEqual(S.clean(undefined), { shelf: S.empty(), fixes: [] });
  assert.deepEqual(S.clean('x').fixes, ['not-object']);
  const { shelf, fixes } = S.clean({
    sessions: [
      { id: 'a', name: 'n'.repeat(99), space: 'work', at: 5, links: [{ title: 'ok', url: 'https://ok.example/' }, { url: 'javascript:alert(1)' }, { url: 'file:///etc/passwd' }, 'x'] },
      { id: 'a', name: 'dup', space: 'BAD SPACE', at: -1, links: L(60) },
      { id: 'e', links: [{ url: 'chrome://settings' }] },
      'junk',
    ],
    later: [
      { id: 'l1', url: 'https://r.example/x#top', title: 'R', pinned: 1, note: 'n'.repeat(500) },
      { id: 'l2', url: 'https://r.example/x' },
      { id: 'l3', url: 'data:text/html,hi' },
    ],
  });
  assert.equal(shelf.sessions.length, 2, '没有网页的会话和不是对象的去掉');
  assert.deepEqual(shelf.sessions[0].links, [{ title: 'ok', url: 'https://ok.example/' }]);
  assert.equal(shelf.sessions[0].name.length, S.MAX_NAME);
  assert.notEqual(shelf.sessions[1].id, 'a', '重复 id 换掉');
  assert.equal(shelf.sessions[1].space, 'default'); assert.equal(shelf.sessions[1].at, 0);
  assert.equal(shelf.sessions[1].links.length, S.MAX_SESSION_LINKS);
  assert.equal(shelf.later.length, 1, '同一个网页（只差 #）只留一条；data: 去掉');
  assert.equal(shelf.later[0].pinned, false, 'pinned 只认 true');
  assert.equal(shelf.later[0].note.length, S.MAX_NOTE);
  assert.ok(fixes.includes('id') && fixes.includes('session-links') && fixes.includes('later'), JSON.stringify(fixes));
  const ok = { v: 1, sessions: [{ id: 's1', name: 'A', space: 'default', at: 1, links: [{ title: '', url: 'https://a.example/' }] }], later: [{ id: 'l1', url: 'https://b.example/', title: '', at: 2, pinned: false, done: false, note: '' }] };
  assert.deepEqual(S.clean(ok), { shelf: ok, fixes: [] }, '没问题的原样留着、不报告');
  assert.equal(S.clean({ sessions: Array.from({ length: 70 }, (_, i) => ({ id: 's' + i, links: L(1) })) }).shelf.sessions.length, S.MAX_SESSIONS);
  assert.equal(S.clean({ later: L(400).map((l, i) => ({ ...l, id: 'l' + i })) }).shelf.later.length, S.MAX_LATER);
});

test('fromTabs：跳过新标签页自己、不是网页的、重复的；没有权限时标签页没有网址，算 noAccess；最多 50 个', () => {
  const tabs = [
    { url: 'chrome-extension://abc/index.html', title: 'Homebase' },
    { url: 'https://github.com/', title: 'GitHub' },
    { url: 'chrome://settings/', title: '设置' },
    { url: 'https://github.com/#readme', title: 'GitHub 2' },
    { url: 'https://docs.example.org/a', title: 'Docs' },
    { title: '没有权限时只有标题' }, {},
  ];
  const r = S.fromTabs(tabs, 'chrome-extension://abc/');
  assert.deepEqual(r.links.map(l => l.title), ['GitHub', 'Docs']);
  assert.deepEqual(r.skipped.map(x => x.why), ['scheme', 'dup']);
  assert.equal(r.noAccess, 2);
  const many = S.fromTabs(L(55));
  assert.equal(many.links.length, S.MAX_SESSION_LINKS); assert.equal(many.skipped.filter(x => x.why === 'limit').length, 5);
  assert.deepEqual(S.fromTabs(null), { links: [], skipped: [], noAccess: 0 });
});

test('会话：保存（新的在前、只留网页）、改名、删除后撤销放回原处、满了不加、按空间列出', () => {
  let r = S.addSession(undefined, { name: ' 写代码 ', space: 'work', links: [...L(2), { url: 'ftp://x' }], now: 10 });
  assert.equal(r.shelf.sessions[0].name, '写代码'); assert.equal(r.shelf.sessions[0].links.length, 2); assert.equal(r.shelf.sessions[0].at, 10);
  let sh = S.addSession(r.shelf, { name: 'B', space: 'default', links: L(1, 'b'), now: 20 }).shelf;
  assert.deepEqual(sh.sessions.map(s => s.name), ['B', '写代码']);
  assert.equal(S.addSession(sh, { links: [{ url: 'chrome://x' }] }), null, '没有网页不存');
  assert.deepEqual(S.sessionsFor(sh, 'work').map(s => s.name), ['写代码']);
  assert.deepEqual(S.sessionsFor(sh, 'work', true).map(s => s.name), ['B', '写代码']);
  const before = JSON.stringify(sh);
  const rn = S.renameSession(sh, r.id, '  新名字 ');
  assert.equal(rn.sessions.find(s => s.id === r.id).name, '新名字'); assert.equal(JSON.stringify(sh), before, '不修改输入');
  assert.equal(S.renameSession(sh, 'nope', 'x'), null);
  const del = S.remove(sh, 'session', r.id);
  assert.equal(del.shelf.sessions.length, 1);
  const back = S.putBack(del.shelf, del.removed);
  assert.deepEqual(back.sessions.map(s => s.id), sh.sessions.map(s => s.id), '撤销放回原来的位置');
  assert.equal(S.putBack(back, del.removed), null, '已经在了不重复放');
  let full = S.empty(); for (let i = 0; i < S.MAX_SESSIONS; i++) full = S.addSession(full, { links: L(1), now: i + 1 }).shelf;
  assert.equal(S.addSession(full, { links: L(1) }), null);
});

test('稍后读：加入（同一个网页不重复，已读的重新标成没读）、固定、已读、备注、排序、删除撤销、只收网页', () => {
  let r = S.addLater(undefined, { url: 'https://a.example/', title: 'A', now: 1 });
  assert.equal(r.dup, false);
  let sh = S.addLater(r.shelf, { url: 'https://b.example/', title: 'B', now: 2 }).shelf;
  sh = S.addLater(sh, { url: 'https://c.example/', title: 'C', now: 3 }).shelf;
  const [c, b, a] = sh.later;
  sh = S.updateLater(sh, a.id, { pinned: true });
  sh = S.updateLater(sh, c.id, { done: true, note: '  看完了  ' });
  assert.equal(sh.later.find(x => x.id === c.id).note, '看完了');
  assert.deepEqual(S.laterView(sh).map(x => x.title), ['A', 'B', 'C'], '固定的在前，已读的在后');
  assert.deepEqual(S.laterView(sh, { hideDone: true }).map(x => x.title), ['A', 'B']);
  const again = S.addLater(sh, { url: 'https://c.example/#x', title: 'C2' });
  assert.equal(again.dup, true); assert.equal(again.shelf.later.length, 3);
  assert.equal(again.shelf.later.find(x => x.id === c.id).done, false, '再加一次：重新标成没读');
  assert.equal(S.hasLater(sh, 'https://b.example'), true); assert.equal(S.hasLater(sh, 'https://z.example/'), false);
  assert.equal(S.addLater(sh, { url: 'javascript:void 0' }), null);
  assert.equal(S.updateLater(sh, 'nope', { done: true }), null);
  const del = S.remove(sh, 'later', b.id);
  assert.equal(del.shelf.later.length, 2);
  assert.deepEqual(S.putBack(del.shelf, del.removed).later.map(x => x.id), sh.later.map(x => x.id));
  const readd = S.addLater(del.shelf, { url: b.url }).shelf;
  assert.equal(S.putBack(readd, del.removed), null, '同一个网页已经又加进来了：不放回第二条');
  let full = S.empty(); for (let i = 0; i < S.MAX_LATER; i++) full = S.addLater(full, { url: `https://x${i}.example/` }).shelf;
  assert.equal(S.addLater(full, { url: 'https://new.example/' }), null);
});

test('只收 http / https、有主机名、不超过 2048 字的网址', () => {
  assert.equal(S.isWeb('https://a.example/x'), true);
  for (const u of ['javascript:alert(1)', 'file:///etc/passwd', 'chrome://settings', 'https://', 'ftp://a.example/', 42, null]) assert.equal(S.isWeb(u), false, String(u));
  const long = 'https://a.example/' + 'x'.repeat(2100);
  assert.equal(S.isWeb(long), false, '太长');
  assert.equal(S.addLater(S.empty(), { url: long }), null);
  assert.equal(S.clean({ later: [{ id: 'l1', url: long }] }).shelf.later.length, 0);
});
