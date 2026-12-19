/* 官方模板目录（HB-038）：索引和生成结果一致；每条都有预览、作者、版本、许可、兼容信息；文件大小、摘要对得上；格式不对的条目去掉；不兼容的说清原因 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { generate } from '../../scripts/build-catalog.mjs';
const require = createRequire(import.meta.url);
const C = require('../../extension/core/catalog.js');
const T = require('../../extension/core/theme.js');
const R = require('../../extension/core/recipes.js');
const Tpl = require('../../extension/core/template.js');
const ext = (p) => new URL('../../extension/' + p, import.meta.url);
const index = JSON.parse(readFileSync(ext('catalog/index.json'), 'utf8'));
const app = readFileSync(ext('app.js'), 'utf8');
const TYPES = [...app.matchAll(/^ {2}([a-z]+): (?:defMod\('[a-z]+', )?\{\n {4}name: i18n\(/gm)].map(m => m[1]);
const APPV = JSON.parse(readFileSync(ext('manifest.json'), 'utf8')).version; // 现在的版本号：目录按它生成
const ctx = { appVersion: APPV, themes: T.BUILTIN.map(t => t.id), recipes: R.LIST.map(r => r.id), types: TYPES };
const clone = (x) => JSON.parse(JSON.stringify(x));

test('目录文件和生成结果完全一致，catalog/ 里没有多余的文件；换一天生成也一样', () => {
  const files = generate();
  const now = Date.now;
  try { Date.now = () => Date.parse('2031-07-04T08:00:00'); assert.deepEqual(generate(), files, '生成结果不能和今天的日期有关'); } finally { Date.now = now; }
  for (const [p, s] of Object.entries(files)) assert.equal(readFileSync(ext(p), 'utf8'), s, p + ' 过期了：运行 node scripts/build-catalog.mjs');
  assert.deepEqual(readdirSync(ext('catalog')).sort(), Object.keys(files).map(p => p.slice(8)).sort());
});
test('官方目录：7 个主题 + 4 个配方，全部兼容，字段齐全', () => {
  const r = C.clean(index, ctx);
  assert.equal(r.ok, true); assert.equal(r.dropped, 0); assert.equal(r.updated, '2026-12-13');
  assert.equal(r.items.filter(i => i.kind === 'theme').length, T.BUILTIN.length);
  assert.deepEqual(r.items.filter(i => i.kind === 'recipe').map(i => i.ref.recipe), ['research', 'dev', 'work', 'minimal']);
  for (const e of r.items) {
    assert.equal(e.compatible, true, e.id + JSON.stringify(e.why));
    assert.ok(e.name.zh && e.name.en && e.name.en !== e.name.zh, e.id + ' 要有英文名字');
    assert.ok(e.desc.en && e.desc.en !== e.desc.zh, e.id + ' 要有英文说明');
    assert.deepEqual([e.author, e.license, e.version], ['Homebase', 'MIT', '1.0.0']);
    assert.ok(e.preview.modules.length && e.preview.modules.every(t => TYPES.includes(t)), e.id + ' 预览的模块');
  }
});
test('每个条目的文件：大小、摘要对得上；主题文件能当主题读，配方文件能当布局模板读，不要权限、不读网络', () => {
  for (const e of index.items) {
    const s = readFileSync(ext(e.file), 'utf8');
    assert.equal(Buffer.byteLength(s), e.bytes, e.file);
    assert.equal(createHash('sha256').update(s).digest('hex'), e.sha256, e.file);
    const d = JSON.parse(s);
    assert.equal(d.meta.author, 'Homebase'); assert.equal(d.meta.license, 'MIT');
    if (e.kind === 'theme') assert.equal(T.classify(d), 'theme', e.file);
    else {
      const x = Tpl.inspect(d, { types: TYPES, appVersion: APPV });
      assert.equal(x.ok, true, e.file + JSON.stringify(x));
      assert.deepEqual([x.unknown, x.permissions, x.hosts, x.hasCss], [[], [], [], false], e.file);
    }
  }
  assert.ok(!/<script|javascript:|\beval\b|https?:\/\/[^"]*\.js\b/i.test(JSON.stringify(index)), '索引里没有代码');
});
test('格式不对的条目去掉：远程文件、跳出目录、缺字段、重复、id 不合规；不是目录、目录版本太新整个不认', () => {
  const base = clone(index), it = base.items[0];
  const bad = [
    { ...it, id: 'x1', file: 'https://evil.example/a.json' }, { ...it, id: 'x2', file: 'catalog/../manifest.json' }, { ...it, id: 'x3', file: 'catalog/a.js' },
    { ...it, id: 'x4', compat: undefined }, { ...it, id: 'x5', version: 'latest' }, { ...it, id: 'x6', sha256: 'abc' }, { ...it, id: 'X 7' },
    { ...it, id: 'x8', kind: 'plugin' }, { ...it, id: 'x9', name: 'only string' }, { ...it, id: 'x10', preview: { theme: 'paper', modules: ['<img>'] } },
    { ...it, id: 'x11', ref: { recipe: 'paper' } }, clone(it), null, 'str',
  ];
  const r = C.clean({ ...base, items: [...base.items, ...bad] }, ctx);
  assert.equal(r.items.length, base.items.length); assert.equal(r.dropped, bad.length);
  assert.deepEqual(C.clean({ ...base, kind: 'backup' }, ctx), { ok: false, error: 'not-catalog', items: [], dropped: 0 });
  assert.equal(C.clean({ ...base, v: 2 }, ctx).error, 'too-new');
  assert.equal(C.clean(null, ctx).ok, false);
  const many = C.clean({ ...base, items: Array.from({ length: 250 }, (_, i) => ({ ...it, id: 'm' + i })) }, ctx);
  assert.equal(many.items.length, 200); assert.equal(many.dropped, 50, '最多 200 条');
});
test('不兼容的条目保留并说明原因：版本太新、格式太新、没有的主题 / 配方 / 模块', () => {
  const th = clone(index.items.find(i => i.kind === 'theme')), rc = clone(index.items.find(i => i.kind === 'recipe'));
  const items = [
    { ...th, id: 'n1', compat: { ...th.compat, minApp: '3.0' } }, { ...th, id: 'n2', compat: { ...th.compat, tpl: 2 } }, { ...th, id: 'n3', ref: { theme: 'neon' } },
    { ...rc, id: 'n4', ref: { recipe: 'garden' } }, { ...rc, id: 'n5', preview: { theme: 'paper', modules: ['clock', 'pet', 'pet'] } }, { ...rc, id: 'n6', compat: { ...rc.compat, data: 5 } },
  ];
  const r = C.clean({ ...index, items }, ctx);
  assert.deepEqual(r.items.map(i => [i.id, i.compatible, i.why]), [
    ['n1', false, [{ k: 'app', v: '3.0' }]], ['n2', false, [{ k: 'format' }]], ['n3', false, [{ k: 'theme', v: 'neon' }]],
    ['n4', false, [{ k: 'recipe', v: 'garden' }]], ['n5', false, [{ k: 'modules', v: ['pet'] }]], ['n6', false, [{ k: 'format' }]]]);
  assert.equal(C.clean({ ...index, items: [items[0]] }, { ...ctx, appVersion: '3.0.1' }).items[0].compatible, true, '新版本可以用');
});
test('text：按语言取，缺了退回中文', () => {
  assert.equal(C.text({ zh: '研究', en: 'Research' }, 'en'), 'Research');
  assert.equal(C.text({ zh: '研究' }, 'en'), '研究');
  assert.equal(C.text('x', 'en'), 'x'); assert.equal(C.text(null), '');
  assert.equal(C.cmpVer('2.2.10', '2.2.9'), 1); assert.equal(C.cmpVer('2.2', '2.2.0'), 0);
});
