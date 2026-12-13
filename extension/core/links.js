/* 快捷方式的标签和「智能收藏」（HB-030）。页面里是 HBLinks，Node 里 require 进来做单元测试。不碰 DOM、不读写存储。
 *
 * 智能收藏是网站图标模块的一种来源（source: 'smart'）：按规则从别处收集网站，自己不存网站。
 *   smartTags  标签，逗号隔开，命中任意一个就算（不分大小写）；Chrome 书签没有标签，用它所在的文件夹名代替
 *   smartHosts 域名，逗号隔开，等于或是它的子域名就算（github.com 也包括 gist.github.com）
 *   两项都填时两样都要满足；都不填时全部列出
 *   smartBm    也从 Chrome 书签里找（不勾时只找主页上「快捷方式」来源的网站图标）
 *   smartSort  'order' 原来的顺序；'recent' 最近加的在前（快捷方式的 added、书签的 dateAdded）；
 *              'visits' 访问多的在前（要读浏览记录的权限；没有权限时按原来的顺序）
 * 每一项带 from：'local'（主页自己的快捷方式）或 'bookmark'（Chrome 书签），界面据此标出来源。同一个网址只留一个，主页自己的优先。 */
(function (g) {
  'use strict';

  const SPLIT = /[,，、;；#\n]+/;
  const lower = (s) => String(s || '').toLowerCase();
  function parseTags(str) {
    const raw = String(str || '').split(SPLIT).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const S = g.HBSchema;
    return S?.cleanTags ? S.cleanTags(raw) : [...new Set(raw)];
  }
  /* 域名：去掉协议、路径、端口、开头的 www. 和 *. */
  function parseHosts(str) {
    return [...new Set(String(str || '').split(/[,，、;；\s]+/).map(h => lower(h).replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#:].*$/, '').replace(/^(\*\.|www\.)/, '').replace(/\.$/, '')).filter(h => /^[a-z0-9.-]+$/.test(h) && h.includes('.')))];
  }
  function hostOf(url) { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { return ''; } }
  function normUrl(u) { try { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); } catch (_) { return String(u || '').replace(/\/$/, ''); } }
  const isWeb = (u) => /^https?:\/\//i.test(String(u || ''));

  function spec(b) {
    const sort = ['order', 'recent', 'visits'].includes(b?.smartSort) ? b.smartSort : 'order';
    return { tags: parseTags(b?.smartTags), hosts: parseHosts(b?.smartHosts), bm: !!b?.smartBm, sort };
  }

  /* 主页上来源是「快捷方式」的网站图标里的网站（智能收藏自己的来源不是「快捷方式」，不会算进来） */
  function collectLocal(root) {
    const out = [];
    (function w(n) {
      if (!n || typeof n !== 'object') return;
      if (n.type === 'shortcuts' && (n.source || 'list') === 'list' && Array.isArray(n.links)) {
        n.links.forEach((l, i) => { if (l && isWeb(l.url)) out.push({ ...l, from: 'local', mod: n.id, idx: i }); });
      }
      (Array.isArray(n.kids) ? n.kids : []).forEach(w);
    })(root);
    return out;
  }
  /* Chrome 书签树摊平；tags 是所在的文件夹名（从上到下，不含根和「书签栏」这类顶层） */
  function flattenBookmarks(tree) {
    const out = [];
    (function w(n, path, depth) {
      for (const c of n?.children || []) {
        if (c.url) { if (isWeb(c.url)) out.push({ id: c.id, title: c.title || '', url: c.url, dateAdded: c.dateAdded || 0, tags: path.slice(), from: 'bookmark' }); }
        else w(c, depth >= 1 && c.title ? path.concat(c.title) : path, depth + 1);
      }
    })(Array.isArray(tree) ? tree[0] : tree, [], 0);
    return out;
  }

  function matches(sp, l) {
    if (sp.tags.length) {
      const have = (l.tags || []).map(lower);
      if (!sp.tags.some(t => have.includes(lower(t)))) return false;
    }
    if (sp.hosts.length) {
      const h = hostOf(l.url);
      if (!h || !sp.hosts.some(x => h === x || h.endsWith('.' + x))) return false;
    }
    return true;
  }

  /* visits：Map(规范化网址 → 访问次数)，没有权限时传 null */
  function smart(sp, local, bms, { visits = null, limit = 0 } = {}) {
    const seen = new Set(), out = [];
    for (const l of [...(local || []), ...(sp.bm ? bms || [] : [])]) {
      const k = normUrl(l.url);
      if (seen.has(k) || !matches(sp, l)) continue;
      seen.add(k); out.push(l);
    }
    const order = new Map(out.map((l, i) => [l, i]));
    if (sp.sort === 'recent') out.sort((a, b) => ((b.added || b.dateAdded || 0) - (a.added || a.dateAdded || 0)) || order.get(a) - order.get(b));
    else if (sp.sort === 'visits' && visits) out.sort((a, b) => ((visits.get(normUrl(b.url)) || 0) - (visits.get(normUrl(a.url)) || 0)) || order.get(a) - order.get(b));
    return limit > 0 ? out.slice(0, limit) : out;
  }

  /* 浏览记录 → Map(规范化网址 → 次数)：同一网址不同写法（结尾 /、#）加在一起 */
  function visitMap(items) {
    const m = new Map();
    for (const it of items || []) if (it && it.url) { const k = normUrl(it.url); m.set(k, (m.get(k) || 0) + (it.visitCount || 0)); }
    return m;
  }

  /* 图标文字和颜色：背景色上用黑字还是白字（WCAG 相对亮度，选对比度高的） */
  function inkOn(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '';
    const c = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#111111' : '#ffffff';
  }

  /* 入口组（HB-031）：要打开哪些。只开 http(s) 网页（别的协议从扩展页打开会失败或有风险），最多 max 个；
   * picked：勾选的序号（没给就是全部）。返回 { open: [{title,url}], skipped: [{title,url,why}] } */
  function groupPlan(group, picked = null, max = 12) {
    const open = [], skipped = [];
    (group?.links || []).forEach((l, i) => {
      if (picked && !picked.includes(i)) return;
      if (!isWeb(l.url)) skipped.push({ ...l, why: 'scheme' });
      else if (open.length >= max) skipped.push({ ...l, why: 'limit' });
      else open.push({ title: l.title || hostOf(l.url), url: l.url });
    });
    return { open, skipped };
  }

  const HBLinks = { groupPlan, parseTags, parseHosts, hostOf, normUrl, spec, collectLocal, flattenBookmarks, matches, smart, visitMap, inkOn };
  g.HBLinks = HBLinks;
  if (typeof module === 'object' && module.exports) module.exports = HBLinks;
})(typeof globalThis !== 'undefined' ? globalThis : this);
