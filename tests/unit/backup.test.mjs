// core/backup.js 的单元测试（HB-005）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../../extension/core/backup.js');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const root = () => ({ id: 'root', type: 'box', role: 'root', kids: [
  { id: 'n', type: 'note', text: '我的便签' },
  { id: 't', type: 'todo', items: [{ text: '买菜', done: false }] },
  { id: 'w', type: 'weather', city: '杭州', unit: 'c' },
  { id: 'b', type: 'box', kids: [{ id: 's', type: 'shortcuts', links: [{ title: '我的网站', url: 'https://me.example/' }], cols: 4 }] },
] });
const state = () => ({ page: { mode: 'dark', title: '小明的主页', accent: '#ff6600' }, root: root(), bgImage: PNG, avatarImage: PNG, myTpl: [{ id: 'x', name: '模板', at: 1, node: { type: 'note' } }],
  myThemes: [{ kind: 'theme', v: 1, id: 'u-abc', name: '我的深色', tokens: { mode: 'dark', accent: '#2fa8b5' }, at: 2 }] });

/* ---------- 生成 ---------- */
test('buildBackup：包含布局、图片、模板和版本信息，和当前状态互不影响', () => {
  const s = state();
  const d = B.buildBackup(s, { appVersion: '9.9.9', now: 123 });
  assert.deepEqual(Object.keys(d).sort(), ['app', 'appVersion', 'avatarImage', 'backup', 'bgImage', 'exportedAt', 'kind', 'myThemes', 'myTpl', 'page', 'root', 'v'].sort());
  assert.deepEqual([d.app, d.kind, d.backup, d.v, d.appVersion, d.exportedAt], ['Homebase', 'backup', 1, 4, '9.9.9', 123]);
  d.root.kids[0].text = '改了'; d.myTpl[0].name = '改了'; d.myThemes[0].name = '改了';
  assert.equal(s.root.kids[0].text, '我的便签'); assert.equal(s.myTpl[0].name, '模板'); assert.equal(s.myThemes[0].name, '我的深色');
});
test('buildBackup：不包含搜索记录、缓存等不该放进备份的数据', () => {
  const d = B.buildBackup({ ...state(), searchHist: ['x'], iconStore: {}, wxCache: {}, layoutConflicts: [] });
  for (const k of ['searchHist', 'searchHidden', 'iconStore', 'wxCache', 'rssCache', 'layoutConflicts', 'layoutBackup', 'layoutBroken', 'importBackup', 'syncPushedAt']) assert.equal(k in d, false, k);
});
test('buildBackup → parseBackup 往返不变', () => {
  const s = state(), P = B.parseBackup(JSON.parse(JSON.stringify(B.buildBackup(s))));
  assert.equal(P.ok, true); assert.deepEqual(P.warnings, []);
  assert.deepEqual(P.layout, { v: 4, page: s.page, root: s.root });
  assert.deepEqual([P.bgImage, P.avatarImage, P.myTpl], [s.bgImage, s.avatarImage, s.myTpl]);
});
test('parseBackup：我的主题（HB-016）——旧备份没写是 undefined（保留当前的），不是主题的项丢掉并警告，最多 MAX_THEMES 个', () => {
  assert.equal(B.parseBackup({ root: root() }).myThemes, undefined);
  const good = { kind: 'theme', v: 1, tokens: { mode: 'dark' } };
  const P = B.parseBackup({ root: root(), myThemes: [good, null, 'x', { kind: 'module', tokens: {} }, { kind: 'theme' }] });
  assert.deepEqual(P.myThemes, [good]); assert.ok(P.warnings.includes('myThemes'));
  assert.ok(B.parseBackup({ root: root(), myThemes: 'x' }).warnings.includes('myThemes'));
  assert.equal(B.parseBackup({ root: root(), myThemes: Array(B.MAX_THEMES + 5).fill(good) }).myThemes.length, B.MAX_THEMES);
});
test('新格式仍是平铺的 page / root：旧版本的 Homebase 也能读（它只看 root）', () => {
  const d = B.buildBackup(state());
  assert.ok(d.root && d.root.type === 'box' && d.page);
});

