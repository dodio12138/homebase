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
 *   iconStore、wxCache、rssCache       缓存，会自动重新获取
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

  /* ---------- 分享 ----------
   * 分享一个布局（以后的模板 / Recipe 分享用）时去掉个人内容，只留结构、样式和不含隐私的设置。
   * 去掉的字段：{ 模块类型: [字段] }；值换成这个字段的默认值（由调用方传入 defaults，没有就删掉） */
  const PRIVATE_FIELDS = {
    note: ['text'],                         // 便签内容
    todo: ['items'],                        // 待办事项
    focus: ['focus'],                       // 今日焦点
    calendar: ['events'],                   // 日程
    countdown: ['title', 'date'],           // 倒数的事情和日期
    weather: ['city'],                      // 所在城市
    avatar: ['avatarUrl', 'letter', 'href'],// 头像地址、名字首字母、账号链接
    shortcuts: ['links', 'folder', 'groups'], // 自己的网站列表、书签文件夹名、入口组（HB-031）
    bmcards: ['folders'],                   // 书签文件夹
    folders: ['exclude'],
    search: ['custom'],                     // 自定义搜索引擎地址
    quote: ['custom'],                      // 自己写的语录
    rss: ['feeds'],                         // 订阅的源
  };
  const PRIVATE_PAGE = ['title'];           // 标签页标题可能是名字
  function shareable({ page, root }, { defaults = {}, pageDefaults = {} } = {}) {
    const p = clone(page || {}), r = clone(root || {});
    for (const k of PRIVATE_PAGE) { if (k in pageDefaults) p[k] = clone(pageDefaults[k]); else delete p[k]; }
    const stack = [r];
    while (stack.length) {
      const n = stack.pop();
      if (!isObj(n)) continue;
      for (const k of PRIVATE_FIELDS[n.type] || []) {
        if (!(k in n)) continue;
        const d = defaults[n.type];
        if (d && k in d) n[k] = clone(d[k]); else delete n[k];
      }
      if (Array.isArray(n.kids)) stack.push(...n.kids);
    }
    return { app: 'Homebase', kind: 'share', v: 4, page: p, root: r };
  }

  /* ---------- 布局快照（HB-012） ----------
     存在 chrome.storage.local 的 layoutSnapshots 里，最旧的在前：
       { at, reason: 'open' | 'preset' | 'theme' | 'recipe' | 'reset' | 'restore' | 'import', layout: { v: 4, page, root }, bgImage? }
     打开主页时自动存一份（离上一份「打开时」的快照至少 SNAP_GAP），套用模板、恢复默认、恢复以前的版本之前也存一份。
     只有「恢复默认」会删背景图，所以只有那一份带 bgImage；新的带图快照进来时，旧的去掉图片，最多只占一张图的空间 */
  const SNAP_MAX = 10, SNAP_GAP = 30 * 60e3;
  const isSnapshot = (s) => !!s && typeof s === 'object' && Number.isFinite(s.at) && typeof s.reason === 'string' &&
    !!s.layout && typeof s.layout === 'object' && !!s.layout.root && typeof s.layout.root === 'object' &&
    (s.bgImage === undefined || isImageData(s.bgImage));
  const bodyOf = (s) => JSON.stringify({ page: s.layout.page, root: s.layout.root });
  /* 返回新的列表；不需要存（和最新的一份相同，或者「打开时」的快照间隔太短）时返回 null */
  function addSnapshot(list, entry, { now = Date.now(), gap = SNAP_GAP, max = SNAP_MAX } = {}) {
    if (!isSnapshot(entry)) return null;
    const arr = (Array.isArray(list) ? list : []).filter(isSnapshot);
    const last = arr[arr.length - 1];
    if (last && bodyOf(last) === bodyOf(entry) && !entry.bgImage) return null;
    if (entry.reason === 'open') {
      const lastOpen = [...arr].reverse().find(s => s.reason === 'open');
      if (lastOpen && now - lastOpen.at < gap) return null;
    }
    const out = entry.bgImage ? arr.map(s => { if (!s.bgImage) return s; const { bgImage, ...rest } = s; return rest; }) : arr.slice();
    out.push(entry);
    return out.slice(-max);
  }

  const HBBackup = { BACKUP_VERSION, MAX_IMAGE, MAX_TPL, MAX_THEMES, isImageData, isTemplate, buildBackup, parseBackup, PRIVATE_FIELDS, PRIVATE_PAGE, shareable, SNAP_MAX, SNAP_GAP, isSnapshot, addSnapshot };
  g.HBBackup = HBBackup;
  if (typeof module === 'object' && module.exports) module.exports = HBBackup;
})(typeof globalThis !== 'undefined' ? globalThis : this);
