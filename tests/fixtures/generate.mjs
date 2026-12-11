// 生成 tests/fixtures/*.json。手写的小样本直接写在这里；大样本用 app.js 自己的 mk/box 在页面里构造，
// 再把 ID 改成固定编号，保证每次生成结果一样。所有数据都是虚构的。
//   node tests/fixtures/generate.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/cdp.mjs';
import { startServer } from '../lib/server.mjs';
import { openHomebase } from '../lib/hb.mjs';

const DIR = dirname(fileURLToPath(import.meta.url));
const SAVED = Date.UTC(2026, 11, 1); // 固定的保存时间
const out = [];
const tower = (depth, leaf) => { let n = leaf; for (let i = 0; i < depth; i++) n = { id: 'b' + i, type: 'box', kids: [n] }; return { id: 'root', type: 'box', role: 'root', kids: [n] }; };
const add = (name, desc, seed, expect = {}, extra = {}) => out.push({ name, desc, seed, expect, ...extra });

/* ---------- 手写样本 ---------- */
add('fresh', '全新安装：存储为空，应生成默认布局', {}, { 'page.mode': 'tint', hasSearch: true });

add('v1-cfg', '第一版配置（只有 cfg）：迁移成「顶栏 + 时钟/搜索/快捷方式/文件夹」', { local: { cfg: { folder: '常用', showFolders: true } } },
  { types: ['apps', 'avatar', 'bmbar', 'box', 'clock', 'folders', 'link', 'search', 'shortcuts'], 'stored.v': 4 });

add('v2-blocks', 'v2 的 blocks 格式（含一个未知类型）：迁移到模块树，未知类型被丢弃', { local: { layout: {
  page: { mode: 'dark', bgType: 'color', bgColor: '#20232a', width: 900, top: 10, gap: 24, netIcons: true, topbar: { show: true, gmail: false, avatarType: 'google' } },
  blocks: [
    { id: 'a', type: 'clock', width: 12, align: 'center', size: 72 },
    { id: 'b', type: 'search', width: 12 },
    { id: 'c', type: 'shortcuts', width: 8, folder: '常用', boxed: true },
    { id: 'd', type: 'note', width: 4, text: '旧版便签内容', mt: 12 },
    { id: 'e', type: 'todo', width: 6, items: [{ id: 't1', text: '旧待办', done: false }] },
    { id: 'f', type: 'folders', width: 12, exclude: '常用' },
    { id: 'g', type: 'not-a-module', width: 12 },
  ] } } },
  { 'pageFull.iconSrc': 'google', 'stored.v': 4, unknownTypes: [], 'pageFull.mode': 'dark', 'pageFull.bgType': 'color', 'pageFull.bgColor': '#20232a', 'pageFull.accent': '#199da9' },
  { fixed: 'v2.3 主题迁移曾把用户选的深色主题、纯色背景改回默认（HB-003）；现在只换还停在旧默认值的强调色' });

add('v4-no-v23', 'v4 布局但 page 没有 v23 标记、用户选了深色和橙色：迁移后必须保留用户的配色和背景',
  { local: { layout: { v: 4, savedAt: SAVED, page: { mode: 'dark', accent: '#ff6600', bgType: 'color', bgColor: '#101010' },
    root: { id: 'root', type: 'box', role: 'root', lay: { disp: 'flex', dir: 'col' }, kids: [{ id: 'c1', type: 'clock' }, { id: 's1', type: 'search' }] } } } },
  { 'pageFull.mode': 'dark', 'pageFull.accent': '#ff6600', 'pageFull.bgType': 'color', 'pageFull.bgColor': '#101010', 'pageFull.v23': true },
  { fixed: '曾经没有 v23 标记时 mode/accent/bgType 会被无条件改成默认主题（HB-003）' });

add('v4-old-theme-defaults', 'v4 布局没有 v23 标记、配色还是 v2.3 之前的默认值（跟随系统 + 蓝色）：换成新的默认主题',
  { local: { layout: { v: 4, savedAt: SAVED, page: { mode: 'auto', accent: '#3a6df0', bgType: 'theme' },
    root: { id: 'root', type: 'box', role: 'root', kids: [{ id: 'c1', type: 'clock' }, { id: 's1', type: 'search' }] } } } },
  { 'pageFull.mode': 'tint', 'pageFull.accent': '#199da9', 'pageFull.bgType': 'theme', 'pageFull.v23': true });

