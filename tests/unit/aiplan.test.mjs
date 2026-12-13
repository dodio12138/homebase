// 用 AI 写布局（HB-051）：提示词、取出 JSON、按白名单把布局计划变成布局
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('../../extension/core/aiplan.js');

const CAT = {
  modules: [
    { type: 'clock', name: '时钟', desc: '时间', span: 12, fields: [
      { k: 'face', label: '样式', t: 'seg', opts: [['digital', '数字'], ['analog', '指针']] },
      { k: 'size', t: 'range', min: 24, max: 200, step: 2 },
      { k: 'seconds', t: 'toggle' }, { k: 'c1', t: 'color' }] },
    { type: 'todo', name: '待办', span: 6, fields: [{ k: 'title', t: 'text' }, { k: 'hideDone', t: 'toggle' }, { k: 'items', t: 'list' }] },
    { type: 'note', name: '便签', span: 4, fields: [{ k: 'text', t: 'textarea' }, { k: 'rows', t: 'num', min: 2, max: 30 }] },
    { type: 'countdown', name: '倒计时', span: 4, fields: [{ k: 'date', t: 'date' }, { k: 'title', t: 'text' }] },
  ],
  look: [{ k: 'mode', t: 'seg', opts: [['light', '浅色'], ['dark', '深色']] }, { k: 'accent', t: 'color' }, { k: 'radius', t: 'range', min: 0, max: 28 }],
};
const CUR = { page: { mode: 'light', accent: '#199da9', radius: 14, css: 'x{}', title: 'Mine' },
  root: { id: 'root', type: 'box', role: 'root', kids: [{ id: 'h', type: 'box', role: 'header', kids: [{ id: 'bm', type: 'bmbar' }] }, { id: 'm', type: 'box', role: 'main', kids: [{ id: 'n1', type: 'note', text: '我的便签' }] }] } };

test('提示词：带上要求、格式、只列能检查的字段，不带个人内容', () => {
  const p = A.prompt('  一个安静的学习首页  ', CAT);
  assert.match(p, /一个安静的学习首页/);
  assert.match(p, /"homebase": "plan"/);
  assert.match(p, /- clock  \(时钟 — 时间; default span 12\)/);
  assert.match(p, /face: "digital" \| "analog"/);
  assert.match(p, /size: number 24–200/);
  assert.doesNotMatch(p, /items:/, '不能检查的字段不放进去');
  assert.doesNotMatch(p, /我的便签|Mine|199da9/, '不带现在的布局内容');
  assert.match(A.prompt('', CAT), /一个简洁好用的首页/);
  assert.match(A.prompt('x', CAT, { lang: 'en' }), /Reply with ONE JSON object only/);
  assert.equal(A.prompt('a'.repeat(5000), CAT).includes('a'.repeat(1001)), false, '要求最多 1000 字');
});

test('取出 JSON：整段、代码块、前后有话、字符串里有括号；取不出时说明原因', () => {
  assert.deepEqual(A.extract('{"a":1}'), { ok: true, data: { a: 1 } });
  assert.deepEqual(A.extract('好的，这是布局：\n```json\n{"a":2}\n```\n希望你喜欢').data, { a: 2 });
  assert.deepEqual(A.extract('Here: {"a":"}{","b":{"c":3}} done').data, { a: '}{', b: { c: 3 } });
  assert.deepEqual(A.extract('{"a":"\\"}"}').data, { a: '"}' });
  assert.equal(A.extract('').error, 'empty');
  assert.equal(A.extract('没有 JSON').error, 'not-json');
  assert.equal(A.extract('[1,2]').error, 'not-json', '要对象');
});

test('字段值：选项、开关、数字范围和步长、颜色、日期、文字长度', () => {
  const f = CAT.modules[0].fields;
  assert.deepEqual(A.value(f[0], 'analog'), { ok: true, v: 'analog' });
  assert.equal(A.value(f[0], 'sundial').ok, false);
  assert.deepEqual(A.value(f[1], 999), { ok: true, v: 200, fix: true });
  assert.deepEqual(A.value(f[1], 51), { ok: true, v: 52, fix: true }, '按步长');
  assert.equal(A.value(f[1], '64').ok, false, '字符串不当数字');
  assert.equal(A.value(f[1], NaN).ok, false);
  assert.equal(A.value(f[2], 'true').ok, false);
  assert.deepEqual(A.value(f[3], ' #AABBCC '), { ok: true, v: '#aabbcc' });
  assert.equal(A.value(f[3], 'red').ok, false);
  assert.equal(A.value(f[3], 'url(https://x)').ok, false);
  assert.equal(A.value({ t: 'date' }, '2027-02-29').ok, false, '没有这一天');
  assert.equal(A.value({ t: 'date' }, '2028-02-29').ok, true);
  assert.deepEqual(A.value({ t: 'text' }, 'a\nb'), { ok: true, v: 'a b', fix: false });
  assert.equal(A.value({ t: 'text' }, 'x'.repeat(300)).v.length, 200);
  assert.equal(A.value({ t: 'textarea' }, 'x'.repeat(3000)).v.length, 2000);
  assert.equal(A.value({ t: 'list' }, []).ok, false, '不认识的种类不收');
});

