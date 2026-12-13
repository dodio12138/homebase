// core/template.js 的单元测试（HB-034）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../../extension/core/template.js');
const TYPES = ['box', 'tabs', 'clock', 'note', 'search', 'shortcuts', 'rss', 'shelf', 'link'];
const ctx = { types: TYPES, appVersion: '2.2.9' };
const node = () => ({ type: 'box', kids: [{ type: 'clock' }, { type: 'search', history: true }, { type: 'box', kids: [{ type: 'rss', feeds: 'https://hnrss.org/frontpage\nhttps://a.example/feed.xml\nnot a url' }, { type: 'shortcuts', source: 'top' }] }] });
const freeze = (o) => { Object.freeze(o); for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v); return o; };

test('cmpVer：按数字比较，缺的段当 0', () => {
  assert.equal(T.cmpVer('2.10.0', '2.9.1'), 1);
  assert.equal(T.cmpVer('2.2.9', '2.2.9'), 0);
  assert.equal(T.cmpVer('2.2', '2.2.0'), 0);
  assert.equal(T.cmpVer('1.9', '2'), -1);
});

test('kindOf：新的三种、旧的 module / share、备份、认不出的', () => {
  assert.deepEqual(T.kindOf({ kind: 'theme', v: 1, tokens: {} }), { kind: 'theme', legacy: true });
  assert.deepEqual(T.kindOf({ kind: 'theme', tpl: 1 }), { kind: 'theme', legacy: false });
  assert.deepEqual(T.kindOf({ kind: 'module', node: {} }), { kind: 'component', legacy: true });
  assert.deepEqual(T.kindOf({ kind: 'share', root: {} }), { kind: 'layout', legacy: true });
  assert.deepEqual(T.kindOf({ kind: 'backup' }), { kind: 'backup' });
  assert.deepEqual(T.kindOf({ root: {} }), { kind: 'backup' });
  assert.deepEqual(T.kindOf({ kind: 'plugin' }), { kind: null });
  assert.deepEqual(T.kindOf('x'), { kind: null });
});

test('modulesIn / needs：模块类型按出现顺序，权限按设置算，rss 的网站', () => {
  const m = T.modulesIn(node());
  assert.deepEqual(m.types, ['box', 'clock', 'search', 'rss', 'shortcuts']);
  assert.equal(m.counts.box, 2);
  assert.deepEqual(T.needs(node()), { permissions: ['history', 'topSites'], hosts: ['https://a.example/*', 'https://hnrss.org/*'] });
  assert.deepEqual(T.needs({ type: 'shortcuts', source: 'smart', smartSort: 'visits' }).permissions, ['history']);
  assert.deepEqual(T.needs({ type: 'shelf', show: 'later' }).permissions, []);
  assert.deepEqual(T.needs({ type: 'shelf' }).permissions, ['tabs']);
  assert.deepEqual(T.needs({ type: 'search' }).permissions, []);
  assert.deepEqual(T.needs({ type: 'rss', feeds: 'ftp://f.example/x\nfile:///etc/feed\njavascript:alert(1)\nhttp://ok.example/rss' }).hosts, ['http://ok.example/*'], '只算 http / https 的订阅源');
  let deep = { type: 'box', kids: [] }; const top = deep;
  for (let i = 0; i < 300; i++) { const k = { type: 'box', kids: [] }; deep.kids.push(k); deep = k; }
  assert.equal(T.modulesIn(top).tooDeep, true);
});

test('build：组件和布局带上 requires（模块、权限、网站、版本），不共用对象；主题顶层也写 name / desc', () => {
  const n = node();
  const c = T.build('component', { node: n }, { name: '  我的组件 ', appVersion: '2.2.9', author: 'x\u0000y' });
  assert.deepEqual([c.app, c.kind, c.tpl, c.v], ['Homebase', 'component', 1, 4]);
  assert.deepEqual(c.meta, { name: '我的组件', author: 'x y', appVersion: '2.2.9' });
  assert.deepEqual(c.requires, { app: '2.2.9', modules: ['box', 'clock', 'rss', 'search', 'shortcuts'], permissions: ['history', 'topSites'], hosts: ['https://a.example/*', 'https://hnrss.org/*'] });
  c.node.kids[0].type = '改了'; assert.equal(n.kids[0].type, 'clock');
  const l = T.build('layout', { page: { mode: 'dark' }, root: { type: 'box', kids: [] } }, { appVersion: 'dev' });
  assert.deepEqual([l.kind, l.v, l.page.mode, l.requires.app], ['layout', 4, 'dark', undefined]);
  const t = T.build('theme', { tokens: { mode: 'dark' } }, { name: '夜', desc: '暗', appVersion: '2.2.9' });
  assert.deepEqual([t.kind, t.v, t.name, t.desc, t.tokens.mode, t.requires.app], ['theme', 1, '夜', '暗', 'dark', '2.2.9']);
  assert.equal(T.build('widget', {}), null);
  assert.equal(T.build('component', { node: 'x' }), null);
  assert.equal(T.build('theme', {}), null);
  assert.equal(T.build('component', { node: n }, { name: 'n'.repeat(200) }).meta.name.length, 60);
});

