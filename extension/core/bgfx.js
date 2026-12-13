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
 * HB-049：
 *   KINDS 加了 'silk'、'nebula'（内置的 Shader，丝绸、星云）和 'video'（我的视频）
 *   HBBgfx.state({ …, lowPower })    → 电量低又没充电时也只显示静止的
 *   HBBgfx.lowPower(battery)         → { charging, level }：没充电、电量不到 20% → true
 *   HBBgfx.SHADERS / VERT            → 内置的着色器源码（写死在这里，不读别处的代码，用户也不能自己写）
 *   HBBgfx.shaderSize(w, h)          → Shader 画布按一半分辨率画，最宽 960
 *   HBBgfx.rgb(str)                  → '#rgb'、'#rrggbb'、'rgb(…)'、'rgba(…)' → [r, g, b]（0～1），看不懂的 → null
 *   HBBgfx.checkVideo({ type, size }) → ''（可以）、'type'（只收 MP4 和 WebM）、'size'（最大 100 MB）、'empty'
 */
(function (g) {
  'use strict';
  const KINDS = ['none', 'drift', 'aurora', 'particles', 'silk', 'nebula', 'video'];
  const SHADER_KINDS = ['silk', 'nebula'];
  const FPS = 30, MIN_DOTS = 8, MAX_DOTS = 60, DOT_AREA = 24000, MAX_DPR = 1.5, MAX_DT = 0.1;

  function state({ kind, reduced = false, hidden = false, safe = false, lowPower = false } = {}) {
    if (safe || kind === 'none' || !KINDS.includes(kind)) return 'off';
    if (reduced || lowPower) return 'static';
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

  const lowPower = (b) => !!b && b.charging === false && typeof b.level === 'number' && b.level < 0.2;

  /* ---------- 内置 Shader（HB-049） ----------
     输出带透明度的颜色（预乘），叠在原来的背景上，图片背景也看得见；u_a 是强调色，u_c 是第二种颜色 */
  const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const HEAD = 'precision mediump float;uniform vec2 u_r;uniform float u_t;uniform vec3 u_a;uniform vec3 u_c;';
  const SHADERS = {
    silk: HEAD + `void main(){
      vec2 p=(gl_FragCoord.xy/u_r)*2.-1.;p.x*=u_r.x/u_r.y;
      float v=sin(p.x*1.6+u_t*.07+sin(p.y*1.3+u_t*.05)*1.4)+sin(p.y*2.1-u_t*.06+sin(p.x*.9-u_t*.04)*1.2);
      v=v*.25+.5;
      float k=smoothstep(.2,.95,v)*.24,j=smoothstep(.55,1.,1.-v)*.12;
      vec3 c=u_a*k+u_c*j;float al=k+j;
      gl_FragColor=vec4(c,al);}`,
    nebula: HEAD + `float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}
      float fbm(vec2 p){float s=0.,m=.5;for(int i=0;i<4;i++){s+=m*n(p);p*=2.02;m*=.5;}return s;}
      void main(){
      vec2 p=gl_FragCoord.xy/u_r.y*1.6;
      float v=fbm(p+vec2(u_t*.012,u_t*.008)+fbm(p*.8-u_t*.01));
      float k=smoothstep(.35,.85,v)*.26,j=smoothstep(.6,.95,v)*.14;
      vec3 c=u_a*k+u_c*j;float al=k+j;
      gl_FragColor=vec4(c,al);}`,
  };
  const SHADER_SCALE = 0.5, SHADER_MAX_W = 960;
  function shaderSize(w, h) {
    w = Math.max(1, +w || 1); h = Math.max(1, +h || 1);
    const s = Math.min(SHADER_SCALE, SHADER_MAX_W / w);
    return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
  }
  function rgb(str) {
    const s = String(str || '').trim();
    let m = /^#([0-9a-f]{3})$/i.exec(s);
    if (m) return [...m[1]].map(c => parseInt(c + c, 16) / 255);
    m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(s);
    if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255);
    m = /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/i.exec(s);
    if (m) return [m[1], m[2], m[3]].map(x => Math.max(0, Math.min(255, +x)) / 255);
    return null;
  }

  /* ---------- 我的视频（HB-049） ---------- */
  const VIDEO_TYPES = ['video/mp4', 'video/webm'], MAX_VIDEO = 100 * 1024 * 1024;
  function checkVideo(f) {
    if (!f || !(f.size > 0)) return 'empty';
    if (!VIDEO_TYPES.includes(String(f.type || '').toLowerCase())) return 'type';
    if (f.size > MAX_VIDEO) return 'size';
    return '';
  }

  const HBBgfx = { KINDS, SHADER_KINDS, FPS, MIN_DOTS, MAX_DOTS, MAX_DPR, MAX_DT, state, dotCount, makeDots, step, due,
    lowPower, VERT, SHADERS, SHADER_SCALE, SHADER_MAX_W, shaderSize, rgb, VIDEO_TYPES, MAX_VIDEO, checkVideo };
  g.HBBgfx = HBBgfx;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBBgfx;
})(typeof globalThis !== 'undefined' ? globalThis : this);
