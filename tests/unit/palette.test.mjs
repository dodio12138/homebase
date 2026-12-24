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

test('homeLinks：快捷方式的标签和描述也能搜（HB-030）', () => {
  const root = { kids: [{ type: 'shortcuts', source: 'list', links: [{ title: 'Board', url: 'https://board.example.org/', tags: ['工作', 'kanban'], desc: '项目看板' }, { title: 'Plain', url: 'https://plain.example/' }] }] };
  const L = P.homeLinks(root);
  assert.equal(L[0].keys, '工作 kanban 项目看板');
  assert.equal('keys' in L[1], false);
  assert.deepEqual(P.rank(L, 'kanban', 5).map(x => x.title), ['Board']);
  assert.deepEqual(P.rank(L, '看板', 5).map(x => x.title), ['Board']);
});

test('homeLinks：链接模块和来源是「快捷方式」（list）的网站图标，按网址去重，只要 http(s)', () => {
  const root = { id: 'root', type: 'box', kids: [
    { id: 'a', type: 'link', text: 'Mail', url: 'https://mail.example.com/' },
    { id: 'b', type: 'shortcuts', source: 'list', links: [{ title: 'Wiki', url: 'https://www.wikipedia.org' }, { title: 'Mail 2', url: 'http://mail.example.com' }, { title: 'JS', url: 'javascript:alert(1)' }, null] },
    { id: 'c', type: 'shortcuts', links: [{ title: 'Old', url: 'https://old.example.com/' }] },
    { id: 'd', type: 'shortcuts', source: 'bookmarks', links: [{ title: 'BM', url: 'https://bm.example.com/' }] },
    { id: 'd2', type: 'shortcuts', source: 'mine', links: [{ title: 'Unknown src', url: 'https://unk.example.com/' }] },
    { id: 'e', type: 'tabs', kids: [{ id: 'f', type: 'box', kids: [{ id: 'g', type: 'link', text: '  Deep ', url: 'https://deep.example.com/' }] }] },
    { id: 'h', type: 'link', text: 'Empty', url: '' },
  ] };
  assert.deepEqual(P.homeLinks(root).map(({ title, url }) => ({ title, url })), [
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

test('fuzzy / score：字按顺序出现也算（HB-028），但比真的包含低；关键词能搜到、不盖过标题', () => {
  assert.ok(P.fuzzy('gthb', 'github') > 0, 'gthb → github');
  assert.equal(P.fuzzy('hbg', 'github'), -1, '顺序不对');
  assert.equal(P.fuzzy('g', 'github'), -1, '一个字不做模糊');
  assert.equal(P.fuzzy('ab', 'a' + 'x'.repeat(40) + 'b'), -1, '字散得太开不算');
  assert.ok(P.fuzzy('gh', 'git hub') > P.fuzzy('gh', 'gaaah'), '从词开头开始的更高');
  assert.ok(P.score('gthb', 'GitHub', 'https://github.com/') > 0);
  assert.ok(P.score('git', 'GitHub', '') > P.score('gthb', 'GitHub', ''), '包含比模糊高');
  assert.ok(P.score('stack', 'Stack Overflow', '') > P.score('stck', 'Stack Overflow', ''));
  assert.ok(P.score('dark', '配色：深色', '', 'dark theme 暗色') > 0, '关键词');
  assert.ok(P.score('深色', '配色：深色', '', 'dark') > P.score('dark', '配色：深色', '', 'dark'), '标题里的比关键词高');
  assert.ok(P.score('dark', 'x', 'https://dark.example/', '') < P.score('dark', 'x', '', 'dark'), '关键词比网址高');
  assert.equal(P.score('zzqq', 'GitHub', 'https://github.com/'), -1);
});

test('最近使用：去重、新的在前、最多 20 条、坏数据丢掉；rank 给用过的加分但不盖过明显更好的匹配', () => {
  let r = [];
  r = P.recentAdd(r, { k: P.recentKey.cmd('edit') }, 1);
  r = P.recentAdd(r, { k: P.recentKey.url('https://www.example.com/'), title: 'Ex', url: 'https://www.example.com/' }, 2);
  r = P.recentAdd(r, { k: P.recentKey.cmd('edit') }, 3);
  assert.deepEqual(r.map(x => [x.k, x.at]), [['c:edit', 3], ['u:example.com', 2]]);
  for (let i = 0; i < 30; i++) r = P.recentAdd(r, { k: 's:x' + i }, 10 + i);
  assert.equal(r.length, P.RECENT_MAX);
  assert.equal(r[0].k, 's:x29');
  assert.deepEqual(P.cleanRecent([null, { k: 5 }, { k: 'zz' }, { k: 'u:x', url: 'javascript:1' }, { k: 'c:a', extra: 1 }, { k: 'c:a' }]), [{ k: 'c:a', at: 0 }]);
  assert.deepEqual(P.cleanRecent('bad'), []);
  const items = [{ title: 'Docs', url: 'https://docs.example.org/', rk: 'u:docs.example.org' }, { title: 'Dashboard', url: 'https://dash.example.org/', rk: 'u:dash.example.org' }];
  const rec = [{ k: 'u:dash.example.org' }];
  assert.deepEqual(P.rank(items, 'd', 2, rec).map(x => x.title), ['Dashboard', 'Docs'], '分差不大时用过的在前');
  assert.deepEqual(P.rank(items, 'docs', 2, rec).map(x => x.title), ['Docs'], '对不上的不会因为用过就出现');
  const far = [{ title: 'Board', url: 'https://x/', rk: 'u:x' }, { title: 'Docs board', url: 'https://y/', rk: 'u:y' }];
  assert.equal(P.rank(far, 'board', 1, [{ k: 'u:y' }])[0].title, 'Board', '标题开头比用过更重要');
});

test('1000 条本地入口：每次搜索的排序在 20 毫秒以内（HB-028）', () => {
  const words = ['github', 'docs', 'mail', 'calendar', 'wiki', 'news', 'board', 'notes', 'drive', 'photos', '文档', '项目', '周报', '设计', '研究'];
  const items = Array.from({ length: 1000 }, (_, i) => ({ title: `${words[i % words.length]} ${words[(i * 7) % words.length]} ${i}`, url: `https://site${i}.example.com/${words[(i * 3) % words.length]}/page${i}`, rk: 'u:site' + i }));
  const recent = items.slice(0, 20).map(x => ({ k: x.rk }));
  const qs = ['g', 'git', 'gthb', 'docs mail', '文档', 'site99', 'zzzz', 'page 12', 'wk', 'example'];
  P.rank(items, 'warm', 8, recent);
  const times = qs.map(q => { const t = performance.now(); P.rank(items, q, 8, recent); return performance.now() - t; });
  const worst = Math.max(...times);
  assert.ok(worst < 20, '最慢的一次 ' + worst.toFixed(2) + ' ms');
});

test('toUrl：哪些输入算网址，打开什么', () => {
  const U = P.toUrl;
  for (const [v, want] of [['example.com', 'https://example.com'], ['example.com?q=1', 'https://example.com?q=1'], ['example.com:8443/a', 'https://example.com:8443/a'], ['a.b.co.uk/x#y', 'https://a.b.co.uk/x#y'],
    ['localhost', 'http://localhost'], ['localhost:3000', 'http://localhost:3000'], ['localhost:3000/a?b', 'http://localhost:3000/a?b'], ['192.168.1.1', 'http://192.168.1.1'], ['192.168.1.1:8080/x', 'http://192.168.1.1:8080/x'], ['nas.local', 'http://nas.local'],
    ['http://nas/', 'http://nas/'], ['http://localhost:3000/', 'http://localhost:3000/'], ['https://例子.中国/', 'https://例子.中国/'], ['chrome://settings', 'chrome://settings'], ['node.js/docs', 'https://node.js/docs']])
    assert.equal(U(v), want, v);
  for (const v of ['', 'cat', 'node.js', 'index.html', 'localhost tutorial', 'example.com 是什么', '300.1.1.1', '1.5', 'javascript:alert(1)', 'data:text/html,x', 'http://', 'https://a b.com', 'me@example.com', 'example.com:99999', '你好.世界'])
    assert.equal(U(v), '', v);
});
