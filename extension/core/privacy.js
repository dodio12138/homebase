/* 隐私 / 演示模式（HB-039）：给别人看屏幕、录屏、演示时，一键把私人内容换成占位，停掉会联网的组件。
 * 只改「怎么显示」，不改布局数据：退出后一切照旧。设置只存在这台设备（chrome.storage.local 的 privacy），不同步、不进备份。
 *
 *   HBPrivacy.HIDE   可以隐藏的类别 → 哪些模块类型（整块换成占位）
 *   HBPrivacy.NET    可以停掉的联网组件
 *   HBPrivacy.clean(x)            → { on, hide: { 类别: bool }, net: { 组件: bool } }（缺的按默认：全部隐藏、全部停掉）
 *   HBPrivacy.hideCat(node, cfg)  → 这个模块要不要换成占位：要就返回原因（类别或 'net:组件'），不要返回 ''
 *   HBPrivacy.netOff(kind, cfg)   → 这个联网组件现在停不停
 *   HBPrivacy.hides(cat, cfg)     → 这一类现在藏不藏
 *   cfg.skeleton（只在截图时临时用，不存）：除了容器，所有模块都换成占位（HB-040 的「只导出结构预览」）
 * 页面里是 HBPrivacy；Node 里 require。 */
(function (g) {
  'use strict';
  const HIDE = {
    content: ['note', 'todo', 'focus', 'calendar', 'countdown', 'text', 'quote', 'widget', 'project', 'habit'], // 自己写的内容（名言只在用了自己的句子时藏；自定义卡片里是自己的数据）
    links: ['shortcuts', 'bmcards', 'folders', 'link', 'bmbar'],                  // 自己的网站、书签
    history: ['shelf', 'reading'],                                                         // 稍后读和保存的会话；还有搜索框的搜索记录、最近访问（不是模块，单独判断）
    place: ['weather'],                                                             // 所在城市
    avatar: ['avatar'],                                                             // 头像、名字首字母
    feeds: ['rss'],                                                                 // 订阅
    title: [],                                                                      // 标签页标题
    bg: [],                                                                         // 自己的背景图片
  };
  const NET = {
    weather: ['weather'],  // 天气（open-meteo）
    rss: ['rss'],          // 订阅
    data: ['data'],        // 数据卡（HB-046）
    suggest: [],           // 搜索框的联网建议
    icons: [],             // 网站图标只用浏览器本机缓存，不向网站或 Google 要
  };
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  function clean(x) {
    const o = isObj(x) ? x : {};
    const pick = (src, keys) => Object.fromEntries(Object.keys(keys).map(k => [k, isObj(src) && typeof src[k] === 'boolean' ? src[k] : true]));
    return { on: o.on === true, hide: pick(o.hide, HIDE), net: pick(o.net, NET) };
  }
  const hides = (cat, cfg) => !!(cfg && cfg.on && cfg.hide && cfg.hide[cat]);
  const netOff = (kind, cfg) => !!(cfg && cfg.on && cfg.net && cfg.net[kind]);
  const CONTAINERS = ['box', 'tabs'];
  function hideCat(n, cfg) {
    if (!cfg || !cfg.on || !n || typeof n.type !== 'string') return '';
    if (cfg.skeleton) return CONTAINERS.includes(n.type) ? '' : 'skeleton'; // 只导出结构预览（HB-040）：除了容器都换成名字
    for (const [cat, types] of Object.entries(HIDE)) {
      if (!types.includes(n.type) || !cfg.hide[cat]) continue;
      if (n.type === 'quote' && !(n.source === 'custom' && typeof n.custom === 'string' && n.custom.trim())) continue; // 内置名言不是私人内容
      return cat;
    }
    for (const [k, types] of Object.entries(NET)) if (types.includes(n.type) && cfg.net[k]) return 'net:' + k;
    return '';
  }
  const api = { HIDE, NET, clean, hides, netOff, hideCat };
  g.HBPrivacy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
