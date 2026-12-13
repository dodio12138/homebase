// core/links.js 和 schema.js 里快捷方式附加信息的单元测试（HB-030）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../../extension/core/schema.js');
const K = require('../../extension/core/links.js');

test('cleanLinkMeta：标签、描述、颜色、图标、时间，读不懂的去掉并报告', () => {
  const fixes = [];
  const l = { title: 'a', url: 'https://a.example/', tags: ['dev', ' Dev ', 'x'.repeat(40), 7, ''], desc: 'd'.repeat(400), color: '#AbCdEf', icon: '🚀', added: 123 };
  const r = S.cleanLinkMeta(l, (m, lv) => fixes.push(lv + ' ' + m));
  assert.deepEqual(r.tags, ['dev', 'x'.repeat(24)], '去重不分大小写，太长截断，不是文字的去掉');
  assert.equal(r.desc.length, 300);
  assert.equal(r.color, '#AbCdEf');
  assert.equal(r.icon, '🚀');
  assert.equal(r.added, 123);
  assert.notEqual(r, l, '返回新对象'); assert.equal(l.tags.length, 5, '原来的不动');
  const bad = S.cleanLinkMeta({ title: 'b', url: 'u', tags: 'dev', color: 'red', icon: 'https://evil.example/t.png', added: -1, desc: 5 }, (m, lv) => fixes.push(lv + ' ' + m));
  assert.deepEqual(Object.keys(bad).sort(), ['title', 'url']);
  assert.ok(fixes.filter(f => f.startsWith('lossy')).length >= 5, JSON.stringify(fixes));
  const ok = { title: 'c', url: 'u', tags: ['a'] };
  assert.equal(S.cleanLinkMeta(ok), ok, '没问题的原样返回');
  assert.deepEqual(S.cleanLinkMeta({ title: 'd', url: 'u', tags: [], desc: '  ' }), { title: 'd', url: 'u' }, '空的去掉');
});

test('cleanIcon：只要几个字或者本机的小图', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(S.cleanIcon(png), png);
  assert.equal(S.cleanIcon('data:image/svg+xml;base64,PHN2Zz4='), null, '不要 svg');
  assert.equal(S.cleanIcon('data:image/png;base64,' + 'A'.repeat(20000)), null, '太大');
  assert.equal(S.cleanIcon('data:text/html;base64,PGI+'), null);
  assert.equal(S.cleanIcon('javascript:alert(1)'), null);
  assert.equal(S.cleanIcon('http://x.example/a.png'), null, '不要远程图片');
  assert.equal(S.cleanIcon('<b>'), null);
  assert.equal(S.cleanIcon('C:'), 'C:', '短的文字照样可以（按文字显示）');
  assert.equal(S.cleanIcon('GH'), 'GH');
  assert.equal(S.cleanIcon('👩‍💻'), '👩‍💻', '组合 emoji 可以');
  assert.equal(S.cleanIcon('123456789'), null, '超过 8 个字');
});

test('fixUrls 顺带清理快捷方式的附加信息（导入、启动时都走这里）', () => {
  const fixes = [];
  const n = S.fixUrls({ type: 'shortcuts', links: [{ title: 'a', url: 'https://a/', icon: 'https://evil/x.png', tags: ['t'] }] }, (m, lv) => fixes.push(lv));
  assert.deepEqual(n.links[0], { title: 'a', url: 'https://a/', tags: ['t'] });
  assert.deepEqual(fixes, ['lossy']);
});

test('parseTags / parseHosts', () => {
  assert.deepEqual(K.parseTags('工作, dev，阅读、Dev #x'), ['工作', 'dev', '阅读', 'x']);
  assert.deepEqual(K.parseTags(''), []);
  assert.deepEqual(K.parseHosts('https://www.GitHub.com/x, *.example.org  bad, localhost'), ['github.com', 'example.org']);
});

