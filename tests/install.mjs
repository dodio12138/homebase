#!/usr/bin/env node
/* 真实安装和升级回归（HB-010）：在真实的 Chrome 里安装打好的 zip，而不是模拟环境。
 *
 *   node tests/install.mjs [dist/homebase-x.y.z.zip]     不给 zip 就先运行 scripts/package.sh
 *
 * 每个用例都用一个全新的临时 Chrome 配置，不碰你自己的 Chrome：
 *   - fresh：全新安装。新标签页被替换、页面和工具栏弹窗都能打开且没有报错、只有必需的权限。
 *   - from-x.y.z：先装旧版本（从 git 历史里取），在旧版本里改主题色、加一个便签，然后原地升级到新版本：
 *     改动都还在、存储里是新格式、升级前的数据有快照、旧版本授予过的权限还在、页面没有报错。
 * 外部网络全部屏蔽（--host-resolver-rules），不会访问任何网站。
 * 需要 Chrome 126 及以上（用 --enable-unsafe-extension-debugging 和 Extensions.loadUnpacked 安装）。 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome } from './lib/cdp.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opts });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 升级测试的起点：每个都是用户手里可能有的版本，数据格式或权限各不相同
const OLD = [
  { name: 'from-1.0.0', commit: '1a3167f', note: '第一版，blocks 格式' },
  { name: 'from-2.1.0', commit: '111528f', note: '模块树格式，history / topSites 是必需权限' },
  { name: 'from-2.2.4', commit: '615e618', note: 'history / topSites 改成可选之前的最后一版' },
  { name: 'from-2.3.0', commit: '2259083', note: '同步还没有版本向量的最后一版（2026-12-19 上架）' },
];
const REQUIRED = ['activeTab', 'bookmarks', 'favicon', 'storage', 'unlimitedStorage'];
// chrome.permissions.getAll() 里还有 newTabPageOverride：Chrome 因为 chrome_url_overrides 自动加的，不是 Manifest 里申请的权限
const perms = (all) => all.filter(p => p !== 'newTabPageOverride');
const MARK = 'HB-010 升级前写的便签';

let zip = process.argv[2];
if (!zip) zip = sh('bash', ['scripts/package.sh']).trim().split('\n').pop();
const NEW_VERSION = JSON.parse(readFileSync(join(ROOT, 'extension/manifest.json'), 'utf8')).version;

/* ---------- 通过管道驱动 Chrome（扩展调试只能用 --remote-debugging-pipe） ---------- */
async function startChrome() {
  const prof = mkdtempSync(join(tmpdir(), 'hb-install-'));
  const args = ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${prof}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--lang=zh-CN',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost',
    ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox'] : []), 'about:blank'];
  // Linux 上的 Chrome 按 LANGUAGE 环境变量决定界面语言，--lang 不起作用
  const proc = spawn(findChrome(), args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { ...process.env, LANGUAGE: 'zh_CN' } });
  const out = proc.stdio[3], inp = proc.stdio[4];
  let id = 0, buf = '';
  const pending = new Map(), handlers = new Set();
  inp.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\0')) >= 0) {
      const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.no(new Error(`${p.method}: ${m.error.message}`)) : p.ok(m.result); }
      else for (const h of handlers) h(m);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const i = ++id; pending.set(i, { ok, no, method });
    out.write(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
  await sleep(800);
  return {
    send, handlers,
    async close() { proc.kill(); await sleep(300); rmSync(prof, { recursive: true, force: true }); },
  };
}

/* 打开一个页面，收集报错，等页面准备好 */
async function open(c, url, ready) {
  const { targetId } = await c.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [];
  const h = (m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  };
  c.handlers.add(h);
  await c.send('Runtime.enable', {}, sessionId);
  await c.send('Page.enable', {}, sessionId);
  await c.send('Page.navigate', { url }, sessionId);
  const ev = async (expr) => {
    const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  let ok = false;
  for (let i = 0; i < 100 && !ok; i++) { await sleep(100); ok = await ev(ready).catch(() => false); }
  return { ev, errors, ok, async close() { c.handlers.delete(h); await c.send('Target.closeTarget', { targetId }); } };
}
const PAGE_READY = `(() => { try { return booted === true && !!document.querySelector('#page > .node'); } catch (_) { return false; } })()`;
const OLD_READY = `(() => { try { return typeof page === 'object' && !!document.querySelector('#page *'); } catch (_) { return false; } })()`;
const POPUP_READY = `!!document.querySelector('#title') && document.readyState === 'complete'`;

/* 把某个版本的扩展放进 dir（升级时换掉里面的文件，路径不变，Chrome 当作同一个扩展） */
function putVersion(dir, from) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  if (from === 'new') sh('unzip', ['-q', '-o', zip, '-d', dir]);
  else {
    const tmp = mkdtempSync(join(tmpdir(), 'hb-old-'));
    sh('sh', ['-c', `git archive ${from} extension | tar -x -C "${tmp}"`]);
    sh('cp', ['-R', join(tmp, 'extension') + '/.', dir]);
    rmSync(tmp, { recursive: true, force: true });
  }
}
const STATE = `(async () => {
  const all = await chrome.permissions.getAll();
  const { layout, layoutSnapshots } = await chrome.storage.local.get(['layout', 'layoutSnapshots']);
  return { version: chrome.runtime.getManifest().version, perms: all.permissions.sort(), history: !!chrome.history, topSites: !!chrome.topSites,
    layout: JSON.stringify(layout || null), snapshots: Array.isArray(layoutSnapshots) ? layoutSnapshots.length : 0 };
})()`;

