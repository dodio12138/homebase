/* 布局截图分享（HB-040）：外部地址去掉、尺寸、文件名、私人字符串和自查 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../../extension/core/shot.js');
const B = require('../../extension/core/backup.js');
const P = require('../../extension/core/privacy.js');

test('cleanCss：去掉 @import 和外部 url()，data:image 留下', () => {
  const css = `@import url("https://x.com/a.css"); a{background:url(https://evil.example/t.png)} b{background:url('chrome-extension://abc/i.png')} c{background:url("data:image/svg+xml,%3Csvg%3E")} d{color:red}`;
  const out = S.cleanCss(css);
  assert.ok(!/https?:|chrome-extension:|@import/.test(out), out);
  assert.ok(out.includes('url("data:image/svg+xml,%3Csvg%3E")'));
  assert.ok(out.includes('a{background:none}') && out.includes('d{color:red}'));
  assert.equal(S.cleanCss(null), '');
  assert.equal(S.cleanUrl(' data:image/png;base64,AA '), 'data:image/png;base64,AA');
  for (const u of ['data:text/html,<x>', 'javascript:alert(1)', 'https://x/a.png', '', null]) assert.equal(S.cleanUrl(u), '', String(u));
});
test('size：取整，高最多 4000，像素比 1–2', () => {
  assert.deepEqual(S.size(1280.4, 800.6, 2), { w: 1280, h: 801, dpr: 2, pw: 2560, ph: 1602 });
  assert.equal(S.size(1000, 99999, 1).h, S.MAX_H);
  assert.equal(S.size(1000, 800, 3).dpr, 2); assert.equal(S.size(1000, 800, 0.5).dpr, 1); assert.equal(S.size(1000, 800, NaN).dpr, 1);
  assert.equal(S.size(0, 0, 1).w, 1);
});
test('wrap、fileName', () => {
  const svg = S.wrap('<html xmlns="http://www.w3.org/1999/xhtml"></html>', 10, 20);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"') && svg.includes('<foreignObject'));
  assert.equal(S.fileName('shot', new Date(2026, 11, 3)), 'homebase-screenshot-2026-12-03.png');
  assert.equal(S.fileName('preview', new Date(2026, 0, 9)), 'homebase-preview-2026-01-09.png');
  assert.equal(S.fileName('shot', 'bad'), 'homebase-screenshot-shot.png');
});
test('privateStrings：网址整条、自己写的字按行（至少 6 个字）、标题；不取网站名字', () => {
  const root = { type: 'box', kids: [
    { type: 'note', text: '短\n这是一段比较长的便签\n' },
    { type: 'todo', items: [{ id: 't1', text: '去银行办卡号的事', done: false }, { id: 't2', text: '买菜', done: true }] },
    { type: 'shortcuts', links: [{ title: 'Google', url: 'https://bank.example.com/acct?id=9&k=2' }], groups: [{ id: 'g', title: 'Work', links: [{ title: 'x', url: 'https://w.example.org/' }] }] },
    { type: 'weather', city: 'Springfield' }, { type: 'clock', text: 'not private field' },
    { type: 'box', kids: [{ type: 'rss', feeds: 'https://feeds.example.com/a.xml\nhttps://feeds.example.com/b.xml' }] },
  ] };
  const got = S.privateStrings(root, { title: 'My secret page' }, B.PRIVATE_FIELDS);
  assert.deepEqual(got.sort(), ['https://bank.example.com/acct?id=9&k=2', 'https://feeds.example.com/a.xml', 'https://feeds.example.com/b.xml', 'https://w.example.org/', 'My secret page', 'Springfield', '去银行办卡号的事', '这是一段比较长的便签'].sort());
  assert.ok(!got.includes('Google') && !got.includes('短') && !got.includes('not private field'));
});
test('findLeaks：原样或转义后出现都算', () => {
  const list = ['https://a.example/x?p=1&q=2', '<b>私人</b>', 'abc def'];
  assert.deepEqual(S.findLeaks('… https://a.example/x?p=1&amp;q=2 …', list), [list[0]]);
  assert.deepEqual(S.findLeaks('&lt;b&gt;私人&lt;/b&gt;', list), [list[1]]);
  assert.deepEqual(S.findLeaks('nothing here', list), []);
  assert.deepEqual(S.findLeaks('x', null), []);
});
test('只导出结构预览：除了容器都换成名字，不管类别选项', () => {
  const sk = { ...P.clean({ on: true, hide: { content: false, links: false } }), skeleton: true };
  for (const t of ['clock', 'search', 'note', 'shortcuts', 'worldclock', 'logo', 'apps', 'quote']) assert.equal(P.hideCat({ type: t }, sk), 'skeleton', t);
  for (const t of ['box', 'tabs']) assert.equal(P.hideCat({ type: t }, sk), '', t);
  assert.equal(P.hideCat({ type: 'clock' }, { ...P.clean({}), skeleton: true }), '', '没开时不起作用');
  assert.equal('skeleton' in P.clean({ on: true, skeleton: true }), false, 'skeleton 不会被存下来');
});
