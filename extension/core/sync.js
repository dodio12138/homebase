/* Homebase 的 Chrome 同步（HB-011）：把布局编码成分块、按 chrome.storage.sync 的配额计算大小、判断错误类型和重试时间。
 * 纯函数，不碰存储。页面里挂到 globalThis.HBSync；在 Node 里可以 require，给单元测试用。
 *
 * chrome.storage.sync 的限制（Chrome 文档）：
 *   总共 102400 字节；每一项 8192 字节；最多 512 项；每分钟最多 120 次写入、每小时 1800 次。
 *   一项的大小 = 键名长度 + 值 JSON 序列化后的长度。 */
(function (g) {
  'use strict';

  const LIMITS = { total: 102400, perItem: 8192, items: 512, perMinute: 120, perHour: 1800 };
  const CHUNK = 3800;     // 每块的字符数：值序列化后最多约 2 倍（引号、反斜杠要转义），仍在 8192 以内
  const MARGIN = 2048;    // 总量留一点余量，给 syncMeta 和以后可能加的键

  /* 非 ASCII 字符转成 \uXXXX：Chrome 按序列化后的长度算配额，全是 ASCII 时长度可以准确算出来 */
  const ascii = (s) => s.replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const itemBytes = (key, value) => key.length + JSON.stringify(value).length;

  /* 布局 → 要写进 sync 的所有项，以及它们一共占多少字节 */
  function encode(layout, savedAt, chunk = CHUNK) {
    const s = ascii(JSON.stringify(layout));
    const parts = [];
    for (let i = 0; i < s.length; i += chunk) parts.push(s.slice(i, i + chunk));
    const items = { syncMeta: { n: parts.length, savedAt } };
    parts.forEach((p, i) => { items['sync_' + i] = p; });
    let bytes = 0, maxItem = 0;
    for (const [k, v] of Object.entries(items)) { const b = itemBytes(k, v); bytes += b; if (b > maxItem) maxItem = b; }
    return { items, n: parts.length, bytes, maxItem };
  }
  /* 能不能写：超过总量（留余量）、单项、项数时不写，返回原因 */
  function fits(enc, limits = LIMITS) {
    if (enc.maxItem > limits.perItem) return { ok: false, reason: 'item' };
    if (enc.n + 1 > limits.items) return { ok: false, reason: 'items' };
    if (enc.bytes > limits.total - MARGIN) return { ok: false, reason: 'total' };
    return { ok: true };
  }
  /* 从分块拼回布局；缺块或解析失败返回 null */
  function decode(all) {
    const m = all && all.syncMeta;
    if (!m || !Number.isInteger(m.n) || m.n < 0) return null;
    let s = '';
    for (let i = 0; i < m.n; i++) { if (typeof all['sync_' + i] !== 'string') return null; s += all['sync_' + i]; }
    try { return { layout: JSON.parse(s), savedAt: m.savedAt }; } catch (_) { return null; }
  }

  /* chrome.storage.sync 报的错 → 类型。
     Chrome 158 实际的信息是「Resource::kQuotaBytes quota exceeded」「Resource::kQuotaBytesPerItem quota exceeded」，
     文档和旧版本写的是 QUOTA_BYTES、QUOTA_BYTES_PER_ITEM。去掉下划线、冒号、大小写后两种写法都能认出来 */
  function classify(err) {
    const m = String((err && err.message) || err || '').replace(/[^a-z]/gi, '').toLowerCase();
    if (m.includes('maxwriteoperationsperminute')) return 'perMinute';
    if (m.includes('maxwriteoperationsperhour')) return 'perHour';
    if (m.includes('quotabytesperitem')) return 'item';
    if (m.includes('maxitems')) return 'items';
    if (m.includes('quotabytes')) return 'total';
    return 'other';
  }
  /* 失败后多久再试（毫秒）。太大的布局不自动重试：等布局变小（下次保存时）再试 */
  const BACKOFF = [30e3, 120e3, 600e3, 1800e3];
  function retryDelay(kind, attempt) {
    if (kind === 'total' || kind === 'item' || kind === 'items') return null;
    if (kind === 'perMinute') return 65e3;
    if (kind === 'perHour') return 15 * 60e3;
    return BACKOFF[Math.min(attempt, BACKOFF.length - 1)];
  }

  const HBSync = { LIMITS, CHUNK, MARGIN, ascii, itemBytes, encode, fits, decode, classify, retryDelay };
  g.HBSync = HBSync;
  if (typeof module === 'object' && module.exports) module.exports = HBSync;
})(typeof globalThis !== 'undefined' ? globalThis : this);
