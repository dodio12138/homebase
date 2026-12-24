// core/cities.js 的单元测试：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../../extension/core/cities.js');

const CA = { name: '伦敦', latitude: 42.98339, longitude: -81.23304, country: '加拿大', admin1: '安大略', population: 422324 };
const US = { name: '伦敦', latitude: 37.1, longitude: -84.1, country: '美国', admin1: '肯塔基州', population: 8126 };
test('伦敦：接口只给加拿大和美国的，英国的排第一，其他的还能选', () => {
  const r = C.merge('伦敦', [[US, CA], undefined]);
  assert.deepEqual(r.map(x => x.country), ['英国', '加拿大', '美国']);
  assert.equal(C.label(r[1]), '伦敦 · 安大略 · 加拿大');
  const en = C.merge('伦敦', [], 'en')[0]; assert.deepEqual([en.name, en.country], ['London', 'United Kingdom']);
});
test('按人口排、很近的算一个、坏数据跳过、最多 MAX 个', () => {
  const small = { name: '青岛', latitude: 41, longitude: 122, country: '中国', admin1: '辽宁' };
  const big = { name: '青岛市', latitude: 36.06, longitude: 120.38, country: '中国', admin1: '山东', population: 7172451 };
  const r = C.merge('青岛', [[small, { name: 'x', latitude: 'bad' }, null], [big, { ...big, latitude: 36.1, population: 1 }]]);
  assert.deepEqual(r.map(x => x.admin), ['山东', '辽宁']);
  assert.equal(C.merge('x', [Array.from({ length: 20 }, (_, i) => ({ name: 'x', latitude: i * 3, longitude: 0 }))]).length, C.MAX);
  assert.deepEqual(C.merge('没有', [null]), []);
});
test('搜索的写法和语言', () => {
  assert.deepEqual(C.queries(' 青岛 '), ['青岛', '青岛市']); assert.deepEqual(C.queries('胡志明市'), ['胡志明市']); assert.deepEqual(C.queries('London'), ['London']); assert.deepEqual(C.queries(''), []);
  assert.deepEqual([C.lang('伦敦', 'en'), C.lang('London', 'en'), C.lang('London', 'zh')], ['zh', 'en', 'zh']);
});
test('cleanGeo：不合格的不用；自带的坐标都有效', () => {
  assert.equal(C.cleanGeo(null), null); assert.equal(C.cleanGeo({ lat: 91, lon: 0 }), null); assert.equal(C.cleanGeo({ lat: '1', lon: 0 }), null);
  assert.deepEqual(C.cleanGeo({ lat: 1, lon: 2, name: 5, x: 1 }), { lat: 1, lon: 2, name: '' });
  for (const [k, v] of Object.entries(C.BUILTIN)) assert.ok(C.cleanGeo({ lat: v[0], lon: v[1] }) && /^[A-Z]{2}$/.test(v[2]) && v[3], k);
});
