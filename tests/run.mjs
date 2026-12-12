// HB-001 回归测试：用 tests/fixtures/*.json 的每个样本打开真实的 extension/index.html（无头 Chrome + 模拟 chrome API），
// 检查通用不变量、样本自己的期望，并和 snapshots/ 里记录的「当前行为」比较。
//   node tests/run.mjs              运行全部
//   node tests/run.mjs malformed    只运行名字包含 malformed 的样本
//   node tests/run.mjs --update     重新记录快照（行为有意改变时用，改完要在提交里说明）
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './lib/cdp.mjs';
import { startServer, TESTS } from './lib/server.mjs';
import { openHomebase } from './lib/hb.mjs';
import { SCENARIOS } from './lib/scenarios.mjs';
import { toJson } from './lib/json.mjs';

const args = process.argv.slice(2);
const UPDATE = args.includes('--update');
const filter = args.find(a => !a.startsWith('--'));
const FIX = join(TESTS, 'fixtures'), SNAP = join(FIX, 'snapshots');
const fixtures = readdirSync(FIX).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(readFileSync(join(FIX, f), 'utf8'))).filter(f => !filter || f.name.includes(filter));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* 模块树的「形状」：深度 + 类型，不含随机 ID */
const shape = (json) => { const out = []; (function w(n, d) { out.push(d + ':' + n.type); (n.kids || []).forEach(k => w(k, d + 1)); })(JSON.parse(json), 0); return out; };
const get = (o, path) => path.split('.').reduce((v, k) => v?.[k], o);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function snapshotOf(s, s2) {
  const sh = shape(s.treeJson);
  return {
    page: s.page, rootId: s.rootId, rootType: s.rootType, treeNodes: s.treeNodes, maxDepth: s.maxDepth, types: s.types,
    duplicateIds: s.duplicateIds, domNodes: s.domNodes, hasSearch: s.hasSearch, stored: s.stored,
    idsStableAfterReload: s.treeJson === s2.treeJson,
    shape: sh.length > 60 ? { count: sh.length, head: sh.slice(0, 30), hash: hash(sh.join('|')) } : sh,
  };
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

async function runOne(browser, origin, f) {
  const fails = [], notes = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  const { page, ready } = await openHomebase(browser, origin, { seed: f.seed });
  try {
    check(ready !== null, '首次渲染没有在 20 秒内完成');
    await sleep(f.settle || 900); // 等迁移后的保存（250ms 防抖）写完；有的样本要等同步定时器
    const s = await page.eval('__hbState()');
    const r2 = await openHomebase(browser, origin, { page });
    await sleep(400);
    const s2 = await page.eval('__hbState()');
    const allow = new Set(f.allow || []);

    // 通用不变量
    check(page.errors.length === 0, '页面报错：' + page.errors.slice(0, 3).join(' | '));
    check(s.fatal.length === 0, '页面显示「页面出错」：' + s.fatal.join(' | '));
    check(allow.has('rootType') || (s.rootId === 'root' && s.rootType === 'box'), `根节点应是 id=root 的容器，实际 ${s.rootId}/${s.rootType}`);
    check(s.unknownTypes.length === 0, '存在未知类型：' + s.unknownTypes.join(','));
    check(s.containerIssues.length === 0, '容器 / 非容器的 kids 不一致：' + s.containerIssues.join(','));
    check(allow.has('duplicateIds') || s.duplicateIds.length === 0, '重复 ID：' + s.duplicateIds.join(','));
    check(s.idempotent, '规范化不幂等：再走一遍 toV4 结果不同');
    check(r2.ready !== null, '刷新后没有完成渲染');
    check(eq(shape(s.treeJson), shape(s2.treeJson)), '刷新后模块树的结构变了');
    check(s.pageJson === s2.pageJson, '刷新后页面设置变了');
    // 读取时修正过的数据已经存回去了：刷新后再读不应再有需要保存的修正，否则每次打开都会重新保存、重新同步
    if (s.stored && s2.stored?.hasRoot) check(!s2.fixes.length, '刷新后读取存储仍要修正：' + s2.fixes.slice(0, 3).join('；'));
    check(!s.unsafeHrefs.length, '页面上有危险的链接：' + s.unsafeHrefs.join(' ').slice(0, 120));
    if (s.stored && !f.expect?.storedUnchanged) check(s.stored.v === 4 && s.stored.hasRoot, '存储里的布局不是 v4：' + JSON.stringify(s.stored));

    // 样本自己的期望
    for (const [k, v] of Object.entries(f.expect || {})) {
      if (k === 'storedUnchanged') check(s.storedJson === toJson(f.seed.local.layout), '存储里的原始布局被改动或覆盖了');
      else if (k === 'localHas') check(s.localKeys.includes(v), `本地存储里应有 ${v}，实际只有 ${s.localKeys.join(', ')}`);
      else if (k === 'storedLacks') for (const x of [].concat(v)) check(!s.storedJson.includes(x), `存储里的布局不应再有「${x}」`);
      else if (k === 'idsStable') check(s.treeJson === s2.treeJson, '刷新后模块 ID 变了');
      else if (k === 'storedContains') check(s.storedJson.includes(v), `存储里的布局应包含「${v}」，实际已经没有了`);
      else if (k === 'minDepth') check(s.maxDepth >= v, `深度应 ≥ ${v}，实际 ${s.maxDepth}`);
      else if (k === 'noteText') { const t = JSON.parse(s.treeJson); let found = null; (function w(n) { if (!found && n.type === 'note') found = n.text; (n.kids || []).forEach(w); })(t); check(found === v, `便签内容应是「${v}」，实际「${found}」`); }
      else check(eq(get(s, k), v), `${k} 应为 ${JSON.stringify(v)}，实际 ${JSON.stringify(get(s, k))}`);
    }

    // 快照：当前行为
    const snap = snapshotOf(s, s2);
    const file = join(SNAP, f.name + '.json');
    if (UPDATE || !existsSync(file)) { const isNew = !existsSync(file); mkdirSync(SNAP, { recursive: true }); writeFileSync(file, JSON.stringify(snap, null, 1) + '\n'); notes.push(isNew ? '新记录了快照' : '已更新快照'); }
    else {
      const old = JSON.parse(readFileSync(file, 'utf8'));
      for (const k of Object.keys({ ...old, ...snap })) if (!eq(old[k], snap[k])) fails.push(`和快照不同：${k}\n      之前 ${JSON.stringify(old[k]).slice(0, 200)}\n      现在 ${JSON.stringify(snap[k]).slice(0, 200)}`);
    }
    if (f.risk) notes.push('已知风险 ' + f.risk);
    if (f.knownIssue) {
      if (fails.length) { notes.push('已知问题 ' + f.knownIssue, ...fails.map(m => '  ' + m.split('\n')[0].slice(0, 160))); return { name: f.name, fails: [], known: true, notes, ms: Math.round(ready ?? -1) }; }
      notes.push('这个已知问题现在通过了：确认修好后，去掉样本里的 knownIssue 并更新快照');
    }
    return { name: f.name, fails, notes, ms: Math.round(ready ?? -1) };
  } finally { await page.close(); }
}

/* 编辑器操作：在真实页面里调用 app.js 的 dup / remove / moveBy / moveNode / wrapInBox / unwrap / undo，
   检查模块树、页面、存储和撤销都对（HB-002：这些操作改成调用 core/tree.js 后行为不变） */
const EDITOR = `(async () => {
  const W = (ms) => new Promise(r => setTimeout(r, ms));
  const out = [], ok = (c, m) => { if (!c) out.push(m); };
  window.__edStep = 'start';
  const ids = () => { const a = []; walk(root, n => a.push(n.id)); return a; };
  const dupIds = () => { const a = ids(); return a.filter((x, i) => a.indexOf(x) !== i); };
  const kidIds = (id) => locate(id).n.kids.map(k => k.id);
  const inDom = (id) => !!document.querySelector('.node[data-id="' + id + '"]');
  setEditing(true); await W(200);
  const main = findRole('main'), M = main.id;
  const note = main.kids.find(k => k.type === 'note').id, clock = main.kids.find(k => k.type === 'clock').id;
  const tabsId = main.kids.find(k => k.type === 'tabs').id; // 撤销会换掉整棵树，所以只记 ID，用的时候再找
  const start = JSON.stringify(root);

  window.__edStep = 'dup(note); await W(4'; dup(note); await W(400);
  const copy = selId, iNote = kidIds(M).indexOf(note);
  ok(copy && copy !== note && kidIds(M)[iNote + 1] === copy, '复制：副本应在原模块后面并被选中');
  ok(dupIds().length === 0, '复制后出现重复 ID');
  ok(inDom(copy), '复制：副本没有显示在页面上');
  ok((JSON.stringify(__hbMock.local.layout).match(/"type":"note"/g) || []).length >= 3, '复制：存储里没有多出便签');
  window.__edStep = 'undo(); await W(300)'; undo(); await W(300);
  ok(JSON.stringify(root) === start, '撤销复制后，模块树应和开始时一样');

  const before = kidIds(M), i = before.indexOf(note);
  window.__edStep = 'moveBy(note, -1);'; moveBy(note, -1); await W(100);
  ok(kidIds(M)[i - 1] === note, '上移：位置不对');
  moveBy(note, 1); await W(100);
  ok(JSON.stringify(kidIds(M)) === JSON.stringify(before), '下移回去后顺序不对');

  window.__edStep = 'moveNode(clock, tabs'; moveNode(clock, tabsId, 'in'); await W(200);
  ok(locate(tabsId).n.kids[0].kids.some(k => k.id === clock), '移进分页：应放进当前页');
  ok(selId === clock && inDom(clock), '移进分页：应选中并显示');
  undo(); await W(300);
  ok(JSON.stringify(root) === start, '撤销移动后，模块树应和开始时一样');

  const snap0 = JSON.stringify(root);
  window.__edStep = "moveNode(M, clock, '"; moveNode(M, clock, 'in'); moveNode(note, 'missing-id', 'after'); moveNode('root', note, 'after'); await W(200);
  ok(JSON.stringify(root) === snap0, '无效移动（移进自己的子孙、目标不存在、移动根）不应改动模块树');

  window.__edStep = 'wrapInBox(note);'; wrapInBox(note); await W(200);
  const w = selId, wn = locate(w);
  ok(wn && wn.n.type === 'box' && wn.n.kids.length === 1 && wn.n.kids[0].id === note && wn.p.id === M, '放进新容器：结构不对');
  ok(inDom(w), '放进新容器：新容器没有显示');
  window.__edStep = 'unwrap(w);'; unwrap(w); await W(200);
  ok(selId === note && kidIds(M)[i] === note && !locate(w), '拆开容器：应回到原位置并选中原模块');

  window.__edStep = 'select(note); remove'; select(note); remove(note); await W(400);
  ok(!locate(note) && !inDom(note) && selId === null, '删除：模块应消失、取消选中');
  ok(!JSON.stringify(__hbMock.local.layout).includes('"id":"' + note + '"'), '删除：存储里还有这个模块');
  undo(); await W(300);
  ok(!!locate(note) && inDom(note), '撤销删除：模块应回来');
  setEditing(false);
  return out;
})()`;

const t0 = Date.now();
const srv = await startServer(); const browser = await launch();
let failed = 0;
try {
  console.log(`${browser.version} · ${fixtures.length} 个样本${UPDATE ? ' · 更新快照' : ''}\n`);
  const queue = [...fixtures], results = [];
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) { const f = queue.shift(); results.push(await runOne(browser, srv.origin, f).catch(e => ({ name: f.name, fails: ['运行出错：' + e.message], notes: [] }))); } }));
  results.sort((a, b) => a.name.localeCompare(b.name));
  if (!filter || 'editor'.includes(filter)) {
    const seed = JSON.parse(readFileSync(join(FIX, 'v4-typical.json'), 'utf8')).seed;
    const { page } = await openHomebase(browser, srv.origin, { seed });
    let fails;
    try {
      await sleep(500);
      fails = await Promise.race([page.eval(EDITOR), sleep(60000).then(async () => ['超时，停在：' + await page.eval('window.__edStep').catch(() => '?')])]); if (page.errors.length) fails.push('页面报错：' + page.errors.slice(0, 3).join(' | ')); }
    catch (e) { fails = ['运行出错：' + e.message]; }
    finally { await page.close(); }
    results.push({ name: 'editor-ops', fails, notes: [], ms: null, kind: '编辑器操作' });
  }
  // 保存与冲突的场景（HB-004）：一个接一个跑，每个会开好几个标签页
  for (const sc of SCENARIOS.filter(x => !filter || x.name.includes(filter))) {
    let fails;
    try { fails = await Promise.race([sc.run(browser, srv.origin), sleep(60000).then(() => ['超时'])]); }
    catch (e) { fails = ['运行出错：' + e.message]; }
    results.push({ name: sc.name, fails, notes: [], ms: null, kind: '场景' });
  }
  for (const r of results) {
    console.log(`${r.fails.length ? '✗' : r.known ? '!' : '✓'} ${r.name.padEnd(22)} ${r.ms != null ? r.ms + ' ms' : `（${r.kind}）`}`);
    for (const m of r.fails) console.log('    - ' + m);
    for (const m of r.notes) console.log('    · ' + m);
    if (r.fails.length) failed++;
  }
  const known = results.filter(r => r.known).length;
  console.log(`\n${results.length - failed - known} 通过，${known} 个已知问题，${failed} 失败（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
} finally { await browser.close(); srv.close(); }
process.exit(failed ? 1 : 0);