/* ---------- 校验 ---------- */
test('parseBackup：拒绝非对象、别的应用、单个模块、没有布局、更新版本的备份', () => {
  for (const [x, err] of [[null, 'not-object'], [[1], 'not-object'], ['s', 'not-object'], [7, 'not-object'],
    [{ app: 'Other', root: {} }, 'not-homebase'], [{ app: 'Homebase', kind: 'module', node: {}, root: {} }, 'is-module'],
    [{ app: 'Homebase', page: {} }, 'no-layout'], [{ app: 'Homebase', root: 'x' }, 'no-layout'],
    [{ app: 'Homebase', backup: 99, root: {} }, 'too-new']])
    assert.deepEqual(B.parseBackup(x), { ok: false, error: err }, JSON.stringify(x));
});
test('parseBackup：v2.2 及以前导出的文件（没有 kind / backup / avatarImage）照常导入', () => {
  const P = B.parseBackup({ app: 'Homebase', v: 4, page: { mode: 'dark' }, root: root(), bgImage: PNG, myTpl: [] });
  assert.equal(P.ok, true); assert.equal(P.bgImage, PNG); assert.equal(P.avatarImage, undefined); assert.deepEqual(P.myTpl, []);
});
test('parseBackup：没写 app 的旧文件、v2 的 blocks 格式也能导入', () => {
  assert.equal(B.parseBackup({ v: 4, root: root() }).ok, true);
  const P = B.parseBackup({ page: { mode: 'light' }, blocks: [{ type: 'clock' }] });
  assert.deepEqual(P.layout, { page: { mode: 'light' }, blocks: [{ type: 'clock' }] });
});
test('parseBackup：文件里没写的图片和模板是 undefined（保留当前的），写了空字符串才是清空', () => {
  const P = B.parseBackup({ root: root() });
  assert.deepEqual([P.bgImage, P.avatarImage, P.myTpl], [undefined, undefined, undefined]);
  const Q = B.parseBackup({ root: root(), bgImage: '', avatarImage: null });
  assert.deepEqual([Q.bgImage, Q.avatarImage], ['', undefined]);
});
test('parseBackup：远程地址、javascript:、能改写 CSS 的图片都不导入，并给出警告', () => {
  for (const bad of ['https://tracker.example/p.png', 'javascript:alert(1)', 'data:text/html;base64,PGI+', 'data:image/png;base64,AAA")', 'data:image/svg+xml,<svg onload=alert(1)>', 5, {}]) {
    const P = B.parseBackup({ root: root(), bgImage: bad, avatarImage: bad });
    assert.equal(P.ok, true);
    assert.deepEqual([P.bgImage, P.avatarImage], [undefined, undefined], String(bad));
    assert.deepEqual(P.warnings, ['bgImage', 'avatarImage']);
  }
});
test('isImageData：base64 图片 data URL 通过，超过大小上限不通过', () => {
  assert.ok(B.isImageData(PNG));
  assert.ok(B.isImageData('data:image/jpeg;base64,/9j/4AAQ'));
  assert.ok(B.isImageData('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='));
  assert.ok(!B.isImageData('data:image/png;base64,' + 'A'.repeat(B.MAX_IMAGE)));
});
test('parseBackup：模板里的坏项去掉，好的保留；字段类型修正；最多 200 个', () => {
  const P = B.parseBackup({ root: root(), myTpl: [null, {}, 'x', { name: '没 node' }, { node: { type: '' } }, { id: 5, name: 9, at: 'x', node: { type: 'clock' } }, { id: 'ok', name: '好', at: 3, node: { type: 'note' } }] });
  assert.deepEqual(P.myTpl, [{ id: '', name: '', at: 0, node: { type: 'clock' } }, { id: 'ok', name: '好', at: 3, node: { type: 'note' } }]);
  assert.deepEqual(P.warnings, ['myTpl']);
  const many = B.parseBackup({ root: root(), myTpl: Array.from({ length: 300 }, (_, i) => ({ id: 't' + i, node: { type: 'note' } })) });
  assert.equal(many.myTpl.length, 200);
  assert.deepEqual(B.parseBackup({ root: root(), myTpl: 'oops' }).warnings, ['myTpl']);
});
test('parseBackup：不修改传进来的对象', () => {
  const d = { app: 'Homebase', root: root(), bgImage: 'https://x/', myTpl: [null, { node: { type: 'note' } }] };
  const before = JSON.stringify(d); B.parseBackup(d);
  assert.equal(JSON.stringify(d), before);
});

