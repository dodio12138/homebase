/* Homebase 存储数据的校验和迁移（HB-003）：纯函数，不碰 DOM 和存储。
 * 在页面里挂到 globalThis.HBSchema；在 Node 里可以 require，给单元测试用。
 * 原则：能修就修，修不了才放弃；不删除用户内容，只修正类型、ID 和危险的 URL；
 * 每处修正都通过 onFix(说明, 级别) 报告，调用方据此决定是否备份原数据并保存。级别：
 *   'safe'  不丢信息的类型转换（"300" → 300），不需要备份，也不必马上保存；
 *   'save'  结构修复（补上或换掉 ID、根节点不是容器），不丢内容，但要保存，否则每次打开结果都不一样；
 *   'lossy' 用默认值替换了读不懂的值、清空了危险地址：先备份原数据再保存。 */
(function (g) {
  'use strict';

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const kind = (v) => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const noop = () => {};

  /* 模块树最多嵌套多少层。正常布局不到 10 层；太深的数据（损坏或恶意的）直接拒绝，不去递归它 */
  const MAX_DEPTH = 256;

  /* 不递归地算出嵌套深度（根是 0）。超过 max 时立刻停下并返回 Infinity */
  function depthOf(n, max = MAX_DEPTH) {
    let deepest = 0;
    const stack = [[n, 0]];
    while (stack.length) {
      const [x, d] = stack.pop();
      if (d > deepest) { deepest = d; if (deepest > max) return Infinity; }
      if (x && Array.isArray(x.kids)) for (const k of x.kids) stack.push([k, d + 1]);
    }
    return deepest;
  }
  function checkDepth(n, max = MAX_DEPTH) {
    if (depthOf(n, max) > max) throw new Error(`模块嵌套超过 ${max} 层`);
  }

  /* ---------- 字段类型 ----------
   * 按默认值的类型修正 obj 里的已知字段（未知字段原样保留，兼容以后的版本）：
   * - 默认是数字：能转成有限数字的字符串就转，否则用默认值；
   * - 默认是字符串：数字转成字符串，其他用默认值；
   * - 默认是布尔 / 数组：类型不对就用默认值；
   * - 默认是 null 或对象：不检查（这些字段允许多种形式）。
   * enums: { 字段: [允许的值] }，不在里面的用默认值。直接修改 obj，返回 obj。 */
  function coerceFields(obj, def, { enums = {}, onFix = noop, where = '' } = {}) {
    for (const k of Object.keys(def)) {
      if (!(k in obj)) continue;
      const d = def[k], v = obj[k], dk = kind(d), vk = kind(v);
      let nv = v, level = 'lossy';
      if (dk === 'number') {
        if (vk === 'number' && Number.isFinite(v)) nv = v;
        else if (vk === 'string' && v.trim() !== '' && Number.isFinite(+v)) { nv = +v; level = 'safe'; }
        else nv = d;
      } else if (dk === 'string') {
        if (vk === 'string') nv = v;
        else if (vk === 'number' && Number.isFinite(v)) { nv = String(v); level = 'safe'; }
        else nv = d;
      } else if (dk === 'boolean' || dk === 'array') nv = vk === dk ? v : d;
      if (enums[k] && !enums[k].includes(nv)) { nv = d; level = 'lossy'; }
      if (nv !== v) { obj[k] = typeof nv === 'object' && nv ? clone(nv) : nv; onFix(`${where}${k}: ${short(v)} → ${short(nv)}`, level); }
    }
    return obj;
  }
  const short = (v) => { const s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 40 ? s.slice(0, 37) + '…' : s; };

  /* ---------- URL ----------
   * 存储里的链接最终会成为 <a href>。javascript: / vbscript: / data: 这类地址会执行代码或伪装内容，一律清空；
   * 其他（http、https、chrome、file、mailto、没写协议的）原样保留。浏览器解析协议时会忽略其中的空白和控制字符，这里也一样。 */
  function isSafeUrl(u) {
    if (typeof u !== 'string') return false;
    const s = u.replace(/[\u0000- \u007f]/g, '').toLowerCase();
    return !/^(javascript|vbscript|data):/.test(s);
  }
  /* ---------- 快捷方式的附加信息（HB-030） ----------
   * tags：字符串数组（每个最多 24 字，最多 12 个，不分大小写去重）；desc：最多 300 字；color：#rrggbb；
   * icon：几个字（emoji 或字母，最多 8 字）或者 data:image/(png|jpeg|webp|gif);base64,…（最多 16000 字符，本机上传、缩小过的图）。
   *   不接受网址：远程图片会在每次打开时请求别人的服务器（泄露浏览行为）；也不接受 svg。
   * added：加进来的时间（毫秒）。读不懂的值去掉，通过 onFix 报告（'lossy'）；返回新对象，原来的不动。 */
  const LINK_META = ['tags', 'desc', 'color', 'icon', 'added'];
  const MAX_TAGS = 12, MAX_TAG = 24, MAX_DESC = 300, MAX_ICON_TEXT = 8, MAX_ICON_DATA = 16000;
  const ICON_DATA = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
  function cleanTags(v) {
    if (!Array.isArray(v)) return null;
    const out = [], seen = new Set();
    for (const x of v) {
      if (typeof x !== 'string') continue;
      const t = x.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG);
      if (!t || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase()); out.push(t);
      if (out.length >= MAX_TAGS) break;
    }
    return out;
  }
  function cleanIcon(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    if (s.startsWith('data:')) return s.length <= MAX_ICON_DATA && ICON_DATA.test(s) ? s : null;
    if (!s || /[<>]/.test(s)) return null; // 文字图标按文字显示（textContent）；网址太长，过不了下面的字数
    return [...s].length <= MAX_ICON_TEXT ? s : null;
  }
  function cleanLinkMeta(l, onFix = noop, where = '') {
    if (!isObj(l)) return l;
    let out = null;
    const drop = (k, why) => { out = out || { ...l }; delete out[k]; onFix(`${where}${k}: ${why} ${short(l[k])}`, 'lossy'); };
    const put = (k, v) => { out = out || { ...l }; out[k] = v; };
    if ('tags' in l) { const t = cleanTags(l.tags); if (!t) drop('tags', '不是列表'); else if (!t.length) { out = out || { ...l }; delete out.tags; } else if (JSON.stringify(t) !== JSON.stringify(l.tags)) put('tags', t); }
    if ('desc' in l) { if (typeof l.desc !== 'string') drop('desc', '不是文字'); else if (!l.desc.trim()) { out = out || { ...l }; delete out.desc; } else if (l.desc.length > MAX_DESC) put('desc', l.desc.slice(0, MAX_DESC)); }
    if ('color' in l && !(typeof l.color === 'string' && /^#[0-9a-f]{6}$/i.test(l.color))) drop('color', '不是颜色');
    if ('icon' in l) { const c = cleanIcon(l.icon); if (c == null) drop('icon', '不能用的图标'); else if (c !== l.icon) put('icon', c); }
    if ('added' in l && !(typeof l.added === 'number' && Number.isFinite(l.added) && l.added > 0)) drop('added', '不是时间');
    return out || l;
  }

  /* ---------- 入口组（HB-031） ----------
   * 网站图标模块（来源是「快捷方式」）的 groups：[{ id, title, icon?, color?, links: [{ title, url }] }]，一次打开几个网页。
   * 存在已有模块的字段里，不是新的模块类型：旧版本不认识这个字段会原样保留，不会丢。
   * 最多 MAX_GROUPS 组，每组最多 MAX_GROUP_LINKS 个网页；网址和快捷方式一样过 isSafeUrl；读不懂的去掉并报告。 */
  const MAX_GROUPS = 24, MAX_GROUP_LINKS = 12, MAX_GROUP_TITLE = 60;
  function cleanGroups(v, onFix = noop, where = '') {
    if (!Array.isArray(v)) { onFix(`${where}groups: 不是列表 ${short(v)}`, 'lossy'); return []; }
    const out = [], ids = new Set();
    v.forEach((g, gi) => {
      if (!isObj(g) || out.length >= MAX_GROUPS) { onFix(`${where}groups[${gi}]: 去掉`, 'lossy'); return; }
      let changed = false;
      const title = (typeof g.title === 'string' ? g.title : String(g.title ?? '')).slice(0, MAX_GROUP_TITLE);
      if (title !== g.title) changed = true;
      let id = typeof g.id === 'string' && /^[\w-]{1,40}$/.test(g.id) && !ids.has(g.id) ? g.id : null;
      if (!id) { id = 'g' + gi + '-' + out.length; while (ids.has(id)) id += 'x'; changed = true; }
      ids.add(id);
      const links = (Array.isArray(g.links) ? g.links : []).filter(l => isObj(l) && typeof l.url === 'string' && l.url && isSafeUrl(l.url))
        .slice(0, MAX_GROUP_LINKS).map(l => ({ title: typeof l.title === 'string' ? l.title.slice(0, 200) : '', url: l.url }));
      if (!Array.isArray(g.links) || links.length !== g.links.length || links.some((l, i) => l.title !== g.links[i].title || Object.keys(g.links[i]).length !== 2)) changed = true;
      const ng = { ...g, id, title, links };
      const meta = cleanLinkMeta(ng, (m) => { changed = true; onFix(`${where}groups[${gi}].${m}`, 'lossy'); });
      if (changed) onFix(`${where}groups[${gi}]: 修正`, 'lossy');
      out.push(meta);
    });
    return out;
  }

  /* 各模块里存的 URL：{ 类型: 字段 }，以及 shortcuts.links 里每一项的 url */
  const URL_FIELDS = { link: ['url'], avatar: ['href', 'avatarUrl'] };
  function fixUrls(n, onFix = noop, where = '') {
    for (const k of URL_FIELDS[n.type] || []) {
      if (n[k] != null && !isSafeUrl(n[k])) { onFix(`${where}${k}: 不安全的地址已清空 ${short(n[k])}`, 'lossy'); n[k] = ''; }
    }
    if (n.type === 'shortcuts' && Array.isArray(n.links)) {
      const before = n.links.length;
      n.links = n.links.filter(l => isObj(l)).map((l, i) => {
        const t = l.title == null ? '' : typeof l.title === 'string' ? l.title : String(l.title);
        const u = typeof l.url === 'string' ? l.url : '';
        if (u !== l.url) onFix(`${where}links[${i}].url: ${short(l.url)} → ""`, 'lossy');
        return t === l.title && u === l.url ? l : { ...l, title: t, url: u };
      });
      if (n.links.length !== before) onFix(`${where}links: 去掉 ${before - n.links.length} 个无效项`, 'lossy');
      n.links.forEach((l, i) => { if (!isSafeUrl(l.url)) { onFix(`${where}links[${i}].url: 不安全的地址已清空 ${short(l.url)}`, 'lossy'); l.url = ''; } });
      n.links = n.links.map((l, i) => cleanLinkMeta(l, onFix, `${where}links[${i}].`));
    }
    if (n.type === 'shortcuts' && n.groups !== undefined) {
      const before = JSON.stringify(n.groups);
      let lossy = false;
      const g = cleanGroups(n.groups, (m, lv) => { lossy = true; onFix(m, lv); }, where);
      if (lossy || JSON.stringify(g) !== before) n.groups = g;
    }
    return n;
  }

  /* ---------- ID ----------
   * 规范化之后调用：根的 ID 固定是 'root'；其他节点的 ID 必须是非空字符串、在整棵树里唯一、不能是 'root'。
   * 重复时保留先出现的（按深度优先顺序），后面的换新 ID。不递归。 */
  function fixIds(root, newId, onFix = noop) {
    const seen = new Set(['root']);
    const stack = (root.kids || []).slice().reverse();
    while (stack.length) {
      const n = stack.pop();
      let id = n.id;
      if (typeof id === 'number' && Number.isFinite(id)) id = String(id);
      if (typeof id !== 'string' || !id || seen.has(id)) {
        let nid; do nid = newId(); while (seen.has(nid));
        onFix(`id ${short(n.id)} → ${nid}（${!n.id && n.id !== 0 ? '缺少' : seen.has(id) ? '重复' : '类型不对'}）`, 'save');
        id = nid;
      }
      n.id = id; seen.add(id);
      if (Array.isArray(n.kids)) for (let i = n.kids.length - 1; i >= 0; i--) stack.push(n.kids[i]);
    }
    return root;
  }

  /* ---------- 主题迁移（v2.3） ----------
   * v2.3 之前默认是「跟随系统」配色 + 蓝色强调色；v2.3 换成了青色主题色。
   * 没有 v23 标记的旧数据：还停在旧默认值（或没写）的字段换成新默认；用户自己选过的配色、背景都保留。
   * 以前这里会无条件改写 mode / accent / bgType，选了深色主题的老用户会被改回默认（HB-003）。
   * 输入是存储里的原始 page，不修改它；幂等。 */
  const OLD_THEME = { mode: 'auto', accent: '#3a6df0' };
  const NEW_THEME = { mode: 'tint', accent: '#199da9' };
  function migrateTheme(p) {
    const o = isObj(p) ? { ...p } : {};
    if (o.v23) return o;
    for (const k of Object.keys(OLD_THEME)) if (o[k] == null || o[k] === OLD_THEME[k]) o[k] = NEW_THEME[k];
    o.v23 = true;
    return o;
  }

  const HBSchema = { MAX_DEPTH, depthOf, checkDepth, coerceFields, isSafeUrl, URL_FIELDS, fixUrls, LINK_META, MAX_TAGS, MAX_ICON_DATA, cleanTags, cleanIcon, cleanLinkMeta, MAX_GROUPS, MAX_GROUP_LINKS, cleanGroups, fixIds, migrateTheme, OLD_THEME, NEW_THEME };
  g.HBSchema = HBSchema;
  if (typeof module === 'object' && module.exports) module.exports = HBSchema;
})(typeof globalThis !== 'undefined' ? globalThis : this);
