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

  /* 打分：查询按空格拆成几个词，每个词都要在标题或网址里出现，否则 -1。
   * 标题开头 > 标题里某个词的开头 > 标题里 > 网址的域名开头 > 网址里；同分时标题短的在前（所以和输入完全一样的标题在最前）。 */
  function score(q, title, url) {
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return 0;
    const t = norm(title), u = bareUrl(url);
    let s = 0;
    for (const w of words) {
      const ti = t.indexOf(w), ui = u.indexOf(w);
      if (ti < 0 && ui < 0) return -1;
      if (ti === 0) s += 100;
      else if (ti > 0 && /[\s\-_/.·|:（(【\[]/.test(t[ti - 1])) s += 70;
      else if (ti > 0) s += 50;
      else if (ui === 0) s += 40;
      else s += 20;
    }
    return s - Math.min(t.length, 80) / 100; // 同分时短的在前
  }

  /* 主页上的链接：链接模块，以及「我的快捷方式」（来源是书签或最常访问的快捷方式由书签搜索管）。
   * 返回 [{ title, url }]，按网址去重、只要 http(s) 地址 */
  function homeLinks(root) {
    const out = [], seen = new Set();
    const add = (title, url) => {
      if (!isWebUrl(url)) return;
      const k = bareUrl(url); if (seen.has(k)) return;
      seen.add(k); out.push({ title: String(title || '').trim(), url: String(url) });
    };
    (function walk(n) {
      if (!n || typeof n !== 'object') return;
      if (n.type === 'link') add(n.text, n.url);
      if (n.type === 'shortcuts' && (!n.source || n.source === 'mine') && Array.isArray(n.links)) n.links.forEach(l => l && add(l.title, l.url));
      (Array.isArray(n.kids) ? n.kids : []).forEach(walk);
    })(root);
    return out;
  }

  /* 按分数排序、截取。items: [{ title, url }]；没有查询时按原来的顺序 */
  function rank(items, q, limit) {
    const scored = [];
    items.forEach((it, i) => { const s = score(q, it.title, it.url); if (s >= 0) scored.push({ it, s, i }); });
    if (norm(q)) scored.sort((a, b) => b.s - a.s || a.i - b.i);
    return scored.slice(0, limit).map(x => x.it);
  }

  /* 书签结果：只要 http(s) 地址、去掉主页链接里已经有的、按网址去重，再排序 */
  function bookmarks(list, q, limit, skip = []) {
    const seen = new Set(skip.map(l => bareUrl(l.url)));
    const out = [];
    for (const b of Array.isArray(list) ? list : []) {
      if (!b || !isWebUrl(b.url)) continue;
      const k = bareUrl(b.url); if (seen.has(k)) continue;
      seen.add(k); out.push({ title: String(b.title || '').trim(), url: String(b.url), id: b.id });
    }
    return rank(out, q, limit);
  }

  /* 工作空间：没归档的；有查询时按名字匹配。items: [{ id, name }] */
  function spaces(list, q, limit) {
    return rank(list.map(s => ({ ...s, title: s.name, url: '' })), q, limit);
  }

  /* 上下键移动：从 -1（没选中）开始，到头后绕回来 */
  function step(cur, n, dir) {
    if (!n) return -1;
    if (cur < 0) return dir > 0 ? 0 : n - 1;
    return (cur + dir + n) % n;
  }

  const HBPalette = { norm, bareUrl, score, homeLinks, rank, bookmarks, spaces, step };
  g.HBPalette = HBPalette;
  if (typeof module === 'object' && module.exports) module.exports = HBPalette;
})(typeof globalThis !== 'undefined' ? globalThis : this);