/* ---------- 分享 ---------- */
test('shareable：去掉便签、待办、城市、自己的网站、标签页标题等个人内容，保留结构和样式', () => {
  const s = state();
  const out = B.shareable(s, { defaults: { note: { text: '' }, todo: { items: [] } }, pageDefaults: { title: '新标签页' } });
  const json = JSON.stringify(out);
  for (const t of ['我的便签', '买菜', '杭州', 'me.example', '小明']) assert.ok(!json.includes(t), t);
  assert.equal(out.kind, 'share');
  assert.equal(out.page.title, '新标签页'); assert.equal(out.page.mode, 'dark');
  const n = out.root.kids[0]; assert.deepEqual([n.type, n.text], ['note', '']);
  assert.deepEqual(out.root.kids[1].items, []);
  assert.equal('city' in out.root.kids[2], false); assert.equal(out.root.kids[2].unit, 'c');
  assert.equal(out.root.kids[3].kids[0].cols, 4);
  assert.equal(JSON.stringify(s.root).includes('我的便签'), true); // 不修改输入
});
test('shareable：不包含图片和模板', () => {
  const out = B.shareable(state());
  for (const k of ['bgImage', 'avatarImage', 'myTpl']) assert.equal(k in out, false);
});

/* ---------- 布局快照（HB-012） ---------- */
const snap = (at, reason, text, extra = {}) => ({ at, reason, layout: { v: 4, page: {}, root: { id: 'root', type: 'box', kids: [{ id: 'n', type: 'note', text }] } }, ...extra });
const IMG = 'data:image/png;base64,iVBORw0KGgo=';

test('addSnapshot：追加、相同内容不重复存', () => {
  const a = B.addSnapshot([], snap(1, 'preset', 'a'), { now: 1 });
  assert.equal(a.length, 1);
  assert.equal(B.addSnapshot(a, snap(2, 'preset', 'a'), { now: 2 }), null, '和最新一份相同');
  assert.equal(B.addSnapshot(a, snap(2, 'preset', 'b'), { now: 2 }).length, 2);
});

test('addSnapshot：打开时的快照至少间隔 gap，其他原因不受限制', () => {
  const H = 60e3;
  let l = B.addSnapshot([], snap(0, 'open', 'a'), { now: 0, gap: H });
  assert.equal(B.addSnapshot(l, snap(10, 'open', 'b'), { now: 10, gap: H }), null);
  l = B.addSnapshot(l, snap(10, 'preset', 'b'), { now: 10, gap: H });
  assert.equal(l.length, 2, '套用模板之前照样存');
  assert.equal(B.addSnapshot(l, snap(20, 'open', 'c'), { now: 20, gap: H }), null, '看的是上一份「打开时」的快照');
  assert.equal(B.addSnapshot(l, snap(H + 1, 'open', 'c'), { now: H + 1, gap: H }).length, 3);
});

test('addSnapshot：最多保留 max 份，去掉最旧的', () => {
  let l = [];
  for (let i = 0; i < 15; i++) l = B.addSnapshot(l, snap(i, 'preset', 't' + i), { now: i, max: 10 });
  assert.equal(l.length, 10);
  assert.equal(l[0].at, 5);
  assert.equal(l[9].at, 14);
});

test('addSnapshot：只有最新的一份带背景图', () => {
  let l = B.addSnapshot([], snap(1, 'reset', 'a', { bgImage: IMG }), { now: 1 });
  l = B.addSnapshot(l, snap(2, 'preset', 'b'), { now: 2 });
  assert.equal(l[0].bgImage, IMG, '没有新图时旧的图保留');
  l = B.addSnapshot(l, snap(3, 'reset', 'c', { bgImage: IMG }), { now: 3 });
  assert.deepEqual(l.map(s => !!s.bgImage), [false, false, true]);
  // 布局相同但带了图（恢复默认之前）：仍然要存，否则图就丢了
  assert.ok(B.addSnapshot(l, snap(4, 'reset', 'c', { bgImage: IMG }), { now: 4 }));
});

test('addSnapshot / isSnapshot：坏数据过滤掉，不报错', () => {
  assert.equal(B.isSnapshot(null), false);
  assert.equal(B.isSnapshot({ at: 1, reason: 'open', layout: {} }), false);
  assert.equal(B.isSnapshot(snap(1, 'open', 'a', { bgImage: 'javascript:alert(1)' })), false);
  assert.equal(B.addSnapshot([], { at: 'x' }), null);
  const l = B.addSnapshot([null, 5, { at: 1 }, snap(1, 'open', 'a')], snap(2, 'preset', 'b'), { now: 2 });
  assert.equal(l.length, 2);
  assert.equal(B.addSnapshot('坏', snap(2, 'preset', 'b'), { now: 2 }).length, 1);
});

