# Homebase 测试

不需要安装任何 npm 依赖，只要 **Node 22+** 和本机的 **Chrome**（或用环境变量 `CHROME` 指定可执行文件）。

```bash
node tests/run.mjs          # 回归测试（HB-001），约 20 秒
node --test 'tests/unit/*.test.mjs'   # 单元测试（HB-002、003、005、008），不到 1 秒
node tests/bench.mjs        # 性能与断网基准（HB-007），约 5 分钟
node scripts/check.mjs      # 发布检查（HB-015）：Manifest、权限说明、翻译、敏感信息
node tests/install.mjs      # 真实安装和升级（HB-010）：在真实 Chrome 里装 zip，从旧版本原地升级，约 20 秒
```

GitHub Actions（`.github/workflows/ci.yml`）每次推送都会运行发布检查、单元测试、`run.mjs` 和打包，见 [docs/RELEASE.md](../docs/RELEASE.md)。性能基准不在 CI 里跑。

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

备份文件在 `extension/core/backup.js`（`HBBackup`），`unit/backup.test.mjs` 测生成、往返、旧格式兼容、拒绝的文件、图片和模板的校验、分享时去掉个人内容。规则见 [docs/BACKUP.md](../docs/BACKUP.md)。

同步在 `extension/core/sync.js`（`HBSync`），`unit/sync.test.mjs` 测分块往返、大小计算、配额判断、错误分类（包括 Chrome 158 实际的错误写法）、重试间隔。规则见 [docs/SYNC.md](../docs/SYNC.md)。

网络请求在 `extension/core/net.js`（`HBNet`），`unit/net.test.mjs` 测超时（连接和读取内容）、状态码、格式错误、失败分类。规则见 [docs/RELIABILITY.md](../docs/RELIABILITY.md)。

主题在 `extension/core/theme.js`（`HBTheme`），`unit/theme.test.mjs` 测内置主题能通过校验（HB-009 的官方主题都在、各不相同、都有说明）、只换视觉字段、换主题不残留上一个主题的设置、背景图片、当前主题判断、拒绝的文件、颜色不能注入 CSS、主题色等只收 #rrggbb、模块颜色的清除（深树不递归）、导出。规则见 [docs/THEMES.md](../docs/THEMES.md)。

## 保存、冲突和备份场景 `lib/scenarios.mjs`（HB-004、HB-005）

这些场景不用样本，直接开一个或几个标签页操作。同一个浏览器上下文里的标签页共用模拟的 `chrome.storage`，一个标签页写入后，其他标签页会收到 `onChanged`，和真实的扩展一样。关标签页用的是 `Target.closeTarget`，会触发 `pagehide`。

