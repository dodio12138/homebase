// 只读数据卡（HB-046）：core/datasrc.js 的网址、权限、刷新、缓存规则
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const D = require('../../extension/core/datasrc.js');
const Tpl = require('../../extension/core/template.js');
const P = require('../../extension/core/privacy.js');

test('网址只能是 http / https，不能带用户名密码', () => {
  assert.equal(D.cleanUrl(' https://api.example.com/x?a=1#frag '), 'https://api.example.com/x?a=1');
  assert.equal(D.cleanUrl('http://example.com'), 'http://example.com/');
  for (const u of ['', 'ftp://x.com/a', 'javascript:alert(1)', 'data:application/json,{}', 'file:///etc/hosts', 'chrome://settings', '//x.com/a', ['https://user:pw', 'x.com/'].join('@'), 'https://x.com/a b', 'https://' + 'a'.repeat(600) + '.com', null, 42, 'https://'])
    assert.equal(D.cleanUrl(u), '', String(u));
  assert.equal(D.originOf('https://api.example.com:8443/v1/x'), 'https://api.example.com:8443/*');
  assert.equal(D.originOf('nope'), '');
});

test('刷新间隔：按最接近的档，至少 5 分钟', () => {
  assert.equal(D.refreshMs('30'), 30 * 60e3);
  assert.equal(D.refreshMs(1), 5 * 60e3);
  assert.equal(D.refreshMs(0), 30 * 60e3);
  assert.equal(D.refreshMs('x'), 30 * 60e3);
  assert.equal(D.refreshMs(100000), 1440 * 60e3);
  assert.equal(D.refreshMs(50), 60 * 60e3);
});

test('缓存新不新；时间在未来太多的算旧', () => {
  const now = 1e12;
  assert.equal(D.isFresh({ at: now - 5 * 60e3 }, 30 * 60e3, now), true);
  assert.equal(D.isFresh({ at: now - 31 * 60e3 }, 30 * 60e3, now), false);
  assert.equal(D.isFresh({ at: now + 3600e3 }, 30 * 60e3, now), false);
  assert.equal(D.isFresh(null, 30 * 60e3, now), false);
  assert.equal(D.isFresh({ at: 'x' }, 30 * 60e3, now), false);
  assert.notEqual(D.key('https://a/', 'json'), D.key('https://a/', 'text'));
});

test('整理成 src：JSON 原样，文字分行', () => {
  assert.deepEqual(D.shape({ a: 1 }, 'json'), { a: 1 });
  assert.deepEqual(D.shape('a\r\nb\nc', 'text'), { text: 'a\r\nb\nc', lines: ['a', 'b', 'c'] });
  assert.equal(D.shape('x\n'.repeat(1000), 'text').lines.length, D.MAX_LINES);
});

test('缓存大小：单条太大不存；条数和总大小有上限，先丢最旧的', () => {
  let c = {};
  c = D.put(c, 'k1', { at: 1, data: { a: 1 } }, 1);
  c = D.put(c, 'k2', { at: 2, data: 'x'.repeat(D.MAX_BYTES + 10) }, 2);
  assert.deepEqual(Object.keys(c), ['k1']);
  assert.equal(c.k1.bytes, 7);
  for (let i = 0; i < D.MAX_ENTRIES + 5; i++) c = D.put(c, 'e' + i, { at: 10 + i, data: i }, 10 + i);
  assert.equal(Object.keys(c).length, D.MAX_ENTRIES);
  assert.ok(!('k1' in c) && !('e0' in c) && ('e44' in c), '丢最旧的');
  let d = {};
  const chunk = 'y'.repeat(200 * 1024);
  for (let i = 0; i < 15; i++) d = D.put(d, 'b' + i, { at: i, data: chunk }, i);
  const total = Object.values(d).reduce((s, v) => s + v.bytes, 0);
  assert.ok(total <= D.MAX_CACHE, String(total)); assert.ok('b14' in d && !('b0' in d));
  d = D.put(d, 'b14', { at: 100, data: 'new' }, 100);
  assert.equal(d.b14.data, 'new', '同一个键换成新的');
  assert.deepEqual(D.put({ bad: 1, worse: { at: 'x' } }, 'k', { at: 5, data: 1 }, 5), { k: { at: 5, data: 1, bytes: 1 } }, '坏的条目去掉');
});

test('请求的固定选项：不带 Cookie、不带来源网址', () => {
  assert.equal(D.FETCH.credentials, 'omit');
  assert.equal(D.FETCH.referrerPolicy, 'no-referrer');
  assert.ok(Object.isFrozen(D.FETCH));
});

