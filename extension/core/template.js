/* Homebase 模板文件格式（HB-034）：主题、布局、组件三种模板共用的外壳和校验。
 *
 * 文件长这样（data 部分和以前的文件一样，旧版本照样能读）：
 *   { app: 'Homebase', kind: 'theme' | 'layout' | 'component', tpl: 1, v: <数据格式版本>,
 *     meta: { name, desc, author, license, appVersion },          // 都是可选的短文字
 *     requires: { app: '2.2.9', modules: ['clock', …], permissions: ['history', …], hosts: ['https://x/*'] },
 *     tokens: {…}            // theme（v 1，和 core/theme.js 的主题文件一样，name / desc 也写在顶层）
 *     page: {…}, root: {…}   // layout（v 4，和完整备份里的布局一样）
 *     node: {…} }            // component（v 4，一个模块或容器）
 *
 * 旧文件：kind 'module'（导出的模块）当作 component，kind 'share' 当作 layout，没有 tpl 的主题文件当作 theme，都能读。
 *
 * inspect(d, ctx) 不修改输入，返回给界面用的检查结果：
 *   - 不能用（ok: false）：不是对象、不是 Homebase、不认识的 kind、tpl 或数据版本比这个版本新（too-new）、没有内容、嵌套太深；
 *   - 能用但要告诉用户：这个版本不认识的模块（unknown，导入时会去掉）、需要的权限（permissions / hosts，按模块设置算出来的，
 *     不信文件里写的）、要求更新的 Homebase（needsApp）、主题字段不合格（styleErrors）、自定义 CSS 会从网上加载东西（cssRemote）、
 *     不认识的顶层字段和 meta 里不合格的值（warnings）。
 * 这里只做检查，不做迁移和清理：节点的字段由页面的 norm（core/tree.js + core/schema.js）补齐和修正，主题由 HBTheme.validate 清理。 */
