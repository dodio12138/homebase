// core/schema.js 的单元测试（HB-003）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const S = require('../../extension/core/schema.js');
const T = require('../../extension/core/tree.js');

const collect = () => { const fixes = []; return { fixes, onFix: (m, lv) => fixes.push({ m, lv }) }; };
let counter = 0;
const seqId = () => 'n' + (++counter);
const tower = (depth) => { let n = { id: 'leaf', type: 'note' }; for (let i = 0; i < depth; i++) n = { id: 'b' + i, type: 'box', kids: [n] }; return n; };

/* ---------- 深度 ---------- */
test('depthOf：不递归，超过上限立刻返回 Infinity', () => {
  assert.equal(S.depthOf({ id: 'a' }), 0);
  assert.equal(S.depthOf(tower(30)), 30);
  assert.equal(S.depthOf(tower(S.MAX_DEPTH)), S.MAX_DEPTH);
  assert.equal(S.depthOf(tower(S.MAX_DEPTH + 1)), Infinity);
  assert.equal(S.depthOf(tower(100000)), Infinity); // 不会栈溢出
  assert.equal(S.depthOf({ kids: 'nope' }), 0);
});
test('checkDepth：超过上限抛错，没超过不抛', () => {
  assert.doesNotThrow(() => S.checkDepth(tower(200)));
  assert.throws(() => S.checkDepth(tower(300)), /256/);
});

/* ---------- 字段类型 ---------- */
const DEF = { size: 64, name: 'x', on: true, list: [1], opt: null, obj: { a: 1 }, mode: 'a' };
test('coerceFields：类型正确的不动，未知字段原样保留', () => {
  const { fixes, onFix } = collect();
  const o = { size: 10, name: 'y', on: false, list: [], opt: 'any', obj: 5, extra: { keep: 1 } };
  assert.deepEqual(S.coerceFields({ ...o }, DEF, { onFix }), o);
  assert.equal(fixes.length, 0);
});
test('coerceFields：数字字符串 ↔ 数字是不丢信息的转换（safe）', () => {
  const { fixes, onFix } = collect();
  const o = S.coerceFields({ size: ' 300 ', name: 42 }, DEF, { onFix });
  assert.deepEqual(o, { size: 300, name: '42' });
  assert.deepEqual(fixes.map(f => f.lv), ['safe', 'safe']);
});
test('coerceFields：读不懂的值换成默认值（lossy），数组默认值是副本', () => {
  const { fixes, onFix } = collect();
  const o = S.coerceFields({ size: 'big', name: {}, on: 'yes', list: 'x', mode: 'zzz' }, DEF, { onFix, enums: { mode: ['a', 'b'] } });
  assert.deepEqual(o, { size: 64, name: 'x', on: true, list: [1], mode: 'a' });
  assert.ok(fixes.every(f => f.lv === 'lossy')); assert.equal(fixes.length, 5);
  o.list.push(2); assert.deepEqual(DEF.list, [1]);
});
test('coerceFields：NaN、Infinity、空字符串都不算数字', () => {
  for (const v of [NaN, Infinity, -Infinity, '', '  ', 'NaN']) assert.equal(S.coerceFields({ size: v }, DEF).size, 64, String(v));
});
test('coerceFields：幂等', () => {
  const o = S.coerceFields({ size: '5', name: 9, on: 1, list: {}, mode: 'q' }, DEF, { enums: { mode: ['a'] } });
  const { fixes, onFix } = collect();
  assert.deepEqual(S.coerceFields(structuredClone(o), DEF, { onFix, enums: { mode: ['a'] } }), o);
  assert.equal(fixes.length, 0);
});

/* ---------- URL ---------- */
test('isSafeUrl：拒绝 javascript / vbscript / data，包括大小写和夹空白、控制字符的写法', () => {
  for (const u of ['javascript:alert(1)', 'JAVASCRIPT:x', ' javascript:x', 'java\tscript:x', 'java\nscript:x', 'jav\u0000ascript:x', 'vbscript:x', 'data:text/html,x', 'DATA:image/png;base64,x'])
    assert.equal(S.isSafeUrl(u), false, JSON.stringify(u));
  for (const u of ['https://a.com/', 'http://a.com', 'chrome://settings', 'chrome-extension://id/x.html', 'file:///tmp/a', 'mailto:a@b.c', 'a.com', '', '#', 'https://a.com/?q=javascript:'])
    assert.equal(S.isSafeUrl(u), true, JSON.stringify(u));
  assert.equal(S.isSafeUrl(5), false);
});
test('fixUrls：清空危险地址，去掉非对象的链接项，修正 title / url 的类型，好的链接不变', () => {
  const { fixes, onFix } = collect();
  const good = { title: '好', url: 'https://a.com/', extra: 1 };
  const n = S.fixUrls({ type: 'shortcuts', links: [good, { title: '坏', url: 'javascript:x' }, 'str', null, { title: 3, url: 4 }] }, onFix);
  assert.equal(n.links[0], good);
  assert.deepEqual(n.links.slice(1), [{ title: '坏', url: '' }, { title: '3', url: '' }]);
  assert.ok(fixes.length >= 3 && fixes.every(f => f.lv === 'lossy'));
  const l = S.fixUrls({ type: 'link', url: ' vbscript:x' }); assert.equal(l.url, '');
  const a = S.fixUrls({ type: 'avatar', href: 'javascript:x', avatarUrl: 'https://a.com/p.png' });
  assert.deepEqual([a.href, a.avatarUrl], ['', 'https://a.com/p.png']);
  const c = { type: 'clock', url: 'javascript:x' }; assert.equal(S.fixUrls(c).url, 'javascript:x'); // 其他模块不认这个字段
});

