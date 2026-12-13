# 发布检查、CI 和商店材料（HB-015、HB-010）

最后核对：2026-12-12，v2.2.9。发布步骤见 [store/listing.md](../store/listing.md) 末尾的 Release checklist，已知问题见 [KNOWN_ISSUES.md](KNOWN_ISSUES.md)。

## 三个入口

| 命令 | 做什么 | 用时 |
|---|---|---|
| `node scripts/check.mjs` | 检查源码：Manifest、引用的文件、语法、翻译、权限说明、敏感信息 | 不到 1 秒 |
| `./scripts/package.sh` | 打包成 `dist/homebase-<版本>.zip`，然后用 `check.mjs --zip` 检查包的内容 | 1 秒 |
| `node tests/install.mjs [zip]` | 在真实的 Chrome 里安装 zip，并从 1.0.0、2.1.0、2.2.4 原地升级（HB-010，见下文） | 约 20 秒 |
| `node store/shots.mjs` | 重新拍商店截图（中英各 5 张，1280×800：dash、edit、tabs、palette、theme；`SCENES=dash,tabs` 只拍其中几张）、商店图标和两张宣传图块（440×280 必填、1400×560 可选，24 位 PNG 没有透明层） | 约 1 分钟 |
| `.github/workflows/ci.yml` | 每次推送到 main 和每个拉取请求都会运行：发布检查 → 单元测试 → 场景测试（无头 Chrome）→ 打包 → 真实安装和升级，zip 作为构建产物保留 14 天 | 约 4 分钟 |

都不需要安装 npm 依赖，只要 Node 22 及以上。CI 用 Node 24 和 Ubuntu 24.04 自带的 Chrome。

## 检查了什么

**Manifest**
- `manifest_version` 是 3；版本号符合 Chrome 的格式（1 到 4 段 0–65535 的数字，不能有前导 0）。
- 引用的文件都存在：图标、弹出窗口、新标签页。
- 图标的实际像素尺寸和声明的一致。
- 每种语言都有 `__MSG_x__` 用到的文字；名称不超过 75 个字符，简介不超过 132 个字符（商店的上限）。
- `content_security_policy` 没有放宽脚本来源。
- **每个权限和主机权限都在 [PERMISSIONS.md](PERMISSIONS.md) 里有说明**（用反引号写出名称或主机）。以后加权限却没写说明，CI 会失败。

**代码**
- 页面引用的脚本和样式文件都存在，没有远程脚本，没有内联脚本。
- 每个 JS 文件都能解析；没有 `eval`、`new Function`、`importScripts` 或远程 `import()`。
- `app.js`、`popup.js` 里 `i18n('…')` 用到的文字，以及 HTML 里的中文 `title` / `placeholder` / `aria-label`，在 `i18n-en.js` 里都有英文。

**敏感信息（仓库里每个跟踪的文件）**
- 私钥、AWS / GitHub / Google / OpenAI / Anthropic / Slack 的密钥和令牌、带密码的网址。
- 电子邮件地址（`example.com` 这类示例域名除外）。
- 本机用户目录，比如 `/Users/某人/`。
- 不该提交的文件：`.env`、`*.pem`、`*.crx`、`*.zip`、`*.local.json`。

**私有导入文件**：本机有 `extension/import.local.json` 时，检查它里面带路径的网址有没有出现在发布的代码里，防止把个人书签写进代码。CI 上没有这个文件，跳过。

**商店材料**（HB-010）
- `store/listing.md` 里的两句简介和 `_locales/*/messages.json` 的 `extDesc` 逐字一致（商店显示的就是 `extDesc`）。
- 每个权限在 listing 的「权限理由」里都有说明。
- `PRIVACY.md` 有英文和中文两版。
- 截图是 1280×800 或 640×400，中英文都有，每种语言不超过 5 张；商店图标 `store/icon-128.png` 是 128×128。

**官方模板目录**（HB-038）
- `extension/catalog/` 和 `node scripts/build-catalog.mjs` 生成的结果完全一致，没有多余的文件，只有 JSON。

**打好的包**（`--zip`）
- 根目录有 `manifest.json`，版本号和源码一致。
- 只包含仓库里跟踪的 `extension/` 文件，一个不少。
- 没有私有配置、点文件、私钥、测试、文档、脚本，也没有不认识的文件类型。
- 包里的文字文件再做一遍敏感信息检查。

## 打包方式的变化

以前 `package.sh` 把 `extension/` 整个打包，再用规则排除 `*.local.json` 和点文件：私有文件换个名字就会被打进去。现在**只打包 git 跟踪的文件**，没提交的新文件不会进包（`check.mjs` 会提示）。

## 验证

- 当前代码：`check.mjs` 和 `package.sh` 都通过；包里 21 个文件，129 KB。
- 在仓库的临时副本里逐个制造 17 种问题，每一种都让检查失败（退出码 1），并指出是哪个文件、什么问题：
  - 版本号格式、未说明的权限、图标缺失、图标尺寸不符、简介过长；
  - 远程脚本、语法错误、`eval`、缺英文翻译；
  - 仓库里的 GitHub 令牌、电子邮件地址、本机路径、私钥文件；
  - 个人书签的网址写进了代码；
  - 包里有私有配置、包里有测试文件、包里缺文件。