test('工作空间（HB-024）：完整备份带上 spaces（副本）；导入时原样交给调用方；旧备份没有时是 undefined；不是对象时记一条警告', () => {
  const spaces = { v: 1, active: 'default', list: [{ id: 'default', name: '', at: 1, archived: false }], data: {} };
  const f = B.buildBackup({ page: {}, root: { id: 'root', type: 'box', kids: [] }, spaces });
  assert.deepEqual(f.spaces, spaces);
  f.spaces.list[0].name = 'x'; assert.equal(spaces.list[0].name, '', '是副本');
  assert.equal('spaces' in B.buildBackup({ page: {}, root: { id: 'root', type: 'box', kids: [] } }), false, '没传就不写');
  const p = B.parseBackup(JSON.parse(JSON.stringify(B.buildBackup({ page: {}, root: { id: 'root', type: 'box', kids: [] }, spaces }))));
  assert.deepEqual(p.spaces, spaces);
  assert.equal(B.parseBackup({ app: 'Homebase', v: 4, page: {}, root: { id: 'root', type: 'box', kids: [] } }).spaces, undefined);
  const bad = B.parseBackup({ app: 'Homebase', v: 4, page: {}, root: { id: 'root', type: 'box', kids: [] }, spaces: 'x' });
  assert.equal(bad.spaces, undefined); assert.ok(bad.warnings.includes('spaces'));
});

test('shareable：入口组也算个人内容，去掉（HB-031）', () => {
  const s = { page: {}, root: { id: 'root', type: 'col', kids: [{ id: 'sc', type: 'shortcuts', cols: 4, links: [], groups: [{ id: 'g', title: '我的工作', links: [{ title: 'x', url: 'https://intranet.example/' }] }] }] } };
  const out = B.shareable(s);
  const json = JSON.stringify(out);
  assert.ok(!json.includes('intranet.example') && !json.includes('我的工作'), json);
  assert.equal(out.root.kids[0].cols, 4);
});
test('继续工作（HB-033）：buildBackup 带上 shelf（复制，不共用）；parseBackup 原样交出，旧备份 undefined，不是对象时警告', () => {
  const shelf = { v: 1, sessions: [{ id: 's1', name: '写代码', space: 'default', at: 1, links: [{ title: 'GitHub', url: 'https://github.com/' }] }], later: [] };
  const d = B.buildBackup({ ...state(), shelf });
  assert.deepEqual(d.shelf, shelf); d.shelf.sessions[0].name = '改了'; assert.equal(shelf.sessions[0].name, '写代码');
  assert.equal('shelf' in B.buildBackup(state()), false);
  assert.deepEqual(B.parseBackup(JSON.parse(JSON.stringify(B.buildBackup({ ...state(), shelf })))).shelf, shelf);
  assert.equal(B.parseBackup({ root: root() }).shelf, undefined);
  const bad = B.parseBackup({ root: root(), shelf: 'x' });
  assert.equal(bad.shelf, undefined); assert.ok(bad.warnings.includes('shelf'));
});

