// tests/lib/json.mjs 的 toJson：和 JSON.stringify 输出一样，深层嵌套不会栈溢出
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toJson } from '../lib/json.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

test('和 JSON.stringify 一样：基本值、特殊值、转义', () => {
  const cases = [null, 0, -1.5, 1e21, NaN, Infinity, true, '', 'a"b\\c\n 😀', [], {}, [undefined, () => 1, Symbol('x'), null],
    { a: undefined, b: () => 1, c: 1, '': 2, 'k"': [1, { d: [] }] }, { date: new Date(Date.UTC(2026, 0, 2)), nested: { toJSON: () => 'x' } }, [[[[1]]]]];
  for (const v of cases) assert.equal(toJson(v), JSON.stringify(v));
  assert.equal(toJson(undefined), undefined);
});

test('和 JSON.stringify 一样：所有测试样本', () => {
  for (const f of readdirSync(FIX).filter(f => f.endsWith('.json'))) {
    const v = JSON.parse(readFileSync(join(FIX, f), 'utf8'));
    let want;
    try { want = JSON.stringify(v); } catch (_) { continue; } // 旧版 Node 自己序列化不了的深层样本，由下一个用例覆盖
    assert.equal(toJson(v), want, f);
  }
});

test('嵌套 20000 层也不会栈溢出', () => {
  let d = { id: 'x' };
  for (let i = 0; i < 20000; i++) d = { id: 'b' + i, kids: [d] };
  let want = '';
  for (let i = 19999; i >= 0; i--) want += `{"id":"b${i}","kids":[`;
  want += '{"id":"x"}' + ']}'.repeat(20000);
  assert.equal(toJson(d), want);
});
