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
