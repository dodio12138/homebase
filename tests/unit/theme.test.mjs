// core/theme.js 的单元测试（HB-008）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../../extension/core/theme.js');

/* 和 app.js 的 DEFAULT_PAGE 一样的视觉默认值，外加几个非主题字段 */
const DEF = { mode: 'tint', tint: '#199da9', accent: '#199da9', colors: {}, font: 'system', radius: 14, glass: false,
  bgType: 'theme', bgColor: '#e9e4da', bgColor2: '#c9d6ff', bgAngle: 135, dim: 0, blur: 0, css: '', lang: 'auto', title: '新标签页' };
const USER = { ...DEF, mode: 'dark', accent: '#ff0000', font: 'mono', radius: 3, colors: { '--fg': '#eeeeee' },
  css: '.x{color:red}', lang: 'en', title: '我的主页', linkTarget: 'same', iconSrc: 'local', narrow: 800, hideFab: true, v23: true, sync: false };
const byId = (id) => T.BUILTIN.find(t => t.id === id);
const CV = ['--fg', '--muted', '--card', '--line', '--hover', '--tile'];

test('内置主题都能通过校验，校验结果和原样一致，id 不重复', () => {
  assert.ok(T.BUILTIN.length >= 3);
  assert.equal(new Set(T.BUILTIN.map(t => t.id)).size, T.BUILTIN.length);
  for (const t of T.BUILTIN) {
    const r = T.validate(t, { cssVars: CV });
    assert.ok(r.ok, t.id + ' ' + r.errors.join('；'));
    assert.deepEqual(r.errors, [], t.id);
    assert.deepEqual(r.theme, t, t.id);
  }
  // 至少一个深色主题（暗色可阅读由场景测试 theme-contrast 检查）
  assert.ok(T.BUILTIN.some(t => t.tokens.mode === 'dark'));
});

test('apply：只换视觉字段，其他字段（自定义 CSS、语言、标题、链接方式等）原样保留；不修改传入的 page', () => {
  const before = JSON.stringify(USER);
  const out = T.apply(USER, byId('paper'), DEF);
  assert.equal(JSON.stringify(USER), before, '传入的 page 被改了');
  for (const k of Object.keys(USER)) if (!T.THEME_KEYS.includes(k)) assert.deepEqual(out[k], USER[k], k);
  assert.equal(out.mode, 'tint'); assert.equal(out.font, 'serif'); assert.equal(out.radius, 4); assert.equal(out.accent, '#9c4a1f');
});

test('apply：主题没写的视觉字段用默认值，不留下上一个主题的设置', () => {
  const glass = T.apply(DEF, byId('glass'), DEF);
  assert.equal(glass.glass, true); assert.equal(glass.bgType, 'gradient');
  const night = T.apply(glass, byId('night'), DEF);
  assert.equal(night.glass, false); assert.equal(night.bgType, 'theme');
  assert.equal(night.bgColor, DEF.bgColor); assert.equal(night.bgColor2, DEF.bgColor2);
  const t = T.apply(USER, { kind: 'theme', v: 1, tokens: { accent: '#00ff00' } }, DEF);
  assert.deepEqual(t.colors, {}); assert.equal(t.mode, 'tint'); assert.equal(t.font, 'system'); assert.equal(t.accent, '#00ff00');
});

test('apply：先 A 再 B，和直接 B 结果一样；同一主题套两次不变', () => {
  for (const a of T.BUILTIN) for (const b of T.BUILTIN) {
    assert.deepEqual(T.apply(T.apply(USER, a, DEF), b, DEF), T.apply(USER, b, DEF), `${a.id} → ${b.id}`);
  }
  const once = T.apply(USER, byId('night'), DEF);
  assert.deepEqual(T.apply(once, byId('night'), DEF), once);
});

