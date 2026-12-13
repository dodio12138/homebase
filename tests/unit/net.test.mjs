// core/net.js 的单元测试（HB-013）：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const N = createRequire(import.meta.url)('../../extension/core/net.js');

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => body });
const kindOf = async (p) => { try { await p; return 'ok'; } catch (e) { return e.kind; } };

test('成功：JSON 和文本', async () => {
  assert.deepEqual(await N.fetchChecked('u', { fetch: async () => res(200, '{"a":1}') }), { a: 1 });
  assert.equal(await N.fetchChecked('u', { as: 'text', fetch: async () => res(200, '<rss/>') }), '<rss/>');
});

test('把 fetch 的选项和 signal 传下去', async () => {
  let seen;
  await N.fetchChecked('u', { as: 'text', credentials: 'omit', fetch: async (url, o) => { seen = o; return res(200, ''); } });
  assert.equal(seen.credentials, 'omit');
  assert.ok(seen.signal);
});

test('HTTP 错误带状态码', async () => {
  try { await N.fetchChecked('u', { fetch: async () => res(500, 'server error') }); assert.fail(); }
  catch (e) { assert.equal(e.kind, 'http'); assert.equal(e.status, 500); }
  assert.equal(await kindOf(N.fetchChecked('u', { fetch: async () => res(404, '') })), 'http');
});

test('不是 JSON', async () => {
  assert.equal(await kindOf(N.fetchChecked('u', { fetch: async () => res(200, 'server error') })), 'format');
});

test('超时：连接一直没回应、内容一直读不完都算', async () => {
  const never = (url, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  assert.equal(await kindOf(N.fetchChecked('u', { timeout: 30, fetch: never })), 'timeout');
  const slowBody = async (url, o) => ({ ok: true, status: 200, text: () => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('aborted')))) });
  assert.equal(await kindOf(N.fetchChecked('u', { timeout: 30, fetch: slowBody })), 'timeout');
});

test('连不上', async () => {
  assert.equal(await kindOf(N.fetchChecked('u', { fetch: async () => { throw new TypeError('Failed to fetch'); } })), 'network');
});

test('errorKind', () => {
  assert.equal(N.errorKind({ kind: 'http' }), 'http');
  assert.equal(N.errorKind({ name: 'TimeoutError' }), 'timeout');
  assert.equal(N.errorKind(new TypeError('Failed to fetch'), false), 'offline');
  assert.equal(N.errorKind(new TypeError('Failed to fetch'), true), 'network');
  assert.equal(N.errorKind(new Error('别的')), 'other');
  assert.equal(N.errorKind(undefined), 'other');
});

test('响应大小上限（HB-046）：看 Content-Length、边读边数、没有流时数文字', async () => {
  const enc = new TextEncoder();
  const stream = (chunks, len) => {
    let i = 0, cancelled = false;
    return { ok: true, status: 200, headers: { get: (h) => h.toLowerCase() === 'content-length' && len != null ? String(len) : null },
      body: { getReader: () => ({ read: async () => (i < chunks.length ? { done: false, value: enc.encode(chunks[i++]) } : { done: true }), cancel: async () => { cancelled = true; } }) },
      text: async () => { throw new Error('不该整个读'); }, get cancelled() { return cancelled; }, get read() { return i; } };
  };
  assert.deepEqual(await N.fetchChecked('u', { maxBytes: 100, fetch: async () => stream(['{"a":', '"汉字"}']) }), { a: '汉字' });
  const e1 = await N.fetchChecked('u', { maxBytes: 100, fetch: async () => stream(['x'], 5000) }).catch(e => e);
  assert.equal(e1.kind, 'too-big'); assert.equal(e1.limit, 100);
  const big = stream(Array.from({ length: 50 }, () => 'y'.repeat(10)));
  const e2 = await N.fetchChecked('u', { as: 'text', maxBytes: 100, fetch: async () => big }).catch(e => e);
  assert.equal(e2.kind, 'too-big'); assert.ok(big.cancelled, '超过就停下'); assert.ok(big.read <= 12, '没有读完：' + big.read);
  assert.equal(await kindOf(N.fetchChecked('u', { as: 'text', maxBytes: 4, fetch: async () => res(200, '汉字') })), 'too-big'); // 6 个字节
  assert.equal(await N.fetchChecked('u', { as: 'text', maxBytes: 6, fetch: async () => res(200, '汉字') }), '汉字');
  assert.equal(await N.fetchChecked('u', { as: 'text', fetch: async () => res(200, 'z'.repeat(1e6)) }).then(t => t.length), 1e6, '不给上限时照旧');
});