- 正常的包、没改动的代码、`extension/` 里有没提交的新文件，都通过（最后一种只给提示）。
- **场景测试和时区无关**：在 UTC 和美国太平洋时间下，用英文系统语言跑完整回归，都是 55/55，单元测试 76/76。所以 CI 不需要固定时区。

## 真实安装和升级（HB-010，`tests/install.mjs`）

每个用例用一个全新的临时 Chrome 配置（不碰你自己的 Chrome），用 `--enable-unsafe-extension-debugging` 和 `Extensions.loadUnpacked` 安装，外部网络全部屏蔽。

| 用例 | 检查 |
|---|---|
| `fresh` | 新标签页被替换成 Homebase；页面、工具栏弹窗打开都没有报错；权限只有 Manifest 里的 5 个必需权限（加上 Chrome 自己加的 `newTabPageOverride`）；界面语言跟随浏览器；还没改动时不写存储 |
| `from-1.0.0` / `from-2.1.0` / `from-2.2.4` | 先装旧版本（从 git 历史里取），在旧版本里改主题色、加一个便签；把文件换成新版本再加载同一个目录（Chrome 当作升级，扩展 ID 不变）。检查：页面没有报错、便签和主题色都在、存储换成了新格式、有一份「以前的版本」、旧版本授予过的 history / topSites 权限还在、工具栏弹窗正常 |

结果：4 个用例连续两次全部通过。故意打一个 `app.js` 有语法错误的包，4 个用例全部失败，并报出「新标签页 10 秒内没有显示出模块」「便签不见了」等具体问题。

第一次在 CI 里运行（提交 `9439713`）：`fresh` 的「界面语言跟随浏览器」失败。原因是 Linux 上的 Chrome 按 `LANGUAGE` 环境变量决定语言，不看 `--lang`，所以那里浏览器是英文、测试却要求 zh-CN。测试改成和浏览器实际的 `navigator.language` 比较，并在启动 Chrome 时设置 `LANGUAGE`；本机用中文和英文两种浏览器语言都通过。扩展本身没有问题。

写测试时确认的两个行为（不是问题，记在 [KNOWN_ISSUES.md](KNOWN_ISSUES.md)）：全新安装第一次打开时不写存储；从 1.0.0 升级后约 1 秒才把新格式写回存储。

## 商店截图（HB-010，`store/shots.mjs`）

- 旧截图是 v2.1.0 时拍的，之后配色改过（HB-014 加深了主题色上的白字底色、灰字），已经和现在的界面不一致。
- 新脚本用测试环境打开真实的 `extension/index.html`，书签、待办、新闻都是脚本里写死的示例数据，不读取本机书签和 `import.local.json`。
- 网站图标：真实的 Chrome 从自己的图标缓存读；脚本事先从 Google 的图标服务下载好（只发送 github.com 这类公开网站的域名），页面请求时直接回复。
- 商店图标：扩展的 `icon128.png` 图案几乎铺满（4–123 px），商店要求 96×96 的图案加四周 16 px 透明，所以另外生成 `store/icon-128.png`；扩展本身的图标不变。16、32、48、128 px 在浅色和深色背景上都看过，16 px 也能认出四个方块。

## 第一次 CI 运行发现的问题

第一次运行（提交 `42529b6`）：发布检查、单元测试、Linux 上的 Chrome 沙箱和中文字体都正常；场景测试 53 个通过，2 个失败（`deep-overflow-5000`、`backup-import-garbage`），都是「Maximum call stack size exceeded」。

- **原因在测试工具，不在扩展。** 测试工具在 Node 里用 `JSON.stringify` 序列化 5000 层嵌套的测试数据。Node 24 及更早版本的 `JSON.stringify` 是递归实现，会栈溢出；本机的 Node 25 换成了不递归的实现，所以本机一直没出现。扩展运行在 Chrome 158 里，不受影响。
- **复现**：本机用 `node --no-json-stringify-fast-path`（关掉新实现，相当于 Node 24）运行，这两个测试同样失败。
- **修复**：新增 `tests/lib/json.mjs` 的 `toJson`，输出和 `JSON.stringify` 完全一样，但不递归。测试工具序列化初始数据、比较存储、生成导入文件的三处都改用它；单元测试 `tests/unit/json.test.mjs` 对比所有测试样本，并测 20000 层嵌套。
- **验证**：在旧实现下，完整回归 55/55、单元测试全部通过。CI 继续用 Node 24（长期支持版），「Node 22 及以上」的要求因此成立。

## 没有覆盖的

- Linux 上只在 GitHub 的 CI 里跑过，本机没有 Linux 环境（Docker 没有运行）。
- 性能基准（`bench.mjs`）不在 CI 里跑：共享的 CI 机器上时间波动太大，结果没有参考意义。
- 敏感信息检查靠规则匹配，只能发现常见格式的密钥和地址，不能代替提交前自己看一遍。
- 没有自动发布到 Chrome 应用商店；上传 zip、填写商店表单需要开发者账号，手动进行。