test('apply：背景图片。主题不带图片；保留背景时背景字段都不动', () => {
  const img = { ...USER, bgType: 'image', dim: 30, blur: 5 };
  // 默认：换成主题的背景
  assert.equal(T.apply(img, byId('night'), DEF).bgType, 'theme');
  // 选了保留背景
  const kept = T.apply(img, byId('glass'), DEF, { keepBackground: true });
  for (const k of T.BG_KEYS) assert.deepEqual(kept[k], img[k], k);
  assert.equal(kept.glass, true);
  // 主题文件写了 image，但这里没在用图片：不能换出一个没有图片的「图片背景」
  const bad = T.apply(DEF, { kind: 'theme', v: 1, tokens: { bgType: 'image' } }, DEF);
  assert.equal(bad.bgType, 'theme');
});

test('matches：当前主题判断（没写的字段按默认值比较，空颜色不算差别）', () => {
  for (const t of T.BUILTIN) {
    const p = T.apply(USER, t, DEF);
    assert.ok(T.matches(p, t, DEF), t.id);
    for (const o of T.BUILTIN) if (o !== t) assert.ok(!T.matches(p, o, DEF), `${t.id} 被当成了 ${o.id}`);
  }
  assert.ok(T.matches({ ...T.apply(DEF, byId('default'), DEF), colors: { '--fg': '' } }, byId('default'), DEF));
  assert.ok(!T.matches({ ...T.apply(DEF, byId('default'), DEF), colors: { '--fg': '#111111' } }, byId('default'), DEF));
  // 默认配置本身就是「默认」主题
  assert.ok(T.matches(DEF, byId('default'), DEF));
  const img = { ...T.apply(DEF, byId('paper'), DEF), bgType: 'image' };
  assert.ok(!T.matches(img, byId('paper'), DEF));
  assert.ok(T.matches(img, byId('paper'), DEF, { keepBackground: true }));
});

test('validate：拒绝不是主题的东西', () => {
  for (const x of [null, 1, 'theme', [], {}, { kind: 'layout', v: 1, tokens: { mode: 'dark' } }, { kind: 'theme', v: 2, tokens: { mode: 'dark' } },
    { kind: 'theme', v: 1 }, { kind: 'theme', v: 1, tokens: [] }, { kind: 'theme', v: 1, tokens: {} }, { kind: 'theme', v: 1, tokens: { evil: 1 } }]) {
    const r = T.validate(x);
    assert.equal(r.ok, false, JSON.stringify(x)); assert.equal(r.theme, null); assert.ok(r.errors.length);
  }
});

test('validate：不合格的字段丢掉并说明原因，其余照用；数值夹到范围内', () => {
  const r = T.validate({ kind: 'theme', v: 1, id: 'Bad ID!', name: '  ' + 'x'.repeat(100), tokens: {
    mode: 'neon', accent: '#123456', font: 'comic', radius: 999, dim: -5, glass: 'yes', bgAngle: Infinity, foo: 1, bgType: 'gradient',
  } }, { cssVars: CV });
  assert.ok(r.ok);
  assert.deepEqual(r.theme.tokens, { accent: '#123456', radius: 28, dim: 0, bgType: 'gradient' });
  assert.equal(r.theme.id, undefined); assert.equal(r.theme.name.length, 60);
  assert.equal(r.errors.length, 5, r.errors.join('；'));
});

test('validate：颜色只接受安全写法，不能借颜色注入 CSS', () => {
  const ok = ['#fff', '#FFFA', '#a1b2c3', '#a1b2c3d4', 'rgb(1, 2, 3)', 'rgba(1,2,3,.5)', 'rgb(1 2 3 / 50%)', 'hsl(120deg 50% 50%)', 'hsla(120, 50%, 50%, 0.3)', 'transparent', ' #abc '];
  const bad = ['red;}body{display:none', 'url(https://x.example/a.png)', 'var(--fg)', 'expression(alert(1))', '#ggg', '#12345', 'rgb(1,2,3);color:red',
    'rgb(1,2,3)}', '', 'javascript:alert(1)', 'rgb()', 'rgb(1,2)', 'red', 1, null, 'x'.repeat(200)];
  for (const c of ok) assert.ok(T.isColor(c), 'should accept ' + c);
  for (const c of bad) assert.ok(!T.isColor(c), 'should reject ' + String(c).slice(0, 40));
  const r = T.validate({ kind: 'theme', v: 1, tokens: { accent: 'red;}body{display:none', colors: {
    '--fg': '#111111', '--card': 'url(x)', '--evil': '#000', 'color': '#000', '--line': '', '--muted': 'rgb(1,2,3)',
  } } }, { cssVars: CV });
  assert.ok(r.ok);
  assert.deepEqual(r.theme.tokens, { colors: { '--fg': '#111111', '--muted': 'rgb(1,2,3)' } });
  assert.equal(r.errors.length, 4, r.errors.join('；'));
});

