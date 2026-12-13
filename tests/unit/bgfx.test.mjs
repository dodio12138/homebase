// 动态背景（HB-048）的纯逻辑
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const F = require('../../extension/core/bgfx.js');

test('state：关、安全模式、不认识的 → off；减少动态 → static；后台 → paused；其他 → run', () => {
  assert.deepEqual(F.KINDS, ['none', 'drift', 'aurora', 'particles', 'silk', 'nebula', 'video']);
  assert.deepEqual(F.SHADER_KINDS, ['silk', 'nebula']);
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

test('电量低（HB-049）：没充电、不到 20% → 静止；充着电、电量够、不知道 → 照常', () => {
  assert.equal(F.lowPower({ charging: false, level: 0.15 }), true);
  assert.equal(F.lowPower({ charging: false, level: 0.2 }), false);
  assert.equal(F.lowPower({ charging: true, level: 0.05 }), false);
  assert.equal(F.lowPower({ level: 0.05 }), false);
  assert.equal(F.lowPower(null), false);
  assert.equal(F.state({ kind: 'silk', lowPower: true }), 'static');
  assert.equal(F.state({ kind: 'video', lowPower: true, hidden: true }), 'static');
  assert.equal(F.state({ kind: 'nebula', lowPower: false }), 'run');
  assert.equal(F.state({ kind: 'video', safe: true }), 'off');
});

test('Shader（HB-049）：两个内置的都在、都只用自己的输入；一半分辨率、最宽 960', () => {
  assert.deepEqual(Object.keys(F.SHADERS), F.SHADER_KINDS);
  for (const [k, src] of Object.entries(F.SHADERS)) {
    assert.match(src, /^precision mediump float;/, k);
    assert.match(src, /gl_FragColor=vec4\(c,al\)/, k + '：输出带透明度');
    assert.doesNotMatch(src, /texture2D|sampler/, k + '：不读图片');
    assert.ok(src.length < 2000, k);
  }
  assert.match(F.VERT, /gl_Position/);
  assert.deepEqual(F.shaderSize(1280, 800), { w: 640, h: 400 });
  assert.deepEqual(F.shaderSize(2560, 1440), { w: 960, h: 540 });
  assert.deepEqual(F.shaderSize(5120, 2880), { w: 960, h: 540 });
  assert.deepEqual(F.shaderSize(0, NaN), { w: 1, h: 1 });
});

test('颜色（HB-049）', () => {
  const r = (x) => x && x.map(v => Math.round(v * 255));
  assert.deepEqual(r(F.rgb('#199da9')), [25, 157, 169]);
  assert.deepEqual(r(F.rgb(' #ABC ')), [170, 187, 204]);
  assert.deepEqual(r(F.rgb('#199da980')), [25, 157, 169]);
  assert.deepEqual(r(F.rgb('rgb(25, 157, 169)')), [25, 157, 169]);
  assert.deepEqual(r(F.rgb('rgba(25,157,169,0.5)')), [25, 157, 169]);
  assert.deepEqual(r(F.rgb('rgb(300 0 0)')), [255, 0, 0]);
  for (const x of ['red', '', null, '#12', 'hsl(0,0%,0%)']) assert.equal(F.rgb(x), null, String(x));
});

test('视频（HB-049）：只收 MP4 和 WebM，最大 100 MB，不能是空的', () => {
  assert.equal(F.checkVideo({ type: 'video/mp4', size: 5e6 }), '');
  assert.equal(F.checkVideo({ type: 'VIDEO/WEBM', size: 1 }), '');
  assert.equal(F.checkVideo({ type: 'video/mp4', size: F.MAX_VIDEO }), '');
  assert.equal(F.checkVideo({ type: 'video/mp4', size: F.MAX_VIDEO + 1 }), 'size');
  assert.equal(F.checkVideo({ type: 'video/quicktime', size: 10 }), 'type');
  assert.equal(F.checkVideo({ type: 'image/gif', size: 10 }), 'type');
  assert.equal(F.checkVideo({ type: '', size: 10 }), 'type');
  assert.equal(F.checkVideo({ type: 'video/mp4', size: 0 }), 'empty');
  assert.equal(F.checkVideo(null), 'empty');
  assert.equal(F.MAX_VIDEO, 100 * 1024 * 1024);
});