add('unsafe-urls', '链接里有 javascript: / vbscript: / data: 地址（含藏了空白的写法）：清空这些地址，原数据备份，其他链接不变',
  { local: { layout: { v: 4, savedAt: SAVED, page: { v23: true },
    root: { id: 'root', type: 'box', role: 'root', kids: [
      { id: 'sc', type: 'shortcuts', source: 'list', links: [
        { title: '好的', url: 'https://example.com/' }, { title: '坏1', url: 'javascript:alert(1)' }, { title: '坏2', url: ' JaVa\tScRiPt:alert(2)' },
        { title: '坏3', url: 'data:text/html,<b>x</b>' }, 'not-an-object', { title: 42, url: 7 } ] },
      { id: 'lk', type: 'link', text: '坏链接', url: 'vbscript:msgbox(1)' },
      { id: 'av', type: 'avatar', href: 'javascript:void(0)', avatarType: 'url', avatarUrl: 'https://example.com/a.png' },
    ] } } } },
  { storedLacks: ['javascript:', 'vbscript:', 'data:text', 'JaVa'], storedContains: 'https://example.com/', localHas: 'layoutBackup', idsStable: true });

add('v4-custom-theme', 'v4 布局，有 v23 标记和自定义主题：主题必须保持不变',
  { local: { layout: { v: 4, savedAt: SAVED, page: { v23: true, mode: 'dark', accent: '#ff6600', tint: '#123456', bgType: 'color', bgColor: '#101010', radius: 4, font: 'serif' },
    root: { id: 'root', type: 'box', role: 'root', lay: { disp: 'flex', dir: 'col' }, kids: [{ id: 'c1', type: 'clock' }, { id: 's1', type: 'search' }] } } } },
  { 'page.mode': 'dark', 'page.accent': '#ff6600', 'page.bgType': 'color' });

add('malformed', '结构异常：未知类型、null 子节点、缺 ID、重复 ID、非容器带 kids、lay 是字符串、字段类型错误',
  { local: { layout: { v: 4, savedAt: SAVED, page: { v23: true, mode: 123, radius: 'big' },
    root: { id: 'root', type: 'box', role: 'root', lay: 'oops', kids: [
      null, 7, 'text',
      { type: 'clock' },
      { id: 'dup', type: 'note', text: 'a' }, { id: 'dup', type: 'note', text: 'b' },
      { id: 'x1', type: 'mystery' },
      { id: 'c2', type: 'clock', kids: [{ id: 'k', type: 'search' }] },
      { id: 'b2', type: 'box', lay: { span: 'wide', m: 'x' }, kids: [{ id: 's2', type: 'search' }] },
    ] } } } },
  { duplicateIds: [], 'pageFull.mode': 'tint', 'pageFull.radius': 14, hasSearch: true, idsStable: true, localHas: 'layoutBackup' },
  { fixed: '曾经重复 ID 原样保留、字段类型不校验、缺 ID 的模块每次打开 ID 都不同、lay.m 错误导致容器里的搜索框不显示（HB-003）' });

add('malformed-kids-string', '某个容器的 kids 不是数组：用户的其他内容（便签）必须保留在存储里',
  { local: { layout: { v: 4, savedAt: SAVED, page: { v23: true }, root: { id: 'root', type: 'box', role: 'root', kids: [
    { id: 'n1', type: 'note', text: '我的便签' }, { id: 'b1', type: 'box', kids: 'not-an-array' }] } } } },
  { storedContains: '我的便签', noteText: '我的便签' },
  { settle: 4500, fixed: '曾经的数据丢失：norm() 遇到非数组 kids 抛错，约 3 秒后默认布局覆盖本地和同步存储。现在 kids 不是数组按空处理' });