test('模块自己的颜色：数一数、清除（不递归，深的树不会栈溢出）', () => {
  const tree = { id: 'root', kids: [
    { id: 'a', type: 'note', colors: { '--fg': '#111' } },
    { id: 'b', type: 'box', colors: { '--card': '' }, kids: [{ id: 'c', type: 'clock', colors: { '--clock-fg': '#222' } }, { id: 'd', type: 'text' }] },
  ] };
  assert.equal(T.moduleColorCount(tree), 2);
  assert.equal(T.clearModuleColors(tree), 2);
  assert.equal(T.moduleColorCount(tree), 0);
  assert.deepEqual(tree.kids[0].colors, {});
  let deep = { id: 'leaf', colors: { '--fg': '#000' } };
  for (let i = 0; i < 20000; i++) deep = { id: 'n' + i, kids: [deep] };
  assert.equal(T.moduleColorCount(deep), 1);
  assert.equal(T.moduleColorCount(null), 0);
});

test('toFile：导出的主题能通过校验，不带背景图片和非主题字段', () => {
  const f = T.toFile({ ...USER, bgType: 'image', dim: 40 }, { id: 'mine', name: '我的' });
  assert.equal(f.tokens.bgType, 'theme'); assert.equal(f.tokens.dim, undefined);
  for (const k of Object.keys(f.tokens)) assert.ok(T.THEME_KEYS.includes(k), k);
  assert.ok(!('css' in f.tokens) && !('title' in f.tokens));
  const r = T.validate(JSON.parse(JSON.stringify(f)), { fonts: ['system', 'mono'] });
  assert.ok(r.ok); assert.deepEqual(r.errors, []);
  assert.ok(T.matches(T.apply(DEF, r.theme, DEF), r.theme, DEF));
});

test('官方主题（HB-009）：至少有经典、毛玻璃、瑞士网格、终端，每个都有说明', () => {
  for (const id of ['classic', 'glass', 'swiss', 'terminal']) assert.ok(byId(id), '缺少 ' + id);
  for (const t of T.BUILTIN) assert.ok(typeof t.desc === 'string' && t.desc.length > 4, t.id + ' 没有说明');
  // 互相不同：任何两个主题套用后的视觉字段都不一样
  const looks = T.BUILTIN.map(t => JSON.stringify(T.extract(T.apply(DEF, t, DEF))));
  assert.equal(new Set(looks).size, looks.length);
});

test('validate：主题色、强调色、背景色只接受 #rrggbb（页面取色器和主题色计算只认这种）；说明最多 200 字', () => {
  const r = T.validate({ kind: 'theme', v: 1, desc: 'd'.repeat(300), tokens: { tint: 'rgb(1,2,3)', accent: '#ABCDEF', bgColor: '#abc', bgColor2: 'transparent', colors: { '--fg': 'rgb(1,2,3)' } } });
  assert.ok(r.ok);
  assert.deepEqual(r.theme.tokens, { accent: '#abcdef', colors: { '--fg': 'rgb(1,2,3)' } });
  assert.equal(r.errors.length, 3, r.errors.join('；'));
  assert.equal(r.theme.desc.length, 200);
});

/* ---------- 主题库（HB-016） ---------- */
test('classify：分清主题文件、更新版本的主题、完整备份、单个模块和别的文件', () => {
  const cases = [
    [{ kind: 'theme', v: 1, tokens: {} }, 'theme'], [{ kind: 'theme', tokens: {} }, 'theme'], [{ kind: 'theme', v: 2, tokens: {} }, 'too-new'],
    [{ app: 'Homebase', kind: 'backup', root: {} }, 'backup'], [{ v: 4, root: { type: 'box' } }, 'backup'], [{ page: {}, blocks: [] }, 'backup'],
    [{ kind: 'module', node: {} }, 'module'], [null, 'other'], [[1], 'other'], ['theme', 'other'], [{ tokens: {} }, 'other'],
  ];
  for (const [d, k] of cases) assert.equal(T.classify(d), k, JSON.stringify(d));
});

