// 测试用静态服务器：/ext/ 指向真实的 extension/ 目录，index.html 里注入模拟的 chrome API。
// 不提供 import.local.json，避免测试读到本机的私人配置。
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TESTS = join(dirname(fileURLToPath(import.meta.url)), '..');
export const EXT = join(TESTS, '..', 'extension');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.xml': 'application/xml' };

export function startServer() {
  const srv = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, body = '', type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(body); };
    try {
      let base, rel;
      if (url.pathname.startsWith('/ext/')) { base = EXT; rel = url.pathname.slice(5) || 'index.html'; }
      else if (url.pathname.startsWith('/tests/')) { base = TESTS; rel = url.pathname.slice(7); }
      else return send(404);
      if (rel === 'import.local.json') return send(404);
      const file = normalize(join(base, decodeURIComponent(rel)));
      if (!file.startsWith(base)) return send(403);
      let body = await readFile(file);
      if (base === EXT && rel === 'index.html') {
        body = body.toString('utf8').replace('<script src="boot.js">', '<script src="/tests/harness/mock-chrome.js"></script><script src="boot.js">');
      }
      // 工具栏弹窗（HB-029）：同样换成模拟的 chrome API
      if (base === EXT && rel === 'popup.html') {
        body = body.toString('utf8').replace('<script src="i18n-en.js">', '<script src="/tests/harness/mock-chrome.js"></script><script src="i18n-en.js">');
      }
      send(200, body, TYPES[extname(file)] || 'application/octet-stream');
    } catch (_) { send(404); }
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({ srv, origin: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() })));
}
