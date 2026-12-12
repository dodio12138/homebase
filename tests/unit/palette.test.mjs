// core/palette.js 的单元测试（HB-027）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('../../extension/core/palette.js');

test('score：词的匹配规则', () => {
  assert.ok(P.score('', 'x', 'y') === 0, '没输入时 0');
  assert.equal(P.score('zzz', 'GitHub', 'https://github.com/'), -1, '都不含就是 -1');
  assert.equal(P.score('wiki docs', 'Wikipedia', 'https://www.wikipedia.org/'), -1, '每个词都要出现');
  const start = P.score('git', 'GitHub', 'https://github.com/');
  const word = P.score('hub', 'Git Hub', 'https://x.org/');
  const inside = P.score('hub', 'GitHub', 'https://x.org/');
  const host = P.score('exa', 'Docs', 'https://www.example.com/');
  const path = P.score('docs', 'Board', 'https://x.org/docs/');
  assert.ok(start > word && word > inside && inside > host && host > path, JSON.stringify({ start, word, inside, host, path }));
  assert.ok(P.score('ＧＩＴ', 'GitHub', 'https://github.com/') > 0, '全角字母当半角');
  assert.ok(P.score('维基', '维基百科', 'https://zh.wikipedia.org/') > 0, '中文');
  assert.ok(P.score('github', 'GitHub', '') > P.score('github', 'GitHub Docs', ''), '完全相同的标题在前（最短）');
  assert.ok(P.score('git', 'Git', '') > P.score('git', 'Git 很长很长的标题', ''), '同分时短的在前');
});

test('homeLinks：链接模块和「我的快捷方式」，按网址去重，只要 http(s)', () => {
  const root = { id: 'root', type: 'box', kids: [
    { id: 'a', type: 'link', text: 'Mail', url: 'https://mail.example.com/' },
    { id: 'b', type: 'shortcuts', source: 'mine', links: [{ title: 'Wiki', url: 'https://www.wikipedia.org' }, { title: 'Mail 2', url: 'http://mail.example.com' }, { title: 'JS', url: 'javascript:alert(1)' }, null] },
    { id: 'c', type: 'shortcuts', links: [{ title: 'Old', url: 'https://old.example.com/' }] },
    { id: 'd', type: 'shortcuts', source: 'bookmarks', links: [{ title: 'BM', url: 'https://bm.example.com/' }] },
    { id: 'e', type: 'tabs', kids: [{ id: 'f', type: 'box', kids: [{ id: 'g', type: 'link', text: '  Deep ', url: 'https://deep.example.com/' }] }] },
    { id: 'h', type: 'link', text: 'Empty', url: '' },
  ] };
  assert.deepEqual(P.homeLinks(root), [
    { title: 'Mail', url: 'https://mail.example.com/' },
    { title: 'Wiki', url: 'https://www.wikipedia.org' },
    { title: 'Old', url: 'https://old.example.com/' },
    { title: 'Deep', url: 'https://deep.example.com/' },
  ]);
  assert.deepEqual(P.homeLinks(null), []);
  assert.deepEqual(P.homeLinks({ kids: 'bad' }), []);
});

test('rank / bookmarks / spaces：排序、截取、去掉主页上已有的、没输入时保持原顺序', () => {
  const items = [{ title: 'Docs', url: 'https://docs.example.org/' }, { title: 'Example', url: 'https://example.com/' }, { title: 'Blog', url: 'https://blog.example.net/' }];
  assert.deepEqual(P.rank(items, '', 2).map(x => x.title), ['Docs', 'Example'], '没输入：原顺序');
  assert.deepEqual(P.rank(items, 'exam', 5).map(x => x.title), ['Example', 'Docs', 'Blog'], '标题开头的在前，其余按网址');
  const bm = P.bookmarks([
    { id: '1', title: 'Example', url: 'https://example.com' },
    { id: '2', title: 'Example dup', url: 'https://www.example.com/' },
    { id: '3', title: 'Folder' },
    { id: '4', title: 'Example docs', url: 'https://docs.example.org/' },
    { id: '5', title: 'Example file', url: 'file:///x' },
  ], 'example', 8, [{ url: 'https://docs.example.org' }]);
  assert.deepEqual(bm.map(x => x.id), ['1'], '去掉文件夹、非网页地址、重复的和主页上已有的');
  assert.deepEqual(P.bookmarks('bad', 'x', 3), []);
  const sp = P.spaces([{ id: 'default', name: '默认空间' }, { id: 's-1', name: '工作' }, { id: 's-2', name: '学习 work' }], 'work', 5);
  assert.deepEqual(sp.map(x => x.id), ['s-2'], '空间按名字匹配');
  assert.equal(P.spaces([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], '', 1).length, 1);
});

test('step：上下键从没选中开始，到头绕回', () => {
  assert.equal(P.step(-1, 0, 1), -1);
  assert.equal(P.step(-1, 3, 1), 0);
  assert.equal(P.step(-1, 3, -1), 2);
  assert.equal(P.step(2, 3, 1), 0);
  assert.equal(P.step(0, 3, -1), 2);
  assert.equal(P.step(1, 3, 1), 2);
});
