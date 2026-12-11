// HB-007 性能与断网基准：无头 Chrome + 模拟 chrome API，测「打开新标签页 → 第一次完整渲染」的时间。
//   node tests/bench.mjs            默认每个场景冷启动 15 次、热启动 15 次
//   node tests/bench.mjs -n 30      改次数
//   node tests/bench.mjs typical    只跑名字包含 typical 的场景
// 结果写到 tests/results/（不提交），并打印一张可以贴进 docs/PERF_BASELINE.md 的表。
// 注意：这是相对基线，用来比较改动前后；不是真实扩展里的绝对数值（真实环境读的是 Chrome 自己的书签和存储）。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';
import { launch } from './lib/cdp.mjs';
import { startServer, TESTS } from './lib/server.mjs';
import { openHomebase } from './lib/hb.mjs';

const args = process.argv.slice(2);
const N = +(args[args.indexOf('-n') + 1] || 0) || 15;
const filter = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-n');
const fx = (name) => JSON.parse(readFileSync(join(TESTS, 'fixtures', name + '.json'), 'utf8')).seed;

const SCENARIOS = [
  { name: 'fresh', desc: '全新安装（默认布局）', seed: {} },
  { name: 'typical', desc: '典型布局：全部模块类型各一个，含天气和 2 个新闻源', seed: fx('v4-typical') },
  { name: 'big-100', desc: '100 个模块', seed: fx('v4-big-100') },
  { name: 'deep-30', desc: '30 层嵌套容器', seed: fx('v4-deep-30') },
  { name: 'links-1000', desc: '1000 个书签（快捷方式 + 书签卡片）', seed: fx('v4-links-1000') },
  { name: 'typical-offline', desc: '典型布局，断网（外部请求全部失败）', seed: fx('v4-typical'), network: 'offline' },
  { name: 'typical-error', desc: '典型布局，外部接口返回 500', seed: fx('v4-typical'), network: 'error' },
  { name: 'typical-slow', desc: '典型布局，外部请求延迟 5 秒', seed: fx('v4-typical'), network: { delay: 5000 }, n: 5 },
].filter(s => !filter || s.name.includes(filter));

const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; };
const r1 = (x) => x == null ? '—' : Math.round(x);

async function sample(page, ready) {
  const m = await page.eval(`({ fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
    searchReady: __hbT.searchReady, longTaskMs: __hbT.longTaskMs, domNodes: document.querySelectorAll('#page .node').length,
    errors: [...document.querySelectorAll('#page .empty')].length })`);
  const pm = await page.metrics();
  return { ready, ...m, heapMB: pm.JSHeapUsedSize / 1048576, jsErrors: page.errors.length };
}

const srv = await startServer(); const browser = await launch();
const env = { date: new Date().toISOString(), chrome: browser.version, node: process.version, os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), runs: N, headless: true };
const results = [];
try {
  console.log(`${env.chrome} · ${env.cpu} · ${env.os}\n`);
  for (const sc of SCENARIOS) {
    const n = sc.n || N, net = sc.network || 'online';
    const cold = [], hot = [];
    let view = null;
    if (sc.seed?.local?.layout && JSON.stringify(sc.seed).includes('"weather"')) { // 网络模块在 1 秒、4 秒时显示什么
      const { page } = await openHomebase(browser, srv.origin, { seed: sc.seed, network: net, timeout: 30000 });
      const grab = () => page.eval(`Object.fromEntries(['weather', 'rss'].map(t => [t, (document.querySelector('[data-type=' + t + ']')?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 90)]))`);
      await new Promise(r => setTimeout(r, 1000)); const at1 = await grab();
      await new Promise(r => setTimeout(r, 3000)); const at4 = await grab();
      view = { at1, at4 }; await page.close();
    }
    for (let i = 0; i < n; i++) { // 冷启动：每次都是新的浏览器上下文（空缓存、空 localStorage）
      const { page, ready } = await openHomebase(browser, srv.origin, { seed: sc.seed, network: net, timeout: 30000 });
      cold.push(await sample(page, ready)); await page.close();
    }
    { // 热启动：同一个上下文里反复刷新（缓存和存储都已经有了）
      const { page } = await openHomebase(browser, srv.origin, { seed: sc.seed, network: net, timeout: 30000 });
      await new Promise(r => setTimeout(r, 1200));
      for (let i = 0; i < n; i++) { const { ready } = await openHomebase(browser, srv.origin, { page, network: net, timeout: 30000 }); hot.push(await sample(page, ready)); }
      await page.close();
    }
    const sum = (arr) => ({
      readyP50: pct(arr.map(x => x.ready), 50), readyP95: pct(arr.map(x => x.ready), 95), readyMax: Math.max(...arr.map(x => x.ready ?? Infinity)),
      searchP50: pct(arr.map(x => x.searchReady).filter(x => x != null), 50), fcpP50: pct(arr.map(x => x.fcp).filter(x => x != null), 50),
      longTaskP50: pct(arr.map(x => x.longTaskMs), 50), heapMB: pct(arr.map(x => x.heapMB), 50), domNodes: arr[0]?.domNodes,
      timeouts: arr.filter(x => x.ready == null).length, jsErrors: Math.max(...arr.map(x => x.jsErrors)),
    });
    const res = { ...sc, seed: undefined, n, cold: sum(cold), hot: sum(hot), view, raw: { cold, hot } };
    results.push(res);
    console.log(`${sc.name.padEnd(16)} 冷 P50 ${r1(res.cold.readyP50)} / P95 ${r1(res.cold.readyP95)} ms   热 P50 ${r1(res.hot.readyP50)} / P95 ${r1(res.hot.readyP95)} ms   搜索框 ${r1(res.cold.searchP50)} ms   堆 ${res.cold.heapMB?.toFixed(1)} MB${res.cold.timeouts ? '   超时 ' + res.cold.timeouts : ''}${res.cold.jsErrors ? '   JS 错误 ' + res.cold.jsErrors : ''}`);
  }
} finally { await browser.close(); srv.close(); }

const dir = join(TESTS, 'results'); mkdirSync(dir, { recursive: true });
const file = join(dir, `bench-${env.date.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ env, results }, null, 1));
console.log(`\n原始数据：${file}\n`);
for (const r of results.filter(r => r.view)) console.log(`${r.name}\n  1 秒：${JSON.stringify(r.view.at1)}\n  4 秒：${JSON.stringify(r.view.at4)}`);
console.log('');
console.log('| 场景 | 说明 | 次数 | 冷启动 P50 / P95 (ms) | 热启动 P50 / P95 (ms) | 搜索框可用 P50 (ms) | 首次绘制 P50 (ms) | 长任务 P50 (ms) | JS 堆 (MB) | 模块数 |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const r of results) console.log(`| ${r.name} | ${r.desc} | ${r.n} | ${r1(r.cold.readyP50)} / ${r1(r.cold.readyP95)} | ${r1(r.hot.readyP50)} / ${r1(r.hot.readyP95)} | ${r1(r.cold.searchP50)} | ${r1(r.cold.fcpP50)} | ${r1(r.cold.longTaskP50)} | ${r.cold.heapMB?.toFixed(1)} | ${r.cold.domNodes} |`);