test('导入模板时列出数据卡要读的网站；隐私模式能停掉数据卡', () => {
  const r = Tpl.inspect({ app: 'Homebase', kind: 'component', tpl: 1, v: 1, node: { type: 'box', kids: [{ type: 'data', url: 'https://api.example.com/v1/x' }, { type: 'data', url: 'javascript:1' }] } }, { types: ['box', 'data'] });
  assert.deepEqual(r.hosts, ['https://api.example.com/*']);
  assert.ok('data' in P.NET);
  assert.equal(P.hideCat({ type: 'data' }, P.clean({ on: true })), 'net:data');
  assert.equal(P.hideCat({ type: 'data' }, P.clean({ on: true, net: { data: false } })), '');
});

test('文档里的例子都能用（docs/DATA_CARDS.md 的 json 代码块）', async () => {
  const { readFileSync } = await import('node:fs');
  const W = require('../../extension/core/widget.js');
  const md = readFileSync(new URL('../../docs/DATA_CARDS.md', import.meta.url), 'utf8');
  const blocks = [...md.matchAll(/```json\n([\s\S]*?)```/g)].map(m => m[1]);
  assert.ok(blocks.length >= 2);
  const gh = { full_name: 'me/repo', stargazers_count: 1234, description: 'd', open_issues_count: 3, pushed_at: '2026-12-10' };
  const srcs = [gh, D.shape('one\n\nthree\nfour', 'text')];
  blocks.forEach((b, i) => {
    const c = W.compile(b);
    assert.equal(c.ok, true, JSON.stringify(c.errors) + '\n' + b);
    const r = W.render(c.spec, { now: new Date(2026, 11, 13).getTime(), src: srcs[i] }, { lang: 'zh-CN' });
    assert.equal(r.ok, true);
    const text = JSON.stringify(r.tree);
    if (i === 0) assert.ok(text.includes('★ 1,234') && /3\s?天前/.test(text), text);
    if (i === 1) assert.deepEqual(r.tree.kids.map(k => k.text), ['· one', '· three', '· four']);
  });
});

test('密钥（HB-047）：地址里直接写的密钥认出来、不读；{key} 换成本机密钥', () => {
  for (const [u, k] of [['https://x.com/a?token=abc', 'token'], ['https://x.com/a?api_key=1&b=2', 'api_key'], ['https://x.com/a?KEY=z', 'KEY'], ['https://x.com/a?access_token=t', 'access_token'],
    ['https://calendar.google.com/calendar/ical/me%40x.com/private-0123456789abcdef/basic.ics', 'private']]) assert.equal(D.secretIn(u), k, u);
  for (const u of ['https://x.com/a?q=1', 'https://x.com/a?token=', 'https://x.com/a?key={key}', 'https://x.com/private-notes', 'nope']) assert.equal(D.secretIn(u), '', u);
  assert.deepEqual(D.fill('https://x.com/a?token=abc', ''), { url: '', error: 'secret', arg: 'token' });
  assert.deepEqual(D.fill('https://cal.example.com/ical/{key}/basic.ics', ' s3cr/et '), { url: 'https://cal.example.com/ical/s3cr%2Fet/basic.ics' });
  assert.deepEqual(D.fill('https://x.com/a?key={key}', 'k&1'), { url: 'https://x.com/a?key=k%261' });
  assert.deepEqual(D.fill('https://x.com/{key}', ''), { url: '', error: 'need-key' });
  assert.deepEqual(D.fill('https://x.com/{key}', '   '), { url: '', error: 'need-key' });
  assert.deepEqual(D.fill('https://{key}.x.com/a', 's'), { url: '', error: 'key-in-host' });
  assert.deepEqual(D.fill('https://x{key}/a', 's'), { url: '', error: 'key-in-host' });
  assert.deepEqual(D.fill('ftp://x.com/{key}', 's'), { url: '', error: 'url' });
  assert.deepEqual(D.fill('https://x.com/a', 'ignored'), { url: 'https://x.com/a' });
  assert.equal(D.originOf(D.fill('https://cal.example.com/{key}', 'zz').url), 'https://cal.example.com/*');
});

const ics = (...evs) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...evs.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const L = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const NOW = L(2026, 12, 13, 10);
const titles = (r) => r.events.map(e => e.title);

test('ICS：单次、全天、跨天、UTC、本地时间、折行、转义、取消的、已经过去的', () => {
  const r = D.parseIcs(ics(
    ['SUMMARY:Utc', 'DTSTART:20261214T010000Z', 'DTEND:20261214T020000Z'],
    ['SUMMARY:Local', 'DTSTART;TZID=Asia/Shanghai:20261214T090000', 'LOCATION:Room\\, 2'],
    ['SUMMARY:Holiday\\, yay\\nnext', 'DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226'],
    ['SUMMARY:Long', 'DTSTART;VALUE=DATE:20261210', 'DTEND;VALUE=DATE:20261215'],
    ['SUMMARY:Pa', ' st', 'DTSTART:20261101T090000'],
    ['SUMMARY:Cancelled', 'STATUS:CANCELLED', 'DTSTART:20261220T090000'],
    ['SUMMARY:Far', 'DTSTART:20270601T090000'],
    ['SUMMARY:NoStart'],
  ), NOW, { days: 60 });
  assert.deepEqual(titles(r).sort(), ['Holiday, yay\nnext', 'Local', 'Long', 'Utc'].sort());
  const by = Object.fromEntries(r.events.map(e => [e.title, e]));
  assert.equal(by.Utc.start, Date.UTC(2026, 11, 14, 1)); assert.equal(by.Utc.end - by.Utc.start, 3600e3);
  assert.equal(by.Local.start, L(2026, 12, 14, 9)); assert.equal(by.Local.location, 'Room, 2'); assert.equal(by.Local.allDay, false);
  assert.equal(by.Long.allDay, true); assert.equal(by.Long.start, L(2026, 12, 10));
  assert.ok(r.events[0].title === 'Long', '按开始时间排');
  assert.equal(D.parseIcs('', NOW).events.length, 0);
  assert.equal(D.parseIcs('garbage\nBEGIN:VEVENT\nDTSTART:nope\nEND:VEVENT', NOW).events.length, 0);
});

