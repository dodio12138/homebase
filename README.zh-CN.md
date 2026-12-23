<p align="center"><img src="extension/icons/icon128.png" width="88" alt=""></p>

<h1 align="center">Homebase</h1>

<p align="center">可以「所见即所得」编辑的 Chrome 新标签页。<br>模块随意拖动，颜色随意改，工具栏一键把网页加到主页。</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/homebase/cepimdbjbggondjgkhmompjeaibhddfe"><img src="https://img.shields.io/chrome-web-store/v/cepimdbjbggondjgkhmompjeaibhddfe?label=Chrome%20Web%20Store" alt="Chrome 应用商店版本"></a>
  <a href="https://github.com/dodio12138/homebase/actions/workflows/ci.yml"><img src="https://github.com/dodio12138/homebase/actions/workflows/ci.yml/badge.svg" alt="CI 状态"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT 许可证"></a>
</p>

<p align="center"><a href="README.md">English</a> · 简体中文</p>

![正在编辑 Homebase 主页：左边是页面，右边是模块结构树](store/screenshots/zh-edit.png)

多数新标签页只能换壁纸、加几个小组件。Homebase 让你自己搭整个页面：上面的每样东西都是模块，可以移动、嵌套、改样式或删掉，边改边看到结果。不用注册账号，没有广告，也不做统计。

## 安装