| 场景 | 内容 | 修复前的表现 |
|---|---|---|
| `save-close-fast` | 在便签里打字后马上关掉标签页（HB-004，以下到 sync- 都是 v2.2.2 的表现） | 打的字丢了 |
| `save-reload-fast` | 打字后马上刷新 | 打的字丢了 |
| `sync-close-fast` | 改完 1 秒内关掉标签页 | 改动没推送到同步，别的设备看不到 |
| `tabs-editing-conflict` | A 在编辑模式，B 改了便签，A 再保存；然后点提示里的「换成那一份」，再撤销 | B 的改动被悄悄覆盖 |
| `tabs-typing-conflict` | A 正在打字（还没保存）时 B 保存了别的改动 | A 打的字丢了 |
| `tabs-exit-editing` | A 在编辑模式什么都没改，B 改了便签，A 退出编辑 | A 一直显示旧内容，之后一保存就覆盖 B |
| `sync-unpushed-conflict` | 这里刚改完还没推送，另一台设备的新版本同步过来 | 这里的改动被悄悄覆盖，没有提示 |
| `sync-startup-conflict` | 打开时本地有没推送的改动、同步里有更新的版本；再刷新一次 | 本地的改动被悄悄丢掉 |
| `backup-roundtrip` | 导出完整备份，在全新的浏览器里导入（HB-005） | 头像没有备份（v2.2.3） |
| `backup-import-garbage` | 导入乱码、别的应用的文件、单个模块的文件、嵌套 5000 层的文件 | 别的应用的文件、单个模块的文件被当成备份导入（v2.2.3） |
| `backup-import-bad-parts` | 布局是好的，但背景图是远程地址、头像是 `javascript:`、模板有坏项 | 远程地址和坏模板被存下来，模板列表打不开（v2.2.3） |
| `backup-import-atomic` | 导入时写入存储失败 | 存储被改了一部分，页面和存储不一致，也没有提示（v2.2.3） |
| `backup-import-undo` | 导入后点「撤销导入」 | 没有撤销（v2.2.3） |
| `perm-without-history-topsites` | 没有 history、topSites 权限（HB-006）：全新安装和已有布局 | 正常 |
| `perm-rss-denied` | 新闻模块请求网站权限时用户拒绝 | 正常 |
| `perm-grant-optional` | 在搜索模块设置、「最常访问」模块里点「允许」，以及拒绝 | 新功能 |
| `sync-too-big` | 布局超过同步上限（HB-011）：不写同步、只提示一次、变小后恢复 | 没有提示，也看不到大小（v2.2.5） |
| `sync-retry` | 写入同步被限流一次 | 不重试（v2.2.5） |
| `sync-off` | 关掉同步后不写同步，重新打开时推送 | 正常 |
| `safe-bad-css` | 自定义 CSS 藏起整个页面（HB-012）：安全模式能看到、能停用 CSS 且不删内容 | 没有恢复入口（v2.2.6） |
| `safe-auto` | 连续两次启动没完成后自动进入安全模式；正常时计数清零 | 不会自动恢复（v2.2.6） |
| `safe-boot-error` | 启动时出了意外的错：显示原因和入口，不写存储 | 一片空白（v2.2.6） |
| `snapshot-restore` | 套用模板、恢复默认、刷新后找回布局和背景图，可以撤销 | 找不回（v2.2.6） |
| `net-error-retry` | 天气和新闻返回 500（HB-013）：看得懂的说明和「重试」，恢复后重试能显示 | 英文原始错误、没有重试（v2.2.7） |
| `net-hang` | 服务器一直不回应：超时后显示说明和重试；断网时打的词恢复后还能联想 | 一直「正在获取」，联想不恢复（v2.2.7） |
| `module-isolation` | 模块报错、一直不结束：其他模块照常，能重试，编辑时能删 | 整页卡住、删不掉（v2.2.7） |
| `a11y-names` | 能操作的元素都有可读名称（HB-014）：首页、侧栏、每种模块的设置、右键菜单 | 侧栏约 150 个没有名称（v2.2.8） |
| `a11y-contrast` | 三种配色模式下文字对比度达到 WCAG AA | 主题色白字 3.3、侧栏灰字 3.7（v2.2.8） |
| `a11y-keyboard` | 焦点框、结构树键盘操作、Esc、⌘/Ctrl+Z、/、输入法回车 | 没有焦点框、树不能用键盘、输入法回车会提交（v2.2.8） |
| `a11y-narrow-platform` | 375 / 600 px 不溢出；Windows 显示 Ctrl、Mac 显示 ⌘ | Windows 上写 ⌘（v2.2.8） |
| `tabs-write-during-boot` | 启动到一半时别的标签页保存了更新：采用它，之后保存不覆盖 | 忽略并覆盖（v2.2.8） |
| `theme-apply-undo` | 换主题只改视觉字段；模块树、自定义 CSS、标题等不变；存「换主题之前」；一次撤销完全换回（存储里也是） | 没有主题功能（v2.2.9） |
| `theme-module-colors` | 模块自己的颜色默认保留；勾选后才清除，和换主题是一次改动 | 没有主题功能（v2.2.9） |
| `theme-background-image` | 用着背景图片时默认保留；取消后换成主题背景，图片文件不删，撤销回来 | 没有主题功能（v2.2.9） |
| `theme-contrast` | 每个内置主题的对比度达到 WCAG AA（按真实页面背景算，渐变取最差的颜色），400 px 窄窗口不横向滚动，主题和配方的名字、说明有英文 | 写测试时发现：按下状态的按钮 2.83，浅强调色的深色主题 3.6，毛玻璃渐变上的次要文字 3.27（已改） |
| `theme-preview-matches` | 每个主题的预览图和套用后的页面一致：配色模式、毛玻璃、背景和 9 个 CSS 变量 | 没有预览图（v2.2.9） |
| `recipe-apply-undo` | 主页配方换主题和「主体」模块，顶栏不变；预览图的模块数和套用后一样；存以前的版本；一次撤销完全回来；套用后对比度达标 | 没有主页配方（v2.2.9） |
| `theme-library` | 存为我的主题不改布局、不重复存（包括内置主题）；我的主题卡片换上和撤销；导出的文件合格、不带 at；删除可撤销；刷新、另一个标签页、完整备份、旧备份、撤销导入都带着我的主题；侧栏对比度 | 没有主题库（v2.2.9） |
| `theme-import-preview` | 导入主题先整页预览：不改配置、存储和 boot 缓存；Esc、取消、改布局、退出编辑都回到原样；应用后能撤销并存进我的主题（不重复存）；列出不兼容的字段；备份、模块、更新版本、坏文件给出说明且不改任何东西；预览条对比度；校验说明都有英文 | 没有主题导入（v2.2.9） |
| `tree-lock` | 锁定的模块和锁定容器里的模块：结构树和画布上都不能拖；删除键、上移下移、包进容器、拆开、往里加、复制进去、删外层都被挡住并说明原因，提示里能解锁；放不进锁定的容器（没有落点），别的容器照常；内容照常能改；锁定和隐藏互不影响；能撤销；没锁时配置里没有 lock 字段；刷新后还在 | 没有锁定（v2.2.9） |
| `tree-search-fold` | 搜索只显示命中的行和外层（忽略折叠），高亮、计数、没结果有说明；回车选中并把画布滚到模块（在别的分页也切过去），闪一下；Esc 只清空搜索；折叠只记在本机、不改配置、刷新后保留；在画布上选中会展开外层；方向键、Home / End；每个内置主题下选中 / 隐藏 / 变淡的行对比度 | 没有搜索和折叠（v2.2.9）；选中行对比度不够（v2.2.9，已改） |
| `editor-tiers` | 每种模块和页面设置：收起时只有常用属性，展开后一项不少，aria-expanded 跟着变，收起时提示改过几项且改过的值生效，展开状态刷新后保留 | 没有分层（v2.2.9）；写测试时发现展开后高级「内容」项没画出来（已改） |