test('ICS：重复（DAILY / WEEKLY BYDAY / MONTHLY / YEARLY、INTERVAL、COUNT、UNTIL、EXDATE），很早以前开始的也能展开到今天', () => {
  const at = (r) => r.events.map(e => new Date(e.start).getDate());
  assert.deepEqual(at(D.parseIcs(ics(['SUMMARY:D', 'DTSTART:20000101T080000', 'RRULE:FREQ=DAILY']), NOW, { days: 3 })), [13, 14, 15]);
  assert.deepEqual(at(D.parseIcs(ics(['SUMMARY:W', 'DTSTART:20261130T093000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR', 'EXDATE:20261216T093000']), NOW, { days: 14 })), [14, 18, 21, 23, 25]);
  assert.deepEqual(at(D.parseIcs(ics(['SUMMARY:W2', 'DTSTART:20261201T090000', 'RRULE:FREQ=WEEKLY;INTERVAL=2']), NOW, { days: 30 })), [15, 29]);
  const mo = D.parseIcs(ics(['SUMMARY:M', 'DTSTART:20200131T080000', 'RRULE:FREQ=MONTHLY']), NOW, { days: 120 });
  assert.deepEqual(mo.events.map(e => new Date(e.start).getMonth() + 1), [12, 1, 3], '没有 31 号的月份跳过');
  const yr = D.parseIcs(ics(['SUMMARY:Y', 'DTSTART;VALUE=DATE:20000214', 'RRULE:FREQ=YEARLY']), NOW, { days: 70 });
  assert.deepEqual(yr.events.map(e => e.start), [L(2027, 2, 14)]);
  assert.deepEqual(at(D.parseIcs(ics(['SUMMARY:C', 'DTSTART:20261210T080000', 'RRULE:FREQ=DAILY;COUNT=5']), NOW, { days: 30 })), [13, 14]);
  assert.deepEqual(at(D.parseIcs(ics(['SUMMARY:U', 'DTSTART:20261210T080000', 'RRULE:FREQ=DAILY;UNTIL=20261215']), NOW, { days: 30 })), [13, 14, 15]);
  assert.equal(D.parseIcs(ics(['SUMMARY:X', 'DTSTART:20261214T080000', 'RRULE:FREQ=SECONDLY']), NOW).events.length, 1, '不认识的重复只算一次');
  const many = D.parseIcs(ics(['SUMMARY:Many', 'DTSTART:20261213T000000', 'RRULE:FREQ=DAILY']), NOW, { days: 366, max: 1000 });
  assert.ok(many.events.length <= 200 && many.events.length >= 200, String(many.events.length));
  assert.equal(D.parseIcs(ics(['SUMMARY:Many', 'DTSTART:20261213T000000', 'RRULE:FREQ=DAILY']), NOW, { days: 30, max: 5 }).events.length, 5);
});

test('ICS 当 src：shape(…, "ics")', () => {
  const r = D.shape(ics(['SUMMARY:A', 'DTSTART:20261214T090000']), 'ics', NOW);
  assert.deepEqual(r.events.map(e => e.title), ['A']); assert.equal(r.count, 1);
});

test('ICS：折行接回去；带 Z 的按 UTC、不带的按本机时区（换成上海时区算）', () => {
  const r = D.parseIcs(ics(['SUMMARY:Team', ' sync', 'DTSTART:20261214T090000']), NOW);
  assert.deepEqual(titles(r), ['Teamsync']);
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Shanghai';
    const now = new Date(2026, 11, 13, 10).getTime();
    const by = Object.fromEntries(D.parseIcs(ics(['SUMMARY:Z', 'DTSTART:20261214T010000Z'], ['SUMMARY:L', 'DTSTART:20261214T010000']), now).events.map(e => [e.title, e.start]));
    assert.equal(by.Z, Date.UTC(2026, 11, 14, 1));
    assert.equal(by.L, Date.UTC(2026, 11, 13, 17), '上海 12/14 01:00 = UTC 12/13 17:00');
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
