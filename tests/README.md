# Homebase 测试

不需要安装任何 npm 依赖，只要 **Node 22+** 和本机的 **Chrome**（或用环境变量 `CHROME` 指定可执行文件）。

```bash
node tests/run.mjs          # 回归测试（HB-001），约 20 秒
node --test 'tests/unit/*.test.mjs'   # 单元测试（HB-002、HB-003），不到 1 秒
node tests/bench.mjs        # 性能与断网基准（HB-007），约 5 分钟
```

## 怎么测的

- 测试直接打开真实的 `extension/index.html`，用的是真实的 `app.js`、`style.css`。
- `lib/server.mjs` 是一个临时的本地 HTTP 服务器，它在页面最前面注入 `harness/mock-chrome.js`，用虚构的数据模拟 `chrome.storage`、`chrome.bookmarks` 等 API。
  - 测试不会读取本机的书签、存储，也不会读取 `import.local.json`。
  - 模拟的存储写在页面的 localStorage 里，所以刷新后数据还在，可以测「保存 → 刷新 → 读回」。
- `lib/cdp.mjs` 用 Chrome DevTools Protocol 驱动无头 Chrome：
  - 每个用例都在新的浏览器上下文里运行，互不影响；
  - 所有外部网络请求都会被拦截，不访问真实网络；
  - 外部请求可以模拟四种情况：在线（返回固定的假数据）、断网、返回 500、延迟。
- `harness/probe.js` 记录「第一次完整渲染完成」的时间，并读取当前的模块树和页面设置。

## 回归测试 `run.mjs`（HB-001）

`fixtures/` 里每个 JSON 是一个样本，内容包括：初始存储、书签、期望结果，以及已知风险或已知问题。用 `node tests/fixtures/generate.mjs` 可以重新生成。

| 样本 | 内容 |
|---|---|
| `fresh` | 全新安装 |
| `v1-cfg`、`v2-blocks` | 第一版、v2 的旧格式 |
| `v4-typical` | 当前版本的典型布局，所有模块类型各一个 |
| `v4-custom-theme`、`v4-no-v23`、`v4-old-theme-defaults` | 自定义主题保留；没有 v23 标记时，用户选的配色保留，旧默认配色换成新主题 |
| `unsafe-urls` | 链接里的 javascript: / vbscript: / data: 地址被清空，原数据备份 |
| `malformed`、`malformed-kids-string` | 结构异常 |
| `deep-overflow-5000` | 读取时会栈溢出的布局：原始数据必须保留并备份，不被默认布局覆盖 |
| `garbage-*` | 完全无法识别的布局 |
| `sync-*` | 同步比本地新、比本地旧、同步数据缺分块、同步的版本读不了 |
| `v4-big-100`、`v4-deep-30`、`v4-links-1000` | 大型、深层、大量书签 |

每个样本都要检查这些通用条件：

- 没有 JS 报错，页面上没有「页面出错」；
- 根节点是容器，没有未知类型；
- 容器才有 kids，非容器没有；
- ID 不重复（样本声明允许重复的除外）；
- 规范化是幂等的：再走一遍 `toV4` 结果不变；
- 刷新后结构和页面设置不变；
- 存储里的布局是 v4；
- 页面上没有 javascript: / vbscript: / data: 链接；
- 刷新后再读取存储，不再需要任何修正（否则每次打开都会重新保存、重新同步）。

然后检查样本自己的 `expect`，最后和 `fixtures/snapshots/` 里记录的「当前行为」逐项比较。

- **已知风险 `risk`**：当前行为有疑问，但测试照常通过。
- **已知问题 `knownIssue`**：当前行为不符合期望。这类问题会单独列出来，不算失败；等它开始通过时，测试会提示去掉这个标记。
- 行为有意改变时，用 `node tests/run.mjs --update` 重新记录快照，并在提交说明里写清楚原因。

另外还有一个不靠样本的用例 `editor-ops`：在真实页面里依次执行复制、上下移动、移进分页、无效移动、放进新容器、拆开容器、删除和撤销，检查模块树、页面和存储都对。

## 单元测试 `unit/`（HB-002）

模块树的纯函数在 `extension/core/tree.js`，不依赖 DOM 和 `chrome.*`，页面里通过 `HBTree` 使用，Node 里可以直接 `require`。`unit/tree.test.mjs` 用 Node 自带的 `node:test` 测：

- 遍历和查找：`walk`、`locate`、`findRole`、`contains`、`reId`、`duplicateIds`；
- 规范化 `createNorm`：未知类型、默认值的优先级、损坏的 `lay` / `kids`、幂等、不修改输入；
- 改动：复制、删除、上下移动、移到前 / 后 / 里面、放进分页、放进新容器、拆开容器；
- 边界：根不能移动或删除，不能移进自己的子孙（防环），目标不存在时不改动；
- 随机做 2000 次操作，每次之后检查 ID 唯一、节点不重复出现、只有容器有 kids、移动不丢节点。

读取存储时的校验和迁移在 `extension/core/schema.js`（页面里是 `HBSchema`），`unit/schema.test.mjs` 测：

- 嵌套深度（不递归，10 万层也不会栈溢出）；
- 按默认值修正字段类型，以及修正的级别：`safe` 不丢信息、`save` 结构修复要保存、`lossy` 要先备份；
- 危险 URL（包括大小写、夹空白和控制字符的写法）；
- ID 缺少、重复、类型不对、和根重名；
- v2.3 主题迁移：旧默认值换新、用户的选择保留、幂等；
- 和 `norm` 一起用时，正常数据不产生任何修正。

## 性能基准 `bench.mjs`（HB-007）

测的是从打开新标签页到第一次完整渲染完成的时间（`ready`）。

- 冷启动：每次都用新的浏览器上下文。
- 热启动：在同一个上下文里刷新。
- 输出 P50 / P95、搜索框可用时间、首次绘制、长任务、JS 堆大小，以及天气和新闻模块在断网、500 错误、网络慢时显示什么。
- 结果写到 `tests/results/`（不提交）。基线记录在 [`docs/PERF_BASELINE.md`](../docs/PERF_BASELINE.md)。

这些数字是**相对基线**，用来比较改动前后有没有变慢：

- 测试读的是模拟的书签和存储，不是 Chrome 自己的；
- 新版 Chrome 不再允许用命令行参数加载未打包的扩展，所以测不到真实扩展环境下的绝对时间。

想看真实数值，可以在 Chrome 里打开新标签页，用 DevTools 的 Performance 面板录一次。
