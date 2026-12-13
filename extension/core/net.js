/* Homebase 的网络请求（HB-013）：超时、检查 HTTP 状态、把各种失败归成几类，好给用户看得懂的说明。
 * 页面里挂到 globalThis.HBNet；在 Node 里可以 require，给单元测试用。
 *
 * fetchChecked(url, { timeout, as: 'json' | 'text', maxBytes, fetch, ...fetch 的选项 })
 *   maxBytes（HB-046）：回应超过这么多字节就停下不读（先看 Content-Length，再边读边数）
 *   成功返回解析后的内容；失败抛出带 kind 的错误：
 *     timeout  等了 timeout 毫秒还没拿到完整的回应（包括读取内容的时间）
 *     offline  浏览器说没联网
 *     network  连不上（DNS、被拒绝、CORS 等，浏览器不告诉具体原因）
 *     http     服务器回了错误状态（err.status）
 *     format   内容不是 JSON
 *     too-big  回应超过 maxBytes（err.limit）
 *     other    其他 */
(function (g) {
  'use strict';

  const TIMEOUT = 8000;

  const fail = (kind, message, extra) => Object.assign(new Error(message), { kind }, extra);

  function errorKind(err, online) {
    if (err && typeof err.kind === 'string') return err.kind;
    const name = err && err.name;
    if (name === 'TimeoutError' || name === 'AbortError') return 'timeout';
    if (online === false) return 'offline';
    if (name === 'TypeError' || /Failed to fetch|NetworkError|network/i.test(String(err && err.message))) return 'network';
    return 'other';
  }

  async function fetchChecked(url, opts = {}) {
    const { timeout = HBNet.TIMEOUT, as = 'json', maxBytes = 0, fetch: f = g.fetch, ...init } = opts;
    const ctl = new AbortController();
    let timedOut = false;
    const t = setTimeout(() => { timedOut = true; ctl.abort(); }, timeout);
    const online = () => (g.navigator && typeof g.navigator.onLine === 'boolean' ? g.navigator.onLine : undefined);
    try {
      let r;
      try { r = await f(url, { ...init, signal: ctl.signal }); }
      catch (err) { throw timedOut ? fail('timeout', 'timeout') : fail(errorKind(err, online()), (err && err.message) || String(err)); }
      if (!r.ok) throw fail('http', 'HTTP ' + r.status, { status: r.status });
      let text;
      try { text = maxBytes ? await readCapped(r, maxBytes, ctl) : await r.text(); }
      catch (err) { throw err && err.kind === 'too-big' ? err : timedOut ? fail('timeout', 'timeout') : fail(errorKind(err, online()), (err && err.message) || String(err)); }
      if (as === 'text') return text;
      try { return JSON.parse(text); } catch (_) { throw fail('format', 'not JSON'); }
    } finally { clearTimeout(t); }
  }

  /* 边读边数字节，超过 max 就停下（不把大文件整个读进来） */
  async function readCapped(r, max, ctl) {
    const big = () => fail('too-big', 'too big', { limit: max });
    const len = +((r.headers && r.headers.get && r.headers.get('content-length')) || 0);
    if (len > max) { try { ctl.abort(); } catch (_) {} throw big(); }
    if (!r.body || !r.body.getReader) { const t = await r.text(); if (new TextEncoder().encode(t).length > max) throw big(); return t; }
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      n += value.byteLength;
      if (n > max) { try { await rd.cancel(); } catch (_) {} try { ctl.abort(); } catch (_) {} throw big(); }
      parts.push(value);
    }
    const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.byteLength; }
    return new TextDecoder().decode(all);
  }

  const HBNet = { TIMEOUT, errorKind, fetchChecked };
  g.HBNet = HBNet;
  if (typeof module === 'object' && module.exports) module.exports = HBNet;
})(typeof globalThis !== 'undefined' ? globalThis : this);
