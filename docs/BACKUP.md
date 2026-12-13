# 备份、导入与分享（HB-005）

代码在 `extension/core/backup.js`（页面里是 `HBBackup`），测试见 `tests/unit/backup.test.mjs` 和 `tests/lib/scenarios.mjs` 里的 `backup-*` 场景。

## 备份文件里有什么

「更多 › 导出配置」生成 `homebase-backup-日期.json`。

| 包含 | 说明 |
|---|---|
| `page`、`root` | 布局、配色、自定义 CSS，以及便签、待办、今日焦点等模块里的内容；快捷方式的标签、描述、图标、颜色（HB-030，导入时清理，见 [SHORTCUTS.md](SHORTCUTS.md)） |
| `bgImage` | 背景图（只存在本地，不同步，所以要靠备份） |
| `avatarImage` | 自定义头像（同上；v2.2.4 之前的备份里没有） |
| `myTpl` | 我的模板 |
| `spaces` | 工作空间索引和其他空间的布局（HB-024，见 [WORKSPACES.md](WORKSPACES.md)）；`page`、`root` 是当前空间。也带按时间切换的规则 `auto`（HB-032）。导入旧备份（没有这一项）时其他空间不变 |
| `shelf` | 继续工作：保存的会话和稍后读（HB-033，见 [SHELF.md](SHELF.md)）。导入时重新校验，坏的去掉并计入「有 N 处数据读不懂」；旧备份没有这一项时不动，「撤销导入」换回原来的 |
| `myThemes` | 我的主题（HB-016；导入时每一项重新校验，坏的丢掉并计入「有 N 处数据读不懂」；旧备份没有这一项时，我的主题不变） |
| `app`、`kind`、`backup`、`v`、`appVersion`、`exportedAt` | 文件格式和来源 |

| 不包含 | 原因 |
|---|---|
| `searchHist`、`searchHidden`、`palRecent`（命令面板的最近使用，HB-028） | 搜索记录、打开过的网址是隐私数据，备份文件容易被转发 |
| `iconStore`、`wxCache`、`rssCache` | 缓存，会自动重新获取 |
| `layoutBroken`、`layoutBackup`、`layoutConflicts`、`importBackup`、`layoutV4Backup`、`spacesBroken` | 这台电脑上的恢复数据 |
| `syncPushedAt`、`popupTarget`（工具栏弹窗上次加到哪里，HB-029），localStorage 里的 `boot`、`hbTabs`、`hbLang`、`hbAdvOpen`、`hbTreeFold`、`hbSideMin` | 这台电脑的状态（分页停在哪页、高级设置是否展开、结构树折叠了哪些、编辑面板是否收起）；界面语言已经在 `page.lang` 里 |

文件仍是平铺的 `{ app, v: 4, page, root, ... }`，和以前的格式兼容：旧版本的 Homebase 也能导入新文件（会忽略头像），新版本也能导入旧文件、没写 `app` 的文件和 v2 的 `blocks` 格式。

## 导入

1. **先完整校验，不改任何东西。**
   - 不是对象、别的应用的文件、单个模块的文件、没有布局、来自更新版本的备份：直接拒绝，提示原因。
   - 布局用和启动时同一套校验（`toV4` + `core/schema.js`）。读不了（比如嵌套太深）就拒绝。
   - 图片只接受 base64 编码的 `data:image/…`，不超过约 11 MB。远程地址、`javascript:`、带引号或括号的（可能改写 CSS），一律不导入，保留当前的。
   - 模板去掉坏项（没有 `node`、`node.type` 不是字符串的），最多 200 个。
   - 文件里没写的图片和模板，保留当前的；写了空字符串才是清空。
2. **一次写入。** 布局、背景图、头像、模板、工作空间，以及导入前的备份 `importBackup`，用一次 `chrome.storage.local.set` 写入：要么全部成功，要么什么都不变。写入成功后，才换掉页面上的配置。
3. **可以撤销。** 导入成功后，提示里有「撤销导入」，把布局、图片、模板都换回导入前的。只撤销布局的话，也可以用普通的撤销。
4. 有数据读不懂、被改成默认值或跳过时，提示里会说有几处。

扩展文件夹里的 `import.local.json`（第一次打开时自动导入）走同样的图片和模板校验。

## 分享时去掉的内容

以后分享布局、模板时（v2.6 的模板 / Recipe 分享），用 `HBBackup.shareable()` 生成，只留结构、样式和不含隐私的设置：

| 模块 | 去掉的字段 |
|---|---|
| 便签 `note` | `text` |
| 待办 `todo` | `items` |
| 今日焦点 `focus` | `focus` |
| 日程 `calendar` | `events` |
| 倒数 `countdown` | `title`、`date` |
| 天气 `weather` | `city` |
| 头像 `avatar` | `avatarUrl`、`letter`、`href` |
| 网站 `shortcuts` | `links`、`folder`、`groups`（入口组） |
| 书签卡片 `bmcards` | `folders` |
| 书签文件夹 `folders` | `exclude` |
| 搜索 `search` | `custom`（自定义搜索引擎地址） |
| 语录 `quote` | `custom` |
| 新闻 `rss` | `feeds` |
| 页面 | `title`（标签页标题，可能是名字） |

去掉的字段换成模块的默认值（调用方传入），没有默认值就删掉。分享的内容也不包含背景图、头像和模板。

另见 [RECOVERY.md](RECOVERY.md)：安全模式，以及自动保存的「以前的版本」（打开时、套用模板 / 恢复默认 / 导入之前）。