**[从 Chrome 应用商店安装](https://chromewebstore.google.com/detail/homebase/cepimdbjbggondjgkhmompjeaibhddfe)**，然后打开一个新标签页。第一次打开有三步引导，帮你选一个起始布局，可以跳过。

<details>
<summary>从源码安装</summary>

1. 克隆这个仓库。
2. 打开 `chrome://extensions`，打开「开发者模式」。
3. 点「加载已解压的扩展程序」，选择 `extension/` 文件夹。
4. 打开一个新标签页。

不需要构建。想把另一处的设置带过来：先导出（编辑 → 更多 → 导出），把文件存成 `extension/import.local.json`，再加载文件夹，第一次打开时会自动导入。`*.local.json` 不会进 git，也不会打进商店的包。

</details>

Homebase 在 Chrome 上开发和测试。Edge 上还没有测过，Firefox 上暂时不能用，见[研究记录](docs/BROWSERS.md)。

## 开始使用

- **编辑页面**：点右下角的铅笔。可以拖动模块、添加新模块，在面板里改尺寸、间距和颜色。按 ⌘Z / Ctrl+Z 撤销。
- **添加网站**：打开那个网页，点工具栏上的 Homebase 图标。
- **快速查找**：在主页上按 ⌘K / Ctrl+K。
- **页面出问题时**：从工具栏弹窗打开安全模式，或者在「编辑 → 更多」里恢复以前的版本。

## 功能

**布局和编辑**

- 容器可以把模块横排、竖排或按网格排列，也能互相嵌套；分页里可以放好几页模块。
- 在结构树里搜索、排序、锁定、隐藏模块，鼠标和键盘都能操作。
- 选中几个模块，可以一起编组、对齐、改尺寸或删除，一步就能撤销；还可以把一个模块的样子复制给别的模块。

**模块**

- *日常*：时钟、搜索框、天气、日历、世界时钟、倒计时、新闻（RSS / Atom）、名言、文字。
- *链接*：网站图标、书签栏、书签文件夹、书签卡片，以及一次打开几个网页的入口组。
- *工作*：便签、待办、今日专注、[项目卡、专注计时、阅读台](docs/DESK.md)、[习惯追踪](docs/HABIT.md)、[保存的会话和稍后读](docs/SHELF.md)。
- *自己做*：用 JSON 写的[自定义卡片](docs/WIDGETS.md)，或者读取公开 JSON、文字、日程（ICS）地址的[数据卡](docs/DATA_CARDS.md)。两种都不运行代码。

**外观**

- 7 个主题、4 套主页配方，离线就能用。换[主题](docs/THEMES.md)不影响模块和内容。
- 颜色、字体、圆角、背景可以整页改，颜色也可以按模块单独改；可以日夜自动换主题，也能写自定义 CSS。

**日常使用**

- [工作空间](docs/WORKSPACES.md)：工作、学习、生活各用一套主页，手动切换或按时间自动切换。
- [命令面板](docs/COMMAND_PALETTE.md)：搜链接、书签、工作空间和命令。
- [隐私模式](docs/PRIVACY_MODE.md)：给别人看屏幕时，把私人内容藏起来。
- 可以跟随 Chrome 账号[同步](docs/SYNC.md)，可以导出 JSON [备份](docs/BACKUP.md)，自动保留最近 10 份布局。
- 界面有英文和简体中文。

| 主题 | 命令面板 |
| --- | --- |
| ![7 个内置主题](store/screenshots/zh-theme.png) | ![命令面板列出链接和命令](store/screenshots/zh-palette.png) |

## 隐私和权限

Homebase 没有服务器。布局由 Chrome 存在你的电脑上；同步开着时，也会存进你自己的 Chrome 账号。有些功能在使用时会联网：天气会把你填的城市发给 Open-Meteo，搜索联想会把你打的字发给搜索引擎。每一种情况都写在[隐私政策](PRIVACY.md#隐私政策)里。

| 权限 | 用途 |
| --- | --- |
| `bookmarks` | 显示书签；你在主页上改书签时，保存修改 |
| `favicon` | 从 Chrome 的本地缓存读网站图标 |
| `storage`、`unlimitedStorage` | 保存布局、设置和背景 |
| `activeTab` | 点工具栏图标时，读当前网页的标题和网址 |
| Google、Bing、百度、DuckDuckGo 的联想接口 | 打字时给出搜索联想 |

下面这些是可选的，用到对应功能时才会问你：

| 可选权限 | 用途 |
| --- | --- |
| `history` | 在搜索框里显示最近访问的网页和搜过的内容、按最常访问排序、补缺少的图标 |
| `topSites` | 把最常访问的网站显示成快捷方式 |
| `tabs` | 把这个窗口里打开的网页存成会话 |
| 你指定的网站 | 读取新闻源或数据卡的地址，每次只申请那个网站 |

拒绝之后会怎样，见 [docs/PERMISSIONS.md](docs/PERMISSIONS.md)。

## 开发

只用 HTML、CSS 和 JavaScript，不需要安装任何依赖。跑测试需要 Node 22 或更新的版本，以及本机的 Chrome。

```bash
node scripts/check.mjs                 # 检查 Manifest、权限说明、翻译和敏感信息
node --test 'tests/unit/*.test.mjs'    # 单元测试
node tests/run.mjs                     # 无头 Chrome 场景测试
./scripts/package.sh                   # 打包并检查 dist/homebase-<版本>.zip
```

```
extension/   扩展本体，在 Chrome 里加载这个文件夹
  core/      有单元测试的逻辑模块
  catalog/   内置主题和配方
scripts/     打包和发布检查
tests/       单元、场景、安装和性能测试
store/       Chrome 应用商店的文案和截图
docs/        设计说明和文件格式
```

可以先看这几篇：[测试](tests/README.md)、[模块](docs/MODULES.md)、[主题和模板文件](docs/TEMPLATES.md)、[发布](docs/RELEASE.md)、[已知问题](docs/KNOWN_ISSUES.md)。

## 参与贡献

有问题、发现 bug 或者有想法，欢迎到 [Issues](https://github.com/dodio12138/homebase/issues) 里说，中英文都可以。报 bug 时请写上 Chrome 版本、Homebase 版本和复现步骤。不要附上完整的设置导出文件，里面有你的便签和链接；请用「分享布局」。

提交 PR 时：

- 改动比较大的，先开一个 issue 商量。
- 先跑一遍上面的前三条命令，CI 也会在每个 PR 上运行它们。
- 新增的界面文字要在 `extension/i18n-en.js` 里补上英文，否则检查不通过。
- 想添加一种语言，可以从 `extension/i18n-en.js` 开始，它把每条中文对应到译文。

提交贡献即表示你同意以本项目的 MIT 许可证发布它。

## 致谢

- 天气数据来自 [Open-Meteo](https://open-meteo.com/)，以 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可提供。它的免费接口只能用于非商业用途。
- 撤销和重做图标参照了 [Lucide](https://lucide.dev/)（[ISC 许可证](https://github.com/lucide-icons/lucide/blob/main/LICENSE)）。

Homebase 里出现的产品名称和标志属于各自的所有者。Homebase 与 Google 没有关联，也未获其认可。

## 许可证

[MIT](LICENSE) © 2026 Homebase contributors

你可以使用、修改和再分发这些代码，包括用于商业用途，只要保留版权声明和许可声明。软件按原样提供，不作任何担保。MIT 许可证只覆盖本仓库的代码，不包括「致谢」里列出的第三方数据、名称和标志。
