/* 官方模板目录（HB-038）：扩展自带的静态索引 extension/catalog/index.json，列出官方主题和主页配方。
 * 索引由 scripts/build-catalog.mjs 从 core/theme.js 的内置主题和 core/recipes.js 生成，单元测试检查它和生成结果一致。
 * 索引和条目文件都是纯数据（JSON），不含也不加载任何代码；文件路径只能是扩展包里 catalog/ 下的 .json。
 *
 * 索引格式（v1）：
 *   { app: 'Homebase', kind: 'catalog', v: 1, updated: 'YYYY-MM-DD', items: [条目] }
 *   条目：{ id, kind: 'theme' | 'recipe', name: { zh, en }, desc: { zh, en }, author, version, license, tags: [],
 *           compat: { minApp, tpl, data },          // 最低 Homebase 版本、模板格式版本、数据格式版本
 *           preview: { theme, modules: [类型] },    // 预览图：用哪个内置主题的配色，画哪些模块
 *           ref: { theme } | { recipe },            // 套用时用扩展自带的哪一个
 *           file, bytes, sha256 }                   // 可以下载的模板文件（主题文件 / 布局模板），大小和摘要
 *
 *   HBCatalog.clean(index, { appVersion, themes, recipes, types })
 *     → { ok, error, items: [条目 + compatible、why], dropped }：格式不对的条目去掉并数出来；
 *       版本太新（minApp、tpl、data）、引用的主题 / 配方 / 模块这个版本没有的，标成不兼容并给出原因
 *   HBCatalog.text(x, lang)  取 { zh, en } 里对应语言的文字
 * 页面里是 HBCatalog；Node 里 require。 */
(function (g) {
  'use strict';
  const CATALOG_V = 1, MAX_ITEMS = 200;
  const KINDS = ['theme', 'recipe'];
  const TPL_V = 1, DATA_V = { theme: 1, recipe: 4 };
  const VER = /^\d{1,5}(\.\d{1,5}){0,3}$/;
  const ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
  const FILE = /^catalog\/[a-z0-9][a-z0-9-]{0,62}\.json$/;
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const str = (x, max) => typeof x === 'string' && x.trim() && x.length <= max;
  const cmpVer = (a, b) => {
    const p = (s) => String(s).split('.').map(n => parseInt(n, 10) || 0);
    const x = p(a), y = p(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  };
  const text = (x, lang = 'zh') => isObj(x) ? (x[lang] || x.zh || x.en || '') : (typeof x === 'string' ? x : '');
  const lstr = (x, max) => isObj(x) && str(x.zh, max) && (x.en === undefined || str(x.en, max));

  function entry(x) {
    if (!isObj(x) || !ID.test(x.id || '') || !KINDS.includes(x.kind)) return null;
    if (!lstr(x.name, 60) || !lstr(x.desc, 300) || !str(x.author, 60) || !str(x.license, 40) || !VER.test(x.version || '')) return null;
    const c = x.compat;
    if (!isObj(c) || !VER.test(c.minApp || '') || !Number.isInteger(c.tpl) || !Number.isInteger(c.data)) return null;
    const p = x.preview;
    if (!isObj(p) || !ID.test(p.theme || '') || !Array.isArray(p.modules) || p.modules.length > 40 || !p.modules.every(t => typeof t === 'string' && ID.test(t))) return null;
    const r = x.ref;
    if (!isObj(r) || !(x.kind === 'theme' ? ID.test(r.theme || '') : ID.test(r.recipe || ''))) return null;
    if (!FILE.test(x.file || '') || !Number.isInteger(x.bytes) || x.bytes < 0 || !/^[0-9a-f]{64}$/.test(x.sha256 || '')) return null;
    const tags = Array.isArray(x.tags) ? x.tags.filter(t => typeof t === 'string' && t.length <= 30).slice(0, 10) : [];
    return {
      id: x.id, kind: x.kind, name: { zh: x.name.zh, en: x.name.en || x.name.zh }, desc: { zh: x.desc.zh, en: x.desc.en || x.desc.zh },
      author: x.author, version: x.version, license: x.license, tags,
      compat: { minApp: c.minApp, tpl: c.tpl, data: c.data }, preview: { theme: p.theme, modules: p.modules.slice() },
      ref: x.kind === 'theme' ? { theme: r.theme } : { recipe: r.recipe }, file: x.file, bytes: x.bytes, sha256: x.sha256,
    };
  }

  function clean(index, { appVersion = '', themes = [], recipes = [], types = [] } = {}) {
    if (!isObj(index) || index.app !== 'Homebase' || index.kind !== 'catalog') return { ok: false, error: 'not-catalog', items: [], dropped: 0 };
    if (!Number.isInteger(index.v) || index.v > CATALOG_V) return { ok: false, error: 'too-new', items: [], dropped: 0 };
    const raw = Array.isArray(index.items) ? index.items.slice(0, MAX_ITEMS) : [];
    const items = [], seen = new Set();
    let dropped = (Array.isArray(index.items) ? index.items.length : 0) - raw.length;
    for (const x of raw) {
      const e = entry(x);
      if (!e || seen.has(e.id)) { dropped++; continue; }
      seen.add(e.id);
      const why = [];
      if (appVersion && VER.test(appVersion) && cmpVer(e.compat.minApp, appVersion) > 0) why.push({ k: 'app', v: e.compat.minApp });
      if (e.compat.tpl > TPL_V || e.compat.data > DATA_V[e.kind]) why.push({ k: 'format' });
      if (e.kind === 'theme' && !themes.includes(e.ref.theme)) why.push({ k: 'theme', v: e.ref.theme });
      if (e.kind === 'recipe' && !recipes.includes(e.ref.recipe)) why.push({ k: 'recipe', v: e.ref.recipe });
      const missing = types.length ? e.preview.modules.filter(t => !types.includes(t)) : [];
      if (missing.length) why.push({ k: 'modules', v: [...new Set(missing)] });
      items.push({ ...e, compatible: !why.length, why });
    }
    return { ok: true, error: null, items, dropped, updated: typeof index.updated === 'string' ? index.updated.slice(0, 10) : '' };
  }

  const api = { CATALOG_V, KINDS, FILE, clean, text, cmpVer };
  g.HBCatalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
