/* Homebase 备份文件（HB-005）：生成、校验、分享时去掉个人内容。纯函数，不碰 DOM 和存储。
 * 在页面里挂到 globalThis.HBBackup；在 Node 里可以 require，给单元测试用。
 *
 * 备份包含（都是只存在这台电脑或这个账号里、丢了就找不回的东西）：
 *   page、root    布局、配色、自定义 CSS，以及便签、待办、今日焦点等模块里的内容
 *   bgImage       背景图（只存在本地，不同步）
 *   avatarImage   自定义头像（只存在本地，不同步）
 *   myTpl         我的模板
 *   myThemes      我的主题（HB-016；每一项由页面用 HBTheme.cleanLibrary 再校验一遍）
 *   shelf         继续工作：保存的会话和稍后读（HB-033；由页面用 HBShelf.clean 再校验一遍）
 * 不包含：
 *   iconStore、wxCache、rssCache、dataCache   缓存，会自动重新获取
 *   dataSecrets                        数据卡的本机密钥（HB-047）：只留在这台电脑
 *   searchHist、searchHidden           搜索记录：隐私数据，备份文件容易被转发，默认不放进去
 *   layoutBroken、layoutBackup、layoutConflicts、importBackup   这台电脑上的恢复数据
 *   syncPushedAt、localStorage 里的 boot / hbTabs / hbLang      这台电脑的状态（界面语言已经在 page.lang 里）
 *
 * 文件格式和以前一样是平铺的 { app, v: 4, page, root, ... }，旧版本的 Homebase 也能导入（会忽略新加的字段）。 */