const root = { id: 'root', type: 'col', kids: [
  { id: 's1', type: 'shortcuts', source: 'list', links: [
    { title: 'GH', url: 'https://github.com/', tags: ['dev'], added: 300 },
    { title: 'Docs', url: 'https://docs.example.org/', tags: ['Dev', '工作'], added: 100 },
    { title: 'Mail', url: 'https://mail.example.com/' },
    { title: 'JS', url: 'javascript:alert(1)', tags: ['dev'] },
  ] },
  { id: 'smart', type: 'shortcuts', source: 'smart', links: [{ title: 'self', url: 'https://self.example/' }] },
  { id: 'bm', type: 'shortcuts', source: 'bookmarks', links: [{ title: 'old', url: 'https://old.example/' }] },
  { id: 'c', type: 'col', kids: [{ id: 's2', type: 'shortcuts', links: [{ title: 'Gist', url: 'https://gist.github.com/', added: 200 }] }] },
] };
const tree = [{ id: '0', children: [
  { id: '1', title: '书签栏', children: [
    { id: '10', title: '工作', children: [{ id: '11', title: 'Board', url: 'https://board.example.org/', dateAdded: 250 }, { id: '12', title: 'GH dup', url: 'https://github.com', dateAdded: 999 }] },
    { id: '13', title: 'News', url: 'https://news.example.com/', dateAdded: 50 },
    { id: '14', title: 'FTP', url: 'ftp://files.example/' },
  ] },
] }];

test('collectLocal / flattenBookmarks', () => {
  const local = K.collectLocal(root, 'smart');
  assert.deepEqual(local.map(l => l.title), ['GH', 'Docs', 'Mail', 'Gist'], '只要「快捷方式」来源，跳过自己、书签来源和不是网页的');
  assert.ok(local.every(l => l.from === 'local'));
  const bms = K.flattenBookmarks(tree);
  assert.deepEqual(bms.map(b => [b.title, b.tags.join('/'), b.from]), [['Board', '工作', 'bookmark'], ['GH dup', '工作', 'bookmark'], ['News', '', 'bookmark']]);
});

test('smart：按标签、域名筛选，网址去重时主页自己的优先，三种排序', () => {
  const local = K.collectLocal(root, 'smart'), bms = K.flattenBookmarks(tree);
  const run = (b, o) => K.smart(K.spec(b), local, bms, o).map(l => l.title);
  assert.deepEqual(run({}), ['GH', 'Docs', 'Mail', 'Gist'], '不填规则：全部本地的');
  assert.deepEqual(run({ smartBm: true }), ['GH', 'Docs', 'Mail', 'Gist', 'Board', 'News'], '加上书签，GitHub 不重复');
  assert.deepEqual(run({ smartTags: 'DEV' }), ['GH', 'Docs'], '标签不分大小写');
  assert.deepEqual(run({ smartTags: '工作', smartBm: true }), ['Docs', 'Board', 'GH dup'], '书签的文件夹名当标签（主页上的 GitHub 没有这个标签，所以书签里那份算）');
  assert.deepEqual(run({ smartHosts: 'github.com' }), ['GH', 'Gist'], '子域名也算');
  assert.deepEqual(run({ smartHosts: 'hub.com' }), [], '不是子域名不算');
  assert.deepEqual(run({ smartTags: 'dev', smartHosts: 'example.org' }), ['Docs'], '两项都要满足');
  assert.deepEqual(run({ smartSort: 'recent', smartBm: true }), ['GH', 'Board', 'Gist', 'Docs', 'News', 'Mail'], '最近加的在前，没有时间的最后');
  const visits = K.visitMap([{ url: 'https://mail.example.com', visitCount: 5 }, { url: 'https://mail.example.com/#x', visitCount: 2 }, { url: 'https://docs.example.org/', visitCount: 6 }]);
  assert.deepEqual(run({ smartSort: 'visits' }, { visits }), ['Mail', 'Docs', 'GH', 'Gist'], '访问次数合并不同写法');
  assert.deepEqual(run({ smartSort: 'visits' }), ['GH', 'Docs', 'Mail', 'Gist'], '没有权限时按原来的顺序');
  assert.deepEqual(run({ smartBm: true }, { limit: 2 }), ['GH', 'Docs']);
  assert.equal(K.spec({ smartSort: 'evil' }).sort, 'order');
});