/* ---------- 分享（HB-035） ---------- */
const shareState = () => ({
  page: { mode: 'dark', title: '小明的主页', bgType: 'image', css: '.a{color:red}' },
  root: { id: 'root', type: 'box', kids: [
    { id: 'n', type: 'note', text: '我的便签' }, { id: 'n2', type: 'note', text: '' },
    { id: 't', type: 'text', text: '小明加油' },
    { id: 'q', type: 'quote', custom: '我自己的话' },
    { id: 'sc', type: 'shortcuts', cols: 4, links: [{ title: 'Mail', url: 'https://mail.example/inbox?token=abc&tab=1' }], groups: [] },
    { id: 'l', type: 'link', text: '内网', url: 'https://' + ['u', 'p'].join(':') + '@intranet.example/?key=1' /* 拼出来，免得发布检查当成真的密码 */ },
    { id: 's', type: 'search', engine: 'custom', custom: 'https://s.example/?q=%s&apikey=zzz' },
    { id: 'w', type: 'weather', city: '杭州' },
    { id: 'a', type: 'avatar', avatarType: 'url', avatarUrl: 'https://img.example/me.png', letter: '明', href: 'https://me.example/' },
    { id: 'r', type: 'rss', feeds: 'https://feeds.example/private?auth=xyz' },
    { id: 'c', type: 'clock', size: 64 },
  ] },
});
const shareDefaults = { note: { text: '' }, text: { text: '今天也要加油' }, link: { text: '链接', url: 'https://' }, search: { custom: '' }, avatar: { avatarUrl: '', letter: '', href: 'https://myaccount.google.com/' }, rss: { feeds: 'https://hnrss.org/frontpage' }, quote: { custom: '' } };
test('shareLayout：默认按类别去掉所有个人内容并计数，保留结构、样式和 CSS；不修改输入', () => {
  const s = shareState();
  const out = B.shareLayout(s, { defaults: shareDefaults, pageDefaults: { title: '新标签页', bgType: 'theme' } });
  const json = JSON.stringify(out);
  for (const t of ['我的便签', '小明', '我自己的话', 'mail.example', 'intranet', 's.example', '杭州', 'img.example', 'me.example', 'feeds.example', 'abc', 'xyz']) assert.ok(!json.includes(t), t);
  assert.deepEqual(out.removed, { content: 3, links: 4, place: 1, avatar: 1, feeds: 1, title: true, bgImage: true, css: false, secrets: 0 });
  assert.deepEqual(out.kept, { modules: 12, links: false, css: 13, names: [] });
  assert.deepEqual([out.page.mode, out.page.title, out.page.bgType, out.page.css], ['dark', '新标签页', 'theme', '.a{color:red}']);
  const k = Object.fromEntries(out.root.kids.map(n => [n.id, n]));
  assert.deepEqual([k.n.text, k.t.text, k.l.url, k.a.href, k.r.feeds, k.c.size, k.sc.cols], ['', '今天也要加油', 'https://', 'https://myaccount.google.com/', 'https://hnrss.org/frontpage', 64, 4]);
  assert.equal('links' in k.sc, false);
  assert.equal(JSON.stringify(s).includes('我的便签'), true);
});
test('shareLayout：保留网站时去掉网址里的密钥参数和账号密码；可以不带 CSS', () => {
  const out = B.shareLayout(shareState(), { defaults: shareDefaults, keepLinks: true, keepCss: false });
  const k = Object.fromEntries(out.root.kids.map(n => [n.id, n]));
  assert.equal(k.sc.links[0].url, 'https://mail.example/inbox?tab=1');
  assert.equal(k.l.url, 'https://intranet.example/');
  assert.equal(k.s.custom, 'https://s.example/?q=%s');
  assert.equal(k.a.href, 'https://me.example/');
  assert.equal(out.removed.links, 0); assert.equal(out.removed.secrets, 4);
  assert.equal(out.removed.css, true); assert.equal(out.page.css, '');
  assert.equal(out.kept.links, true); assert.equal(out.kept.css, 0);
  assert.equal(k.r.feeds, 'https://hnrss.org/frontpage', '订阅地址不算网站，照样去掉');
});
test('shareLayout：标题、数据卡、自定义卡片、世界时钟、智能收藏也去掉；没登记的字段默认去掉', () => {
  const root = { id: 'root', type: 'box', kids: [
    { id: 'd', type: 'data', url: 'https://intranet.example/salary.json', as: 'json', spec: '{"view":{"text":"工资"}}' },
    { id: 'w', type: 'widget', spec: '{"view":{"text":"复查"}}' }, { id: 'n', type: 'note', title: '离职计划', text: '', rows: 6 },
    { id: 't', type: 'todo', title: '给张三的礼物', items: [] }, { id: 'z', type: 'worldclock', zones: '女友 = Asia/Tokyo', look: 'row' },
    { id: 's', type: 'shortcuts', source: 'smart', title: '客户', smartHosts: 'client-a.example', smartTags: '求职', cols: 4 },
    { id: 'x', type: 'weather', city: '杭州', geo: { lat: 30.25, lon: 120.17, name: '杭州' } },
    { id: 'q', type: 'clock', size: 64, face: 'lcd', newSetting: '以后新加的、忘了登记的内容', colors: { fg: '#fff' } },
    { id: 'b', type: 'box', name: '工作区', kids: [] } ] };
  const safe = { data: ['as'], note: ['rows'], worldclock: ['look'], shortcuts: ['source', 'cols'], clock: ['size', 'face'] };
  const out = B.shareLayout({ page: {}, root }, { defaults: { note: { title: '便签' }, worldclock: { zones: 'London = Europe/London' }, widget: { spec: '{}' } }, safe });
  const json = JSON.stringify(out.root);
  for (const s of ['intranet', '工资', '复查', '离职', '张三', '女友', 'client-a', '求职', '客户', '杭州', '30.25', '忘了登记']) assert.ok(!json.includes(s), s);
  const k = Object.fromEntries(out.root.kids.map(n => [n.id, n]));
  assert.deepEqual([k.n.title, k.z.zones, k.s.cols, k.s.source, k.d.as, k.q.size, k.q.face, k.q.colors.fg], ['便签', 'London = Europe/London', 4, 'smart', 'json', 64, 'lcd', '#fff'], '样式和固定选项留着');
  assert.deepEqual(out.kept.names, ['工作区']);
  assert.ok(out.removed.content >= 4 && out.removed.feeds === 1 && out.removed.place === 2 && out.removed.links === 1, JSON.stringify(out.removed));
});
test('stripSecrets：只动 http(s) 网址，不认识的参数留着', () => {
  assert.deepEqual(B.stripSecrets('https://a.example/?q=1&Token=2&sig=3'), ['https://a.example/?q=1', 2]);
  assert.deepEqual(B.stripSecrets('https://a.example/x'), ['https://a.example/x', 0]);
  assert.deepEqual(B.stripSecrets('javascript:alert(1)'), ['javascript:alert(1)', 0]);
  assert.deepEqual(B.stripSecrets(5), [5, 0]);
});

