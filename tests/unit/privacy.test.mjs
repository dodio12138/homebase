/* 隐私 / 演示模式（HB-039）：设置的清理和默认值；哪些模块换成占位；联网组件停不停 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../../extension/core/privacy.js');
const B = require('../../extension/core/backup.js');

test('clean：缺的、类型不对的按默认（全部隐藏、全部停掉）；默认不开', () => {
  const d = P.clean(undefined);
  assert.equal(d.on, false);
  assert.deepEqual(Object.keys(d.hide), ['content', 'links', 'history', 'place', 'avatar', 'feeds', 'title', 'bg']);
  assert.ok(Object.values(d.hide).every(v => v === true) && Object.values(d.net).every(v => v === true));
  const c = P.clean({ on: 'yes', hide: { content: false, links: 0, junk: false }, net: { icons: false }, extra: 1 });
  assert.equal(c.on, false, '只有 true 才算开');
  assert.equal(c.hide.content, false); assert.equal(c.hide.links, true); assert.equal('junk' in c.hide, false); assert.equal('extra' in c, false);
  assert.equal(c.net.icons, false); assert.equal(c.net.weather, true);
  assert.deepEqual(P.clean([1]), d); assert.deepEqual(P.clean(null), d);
});
test('hideCat：没开什么都不藏；开了按类别藏；名言只在用了自己的句子时藏', () => {
  const off = P.clean({}), on = P.clean({ on: true });
  for (const t of ['note', 'todo', 'shortcuts', 'shelf', 'weather', 'avatar', 'rss', 'bmbar']) {
    assert.equal(P.hideCat({ type: t }, off), '', t);
    assert.ok(P.hideCat({ type: t }, on), t);
  }
  // tabs 是分页容器，不能整块藏
  for (const t of ['clock', 'search', 'worldclock', 'logo', 'apps', 'box', 'tabs', 'unknown']) assert.equal(P.hideCat({ type: t }, on), '', t);
  assert.equal(P.hideCat({ type: 'quote', source: 'builtin', custom: '' }, on), '');
  assert.equal(P.hideCat({ type: 'quote', source: 'builtin', custom: '旧的自己的句子' }, on), '', '没选「自己写」时不显示自己的句子');
  assert.equal(P.hideCat({ type: 'quote', source: 'custom', custom: '  ' }, on), '');
  assert.equal(P.hideCat({ type: 'quote', source: 'custom', custom: '我的句子' }, on), 'content');
  assert.equal(P.hideCat(null, on), ''); assert.equal(P.hideCat({ type: 1 }, on), '');
});
test('只藏选中的类别；天气、订阅不藏时，联网停掉也换成占位', () => {
  const c = P.clean({ on: true, hide: { content: false, place: false, feeds: false } });
  assert.equal(P.hideCat({ type: 'note' }, c), '');
  assert.equal(P.hideCat({ type: 'shortcuts' }, c), 'links');
  assert.equal(P.hideCat({ type: 'weather' }, c), 'net:weather');
  assert.equal(P.hideCat({ type: 'rss' }, c), 'net:rss');
  const c2 = P.clean({ on: true, hide: { place: false, feeds: false }, net: { weather: false, rss: false } });
  assert.equal(P.hideCat({ type: 'weather' }, c2), ''); assert.equal(P.hideCat({ type: 'rss' }, c2), '');
});
test('hides / netOff 只在开着时生效', () => {
  assert.equal(P.hides('title', P.clean({})), false);
  assert.equal(P.hides('title', P.clean({ on: true })), true);
  assert.equal(P.hides('title', P.clean({ on: true, hide: { title: false } })), false);
  assert.equal(P.netOff('suggest', P.clean({})), false);
  assert.equal(P.netOff('suggest', P.clean({ on: true })), true);
  assert.equal(P.netOff('icons', P.clean({ on: true, net: { icons: false } })), false);
});
test('分享布局会去掉的个人内容，隐私模式都能藏住（类别一一对应）', () => {
  for (const [cat, types] of Object.entries(B.SHARE_CATS)) for (const t of Object.keys(types)) {
    if (t === 'search' || t === 'quote') continue; // 搜索框的自定义地址不显示在页面上；名言上面单独测
    const c = P.clean({ on: true });
    assert.ok(P.hideCat({ type: t }, c), `${cat}.${t} 在隐私模式下要藏`);
  }
});
