/* 命令面板（HB-027）：⌘K / Ctrl+K 打开，搜主页上的链接、书签和工作空间。
 * 页面里是 HBPalette，Node 里 require 进来做单元测试。不碰 DOM、不读写存储、不用浏览记录：
 * 输入已经拿到的链接和书签，返回排好序、去掉重复的结果。 */
(function (g) {
  'use strict';

  /* 比较用的形式：全角转半角、小写、去掉多余空白 */
  const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  /* 网址比较时去掉协议、www. 和结尾的 / */
  const bareUrl = (u) => norm(u).replace(/^[a-z][a-z0-9+.-]*:\/\/(www\.)?/, '').replace(/\/$/, '');
  const isWebUrl = (u) => /^https?:\/\//i.test(String(u || ''));

  const SEP = /[\s\-_/.·|:（(【\[]/;
  /* 模糊匹配（HB-028）：词里的字按顺序出现在标题里（比如 gthb → GitHub）。
   * 返回 0–30 的分（连着的字、从词的开头开始的越多越高），对不上返回 -1。词至少 2 个字；跨度太大（字散在长标题各处）不算 */
  function fuzzy(w, t) {
    if (w.length < 2) return -1;
    let i = 0, first = -1, last = -1, runs = 0, prev = -2, starts = 0;
    for (const ch of w) {
      const k = t.indexOf(ch, i);
      if (k < 0) return -1;
      if (first < 0) first = k;
      if (k !== prev + 1) runs++;
      if (k === 0 || SEP.test(t[k - 1])) starts++;
      prev = last = k; i = k + 1;
    }
    if (last - first + 1 > w.length * 3 + 2) return -1;
    return Math.max(1, Math.round(30 - (runs - 1) * 6 - first / 4 + starts * 3));
  }
  /* 打分：查询按空格拆成几个词，每个词都要在标题、关键词或网址里出现（或者能模糊对上标题），否则 -1。
   * 标题开头 > 标题里某个词的开头 > 标题里 > 关键词 > 网址的域名开头 > 模糊对上标题 > 网址里；同分时标题短的在前（所以和输入完全一样的标题在最前）。
   * keys：命令的别名（比如「深色」命令也能用 dark 搜到），不显示 */
  function score(q, title, url, keys) {
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return 0;
    const t = norm(title), u = bareUrl(url), kw = keys ? norm(keys) : '';
    let s = 0;
    for (const w of words) {
      const ti = t.indexOf(w), ui = u.indexOf(w), ki = kw ? kw.indexOf(w) : -1;
      if (ti === 0) s += 100;
      else if (ti > 0 && SEP.test(t[ti - 1])) s += 70;
      else if (ti > 0) s += 50;
      else if (ki >= 0) s += ki === 0 || SEP.test(kw[ki - 1]) ? 45 : 30;
      else if (ui === 0) s += 40;
      else { const f = fuzzy(w, t); if (f >= 0) s += f; else if (ui > 0) s += 20; else return -1; }
    }
    return s - Math.min(t.length, 80) / 100; // 同分时短的在前
  }

  /* 主页上的链接：链接模块，以及来源是「快捷方式」（source: 'list'，自己的列表）的网站图标模块（来源是书签或最常访问的不算：书签另外搜）。
   * 返回 [{ title, url }]，按网址去重、只要 http(s) 地址 */
  function homeLinks(root) {
    const out = [], seen = new Set();
    // keys：快捷方式的标签和描述（HB-030），搜它们也能找到
    const add = (title, url, keys) => {
      if (!isWebUrl(url)) return;
      const k = bareUrl(url); if (seen.has(k)) return;
      seen.add(k); out.push({ title: String(title || '').trim(), url: String(url), rk: 'u:' + k, ...(keys ? { keys } : {}) });
    };
    (function walk(n) {
      if (!n || typeof n !== 'object') return;
      if (n.type === 'link') add(n.text, n.url);
      if (n.type === 'shortcuts' && (!n.source || n.source === 'list') && Array.isArray(n.links)) n.links.forEach(l => l && add(l.title, l.url, [...(Array.isArray(l.tags) ? l.tags : []), typeof l.desc === 'string' ? l.desc : ''].join(' ').trim()));
      (Array.isArray(n.kids) ? n.kids : []).forEach(walk);
    })(root);
    return out;
  }

  /* 按分数排序、截取。items: [{ title, url, keys, rk }]；没有查询时按原来的顺序。
   * recent：最近使用的列表（见 recentAdd），用过的加分，越近加得越多（最多 25，比「标题里 / 关键词」的差距小，不会盖过明显更好的匹配） */
  function rank(items, q, limit, recent) {
    const scored = [], boost = recentIndex(recent);
    items.forEach((it, i) => {
      let s = score(q, it.title, it.url, it.keys); if (s < 0) return;
      const r = it.rk != null ? boost.get(it.rk) : undefined;
      if (r != null) s += Math.max(5, 25 - r * 2);
      scored.push({ it, s, i });
    });
    if (norm(q)) scored.sort((a, b) => b.s - a.s || a.i - b.i);
    return scored.slice(0, limit).map(x => x.it);
  }

  /* 最近使用（HB-028）：[{ k, title, url, at }]，k 是 c:命令 id、u:网址、s:空间 id。只存在这台电脑上（chrome.storage.local 的 palRecent） */
  const RECENT_MAX = 20;
  const recentKey = { cmd: (id) => 'c:' + id, url: (u) => 'u:' + bareUrl(u), space: (id) => 's:' + id };
  function cleanRecent(list) {
    const out = [], seen = new Set();
    for (const x of Array.isArray(list) ? list : []) {
      if (!x || typeof x.k !== 'string' || !/^[cus]:./.test(x.k) || x.k.length > 600 || seen.has(x.k)) continue;
      if (x.k[0] === 'u' && !isWebUrl(x.url)) continue;
      seen.add(x.k);
      out.push({ k: x.k, at: Number.isFinite(x.at) ? x.at : 0, ...(x.k[0] === 'u' ? { title: String(x.title || '').slice(0, 200), url: String(x.url).slice(0, 2000) } : {}) });
      if (out.length >= RECENT_MAX) break;
    }
    return out;
  }
  function recentAdd(list, entry, now = Date.now()) {
    return cleanRecent([{ ...entry, at: now }, ...(Array.isArray(list) ? list : [])]); // cleanRecent 去重时留第一个，也就是这次的
  }
  function recentIndex(list) { const m = new Map(); (Array.isArray(list) ? list : []).forEach((x, i) => x && !m.has(x.k) && m.set(x.k, i)); return m; }

  /* 书签结果：只要 http(s) 地址、去掉主页链接里已经有的、按网址去重，再排序 */
  function bookmarks(list, q, limit, skip = [], recent) {
    const seen = new Set(skip.map(l => bareUrl(l.url)));
    const out = [];
    for (const b of Array.isArray(list) ? list : []) {
      if (!b || !isWebUrl(b.url)) continue;
      const k = bareUrl(b.url); if (seen.has(k)) continue;
      seen.add(k); out.push({ title: String(b.title || '').trim(), url: String(b.url), id: b.id, rk: 'u:' + k });
    }
    return rank(out, q, limit, recent);
  }

  /* 工作空间：没归档的；有查询时按名字匹配。items: [{ id, name }] */
  function spaces(list, q, limit, recent) {
    return rank(list.map(s => ({ ...s, title: s.name, url: '', rk: 's:' + s.id })), q, limit, recent);
  }

  /* 上下键移动：从 -1（没选中）开始，到头后绕回来 */
  function step(cur, n, dir) {
    if (!n) return -1;
    if (cur < 0) return dir > 0 ? 0 : n - 1;
    return (cur + dir + n) % n;
  }

  const HBPalette = { norm, bareUrl, fuzzy, score, homeLinks, rank, bookmarks, spaces, step, RECENT_MAX, recentKey, cleanRecent, recentAdd, recentIndex };
  g.HBPalette = HBPalette;
  if (typeof module === 'object' && module.exports) module.exports = HBPalette;
})(typeof globalThis !== 'undefined' ? globalThis : this);
