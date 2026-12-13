# 模块注册表和生命周期（HB-043）

最后核对：2026-12-13，v2.2.9。代码：`extension/core/modules.js`（页面里是 `HBModules`，Node 里可以 `require`），`extension/app.js` 里的 `defMod` 和 `TYPES`。

## 为什么

以前一个模块的东西散在几处：`TYPES` 里有名字、默认设置和编辑字段，`R` 里有怎么画，每秒更新写在全局的 `tickClock`（按 `[data-clock]` 在整页里找），联网结果回来时不管元素还在不在页面上都往里写。加一个模块要改好几处，也没有地方统一清理。

注册表把一个模块要的都放在一份说明里，由 `HBModules` 管画、更新和清理。先拿**时钟、文字、新闻**试点，其他模块照旧用 `TYPES` 和 `R`，以后一个一个搬过来。用户数据不变（布局里的模块还是 `{ id, type, ...设置 }`）。

## 一份模块说明

```js
defMod('clock', {
  name, desc,                 // 名字和说明（添加模块的列表里用）
  def: { ... },               // 默认设置：新加的模块、旧数据里缺的设置都用它补上
  fields: [ ... ],            // 编辑面板的字段，和以前 TYPES 里的一样
  render(n, ctx),             // 画出元素，可以是 Promise
  update(el, n, now, ctx),    // 可选：每秒调一次，只对还在页面上的
  dispose(el, n, ctx),        // 可选：元素离开页面后调一次
})
```

`defMod` 注册后返回说明本身，所以 `TYPES.clock` 就是注册表里的那份，`R.clock` 交给 `HBModules.render`。

`ctx = { signal, alive() }`：元素离开页面后 `signal` 中止、`alive()` 变成 `false`。异步的结果（联网等）回来时先看一眼，免得往已经不在页面上的元素里写。新闻就是这样：页面重画后，旧的那份结果不再写进旧元素。

## 说明的检查

`HBModules.check(type, spec)` 返回问题列表；`define` 有问题时直接抛错（说明是代码里写死的，写错了要在测试里马上发现）：

- 类型名只能是小写字母和数字，字母开头；不能重复注册；
- 要有名字、默认设置、`render`；`update`、`dispose` 有的话要是函数；
- 每个字段的类型要是编辑面板认识的（`anchor color cvar date folder folders len num perm range seg select text textarea toggle`）；
- 有 `k` 的字段要在 `def` 里有默认值（`k` 为空的是权限提示，不存设置）；
- `seg` / `select` 要有 `[值, 名字]` 的选项，`range` 要有 `min < max`；`when` 要是函数。

场景测试会拿同样的检查过一遍**所有**模块（包括还没搬过来的），现在都合格。

## 生命周期

1. **画**：`HBModules.render(type, n)` 先建 `ctx`，调 `render`，拿到元素后登记成一个实例。
2. **更新**：页面每秒调一次 `HBModules.tick(now)`：先清理，再对每个还在页面上的实例调 `update`。一个实例的 `update` 出错不影响别的，连续出错 3 次就不再调它（控制台警告一次）；页面重画后是新的实例，又会照常更新。
3. **清理**：放到页面上过、现在不在了的（页面重画、换分页、删掉模块），下一次 `tick` 时中止 `signal`、调一次 `dispose`。画出来但一直没放上去的，30 秒后才清理：整页画得慢时（比如别的模块在联网），先画好的元素要等整页一起放上去，不能提前清理。

`HBModules.stats()` 给出还在的实例数（按类型）、清理过的数量和 `update` 出错的次数，测试用它确认不泄漏。

## 搬一个模块过来

1. 把 `TYPES` 里那一项改成 `defMod('类型', { ... })`，加上 `render`（原来的 `R.类型` 改成一个函数，比如 `const fooEl = (b) => ...`），有每秒要做的事就加 `update`；
2. 删掉原来的 `R.类型 = ...`；
3. 有联网或其他异步结果的，回来时先看 `ctx.alive()`；
4. 场景 `module-registry` 里把新类型加进「注册表里应该是」那一行，并加上这个模块的更新、清理检查。

## 测试

- 单元测试 `tests/unit/modules.test.mjs`：检查规则、注册和重复注册、`update` 只对页面上的、离开页面后 `dispose` 一次和 `signal` 中止、没放上去的 30 秒后才清理、异步 `render`、`update` 出错隔离和停掉。
- 场景 `module-registry`：见 [tests/README.md](../tests/README.md)。看每秒更新时把页面放到前台，并且最多等 5 秒看秒数变化：机器忙或屏幕关掉时定时器会被推迟，只要会变就算对。
- `tests/unit/recipes.test.mjs` 和 `catalog.test.mjs` 从 `app.js` 里按 `  类型: {` 或 `  类型: defMod('类型', {` 读出所有模块类型；搬模块时保持这个写法。