test('inkOn：深色背景白字，浅色背景黑字', () => {
  assert.equal(K.inkOn('#000000'), '#ffffff');
  assert.equal(K.inkOn('#ffee00'), '#111111');
  assert.equal(K.inkOn('#0b57d0'), '#ffffff');
  assert.equal(K.inkOn('#1a73e8'), '#111111', '黑字 4.66 比白字 4.51 高');
  assert.equal(K.inkOn('bad'), '');
});

// ---------- 入口组（HB-031） ----------
test('cleanGroups：去掉坏的组和危险网址，限制数量，补上重复或缺的 id，报告修正', () => {
  const fixes = [];
  const many = Array.from({ length: 20 }, (_, i) => ({ title: 'p' + i, url: `https://p${i}.example/` }));
  const g = S.cleanGroups([
    { id: 'dev', title: '开发', color: '#123456', links: [{ title: 'GH', url: 'https://github.com/' }, { title: 'bad', url: 'javascript:alert(1)' }, { url: 5 }, 'x'] },
    'garbage',
    { id: 'dev', title: 'x'.repeat(80), links: many },
    { title: 7, links: 'nope', icon: 'https://evil.example/i.png' },
  ], (m, lv) => fixes.push(lv));
  assert.equal(g.length, 3, '不是对象的组去掉');
  assert.deepEqual(g[0].links, [{ title: 'GH', url: 'https://github.com/' }], '危险和读不懂的网址去掉');
  assert.equal(g[0].color, '#123456');
  assert.notEqual(g[1].id, 'dev', '重复的 id 换掉');
  assert.equal(g[1].title.length, 60);
  assert.equal(g[1].links.length, S.MAX_GROUP_LINKS, '最多 12 个网页');
  assert.equal(g[2].title, '7'); assert.deepEqual(g[2].links, []); assert.equal('icon' in g[2], false, '远程图标去掉');
  assert.ok(fixes.length >= 4 && fixes.every(f => f === 'lossy'), JSON.stringify(fixes));
  assert.equal(S.cleanGroups(Array.from({ length: 30 }, (_, i) => ({ id: 'g' + i, title: '', links: [] }))).length, S.MAX_GROUPS, '最多 24 组');
  const ok = [{ id: 'a', title: 'A', links: [{ title: 'x', url: 'https://x.example/' }] }];
  const quiet = []; assert.deepEqual(S.cleanGroups(ok, (m) => quiet.push(m)), ok); assert.deepEqual(quiet, [], '没问题的不报告');
});

test('fixUrls：网站图标的 groups 也清理（导入、启动时都走这里），没有 groups 时不加', () => {
  const f = [];
  const n = S.fixUrls({ type: 'shortcuts', links: [], groups: [{ id: 'a', title: 'A', links: [{ title: 'j', url: 'javascript:x' }] }] }, (m, lv) => f.push(lv));
  assert.deepEqual(n.groups, [{ id: 'a', title: 'A', links: [] }]);
  assert.ok(f.includes('lossy'));
  assert.equal('groups' in S.fixUrls({ type: 'shortcuts', links: [] }), false);
  const bad = S.fixUrls({ type: 'shortcuts', links: [], groups: 'x' }, () => {});
  assert.deepEqual(bad.groups, []);
});

test('groupPlan：只开 http(s)，按勾选，最多 max 个', () => {
  const g = { links: [{ title: 'A', url: 'https://a.example/' }, { title: '', url: 'https://www.b.example/x' }, { title: 'F', url: 'file:///etc/passwd' }, { title: 'C', url: 'https://c.example/' }] };
  let p = K.groupPlan(g);
  assert.deepEqual(p.open.map(x => x.title), ['A', 'b.example', 'C'], '没名字的用域名');
  assert.deepEqual(p.skipped.map(x => x.why), ['scheme']);
  p = K.groupPlan(g, [0, 3]);
  assert.deepEqual(p.open.map(x => x.url), ['https://a.example/', 'https://c.example/']);
  p = K.groupPlan(g, null, 2);
  assert.deepEqual(p.open.length, 2); assert.deepEqual(p.skipped.map(x => x.why), ['scheme', 'limit']);
  assert.deepEqual(K.groupPlan(null).open, []);
});
