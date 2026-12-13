/* 官方主页配方（HB-037）：数据完整、离线可用、示例内容不含个人数据、文字都有英文、「保留我的内容」搬得对 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../../extension/core/recipes.js');
const T = require('../../extension/core/theme.js');
const Tpl = require('../../extension/core/template.js');
const B = require('../../extension/core/backup.js');
const app = readFileSync(new URL('../../extension/app.js', import.meta.url), 'utf8');
const TYPES = [...app.matchAll(/^ {2}([a-z]+): (?:defMod\('[a-z]+', )?\{\n {4}name: i18n\(/gm)].map(m => m[1]);
const EN = (() => { const w = {}; new Function('window', readFileSync(new URL('../../extension/i18n-en.js', import.meta.url), 'utf8'))(w); return w.HB_EN || {}; })();

test('四套官方配方：研究、开发、工作、极简，id 不重复，主题都是内置主题', () => {
  assert.deepEqual(R.LIST.map(r => r.id), ['research', 'dev', 'work', 'minimal']);
  for (const r of R.LIST) assert.ok(T.BUILTIN.some(t => t.id === r.theme), r.id + ' 的主题 ' + r.theme);
  assert.ok(TYPES.length > 15, '从 app.js 读到模块类型：' + TYPES.length);
  for (const t of ['clock', 'text', 'rss', 'search', 'note']) assert.ok(TYPES.includes(t), '读到 ' + t + '（注册表里的模块也要读到，HB-043）');
});
test('配方都能当布局模板检查通过：模块都认识、不要权限、不读网络、没有 CSS', () => {
  for (const r of R.LIST) {
    const b = R.build(r.id);
    const root = { type: 'box', role: 'root', kids: [{ type: 'box', role: 'main', kids: b.kids.map(([type, p]) => ({ type, ...p })) }] };
    const x = Tpl.inspect(Tpl.build('layout', { page: {}, root }, { name: r.name }), { types: TYPES, appVersion: '2.2.9' });
    assert.equal(x.ok, true, r.id + '：' + JSON.stringify(x));
    assert.deepEqual([x.unknown, x.permissions, x.hosts, x.hasCss], [[], [], [], false], r.id);
  }
});
test('示例内容不含个人数据：网址都是公开网站的首页，没有参数、账号、私有地址', () => {
  for (const r of R.LIST) for (const [, p] of R.build(r.id).kids) for (const l of p.links || []) {
    const u = new URL(l.url);
    assert.equal(u.protocol, 'https:', l.url);
    assert.ok(!u.search && !u.hash && !u.username && /^\/?$/.test(u.pathname), '只用首页：' + l.url);
    assert.ok(!/localhost|\.local$|^\d|intranet|corp/.test(u.hostname), l.url);
    assert.equal(B.stripSecrets(l.url)[1], 0, l.url);
  }
  const all = JSON.stringify(R.LIST);
  assert.ok(!/@|token|password|\/Users\//i.test(all), '没有邮箱、令牌、本机路径');
});
test('配方里的中文都有英文', () => {
  const miss = [];
  for (const r of R.LIST) {
    const ss = [r.name, r.desc];
    for (const [, p] of r.main) { for (const k of ['text', 'title', 'zones']) if (typeof p[k] === 'string') ss.push(p[k]); ss.push(...(p.items || [])); }
    for (const s of ss) if (/[一-鿿]/.test(s) && !EN[s]) miss.push(s);
  }
  assert.deepEqual(miss, []);
});
test('build：翻译文字、待办加 id、倒计时按套用那天算、每次都是新的对象', () => {
  const now = Date.parse('2026-12-13T12:00:00');
  const b = R.build('research', { tr: (s) => EN[s] || s, now });
  const get = (t) => b.kids.find(k => k[0] === t)[1];
  assert.equal(get('todo').title, 'Reading list');
  assert.deepEqual(get('todo').items[0], { id: 'rc-research-5-0', text: 'Finish chapter 3', done: false });
  assert.equal(get('countdown').date, '2027-01-12'); assert.ok(!('days' in get('countdown')));
  assert.equal(get('shelf').show, 'later', '只用稍后读，不需要标签页权限');
  get('todo').items.push({}); assert.equal(R.build('research').kids.find(k => k[0] === 'todo')[1].items.length, 3, '改返回值不影响配方');
  assert.equal(R.build('nope'), null);
});
test('carry：自己的内容按类型、从上到下搬进配方；和默认值一样的不算；放不下的数出来', () => {
  const fields = { note: ['text'], todo: ['items'], shortcuts: ['source', 'links', 'folder', 'groups'], weather: ['city'] };
  const defs = { shortcuts: { source: 'list', links: [{ title: 'YouTube', url: 'https://www.youtube.com/' }] }, note: { text: '' } };
  const kids = [{ id: 'a', type: 'note', text: '示例' }, { id: 'b', type: 'box', kids: [{ id: 'c', type: 'todo', items: [{ id: 'x', text: '示例' }] }] }, { id: 'd', type: 'shortcuts', source: 'list', links: [{ title: 'arXiv', url: 'https://arxiv.org/' }] }, { id: 'e', type: 'note', text: '示例 2' }];
  const cur = { id: 'main', type: 'box', kids: [
    { type: 'note', text: '我的第一条' }, { type: 'note', text: '' }, { type: 'note', text: '我的第二条' }, { type: 'note', text: '我的第三条' },
    { type: 'todo', items: [{ id: 'm', text: '买菜' }] }, { type: 'shortcuts', source: 'list', links: [{ title: 'YouTube', url: 'https://www.youtube.com/' }] }, { type: 'weather', city: '杭州' }] };
  const r = R.carry(kids, cur, fields, defs);
  assert.deepEqual(r.kids.map(k => k.text || ''), ['我的第一条', '', '', '我的第二条']);
  assert.equal(r.kids[1].kids[0].items[0].text, '买菜', '嵌套的模块也搬');
  assert.equal(r.kids[2].links[0].title, 'arXiv', '没改过的默认网站不覆盖配方的示例网站');
  assert.equal(r.carried, 3);
  assert.equal(r.left, 2, '第三条便签和天气城市没有地方放');
  assert.equal(kids[0].text, '示例', '不改传进来的');
  const s = R.carry(kids, { type: 'box', kids: [{ type: 'shortcuts', source: 'folder', folder: '12', links: [] }] }, fields, defs);
  assert.deepEqual([s.kids[2].source, s.kids[2].folder], ['folder', '12'], '书签文件夹做的网站连来源一起搬');
});