/* ---------- 用例 ---------- */
async function fresh(c, dir) {
  const fails = [];
  putVersion(dir, 'new');
  const { id } = await c.send('Extensions.loadUnpacked', { path: dir });
  // 新标签页被替换成 Homebase
  const nt = await open(c, 'chrome://newtab/', PAGE_READY);
  const url = await nt.ev('location.href').catch(() => '');
  if (!url.startsWith(`chrome-extension://${id}/index.html`)) fails.push(`新标签页没有被替换：${url}`);
  if (!nt.ok) fails.push('新标签页 10 秒内没有显示出模块');
  if (nt.errors.length) fails.push('新标签页报错：' + nt.errors.join('；'));
  const s = await nt.ev(STATE);
  if (s.version !== NEW_VERSION) fails.push(`版本是 ${s.version}，应为 ${NEW_VERSION}`);
  if (JSON.stringify(perms(s.perms)) !== JSON.stringify(REQUIRED)) fails.push(`权限是 ${s.perms.join(', ')}，应只有 ${REQUIRED.join(', ')}（加上 Chrome 自己的 newTabPageOverride）`);
  if (s.history || s.topSites) fails.push('全新安装就有了 history / topSites');
  // 全新安装第一次打开时只在内存里生成默认布局，第一次改动时才写入存储（另一台设备同步过来的布局可以直接采用）
  if (s.layout !== 'null') fails.push('全新安装还没改动就写了存储');
  // 界面语言跟随浏览器：和浏览器实际报告的语言比（Linux 上的 Chrome 按 LANGUAGE 环境变量，不看 --lang）
  const lang = await nt.ev(`({ page: document.documentElement.lang, nav: navigator.language })`);
  if (lang.page !== (lang.nav.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en')) fails.push(`界面语言是 ${lang.page}，浏览器语言是 ${lang.nav}，没有跟随`);
  // 首次安装的三步引导（HB-017）：弹出来；跳过后不写布局，只记下跳过
  const onb = await nt.ev(`(async () => { for (let i = 0; i < 40 && !document.querySelector('.onb-card'); i++) await new Promise(r => setTimeout(r, 100));
    const shown = !!document.querySelector('.onb-card'); document.querySelector('.onb-skip')?.click(); await new Promise(r => setTimeout(r, 600));
    const st = await chrome.storage.local.get(['layout', 'onboard']); return { shown, layout: JSON.stringify(st.layout ?? null), done: st.onboard?.done || null, perms: (await chrome.permissions.getAll()).permissions }; })()`);
  if (!onb.shown) fails.push('全新安装没有弹出引导');
  if (onb.layout !== 'null' || onb.done !== 'skip') fails.push(`跳过引导后：布局 ${onb.layout.slice(0, 40)}，记录 ${onb.done}`);
  if (onb.perms.includes('history') || onb.perms.includes('topSites')) fails.push('引导里没选就有了 history / topSites');
  await nt.close();
  // 工具栏弹窗
  const pop = await open(c, `chrome-extension://${id}/popup.html`, POPUP_READY);
  if (!pop.ok) fails.push('工具栏弹窗没有打开');
  if (pop.errors.length) fails.push('工具栏弹窗报错：' + pop.errors.join('；'));
  await pop.close();
  // 再开一个新标签页：用的是存储里的布局，不报错
  const again = await open(c, `chrome-extension://${id}/index.html`, PAGE_READY);
  if (!again.ok || again.errors.length) fails.push('第二次打开新标签页失败：' + again.errors.join('；'));
  if (await again.ev(`new Promise(r => setTimeout(() => r(!!document.querySelector('.onb-card')), 1000))`)) fails.push('跳过引导后再打开还弹');
  await again.close();
  return { fails, notes: [`扩展 ID ${id}`] };
}

async function upgrade(c, dir, old) {
  const fails = [];
  putVersion(dir, old.commit);
  const { id } = await c.send('Extensions.loadUnpacked', { path: dir });
  const a = await open(c, `chrome-extension://${id}/index.html`, OLD_READY);
  if (!a.ok) return { fails: ['旧版本的页面没有打开'], notes: [] };
  // 在旧版本里改主题色、加一个便签（1.0.0 是 blocks 列表，之后是模块树）
  await a.ev(`(async () => {
    page.accent = '#ab3412';
    const note = { id: 'hbmark', type: 'note', text: ${JSON.stringify(MARK)} };
    if (typeof root === 'object' && root?.kids) { (function f(n) { const m = (n.kids || []).find(k => k.kids); return m ? f(m) : n; })(root).kids.push({ ...note, lay: {} }); }
    else if (Array.isArray(globalThis.blocks) || typeof blocks !== 'undefined') blocks.push({ ...note, w: 12 });
    save(); await new Promise(r => setTimeout(r, 800));
  })()`);
  const before = await a.ev(STATE);
  if (!before.layout.includes(MARK)) fails.push('旧版本没有存下测试便签（测试本身的问题）');
  await a.close();

  // 原地升级：换成新版本的文件，再加载同一个目录
  putVersion(dir, 'new');
  const { id: id2 } = await c.send('Extensions.loadUnpacked', { path: dir });
  if (id2 !== id) fails.push(`升级后扩展 ID 变了：${id} → ${id2}（数据会丢）`);
  const b = await open(c, `chrome-extension://${id}/index.html`, PAGE_READY);
  if (!b.ok) fails.push('升级后新标签页 10 秒内没有显示出模块');
  if (b.errors.length) fails.push('升级后报错：' + b.errors.join('；'));
  await sleep(1500); // 旧格式迁移后会在打开后不久写回存储
  const after = await b.ev(STATE);
  const shown = await b.ev(`(() => { let t = null; walk(root, n => { if (n.type === 'note' && n.text === ${JSON.stringify(MARK)}) t = n.text; }); return { note: t, accent: page.accent }; })()`).catch(e => ({ err: e.message }));
  if (after.version !== NEW_VERSION) fails.push(`升级后版本是 ${after.version}`);
  if (shown.note !== MARK) fails.push('升级后旧版本写的便签不见了');
  if (shown.accent !== '#ab3412') fails.push(`升级后主题色变成了 ${shown.accent}`);
  if (!JSON.parse(after.layout)?.root) fails.push('升级后存储里不是新格式（没有 root）');
  if (!after.layout.includes(MARK)) fails.push('升级后存储里没有旧版本写的便签');
  if (after.snapshots < 1) fails.push('升级后没有「以前的版本」快照');
  if (before.history !== after.history || before.topSites !== after.topSites) fails.push(`升级后权限变了：history ${before.history}→${after.history}，topSites ${before.topSites}→${after.topSites}`);
  await b.close();
  const pop = await open(c, `chrome-extension://${id}/popup.html`, POPUP_READY);
  if (!pop.ok || pop.errors.length) fails.push('升级后工具栏弹窗有问题：' + pop.errors.join('；'));
  await pop.close();
  return { fails, notes: [`${before.version} → ${after.version}`, `history/topSites ${after.history ? '保留' : '没有'}`, `${old.note}`] };
}

/* ---------- 运行 ---------- */
const hasHistory = (() => { try { sh('git', ['cat-file', '-e', OLD[0].commit]); return true; } catch (_) { return false; } })();
const cases = [{ name: 'fresh', run: fresh }, ...(hasHistory ? OLD.map(o => ({ name: o.name, run: (c, d) => upgrade(c, d, o) })) : [])];
if (!hasHistory) console.log('· 没有完整的 git 历史（浅克隆），跳过升级测试');
console.log(`安装 ${zip}（v${NEW_VERSION}）`);
let failed = 0;
const t0 = Date.now();
for (const cs of cases) {
  const c = await startChrome();
  const dir = mkdtempSync(join(tmpdir(), 'hb-ext-'));
  let r;
  try { r = await cs.run(c, join(dir, 'ext')); } catch (e) { r = { fails: ['运行出错：' + e.message], notes: [] }; }
  finally { await c.close(); rmSync(dir, { recursive: true, force: true }); }
  if (r.fails.length) failed++;
  console.log(`${r.fails.length ? '✗' : '✓'} ${cs.name.padEnd(12)} ${r.notes.join(' · ')}`);
  for (const f of r.fails) console.log('    - ' + f);
}
console.log(`\n${cases.length - failed} 通过，${failed} 失败（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
process.exit(failed ? 1 : 0);
