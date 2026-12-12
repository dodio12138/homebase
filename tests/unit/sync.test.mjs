// core/sync.js 的单元测试（HB-011）：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../../extension/core/sync.js');

const layout = (text) => ({ v: 4, page: { title: '主页' }, root: { id: 'root', type: 'box', kids: [{ id: 'n', type: 'note', text }] } });

test('encode / decode 往返，中文和特殊字符不变', () => {
  const L = layout('中文 "引号" \\ 反斜杠 \n 换行 😀 emoji');
  const e = S.encode(L, 123);
  assert.equal(e.items.syncMeta.n, e.n);
  assert.equal(e.items.syncMeta.savedAt, 123);
  for (const [k, v] of Object.entries(e.items)) if (k !== 'syncMeta') assert.match(v, /^[\x00-\x7e]*$/, '分块里只有 ASCII');
  assert.deepEqual(S.decode(e.items), { layout: L, savedAt: 123 });
});

test('大布局拆成多块，每块都在单项上限以内', () => {
  const e = S.encode(layout('"\\'.repeat(20000)), 1);   // 引号和反斜杠序列化后变成两倍长
  assert.ok(e.n > 5);
  assert.ok(e.maxItem <= S.LIMITS.perItem, `最大项 ${e.maxItem}`);
  assert.deepEqual(S.decode(e.items).layout, layout('"\\'.repeat(20000)));
});

test('bytes 和 Chrome 的算法一致：键名长度 + 值 JSON 长度', () => {
  const e = S.encode(layout('abc'), 5);
  const sum = Object.entries(e.items).reduce((s, [k, v]) => s + k.length + JSON.stringify(v).length, 0);
  assert.equal(e.bytes, sum);
});

test('fits：正常布局可以写，超过总量不写', () => {
  assert.deepEqual(S.fits(S.encode(layout('小'), 1)), { ok: true });
  const big = S.encode(layout('中'.repeat(16000)), 1);   // 每个汉字约 6 字节
  assert.ok(big.bytes > S.LIMITS.total);
  assert.equal(S.fits(big).reason, 'total');
  // 留出余量：差一点到上限也不写
  assert.equal(S.fits({ n: 3, bytes: S.LIMITS.total - 100, maxItem: 10 }).reason, 'total');
  assert.equal(S.fits({ n: 600, bytes: 10, maxItem: 10 }).reason, 'items');
  assert.equal(S.fits({ n: 1, bytes: 10, maxItem: 9000 }).reason, 'item');
});

test('decode：缺块、坏 JSON、坏 meta 返回 null', () => {
  const e = S.encode(layout('x'.repeat(9000)), 1);
  const missing = { ...e.items }; delete missing.sync_1;
  assert.equal(S.decode(missing), null);
  assert.equal(S.decode({ syncMeta: { n: 1 }, sync_0: '{坏' }), null);
  assert.equal(S.decode({ syncMeta: { n: -1 } }), null);
  assert.equal(S.decode({ syncMeta: { n: 'x' } }), null);
  assert.equal(S.decode({}), null);
  assert.equal(S.decode(null), null);
});

test('classify：按 Chrome 的错误信息分类', () => {
  assert.equal(S.classify(new Error('QUOTA_BYTES quota exceeded')), 'total');
  assert.equal(S.classify('QUOTA_BYTES_PER_ITEM quota exceeded'), 'item');
  assert.equal(S.classify('MAX_ITEMS quota exceeded'), 'items');
  assert.equal(S.classify('MAX_WRITE_OPERATIONS_PER_MINUTE quota exceeded'), 'perMinute');
  assert.equal(S.classify('MAX_WRITE_OPERATIONS_PER_HOUR quota exceeded'), 'perHour');
  // Chrome 158 实际给出的写法（在真实扩展里测到的）
  assert.equal(S.classify(new Error('Resource::kQuotaBytes quota exceeded')), 'total');
  assert.equal(S.classify(new Error('Resource::kQuotaBytesPerItem quota exceeded')), 'item');
  assert.equal(S.classify('Resource::kMaxItems quota exceeded'), 'items');
  assert.equal(S.classify('Resource::kMaxWriteOperationsPerMinute quota exceeded'), 'perMinute');
  assert.equal(S.classify('Resource::kMaxWriteOperationsPerHour quota exceeded'), 'perHour');
  assert.equal(S.classify(new Error('Network error')), 'other');
  assert.equal(S.classify(undefined), 'other');
});

