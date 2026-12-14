/* 习惯追踪（HB-052 拆出来的第一项）：不碰页面和存储的纯逻辑，页面里是 HBHabit。
 *
 * 内容存在模块里，跟着布局走（同步、备份、撤销都和别的模块一样）：
 *   b.habits = [{ id, t, log }]，b.logEnd = 'YYYY-MM-DD'
 *   log 是最近 WINDOW 天的打卡记录：第 k 天（logEnd 往前数 k 天，0 是 logEnd 那天）在第 ⌊k/4⌋ 个十六进制字符的第 k%4 位；
 *   末尾的 0 去掉。一个习惯最多约 93 个字符，12 个习惯加起来也只有一两 KB，不会把同步空间用完。
 *
 * 日子用「天号」表示：本机日期对应的 UTC 0 点 / 一天的毫秒数，跨夏令时也是整数。
 *   HBHabit.dayNum(now) / dayStr(n) / strDay('YYYY-MM-DD')
 *   HBHabit.read(b)                  → [{ id, t, days: Set<天号> }]（校验并补齐，不修改输入；名字 40 个字，最多 12 个）
 *   HBHabit.write(list, today)       → { habits, logEnd }：只留 today 往前 WINDOW 天之内的，以后的日子去掉
 *   HBHabit.add / rename / remove / move / toggle → 新的列表（不修改输入）；做不了时返回 null
 *     rename 成空字符串就是删掉；toggle 只能改 today 往前 WINDOW 天之内、不晚于今天的日子
 *   HBHabit.streak(days, today)      → 连续打卡天数：今天打了从今天往前数，没打从昨天往前数（今天还没过完，不算断）
 *   HBHabit.best(days)               → 记录里最长的连续天数
 *   HBHabit.count(days, today, n)    → 最近 n 天（含今天）打了几天
 */
(function (g) {
  'use strict';
  const DAY = 86400e3, WINDOW = 371, MAX_HABITS = 12, MAX_NAME = 40;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const str = (v, n) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '';
  const DATE = /^\d{4}-\d{2}-\d{2}$/;

  const dayNum = (now) => { const d = new Date(now); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
  const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  function strDay(s) {
    if (typeof s !== 'string' || !DATE.test(s)) return null;
    const n = Date.parse(s + 'T00:00:00Z');
    return Number.isFinite(n) && dayStr(n / DAY) === s ? n / DAY : null; // 2026-02-30 这种不收
  }

  function decode(hex, end) {
    const days = new Set();
    if (typeof hex !== 'string' || end == null) return days;
    const s = hex.slice(0, Math.ceil(WINDOW / 4));
    for (let i = 0; i < s.length; i++) {
      const v = parseInt(s[i], 16);
      if (!(v >= 0)) return new Set(); // 有不是十六进制的字符：这条记录坏了，当作没有
      for (let j = 0; j < 4; j++) if (v & (1 << j) && 4 * i + j < WINDOW) days.add(end - (4 * i + j));
    }
    return days;
  }
  function encode(days, end) {
    const nib = new Array(Math.ceil(WINDOW / 4)).fill(0);
    for (const d of days) { const k = end - d; if (k >= 0 && k < WINDOW) nib[k >> 2] |= 1 << (k & 3); }
    return nib.map(v => v.toString(16)).join('').replace(/0+$/, '');
  }

  const hid = (taken) => { let id; do id = 'h' + Math.random().toString(36).slice(2, 8); while (taken.has(id)); return id; };
  function read(b) {
    const r = isObj(b) ? b : {}, end = strDay(r.logEnd), ids = new Set();
    return (Array.isArray(r.habits) ? r.habits : []).filter(isObj)
      .map(h => ({ id: h.id, t: str(h.t, MAX_NAME), log: h.log })).filter(h => h.t).slice(0, MAX_HABITS)
      .map(h => {
        const id = typeof h.id === 'string' && /^[\w-]{1,20}$/.test(h.id) && !ids.has(h.id) ? h.id : hid(ids);
        ids.add(id);
        return { id, t: h.t, days: decode(h.log, end) };
      });
  }
  function write(list, today) {
    return {
      habits: (list || []).map(h => ({ id: h.id, t: h.t, log: encode([...h.days].filter(d => d <= today), today) })),
      logEnd: dayStr(today),
    };
  }
  const copy = (list) => (list || []).map(h => ({ ...h, days: new Set(h.days) }));

  function add(list, t) {
    const name = str(t, MAX_NAME), q = copy(list);
    if (!name || q.length >= MAX_HABITS) return null;
    q.push({ id: hid(new Set(q.map(h => h.id))), t: name, days: new Set() });
    return q;
  }
  const withHabit = (list, id, fn) => { const q = copy(list), i = q.findIndex(h => h.id === id); if (i < 0) return null; return fn(q, i) === false ? null : q; };
  const remove = (list, id) => withHabit(list, id, (q, i) => { q.splice(i, 1); });
  const rename = (list, id, t) => { const name = str(t, MAX_NAME); return name ? withHabit(list, id, (q, i) => { q[i].t = name; }) : remove(list, id); };
  const move = (list, id, by) => withHabit(list, id, (q, i) => { const j = Math.max(0, Math.min(q.length - 1, i + by)); const [h] = q.splice(i, 1); q.splice(j, 0, h); });
  function toggle(list, id, day, today) {
    if (!Number.isInteger(day) || day > today || today - day >= WINDOW) return null;
    return withHabit(list, id, (q, i) => { const s = q[i].days; if (s.has(day)) s.delete(day); else s.add(day); });
  }

  function streak(days, today) {
    let d = days.has(today) ? today : today - 1, n = 0;
    while (days.has(d)) { n++; d--; }
    return n;
  }
  function best(days) {
    let top = 0;
    for (const d of days) if (!days.has(d - 1)) { let n = 1; while (days.has(d + n)) n++; if (n > top) top = n; }
    return top;
  }
  function count(days, today, n) { let c = 0; for (let d = today - n + 1; d <= today; d++) if (days.has(d)) c++; return c; }

  const HBHabit = { DAY, WINDOW, MAX_HABITS, MAX_NAME, dayNum, dayStr, strDay, decode, encode, read, write, add, rename, remove, move, toggle, streak, best, count };
  g.HBHabit = HBHabit;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBHabit;
})(typeof globalThis !== 'undefined' ? globalThis : this);