test('inspect：生成的文件原样通过；旧格式也能读；不修改输入', () => {
  const c = freeze(T.build('component', { node: node() }, { name: '组件', appVersion: '2.2.9' }));
  const r = T.inspect(c, ctx);
  assert.equal(r.ok, true); assert.equal(r.kind, 'component'); assert.equal(r.legacy, false);
  assert.deepEqual(r.unknown, []); assert.deepEqual(r.warnings, []); assert.equal(r.needsApp, '');
  assert.deepEqual(r.permissions, ['history', 'topSites']);
  const old = T.inspect(freeze({ app: 'Homebase', kind: 'module', v: 4, node: { type: 'clock' } }), ctx);
  assert.deepEqual([old.ok, old.kind, old.legacy], [true, 'component', true]);
  const sh = T.inspect({ app: 'Homebase', kind: 'share', v: 4, page: {}, root: { type: 'box', kids: [] } }, ctx);
  assert.deepEqual([sh.ok, sh.kind, sh.legacy], [true, 'layout', true]);
  const th = T.inspect(freeze({ kind: 'theme', v: 1, name: '旧主题', tokens: { mode: 'dark', accent: '#2fa8b5' } }), ctx);
  assert.deepEqual([th.ok, th.kind, th.meta.name, th.styleErrors.length], [true, 'theme', '旧主题', 0]);
});

test('inspect：不能用的文件说出原因', () => {
  assert.equal(T.inspect(null).error, 'not-object');
  assert.equal(T.inspect({ app: 'Other', kind: 'theme' }).error, 'not-homebase');
  assert.equal(T.inspect({ kind: 'plugin' }).error, 'unknown-kind');
  assert.equal(T.inspect({ kind: 'backup', root: {} }).error, 'is-backup');
  assert.equal(T.inspect({ kind: 'component', tpl: 2, v: 4, node: { type: 'clock' } }, ctx).error, 'too-new');
  assert.equal(T.inspect({ kind: 'component', tpl: 1, v: 5, node: { type: 'clock' } }, ctx).error, 'too-new');
  assert.equal(T.inspect({ kind: 'theme', v: 2, tokens: {} }, ctx).error, 'too-new');
  assert.equal(T.inspect({ kind: 'component', tpl: 1, v: 4 }, ctx).error, 'no-body');
  assert.equal(T.inspect({ kind: 'layout', tpl: 1, v: 4, page: 'x', root: { type: 'box' } }, ctx).error, 'no-body');
  assert.equal(T.inspect({ kind: 'theme', tpl: 1, v: 1 }, ctx).error, 'no-body');
  assert.equal(T.inspect({ kind: 'theme', tpl: 1, v: 1, tokens: { nope: 1 } }, ctx).error, 'bad-theme');
  const u = T.inspect({ kind: 'component', tpl: 1, v: 4, node: { type: 'hologram' } }, ctx);
  assert.deepEqual([u.ok, u.error, u.unknown], [false, 'unknown-root', ['hologram']]);
  let deep = { type: 'box', kids: [] }; const top = deep;
  for (let i = 0; i < 300; i++) { const k = { type: 'box', kids: [] }; deep.kids.push(k); deep = k; }
  assert.equal(T.inspect({ kind: 'component', node: top }, ctx).error, 'too-deep');
});

test('inspect：能用但要提示——不认识的模块、要求新版本、多余字段、meta 不合格；权限按内容算，不信文件写的', () => {
  const d = { app: 'Homebase', kind: 'component', tpl: 1, v: 4, extra: 1,
    meta: { name: 3, desc: 'ok', author: 'me', homepage: 'x', appVersion: 'latest' },
    requires: { app: '9.0.0', permissions: ['bookmarks', 'tabs'] },
    node: { type: 'box', kids: [{ type: 'hologram' }, { type: 'clock' }, { type: 'box', kids: [{ type: 'hologram' }, { type: 'pet' }] }] } };
  const r = T.inspect(d, ctx);
  assert.equal(r.ok, true);
  assert.deepEqual(r.unknown, ['hologram', 'pet']);
  assert.equal(r.counts.hologram, 2);
  assert.equal(r.needsApp, '9.0.0');
  assert.deepEqual(r.permissions, [], '文件里写的权限不算数');
  assert.deepEqual(r.meta, { desc: 'ok', author: 'me' });
  assert.deepEqual(r.warnings.sort(), ['extra', 'meta.appVersion', 'meta.homepage', 'meta.name'].sort());
  assert.equal(T.inspect({ ...d, requires: { app: '2.2.1' } }, ctx).needsApp, '');
  assert.ok(T.inspect({ ...d, requires: 'x' }, ctx).warnings.includes('requires'));
  assert.ok(T.inspect({ ...d, requires: { app: 'soon' } }, ctx).warnings.includes('requires.app'));
});

test('inspect 布局：页面样式不合格的字段、自定义 CSS 从网上加载的网站', () => {
  const r = T.inspect({ kind: 'layout', tpl: 1, v: 4, page: { mode: 'neon', accent: '#123456', css: '@import url("https://evil.example/x.css");\n.a{background:url(http://img.example/p.png)}\n.b{background:url(data:image/png;base64,AA)}' }, root: { type: 'box', kids: [{ type: 'clock' }] } }, ctx);
  assert.equal(r.ok, true);
  assert.ok(r.styleErrors.some(e => /mode/.test(e)), JSON.stringify(r.styleErrors));
  assert.equal(r.hasCss, true);
  assert.deepEqual(r.cssRemote, ['evil.example', 'img.example']);
  assert.deepEqual(T.inspect({ kind: 'layout', page: { css: 'x'.repeat(T.MAX_CSS + 1) }, root: { type: 'box' } }, ctx).styleErrors, ['css 太长']);
  assert.deepEqual(T.inspect({ kind: 'layout', page: { css: 5 }, root: { type: 'box' } }, ctx).styleErrors, ['css 不是文字']);
  assert.equal(T.inspect({ kind: 'layout', page: { css: '  ' }, root: { type: 'box' } }, ctx).hasCss, false);
  assert.equal(T.inspect({ kind: 'layout', tpl: 1, page: {}, root: { type: 'nope' } }, ctx).error, 'no-body');
});
