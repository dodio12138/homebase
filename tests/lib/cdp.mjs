// 极简 Chrome DevTools Protocol 客户端：启动无头 Chrome、为每个用例开独立的浏览器上下文。
// 只用 Node 自带模块（Node 22+ 自带 WebSocket），不需要 npm 依赖。
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);

export function findChrome() {
  const p = CANDIDATES.find(existsSync);
  if (!p) throw new Error('找不到 Chrome：用环境变量 CHROME 指定可执行文件路径');
  return p;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export async function launch({ headless = true } = {}) {
  const exe = findChrome();
  const dir = mkdtempSync(join(tmpdir(), 'hb-test-'));
  const args = [
    '--remote-debugging-port=0', `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
    '--mute-audio', '--lang=zh-CN', '--window-size=1280,800',
    // Linux 的 CI 机器上 Chrome 的沙箱用不了（Ubuntu 24.04 限制了非特权用户命名空间），只在 CI 里关掉
    ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox'] : []),
    ...(headless ? ['--headless=new'] : []), 'about:blank',
  ];
  const proc = spawn(exe, args, { stdio: 'ignore' });
  let port = null, wsPath = null;
  for (let i = 0; i < 200 && !port; i++) {
    await sleep(50);
    try { [port, wsPath] = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').trim().split('\n'); } catch (_) {}
  }
  if (!port) { proc.kill(); throw new Error('Chrome 没有启动调试端口'); }
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const version = await fetch(`http://127.0.0.1:${port}/json/version`).then(r => r.json()).catch(() => ({}));
  return new Browser(ws, proc, dir, version.Browser || '');
}

class Browser {
  constructor(ws, proc, dir, version) {
    this.ws = ws; this.proc = proc; this.dir = dir; this.version = version;
    this.id = 0; this.pending = new Map(); this.handlers = new Map();
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { ok, no, method } = this.pending.get(msg.id); this.pending.delete(msg.id);
        msg.error ? no(new Error(`${method}: ${msg.error.message}`)) : ok(msg.result);
      } else if (msg.method) {
        const h = this.handlers.get(msg.sessionId || '');
        if (h) h(msg.method, msg.params);
      }
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((ok, no) => this.pending.set(id, { ok, no, method }));
  }
  /* 新的浏览器上下文（独立的缓存、localStorage）里开一个页面。
     传 context（另一个页面的 page.ctx）时，在同一个上下文里再开一个标签页：两个页面共用模拟的 chrome.storage */
  async newPage({ context = null } = {}) {
    const browserContextId = context || (await this.send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this, sessionId, targetId, browserContextId, !context);
    await page.init();
    return page;
  }
  async close() {
    try { await this.send('Browser.close'); } catch (_) {}
    try { this.ws.close(); } catch (_) {}
    await sleep(200);
    try { this.proc.kill(); } catch (_) {}
    try { rmSync(this.dir, { recursive: true, force: true }); } catch (_) {}
  }
}

/* network: 'online'（外部请求用固定假数据回复）| 'offline'（外部请求全部失败）| 'error'（返回 500）
   | 'hang'（服务器一直不回应）| { delay: ms }（外部请求延迟后再回复）。测试中途可以改，之后的请求按新的方式回复 */
class Page {
  constructor(b, sessionId, targetId, ctx, ownsCtx = true) {
    this.b = b; this.s = sessionId; this.targetId = targetId; this.ctx = ctx; this.ownsCtx = ownsCtx;
    this.errors = []; this.external = []; this.network = 'online'; this.fakes = () => null;
    this.waiters = [];
    b.handlers.set(sessionId, (m, p) => this.onEvent(m, p));
  }
  send(method, params) { return this.b.send(method, params, this.s); }
  async init() {
    await Promise.all([
      this.send('Page.enable'), this.send('Runtime.enable'),
      this.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }),
      this.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }),
      this.send('Emulation.setLocaleOverride', { locale: 'zh-CN' }).catch(() => {}),
      this.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' }).catch(() => {}),
      this.send('Network.setUserAgentOverride', { userAgent: 'HomebaseTest/1.0 Chrome', acceptLanguage: 'zh-CN,zh', platform: 'MacIntel' }).catch(() => {}),
    ]);
  }
  onEvent(m, p) {
    if (m === 'Runtime.exceptionThrown') this.errors.push('exception: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    else if (m === 'Runtime.consoleAPICalled' && p.type === 'error') this.errors.push('console.error: ' + p.args.map(a => a.value ?? a.description).join(' '));
    else if (m === 'Fetch.requestPaused') this.onRequest(p);
    for (const w of this.waiters) if (w.m === m) { w.ok(p); }
    this.waiters = this.waiters.filter(w => w.m !== m);
  }
  waitEvent(m, timeout = 15000) {
    return new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error('等待超时：' + m)), timeout);
      this.waiters.push({ m, ok: (p) => { clearTimeout(t); ok(p); } });
    });
  }
  async onRequest(p) {
    const url = p.request.url, id = p.requestId;
    const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url) || url.startsWith('data:');
    if (local) return this.send('Fetch.continueRequest', { requestId: id }).catch(() => {});
    this.external.push(url);
    if (this.network === 'hang') return; // 不回应：请求一直挂着，直到页面自己放弃
    if (this.network === 'offline') return this.send('Fetch.failRequest', { requestId: id, errorReason: 'InternetDisconnected' }).catch(() => {});
    if (this.network?.delay) await sleep(this.network.delay);
    if (this.network === 'error') return this.send('Fetch.fulfillRequest', { requestId: id, responseCode: 500, responseHeaders: [{ name: 'Content-Type', value: 'text/plain' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from('server error').toString('base64') }).catch(() => {});
    const fake = this.fakes(url) || { status: 404, body: '' };
    const headers = [{ name: 'Content-Type', value: fake.type || 'text/plain; charset=utf-8' }, { name: 'Access-Control-Allow-Origin', value: '*' }];
    return this.send('Fetch.fulfillRequest', { requestId: id, responseCode: fake.status || 200, responseHeaders: headers, body: Buffer.from(fake.body || '').toString('base64') }).catch(() => {});
  }
  /* 切到这个标签页（后台标签页的定时器会被浏览器放慢，用户打字时标签页一定在前台） */
  front() { return this.send('Page.bringToFront'); }
  /* 页面里每个文档开始时先执行的脚本 */
  addInit(source) { return this.send('Page.addScriptToEvaluateOnNewDocument', { source }); }
  async goto(url) {
    const loaded = this.waitEvent('Page.loadEventFired');
    await this.send('Page.navigate', { url });
    await loaded;
  }
  async reload() {
    const loaded = this.waitEvent('Page.loadEventFired');
    await this.send('Page.reload', { ignoreCache: false });
    await loaded;
  }
  async eval(expr, { timeout = 30000 } = {}) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  async metrics() {
    await this.send('Performance.enable').catch(() => {});
    const { metrics } = await this.send('Performance.getMetrics');
    return Object.fromEntries(metrics.map(m => [m.name, m.value]));
  }
  /* 关掉这个标签页（和用户关标签页一样，会触发 pagehide）。上下文是这个页面自己建的才一起销毁 */
  async close({ keepContext = false } = {}) {
    this.b.handlers.delete(this.s);
    await this.b.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {});
    if (this.ownsCtx && !keepContext) await this.b.send('Target.disposeBrowserContext', { browserContextId: this.ctx }).catch(() => {});
  }
}
