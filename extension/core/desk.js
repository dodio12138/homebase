/* 阅读台、项目卡、专注计时（HB-050）：不碰页面和存储的纯逻辑，页面里是 HBDesk。
 *
 * 阅读台（读的是「继续工作」的稍后读，HB-033）：
 *   HBDesk.queue(later, order)       → 没读的，按顺序：'pinned'（固定的在前，再按加入时间新的在前，默认）、'oldest'、'newest'
 *   HBDesk.weekDone(later, now)      → 这周（周一 0 点起，本机时间）标为已读的篇数
 *
 * 项目卡（内容存在模块里，跟着布局走）：{ name, status, next, due, steps: [{ id, t, done }], links: [{ t, u }] }
 *   HBDesk.project(raw)              → 校验并补齐（不修改输入）；名字 60、下一步 200、每一步 120 个字；最多 30 步、8 个链接；链接只收 http(s)
 *   HBDesk.progress(p)               → { done, total, pct }
 *   HBDesk.addStep / toggleStep / removeStep / moveStep / addLink / removeLink → 新的项目（不修改输入）；做不了时返回 null
 *   HBDesk.dueIn(p, now)             → 离截止日期还有几天（今天是 0，过了是负数）；没写是 null
 *
 * 专注计时（状态存在这台电脑，按模块 id；全部基于时间戳，页面关了、电脑睡了、开几个标签页都对得上）：
 *   状态：{ phase: 'idle' | 'run' | 'pause' | 'done', kind: 'work' | 'break', endsAt, left, total, day, count }
 *   HBDesk.timer(raw, now)           → 校验并补齐；跨了一天 count 清零
 *   HBDesk.timerView(st, now)        → { phase, kind, left, total, count }：run 时 left = endsAt - now（不会小于 0，
 *                                      也不会大于 total：电脑时间往回调了也不会多出来）；到时间了 phase 当作 'done'
 *   HBDesk.start(st, now, mins, kind) / pause / resume / reset / settle(st, now)
 *                                    → 新的状态；settle：到时间的 run 变成 done，专注的那次计入今天的 count（只计一次）
 */
