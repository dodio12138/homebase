/* 首次安装的三步引导（HB-017）：不碰页面和存储的纯逻辑，页面里是 HBOnboard。
 *
 * 三步：起点（像 Chrome，或一个主页配方）→ 网站从哪来（常用网站 / 书签栏 / 最常访问）→ 颜色（用起点的 / 跟随系统 / 浅色 / 深色）。
 * 每一步都能跳过；不强制任何权限：只有选「最常访问」时才请求读取，不允许也能继续。
 *
 *   HBOnboard.should({ fresh, fromRemote, state }) → 要不要显示：全新安装（本机没有布局、也不是从第一版迁移）、
 *                                                  没有从同步拿到别的电脑的布局、以前没完成也没跳过过
 *   HBOnboard.clean(c, starts)                  → 校验并补齐选择 { start, sites, mode }；starts 是能选的起点 id
 *   HBOnboard.record(done, c, ms, now)          → 存到 storage.local.onboard 的记录：{ v, at, done: 'done' | 'skip', start, sites, mode, secs }
 *                                                  secs 是从打开到完成或跳过用了几秒（只存在这台电脑，方便自己看一分钟内能不能弄好）
 *   HBOnboard.isDone(state)                     → 记录有效（完成或跳过过）
 *   HBOnboard.seedLinks(bar, top, max)          → 全新安装时默认主页上放哪些网站：先放书签栏里的（先是书签栏上直接放的，
 *                                                  再是书签栏里各个文件夹第一层的），不够 max 个再用最常访问的补（有权限时才有）。
 *                                                  bar 是书签栏的子节点（带 children），top 是 chrome.topSites.get() 的结果。
 *                                                  只要 http / https，同一个网址只放一次。→ { links: [{ title, url }], bm, top }（各放了几个）
 *                                                  Chrome 原来新标签页上用户自己加的快捷方式，扩展读不到，所以用书签栏代替
 */
(function (g) {
  'use strict';
  const V = 1, KEY = 'onboard';
  const SITES = ['default', 'bookmarks', 'top'];
  const MODES = ['keep', 'auto', 'light', 'dark'];
  const DONE = ['done', 'skip'];
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  const isDone = (s) => isObj(s) && DONE.includes(s.done);
  const should = ({ fresh, fromRemote, state } = {}) => fresh === true && !fromRemote && !isDone(state);
  function clean(c, starts = ['chrome']) {
    const r = isObj(c) ? c : {};
    return {
      start: starts.includes(r.start) ? r.start : starts[0],
      sites: SITES.includes(r.sites) ? r.sites : 'default',
      mode: MODES.includes(r.mode) ? r.mode : 'keep',
    };
  }
  function record(done, c, ms, now) {
    const x = clean(c, [isObj(c) && typeof c.start === 'string' ? c.start.slice(0, 40) : 'chrome']);
    return { v: V, at: now, done: DONE.includes(done) ? done : 'skip', ...x, secs: Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null };
  }

  // 网站名字：去掉「 - 网站名」这类后缀，最多 24 个字；没有名字就用域名
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return u; } };
  const name = (t, u) => (typeof t === 'string' ? t.trim().split(/ [-–—|·] /)[0].trim().slice(0, 24) : '') || host(u);
  function seedLinks(bar, top, max = 10) {
    const links = [], seen = new Set();
    const add = (n) => {
      if (links.length >= max || !isObj(n) || typeof n.url !== 'string' || !/^https?:\/\/[^/]/i.test(n.url)) return;
      const k = n.url.replace(/\/+$/, '').toLowerCase();
      if (seen.has(k)) return;
      seen.add(k); links.push({ title: name(n.title, n.url), url: n.url });
    };
    const kids = Array.isArray(bar) ? bar : [];
    for (const n of kids) if (isObj(n) && n.url) add(n);
    for (const n of kids) if (isObj(n) && !n.url && Array.isArray(n.children)) for (const c of n.children) if (isObj(c) && c.url) add(c);
    const bm = links.length;
    for (const t of Array.isArray(top) ? top : []) add(t);
    return { links, bm, top: links.length - bm };
  }

  const HBOnboard = { V, KEY, SITES, MODES, isDone, should, clean, record, seedLinks };
  g.HBOnboard = HBOnboard;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBOnboard;
})(typeof globalThis !== 'undefined' ? globalThis : this);