/* 读取时会栈溢出的布局（5000 层）：只要还有读不了的数据，就必须原样保留并备份，不能被默认布局覆盖 */
add('deep-overflow-5000', '5000 层嵌套（读取时栈溢出）：显示默认布局，原始数据留在存储里并备份，等 4.5 秒也不被覆盖',
  { local: { layout: { v: 4, savedAt: SAVED, page: { v23: true }, root: tower(5000, { id: 'n1', type: 'note', text: '深处的便签' }) } } },
  { storedUnchanged: true, localHas: 'layoutBroken', hasSearch: true }, { settle: 4500 });

for (const [name, layout, desc] of [
  ['garbage-string', 'oops', 'layout 是字符串'],
  ['garbage-null-root', { v: 4, root: null }, 'root 是 null'],
  ['garbage-blocks', { blocks: 'x' }, 'blocks 不是数组'],
  ['garbage-unknown-root', { v: 4, root: { type: 'nope' } }, 'root 是未知类型'],
]) add(name, `无法识别的布局（${desc}）：显示默认布局、不白屏，原始数据不被覆盖并有备份`, { local: { layout } }, { hasSearch: true, storedUnchanged: true, localHas: 'layoutBroken' }, { settle: 1500 });

add('garbage-clock-root', 'root 是时钟（非容器）：放进新的根容器，时钟保留', { local: { layout: { v: 4, savedAt: SAVED, page: { v23: true }, root: { id: 'r', type: 'clock' } } } },
  { rootType: 'box', storedContains: '"type":"clock"', idsStable: true }, { fixed: '曾经非容器的根节点会被原样接受（HB-003）' });

/* 同步：按 pushSync 的格式分块 */
const syncOf = (L, savedAt) => {
  const s = JSON.stringify(L).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const o = {}, parts = [];
  for (let i = 0; i < s.length; i += 3800) parts.push(s.slice(i, i + 3800));
  parts.forEach((p, i) => { o['sync_' + i] = p; });
  o.syncMeta = { n: parts.length, savedAt };
  return o;
};
const tiny = (note) => ({ v: 4, page: { v23: true }, root: { id: 'root', type: 'box', role: 'root', kids: [{ id: 'n1', type: 'note', text: note }] } });
add('sync-newer', '本地和同步都有布局，同步的更新：应采用同步的版本',
  { local: { layout: { ...tiny('本地旧版'), savedAt: SAVED } }, sync: syncOf(tiny('同步新版'), SAVED + 60000) }, { noteText: '同步新版' });
add('sync-older', '同步的版本更旧：应保留本地版本',
  { local: { layout: { ...tiny('本地新版'), savedAt: SAVED + 60000 } }, sync: syncOf(tiny('同步旧版'), SAVED) }, { noteText: '本地新版' });
add('sync-broken-newer', '同步的版本更新，但读取时栈溢出：应退回本地版本，本地不被覆盖',
  { local: { layout: { ...tiny('本地好的'), savedAt: SAVED } }, sync: syncOf({ v: 4, page: { v23: true }, root: tower(5000, { id: 'n', type: 'note', text: '同步' }) }, SAVED + 60000) },
  { noteText: '本地好的', storedContains: '本地好的' }, { settle: 4500 });
add('sync-corrupt', '同步数据缺分块：应忽略同步，保留本地',
  { local: { layout: { ...tiny('本地'), savedAt: SAVED } }, sync: (() => { const o = syncOf(tiny('同步'), SAVED + 60000); o.syncMeta.n += 1; return o; })() }, { noteText: '本地' });