test('布局计划 → 布局：只换主体、保留顶栏和页面设置；不认识的去掉并记下；不修改输入', () => {
  const plan = { homebase: 'plan', v: 1, name: '学习', look: { mode: 'dark', accent: 'blue', radius: 40, css: 'body{}', bgType: 'image' },
    modules: [{ type: 'clock', span: 12, face: 'analog', size: 500, onclick: 'alert(1)' }, { type: 'script', src: 'x' }, 'bad',
      { type: 'todo', title: '今天', items: [{ text: 'x' }], span: 20 }, { type: 'note', text: '记一下', rows: 8 }, { type: 'countdown', date: '2027-13-01', title: '考试' }] };
  const snap = JSON.stringify([plan, CUR]);
  const r = A.fromPlan(plan, CAT, CUR);
  assert.equal(JSON.stringify([plan, CUR]), snap, '不修改输入');
  assert.equal(r.ok, true); assert.equal(r.count, 4); assert.equal(r.name, '学习');
  const main = r.layout.root.kids[1];
  assert.deepEqual(main.kids, [
    { type: 'clock', face: 'analog', size: 200, lay: { span: 12 } },
    { type: 'todo', title: '今天', lay: { span: 6 } },
    { type: 'note', text: '记一下', rows: 8, lay: { span: 4 } },
    { type: 'countdown', title: '考试', lay: { span: 4 } }]);
  assert.deepEqual(r.layout.root.kids[0], CUR.root.kids[0], '顶栏不动');
  assert.deepEqual([r.layout.page.mode, r.layout.page.accent, r.layout.page.radius, r.layout.page.css, r.layout.page.bgType, r.layout.page.title], ['dark', '#199da9', 28, 'x{}', undefined, 'Mine'], '只认外观白名单');
  const n = r.notes.map(x => [x.what, x.type, x.k].filter(Boolean).join(':'));
  for (const w of ['unknown-field:clock:onclick', 'fixed-value:clock:size', 'unknown-type:script', 'bad-module', 'unknown-field:todo:items', 'bad-value:todo:span', 'bad-value:countdown:date', 'bad-value:look:accent', 'fixed-value:look:radius', 'unknown-field:look:css', 'unknown-field:look:bgType'])
    assert.ok(n.includes(w), '记下 ' + w + '：' + n.join(' '));
});

test('布局计划：没有主体容器时换根容器的内容；最多 40 个；坏的计划说明原因', () => {
  const cur = { page: {}, root: { id: 'root', type: 'box', kids: [{ type: 'note' }] } };
  const r = A.fromPlan({ modules: [{ type: 'note' }] }, CAT, cur);
  assert.deepEqual(r.layout.root.kids, [{ type: 'note', lay: { span: 4 } }]);
  const many = A.fromPlan({ modules: Array.from({ length: 50 }, () => ({ type: 'note' })) }, CAT, cur);
  assert.equal(many.count, 40); assert.ok(many.notes.some(x => x.what === 'too-many'));
  assert.equal(A.fromPlan(null, CAT, cur).error, 'not-object');
  assert.equal(A.fromPlan({ homebase: 'backup', modules: [] }, CAT, cur).error, 'not-plan');
  assert.equal(A.fromPlan({ look: {} }, CAT, cur).error, 'no-modules');
  assert.equal(A.fromPlan({ modules: [{ type: 'nope' }] }, CAT, cur).error, 'empty');
  assert.equal(A.fromPlan({ modules: [{ type: 'note' }] }, CAT, null).error, 'no-layout');
  assert.ok(A.fromPlan({ modules: [{ type: 'note' }], look: 'dark' }, CAT, cur).notes.some(x => x.what === 'bad-look'));
  assert.equal(A.fromPlan({ modules: [{ type: '__proto__' }, { type: 'constructor' }, { type: 'note' }] }, CAT, cur).count, 1, '原型上的名字不算模块');
});