/* ---------- 导入前的改动预览（HB-036） ---------- */
const cur36 = () => ({
  page: { mode: 'light', accent: '#111111', title: '我的', css: '' },
  root: { id: 'root', type: 'box', kids: [{ id: 'n1', type: 'note', text: '买菜' }, { id: 'n2', type: 'note', text: '' }, { id: 'c', type: 'clock' },
    { id: 'sc', type: 'shortcuts', links: [{ title: 'A', url: 'https://a.example/' }] }, { id: 'b', type: 'box', kids: [{ id: 'w', type: 'weather', city: '杭州' }] }] },
  bgImage: 'data:image/png;base64,AA', avatarImage: '', myTpl: [{ id: 't' }], myThemes: [],
  spaces: { v: 1, active: 'default', list: [{ id: 'default', name: '' }, { id: 'w', name: '工作' }, { id: 'old', name: '旧', archived: true }], data: {} },
  shelf: { v: 1, sessions: [{ id: 's' }], later: [] },
});
test('importDiff：什么都不变时 same', () => {
  const c = cur36();
  const d = B.importDiff(c, { ...c });
  assert.equal(d.same, true);
  assert.deepEqual(d.modules.added, {}); assert.deepEqual(d.modules.removed, {});
  assert.deepEqual(d.lost, { content: 0, links: 0, place: 0, avatar: 0, feeds: 0 });
  assert.deepEqual([d.look, d.title, d.spaces, d.myTpl, d.myThemes, d.shelf, d.images], [[], false, null, null, null, null, { bg: 'same', avatar: 'same' }]);
  assert.equal(B.importDiff(c, { page: c.page, root: c.root }).same, true, '没写的项（undefined）算不变');
});
test('importDiff：模块增减、会丢的个人内容、外观、标题、空间、图片、模板、主题、继续工作', () => {
  const c = cur36();
  const next = {
    page: { mode: 'dark', accent: '#111111', title: '别人的', css: '.x{}' },
    root: { id: 'root', type: 'box', kids: [{ id: 'x', type: 'note', text: '买菜' }, { id: 'y', type: 'rss', feeds: 'https://f.example/' }, { id: 'z', type: 'rss' }] },
    bgImage: '', avatarImage: 'data:image/png;base64,BB', myTpl: [], myThemes: [{ id: 'u-1' }, { id: 'u-2' }],
    spaces: { v: 1, active: 'default', list: [{ id: 'default', name: '' }, { id: 'r', name: '研究' }], data: {} },
    shelf: { v: 1, sessions: [], later: [{ id: 'l' }, { id: 'l2' }] },
  };
  const d = B.importDiff(c, next);
  assert.equal(d.same, false);
  assert.deepEqual(d.modules, { before: 5, after: 3, added: { rss: 2 }, removed: { note: 1, clock: 1, shortcuts: 1, weather: 1 } });
  assert.deepEqual(d.lost, { content: 0, links: 1, place: 1, avatar: 0, feeds: 0 }, '同样的便签内容不算丢');
  assert.deepEqual(d.look.sort(), ['css', 'mode']);
  assert.equal(d.title, true);
  assert.deepEqual(d.spaces, { before: 2, after: 2, removed: [{ id: 'w', name: '工作' }], added: [{ id: 'r', name: '研究' }] }, '归档的空间不算');
  assert.deepEqual(d.images, { bg: 'remove', avatar: 'add' });
  assert.deepEqual(d.myTpl, { before: 1, after: 0 }); assert.deepEqual(d.myThemes, { before: 0, after: 2 });
  assert.deepEqual(d.shelf, { sessions: [1, 0], later: [0, 2] });
});
test('importDiff：便签内容被换掉算丢；图片换成别的是 replace；空间一样时 null', () => {
  const c = cur36();
  const root = JSON.parse(JSON.stringify(c.root)); root.kids[0].text = '别的';
  const d = B.importDiff(c, { ...c, root, bgImage: 'data:image/png;base64,CC', spaces: JSON.parse(JSON.stringify(c.spaces)) });
  assert.equal(d.lost.content, 1);
  assert.equal(d.images.bg, 'replace');
  assert.equal(d.spaces, null);
  assert.equal(d.same, false);
});
test('importDiff：只改了模块设置、或模板内容一样但不是同一个数组', () => {
  const c = cur36();
  const root = JSON.parse(JSON.stringify(c.root)); root.kids[2].format = '24h';
  const d = B.importDiff(c, { ...c, root });
  assert.equal(d.same, false, '模块设置改了也不算一样');
  assert.deepEqual(d.modules.added, {}); assert.deepEqual(d.modules.removed, {});
  const e = B.importDiff(c, { ...c, myTpl: JSON.parse(JSON.stringify(c.myTpl)), myThemes: [], shelf: JSON.parse(JSON.stringify(c.shelf)) });
  assert.deepEqual([e.myTpl, e.myThemes, e.shelf, e.same], [null, null, null, true], '内容一样就不算改');
});

