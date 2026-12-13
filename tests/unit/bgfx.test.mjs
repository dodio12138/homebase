// 动态背景（HB-048）的纯逻辑
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const F = require('../../extension/core/bgfx.js');

test('state：关、安全模式、不认识的 → off；减少动态 → static；后台 → paused；其他 → run', () => {
  assert.deepEqual(F.KINDS, ['none', 'drift', 'aurora', 'particles']);
  assert.equal(F.state({ kind: 'none' }), 'off');
  assert.equal(F.state({ kind: 'xyz' }), 'off');
  assert.equal(F.state({}), 'off');
  assert.equal(F.state({ kind: 'drift', safe: true }), 'off');
  assert.equal(F.state({ kind: 'drift', safe: true, reduced: true }), 'off');
  assert.equal(F.state({ kind: 'drift', reduced: true, hidden: true }), 'static', '减少动态优先于后台');
  assert.equal(F.state({ kind: 'particles', hidden: true }), 'paused');
  for (const k of ['drift', 'aurora', 'particles']) assert.equal(F.state({ kind: k }), 'run');
});

test('微粒：个数按面积算（8 到 60）；同一个 seed 一样；速度不大', () => {
  assert.equal(F.dotCount(0, 0), 8);
  assert.equal(F.dotCount(1280, 800), Math.round(1280 * 800 / 24000));
  assert.equal(F.dotCount(5120, 2880), 60);
  assert.equal(F.dotCount(NaN, 'x'), 8);
  const a = F.makeDots(1280, 800, 3), b = F.makeDots(1280, 800, 3), c = F.makeDots(1280, 800, 4);
  assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  for (const d of a) {
    assert.ok(d.x >= 0 && d.x <= 1280 && d.y >= 0 && d.y <= 800);
    assert.ok(d.r >= 1 && d.r <= 2.6 && d.a >= 0.25 && d.a <= 0.6);
    assert.ok(Math.abs(d.vx) <= 4 && d.vy <= -3 && d.vy >= -12, JSON.stringify(d));
  }
});

test('step：按时间走；一次最多走 0.1 秒；出边从另一边回来', () => {
  const d = [{ x: 100, y: 100, r: 1, vx: 10, vy: -10, a: 0.5 }];
  F.step(d, 200, 200, 0.05);
  assert.deepEqual([d[0].x, d[0].y], [100.5, 99.5]);
  F.step(d, 200, 200, 30); // 切回来时隔了 30 秒
  assert.deepEqual([d[0].x, d[0].y], [101.5, 98.5]);
  F.step(d, 200, 200, -1); F.step(d, 200, 200, NaN);
  assert.deepEqual([d[0].x, d[0].y], [101.5, 98.5]);
  const e = [{ x: 205, y: -5, r: 1, vx: 0, vy: 0, a: 1 }];
  F.step(e, 200, 200, 0.01);
  assert.ok(e[0].x < 0 && e[0].y > 200, JSON.stringify(e));
  const many = F.makeDots(800, 600, 1);
  for (let i = 0; i < 2000; i++) F.step(many, 800, 600, 0.1);
  for (const p of many) assert.ok(p.x >= -4 && p.x <= 804 && p.y >= -4 && p.y <= 604, '一直在画面附近');
});

test('due：最多每秒 30 帧', () => {
  assert.equal(F.due(0, 10), false);
  assert.equal(F.due(0, 32.4), true);
  assert.equal(F.due(1000, 1033), true);
  let frames = 0, last = 0;
  for (let t = 0; t <= 1000; t += 1000 / 120) if (F.due(last, t)) { frames++; last = t; } // 120 Hz 屏幕
  assert.ok(frames >= 28 && frames <= 31, String(frames));
  assert.equal(F.MAX_DPR, 1.5);
});