(function (g) {
  'use strict';

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const BACKUP_VERSION = 1;
  const MAX_IMAGE = 15e6;   // data URL 的字符数，约 11 MB 的图片
  const MAX_TPL = 200;
  const MAX_THEMES = 50;

  /* 只接受 base64 编码的图片 data URL。背景图会放进 CSS 的 url("…")，
     不能是远程地址（打开新标签页时会去请求别人的服务器），也不能带引号、括号之类能改写 CSS 的字符 */
  function isImageData(s) {
    return typeof s === 'string' && s.length <= MAX_IMAGE && /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]*$/i.test(s);
  }
  function isTemplate(x) {
    return isObj(x) && isObj(x.node) && typeof x.node.type === 'string' && x.node.type !== '';
  }

  /* 从当前状态生成备份对象 */
  function buildBackup({ page, root, bgImage = '', avatarImage = '', myTpl = [], myThemes = [], spaces, shelf }, { appVersion = '', now = Date.now() } = {}) {
    const out = {
      app: 'Homebase', kind: 'backup', backup: BACKUP_VERSION, v: 4, appVersion, exportedAt: now,
      page: clone(page), root: clone(root),
      bgImage: bgImage || '', avatarImage: avatarImage || '',
      myTpl: clone(Array.isArray(myTpl) ? myTpl : []),
      myThemes: clone(Array.isArray(myThemes) ? myThemes : []),
    };
    if (isObj(spaces)) out.spaces = clone(spaces); // 工作空间索引和其他空间的布局（HB-024）；page / root 是当前空间
    if (isObj(shelf)) out.shelf = clone(shelf);    // 保存的会话和稍后读（HB-033）
    return out;
  }

  /* 校验导入的文件内容（已经 JSON.parse 过）。不修改输入。
   * 返回 { ok: false, error } 或 { ok: true, layout, bgImage, avatarImage, myTpl, myThemes, warnings }：
   * - layout 是原样的布局部分（{ v, page, root } 或旧的 { page, blocks }），由调用方用 toV4 再校验和迁移；
   * - 图片、模板里不合格的部分去掉，并在 warnings 里说明；
   * - 文件里没写的图片、模板、主题是 undefined，调用方应保留当前的，不要清空（旧备份没有 myThemes，导入后我的主题不变）。 */
  function parseBackup(d) {
    if (!isObj(d)) return { ok: false, error: 'not-object' };
    if (d.kind === 'module' || d.kind === 'component') return { ok: false, error: 'is-module' }; // component：HB-034 的组件模板
    if (d.kind === 'theme') return { ok: false, error: 'is-theme' };
    if (d.kind === 'layout' && typeof d.tpl === 'number' && d.tpl > 1) return { ok: false, error: 'too-new' };
    if (d.app != null && d.app !== 'Homebase') return { ok: false, error: 'not-homebase' };
    const hasLayout = isObj(d.root) || Array.isArray(d.blocks);
    if (!hasLayout) return { ok: false, error: 'no-layout' };
    if (typeof d.backup === 'number' && d.backup > BACKUP_VERSION) return { ok: false, error: 'too-new' };
    const warnings = [];
    const layout = Array.isArray(d.blocks) && !isObj(d.root) ? { page: d.page, blocks: d.blocks } : { v: 4, page: d.page, root: d.root };
    const img = (k) => {
      if (!(k in d) || d[k] == null) return undefined;
      if (d[k] === '') return '';
      if (isImageData(d[k])) return d[k];
      warnings.push(k);
      return undefined;
    };
    const bgImage = img('bgImage'), avatarImage = img('avatarImage');
    let myTpl;
    if (Array.isArray(d.myTpl)) {
      myTpl = d.myTpl.filter(isTemplate).slice(0, MAX_TPL).map(x => ({
        id: typeof x.id === 'string' && x.id ? x.id : '', name: typeof x.name === 'string' ? x.name : '', at: Number.isFinite(x.at) ? x.at : 0, node: x.node,
      }));
      if (myTpl.length !== d.myTpl.length) warnings.push('myTpl');
    } else if (d.myTpl != null) warnings.push('myTpl');
    let myThemes;
    if (Array.isArray(d.myThemes)) {
      myThemes = d.myThemes.filter(x => isObj(x) && x.kind === 'theme' && isObj(x.tokens)).slice(0, MAX_THEMES);
      if (myThemes.length !== d.myThemes.length) warnings.push('myThemes');
    } else if (d.myThemes != null) warnings.push('myThemes');
    // 工作空间（HB-024）：原样交给调用方用 HBSpaces.clean 校验；没有这一项（旧备份）时是 undefined，调用方保留当前的空间
    let spaces;
    if (isObj(d.spaces)) spaces = d.spaces; else if (d.spaces != null) warnings.push('spaces');
    // 继续工作（HB-033）：同样原样交给调用方用 HBShelf.clean 校验；旧备份没有时 undefined，保留当前的
    let shelf;
    if (isObj(d.shelf)) shelf = d.shelf; else if (d.shelf != null) warnings.push('shelf');
    return { ok: true, layout, bgImage, avatarImage, myTpl, myThemes, spaces, shelf, warnings };
  }

  /* ---------- 分享（HB-035） ----------
   * 分享一个布局时去掉个人内容，只留结构、样式和不含隐私的设置。完整备份（buildBackup）不受影响，什么都带。
   * 按类别列出会去掉的字段：{ 类别: { 模块类型: [字段] } }；值换成这个字段的默认值（由调用方传入 defaults，没有就删掉）。
   * links 类别可以选择保留（keepLinks），保留时网址里像 token、key、密码这类参数会去掉。 */
  const SHARE_CATS = {
    content: {                              // 自己写的内容
      note: ['text'], todo: ['items'], focus: ['focus'], calendar: ['events'], countdown: ['title', 'date'], text: ['text'], quote: ['custom'],
      project: ['pname', 'next', 'due', 'steps'],  // 项目卡（HB-050）
      habit: ['habits', 'logEnd'],                 // 习惯追踪（HB-052）
    },
    links: {                                // 自己的网站、书签、入口组（HB-031）、自定义搜索地址
      shortcuts: ['links', 'folder', 'groups'], bmcards: ['folders'], folders: ['exclude'], link: ['url', 'text'], avatar: ['href'], search: ['custom'],
      project: ['links'],
    },
    place: { weather: ['city', 'geo'] },    // 所在城市，和选定的经纬度
    avatar: { avatar: ['avatarUrl', 'letter'] }, // 头像地址、名字首字母
    feeds: { rss: ['feeds'] },              // 订阅地址（可能带私人 token）
  };
  const PRIVATE_FIELDS = {};
  for (const cat of Object.values(SHARE_CATS)) for (const [t, ks] of Object.entries(cat)) PRIVATE_FIELDS[t] = [...(PRIVATE_FIELDS[t] || []), ...ks];
  /* 分享时还要去掉的（HB-035）。上面的 SHARE_CATS 也用来判断「导入会换掉哪些自己写的内容」「套用配方时搬哪些」「截图里有没有泄漏」，
     标题这类有默认文字的放进去会误报，所以单独列 */
  const SHARE_ONLY = {
    content: {
      note: ['title'], todo: ['title'], shelf: ['title'], reading: ['title'], habit: ['title'], focus: ['prompt'],
      widget: ['spec'], search: ['placeholder'],
    },
    links: { shortcuts: ['title', 'smartTags', 'smartHosts'] },
    place: { worldclock: ['zones'] },
    feeds: { rss: ['title'], data: ['url', 'spec'] },
  };
  /* 模块本身的结构，不是用户填的内容。name 是容器、分页的名字，留着，但在预览里写出来 */
  const STRUCT = new Set(['id', 'type', 'role', 'lay', 'kids', 'name', 'colors']);
  const PRIVATE_PAGE = ['title'];           // 标签页标题可能是名字
  const SECRET_PARAM = /^(token|access_token|auth|authkey|key|api_?key|apikey|secret|sig|signature|password|pass|pwd|session|sid|code|ticket|jwt|private|private_?token|x-amz-[a-z-]+)$/i;
  /* 去掉网址里像密钥的参数和 user:pass@；返回 [新网址, 去掉了几个] */
  function stripSecrets(u) {
    if (typeof u !== 'string' || !/^https?:\/\//i.test(u)) return [u, 0];
    let n = 0;
    try {
      const x = new URL(u.replace(/%s/g, '__HB_Q__'));
      if (x.username || x.password) { x.username = ''; x.password = ''; n++; }
      for (const k of [...x.searchParams.keys()]) if (SECRET_PARAM.test(k)) { x.searchParams.delete(k); n++; }
      return n ? [x.href.replace(/__HB_Q__/g, '%s'), n] : [u, 0];
    } catch (_) { return [u, 0]; }
  }
  function scrubUrls(v, count) {
    if (typeof v === 'string') { const [u, n] = stripSecrets(v); count.n += n; return u; }
    if (Array.isArray(v)) return v.map(x => scrubUrls(x, count));
    if (isObj(v)) { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = scrubUrls(x, count); return o; }
    return v;
  }
  /* 生成分享用的布局：返回 { page, root, removed, kept }。
     removed：每个类别去掉了几个模块里的内容（只算和默认值不一样的），title / bgImage / css 是 true / false，secrets 是去掉的网址参数个数；
     kept：modules（模块个数）、css（保留的自定义 CSS 字数）、links（是否保留了网站）、names（留下的容器、分页名字）
     safe：{ 模块类型: [字段] }，只能从固定选项里选、或者是数字和颜色的设置（由调用方从设置面板算出来）。给了以后，
     不在 safe、也不在上面两张表里的字段一律当成自己写的内容去掉：以后加了新模块、新设置忘了登记，最多是多去掉一点，不会漏出去 */
  function shareLayout({ page, root }, { defaults = {}, pageDefaults = {}, keepLinks = false, keepCss = true, safe = null } = {}) {
    const p = clone(page || {}), r = clone(root || {}), names = new Set();
    const removed = { content: 0, links: 0, place: 0, avatar: 0, feeds: 0, title: false, bgImage: false, css: false, secrets: 0 };
    for (const k of PRIVATE_PAGE) {
      if (k in p && p[k] !== pageDefaults[k]) removed.title = true;
      if (k in pageDefaults) p[k] = clone(pageDefaults[k]); else delete p[k];
    }
    if (p.bgType === 'image') { p.bgType = pageDefaults.bgType || 'theme'; removed.bgImage = true; } // 图片不在分享文件里
    if (typeof p.css === 'string' && p.css.trim() && !keepCss) { p.css = ''; removed.css = true; }
    const count = { n: 0 }; let modules = 0;
    const stack = [r];
    while (stack.length) {
      const n = stack.pop();
      if (!isObj(n)) continue;
      modules++;
      if (n.id !== 'root' && typeof n.name === 'string' && n.name.trim()) names.add(n.name.trim());
      const listed = new Set(), unlisted = [];
      if (safe) {
        for (const T of [SHARE_CATS, SHARE_ONLY]) for (const types of Object.values(T)) for (const k of types[n.type] || []) listed.add(k);
        const ok = new Set(safe[n.type] || []);
        for (const k of Object.keys(n)) if (!STRUCT.has(k) && !listed.has(k) && !ok.has(k) && typeof n[k] !== 'boolean' && typeof n[k] !== 'number') unlisted.push(k);
      }
      const touched = new Set();
      for (const [cat, ks] of [...Object.entries(SHARE_CATS), ...Object.entries(SHARE_ONLY)].map(([c, types]) => [c, types[n.type]]).concat([['content', unlisted]])) {
        if (!ks || !ks.length) continue;
        if (cat === 'links' && keepLinks) { for (const k of ks) if (k in n) n[k] = scrubUrls(n[k], count); continue; }
        const d = defaults[n.type] || {};
        let changed = false;
        for (const k of ks) {
          if (!(k in n)) continue;
          if (JSON.stringify(n[k]) !== JSON.stringify(d[k])) changed = true;
          if (k in d) n[k] = clone(d[k]); else delete n[k];
        }
        if (changed && !touched.has(cat)) { touched.add(cat); removed[cat]++; }
      }
      if (Array.isArray(n.kids)) stack.push(...n.kids);
    }
    removed.secrets = count.n;
    return { page: p, root: r, removed, kept: { modules, links: !!keepLinks, css: typeof p.css === 'string' ? p.css.trim().length : 0, names: [...names] } };
  }
  /* ---------- 导入前的改动预览（HB-036） ----------
   * cur、next：{ page, root, bgImage, avatarImage, myTpl, myThemes, spaces, shelf }；next 里没换的项可以和 cur 是同一个值或 undefined。
   * 返回：
   *   modules  { before, after, added: { 类型: 个数 }, removed: { 类型: 个数 } }（当前空间，不算容器 box / tabs / 页面）
   *   lost     { content, links, place, avatar, feeds }：当前布局里有、导入后不再有的个人内容（按 SHARE_CATS 的类别，每个字段值算一个）
   *   look     改了的外观字段（mode、accent、tint、font、radius、glass、bgType、colors、css）；title 标签页标题改没改
   *   spaces   null 或 { before, after, removed: [{ id, name }], added: [{ id, name }] }（只算没归档的）
   *   images   { bg, avatar }：'same' | 'add' | 'replace' | 'remove'
   *   myTpl / myThemes：null 或 { before, after }；shelf：null 或 { sessions: [前, 后], later: [前, 后] }
   *   same     什么都不变 */
  const LOOK_KEYS = ['mode', 'accent', 'tint', 'font', 'radius', 'glass', 'bgType', 'bgColor', 'bgColor2', 'bgFx', 'colors', 'css'];
  const CONTAINER = new Set(['box', 'tabs']);
  function typeCounts(root) {
    const out = {}; const stack = isObj(root) ? [root] : []; let first = true;
    while (stack.length) {
      const n = stack.pop(); if (!isObj(n)) continue;
      if (!first && typeof n.type === 'string' && !CONTAINER.has(n.type)) out[n.type] = (out[n.type] || 0) + 1;
      first = false;
      if (Array.isArray(n.kids)) stack.push(...n.kids);
    }
    return out;
  }
  function personal(root) {
    const out = {}; for (const c of Object.keys(SHARE_CATS)) out[c] = new Set();
    const stack = isObj(root) ? [root] : [];
    while (stack.length) {
      const n = stack.pop(); if (!isObj(n)) continue;
      for (const [cat, types] of Object.entries(SHARE_CATS)) for (const k of types[n.type] || []) {
        const v = n[k];
        if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
        out[cat].add(n.type + '.' + k + '=' + JSON.stringify(v));
      }
      if (Array.isArray(n.kids)) stack.push(...n.kids);
    }
    return out;
  }
  const imgChange = (a, b) => b === undefined || (a || '') === (b || '') ? 'same' : !a ? 'add' : !b ? 'remove' : 'replace';
  const liveSpaces = (sp) => (isObj(sp) && Array.isArray(sp.list) ? sp.list : []).filter(x => isObj(x) && !x.archived).map(x => ({ id: x.id, name: x.name || '' }));
  function importDiff(cur, next) {
    const a = typeCounts(cur.root), b = typeCounts(next.root);
    const sum = (o) => Object.values(o).reduce((x, y) => x + y, 0);
    const added = {}, removed = {};
    for (const t of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = (b[t] || 0) - (a[t] || 0); if (d > 0) added[t] = d; if (d < 0) removed[t] = -d; }
    const pa = personal(cur.root), pb = personal(next.root), lost = {};
    for (const c of Object.keys(pa)) lost[c] = [...pa[c]].filter(x => !pb[c].has(x)).length;
    const P = cur.page || {}, Q = next.page || {};
    const look = LOOK_KEYS.filter(k => JSON.stringify(P[k] ?? null) !== JSON.stringify(Q[k] ?? null));
    let spaces = null;
    if (next.spaces !== undefined && next.spaces !== cur.spaces) {
      const sa = liveSpaces(cur.spaces), sb = liveSpaces(next.spaces), ia = new Set(sa.map(x => x.id)), ib = new Set(sb.map(x => x.id));
      const sr = sa.filter(x => !ib.has(x.id)), sd = sb.filter(x => !ia.has(x.id));
      if (sr.length || sd.length) spaces = { before: sa.length, after: sb.length, removed: sr, added: sd };
    }
    const count = (x) => Array.isArray(x) ? x.length : 0;
    const listChange = (k) => next[k] === undefined || next[k] === cur[k] || JSON.stringify(next[k]) === JSON.stringify(cur[k]) ? null : { before: count(cur[k]), after: count(next[k]) };
    let shelf = null;
    if (next.shelf !== undefined && JSON.stringify(next.shelf) !== JSON.stringify(cur.shelf)) {
      const n = (s, k) => isObj(s) && Array.isArray(s[k]) ? s[k].length : 0;
      shelf = { sessions: [n(cur.shelf, 'sessions'), n(next.shelf, 'sessions')], later: [n(cur.shelf, 'later'), n(next.shelf, 'later')] };
    }
    const out = { modules: { before: sum(a), after: sum(b), added, removed }, lost, look, title: (P.title ?? '') !== (Q.title ?? ''), spaces,
      images: { bg: imgChange(cur.bgImage, next.bgImage), avatar: imgChange(cur.avatarImage, next.avatarImage) },
      myTpl: listChange('myTpl'), myThemes: listChange('myThemes'), shelf };
    out.same = JSON.stringify(cur.root) === JSON.stringify(next.root) && !look.length && !out.title && !spaces && out.images.bg === 'same' && out.images.avatar === 'same' && !out.myTpl && !out.myThemes && !shelf
      && JSON.stringify(P) === JSON.stringify(Q);
    return out;
  }

  /* 旧的接口（HB-005 起）：默认去掉所有个人内容 */
  function shareable(state, opts = {}) {
    const { page: p, root: r } = shareLayout(state, opts);
    return { app: 'Homebase', kind: 'share', v: 4, page: p, root: r };
  }

  /* ---------- 布局快照（HB-012） ----------
     存在 chrome.storage.local 的 layoutSnapshots 里，最旧的在前：
       { at, reason: 'open' | 'preset' | 'theme' | 'recipe' | 'reset' | 'restore' | 'import', layout: { v: 4, page, root }, bgImage? }
     打开主页时自动存一份（离上一份「打开时」的快照至少 SNAP_GAP），套用模板、恢复默认、恢复以前的版本之前也存一份。
     只有「恢复默认」会删背景图，所以只有那一份带 bgImage；新的带图快照进来时，旧的去掉图片，最多只占一张图的空间
     命名的版本（HB-041）：{ …, reason: 'named', name }，自己存的，不会被自动的挤掉，所有空间合起来最多 NAMED_MAX 份；
     自动的按空间（space，没有就是 default）各留最近 SNAP_MAX 份，所有空间合起来最多 AUTO_TOTAL 份。at 当作 id，同一个列表里不重复 */
  const SNAP_MAX = 10, SNAP_GAP = 30 * 60e3, NAMED_MAX = 20, AUTO_TOTAL = 30, SNAP_NAME_MAX = 60;
  const isSnapshot = (s) => !!s && typeof s === 'object' && Number.isFinite(s.at) && typeof s.reason === 'string' &&
    !!s.layout && typeof s.layout === 'object' && !!s.layout.root && typeof s.layout.root === 'object' &&
    (s.bgImage === undefined || isImageData(s.bgImage)) && (s.name === undefined || typeof s.name === 'string');
  const bodyOf = (s) => JSON.stringify({ page: s.layout.page, root: s.layout.root });
  const snapSpace = (s) => (typeof s.space === 'string' && s.space) || 'default';
  const isNamed = (s) => typeof s.name === 'string' && !!s.name;
  const cleanSnapName = (x) => typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, SNAP_NAME_MAX) : '';
  const namedCount = (list) => (Array.isArray(list) ? list : []).filter(s => isSnapshot(s) && isNamed(s)).length;
  /* 返回新的列表；不需要存（和最新的一份相同，或者「打开时」的快照间隔太短）时返回 null */
  function addSnapshot(list, entry, { now = Date.now(), gap = SNAP_GAP, max = SNAP_MAX, total = AUTO_TOTAL, namedMax = NAMED_MAX } = {}) {
    if (!isSnapshot(entry)) return null;
    const arr = (Array.isArray(list) ? list : []).filter(isSnapshot);
    const sp = snapSpace(entry), mine = arr.filter(s => snapSpace(s) === sp);
    entry = { ...entry };
    if (isNamed(entry)) {
      entry.name = cleanSnapName(entry.name);
      if (!entry.name || namedCount(arr) >= namedMax) return null;   // 命名的满了：先删掉几份
    } else {
      delete entry.name;
      const last = mine.filter(s => !isNamed(s)).pop();
      if (last && bodyOf(last) === bodyOf(entry) && !entry.bgImage) return null; // 和这个空间最新的一份自动保存相同
      if (entry.reason === 'open') {
        const lastOpen = [...mine].reverse().find(s => s.reason === 'open');
        if (lastOpen && now - lastOpen.at < gap) return null;
      }
    }
    while (arr.some(s => s.at === entry.at)) entry.at++;             // at 当作 id
    let out = entry.bgImage ? arr.map(s => { if (!s.bgImage) return s; const { bgImage, ...rest } = s; return rest; }) : arr.slice();
    out.push(entry);
    // 自动的：每个空间最近 max 份，合起来最多 total 份；命名的不动
    const autoOf = (o, f) => o.filter(s => !isNamed(s) && f(s));
    const extra = autoOf(out, s => snapSpace(s) === sp).length - max;
    if (extra > 0) { const drop = new Set(autoOf(out, s => snapSpace(s) === sp).slice(0, extra)); out = out.filter(s => !drop.has(s)); }
    const over = autoOf(out, () => true).length - total;
    if (over > 0) { const drop = new Set(autoOf(out, () => true).slice(0, over)); out = out.filter(s => !drop.has(s)); }
    return out;
  }
  /* 改名：只改命名的版本；名字清理后为空、找不到时返回 null */
  function renameSnapshot(list, at, name) {
    const n = cleanSnapName(name), arr = (Array.isArray(list) ? list : []).filter(isSnapshot);
    if (!n || !arr.some(s => s.at === at && isNamed(s))) return null;
    return arr.map(s => s.at === at ? { ...s, name: n } : s);
  }
  /* 删掉一份；找不到时返回 null */
  function deleteSnapshot(list, at) {
    const arr = (Array.isArray(list) ? list : []).filter(isSnapshot);
    return arr.some(s => s.at === at) ? arr.filter(s => s.at !== at) : null;
  }
  /* 某个空间的版本，新的在前：{ named, auto, orphan }。
     live：还在的空间 id（含归档的）；给了且是默认空间时，orphan 是已删除空间的版本（空间索引坏了时可能是唯一的副本，不自动删，列出来让人恢复或删除） */
  function snapshotsFor(list, space, live = null) {
    const all = (Array.isArray(list) ? list : []).filter(isSnapshot).reverse(), sp = space || 'default';
    const arr = all.filter(s => snapSpace(s) === sp);
    const keep = Array.isArray(live) ? new Set(['default', ...live]) : null;
    const orphan = keep && sp === 'default' ? all.filter(s => !keep.has(snapSpace(s))) : [];
    return { named: arr.filter(isNamed), auto: arr.filter(s => !isNamed(s)), orphan };
  }

  const HBBackup = { BACKUP_VERSION, MAX_IMAGE, MAX_TPL, MAX_THEMES, isImageData, isTemplate, buildBackup, parseBackup, PRIVATE_FIELDS, PRIVATE_PAGE, SHARE_CATS, SHARE_ONLY, stripSecrets, shareLayout, shareable, importDiff, SNAP_MAX, SNAP_GAP, NAMED_MAX, AUTO_TOTAL, SNAP_NAME_MAX, isSnapshot, addSnapshot, renameSnapshot, deleteSnapshot, snapshotsFor, cleanSnapName, namedCount };
  g.HBBackup = HBBackup;
  if (typeof module === 'object' && module.exports) module.exports = HBBackup;
})(typeof globalThis !== 'undefined' ? globalThis : this);
