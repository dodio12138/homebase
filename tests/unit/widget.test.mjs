// 自定义卡片（HB-045）：core/widget.js 的白名单、表达式、格式、限制
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const W = require('../../extension/core/widget.js');
const Tpl = require('../../extension/core/template.js');

const NOW = new Date(2026, 11, 13, 9, 5, 7).getTime(); // 2026-12-13 周日 09:05:07
const t = (s, sc = {}, lang = 'zh-CN') => W.evalTemplate(s, { now: NOW, ...sc }, { lang });
const x = (s, sc = {}) => W.evalExpr(s, { now: NOW, ...sc });
const errs = (spec) => W.compile(typeof spec === 'string' ? spec : JSON.stringify(spec)).errors.map(e => e.path + ' ' + e.code + (e.arg !== undefined ? ' ' + e.arg : ''));
const view = (v, data) => JSON.stringify(data ? { data, view: v } : { view: v });
const DEMO = { v: 1, data: { goal: 12, done: 5, trip: '2027-02-06' }, view: { col: [
  { text: "{{ now | date:'M月D日 dddd' }}", size: 's', tone: 'muted' },
  { row: [{ big: '{{ data.trip | until }}' }, { text: '天后出发', tone: 'muted' }], gap: 6, align: 'baseline' },
  { text: '读书 {{ data.done }} / {{ data.goal }} 本', size: 's' },
  { bar: 'data.done', max: 'data.goal', tone: 'accent' },
], gap: 8 } };

test('示例卡片能画出来，结果只有白名单里的元素', () => {
  const c = W.compile(JSON.stringify(DEMO));
  assert.equal(c.ok, true, JSON.stringify(c.errors));
  assert.equal(c.usesNow, true);
  const r = W.render(c.spec, { now: NOW }, { lang: 'zh-CN' });
  assert.equal(r.ok, true);
  const kinds = new Set(); const walk = (n) => { kinds.add(n.k); (n.kids || []).forEach(walk); }; walk(r.tree);
  assert.deepEqual([...kinds].sort(), ['bar', 'big', 'col', 'row', 'text']);
  assert.equal(r.tree.kids[0].text, '12月13日 星期日');
  assert.equal(r.tree.kids[1].kids[0].text, '55');
  assert.equal(r.tree.kids[2].text, '读书 5 / 12 本');
  assert.ok(Math.abs(r.tree.kids[3].value - 5 / 12) < 1e-9);
  const allowed = new Set(['k', 'kids', 'text', 'value', 'href', 'label', 'size', 'tone', 'weight', 'align', 'lines', 'gap', 'justify', 'wrap']);
  const keys = (n) => { for (const k of Object.keys(n)) assert.ok(allowed.has(k), '小树里不该有 ' + k); (n.kids || []).forEach(keys); }; keys(r.tree);
});

test('只认白名单：不认识的元素、属性、名字都指出位置', () => {
  assert.deepEqual(errs(view({ text: 'a', color: 'red' })), ['view.color unknown-key color']);
  assert.deepEqual(errs(view({ div: 'a' })), ['view no-kind']);
  assert.deepEqual(errs(view({ text: 'a', big: 'b' })), ['view two-kinds text, big']);
  assert.deepEqual(errs(view({ col: [{ text: 'a' }, { html: '<b>' }] })), ['view.col[1] no-kind']);
  assert.deepEqual(errs(view({ text: '{{ window.alert }}' })), ['view.text unknown-name window']);
  assert.deepEqual(errs(view({ text: '{{ it.x }}' })), ['view.text item-only it']);
  assert.deepEqual(errs(view({ list: 'data.a' })), ['view.list no-item']);
  assert.deepEqual(errs(view({ text: 'a', size: 'huge' })), ['view.size bad-value xs / s / m / l / xl / xxl']);
  assert.deepEqual(errs(view({ row: [], gap: 99 })), ['view.gap bad-value 0–32']);
  assert.deepEqual(errs(view({ row: [], wrap: 'yes' })), ['view.wrap bad-value true / false']);
  assert.deepEqual(errs(view({ hr: 1 })), ['view.hr bad-value true']);
  assert.deepEqual(errs({ view: { text: 'a' }, style: 'x' }), ['style unknown-key style']);
  assert.deepEqual(errs({ data: {} }), ['view no-view']);
  assert.deepEqual(errs({ v: 2, view: { text: 'a' } }), ['v too-new 1']);
  assert.deepEqual(errs('[1]'), [' not-object']);
  assert.deepEqual(errs(''), [' empty']);
  assert.deepEqual(errs('{\n  "view": {\n    "text": "a",\n  }\n}'), [' json 4:3']);
});

