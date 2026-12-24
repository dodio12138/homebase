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

  /* 版本向量：{ 电脑的随机编号: 它推送过几次 }。只比保存时间看不出「两边各改各的」：
     A 推送后 B 没收到就又推送，A 会以为 B 的只是更新，自己刚写的就没了。向量里 A 的次数比 A 自己记的少，就说明 B 那份没看过 A 的。
     最多记 VV_MAX 台，多了去掉次数最少的 */
  const VV_MAX = 12;
  function cleanVV(v) {
    const out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const [k, n] of Object.entries(v)) if (/^[a-z0-9]{4,12}$/.test(k) && Number.isInteger(n) && n > 0) out[k] = n;
    return trimVV(out);
  }
  const trimVV = (v, keep) => Object.fromEntries(Object.entries(v).sort((a, b) => (b[0] === keep) - (a[0] === keep) || b[1] - a[1]).slice(0, VV_MAX));
  const mergeVV = (a, b) => { const o = { ...cleanVV(a) }; for (const [k, n] of Object.entries(cleanVV(b))) o[k] = Math.max(o[k] || 0, n); return trimVV(o); };
  const bumpVV = (v, dev) => trimVV({ ...cleanVV(v), [dev]: (cleanVV(v)[dev] || 0) + 1 }, dev);
  /* a 里有没有 b 没看过的推送。except：自己这台的不算——同一台电脑的另一个标签页刚推送过，布局早就通过本机存储同步过来了 */
  const aheadVV = (a, b, except = '') => { const y = cleanVV(b); return Object.entries(cleanVV(a)).some(([k, n]) => k !== except && n > (y[k] || 0)); };
  /* 同步来的版本 remote（向量，旧版本推送的没有）是不是没看过这台电脑推送过的内容 */
  const missesMine = (remote, mine, dev) => !!remote && Object.keys(cleanVV(remote)).length > 0 && (cleanVV(mine)[dev] || 0) > (cleanVV(remote)[dev] || 0);

  /* 同步里的 meta 是不是这里还没看过的版本。旧版本（2.3.0 及以前）推送的没有向量，只能看是不是最后一次推送或拉取的那一份 */
  const unseen = (meta, mine, pushedAt, dev = '') => !!meta && Number.isFinite(meta.savedAt) &&
    (meta.vv && Object.keys(cleanVV(meta.vv)).length ? aheadVV(meta.vv, mine, dev) : meta.savedAt !== pushedAt);

  /* 布局 → 要写进 sync 的所有项，以及它们一共占多少字节 */
  function encode(layout, savedAt, chunk = CHUNK, vv = null) {
    const s = ascii(JSON.stringify(layout));
    const parts = [];
    for (let i = 0; i < s.length; i += chunk) parts.push(s.slice(i, i + chunk));
    const items = { syncMeta: { n: parts.length, savedAt, ...(vv ? { vv } : {}) } };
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
    try { return { layout: JSON.parse(s), savedAt: m.savedAt, ...(m.vv ? { vv: cleanVV(m.vv) } : {}) }; } catch (_) { return null; }
  }

  /* ---------- 其他工作空间（HB-026） ----------
     默认空间还用上面的 syncMeta / sync_N（旧版本只认这两种键，照样能同步默认空间）。
     其他空间每个单独存：spm_<id> = { n, savedAt, rev, name }，分块 spc_<id>_<i>。空间 id 里没有下划线，所以前缀不会混。
     rev：这个空间在同步里的修订号，每推送一次 +1。只比时间会被电脑时钟影响，修订号不会 */
  const SP_META = 'spm_', SP_CHUNK = 'spc_';
  const isSpaceKey = (k) => k.startsWith(SP_META) || k.startsWith(SP_CHUNK);
  function encodeSpace(id, layout, { savedAt, rev, name = '' }, chunk = CHUNK) {
    const s = ascii(JSON.stringify(layout));
    const parts = [];
    for (let i = 0; i < s.length; i += chunk) parts.push(s.slice(i, i + chunk));
    const items = { [SP_META + id]: { n: parts.length, savedAt, rev, name: String(name) } };
    parts.forEach((p, i) => { items[SP_CHUNK + id + '_' + i] = p; });
    let bytes = 0, maxItem = 0;
    // 名字可能有中文：按转成 \uXXXX 后的长度算（比实际的 UTF-8 字节多，只会算大不会算小）
    for (const [k, v] of Object.entries(items)) { const b = k.length + ascii(JSON.stringify(v)).length; bytes += b; if (b > maxItem) maxItem = b; }
    return { items, n: parts.length, bytes, maxItem, meta: SP_META + id };
  }
  /* 拼回一个空间；缺块（另一台电脑正写到一半）、解析失败返回 null */
  function decodeSpace(all, id) {
    const m = all && all[SP_META + id];
    if (!m || !Number.isInteger(m.n) || m.n < 0 || !Number.isInteger(m.rev) || m.rev < 1 || !Number.isFinite(m.savedAt)) return null;
    let s = '';
    for (let i = 0; i < m.n; i++) { const c = all[SP_CHUNK + id + '_' + i]; if (typeof c !== 'string') return null; s += c; }
    const name = typeof m.name === 'string' ? m.name : '';
    try { return { layout: JSON.parse(s), savedAt: m.savedAt, rev: m.rev, name }; } catch (_) { return null; }
  }
  /* 同步里有哪些空间 */
  const spaceIds = (all) => Object.keys(all || {}).filter(k => k.startsWith(SP_META)).map(k => k.slice(SP_META.length));
  /* 一个空间占用的所有键 */
  const spaceKeys = (all, id) => Object.keys(all || {}).filter(k => k === SP_META + id || (k.startsWith(SP_CHUNK + id + '_') && /^\d+$/.test(k.slice(SP_CHUNK.length + id.length + 1))));
  const bytesOf = (all, keys) => keys.reduce((n, k) => n + (k in all ? k.length + ascii(JSON.stringify(all[k])).length : 0), 0);
  /* 和同步里已有的其他内容（otherBytes 字节、otherItems 项）放在一起能不能写 */
  function fitsWith(enc, otherBytes = 0, otherItems = 0, limits = LIMITS) {
    return fits(enc, { ...limits, total: limits.total - otherBytes, items: limits.items - otherItems });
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

  const HBSync = { LIMITS, CHUNK, MARGIN, ascii, itemBytes, VV_MAX, cleanVV, mergeVV, bumpVV, aheadVV, missesMine, unseen, encode, fits, decode, classify, retryDelay, SP_META, SP_CHUNK, isSpaceKey, encodeSpace, decodeSpace, spaceIds, spaceKeys, bytesOf, fitsWith };
  g.HBSync = HBSync;
  if (typeof module === 'object' && module.exports) module.exports = HBSync;
})(typeof globalThis !== 'undefined' ? globalThis : this);