test('retryDelay：太大不重试，限流等到窗口过去，其他错误逐步拉长', () => {
  for (const k of ['total', 'item', 'items']) assert.equal(S.retryDelay(k, 0), null);
  assert.ok(S.retryDelay('perMinute', 0) > 60e3);
  assert.ok(S.retryDelay('perHour', 0) >= 10 * 60e3);
  const d = [0, 1, 2, 3, 10].map(i => S.retryDelay('other', i));
  for (let i = 1; i < d.length; i++) assert.ok(d[i] >= d[i - 1]);
  assert.ok(d[4] <= 60 * 60e3, '最长不超过一小时');
});

/* ---------- HB-026：其他工作空间 ---------- */
test('encodeSpace / decodeSpace：往返一样（中文、引号、反斜杠）；键名不和默认空间混；缺块或格式不对返回 null', () => {
  const L = { v: 4, page: { title: '中文 "引号" \\ 反斜杠' }, root: { id: 'root', type: 'box', kids: [{ id: 'n', type: 'note', text: '长'.repeat(5000) }] } };
  const e = S.encodeSpace('work-1', L, { savedAt: 9, rev: 3, name: '工作 \\ "x"' });
  assert.ok(e.n > 1, '长内容分成多块');
  assert.ok(Object.keys(e.items).every(k => k === 'spm_work-1' || /^spc_work-1_\d+$/.test(k)));
  assert.ok(Object.values(e.items).every(v => typeof v !== 'string' || /^[\x00-\x7f]*$/.test(v)), '分块全是 ASCII');
  const all = { ...e.items, syncMeta: { n: 0, savedAt: 1 } };
  const d = S.decodeSpace(all, 'work-1');
  assert.deepEqual(d.layout, L); assert.equal(d.savedAt, 9); assert.equal(d.rev, 3); assert.equal(d.name, '工作 \\ "x"');
  const miss = { ...all }; delete miss['spc_work-1_1'];
  assert.equal(S.decodeSpace(miss, 'work-1'), null, '缺块');
  assert.equal(S.decodeSpace({ 'spm_x': { n: 2, savedAt: 1, rev: 1 }, 'spc_x_0': '{"v":4,"page":{},"root":{"id":"root"}}' }, 'x'), null, '少一块时即使剩下的能解析也不用');
  assert.equal(S.decodeSpace({ 'spm_x': { n: 0, savedAt: 1 } }, 'x'), null, '没有修订号');
  assert.equal(S.decodeSpace({ 'spm_x': { n: 1, savedAt: 1, rev: 1 }, 'spc_x_0': '{bad' }, 'x'), null, '解析失败');
  assert.equal(S.decodeSpace({}, 'x'), null);
});
test('spaceIds / spaceKeys / bytesOf / fitsWith：其他空间和默认空间的键分得开；放不下时说明原因', () => {
  const a = S.encodeSpace('a', { v: 4, page: {}, root: { id: 'root', kids: [] } }, { savedAt: 1, rev: 1 });
  const ab = S.encodeSpace('a-b', { v: 4, page: {}, root: { id: 'root', kids: [] } }, { savedAt: 1, rev: 1 });
  const all = { ...a.items, ...ab.items, syncMeta: { n: 1, savedAt: 1 }, sync_0: 'x', 'spc_a_x': 'junk' };
  assert.deepEqual(S.spaceIds(all).sort(), ['a', 'a-b']);
  assert.deepEqual(S.spaceKeys(all, 'a').sort(), ['spc_a_0', 'spm_a'], 'a 和 a-b 不混');
  assert.ok(S.isSpaceKey('spm_a') && S.isSpaceKey('spc_a_0') && !S.isSpaceKey('sync_0') && !S.isSpaceKey('syncMeta'));
  assert.equal(S.bytesOf(all, ['spm_a', 'spc_a_0']), a.bytes);
  assert.deepEqual(S.fitsWith(a, 0, 0), { ok: true });
  assert.deepEqual(S.fitsWith(a, S.LIMITS.total - S.MARGIN - a.bytes + 1, 0), { ok: false, reason: 'total' });
  assert.deepEqual(S.fitsWith(a, 0, S.LIMITS.items - a.n), { ok: false, reason: 'items' });
});
