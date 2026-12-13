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

1. **先完整校验，不改任何东西。**（HB-036 起，这一步是 `prepareImport`：只算出导入后的样子，失败就直接说原因）
   - 不是对象、别的应用的文件、单个模块的文件、没有布局、来自更新版本的备份：直接拒绝，提示原因。
   - 布局用和启动时同一套校验（`toV4` + `core/schema.js`）。读不了（比如嵌套太深）就拒绝。
   - 图片只接受 base64 编码的 `data:image/…`，不超过约 11 MB。远程地址、`javascript:`、带引号或括号的（可能改写 CSS），一律不导入，保留当前的。
   - 模板去掉坏项（没有 `node`、`node.type` 不是字符串的），最多 200 个。
   - 文件里没写的图片和模板，保留当前的；写了空字符串才是清空。
2. **先看改动（HB-036）。** 校验通过后先弹出「导入配置」，列出导入后会变什么（`HBBackup.importDiff`），按「导入」才写入，取消什么都不变：
   - 这个空间的模块：几个 → 几个，新增和去掉了哪些类型；
   - **红字**：现在有、导入后不再有的个人内容（自己写的内容、网站和书签、城市、头像、订阅地址，按 [分享布局](#完整备份和分享布局hb-035) 的类别数）；会被换掉的工作空间；会去掉的图片；变少的我的模板 / 我的主题；
   - 外观变了哪些（明暗、强调色、字体、圆角、背景、自定义 CSS…）、标签页标题、会加上的工作空间、背景图和头像（加上 / 换掉 / 去掉）、继续工作的条数；
   - 文件和现在一样时只说「导入不会改变什么」；
   - 布局模板和带布局的备份，下面还有模板检查要说的（不认识的模块、权限、CSS 加载的网站，见 TEMPLATES.md；自己的备份只说不认识的模块）。
   焦点在「导入」上。预览开着的时候页面又改了也没关系：写入前会重新取一次导入前的样子。
3. **一次写入。** 布局、背景图、头像、模板、工作空间，以及导入前的备份 `importBackup`，用一次 `chrome.storage.local.set` 写入：要么全部成功，要么什么都不变。写入成功后，才换掉页面上的配置。
4. **可以撤销，也能恢复（HB-036）。** 导入成功后，提示里有「撤销导入」；「更多 › 备份与迁移」里一直有「撤销上次导入 · 时间」（存在 `importUndoMeta`，刷新、重开都在），把布局、图片、模板、主题、空间、继续工作都换回导入前的。撤销时把当时的样子存起来，按钮变成「恢复刚才撤销的导入」，再点就换回导入后的，可以来回切换。导入前的样子也在「以前的版本」里。只撤销布局的话，也可以用普通的撤销。
5. 有数据读不懂、被改成默认值或跳过时，提示里会说有几处。

扩展文件夹里的 `import.local.json`（第一次打开时自动导入）走同样的图片和模板校验。

## 完整备份和分享布局（HB-035）

两种导出，都在「编辑 › 更多 › 备份与迁移」里（命令面板也有）：

| | 导出配置（完整备份） | 分享布局… |
|---|---|---|
| 给谁 | 自己：换电脑、留底 | 别人：发出去让人套用 |
| 内容 | 上面表里的全部，含个人内容、图片、我的模板、我的主题、所有空间、继续工作 | 当前空间的布局和外观，**默认去掉所有个人内容** |
| 文件 | `homebase-backup-日期.json`（`kind: "backup"`） | `homebase-layout-名字.json`，布局模板（`kind: "layout"`，见 [TEMPLATES.md](TEMPLATES.md)） |
| 导出前 | 直接下载 | 先预览：列出会去掉的（按类别、带模块个数）和会留下的，可以起名字、写作者 |

分享布局用 `HBBackup.shareLayout()` 生成，按类别去掉字段，换成模块的默认值（没有默认值就删掉），并数出每类去掉了几个模块的内容（和默认值一样的不算）：

| 类别 | 模块和字段 |
|---|---|
| 自己写的内容 | 便签 `note.text`、待办 `todo.items`、今日焦点 `focus.focus`、日程 `calendar.events`、倒数 `countdown.title / date`、文字 `text.text`、语录 `quote.custom` |
| 网站和书签 | 网站 `shortcuts.links / folder / groups`、书签卡片 `bmcards.folders`、书签文件夹 `folders.exclude`、链接 `link.url / text`、头像链接 `avatar.href`、自定义搜索 `search.custom` |
| 城市 | 天气 `weather.city` |
| 头像 | `avatar.avatarUrl / letter` |
| 订阅地址 | 新闻 `rss.feeds`（可能带私人 token） |
| 页面 | 标签页标题 `title`；用着图片背景时换成主题背景（图片不在文件里） |

预览里的两个选项：

- **保留网站和书签链接**（默认不勾）：留下「网站和书签」这一类，但网址里像密钥的参数（`token`、`key`、`api_key`、`auth`、`sig`、`password`、`session`、`code` 等）和 `user:pass@` 会去掉，预览里写出去掉了几个。订阅地址不算网站，照样去掉。
- **带上自定义 CSS**（有 CSS 时才显示，默认勾）：CSS 是样式，一般要带；不想带就取消。

分享文件不包含背景图、头像图片、我的模板、我的主题、其他空间、继续工作、搜索记录。别人用「导入配置」套用时会先检查（不认识的模块、要的权限、要读的网站，见 TEMPLATES.md），导入后可以撤销。旧的 `HBBackup.shareable()` 还在，等于默认选项的 `shareLayout()` 加上旧的 `kind: "share"` 外壳。

另见 [RECOVERY.md](RECOVERY.md)：安全模式，以及自动保存的「以前的版本」（打开时、套用模板 / 恢复默认 / 导入之前）。
