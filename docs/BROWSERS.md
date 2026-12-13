# Edge / Firefox 兼容和侧栏研究（HB-053）

这是一份**研究记录**，没有改代码，也没有在 Edge 或 Firefox 上实际装过（这台电脑上两个都没装）。下面「需要实测」的地方，要在真的浏览器里装一次才能确定。资料查于 2026-12-14。

## 结论

| | Edge | Firefox |
|---|---|---|
| 能不能直接用 | 很可能可以：Edge 用的是 Chromium，用到的 API 都在 | 不能直接用：要一个单独的 Firefox 版本（manifest 和少量代码不同） |
| 要改的 | 基本不用改；商店材料要按 Edge 的格式准备 | manifest 加 `browser_specific_settings` 和 `data_collection_permissions`；网站图标换一种取法；联想的网站权限要请用户允许 |
| 上架 | Microsoft Partner Center 注册（免费），上传同一个 zip | addons.mozilla.org 注册（免费），上传 Firefox 版本；新扩展必须声明收集哪些数据 |
| 估计工作量 | 小：主要是实测和上架 | 中：打包脚本出两个版本、改几处、全部场景在 Firefox 上再跑一遍 |

建议顺序：先 Edge（成本低，用户多），Firefox 等 Edge 稳定以后再做。两边都需要你注册开发者账号、在真的浏览器里试，所以这一项先停在研究。

## 用到的扩展 API（从代码里数的）

| API | 用在哪 | Edge | Firefox |
|---|---|---|---|
| `chrome_url_overrides.newtab` | 新标签页 | 支持 | 支持。几个扩展都改新标签页时，最后装或启用的那个生效 |
| `storage.local` / `storage.sync` / `onChanged` / `unlimitedStorage` | 所有数据、同步 | 支持 | 支持（同步走 Firefox 账号）；配额需要实测 |
| `bookmarks` | 书签模块、书签栏 | 支持 | 支持 |
| `favicon` 权限和 `_favicon/` 网址 | 网站图标（`app.js` 的 `fav()`、工具栏弹窗） | 支持（Chromium） | **没有**。要换成「网站自己的 /favicon.ico」或「Google」两种来源（设置里已经有），Firefox 版本里把 `favicon` 权限去掉 |
| `history`、`topSites`、`tabs`（可选权限） | 最近访问、最常访问、继续工作 | 支持 | 支持 |
| `permissions.request` / `contains` | 新闻、数据卡、可选权限 | 支持 | 支持，同样要在点按钮时请求 |
| `optional_host_permissions` | 新闻、数据卡读网址 | 支持 | 支持 |
| `host_permissions`（四个搜索联想网站） | 搜索联想 | 安装时给 | **MV3 里都算可选**：Firefox 127 起安装时会列出来，但用户可以不给、以后也能关掉。没给时联想要像新闻源一样请用户允许，不能当成一定有 |
| `tabs.create` / `tabs.query` / `windows.create` | 打开网页、保存会话、在新窗口打开 | 支持 | 支持（桌面版） |
| `runtime.getURL` / `getManifest` | 读内置的模板目录、版本号 | 支持 | 支持 |
| `action` 弹窗 | 加入稍后读 | 支持 | 支持 |

写法：代码都用 `chrome.*` 和 Promise。Firefox 的 `chrome` 命名空间在 MV3 里也返回 Promise（Firefox 106 起），所以不需要换成 `browser.*`，也不需要 polyfill。

## Firefox 还要注意的

- **manifest**：要加 `browser_specific_settings.gecko.id`（扩展的固定 id）。
- **数据收集声明**：2025 年 11 月 3 日起，新上架的 Firefox 扩展必须在 manifest 的 `data_collection_permissions` 里写明收集或发出哪些个人数据，写错或没写不能签名。Homebase 不收集数据，但搜索联想会把打的字发给联想服务、天气会把城市发给 Open-Meteo（都是用户用这个功能时才发）。这算不算要声明、选哪几项，**需要你决定**，最好对照 AMO 的说明再定。
- **新标签页的焦点**：Firefox 打开扩展的新标签页时，焦点可能停在地址栏而不是页面里的搜索框（Chrome 也有类似限制）。**需要实测**。
- **测试**：现在的测试用 Chrome 的 CDP 驱动。Firefox 版本至少要手动把主要功能走一遍；要自动化得换成 WebDriver BiDi，工作量不小。
- **打包**：`scripts/package.sh` 要能出两个 zip（Chrome / Edge 一个，Firefox 一个），Firefox 的 manifest 在打包时生成，不在仓库里放两份。

## Edge 还要注意的

- **商店规则**：Edge Add-ons 的开发者政策要求，改主页或新标签页这类浏览器设置必须经过用户同意。Homebase 只是用 `chrome_url_overrides`，浏览器自己会问用户要不要保留，应该没问题；上架说明里写清楚「会替换新标签页」。
- **公司电脑**：管理员用组策略设了新标签页时，扩展可能换不掉。这是论坛里用户的说法，不是官方文档，**需要实测**。
- **`_favicon/`**：Edge 是 Chromium，应该能用，**需要实测**一次。

## 侧栏（Companion）

想法是把「继续工作」或阅读台放到浏览器侧栏里，随时能看。Chrome 有 `sidePanel` API（要新的 `sidePanel` 权限），Firefox 用 `sidebar_action`，Edge 的侧栏支持情况**需要实测**。这会加权限、改商店描述，也要决定放哪些模块，属于新功能，建议以后作为单独的一项来做，不在这次范围里。

## 资料

- MDN：[host_permissions](https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions)、[optional_host_permissions](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/optional_host_permissions)、[chrome_url_overrides](https://developer.mozilla.org/Add-ons/WebExtensions/manifest.json/chrome_url_overrides)、[Chrome incompatibilities](https://developer.mozilla.org/en-US/Add-ons/WebExtensions/Chrome_incompatibilities)、[Build a cross-browser extension](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Build_a_cross_browser_extension)
- Mozilla：[Opt-in permissions for MV3 extensions](https://discourse.mozilla.org/t/opt-in-permissions-for-mv3-extensions/121496)、[chrome 命名空间支持 Promise（bug 1711570）](https://bugzilla.mozilla.org/show_bug.cgi?id=1711570)、[新扩展的数据收集声明](https://blog.mozilla.org/addons/2025/10/23/data-collection-consent-changes-for-new-firefox-extensions/)、[favicon 缓存 API（bug 1315616，还没做）](https://bugzilla.mozilla.org/show_bug.cgi?id=1315616)
- Chrome：[Fetching favicons](https://developer.chrome.com/docs/extensions/how-to/ui/favicons)、[Override Chrome pages](https://developer.chrome.com/docs/extensions/develop/ui/override-chrome-pages)
- Microsoft：[Edge Add-ons 开发者政策](https://learn.microsoft.com/legal/microsoft-edge/extensions/developer-policies)、[NewTabPageLocation 组策略](https://learn.microsoft.com/en-my/deployEdge/microsoft-edge-policies/newtabpagelocation)
