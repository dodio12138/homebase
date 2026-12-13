/* 工作空间（HB-024）：数据格式、校验和从单一布局迁移。
 * 页面里是 HBSpaces，Node 里 require 进来做单元测试。不碰 DOM、不读写存储：输入存储里读到的东西，返回要写回去的东西。
 *
 * 存储（chrome.storage.local）：
 *   layout  —— 当前空间的布局，还是 v4 格式（{ v: 4, page, root, savedAt }），另外带 space: 空间 id。
 *              旧版本的 Homebase 只认 layout，所以退回旧版本时照样能打开当前空间（其他空间看不到，但数据不动）。
 *   spaces  —— 空间索引：{ v: 1, active, list: [{ id, name, at, archived }], data: { id: 布局 } }
 *              data 里只放「不是当前空间」的布局；当前空间的布局在 layout 里，不重复存。
 *              name 为空表示默认名字（界面上显示「默认空间」并翻译，不把中文名字写死在数据里）。
 *   layoutV4Backup —— 第一次迁移前存储里原样的布局 { at, layout }，只写一次，退回或出问题时用。
 *
 * 每个空间是一份完整的 v4 布局：有自己的模块树、主题、搜索引擎和其他页面设置。 */
(function (g) {
  const SPACES_V = 1, DEFAULT_ID = 'default', MAX_SPACES = 50, MAX_NAME = 40;
  const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const clone = (o) => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
  const isLayout = (L) => isObj(L) && (isObj(L.root) || Array.isArray(L.blocks));
  const isId = (id) => typeof id === 'string' && ID.test(id);

  /* 列表里的一项。HB-026 的同步状态只在打开同步的空间上有：sync（跟随账号同步）、rev（最后一次推送或拉取的修订号）、pushedAt（那个版本的 savedAt） */
  function entry(id, x = {}) {
    const e = { id, name: typeof x.name === 'string' ? x.name.trim().slice(0, MAX_NAME) : '', at: Number.isFinite(x.at) ? x.at : 0, archived: x.archived === true };
    if (x.sync === true) {
      e.sync = true;
      if (Number.isInteger(x.rev) && x.rev > 0) e.rev = x.rev;
      if (Number.isFinite(x.pushedAt) && x.pushedAt > 0) e.pushedAt = x.pushedAt;
    }
    return e;
  }
  /* 只有一个默认空间的索引 */
  function fresh(now = 0, id = DEFAULT_ID) { return { v: SPACES_V, active: id, list: [entry(id, { at: now })], data: {} }; }
  /* 不和已有的重复的新 id */
  function newId(taken, base = 's') {
    const has = (x) => taken instanceof Set ? taken.has(x) : taken.includes(x);
    let id; do id = base + '-' + Math.random().toString(36).slice(2, 8); while (has(id));
    return id;
  }

  /* 校验读进来的索引。不修改输入。不是索引（不是对象、版本不对、没有 list）时返回 null。
   * 返回 { spaces, fixes }，fixes 是修正过的地方（'bad-entry' 'bad-data' 'orphan' 'active' 'active-archived' 'active-data' 'empty'）。
   * 不丢布局：data 里有、list 里没有的空间补一个条目；data 里有当前空间的（不应该有）改成另一个空间留着 */
  function clean(raw) {
    if (!isObj(raw) || raw.v !== SPACES_V || !Array.isArray(raw.list)) return null;
    const fixes = [], list = [], seen = new Set();
    for (const x of raw.list) {
      if (!isObj(x) || !isId(x.id) || seen.has(x.id)) { fixes.push('bad-entry'); continue; }
      seen.add(x.id); list.push(entry(x.id, x));
    }
    const data = {};
    for (const [id, L] of Object.entries(isObj(raw.data) ? raw.data : {})) {
      if (!isId(id) || !isLayout(L)) { fixes.push('bad-data'); continue; }
      if (!seen.has(id)) { seen.add(id); list.push(entry(id)); fixes.push('orphan'); }
      data[id] = clone(L);
    }
    if (!list.length) { list.push(entry(DEFAULT_ID)); seen.add(DEFAULT_ID); fixes.push('empty'); }
    let active = isId(raw.active) && seen.has(raw.active) ? raw.active : null;
    if (!active) { active = (list.find(x => !x.archived) || list[0]).id; fixes.push('active'); }
    const a = list.find(x => x.id === active);
    if (a.archived) { a.archived = false; fixes.push('active-archived'); }
    if (data[active]) {
      const id = newId(seen, active.slice(0, 30)); seen.add(id);
      list.push({ ...entry(id), name: a.name }); data[id] = data[active]; delete data[active]; fixes.push('active-data');
    }
    const out = { v: SPACES_V, active, list, data };
    if (raw.chip === false) out.chip = false; // 不在主页上显示切换按钮（HB-025）
    if (raw.auto !== undefined) { // 按时间切换的规则（HB-032）；没设过的不加
      const a = cleanAuto(raw.auto);
      if (JSON.stringify(a) !== JSON.stringify(raw.auto)) fixes.push('auto');
      out.auto = a;
    }
    return { spaces: out, fixes };
  }
  /* 丢了信息的修正（需要先把原样的索引备份起来） */
  const LOSSY = new Set(['bad-entry', 'bad-data']);

  /* ---------- 按时间切换（HB-032） ----------
   * spaces.auto = { on, rules: [{ id, space, days: [0..6]（0 是星期日）, from: 'HH:MM', to: 'HH:MM' }], rest, last }
   *   rules 按顺序找第一条符合现在的；都不符合时是「其余时间」，用 rest（空：不换）。
   *   from 晚于 to 时跨午夜（算开始那天的）；from 等于 to 时是那几天全天。
   *   last：上一次按规则切到的时段（'规则 id@开始那天的日期' 或 'rest'）。只有时段变了才换，所以中间手动换的空间保留到下一个时段。
   *   时段带日期：同一条规则每天是新的时段（星期三手动换走了，星期四照样换；中间没打开过新标签页也一样）。
   * 默认关闭；规则只在这台电脑上（不跟着同步），跟着完整备份走。 */
  const MAX_RULES = 12, HHMM = /^([01]\d|2[0-3]):[0-5]\d$/, ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
  const AUTO_DEF = { on: false, rules: [], rest: '', last: '' };
  function cleanAuto(a) {
    const o = clone(AUTO_DEF);
    if (!isObj(a)) return o;
    if (typeof a.on === 'boolean') o.on = a.on;
    const ids = new Set();
    for (const r of Array.isArray(a.rules) ? a.rules : []) {
      if (o.rules.length >= MAX_RULES || !isObj(r) || !isId(r.space)) continue;
      const days = Array.isArray(r.days) ? [...new Set(r.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
      if (!days.length) continue;
      let id = typeof r.id === 'string' && /^[\w-]{1,40}$/.test(r.id) && r.id !== 'rest' && !ids.has(r.id) ? r.id : null;
      if (!id) { id = 'r' + o.rules.length; while (ids.has(id)) id += 'x'; }
      ids.add(id);
      o.rules.push({ id, space: r.space, days, from: HHMM.test(r.from) ? r.from : '09:00', to: HHMM.test(r.to) ? r.to : '18:00' });
    }
    if (isId(a.rest)) o.rest = a.rest;
    if (typeof a.last === 'string' && (a.last === 'rest' || (/^[\w-]{1,40}@\d{4}-\d\d-\d\d$/.test(a.last) && ids.has(a.last.split('@')[0])))) o.last = a.last;
    return o;
  }
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
  /* 规则 r 在 now 时符不符合 */
  function ruleOn(r, now) {
    const m = now.getHours() * 60 + now.getMinutes(), d = now.getDay(), f = mins(r.from), t = mins(r.to);
    if (f === t) return r.days.includes(d);
    if (f < t) return r.days.includes(d) && m >= f && m < t;
    return (r.days.includes(d) && m >= f) || (r.days.includes((d + 6) % 7) && m < t); // 跨午夜：算开始那天的
  }
  const ymd = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  /* 现在的时段：{ key: '规则 id@开始那天' 或 'rest', space: 要用的空间（'' 表示不换） }。跨午夜的规则过了午夜还算开始那天的 */
  function autoSlot(auto, now = new Date()) {
    const r = (auto?.rules || []).find(x => ruleOn(x, now));
    if (!r) return { key: 'rest', space: auto?.rest || '' };
    const f = mins(r.from), m = now.getHours() * 60 + now.getMinutes();
    const start = new Date(now); if (f > mins(r.to) && m < f) start.setDate(start.getDate() - 1);
    return { key: r.id + '@' + ymd(start), space: r.space };
  }
  /* 现在要不要按规则换：时段变了时返回 { key, space, go }；go 是要换过去的空间 id（已经在那里、空间不在或已归档时为 null，只记下时段）。不用管时返回 null */
  function autoDue(spaces, now = new Date()) {
    const a = spaces?.auto;
    if (!a || !a.on) return null;
    const s = autoSlot(a, now);
    if (s.key === a.last) return null;
    const e = s.space && find(spaces, s.space);
    return { ...s, go: e && !e.archived && s.space !== spaces.active ? s.space : null };
  }
  /* 记下这次的时段（不修改输入） */
  function autoMark(spaces, key) { const s = copy(spaces); s.auto = { ...cleanAuto(s.auto), last: key }; return s; }
  /* 到下一次真的换时段还有多少毫秒（至少 1 秒）；关闭或没有规则时返回 null。
   * 时段只会在某条规则的开始 / 结束或午夜变，往后看 8 天里的这些时间点，找第一个时段和现在不一样的 */
  function autoNext(auto, now = new Date()) {
    if (!auto?.on || !auto.rules?.length) return null;
    const cur = autoSlot(auto, now).key, times = [...new Set(['00:00', ...auto.rules.flatMap(r => [r.from, r.to])])];
    const pts = [];
    for (let day = 0; day <= 8; day++) for (const t of times) {
      const at = new Date(now); at.setDate(at.getDate() + day); at.setHours(+t.slice(0, 2), +t.slice(3), 0, 0);
      if (at > now) pts.push(at);
    }
    pts.sort((x, y) => x - y);
    const hit = pts.find(t => autoSlot(auto, t).key !== cur);
    return hit ? Math.max(1000, hit - now) : null;
  }

  /* 启动时调用：从存储里读到的 { layout, spaces, layoutV4Backup } 算出这次用的索引，以及要写回存储的键。幂等：第二次调用不再写东西。
   *   - 还没有索引（以前的版本）：当前布局变成默认空间；存储里有布局时，写入索引，并把原样的布局存进 layoutV4Backup（已有就不覆盖）；
   *     全新安装（没有布局）什么都不写，和以前一样等第一次改动时再保存；
   *   - 索引坏了：原样存进 spacesBroken，重建一个只有当前空间的索引（别的空间的数据在 spacesBroken 里）；
   *   - 布局上的 space 和索引的 active 不一样（比如旧版本写过布局）：以布局为准，它就是当前空间。
   * 返回 { spaces, write, fixes }；write 为空对象表示不用写 */
  function migrate({ layout, spaces: raw, layoutV4Backup } = {}, { now = Date.now() } = {}) {
    const write = {}, tag = isLayout(layout) && isId(layout.space) ? layout.space : null;
    let spaces, fixes = [];
    if (raw === undefined || raw === null) {
      spaces = fresh(now, tag || DEFAULT_ID);
      if (isLayout(layout)) {
        write.spaces = spaces;
        if (!isObj(layoutV4Backup)) write.layoutV4Backup = { at: now, layout: clone(layout) };
        fixes.push('migrated');
      }
      return { spaces, write, fixes };
    }
    const c = clean(raw);
    if (!c) {
      spaces = fresh(now, tag || DEFAULT_ID);
      write.spaces = spaces; write.spacesBroken = { at: now, spaces: clone(raw) };
      return { spaces, write, fixes: ['broken'] };
    }
    spaces = c.spaces; fixes = c.fixes;
    if (fixes.some(f => LOSSY.has(f))) write.spacesBroken = { at: now, spaces: clone(raw) };
    if (tag && tag !== spaces.active) {
      if (!spaces.list.some(x => x.id === tag)) spaces.list.push(entry(tag, { at: now }));
      if (spaces.data[tag]) { // 索引里还存着这个空间的旧布局：当前布局才是新的；旧的留成另一个空间
        const id = newId(spaces.list.map(x => x.id), tag.slice(0, 30));
        spaces.list.push(entry(id, { name: (spaces.list.find(x => x.id === tag) || {}).name, at: now })); spaces.data[id] = spaces.data[tag]; delete spaces.data[tag];
      }
      spaces.active = tag; spaces.list.find(x => x.id === tag).archived = false;
      fixes.push('tag');
    }
    if (fixes.length) write.spaces = spaces;
    return { spaces, write, fixes };
  }

  /* ---------- 操作（HB-025） ----------
     都不修改输入，返回新的索引；做不了（id 不存在、对当前空间归档等）时返回 null。
     当前空间的布局在调用方手里（存储里的 layout），所以换空间时由调用方传进来、拿走目标空间的布局 */
  const copy = (spaces) => clone(spaces);
  const find = (spaces, id) => spaces.list.find(x => x.id === id);
  const live = (spaces) => spaces.list.filter(x => !x.archived);
  /* 新建一个空间：layout 是它的布局（新的空白主页，或当前空间的副本）。after：放在这个空间后面，默认放最后 */
  function add(spaces, { name = '', layout, now = Date.now(), after } = {}) {
    if (!isLayout(layout) || spaces.list.length >= MAX_SPACES) return null;
    const s = copy(spaces), id = newId(s.list.map(x => x.id));
    const e = entry(id, { name, at: now }), i = after ? s.list.findIndex(x => x.id === after) : -1;
    if (i >= 0) s.list.splice(i + 1, 0, e); else s.list.push(e);
    const { space, ...L } = clone(layout); s.data[id] = { ...L, savedAt: now };
    return { spaces: s, id };
  }
  function rename(spaces, id, name) {
    const s = copy(spaces), e = find(s, id);
    if (!e || typeof name !== 'string') return null;
    e.name = name.trim().slice(0, MAX_NAME);
    return s;
  }
  /* 换到另一个空间：current 是当前空间的布局（存进索引），返回 { spaces, layout }，layout 是目标空间的布局（从索引里拿出来） */
  function switchTo(spaces, id, current) {
    const e = find(spaces, id);
    if (!e || e.archived || id === spaces.active || !isLayout(current) || !isLayout(spaces.data[id])) return null;
    const s = copy(spaces), { space, ...cur } = clone(current);
    const layout = s.data[id]; delete s.data[id];
    s.data[s.active] = cur; s.active = id;
    return { spaces: s, layout };
  }
  /* 归档：不显示在切换列表里，数据还在。当前空间不能归档（先换到别的空间） */
  function archive(spaces, id) {
    const e = find(spaces, id);
    if (!e || e.archived || id === spaces.active) return null;
    const s = copy(spaces); find(s, id).archived = true; return s;
  }
  function unarchive(spaces, id) {
    const e = find(spaces, id);
    if (!e || !e.archived) return null;
    const s = copy(spaces); find(s, id).archived = false; return s;
  }
  /* 永久删除：只能删已归档的。返回 { spaces, removed }，removed 交给 putBack 撤销 */
  function remove(spaces, id) {
    const i = spaces.list.findIndex(x => x.id === id);
    if (i < 0 || !spaces.list[i].archived || id === spaces.active) return null;
    const s = copy(spaces), e = s.list.splice(i, 1)[0], layout = s.data[id]; delete s.data[id];
    return { spaces: s, removed: { entry: e, layout, index: i } };
  }
  function putBack(spaces, removed) {
    if (!removed || !removed.entry || find(spaces, removed.entry.id) || !isLayout(removed.layout)) return null;
    const s = copy(spaces);
    s.list.splice(Math.min(removed.index, s.list.length), 0, clone(removed.entry)); s.data[removed.entry.id] = clone(removed.layout);
    return s;
  }
  /* 在列表里挪一位（只在没归档的空间之间挪）。dir：-1 上移，1 下移 */
  function move(spaces, id, dir) {
    const vis = live(spaces).map(x => x.id), i = vis.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= vis.length) return null;
    const s = copy(spaces), a = s.list.findIndex(x => x.id === id), b = s.list.findIndex(x => x.id === vis[j]);
    [s.list[a], s.list[b]] = [s.list[b], s.list[a]];
    return s;
  }

  /* ---------- 同步（HB-026） ----------
     收到同步里一个空间的版本 remote = { rev, savedAt, layout } 时怎么办。e 是本地的条目（没有就是 undefined），local 是本地这个空间的布局。
     same(a, b)：两份布局内容一样（由调用方比较，这里不关心格式）。返回：
       'create'        本地没有这个空间：新建
       'ignore'        本地关了这个空间的同步
       'seen'          这个版本已经推送或拉取过（修订号和保存时间都一样）
       'same'          内容一样，只记下修订号
       'take'          本地没有没推送的改动：用同步来的
     同步里的修订号不比本地记的新、却又不是那个版本：另一台电脑同时推送，把这里推送的那份盖掉了。这里的那份在同步里已经没了，算两边都改了
       'conflict-take' 两边都改了，同步来的更新：用同步来的，本地的存成副本
       'conflict-keep' 两边都改了，本地的更新：留着本地的（之后推送），同步来的存成副本 */
  function syncPull(e, local, remote, same) {
    if (!remote || !Number.isInteger(remote.rev) || !isLayout(remote.layout)) return 'ignore';
    if (!e) return 'create';
    if (!e.sync) return 'ignore';
    const rev = e.rev || 0;
    if (remote.rev === rev && remote.savedAt === e.pushedAt) return 'seen';
    if (!isLayout(local) || same(local, remote.layout)) return isLayout(local) ? 'same' : 'take';
    const dirty = !e.pushedAt || (local.savedAt || 0) > e.pushedAt || remote.rev <= rev;
    if (!dirty) return 'take';
    return (remote.savedAt || 0) >= (local.savedAt || 0) ? 'conflict-take' : 'conflict-keep';
  }
  /* 这个空间有没有要推送的改动 */
  const syncDirty = (e, local) => !!e && e.sync === true && isLayout(local) && (!e.pushedAt || (local.savedAt || 0) > e.pushedAt);

  /* 当前空间在索引里的条目 */
  const activeEntry = (spaces) => spaces.list.find(x => x.id === spaces.active);
  /* 完整备份里的空间部分：索引 + 其他空间的布局（当前空间的布局就是备份里的 page / root） */
  const forBackup = (spaces) => clone({ v: spaces.v, active: spaces.active, list: spaces.list, data: spaces.data, ...(spaces.chip === false ? { chip: false } : {}), ...(spaces.auto ? { auto: spaces.auto } : {}) });

  const HBSpaces = { SPACES_V, DEFAULT_ID, MAX_SPACES, MAX_NAME, isId, isLayout, entry, fresh, newId, clean, migrate, activeEntry, forBackup, live, add, rename, switchTo, archive, unarchive, remove, putBack, move, syncPull, syncDirty,
    MAX_RULES, ALL_DAYS, AUTO_DEF, cleanAuto, ruleOn, autoSlot, autoDue, autoMark, autoNext };
  g.HBSpaces = HBSpaces;
  if (typeof module === 'object' && module.exports) module.exports = HBSpaces;
})(typeof globalThis !== 'undefined' ? globalThis : this);