`tests/harness/a11y.js` 提供 `__hbA11y`：`unnamed`、`noAlt`、`focusRing`、`lowContrast`、`overflowX`。模拟环境的 `SEED.platform` 模拟别的系统，`SEED.writeDuringBoot` 在启动途中像别的标签页一样写入布局。

网络模式（`openHomebase(..., { network })`，测试中途可以改 `page.network`）：`online`、`offline`、`error`（500）、`hang`（不回应）、`{ delay: ms }`。

`openHomebase(..., { path: 'index.html?safe' })` 打开安全模式；模拟环境的 `SEED.ls` 预先放页面自己的 localStorage 值，`SEED.failStartup` 让启动时第一次读取出错。

模拟环境的 `SEED.without: ['history', 'topSites']` 会去掉对应的 API（和真实 Chrome 没授予时一样），`SEED.deny: true` 让权限请求被拒绝。

v2.2.3 之后的规则：

- 关标签页、刷新、切到别的标签页时，马上保存没保存的改动，并推送等待中的同步。
- 最后保存的那一份生效，另一份存进本地的 `layoutConflicts`（最多 10 份），并提示「已存为副本」，可以一键换过去。换过去时，原来这一份也存成副本，也可以撤销。
- 正在编辑、或者有没保存的改动时，不采用别处的更新，先记下来：这里再保存时，那一份存成副本；什么都没改就退出编辑时，再采用那一份。
- `syncPushedAt` 记录最后一次推送到同步的时间。同步来了更新的版本、这里又有还没推送的改动时，采用同步的版本，这里的存成副本并提示「换回我的」。

已知限制：两个标签页在几毫秒内同时保存（还没收到对方的 `onChanged`）时，仍可能检测不到冲突；测试里的存储是同步写入的，关页时的写入在真实 Chrome 里是否一定完成，还要手动确认。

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
