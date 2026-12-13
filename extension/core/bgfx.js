/* 动态背景（HB-048）：不碰页面的纯逻辑，页面里是 HBBgfx。
 *
 *   HBBgfx.KINDS                     → ['none', 'drift', 'aurora', 'particles']（关、流光、极光、微粒）
 *   HBBgfx.state({ kind, reduced, hidden, safe })
 *                                    → 'off'（不建图层、不占资源）、'static'（只画一张静止的）、'paused'（停在当前画面）、'run'
 *                                      安全模式、不认识的、'none' → off；系统要求减少动态效果 → static；标签页在后台 → paused
 *   HBBgfx.dotCount(w, h)            → 微粒的个数：按面积算，8 到 60 个
 *   HBBgfx.makeDots(w, h, seed)      → 微粒（同一个 seed 结果一样）：{ x, y, r, vx, vy, a }，速度是每秒多少像素
 *   HBBgfx.step(dots, w, h, dt)      → 往前走 dt 秒（一次最多 0.1 秒，切回来时不会一下跳很远）；出了边就从另一边回来
 *   HBBgfx.due(last, now)            → 离上一帧够不够 1/30 秒（最多每秒 30 帧）
 *   HBBgfx.MAX_DPR                   → 画布最多按 1.5 倍像素画（高分屏上省一半以上的像素）
 */
(function (g) {
  'use strict';
  const KINDS = ['none', 'drift', 'aurora', 'particles'];
  const FPS = 30, MIN_DOTS = 8, MAX_DOTS = 60, DOT_AREA = 24000, MAX_DPR = 1.5, MAX_DT = 0.1;

  function state({ kind, reduced = false, hidden = false, safe = false } = {}) {
    if (safe || kind === 'none' || !KINDS.includes(kind)) return 'off';
    if (reduced) return 'static';
    if (hidden) return 'paused';
    return 'run';
  }
  function dotCount(w, h) {
    const n = Math.round((Math.max(0, +w || 0) * Math.max(0, +h || 0)) / DOT_AREA);
    return Math.max(MIN_DOTS, Math.min(MAX_DOTS, n));
  }
  /* mulberry32：小而够用的伪随机，同一个 seed 每次一样（测试和截图稳定） */
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function makeDots(w, h, seed = 1) {
    const r = rng(seed), out = [];
    for (let i = 0, n = dotCount(w, h); i < n; i++) out.push({ x: r() * w, y: r() * h, r: 1 + r() * 1.6, vx: (r() - 0.5) * 8, vy: -(3 + r() * 9), a: 0.25 + r() * 0.35 });
    return out;
  }
  function step(dots, w, h, dt) {
    dt = Math.max(0, Math.min(MAX_DT, +dt || 0));
    const pad = 4;
    for (const d of dots) {
      d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.y < -pad) d.y += h + 2 * pad; else if (d.y > h + pad) d.y -= h + 2 * pad;
      if (d.x < -pad) d.x += w + 2 * pad; else if (d.x > w + pad) d.x -= w + 2 * pad;
    }
    return dots;
  }
  const due = (last, now) => now - last >= 1000 / FPS - 1;

  const HBBgfx = { KINDS, FPS, MIN_DOTS, MAX_DOTS, MAX_DPR, MAX_DT, state, dotCount, makeDots, step, due };
  g.HBBgfx = HBBgfx;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBBgfx;
})(typeof globalThis !== 'undefined' ? globalThis : this);
