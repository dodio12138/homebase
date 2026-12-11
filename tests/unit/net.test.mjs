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
