/* 只读数据卡（HB-046）：读一个网址的 JSON 或文字，交给自定义卡片（core/widget.js）的 src 显示。
 * 这里只放不碰浏览器的规则：网址检查、要申请的网站、刷新间隔、缓存的新旧和大小、把回应整理成 src。真正的请求在 app.js（HBNet.fetchChecked）。
 *
 *   HBData.cleanUrl(u)        → 规范的网址，或 ''：只能 http / https，不能带用户名密码，不超过 MAX_URL
 *   HBData.originOf(u)        → 'https://host/*'（chrome.permissions 用），网址不对是 ''
 *   HBData.refreshMs(min)     → 刷新间隔（毫秒），按 REFRESH 里最接近的档，至少 5 分钟
 *   HBData.key(url, as)       → 缓存里的键
 *   HBData.isFresh(rec, ms, now) → 缓存还新不新（时间在未来太多的也算旧）
 *   HBData.shape(raw, as)     → src：JSON 原样；文字是 { text, lines }
 *   HBData.put(cache, key, rec, now) → 新的缓存对象：单条超过 MAX_BYTES 不存；总共最多 MAX_ENTRIES 条、MAX_CACHE 字节，先丢最旧的
 *   HBData.FETCH              → 请求的固定选项：不带 Cookie、不带来源网址、不用浏览器缓存
 * HB-047：
 *   HBData.secretIn(u)        → 地址里像密钥的部分（token=、key=、私密日历的 /private-…），没有是 ''
 *   HBData.fill(u, secret)    → { url, error }：地址里的 {key} 换成本机保存的密钥（密钥不进布局，所以不同步、不导出）；
 *                               error：'need-key'（要密钥但没填）、'key-in-host'（{key} 不能在网站名里）、'secret'（地址里直接写了密钥）、'url'
 *   HBData.parseIcs(text, now, { days, max }) → { events: [{ title, start, end, allDay, location }], count }：
 *                               从今天 0 点起 days 天内的日程，按开始时间排；重复的（RRULE 的 DAILY / WEEKLY / MONTHLY / YEARLY，
 *                               INTERVAL、COUNT、UNTIL、WEEKLY 的 BYDAY）展开，EXDATE 去掉
 * 页面里是 HBData；Node 里 require。 */