/* ---------- ID ---------- */
test('fixIds：缺少、重复、类型不对、和根重名的 ID 换新；先出现的保留；数字转字符串', () => {
  const { fixes, onFix } = collect();
  const r = { id: 'root', kids: [
    { id: 'a' }, { id: 'a' }, { id: '' }, { id: null }, { id: 'root' }, { id: 7 }, { id: {} },
    { id: 'b', kids: [{ id: 'a' }, { id: 'c' }] },
  ] };
  S.fixIds(r, seqId, onFix);
  const ids = []; T.walk(r, n => ids.push(n.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(id => typeof id === 'string' && id));
  assert.deepEqual([r.kids[0].id, r.kids[5].id, r.kids[7].id, r.kids[7].kids[1].id], ['a', '7', 'b', 'c']);
  assert.equal(fixes.filter(f => f.lv === 'save').length, 6); // a 重复 ×2、空、null、root、对象
  const { fixes: again, onFix: on2 } = collect();
  S.fixIds(r, seqId, on2); assert.equal(again.length, 0);
});
test('fixIds：很深的树也不会栈溢出', () => {
  assert.doesNotThrow(() => S.fixIds({ id: 'root', kids: [tower(20000)] }, seqId));
});

/* ---------- 主题迁移 ---------- */
test('migrateTheme：旧默认值（跟随系统 + 蓝色）或没写的，换成新主题', () => {
  assert.deepEqual(S.migrateTheme({ mode: 'auto', accent: '#3a6df0', bgType: 'theme' }), { mode: 'tint', accent: '#199da9', bgType: 'theme', v23: true });
  assert.deepEqual(S.migrateTheme({}), { mode: 'tint', accent: '#199da9', v23: true });
  assert.deepEqual(S.migrateTheme(undefined), { mode: 'tint', accent: '#199da9', v23: true });
  assert.deepEqual(S.migrateTheme('garbage'), { mode: 'tint', accent: '#199da9', v23: true });
});
test('migrateTheme：用户选过的配色和背景保留（以前会被无条件改回默认）', () => {
  const p = { mode: 'dark', accent: '#ff6600', bgType: 'color', bgColor: '#101010' };
  assert.deepEqual(S.migrateTheme(p), { ...p, v23: true });
  assert.deepEqual(S.migrateTheme({ mode: 'dark', accent: '#3a6df0' }), { mode: 'dark', accent: '#199da9', v23: true });
  assert.deepEqual(S.migrateTheme({ mode: 'light' }).mode, 'light');
});
test('migrateTheme：已有 v23 标记的不动；幂等；不修改输入', () => {
  const p = { v23: true, mode: 'auto', accent: '#3a6df0' };
  assert.deepEqual(S.migrateTheme(p), p);
  const old = { mode: 'auto' }; const once = S.migrateTheme(old);
  assert.deepEqual(old, { mode: 'auto' });
  assert.deepEqual(S.migrateTheme(once), once);
});

/* ---------- 和 norm 一起用 ---------- */
const SCHEMA = {
  types: { box: { def: { name: '' }, container: true }, clock: { def: { size: 64, hour24: true } }, link: { def: { url: 'https://', text: '' } }, note: { def: { text: '' } } },
  layDef: { span: 12, m: [0, 0, 0, 0], w: 'auto' },
};
test('createNorm + check：修正类型、清空危险地址、去掉未知模块和非容器的 kids，并全部报告', () => {
  const { fixes, onFix } = collect();
  const norm = T.createNorm({ ...SCHEMA, newId: seqId, check: S, onFix });
  const r = norm({ id: 'r', type: 'box', lay: 'oops', kids: [
    { id: 'c', type: 'clock', size: '72', hour24: 'no', lay: { span: 'wide', m: 'x' }, kids: [{ id: 'z', type: 'note' }] },
    { id: 'l', type: 'link', url: 'javascript:alert(1)' },
    { type: 'note', text: 'no id' },
    { id: 'u', type: 'mystery' }, null,
  ] });
  const c = r.kids[0];
  assert.deepEqual([c.size, c.hour24, c.lay.span, c.lay.m, 'kids' in c], [72, true, 12, [0, 0, 0, 0], false]);
  assert.equal(r.kids[1].url, '');
  assert.equal(r.kids.length, 3);
  const lv = (re) => fixes.filter(f => re.test(f.m)).map(f => f.lv);
  assert.deepEqual(lv(/size/), ['safe']);
  assert.deepEqual(lv(/hour24/), ['lossy']);
  assert.deepEqual(lv(/不安全/), ['lossy']);
  assert.deepEqual(lv(/缺少 id/), ['save']);
  assert.deepEqual(lv(/无法识别/), ['lossy', 'lossy']);
  assert.deepEqual(lv(/不是容器/), ['lossy']);
  assert.deepEqual(lv(/lay 不是对象/), ['lossy']);
});
test('createNorm + check：正常的数据没有任何修正，结果和不检查时一样', () => {
  const { fixes, onFix } = collect();
  const input = { id: 'r', type: 'box', kids: [{ id: 'c', type: 'clock', size: 80 }, { id: 'l', type: 'link', url: 'https://a.com/', text: 'A' }] };
  const checked = T.createNorm({ ...SCHEMA, check: S, onFix })(input);
  const plain = T.createNorm({ ...SCHEMA })(input);
  assert.deepEqual(checked, plain);
  assert.equal(fixes.length, 0);
});
