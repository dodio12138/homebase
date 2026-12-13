// 模块注册表和生命周期（HB-043）
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../../extension/core/modules.js');

const ok = (extra = {}) => ({ name: '测试', def: { a: 1, b: 'x' }, fields: [{ k: 'a', t: 'range', min: 0, max: 9 }, { k: 'b', t: 'seg', opts: [['x', 'X'], ['y', 'Y']] }], render: () => ({ isConnected: false }), ...extra });
const fake = () => ({ isConnected: false });
beforeEach(() => { M._reset(); for (const t of M.types()) M._forget(t); });

test('check：合格的说明没有问题', () => {
  assert.deepEqual(M.check('demo', ok()), []);
  assert.deepEqual(M.check('demo', ok({ update() {}, dispose() {}, desc: 'd' })), []);
});

test('check：类型名、名字、默认设置、字段、函数', () => {
  const has = (errs, re) => errs.some(e => re.test(e));
  assert.ok(has(M.check('Demo', ok()), /^type/), '大写');
  assert.ok(has(M.check('1demo', ok()), /^type/), '数字开头');
  assert.ok(has(M.check('demo', null), /spec/));
  assert.ok(has(M.check('demo', ok({ name: '' })), /^name/));
  assert.ok(has(M.check('demo', ok({ desc: 3 })), /^desc/));
  assert.ok(has(M.check('demo', ok({ def: [] })), /^def/));
  assert.ok(has(M.check('demo', ok({ fields: {} })), /^fields/));
  assert.ok(has(M.check('demo', ok({ fields: [{ k: 'zz', t: 'toggle' }] })), /zz 没有默认值/));
  assert.ok(has(M.check('demo', ok({ fields: [{ k: 'a', t: 'slider' }] })), /不认识的类型 slider/));
  assert.ok(has(M.check('demo', ok({ fields: [{ k: 'a', t: 'toggle', when: true }] })), /when/));
  assert.ok(has(M.check('demo', ok({ fields: [{ k: 'b', t: 'seg', opts: ['x'] }] })), /opts/));
  assert.ok(has(M.check('demo', ok({ fields: [{ k: 'a', t: 'range', min: 5, max: 1 }] })), /min < max/));
  assert.ok(has(M.check('demo', ok({ render: null })), /^render/));
  assert.ok(has(M.check('demo', ok({ update: 1 })), /^update/));
  assert.ok(has(M.check('demo', ok({ dispose: 'x' })), /^dispose/));
  assert.deepEqual(M.check('demo', ok({ fields: [{ t: 'perm' }, { k: '', t: 'perm' }] })), [], '没有 k 或 k 为空的字段（权限提示等）不需要默认值');
  assert.ok(has(M.check('demo', ok({ fields: [{ k: 3, t: 'toggle' }] })), /k 不是字符串/));
});

test('define：注册、重复注册和写错的说明都抛错', () => {
  const s = ok();
  assert.equal(M.define('demo', s), s);
  assert.ok(M.has('demo')); assert.equal(M.get('demo'), s); assert.deepEqual(M.types(), ['demo']);
  assert.throws(() => M.define('demo', ok()), /已经注册/);
  assert.throws(() => M.define('bad', ok({ render: 1 })), /render/);
  assert.equal(M.get('nope'), null);
});

test('render / tick / sweep：update 只对页面上的；离开页面后 dispose 一次、signal 中止', async () => {
  const calls = { u: 0, d: 0 };
  M.define('demo', ok({ render: () => fake(), update: (el, n, now) => { calls.u++; el.now = now; }, dispose: () => calls.d++ }));
  const a = await M.render('demo', { id: 1 }, 0), b = await M.render('demo', { id: 2 }, 0);
  assert.equal(M.stats().live, 2);
  M.tick(new Date(1000));
  assert.equal(calls.u, 0, '还没放到页面上：不更新');
  a.isConnected = b.isConnected = true;
  M.tick(new Date(2000)); assert.equal(calls.u, 2); assert.equal(+a.now, 2000);
  a.isConnected = false;
  M.tick(new Date(3000));
  assert.equal(calls.d, 1, '离开页面：清理'); assert.equal(calls.u, 3, '只更新还在的');
  assert.deepEqual(M.stats().byType, { demo: 1 }); assert.equal(M.stats().disposed, 1);
  M.tick(new Date(4000)); assert.equal(calls.d, 1, '只清理一次');
});

test('ctx：alive 和 signal；一直没放到页面上的过了 GRACE 才清理', async () => {
  let ctx;
  M.define('demo', ok({ render: (n, c) => { ctx = c; return fake(); } }));
  await M.render('demo', {}, 0);
  assert.equal(ctx.alive(), true); assert.equal(ctx.signal.aborted, false);
  M.sweep(M.GRACE - 1); assert.equal(ctx.alive(), true, '还在等着放上去');
  M.sweep(M.GRACE + 1); assert.equal(ctx.alive(), false); assert.equal(ctx.signal.aborted, true);
  assert.equal(M.stats().live, 0);
});

test('异步 render、render 返回空、没有这个模块', async () => {
  M.define('demo', ok({ render: async () => { await new Promise(r => setTimeout(r, 5)); return fake(); } }));
  M.define('none', ok({ render: () => null }));
  assert.ok(await M.render('demo', {}));
  assert.equal(await M.render('none', {}), null);
  assert.equal(M.stats().live, 1, '返回空的不登记');
  await assert.rejects(M.render('zzz', {}), /没有这个模块/);
});

test('update 出错：不影响别的实例，连续 3 次后不再调；dispose 出错也照样清理', async () => {
  let n = 0, good = 0;
  M.define('bad', ok({ render: () => fake(), update: () => { n++; throw new Error('x'); }, dispose: () => { throw new Error('y'); } }));
  M.define('good', ok({ render: () => fake(), update: () => good++ }));
  const warn = console.warn; console.warn = () => {};
  try {
    const e1 = await M.render('bad', {}), e2 = await M.render('good', {});
    e1.isConnected = e2.isConnected = true;
    for (let i = 0; i < 6; i++) M.tick(new Date(i));
    assert.equal(n, 3); assert.equal(good, 6); assert.equal(M.stats().updateErrors, 3);
    e1.isConnected = false; M.tick(new Date(9));
    assert.deepEqual(M.stats().byType, { good: 1 });
  } finally { console.warn = warn; }
});

test('check：edit（编辑面板里多放的东西，HB-047）只能是函数', () => {
  assert.deepEqual(M.check('t', ok({ edit: () => [] })), []);
  assert.deepEqual(M.check('t', ok({ edit: 'x' })), ['edit: 不是函数']);
});