(function (g) {
  'use strict';
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const DAY = 86400e3;

  /* ---------- 阅读台 ---------- */
  function queue(later, order = 'pinned') {
    const list = (Array.isArray(later) ? later : []).filter(x => isObj(x) && !x.done);
    if (order === 'oldest') return list.sort((a, b) => (a.at || 0) - (b.at || 0));
    if (order === 'newest') return list.sort((a, b) => (b.at || 0) - (a.at || 0));
    return list.sort((a, b) => (!!b.pinned - !!a.pinned) || (b.at || 0) - (a.at || 0));
  }
  function weekStart(now) {
    const d = new Date(now), wd = (d.getDay() + 6) % 7; // 周一是 0
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - wd).getTime();
  }
  function weekDone(later, now) {
    const from = weekStart(now);
    return (Array.isArray(later) ? later : []).filter(x => isObj(x) && x.done && Number.isFinite(x.doneAt) && x.doneAt >= from && x.doneAt <= now + 60e3).length;
  }

  /* ---------- 项目卡 ---------- */
  const MAX_NAME = 60, MAX_NEXT = 200, MAX_STEP = 120, MAX_STEPS = 30, MAX_LINKS = 8, MAX_LINK_T = 60, MAX_URL = 2048;
  const STATUS = ['active', 'paused', 'done'];
  const isWeb = (u) => {
    if (typeof u !== 'string' || u.length > MAX_URL || !/^https?:\/\//i.test(u)) return false;
    try { const x = new URL(u); return !!x.hostname && !x.username && !x.password; } catch (_) { return false; }
  };
  const DUE = /^\d{4}-\d{2}-\d{2}$/;
  const sid = (taken) => { let id; do id = 's' + Math.random().toString(36).slice(2, 8); while (taken.has(id)); return id; };
  function project(raw) {
    const r = isObj(raw) ? raw : {};
    const ids = new Set();
    const steps = (Array.isArray(r.steps) ? r.steps : []).filter(isObj).map(s => ({ id: s.id, t: str(s.t, MAX_STEP), done: s.done === true }))
      .filter(s => s.t).slice(0, MAX_STEPS)
      .map(s => { const id = typeof s.id === 'string' && /^[\w-]{1,20}$/.test(s.id) && !ids.has(s.id) ? s.id : sid(ids); ids.add(id); return { ...s, id }; });
    const links = (Array.isArray(r.links) ? r.links : []).filter(l => isObj(l) && isWeb(l.u)).slice(0, MAX_LINKS).map(l => ({ t: str(l.t, MAX_LINK_T), u: l.u }));
    let due = typeof r.due === 'string' && DUE.test(r.due) ? r.due : '';
    if (due && isNaN(new Date(due + 'T00:00:00').getTime())) due = '';
    return { name: str(r.name, MAX_NAME), status: STATUS.includes(r.status) ? r.status : 'active', next: str(r.next, MAX_NEXT), due, steps, links };
  }
  function progress(p) {
    const s = project(p).steps, done = s.filter(x => x.done).length;
    return { done, total: s.length, pct: s.length ? Math.round(done / s.length * 100) : 0 };
  }
  function addStep(p, t) {
    const q = project(p), text = str(t, MAX_STEP);
    if (!text || q.steps.length >= MAX_STEPS) return null;
    q.steps.push({ id: sid(new Set(q.steps.map(s => s.id))), t: text, done: false });
    return q;
  }
  const withStep = (p, id, fn) => { const q = project(p), i = q.steps.findIndex(s => s.id === id); if (i < 0) return null; fn(q, i); return q; };
  const toggleStep = (p, id) => withStep(p, id, (q, i) => { q.steps[i].done = !q.steps[i].done; });
  const removeStep = (p, id) => withStep(p, id, (q, i) => { q.steps.splice(i, 1); });
  const moveStep = (p, id, by) => withStep(p, id, (q, i) => { const j = Math.max(0, Math.min(q.steps.length - 1, i + by)); const [s] = q.steps.splice(i, 1); q.steps.splice(j, 0, s); });
  function addLink(p, { t = '', u = '' } = {}) {
    const q = project(p), url = String(u || '').trim();
    if (!isWeb(url) || q.links.length >= MAX_LINKS) return null;
    q.links.push({ t: str(t, MAX_LINK_T), u: url });
    return q;
  }
  function removeLink(p, i) { const q = project(p); if (!(i >= 0 && i < q.links.length)) return null; q.links.splice(i, 1); return q; }
  function dueIn(p, now) {
    const d = project(p).due;
    if (!d) return null;
    const [y, m, dd] = d.split('-').map(Number), n = new Date(now);
    return Math.round((new Date(y, m - 1, dd).getTime() - new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime()) / DAY);
  }

  /* ---------- 专注计时 ---------- */
  const PHASES = ['idle', 'run', 'pause', 'done'], KINDS = ['work', 'break'], MAX_MIN = 180;
  const dayOf = (now) => { const d = new Date(now); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  const num = (v, lo, hi, dflt) => Number.isFinite(v) && v >= lo && v <= hi ? v : dflt;
  function timer(raw, now) {
    const r = isObj(raw) ? raw : {};
    const st = {
      phase: PHASES.includes(r.phase) ? r.phase : 'idle', kind: KINDS.includes(r.kind) ? r.kind : 'work',
      total: num(r.total, 1e3, MAX_MIN * 60e3, 25 * 60e3), endsAt: num(r.endsAt, 0, 8.64e15, 0), left: num(r.left, 0, MAX_MIN * 60e3, 0),
      day: num(r.day, 0, 99991231, 0), count: Math.floor(num(r.count, 0, 999, 0)),
    };
    if (st.phase === 'run' && !st.endsAt) st.phase = 'idle';
    if (st.day !== dayOf(now)) { st.day = dayOf(now); st.count = 0; }
    return st;
  }
  function timerView(raw, now) {
    const st = timer(raw, now);
    let left = st.phase === 'run' ? st.endsAt - now : st.phase === 'pause' ? st.left : st.phase === 'done' ? 0 : st.total;
    left = Math.max(0, Math.min(st.total, left));
    const phase = st.phase === 'run' && left <= 0 ? 'done' : st.phase;
    return { phase, kind: st.kind, left, total: st.total, count: st.count + (st.phase === 'run' && phase === 'done' && st.kind === 'work' ? 1 : 0) };
  }
  function start(raw, now, mins = 25, kind = 'work') {
    const st = timer(raw, now), total = Math.round(num(+mins, 1 / 60, MAX_MIN, 25) * 60e3);
    return { ...st, phase: 'run', kind: KINDS.includes(kind) ? kind : 'work', total, endsAt: now + total, left: 0 };
  }
  function pause(raw, now) {
    const v = timerView(raw, now), st = timer(raw, now);
    if (st.phase !== 'run' || v.phase === 'done') return settle(raw, now);
    return { ...st, phase: 'pause', left: v.left, endsAt: 0 };
  }
  function resume(raw, now) {
    const st = timer(raw, now);
    if (st.phase !== 'pause') return st;
    return { ...st, phase: 'run', endsAt: now + st.left, left: 0 };
  }
  function reset(raw, now) { const st = timer(raw, now); return { ...st, phase: 'idle', endsAt: 0, left: 0 }; }
  function settle(raw, now) {
    const st = timer(raw, now);
    if (st.phase !== 'run' || st.endsAt > now) return st;
    return { ...st, phase: 'done', endsAt: 0, left: 0, count: st.count + (st.kind === 'work' ? 1 : 0) };
  }

  const HBDesk = { queue, weekStart, weekDone, MAX_NAME, MAX_NEXT, MAX_STEP, MAX_STEPS, MAX_LINKS, STATUS, isWeb, project, progress,
    addStep, toggleStep, removeStep, moveStep, addLink, removeLink, dueIn, PHASES, KINDS, MAX_MIN, dayOf, timer, timerView, start, pause, resume, reset, settle, clone };
  g.HBDesk = HBDesk;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBDesk;
})(typeof globalThis !== 'undefined' ? globalThis : this);
