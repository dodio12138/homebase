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

  const HBSchema = { MAX_DEPTH, depthOf, checkDepth, coerceFields, isSafeUrl, URL_FIELDS, fixUrls, fixIds, migrateTheme, OLD_THEME, NEW_THEME };
  g.HBSchema = HBSchema;
  if (typeof module === 'object' && module.exports) module.exports = HBSchema;
})(typeof globalThis !== 'undefined' ? globalThis : this);