/* ---------- 命名的版本、按空间保留（HB-041） ---------- */
const sp = (at, reason, body, space, name) => ({ ...snap(at, reason, body), ...(space ? { space } : {}), ...(name !== undefined ? { name } : {}) });
test('命名的版本：名字清理；内容相同也存；不被自动的挤掉；满了返回 null', () => {
  let l = B.addSnapshot([], sp(1, 'preset', 'a'), { now: 1 });
  l = B.addSnapshot(l, sp(2, 'named', 'a', undefined, '  发布 \n 之前  '), { now: 2 });
  assert.equal(l.length, 2, '和最新一份内容相同也存');
  assert.equal(l[1].name, '发布 之前');
  for (let i = 0; i < 15; i++) l = B.addSnapshot(l, sp(10 + i, 'preset', 'x' + i), { now: 10 + i, max: 10 });
  assert.ok(l.some(s => s.name === '发布 之前'), '自动的再多也挤不掉命名的');
  assert.equal(l.filter(s => !s.name).length, 10);
  assert.equal(B.addSnapshot(l, sp(99, 'named', 'z', undefined, '   '), { now: 99 }), null, '名字是空的');
  let n = [];
  for (let i = 0; i < 3; i++) n = B.addSnapshot(n, sp(i, 'named', 'n' + i, undefined, 'v' + i), { now: i, namedMax: 3 });
  assert.equal(B.namedCount(n), 3);
  assert.equal(B.addSnapshot(n, sp(9, 'named', 'n9', undefined, 'v9'), { now: 9, namedMax: 3 }), null, '命名的满了');
  assert.equal(B.addSnapshot(n, sp(9, 'preset', 'n9'), { now: 9, namedMax: 3 }).length, 4, '满了也能存自动的');
  assert.equal(B.cleanSnapName('x'.repeat(100)).length, B.SNAP_NAME_MAX);
  // 自动的只和自动的比：最新一份是内容相同的命名版本时照常存
  let k = B.addSnapshot([], sp(1, 'named', 'same', undefined, 'n'), { now: 1 });
  assert.equal(B.addSnapshot(k, sp(2, 'restore', 'same'), { now: 2 }).length, 2);
});
test('自动的按空间各留 max 份，合起来最多 total 份；去重和「打开时」间隔也按空间算', () => {
  let l = [];
  for (let i = 0; i < 12; i++) l = B.addSnapshot(l, sp(i, 'preset', 'a' + i, 'A'), { now: i, max: 10 });
  for (let i = 0; i < 3; i++) l = B.addSnapshot(l, sp(100 + i, 'preset', 'b' + i, 'B'), { now: 100 + i, max: 10 });
  assert.equal(l.filter(s => s.space === 'A').length, 10, 'A 留 10 份');
  assert.equal(l.filter(s => s.space === 'B').length, 3, 'B 的不会把 A 的挤掉，A 的也不会把 B 的挤掉');
  assert.deepEqual(l.filter(s => s.space === 'A').map(s => s.at), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  let t = [];
  for (let i = 0; i < 8; i++) t = B.addSnapshot(t, sp(i, 'preset', 'c' + i, 'S' + (i % 4)), { now: i, max: 10, total: 5 });
  assert.equal(t.length, 5, '合起来最多 total 份'); assert.deepEqual(t.map(s => s.at), [3, 4, 5, 6, 7]);
  // 去重看同一个空间的最新一份
  let d = B.addSnapshot([], sp(1, 'preset', 'same', 'A'), { now: 1 });
  d = B.addSnapshot(d, sp(2, 'preset', 'other', 'B'), { now: 2 });
  assert.equal(B.addSnapshot(d, sp(3, 'preset', 'same', 'A'), { now: 3 }), null, 'A 最新一份内容相同');
  assert.equal(B.addSnapshot(d, sp(3, 'preset', 'same', 'B'), { now: 3 }).length, 3, 'B 的最新一份不同');
  // 「打开时」间隔按空间
  let o = B.addSnapshot([], sp(0, 'open', 'a', 'A'), { now: 0, gap: 100 });
  assert.equal(B.addSnapshot(o, sp(5, 'open', 'b', 'B'), { now: 5, gap: 100 }).length, 2, '别的空间刚存过不影响');
  assert.equal(B.addSnapshot(o, sp(5, 'open', 'b', 'A'), { now: 5, gap: 100 }), null);
});
test('at 当作 id：同一毫秒存两份也不重复；改名、删除、按空间列出', () => {
  let l = B.addSnapshot([], sp(5, 'preset', 'a'), { now: 5 });
  l = B.addSnapshot(l, sp(5, 'named', 'b', undefined, 'n'), { now: 5 });
  assert.deepEqual(l.map(s => s.at), [5, 6]);
  assert.equal(B.renameSnapshot(l, 6, '  新名字 ')[1].name, '新名字');
  assert.equal(B.renameSnapshot(l, 6, '   '), null, '空名字');
  assert.equal(B.renameSnapshot(l, 5, 'x'), null, '自动的不能改名');
  assert.equal(B.renameSnapshot(l, 7, 'x'), null, '找不到');
  assert.deepEqual(B.deleteSnapshot(l, 5).map(s => s.at), [6]);
  assert.equal(B.deleteSnapshot(l, 99), null);
  const m = [sp(1, 'preset', 'a', 'A'), sp(2, 'named', 'b', 'A', 'n1'), sp(3, 'preset', 'c'), sp(4, 'named', 'd', 'A', 'n2'), sp(5, 'preset', 'e', 'A'), { bad: 1 }];
  const f = B.snapshotsFor(m, 'A');
  assert.deepEqual([f.named.map(s => s.at), f.auto.map(s => s.at)], [[4, 2], [5, 1]], '新的在前');
  assert.deepEqual(B.snapshotsFor(m, 'default').auto.map(s => s.at), [3], '没有 space 的算默认空间');
  assert.equal(B.isSnapshot({ ...sp(1, 'named', 'a'), name: 5 }), false, '名字不是字符串');
  // 已删除空间的版本：不自动删，在默认空间里另外列出来
  const g = [sp(1, 'named', 'a', 'gone', 'x'), sp(2, 'named', 'b', 'A', 'y'), sp(3, 'preset', 'c', 'gone'), sp(4, 'preset', 'd')];
  assert.deepEqual(B.snapshotsFor(g, 'default', ['A']).orphan.map(s => s.at), [3, 1]);
  assert.deepEqual(B.snapshotsFor(g, 'A', ['A']).orphan, [], '只在默认空间里列');
  assert.deepEqual(B.snapshotsFor(g, 'default').orphan, [], '不给 live 时不列');
  assert.equal(B.addSnapshot(g, sp(5, 'preset', 'e', 'A'), { now: 5 }).length, 5, '存新的时不删');
});
