// 首次安装的三步引导（HB-017）的纯逻辑
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const O = require('../../extension/core/onboard.js');

test('什么时候显示：只在全新安装、没从同步拿到布局、以前没完成也没跳过时', () => {
  assert.equal(O.should({ fresh: true }), true);
  assert.equal(O.should({ fresh: true, state: null }), true);
  assert.equal(O.should({ fresh: false }), false, '已经有布局');
  assert.equal(O.should({ fresh: 1 }), false, '只认 true');
  assert.equal(O.should({ fresh: true, fromRemote: true }), false, '同步来了别的电脑的布局');
  assert.equal(O.should({ fresh: true, state: { done: 'done' } }), false);
  assert.equal(O.should({ fresh: true, state: { done: 'skip' } }), false);
  assert.equal(O.should({ fresh: true, state: { done: 'later' } }), true, '坏记录不算');
  assert.equal(O.should({ fresh: true, state: ['done'] }), true);
  assert.equal(O.should(), false);
  assert.equal(O.isDone({ done: 'skip' }), true);
  assert.equal(O.isDone('done'), false);
});

test('选择：校验并补齐，起点只能是给出的几个', () => {
  const starts = ['chrome', 'research', 'dev'];
  assert.deepEqual(O.clean(null, starts), { start: 'chrome', sites: 'default', mode: 'keep' });
  assert.deepEqual(O.clean({ start: 'dev', sites: 'top', mode: 'dark' }, starts), { start: 'dev', sites: 'top', mode: 'dark' });
  assert.deepEqual(O.clean({ start: 'evil', sites: 'history', mode: 'tint', x: 1 }, starts), { start: 'chrome', sites: 'default', mode: 'keep' });
  assert.deepEqual(O.clean({ start: '__proto__' }, starts).start, 'chrome');
  assert.deepEqual(O.clean({}), { start: 'chrome', sites: 'default', mode: 'keep' });
  for (const s of O.SITES) assert.equal(O.clean({ sites: s }).sites, s);
  for (const m of O.MODES) assert.equal(O.clean({ mode: m }).mode, m);
  assert.ok(!O.SITES.includes('history'), '没有读浏览记录的选项');
});

test('记录：完成或跳过、用了几秒；不收别的字段', () => {
  const r = O.record('done', { start: 'dev', sites: 'bookmarks', mode: 'auto', secret: 'x' }, 23400, 5);
  assert.deepEqual(r, { v: 1, at: 5, done: 'done', start: 'dev', sites: 'bookmarks', mode: 'auto', secs: 23 });
  assert.equal(O.record('weird', null, -1, 1).done, 'skip');
  assert.equal(O.record('skip', null, -1, 1).secs, null);
  assert.equal(O.record('skip', null, NaN, 1).secs, null);
  assert.equal(O.record('skip', { start: 'x'.repeat(99) }, 0, 1).start.length, 40);
  assert.ok(O.isDone(O.record('done', null, 0, 1)) && O.isDone(O.record('skip', null, 0, 1)));
});

test('全新安装时放哪些网站：先书签栏上直接放的，再文件夹第一层的，不够再用最常访问的补', () => {
  const L = (title, url) => ({ title, url }), F = (title, children) => ({ title, children });
  const bar = [F('工作', [L('Docs', 'https://docs.example.org/'), F('深层', [L('Deep', 'https://deep.example.org/')])]), L('Search', 'https://search.example.com/'), L('', 'https://www.nameless.example.com/x')];
  const r = O.seedLinks(bar, [L('Search again', 'https://search.example.com'), L('Top - Some Site', 'https://top.example.com/')], 10);
  assert.deepEqual(r.links.map(l => l.url), ['https://search.example.com/', 'https://www.nameless.example.com/x', 'https://docs.example.org/', 'https://top.example.com/'], '书签栏上的先放，文件夹只看第一层，同一个网址只放一次');
  assert.deepEqual([r.bm, r.top], [3, 1]);
  assert.equal(r.links[1].title, 'nameless.example.com', '没有名字用域名');
  assert.equal(r.links[3].title, 'Top', '去掉「 - 网站名」后缀');
  assert.equal(O.seedLinks([L('x'.repeat(50), 'https://a.example/')]).links[0].title.length, 24);
  assert.equal(O.seedLinks(Array.from({ length: 30 }, (_, i) => L('s' + i, `https://s${i}.example/`)), [], 10).links.length, 10, '最多 max 个');
  const bad = [L('js', 'javascript:alert(1)'), L('chrome', 'chrome://settings'), L('file', 'file:///etc/passwd'), L('empty', 'https://'), null, 5, { url: 7 }];
  assert.deepEqual(O.seedLinks(bad, bad), { links: [], bm: 0, top: 0 }, '只要 http / https，坏数据不出错');
  assert.deepEqual(O.seedLinks(null, null), { links: [], bm: 0, top: 0 });
  assert.deepEqual(O.seedLinks([], [L('T', 'https://t.example/')]), { links: [{ title: 'T', url: 'https://t.example/' }], bm: 0, top: 1 }, '书签栏是空的：只用最常访问的');
});