(function (g) {
  'use strict';
  const MAX_BYTES = 256 * 1024, MAX_CACHE = 2 * 1024 * 1024, MAX_ENTRIES = 40, MAX_URL = 500, MAX_LINES = 500, TIMEOUT = 10000;
  const REFRESH = [5, 15, 30, 60, 180, 360, 1440]; // 分钟
  const AS = ['json', 'text', 'ics'];
  const FETCH = Object.freeze({ credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache', redirect: 'follow' });
  const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

  function cleanUrl(u) {
    if (typeof u !== 'string') return '';
    u = u.trim();
    if (!u || u.length > MAX_URL || /\s/.test(u) || !/^https?:\/\//i.test(u)) return '';
    let x; try { x = new URL(u); } catch (_) { return ''; }
    if (!/^https?:$/.test(x.protocol) || x.username || x.password || !x.hostname) return '';
    x.hash = '';
    return x.href;
  }
  function originOf(u) { const c = cleanUrl(u); return c ? new URL(c).origin + '/*' : ''; }
  function refreshMs(min) {
    const n = +min;
    if (!Number.isFinite(n) || n <= 0) return 30 * 60e3;
    let best = REFRESH[0];
    for (const r of REFRESH) if (Math.abs(r - n) < Math.abs(best - n)) best = r;
    return best * 60e3;
  }
  const key = (url, as) => (AS.includes(as) ? as : 'json') + ' ' + url;
  function isFresh(rec, ms, now) {
    if (!isObj(rec) || typeof rec.at !== 'number') return false;
    if (rec.at > now + 60e3) return false; // 电脑时间被调过：存的时间在未来
    return now - rec.at < ms;
  }
  function shape(raw, as, now) {
    if (as === 'ics') return parseIcs(String(raw == null ? '' : raw), typeof now === 'number' ? now : Date.now());
    if (as === 'text') {
      const text = String(raw == null ? '' : raw);
      return { text, lines: text.split(/\r?\n/).slice(0, MAX_LINES) };
    }
    return raw === undefined ? null : raw;
  }
  const bytesOf = (x) => { try { return new TextEncoder().encode(JSON.stringify(x)).length; } catch (_) { return Infinity; } };
  function put(cache, k, rec, now) {
    const out = {};
    const size = bytesOf(rec.data);
    const list = Object.entries(isObj(cache) ? cache : {}).filter(([kk, v]) => kk !== k && isObj(v) && typeof v.at === 'number');
    if (size <= MAX_BYTES) list.push([k, { at: typeof rec.at === 'number' ? rec.at : now, data: rec.data, bytes: size }]);
    list.sort((a, b) => b[1].at - a[1].at); // 新的在前
    let total = 0, n = 0;
    for (const [kk, v] of list) {
      const b = typeof v.bytes === 'number' ? v.bytes : bytesOf(v.data);
      if (n >= MAX_ENTRIES || total + b > MAX_CACHE) continue;
      out[kk] = { at: v.at, data: v.data, bytes: b }; total += b; n++;
    }
    return out;
  }

  /* ---------- 密钥（HB-047） ---------- */
  const SECRET_KEYS = /^(token|access_token|accesstoken|auth|auth_token|apikey|api_key|key|secret|client_secret|password|passwd|pwd|sig|signature|private_token)$/i;
  function secretIn(u) {
    if (typeof u !== 'string') return '';
    let x; try { x = new URL(u.trim()); } catch (_) { return ''; }
    for (const [k, v] of x.searchParams) if (SECRET_KEYS.test(k) && v && v !== '{key}') return k;
    if (/\/private-[0-9a-f]{8,}/i.test(x.pathname)) return 'private';
    return '';
  }
  function fill(u, secret) {
    if (typeof u !== 'string') return { url: '', error: 'url' };
    u = u.trim();
    const has = u.includes('{key}');
    if (has) {
      let host = ''; try { host = new URL(u.replace(/\{key\}/g, 'K')).host; } catch (_) { return { url: '', error: 'url' }; }
      const raw = u.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0];
      if (raw.includes('{key}')) return { url: '', error: 'key-in-host' };
      if (!host) return { url: '', error: 'url' };
    }
    const s = secretIn(u);
    if (s) return { url: '', error: 'secret', arg: s };
    if (has && !(typeof secret === 'string' && secret.trim())) return { url: '', error: 'need-key' };
    const url = cleanUrl(has ? u.split('{key}').join(encodeURIComponent(secret.trim())) : u);
    return url ? { url } : { url: '', error: 'url' };
  }

  /* ---------- ICS 日历（HB-047） ---------- */
  const DAY = 86400e3, MAX_EVENTS = 200, MAX_EXPAND = 2000;
  function icsLines(text) {
    const out = [];
    for (const l of text.split(/\r?\n/)) {
      if (/^[ \t]/.test(l) && out.length) out[out.length - 1] += l.slice(1); // 折行：下一行开头是空格或 Tab
      else if (l) out.push(l);
    }
    return out;
  }
  const unesc = (s) => s.replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
  /* 'DTSTART;TZID=…:20261214T090000' → { t, allDay }；带 Z 的是 UTC，其他（TZID、没写时区）按本机时间 */
  function icsTime(params, v) {
    let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    if (m || /VALUE=DATE(?!-)/i.test(params) && (m = /^(\d{4})(\d{2})(\d{2})/.exec(v))) return { t: new Date(+m[1], +m[2] - 1, +m[3]).getTime(), allDay: true };
    m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
    if (!m) return null;
    const a = [+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)];
    return { t: m[7] ? Date.UTC(...a) : new Date(...a).getTime(), allDay: false };
  }
  const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  function rrule(s) {
    const r = {};
    for (const p of s.split(';')) { const [k, v] = p.split('='); if (k && v) r[k.toUpperCase()] = v; }
    return r;
  }
  /* 一个重复日程在 [from, to) 里的开始时间（最多展开 MAX_EXPAND 次） */
  function expand(ev, from, to) {
    const r = ev.rrule, out = [];
    if (!r) return ev.start < to ? [ev.start] : [];
    const freq = r.FREQ, iv = Math.max(1, Math.min(1000, parseInt(r.INTERVAL, 10) || 1));
    const count = r.COUNT ? Math.max(1, Math.min(MAX_EXPAND, parseInt(r.COUNT, 10) || 1)) : Infinity;
    const until = r.UNTIL ? (icsTime('', r.UNTIL) || { t: Infinity }).t + (/T/.test(r.UNTIL) ? 0 : DAY - 1) : Infinity;
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return ev.start < to ? [ev.start] : [];
    const d0 = new Date(ev.start);
    const days = freq === 'WEEKLY' && r.BYDAY ? r.BYDAY.split(',').map(x => WD[x.trim().slice(-2).toUpperCase()]).filter(x => x !== undefined) : null;
    let n = 0, k0 = 0;
    // 很早以前开始、没有 COUNT 的：直接跳到 from 附近再展开（COUNT 要从头数，不跳）
    if (count === Infinity && ev.start < from) {
      const span = freq === 'DAILY' ? iv * DAY : freq === 'WEEKLY' ? iv * 7 * DAY : 0;
      if (span) k0 = Math.max(0, Math.floor((from - ev.start) / span) - 1);
      else if (freq === 'MONTHLY') k0 = Math.max(0, Math.floor(((new Date(from).getFullYear() - d0.getFullYear()) * 12 + new Date(from).getMonth() - d0.getMonth()) / iv) - 1);
      else k0 = Math.max(0, Math.floor((new Date(from).getFullYear() - d0.getFullYear()) / iv) - 1);
    }
    const take = (t) => { n++; if (t >= until || n > count) return false; if (t >= from && t < to && !ev.ex.has(t)) out.push(t); return true; };
    for (let k = k0; k < k0 + MAX_EXPAND && out.length < MAX_EVENTS; k++) {
      let base;
      if (freq === 'DAILY') base = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + k * iv, d0.getHours(), d0.getMinutes(), d0.getSeconds());
      else if (freq === 'WEEKLY') base = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + k * 7 * iv, d0.getHours(), d0.getMinutes(), d0.getSeconds());
      else if (freq === 'MONTHLY') { base = new Date(d0.getFullYear(), d0.getMonth() + k * iv, d0.getDate(), d0.getHours(), d0.getMinutes(), d0.getSeconds()); if (base.getDate() !== d0.getDate()) continue; }
      else { base = new Date(d0.getFullYear() + k * iv, d0.getMonth(), d0.getDate(), d0.getHours(), d0.getMinutes(), d0.getSeconds()); if (base.getMonth() !== d0.getMonth()) continue; }
      if (base.getTime() >= to && base.getTime() >= until) break;
      if (days && days.length) {
        const wk0 = new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay(), d0.getHours(), d0.getMinutes(), d0.getSeconds());
        let stop = false;
        for (const wd of [...new Set(days)].sort()) {
          const t = new Date(wk0.getFullYear(), wk0.getMonth(), wk0.getDate() + wd, d0.getHours(), d0.getMinutes(), d0.getSeconds()).getTime();
          if (t < ev.start) continue;
          if (!take(t)) { stop = true; break; }
        }
        if (stop) break;
      } else if (!take(base.getTime())) break;
      if (base.getTime() >= to) break;
    }
    return out;
  }
  function parseIcs(text, now, { days = 60, max = 100 } = {}) {
    const lines = icsLines(String(text || ''));
    const raw = []; let cur = null;
    for (const l of lines) {
      if (/^BEGIN:VEVENT$/i.test(l)) { cur = { ex: new Set() }; continue; }
      if (/^END:VEVENT$/i.test(l)) { if (cur && typeof cur.start === 'number') raw.push(cur); cur = null; continue; }
      if (!cur) continue;
      const i = l.indexOf(':'); if (i < 0) continue;
      const head = l.slice(0, i), v = l.slice(i + 1), name = head.split(';')[0].toUpperCase(), params = head.slice(name.length);
      if (name === 'SUMMARY') cur.title = unesc(v).slice(0, 200);
      else if (name === 'LOCATION') cur.location = unesc(v).slice(0, 200);
      else if (name === 'DTSTART') { const x = icsTime(params, v.trim()); if (x) { cur.start = x.t; cur.allDay = x.allDay; } }
      else if (name === 'DTEND') { const x = icsTime(params, v.trim()); if (x) cur.end = x.t; }
      else if (name === 'RRULE') cur.rrule = rrule(v.trim());
      else if (name === 'EXDATE') for (const p of v.split(',')) { const x = icsTime(params, p.trim()); if (x) cur.ex.add(x.t); }
      else if (name === 'STATUS' && /CANCELLED/i.test(v)) cur.cancelled = true;
      if (raw.length > MAX_EXPAND) break;
    }
    const d = new Date(now), from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), to = from + Math.max(1, Math.min(366, days)) * DAY;
    const events = [];
    for (const ev of raw) {
      if (ev.cancelled) continue;
      const len = typeof ev.end === 'number' && ev.end > ev.start ? ev.end - ev.start : (ev.allDay ? DAY : 0);
      for (const t of expand(ev, from - len, to)) {
        if (t + len <= from && !(len === 0 && t >= from)) continue; // 今天之前已经结束的不要
        events.push({ title: ev.title || '', start: t, end: t + len, allDay: !!ev.allDay, location: ev.location || '' });
      }
    }
    events.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
    return { events: events.slice(0, Math.max(1, Math.min(MAX_EVENTS, max))), count: events.length };
  }

  const HBData = { MAX_BYTES, MAX_CACHE, MAX_ENTRIES, MAX_URL, MAX_LINES, TIMEOUT, REFRESH, AS, FETCH, cleanUrl, originOf, refreshMs, key, isFresh, shape, put, secretIn, fill, parseIcs };
  g.HBData = HBData;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBData;
})(typeof globalThis !== 'undefined' ? globalThis : this);
