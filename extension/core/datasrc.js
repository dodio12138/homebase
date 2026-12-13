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
 * 页面里是 HBData；Node 里 require。 */
(function (g) {
  'use strict';
  const MAX_BYTES = 256 * 1024, MAX_CACHE = 2 * 1024 * 1024, MAX_ENTRIES = 40, MAX_URL = 500, MAX_LINES = 500, TIMEOUT = 10000;
  const REFRESH = [5, 15, 30, 60, 180, 360, 1440]; // 分钟
  const AS = ['json', 'text'];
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
  function shape(raw, as) {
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

  const HBData = { MAX_BYTES, MAX_CACHE, MAX_ENTRIES, MAX_URL, MAX_LINES, TIMEOUT, REFRESH, AS, FETCH, cleanUrl, originOf, refreshMs, key, isFresh, shape, put };
  g.HBData = HBData;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBData;
})(typeof globalThis !== 'undefined' ? globalThis : this);