test('链接只能是 http / https：写死的直接报错，模板算出来的不对就只显示文字', () => {
  for (const u of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<b>', 'file:///etc/passwd', 'chrome://settings', '//evil.example', ' javascript:x'])
    assert.deepEqual(errs(view({ link: u })), ['view.link bad-url'], u);
  assert.deepEqual(errs(view({ link: 'https://example.com/a?b=1' })), []);
  const spec = { data: { u: ['javascript:alert(1)', 'https://ok.example/', 'http://x y'] }, view: { list: 'data.u', item: { link: '{{ it }}', label: 'L{{ i }}' } } };
  const r = W.render(W.compile(JSON.stringify(spec)).spec, { now: NOW });
  assert.deepEqual(r.tree.kids.map(k => [k.k, k.href || '', k.text]), [['text', '', 'L0'], ['link', 'https://ok.example/', 'L1'], ['text', '', 'L2']]);
});

test('不能碰原型：__proto__ / constructor / prototype 在表达式和数据里都不行，读不到继承来的东西', () => {
  for (const s of ['data.__proto__', 'data.constructor', 'data.a.prototype', 'now.constructor', 'it.__proto__.x'])
    assert.equal(W.compile(view({ text: '{{ ' + s + ' }}' })).errors[0].code, 'syn-bad-name', s);
  assert.deepEqual(errs('{"data": {"__proto__": {"x": 1}}, "view": {"text": "{{ data.x }}"}}'), ['data bad-name']);
  assert.deepEqual(errs({ data: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }, view: { text: 'a' } }), ['data too-deep 6']);
  assert.equal(x('data.toString', { data: {} }), null);
  assert.equal(x('data.hasOwnProperty', { data: { a: 1 } }), null);
  assert.equal(x('data.a.length', { data: { a: [1, 2] } }), null);
  assert.equal(x('data.s.length', { data: { s: 'abc' } }), null);
  assert.equal(x('data.a.1', { data: { a: [5, 6] } }), 6);
  assert.equal(x('data.m.1.0 + .5', { data: { m: [[1], [2, 3]] } }), 2.5);
  assert.equal(({}).polluted, undefined);
});

