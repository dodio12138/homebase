/* Homebase 模块注册表和生命周期（HB-043）：不碰存储，只用到元素的 isConnected。
 * 在页面里挂到 globalThis.HBModules；在 Node 里可以 require，给单元测试用。
 *
 * 一个模块 = 一份说明：
 *   { name, desc, def: { 默认设置 }, fields: [编辑面板的字段],
 *     render(n, ctx) → 元素（可以是 Promise），
 *     update?(el, n, now, ctx)   每秒调一次（只对还在页面上的），
 *     dispose?(el, n, ctx)       元素离开页面后调一次 }
 * ctx = { signal, alive() }：元素离开页面后 signal 中止、alive() 变成 false，
 * 异步的结果（联网等）回来时先看一眼，免得往已经不在页面上的元素里写。
 *
 * 先拿时钟、文字、新闻试点；其他模块照旧用 TYPES 和 R，一个一个搬过来。 */
(function (g) {
  'use strict';

  const FIELD_TYPES = ['anchor', 'color', 'cvar', 'date', 'folder', 'folders', 'len', 'num', 'perm', 'range', 'seg', 'select', 'text', 'textarea', 'toggle']; // field() 认识的类型
  const TYPE_RE = /^[a-z][a-z0-9]{0,23}$/;
  const GRACE = 30e3;          // 渲染出来但一直没放到页面上的元素：30 秒后当作丢掉了
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  const specs = new Map();
  const live = new Set();
  let disposed = 0, updateErrors = 0;

  /* 检查一份模块说明，返回问题列表（空 = 没问题）。fieldTypes：允许的字段类型 */
  function check(type, spec, { fieldTypes = FIELD_TYPES } = {}) {
    const errs = [];
    if (!TYPE_RE.test(type || '')) errs.push('type: 只能是小写字母和数字，字母开头');
    if (!isObj(spec)) return [...errs, 'spec: 不是对象'];
    if (typeof spec.name !== 'string' || !spec.name) errs.push('name: 要有名字');
    if (spec.desc !== undefined && typeof spec.desc !== 'string') errs.push('desc: 不是字符串');
    if (!isObj(spec.def)) errs.push('def: 要有默认设置');
    if (!Array.isArray(spec.fields)) errs.push('fields: 不是列表');
    else spec.fields.forEach((f, i) => {
      const at = `fields[${i}]`;
      if (!isObj(f)) { errs.push(at + ': 不是对象'); return; }
      if (!fieldTypes.includes(f.t)) errs.push(`${at}: 不认识的类型 ${f.t}`);
      if (f.k !== undefined && typeof f.k !== 'string') errs.push(at + ': k 不是字符串'); // k 为空：不存设置的字段（权限提示）
      // 有 k 的字段要有默认值：新加的模块、旧数据里缺的设置都靠它补上
      if (typeof f.k === 'string' && f.k && isObj(spec.def) && !(f.k in spec.def)) errs.push(`${at}: ${f.k} 没有默认值`);
      if (f.when !== undefined && typeof f.when !== 'function') errs.push(at + ': when 不是函数');
      if ((f.t === 'seg' || f.t === 'select') && !(Array.isArray(f.opts) && f.opts.every(o => Array.isArray(o) && o.length >= 2))) errs.push(at + ': opts 要是 [值, 名字] 的列表');
      if (f.t === 'range' && !(Number.isFinite(f.min) && Number.isFinite(f.max) && f.min < f.max)) errs.push(at + ': range 要有 min < max');
    });
    if (typeof spec.render !== 'function') errs.push('render: 不是函数');
    for (const k of ['update', 'dispose', 'edit']) if (spec[k] !== undefined && typeof spec[k] !== 'function') errs.push(k + ': 不是函数'); // edit(n, ch)：编辑面板里字段后面多放的东西（HB-047）
    return errs;
  }

  /* 注册一个模块；有问题时抛错（模块说明是代码里写死的，写错了要马上发现）。返回 spec 本身 */
  function define(type, spec, opts) {
    const errs = check(type, spec, opts);
    if (errs.length) throw new Error(`模块 ${type} 的说明有问题：` + errs.join('；'));
    if (specs.has(type)) throw new Error(`模块 ${type} 已经注册过了`);
    specs.set(type, spec);
    return spec;
  }
  const get = (type) => specs.get(type) || null;
  const has = (type) => specs.has(type);
  const types = () => [...specs.keys()];

  /* 渲染一个实例：先建 ctx，render 完成后登记，之后由 tick 更新、离开页面后清理 */
  async function render(type, n, now = Date.now()) {
    const spec = specs.get(type);
    if (!spec) throw new Error('没有这个模块：' + type);
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const inst = { type, n, el: null, at: now, seen: false, gone: false };
    const ctx = inst.ctx = { signal: ac ? ac.signal : null, alive: () => !inst.gone, abort: () => ac && ac.abort() };
    const el = await spec.render(n, ctx);
    if (el && typeof el === 'object') { inst.el = el; live.add(inst); }
    return el;
  }

  function dispose(inst) {
    if (inst.gone) return;
    inst.gone = true; live.delete(inst); disposed++;
    inst.ctx.abort();
    const spec = specs.get(inst.type);
    if (spec && spec.dispose) try { spec.dispose(inst.el, inst.n, inst.ctx); } catch (_) {}
  }

  /* 清理离开页面的实例：放到页面上过、现在不在了的马上清理；一直没放上去的过了 GRACE 再清理 */
  function sweep(now = Date.now()) {
    for (const inst of [...live]) {
      if (inst.el.isConnected) { inst.seen = true; continue; }
      if (inst.seen || now - inst.at > GRACE) dispose(inst);
    }
  }

  /* 每秒调一次：先清理，再给还在页面上的调 update。一个实例的 update 出错不影响别的，连续出错 3 次就不再调它 */
  function tick(now = new Date()) {
    sweep(+now);
    for (const inst of live) {
      if (!inst.el.isConnected) continue;
      const spec = specs.get(inst.type);
      if (!spec.update || inst.fails >= 3) continue;
      try { spec.update(inst.el, inst.n, now, inst.ctx); inst.fails = 0; }
      catch (err) { inst.fails = (inst.fails || 0) + 1; updateErrors++; if (inst.fails === 3 && typeof console === 'object') console.warn('Homebase: 模块更新出错，停止更新', inst.type, err); }
    }
  }

  function stats() {
    const byType = {};
    for (const inst of live) byType[inst.type] = (byType[inst.type] || 0) + 1;
    return { live: live.size, disposed, updateErrors, byType };
  }
  /* 只给测试用：清空所有实例 */
  function _reset() { for (const inst of [...live]) dispose(inst); disposed = 0; updateErrors = 0; }
  function _forget(type) { specs.delete(type); }

  const api = { FIELD_TYPES, GRACE, check, define, get, has, types, render, sweep, tick, stats, _reset, _forget };
  g.HBModules = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
