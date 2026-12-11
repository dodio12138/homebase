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
    if (s.stored && !f.expect?.storedUnchanged) check(s.stored.v === 4 && s.stored.hasRoot, '存储里的布局不是 v4：' + JSON.stringify(s.stored));

    // 样本自己的期望
    for (const [k, v] of Object.entries(f.expect || {})) {
      if (k === 'storedUnchanged') check(s.storedJson === JSON.stringify(f.seed.local.layout), '存储里的原始布局被改动或覆盖了');
      else if (k === 'localHas') check(s.localKeys.includes(v), `本地存储里应有 ${v}，实际只有 ${s.localKeys.join(', ')}`);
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

const t0 = Date.now();
const srv = await startServer(); const browser = await launch();
let failed = 0;
try {
  console.log(`${browser.version} · ${fixtures.length} 个样本${UPDATE ? ' · 更新快照' : ''}\n`);
  const queue = [...fixtures], results = [];
  await Promise.all([1, 2, 3, 4].map(async () => { while (queue.length) { const f = queue.shift(); results.push(await runOne(browser, srv.origin, f).catch(e => ({ name: f.name, fails: ['运行出错：' + e.message], notes: [] }))); } }));
  results.sort((a, b) => a.name.localeCompare(b.name));
  for (const r of results) {
    console.log(`${r.fails.length ? '✗' : r.known ? '!' : '✓'} ${r.name.padEnd(22)} ${r.ms != null ? r.ms + ' ms' : ''}`);
    for (const m of r.fails) console.log('    - ' + m);
    for (const m of r.notes) console.log('    · ' + m);
    if (r.fails.length) failed++;
  }
  const known = results.filter(r => r.known).length;
  console.log(`\n${results.length - failed - known} 通过，${known} 个已知问题，${failed} 失败（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
} finally { await browser.close(); srv.close(); }
process.exit(failed ? 1 : 0);