test('没有 eval、Function、innerHTML、联网或定时器', () => {
  const src = readFileSync(new URL('../../extension/core/widget.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  for (const bad of [/\beval\s*\(/, /\bFunction\s*\(/, /innerHTML/, /\bimport\s*\(/, /\bfetch\s*\(/, /XMLHttpRequest/, /setTimeout|setInterval/, /document\./, /\bwith\s*\(/])
    assert.ok(!bad.test(src), String(bad));
});

test('大小和计算量有上限', () => {
  assert.equal(W.compile('{"view":{"text":"' + 'a'.repeat(W.MAX_SPEC) + '"}}').errors[0].code, 'too-big');
  let deep = { text: 'x' }; for (let i = 0; i < 9; i++) deep = { col: [deep] };
  assert.ok(errs(view(deep)).some(e => e.includes('too-deep 8')));
  assert.ok(errs(view({ col: Array.from({ length: 130 }, () => ({ hr: true })) })).some(e => e.includes('too-many 120')));
  assert.ok(errs(view({ text: 'a'.repeat(301) })).some(e => e.includes('syn-tpl-long 300')));
  assert.ok(errs(view({ text: '{{ ' + '1+'.repeat(100) + '1 }}' })).some(e => e.includes('syn-expr-long 200')));
  assert.ok(errs(view({ text: '{{1}}'.repeat(13) })).some(e => e.includes('syn-too-many-expr 12')));
  assert.ok(errs(view({ list: 'data.a', item: { text: 'x' }, max: 51 })).some(e => e.includes('view.max bad-value 1–50')));
  // 列表最多画 50 项；嵌套的列表画出来的元素总数最多 MAX_OUT 个
  const big = { data: { a: Array.from({ length: 80 }, (_, i) => i) }, view: { list: 'data.a', item: { list: 'data.a', item: { text: '{{ it }}' } } } };
  const r = W.render(W.compile(JSON.stringify(big)).spec, { now: NOW });
  const count = (n) => 1 + (n.kids || []).reduce((s, k) => s + count(k), 0);
  assert.equal(r.truncated, true); assert.ok(count(r.tree) <= W.MAX_OUT, String(count(r.tree)));
  assert.equal(r.tree.kids[0].kids.length, 50);
  // 计算量：两层列表、每项一个长表达式，超过上限就停下报错，不会卡住页面
  const e = '{{ ' + Array.from({ length: 27 }, () => 'data.n').join('+') + ' }}';
  const heavy = { data: { n: 1, a: Array.from({ length: 50 }, (_, i) => i) }, view: { list: 'data.a', item: { list: 'data.a', item: { text: e } } } };
  const c = W.compile(JSON.stringify(heavy));
  if (c.ok) { const h = W.render(c.spec, { now: NOW }); assert.equal(h.ok, false); assert.equal(h.errors[0].code, 'too-slow'); }
  else assert.fail(JSON.stringify(c.errors));
});

test('表达式：运算、比较、逻辑、三元，算不出来的是空', () => {
  assert.equal(x('1 + 2 * 3 - 4 / 2'), 5);
  assert.equal(x('(1 + 2) * 3 % 4'), 1);
  assert.equal(x('-data.a + +"2"', { data: { a: 3 } }), -1);
  assert.equal(x("now.hour < 12 ? 'am' : 'pm'"), 'am');
  assert.equal(x("data.a >= 3 && data.b == 'x'", { data: { a: 3, b: 'x' } }), true);
  assert.equal(x('data.missing || 7', { data: {} }), 7);
  assert.equal(x('!data.list', { data: { list: [] } }), true);
  assert.equal(x("'b' > 'a'"), true);
  assert.equal(x('1 / 0'), null);
  assert.equal(x("(data.a | len) - (data.a | count) + 0.5", { data: { a: [1, 0, 2] } }), 1.5);
  assert.equal(x("'2' == 2"), true);
  assert.equal(x('true == 1'), false);
  assert.equal(x('data.x * 2', { data: { x: 'abc' } }), null);
  assert.equal(t('{{ 0.1 + 0.2 }}'), '0.3');
  assert.equal(t('{{ data.o }}|{{ data.a }}|{{ null }}|{{ true }}', { data: { o: { k: 1 }, a: [1] } }), '|||true');
  assert.equal(t('a{{ "}" }}b'), 'a}b');
  assert.equal(t("{{ 'it\\'s' }}"), "it's");
  for (const bad of ['1 +', '(1', 'a b', '1 ?? 2', 'data.', 'data.-1', '#', 'x | ', "'open"])
    assert.throws(() => W.parseExpr(bad), SyntaxError, bad);
});

test('格式：日期、相对日期、数字、文字、数组', () => {
  assert.equal(t("{{ now | date:'YYYY-MM-DD HH:mm:ss' }}"), '2026-12-13 09:05:07');
  assert.equal(t("{{ now | date:'dddd, MMM D' }}", {}, 'en'), 'Sunday, Dec 13');
  assert.equal(t("{{ now | date:'h:mm A' }} {{ now | time }}"), '9:05 AM 09:05');
  assert.equal(t("{{ '2026-12-20' | until }} {{ '2026-12-10' | until }} {{ '2026-12-10' | since }}"), '7 -3 3');
  assert.equal(t("{{ '12-25' | until }} {{ '01-01' | until }} {{ '12-13' | until }}"), '12 19 0'); // 每年的这一天：今天算今天
  assert.equal(t("{{ '2026-12-14' | rel }}|{{ '2026-12-12' | rel }}|{{ '2026-12-20' | rel }}", {}, 'en'), 'tomorrow|yesterday|in 7 days');
  assert.equal(t("{{ '2026-02-30' | date }}{{ 'soon' | until }}{{ data.x | date }}", { data: { x: true } }), '2026-03-02');
  assert.equal(t('{{ 1234567.891 | num }} {{ 1234.5 | num:0 }} {{ 0.4567 | pct:1 }} {{ 2.5 | fixed:2 }}', {}, 'en'), '1,234,567.89 1,235 45.7% 2.50');
  assert.equal(t('{{ 3.6 | round }} {{ 3.6 | floor }} {{ 3.2 | ceil }} {{ -2 | abs }} {{ 15 | clamp:0,10 }}'), '4 3 4 2 10');
  assert.equal(t("{{ 'Ab' | upper }}{{ 'Ab' | lower }}[{{ '  x ' | trim }}]{{ data.n | default:'—' }}{{ 7 | pad:3 }}", { data: {} }), 'ABab[x]—007');
  assert.equal(t("{{ data.a | len }} {{ data.a | first }} {{ data.a | last }} {{ data.a | join:'/' }} {{ data.a | slice:1 | join }}", { data: { a: [1, 2, 3] } }), '3 1 3 1/2/3 2, 3');
  assert.equal(t("{{ data.r | sum:'n' }} {{ data.r | count:'done' }} {{ data.v | sum }} {{ data.ok | yesno:'是','否' }}", { data: { r: [{ n: 2, done: true }, { n: 3 }, { n: 'x' }], v: [1, 2], ok: 0 } }), '5 1 3 否');
  assert.equal(t("{{ data.r | sum:'constructor' }}", { data: { r: [{ n: 1 }] } }), '0');
  assert.throws(() => W.parseExpr('1 | clamp:1'), SyntaxError);
  assert.throws(() => W.parseExpr('1 | nope'), SyntaxError);
});

test('when、进度条、列表、空列表', () => {
  const spec = { data: { done: 15, goal: 10, items: [], tasks: [{ t: 'a', d: true }, { t: 'b' }] }, view: { col: [
    { text: 'hidden', when: 'data.done < data.goal' },
    { text: 'shown', when: 'data.done >= data.goal' },
    { bar: 'data.done', max: 'data.goal', label: '{{ data.done / data.goal | pct }}' },
    { bar: '-3' }, { bar: 'data.done', max: 0 },
    { list: 'data.items', item: { text: '{{ it }}' }, empty: '没有' },
    { list: 'data.tasks', item: { text: '{{ i + 1 }}.{{ it.t }}', when: '!it.d' }, dir: 'row', gap: 4 },
    { list: 'data.nope', item: { text: 'x' } },
  ] } };
  const r = W.render(W.compile(JSON.stringify(spec)).spec, { now: NOW });
  const k = r.tree.kids;
  assert.deepEqual(k.map(n => n.k), ['text', 'bar', 'bar', 'bar', 'col', 'row', 'col']);
  assert.equal(k[0].text, 'shown');
  assert.deepEqual([k[1].value, k[1].label, k[2].value, k[3].value], [1, '150%', 0, 0]);
  assert.deepEqual(k[4].kids, [{ k: 'text', text: '没有', tone: 'muted' }]);
  assert.deepEqual(k[5].kids.map(n => n.text), ['2.b']); assert.equal(k[5].gap, 4);
  assert.deepEqual(k[6].kids, []);
});

test('用没用到时间：用到 now 或按今天算的格式才每秒更新', () => {
  assert.equal(W.compile(view({ text: '{{ now.second }}' })).usesNow, true);
  assert.equal(W.compile(view({ text: "{{ '12-25' | until }}" })).usesNow, true);
  assert.equal(W.compile(view({ text: 'x', when: "data.d | rel" })).usesNow, true);
  assert.equal(W.compile(view({ text: '{{ data.a | num }}' }, { a: 1 })).usesNow, false);
  const s = view({ text: 'same' });
  assert.equal(W.compile(s), W.compile(s), '同样的文字用缓存');
});

test('src 留给数据卡：没有时是空', () => {
  const c = W.compile(view({ text: '[{{ src.title }}]' }));
  assert.equal(c.ok, true);
  assert.equal(W.render(c.spec, { now: NOW }).tree.text, '[]');
  assert.equal(W.render(c.spec, { now: NOW, src: { title: 'T' } }).tree.text, '[T]');
});

test('导入模板时数出内容有问题的自定义卡片', () => {
  const node = { type: 'box', kids: [{ type: 'widget', spec: JSON.stringify(DEMO) }, { type: 'widget', spec: '{"view":{"div":1}}' }, { type: 'widget', spec: 42 }] };
  const r = Tpl.inspect({ app: 'Homebase', kind: 'component', tpl: 1, v: 1, node }, { types: ['box', 'widget'] });
  assert.equal(r.ok, true); assert.equal(r.widgetErrors, 2);
  assert.equal(Tpl.inspect({ app: 'Homebase', kind: 'component', tpl: 1, v: 1, node: { type: 'text', text: 'x' } }, { types: ['text'] }).widgetErrors, 0);
});

test('文档里的例子都能用（docs/WIDGETS.md 的 json 代码块）', () => {
  const md = readFileSync(new URL('../../docs/WIDGETS.md', import.meta.url), 'utf8');
  const blocks = [...md.matchAll(/```json\n([\s\S]*?)```/g)].map(m => m[1]);
  assert.ok(blocks.length >= 4, String(blocks.length));
  for (const b of blocks) {
    const c = W.compile(b);
    assert.equal(c.ok, true, JSON.stringify(c.errors) + '\n' + b);
    const r = W.render(c.spec, { now: NOW }, { lang: 'zh-CN' });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
  }
});