/* ---------- 用 app 自己构造的大样本 ---------- */
const BUILD = {
  typical: `rootBox([headerBox(), mainBox([
      mk('clock', { face: 'digital', layout: 'ios' }, { span: 12 }), mk('search', {}, { span: 12 }),
      mk('shortcuts', { source: 'bookmarks', folder: '常用' }, { span: 8, card: true }), mk('note', { text: '便签' }, { span: 4, card: true }),
      mk('todo', { items: [{ id: 't1', text: '写周报', done: false }, { id: 't2', text: '买牛奶', done: true }] }, { span: 6, card: true }),
      mk('weather', { city: 'Testville' }, { span: 6, card: true }), mk('calendar', { events: '12-25 节日\\n2027-01-01 新年' }, { span: 6, card: true }),
      mk('rss', { feeds: 'https://feeds.example.com/news.xml\\nhttps://feeds.example.com/tech.xml' }, { span: 6, card: true }),
      mk('countdown', { title: '新年', date: '2027-01-01' }, { span: 4 }), mk('quote', { mode: 'daily' }, { span: 4 }),
      mk('worldclock', { zones: '伦敦 = Europe/London\\n纽约 = America/New_York' }, { span: 4 }), mk('focus', {}, { span: 6 }),
      mk('text', { text: '你好' }, { span: 6 }), mk('logo', {}, { span: 12 }),
      mk('folders', {}, { span: 12 }), mk('bmcards', {}, { span: 12 }),
      (() => { const t = mk('tabs', {}, { span: 12 }); t.kids = [pageBox('页面 1'), pageBox('页面 2')]; t.kids[0].kids.push(mk('clock')); t.kids[1].kids.push(mk('note', { text: '第二页' })); return t; })(),
    ])])`,
  big: `(() => { const T = ['clock','search','shortcuts','note','todo','countdown','calendar','quote','worldclock','focus','text','logo','folders','bmcards'];
      const kids = []; for (let i = 0; i < 100; i++) { const t = T[i % T.length]; kids.push(mk(t, t === 'note' ? { text: '便签 ' + i } : t === 'text' ? { text: '文字 ' + i } : {}, { span: i % 3 ? 4 : 12, card: i % 2 === 0 })); }
      return rootBox([headerBox(), mainBox(kids)]); })()`,
  deep: `(() => { let n = mk('clock'); for (let i = 0; i < 30; i++) n = box('第 ' + (30 - i) + ' 层', {}, [n]); return rootBox([headerBox(), mainBox([mk('search'), n])]); })()`,
  links: `rootBox([headerBox(), mainBox([mk('search'), mk('shortcuts', { source: 'bookmarks', folder: '大量' }, { span: 12 }), mk('bmcards', { limit: 1000 }, { span: 12 })])])`,
};
const bigBookmarks = () => {
  const L = (id, title, url) => ({ id: String(id), title, url });
  const kids = []; for (let i = 0; i < 1000; i++) kids.push(L(5000 + i, `站点 ${i}`, `https://site${i}.example.com/`));
  return { id: '0', title: '', children: [{ id: '1', title: '书签栏', children: [{ id: '4000', title: '大量', children: kids }, { id: '4001', title: '常用', children: [L(4002, 'Example', 'https://example.com/')] }] }, { id: '2', title: '其他书签', children: [] }] };
};

const srv = await startServer(); const browser = await launch();
try {
  const { page } = await openHomebase(browser, srv.origin, {});
  const built = {};
  for (const [k, expr] of Object.entries(BUILD)) {
    built[k] = await page.eval(`(() => { const r = ${expr}; let i = 0; walk(r, n => { if (n.id !== 'root') n.id = n.type + '-' + (++i); });
      const p = JSON.parse(JSON.stringify(page)); return JSON.parse(JSON.stringify({ v: 4, page: { ...p, v23: true }, root: r, savedAt: ${SAVED} })); })()`);
  }
  await page.close();
  add('v4-typical', '当前版本的典型布局：所有模块类型各一个，含分页、天气、新闻', { local: { layout: built.typical }, granted: ['https://feeds.example.com/*'] }, { 'stored.v': 4 });
  add('v4-big-100', '复杂布局：主体里 100 个模块', { local: { layout: built.big } }, {});
  add('v4-deep-30', '深层嵌套：30 层容器，最里面一个时钟', { local: { layout: built.deep } }, { minDepth: 32 });
  add('v4-links-1000', '1000 个书签：快捷方式和书签卡片都显示同一个 1000 项的文件夹', { local: { layout: built.links }, bookmarks: bigBookmarks() }, {});
} finally { await browser.close(); srv.close(); }

mkdirSync(DIR, { recursive: true });
const pretty = (f) => { try { return JSON.stringify(f, null, 1); } catch (_) { return JSON.stringify(f); } }; // 太深的样本缩进时会栈溢出，就不缩进
for (const f of out) writeFileSync(join(DIR, f.name + '.json'), pretty(f) + '\n');
console.log(`写入 ${out.length} 个样本：${out.map(f => f.name).join(', ')}`);