test('libraryEntry：起新的 u- id（不用文件里的 id，不和已有的重复），名字截到 60 字，带保存时间，不改输入', () => {
  const t = T.validate({ kind: 'theme', v: 1, id: 'night', name: '别人的主题', desc: '说明', tokens: { mode: 'dark' } }).theme;
  const before = JSON.stringify(t);
  const taken = new Set();
  const e = T.libraryEntry(t, { name: 'x'.repeat(80), at: 5, taken });
  assert.match(e.id, /^u-[a-z0-9]+$/); assert.equal(e.name.length, 60); assert.equal(e.at, 5); assert.equal(e.desc, '说明');
  assert.deepEqual(e.tokens, { mode: 'dark' }); assert.equal(JSON.stringify(t), before);
  e.tokens.mode = 'light'; assert.equal(t.tokens.mode, 'dark');
  taken.add(e.id);
  assert.notEqual(T.libraryEntry({ ...t, id: e.id }, { taken }).id, e.id, '重复的 id 要换新');
  assert.equal(T.libraryEntry({ ...t, id: 'u-keep1' }, { taken }).id, 'u-keep1', '没重复的 u- id 保留');
  assert.ok(T.validate(T.entryFile(e)).ok, '存下的项本身是合格的主题文件');
});

test('cleanLibrary：重新校验每一项，坏的丢掉、不合格的字段去掉、重复 id 换新、内置主题的 id 不能用、最多 MAX_LIB 个', () => {
  const ok = (id, extra = {}) => ({ kind: 'theme', v: 1, id, name: '主题' + id, tokens: { mode: 'dark', accent: '#2fa8b5' }, at: 1, ...extra });
  const L = T.cleanLibrary([ok('u-a'), ok('u-a'), ok('night'), null, { kind: 'theme', v: 1, tokens: { css: 'x' } }, ok('u-b', { tokens: { mode: 'dark', colors: { '--fg': 'url(x)' } } })], { cssVars: CV });
  assert.equal(L.length, 4);
  assert.equal(new Set(L.map(x => x.id)).size, 4);
  assert.ok(L.every(x => /^u-/.test(x.id)), '内置主题的 id（night）不能用');
  assert.equal(L[0].id, 'u-a');
  assert.deepEqual(L[3].tokens, { mode: 'dark', colors: {} }, '危险的颜色去掉');
  assert.equal(T.cleanLibrary(Array(T.MAX_LIB + 9).fill(ok('u-z'))).length, T.MAX_LIB);
  for (const x of [undefined, null, 'x', {}]) assert.deepEqual(T.cleanLibrary(x), []);
  assert.equal(T.cleanLibrary([{ kind: 'theme', v: 1, tokens: { mode: 'dark' } }])[0].name, 'Theme', '没名字的给一个');
});

test('entryFile：导出时去掉只在这台电脑上有意义的 at，其他不变', () => {
  const e = { kind: 'theme', v: 1, id: 'u-a', name: 'n', tokens: { mode: 'dark' }, at: 9 };
  assert.deepEqual(T.entryFile(e), { kind: 'theme', v: 1, id: 'u-a', name: 'n', tokens: { mode: 'dark' } });
  assert.equal(e.at, 9);
});

