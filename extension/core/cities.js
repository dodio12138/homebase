/* 天气模块查城市：Open-Meteo 的地名搜索对中文名不可靠（「伦敦」只有加拿大和美国的，「纽约」「首尔」没有结果，「青岛」是辽宁的小地方）。
 * 纯函数，页面里是 HBCities，Node 里 require。
 *
 *   HBCities.queries(name)          → 要搜索的写法：[名字]，中文名再加上「名字 + 市」（青岛市、大阪市这样才搜得到）
 *   HBCities.lang(name, ui)         → 搜索时用的语言：中文名用 zh（用 en 查不到中文名），其他用界面语言
 *   HBCities.merge(name, lists, ui) → 候选 [{ name, admin, country, lat, lon, pop }]，最可能的在最前：
 *                                     先是自带的（上面那些查错的大城市），再按人口从多到少；很近的算同一个地方；最多 MAX 个
 *   HBCities.label(c)               → 「伦敦 · 英格兰 · 英国」
 *   HBCities.cleanGeo(g)            → 存在模块里的选择 { lat, lon, name }，不合格返回 null */
(function (g) {
  'use strict';
  const MAX = 6;
  /* 只放实际查过、接口会给错或给不出的（2026-12-24 核对）：[纬度, 经度, 国家, 英文名] */
  const BUILTIN = {
    伦敦: [51.51, -0.13, 'GB', 'London'], 曼彻斯特: [53.48, -2.24, 'GB', 'Manchester'], 剑桥: [52.2, 0.12, 'GB', 'Cambridge'], 纽卡斯尔: [54.97, -1.61, 'GB', 'Newcastle upon Tyne'],
    南安普顿: [50.9, -1.4, 'GB', 'Southampton'], 约克: [53.96, -1.08, 'GB', 'York'], 巴斯: [51.38, -2.36, 'GB', 'Bath'], 卡迪夫: [51.48, -3.18, 'GB', 'Cardiff'],
    法兰克福: [50.12, 8.68, 'DE', 'Frankfurt am Main'], 米兰: [45.46, 9.19, 'IT', 'Milan'], 威尼斯: [45.44, 12.33, 'IT', 'Venice'], 都灵: [45.07, 7.69, 'IT', 'Turin'],
    维也纳: [48.21, 16.37, 'AT', 'Vienna'], 华沙: [52.23, 21.01, 'PL', 'Warsaw'], 圣彼得堡: [59.94, 30.31, 'RU', 'Saint Petersburg'], 基辅: [50.45, 30.52, 'UA', 'Kyiv'],
    伊斯坦布尔: [41.01, 28.95, 'TR', 'Istanbul'], 雷克雅未克: [64.14, -21.9, 'IS', 'Reykjavík'], 纽约: [40.71, -74.01, 'US', 'New York'], 西雅图: [47.61, -122.33, 'US', 'Seattle'],
    费城: [39.95, -75.16, 'US', 'Philadelphia'], 休斯顿: [29.76, -95.36, 'US', 'Houston'], 达拉斯: [32.78, -96.81, 'US', 'Dallas'], 圣何塞: [37.34, -121.89, 'US', 'San Jose'],
    波特兰: [45.52, -122.68, 'US', 'Portland'], 温哥华: [49.25, -123.12, 'CA', 'Vancouver'], 东京: [35.69, 139.69, 'JP', 'Tokyo'], 横滨: [35.43, 139.65, 'JP', 'Yokohama'],
    福冈: [33.6, 130.42, 'JP', 'Fukuoka'], 仙台: [38.27, 140.87, 'JP', 'Sendai'], 首尔: [37.57, 126.98, 'KR', 'Seoul'], 釜山: [35.1, 129.03, 'KR', 'Busan'],
    槟城: [5.41, 100.34, 'MY', 'George Town'], 马尼拉: [14.6, 120.98, 'PH', 'Manila'], 河内: [21.02, 105.84, 'VN', 'Hanoi'], 胡志明市: [10.82, 106.63, 'VN', 'Ho Chi Minh City'],
    班加罗尔: [12.97, 77.59, 'IN', 'Bengaluru'], 开罗: [30.06, 31.25, 'EG', 'Cairo'], 内罗毕: [-1.28, 36.82, 'KE', 'Nairobi'], 奥克兰: [-36.85, 174.76, 'NZ', 'Auckland'],
    台中: [24.15, 120.68, 'TW', 'Taichung'], 台南: [22.99, 120.21, 'TW', 'Tainan'],
    倫敦: [51.51, -0.13, 'GB', 'London'], 紐約: [40.71, -74.01, 'US', 'New York'], 東京: [35.69, 139.69, 'JP', 'Tokyo'], 首爾: [37.57, 126.98, 'KR', 'Seoul'],
  };
  const trim = (s) => String(s ?? '').trim();
  const isHan = (s) => /\p{Script=Han}/u.test(s);
  const country = (code, ui) => { try { return new Intl.DisplayNames([ui === 'en' ? 'en' : 'zh-CN'], { type: 'region' }).of(code) || code; } catch (_) { return code; } };
  const builtin = (name) => (Object.prototype.hasOwnProperty.call(BUILTIN, name) ? BUILTIN[name] : null);

  const queries = (name) => { const n = trim(name); return !n ? [] : isHan(n) && !/[市县區区省]$/.test(n) ? [n, n + '市'] : [n]; };
  const lang = (name, ui) => (isHan(trim(name)) ? 'zh' : ui === 'en' ? 'en' : 'zh');
  const num = (x, m) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= m;
  function merge(name, lists, ui = 'zh') {
    const n = trim(name), out = [];
    const near = (a, b) => Math.abs(a.lat - b.lat) + Math.abs(a.lon - b.lon) < 0.5;
    const add = (c) => { if (!out.some(x => near(x, c))) out.push(c); };
    const b = builtin(n);
    if (b) add({ name: ui === 'en' ? b[3] : n, admin: '', country: country(b[2], ui), lat: b[0], lon: b[1], pop: 0 });
    const all = [].concat(...(Array.isArray(lists) ? lists : []).map(l => (Array.isArray(l) ? l : [])))
      .filter(r => r && typeof r.name === 'string' && num(r.latitude, 90) && num(r.longitude, 180))
      .sort((x, y) => (y.population || 0) - (x.population || 0));
    for (const r of all) add({ name: r.name, admin: typeof r.admin1 === 'string' && r.admin1 !== r.name ? r.admin1 : '', country: typeof r.country === 'string' ? r.country : '', lat: r.latitude, lon: r.longitude, pop: r.population || 0 });
    return out.slice(0, MAX);
  }
  const label = (c) => [c.name, c.admin, c.country].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ');
  function cleanGeo(x) {
    if (!x || typeof x !== 'object' || !num(x.lat, 90) || !num(x.lon, 180)) return null;
    return { lat: x.lat, lon: x.lon, name: typeof x.name === 'string' ? x.name.slice(0, 80) : '' };
  }
  const HBCities = { MAX, BUILTIN, queries, lang, merge, label, cleanGeo };
  g.HBCities = HBCities;
  if (typeof module === 'object' && module.exports) module.exports = HBCities;
})(typeof globalThis !== 'undefined' ? globalThis : this);