(function (g) {
  'use strict';
  const TPL_V = 1;
  const DATA_V = { theme: 1, layout: 4, component: 4 };
  const LEGACY = { module: 'component', share: 'layout' };
  const META_MAX = { name: 60, desc: 300, author: 60, license: 40, appVersion: 20 };
  const MAX_CSS = 20000, MAX_LIST = 60;
  const TOP = { theme: ['tokens', 'name', 'desc', 'id'], layout: ['page', 'root'], component: ['node'] };
  const COMMON = ['app', 'kind', 'tpl', 'v', 'meta', 'requires', 'exportedAt'];
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const Theme = () => g.HBTheme || (typeof require === 'function' ? require('./theme.js') : null);

  /* 版本号比较：'2.10.0' > '2.9.1'；不是 x.y.z 的当成 0 */
  function cmpVer(a, b) {
    const p = (s) => String(s || '').split('.').map(x => parseInt(x, 10) || 0);
    const x = p(a), y = p(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  }
  const VER = /^\d{1,4}(\.\d{1,4}){0,3}$/;

  /* 文件是哪一种：{ kind, legacy } 或 { kind: 'backup' }；认不出时 kind 为 null */
  function kindOf(d) {
    if (!isObj(d)) return { kind: null };
    if (d.kind === 'backup') return { kind: 'backup' };
    if (LEGACY[d.kind]) return { kind: LEGACY[d.kind], legacy: true };
    if (DATA_V[d.kind]) return { kind: d.kind, legacy: d.tpl == null };
    if (d.kind == null && isObj(d.root)) return { kind: 'backup' }; // 很旧的备份没有 kind
    return { kind: null };
  }

  /* 树里用到的模块类型（含容器 box / tabs），按第一次出现的顺序；depth 超过 max 时 tooDeep */
  function modulesIn(root, max = 256) {
    const seen = new Map(); let tooDeep = false;
    const stack = isObj(root) ? [[root, 1]] : [];
    while (stack.length) {
      const [n, dep] = stack.pop();
      if (!isObj(n)) continue;
      if (dep > max) { tooDeep = true; continue; }
      const t = typeof n.type === 'string' ? n.type.slice(0, 40) : '?';
      seen.set(t, (seen.get(t) || 0) + 1);
      if (Array.isArray(n.kids)) for (let i = n.kids.length - 1; i >= 0; i--) stack.push([n.kids[i], dep + 1]);
    }
    return { types: [...seen.keys()], counts: Object.fromEntries(seen), tooDeep };
  }

  /* 模块按自己的设置需要哪些可选权限（和 app.js 里各模块设置的「允许」按钮一致）。rss 要读订阅源所在的网站 */
  const NEEDS = {
    search: (n) => n.history ? ['history'] : [],
    shortcuts: (n) => n.source === 'top' ? ['topSites'] : n.source === 'smart' && n.smartSort === 'visits' ? ['history'] : [],
    shelf: (n) => n.show !== 'later' ? ['tabs'] : [],
  };
  function feedHosts(n) {
    const out = [];
    for (const line of String(n.feeds || '').split(/\s+/)) {
      try { const u = new URL(line.trim()); if (u.protocol === 'https:' || u.protocol === 'http:') out.push(u.protocol + '//' + u.hostname + '/*'); } catch (_) {}
    }
    return out;
  }
  function needs(root) {
    const perms = new Set(), hosts = new Set();
    const stack = isObj(root) ? [root] : [];
    while (stack.length) {
      const n = stack.pop();
      if (!isObj(n)) continue;
      for (const p of (NEEDS[n.type]?.(n) || [])) perms.add(p);
      if (n.type === 'rss') for (const h of feedHosts(n)) hosts.add(h);
      if (n.type === 'data') for (const h of feedHosts({ feeds: typeof n.url === 'string' ? n.url : '' })) hosts.add(h); // 数据卡（HB-046）
      if (Array.isArray(n.kids)) stack.push(...n.kids);
    }
    return { permissions: [...perms].sort(), hosts: [...hosts].sort().slice(0, MAX_LIST) };
  }

  /* 不用允许就会联系的网站：自己填的搜索网址（搜的内容会发过去）、网上的头像图片（每次打开都请求）。导入别人的文件前要说 */
  function reaches(root) {
    const s = new Set(), a = new Set(), stack = isObj(root) ? [root] : [];
    const host = (u) => { try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) ? x.host : ''; } catch (_) { return ''; } };
    while (stack.length) {
      const n = stack.pop();
      if (!isObj(n)) continue;
      if (n.type === 'search' && n.engine === 'custom' && host(n.custom)) s.add(host(n.custom));
      if (n.type === 'avatar' && n.avatarType === 'url' && host(n.avatarUrl)) a.add(host(n.avatarUrl));
      if (Array.isArray(n.kids)) stack.push(...n.kids);
    }
    return { searchHosts: [...s].sort().slice(0, MAX_LIST), avatarHosts: [...a].sort().slice(0, MAX_LIST) };
  }

  /* 自定义卡片（HB-045）里内容有问题的有几张：导入照样导入（卡片自己显示哪里不对），导入前先提示 */
  function badWidgets(root) {
    const W = g.HBWidget || (typeof require === 'function' ? (() => { try { return require('./widget.js'); } catch (_) { return null; } })() : null);
    if (!W) return 0;
    let bad = 0; const stack = isObj(root) ? [root] : [];
    while (stack.length) {
      const n = stack.pop();
      if (!isObj(n)) continue;
      if (n.type === 'widget' && n.spec !== undefined && !W.compile(typeof n.spec === 'string' ? n.spec : '').ok) bad++;
      if (Array.isArray(n.kids)) stack.push(...n.kids);
    }
    return bad;
  }

  /* 自定义 CSS 里从网上加载的东西（@import、url(http…)）：会在每次打开主页时请求那些网站 */
  function cssRemote(css) {
    if (typeof css !== 'string' || !css) return [];
    const out = new Set();
    for (const m of css.matchAll(/@import\s+(?:url\()?\s*['"]?\s*(https?:\/\/[^\s'")]+)|url\(\s*['"]?\s*(https?:\/\/[^\s'")]+)/gi)) {
      try { out.add(new URL(m[1] || m[2]).hostname); } catch (_) {}
    }
    return [...out].sort().slice(0, MAX_LIST);
  }

  function cleanMeta(raw, warnings) {
    const meta = {};
    if (raw == null) return meta;
    if (!isObj(raw)) { warnings.push('meta'); return meta; }
    for (const [k, max] of Object.entries(META_MAX)) {
      if (raw[k] == null || raw[k] === '') continue;
      if (typeof raw[k] !== 'string') { warnings.push('meta.' + k); continue; }
      const s = raw[k].replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
      if (k === 'appVersion' && !VER.test(s)) { warnings.push('meta.appVersion'); continue; }
      if (s) meta[k] = s;
    }
    for (const k of Object.keys(raw)) if (!(k in META_MAX)) warnings.push('meta.' + k.slice(0, 30));
    return meta;
  }

  /* 检查模板文件。ctx：{ types: 认识的模块类型（数组、Set 或对象）, appVersion, fonts, cssVars } */
  function inspect(d, ctx = {}) {
    const fail = (error, extra) => ({ ok: false, error, ...extra });
    if (!isObj(d)) return fail('not-object');
    if (d.app != null && d.app !== 'Homebase') return fail('not-homebase');
    const { kind, legacy } = kindOf(d);
    if (kind === 'backup') return fail('is-backup', { kind });
    if (!kind) return fail('unknown-kind');
    if (typeof d.tpl === 'number' && d.tpl > TPL_V) return fail('too-new', { kind });
    if (typeof d.v === 'number' && d.v > DATA_V[kind]) return fail('too-new', { kind });
    const warnings = [];
    if (d.tpl != null && d.tpl !== TPL_V) warnings.push('tpl');
    for (const k of Object.keys(d)) if (!COMMON.includes(k) && !TOP[kind].includes(k)) warnings.push(k.slice(0, 30));
    const meta = cleanMeta(d.meta, warnings);
    if (kind === 'theme' && !meta.name && typeof d.name === 'string' && d.name.trim()) meta.name = d.name.trim().slice(0, META_MAX.name);
    const req = isObj(d.requires) ? d.requires : {};
    if (d.requires != null && !isObj(d.requires)) warnings.push('requires');
    const minApp = typeof req.app === 'string' && VER.test(req.app) ? req.app : '';
    if (req.app != null && !minApp) warnings.push('requires.app');
    const needsApp = !!(minApp && ctx.appVersion && cmpVer(minApp, ctx.appVersion) > 0) ? minApp : '';
    const out = { ok: true, kind, legacy: !!legacy, meta, minApp, needsApp, modules: [], counts: {}, unknown: [], permissions: [], hosts: [], styleErrors: [], cssRemote: [], hasCss: false, warnings };

    if (kind === 'theme') {
      if (!isObj(d.tokens)) return fail('no-body', { kind });
      const T = Theme();
      if (T) {
        const r = T.validate({ kind: 'theme', v: 1, tokens: d.tokens }, { fonts: ctx.fonts, cssVars: ctx.cssVars });
        if (!r.ok) return fail('bad-theme', { kind, styleErrors: r.errors });
        out.styleErrors = r.errors;
      }
      return out;
    }
    const tree = kind === 'layout' ? d.root : d.node;
    if (!isObj(tree) || typeof tree.type !== 'string') return fail('no-body', { kind });
    if (kind === 'layout' && d.page != null && !isObj(d.page)) return fail('no-body', { kind });
    const m = modulesIn(tree);
    if (m.tooDeep) return fail('too-deep', { kind });
    const known = ctx.types instanceof Set ? ctx.types : new Set(Array.isArray(ctx.types) ? ctx.types : Object.keys(ctx.types || {}));
    out.modules = m.types; out.counts = m.counts;
    out.unknown = known.size ? m.types.filter(t => !known.has(t)) : [];
    if (kind === 'layout' && !known.has(tree.type) && known.size) return fail('no-body', { kind, unknown: out.unknown });
    if (kind === 'component' && out.unknown.includes(tree.type)) return fail('unknown-root', { kind, unknown: out.unknown });
    Object.assign(out, needs(tree), reaches(tree));
    out.widgetErrors = badWidgets(tree);
    if (kind === 'layout' && isObj(d.page)) {
      const T = Theme();
      if (T) { const r = T.validate(T.toFile(d.page), { fonts: ctx.fonts, cssVars: ctx.cssVars }); out.styleErrors = r.ok ? r.errors : r.errors.filter(e => e !== '主题是空的'); }
      if (d.page.css != null) {
        if (typeof d.page.css !== 'string') out.styleErrors.push('css 不是文字');
        else if (d.page.css.length > MAX_CSS) out.styleErrors.push('css 太长');
        else if (d.page.css.trim()) { out.hasCss = true; out.cssRemote = cssRemote(d.page.css); }
      }
    }
    return out;
  }

  /* 生成模板文件。kind 和 body：theme → { tokens, name?, desc? }、layout → { page, root }、component → { node }。
     requires 按内容算（模块、权限、网站），app 是生成它的版本 */
  function build(kind, body, { name = '', desc = '', author = '', license = '', appVersion = '' } = {}) {
    if (!DATA_V[kind] || !isObj(body)) return null;
    const warnings = [];
    const meta = cleanMeta({ name, desc, author, license, appVersion }, warnings);
    const out = { app: 'Homebase', kind, tpl: TPL_V, v: DATA_V[kind], meta };
    const clone = (x) => JSON.parse(JSON.stringify(x));
    if (kind === 'theme') {
      if (!isObj(body.tokens)) return null;
      out.tokens = clone(body.tokens);
      if (typeof body.id === 'string' && /^[a-z0-9-]{1,40}$/.test(body.id)) out.id = body.id;
      if (meta.name) out.name = meta.name; // 旧版本的主题导入读顶层的 name / desc
      if (meta.desc) out.desc = meta.desc;
      out.requires = appVersion && VER.test(appVersion) ? { app: appVersion } : {};
      return out;
    }
    const tree = kind === 'layout' ? body.root : body.node;
    if (!isObj(tree)) return null;
    if (kind === 'layout') { out.page = clone(body.page || {}); out.root = clone(tree); } else out.node = clone(tree);
    const n = needs(tree);
    out.requires = { ...(appVersion && VER.test(appVersion) ? { app: appVersion } : {}), modules: modulesIn(tree).types.sort(), permissions: n.permissions, hosts: n.hosts };
    return out;
  }

  const HBTpl = { TPL_V, DATA_V, LEGACY, META_MAX, MAX_CSS, cmpVer, kindOf, modulesIn, needs, cssRemote, inspect, build };
  g.HBTpl = HBTpl;
  if (typeof module !== 'undefined' && module.exports) module.exports = HBTpl;
})(typeof globalThis !== 'undefined' ? globalThis : this);