/* ---------- 日夜主题规则（HB-023） ---------- */
test('cleanRule：默认关闭；不合格的字段换成默认值；我的主题存副本并校验', () => {
  assert.deepEqual(T.cleanRule(undefined), T.RULE_DEF);
  assert.equal(T.RULE_DEF.on, false, '规则默认关闭');
  const r = T.cleanRule({ on: 'yes', by: 'moon', dayAt: '25:00', nightAt: '7:5', day: 'nope', night: 'terminal', last: 'noon' });
  assert.deepEqual([r.on, r.by, r.dayAt, r.nightAt, r.day, r.night, r.last], [false, 'system', '07:00', '19:00', 'default', 'terminal', '']);
  const mine = T.cleanRule({ on: true, day: { id: 'u-abc', name: '我的', tokens: { accent: '#112233', font: 'nofont', evil: 1 } } }, { fonts: ['system'] });
  assert.deepEqual(mine.day, { id: 'u-abc', name: '我的', tokens: { accent: '#112233' } }, '不合格的字段丢掉');
  assert.equal(T.cleanRule({ day: { tokens: { evil: 1 } } }).day, 'default', '一个能用的字段都没有时换成默认');
  const raw = { on: true, by: 'time', dayAt: '06:30', nightAt: '20:15', day: 'paper', night: 'night', last: 'night' };
  assert.deepEqual(T.cleanRule(T.cleanRule(raw)), T.cleanRule(raw), '幂等');
});
test('slotAt：按时间（含跨午夜、两个时间一样）和跟随系统', () => {
  const at = (h, m) => new Date(2026, 5, 1, h, m);
  const r = T.cleanRule({ by: 'time', dayAt: '07:00', nightAt: '19:00' });
  assert.deepEqual([at(6, 59), at(7, 0), at(18, 59), at(19, 0), at(0, 0)].map(now => T.slotAt(r, { now })), ['night', 'day', 'day', 'night', 'night']);
  const w = T.cleanRule({ by: 'time', dayAt: '22:00', nightAt: '06:00' }); // 夜班：白天从 22 点到 6 点
  assert.deepEqual([at(23, 0), at(3, 0), at(6, 0), at(12, 0)].map(now => T.slotAt(w, { now })), ['day', 'day', 'night', 'night']);
  assert.equal(T.slotAt(T.cleanRule({ by: 'time', dayAt: '08:00', nightAt: '08:00' }), { now: at(2, 0) }), 'day');
  const s = T.cleanRule({ by: 'system' });
  assert.deepEqual([T.slotAt(s, { dark: true, now: at(12, 0) }), T.slotAt(s, { dark: false, now: at(23, 0) })], ['night', 'day']);
});
test('nextSwitch：到下一次切换的时间，跨天；跟随系统时为 null', () => {
  const r = T.cleanRule({ by: 'time', dayAt: '07:00', nightAt: '19:00' });
  assert.equal(T.nextSwitch(r, new Date(2026, 5, 1, 18, 0)), 60 * 60000);
  assert.equal(T.nextSwitch(r, new Date(2026, 5, 1, 19, 0)), 12 * 60 * 60000, '正好在切换点上：算下一次');
  assert.equal(T.nextSwitch(r, new Date(2026, 5, 1, 23, 30)), 7.5 * 60 * 60000);
  assert.equal(T.nextSwitch(T.cleanRule({ by: 'system' })), null);
  assert.equal(T.nextSwitch(T.cleanRule({ by: 'time', dayAt: '08:00', nightAt: '08:00' })), null);
});
test('dueSlot：关闭时不切换；时段和上一次一样时不切换（保留手动换的主题）', () => {
  const now = new Date(2026, 5, 1, 21, 0);
  const r = T.cleanRule({ on: true, by: 'time', last: 'day' });
  assert.equal(T.dueSlot(r, { now }), 'night');
  assert.equal(T.dueSlot({ ...r, last: 'night' }, { now }), null);
  assert.equal(T.dueSlot({ ...r, on: false }, { now }), null);
  assert.equal(T.dueSlot(null, { now }), null);
});
test('ruleThemeFile：内置按 id 找；副本还原成主题文件，套用后只改主题字段', () => {
  assert.equal(T.ruleThemeFile('night').id, 'night');
  assert.equal(T.ruleThemeFile('nope'), null);
  const f = T.ruleThemeFile({ id: 'u-x', name: 'x', tokens: { accent: '#123456', mode: 'dark' } });
  const page = { mode: 'tint', accent: '#199da9', title: '我的', css: 'a{}', bgType: 'image' };
  const out = T.apply(page, f, { mode: 'tint', accent: '#199da9', bgType: 'theme' }, { keepBackground: true });
  assert.deepEqual([out.mode, out.accent, out.title, out.css, out.bgType], ['dark', '#123456', '我的', 'a{}', 'image']);
});
