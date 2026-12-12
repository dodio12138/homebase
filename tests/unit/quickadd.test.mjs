// core/quickadd.js 的单元测试（HB-029：工具栏弹窗加到指定空间和模块）。运行：node --test 'tests/unit/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Q = require('../../extension/core/quickadd.js');

const sc = (id, extra = {}) => ({ id, type: 'shortcuts', source: 'list', links: [], ...extra });
const L = (kids, savedAt = 1000) => ({ v: 4, savedAt, page: {}, root: { id: 'r', type: 'col', kids } });
function world() {
  const layout = { ...L([sc('a1', { links: [{ title: 'GH', url: 'https://github.com/' }] }), { id: 'x', type: 'clock' }, sc('bm', { source: 'bookmarks' })]), space: 'default' };
  const spaces = {
    v: 1, active: 'default',
    list: [{ id: 'default', name: '' }, { id: 'w1', name: '工作' }, { id: 'old', name: '旧的', archived: true }, { id: 'none', name: '没布局' }],
    data: {
      w1: L([{ id: 'c', type: 'col', kids: [sc('w-a', { title: '常用' }), sc('w-b')] }], 500),
      old: L([sc('o1')]),
    },
  };
  return { layout, spaces };
}

test('targets：当前空间在前，只要来源是「快捷方式」的网站图标，跳过归档和没布局的空间', () => {
  const { layout, spaces } = world();
  const t = Q.targets(layout, spaces, { names: (e) => e.name || '默认', label: (n, i, total) => n.title || `图标${total > 1 ? i + 1 : ''}` });
  assert.deepEqual(t.map(x => [x.space, x.node, x.spaceName, x.label, x.count]), [
    ['default', 'a1', '默认', '图标', 1],
    ['w1', 'w-a', '工作', '常用', 0],
    ['w1', 'w-b', '工作', '图标2', 0],
  ]);
});

test('targets：没有 spaces 索引（旧数据）、旧版 blocks 格式、坏数据', () => {
  const { layout: lay0 } = world();
  assert.deepEqual(Q.targets(lay0, null).map(x => x.node), ['a1']);
  assert.deepEqual(Q.targets(lay0, { list: 'bad' }).map(x => x.space), ['default']);
  const old = { blocks: [{ type: 'shortcuts', links: [] }, { id: 'n', type: 'note' }, { id: 's2', type: 'shortcuts', source: 'top' }] };
  assert.deepEqual(Q.targets(old, null).map(x => x.node), ['#0'], '旧格式没有 id 的块用序号');
  assert.deepEqual(Q.targets(null, null), []);
  const { layout, spaces } = world(); spaces.data.default = L([sc('stale')]);
  assert.deepEqual(Q.targets(layout, spaces).map(x => x.node), ['a1', 'w-a', 'w-b'], '索引里残留的当前空间旧副本不能再列一次');
  assert.deepEqual(Q.targets({ root: { kids: [null, 3, sc('ok')] } }, null).map(x => x.node), ['ok'], '坏节点跳过');
});

test('hits：网址已经在哪些目标里（忽略 # 和结尾 /）', () => {
  const { layout, spaces } = world();
  const t = Q.targets(layout, spaces);
  assert.deepEqual(Q.hits(layout, spaces, t, 'https://github.com#top').map(x => x.node), ['a1']);
  assert.deepEqual(Q.hits(layout, spaces, t, 'https://gitlab.com/'), []);
  assert.deepEqual(Q.hits(layout, spaces, t, 'not a url'), []);
});

test('pick：上一次的目标还在就用，不在就用当前空间的第一个', () => {
  const { layout, spaces } = world();
  const t = Q.targets(layout, spaces);
  assert.equal(Q.pick(t, { space: 'w1', node: 'w-b' }, 'default').node, 'w-b');
  assert.equal(Q.pick(t, { space: 'w1', node: 'gone' }, 'default').node, 'a1');
  assert.equal(Q.pick(t, { space: 'old', node: 'o1' }, 'default').node, 'a1', '归档空间不能是目标');
  assert.equal(Q.pick(t, null, 'w1').node, 'w-a');
  assert.equal(Q.pick([], null, 'default'), null);
});

test('add / remove / rename：当前空间改 layout，其他空间改 spaces.data，原来的不动', () => {
  const { layout, spaces } = world();
  const t = Q.targets(layout, spaces);
  const before = JSON.stringify({ layout, spaces });
  const r1 = Q.add(layout, spaces, t[0], { title: 'Wiki', url: 'https://wikipedia.org/' }, 5000);
  assert.equal(r1.changed, 'layout');
  assert.equal(r1.spaces, spaces, '没改的那份原样返回');
  assert.deepEqual(r1.layout.root.kids[0].links.map(l => l.title), ['GH', 'Wiki']);
  assert.equal(r1.layout.savedAt, 5000);
  assert.equal(r1.layout.space, 'default', 'space 标记保留');
  const r2 = Q.add(layout, spaces, t[2], { title: 'Docs', url: 'https://docs.example.com/' }, 6000);
  assert.equal(r2.changed, 'spaces');
  assert.equal(r2.layout, layout);
  assert.deepEqual(r2.spaces.data.w1.root.kids[0].kids[1].links, [{ title: 'Docs', url: 'https://docs.example.com/', added: 6000 }], '记下加入时间（HB-030）');
  assert.equal(r2.spaces.data.w1.savedAt, 6000);
  assert.equal(JSON.stringify({ layout, spaces }), before, '输入的数据不能被改');
  // 已经有了不重复加
  const r3 = Q.add(r1.layout, spaces, t[0], { title: 'Wiki2', url: 'https://wikipedia.org' }, 7000);
  assert.equal(r3.layout.root.kids[0].links.length, 2);
  // 移除、改名
  const r4 = Q.remove(r2.layout, r2.spaces, t[2], 'https://docs.example.com', 8000);
  assert.deepEqual(r4.spaces.data.w1.root.kids[0].kids[1].links, []);
  const r5 = Q.rename(r1.layout, spaces, t[0], 'https://wikipedia.org/#x', '维基', 9000);
  assert.equal(r5.layout.root.kids[0].links[1].title, '维基');
  // 时钟往回拨：savedAt 也要变大，主页才认得出是新的
  const r6 = Q.add(layout, spaces, t[0], { title: 'Z', url: 'https://z.example/' }, 10);
  assert.equal(r6.layout.savedAt, 1001);
});

test('add：目标不在了返回 null；links 不是数组时补上', () => {
  const { layout, spaces } = world();
  assert.equal(Q.add(layout, spaces, { space: 'w1', node: 'gone' }, { title: 'x', url: 'https://x/' }), null);
  assert.equal(Q.add(layout, spaces, { space: 'nope', node: 'w-a' }, { title: 'x', url: 'https://x/' }), null);
  assert.equal(Q.add(layout, spaces, { space: 'default', node: 'bm' }, { title: 'x', url: 'https://x/' }), null, '来源是书签的模块不能加');
  const lay = { root: { kids: [{ id: 'k', type: 'shortcuts' }] } };
  assert.deepEqual(Q.add(lay, null, { space: 'default', node: 'k' }, { title: 'x', url: 'https://x.example/' }, 42).layout.root.kids[0].links, [{ title: 'x', url: 'https://x.example/', added: 42 }]);
});
