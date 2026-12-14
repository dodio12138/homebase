<p align="center"><img src="extension/icons/icon128.png" width="88" alt="Homebase icon"></p>

<h1 align="center">Homebase</h1>

<p align="center">A new tab page for Chrome that you edit visually.<br>Drag modules around, restyle every color, and add any site straight from the toolbar.</p>

<p align="center"><a href="#中文说明">中文说明</a></p>

---

## Features

- **What-you-see-is-what-you-get editor.** Click the pencil, then drag, add, duplicate or remove modules. Undo and redo with ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y on Windows and Linux). The editor's layer tree works from the keyboard, and the interface meets WCAG AA contrast in light and dark mode.
- **Clock styles.** Digital, LCD or analog; iPhone-style layouts (date on top, or hours stacked over minutes); system, rounded, serif, condensed and other font stacks with adjustable weight; accent, gradient or glass colors; rolling or flip-card digits.
- **Right-click menus.** Every module has its own menu: open or copy links, edit or delete a site, switch clock styles, refresh weather or news, clear finished to-dos, plus duplicate, hide, delete (with undo), save as template and export. Each module (or a whole container) can switch back to the browser's menu; the page background uses the browser's menu unless you choose otherwise. Shift + right-click always gives the browser's menu.
- **Selectable text.** Choose per module, or for the whole page, whether text can be selected.
- **Modules.** Clock, search box, site shortcuts, bookmark folders, bookmark cards, notes, to-do list, focus of the day, weather, calendar, news (RSS / Atom), quotes, world clock, countdown, logo and free text, plus the bookmark bar, links, the Google apps menu and your avatar.
- **Tabs, templates and custom CSS.** Put several pages of modules in a tabs container. Save any container as a template or export it to a file. Style anything with your own CSS.
- **English and Chinese.** The interface follows your browser language, or pick one in Edit → Page → Other. Layout presets get you started.
- **Everything is a module, laid out like a web page.** Containers arrange their children as a row, a column or a grid. Every module has its own position (in flow, sticky, absolute or fixed), size, margin and padding. A layer tree in the editor lets you nest, reorder and hide modules.
- **Search.** Switch engines from the search box (Google, Bing, Baidu, DuckDuckGo, Perplexity or your own URL). Suggestions as you type and your own recent searches. If you allow Homebase to read your history, the drop-down also shows pages you visited and searches you made in Chrome; hiding an entry never deletes your Chrome history.
- **Bookmark bar.** Your full bookmark bar with folder drop-downs. Folders that don't fit go into a "»" overflow menu.
- **Themes and recipes.** Seven built-in themes (Default, Classic, Night, Paper, Frosted glass, Swiss grid, Terminal) with live-accurate previews change colors, font, corners and background without touching your modules or content. Recipes combine a theme with a layout template. One undo switches back. Save your own look to My themes, export it as a file, or import a theme file and preview it on the whole page before applying.
- **Structure tree.** Search modules by name, collapse containers, and lock modules so they can't be dragged or deleted by accident (separate from hiding). Click a row to scroll the page to that module.
- **Drag and drop.** While dragging a module, a label next to the pointer says which container it will land in and at what position, and a line marks the spot; places where it can't go say why. Drag between the structure tree and the page; press Esc to cancel.
- **Editor width.** The editor panel collapses to a slim strip (automatically in narrow windows), and the page keeps its real layout while you edit. “Preview width” shows the page at 900, 600 or 390 px without changing your settings.
- **Workspaces.** Keep several independent home pages (work, study, home), each with its own modules, theme and search engine. Create, duplicate, rename, reorder, archive and restore them, and switch from the editor, the switcher in the bottom-left corner or the background menu. The browser reopens on the space you used last. Each space can choose whether to sync with your account; if two computers change the same space, both versions are kept.
- **Switch by time** (off by default). E.g. use “Work” on weekdays 9–18. It switches once when a new time slot starts, keeps any manual switch until the next slot, and never switches while you're editing or typing.
- **Continue where you left off.** Save the pages open in this window as a session (you see the list first and can untick any; only URLs and titles are kept, and no tab is closed), then reopen them together later. A Read later list takes pasted URLs or the “Read later” button in the toolbar popup, with pin, mark as read and notes. Saving a window asks for permission to read tabs only when you click it.
- **Command palette.** Press ⌘K (Mac) or Ctrl+K anywhere on the start page to search its links, your bookmarks, your spaces and commands (edit, new space, dark mode, export…), or to search the web or open a URL. Typos like “gthb” still find GitHub, things you used recently come first, and risky commands ask you to press Enter again. It never reads your browsing history.
- **Day and night themes.** Optionally switch between a day theme and a night theme by the system light / dark setting or by the time. Off by default; a theme you pick yourself stays until the next switch.
- **Multi-select and copy style.** Shift-, ⌘- or Ctrl-click modules in the same container to group them into a new container, duplicate, delete, lock, hide, align or resize them together — each action is one undo step, and nothing happens if a locked module is in the way. Copy a module's look (card, padding, colors, alignment) and paste it onto others with ⌥⌘C / ⌥⌘V.
- **Simple by default.** The editor shows only the common properties (content, size, alignment, spacing, colors); everything else sits under a collapsed "Advanced settings" that says how many of them you've changed.
- **Colors.** Tinted, light, dark or auto themes. Background image, gradient or solid color. Per-component color overrides.
- **Icons that don't go missing.** When Chrome has no cached favicon, Homebase tries other pages you've visited on the same site, then the site's own `/favicon.ico`, and finally shows a colored letter.
- **Tags, icons and smart favorites.** Give a shortcut tags, a description, its own icon (text, emoji or a small uploaded image) and a color. A site-icons module can list “smart favorites” by tag, domain or bookmark folder, sorted by recently added or most visited. Tiles that are real Chrome bookmarks are marked, so deleting one is never a surprise.
- **Groups.** Put a few pages in a group (e.g. “Start work”). Clicking it first lists the pages so you can uncheck any, then opens them together — up to 12, and no tabs are ever closed.
- **Toolbar popup.** Add the current page to your shortcuts in one click: pick which workspace and which site-icons module it goes into (the last choice is remembered), and see where it's already been added. Or jump straight into edit mode.
- **Sync and backup.** Layout and settings sync through your Chrome account (optional), with a size meter and automatic retries. Export and import a JSON backup at any time.
- **Safe mode and earlier versions.** If custom CSS hides the page or it fails to load, open safe mode from the toolbar popup. Homebase also keeps the last 10 versions of your layout (when opened, before applying a template, resetting or importing) under Edit → More.
- **Link behavior.** Choose whether sites and bookmarks open in a new tab or the current one. Search results have their own setting.

## Install from source

1. Clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension/` folder.
4. Open a new tab.

**Moving your settings to a new install:** export your config (Edit → More → Export), save it as `extension/import.local.json`, then load the folder. Homebase imports it automatically the first time it opens. `*.local.json` files are ignored by git and left out of the store zip.

To build a zip for the Chrome Web Store:

```bash
./scripts/package.sh
```

The zip is written to `dist/homebase-<version>.zip`. Only files tracked by git go in, and the script then checks the zip: no private config, no tests or docs, no keys or personal data. `node scripts/check.mjs` runs the same source checks on their own (manifest, permission docs, translations, secrets). GitHub Actions runs these checks, the unit tests and the headless Chrome tests on every push. Details: [docs/RELEASE.md](docs/RELEASE.md).

## Permissions

| Permission | Why |
| --- | --- |
| `bookmarks` | Show the bookmark bar, folder modules and bookmark cards |
| `favicon` | Read site icons from Chrome's local cache |
| `storage`, `unlimitedStorage` | Save your layout and background image on this computer |
| `activeTab` | Let the toolbar popup read the current page's title and URL when you click it |
| Search suggestion hosts | Typing suggestions from the search engine you choose |
| Optional: `history` | Asked for when you click "Allow" in the search module settings. Shows recently visited pages and searches you made in Chrome, and helps find favicons |
| Optional: `topSites` | Asked for when you use the "Most visited" shortcut source |
| Optional: any site (`https://*/*`) | Asked for per site, only when you add an RSS feed to the news module |

The weather module talks to open-meteo.com, which allows cross-origin requests, so it needs no permission. Full details, including what happens when you decline a permission: [docs/PERMISSIONS.md](docs/PERMISSIONS.md).

Everything stays in your browser. See [PRIVACY.md](PRIVACY.md).

## Project layout

```
extension/   the extension itself (load this folder in Chrome)
  index.html, app.js, style.css, boot.js   new tab page
  popup.html, popup.js, popup.css          toolbar popup
  i18n.js, i18n-en.js                      interface language; English strings keyed by the Chinese text
  _locales/                                extension name and description per language
  icons/                                   extension icons
scripts/     packaging and release checks
tests/       unit and headless Chrome tests (see tests/README.md)
store/       Chrome Web Store listing copy and screenshots
```

To translate the interface into another language, add a file like `i18n-en.js` that maps each Chinese string to its translation, and load it in `index.html` and `popup.html`.

No build step and no dependencies: plain HTML, CSS and JavaScript.

## License

[MIT](LICENSE)

---

## 中文说明

Homebase 是一个可以「所见即所得」编辑的 Chrome 新标签页扩展。

- 点右下角的铅笔进入编辑：拖动、添加、复制、删除模块，⌘Z / ⇧⌘Z 撤销重做（Windows 和 Linux 上是 Ctrl+Z / Ctrl+Y）。编辑器的「结构」树可以用键盘操作，浅色和深色界面的文字对比度都达到 WCAG AA。
- 时钟样式：数字、数码管或指针；像 iPhone 那样日期在上，或小时和分钟上下叠放；系统、圆体、衬线、窄体等字体，粗细可调；强调色、渐变或玻璃质感；数字可以滚动或翻页。
- 右击菜单：每个模块都有自己的右击选项，比如打开或复制链接、修改或删除网站、切换时钟样式、刷新天气和新闻、清除已完成的待办，以及复制一份、隐藏、删除（可撤销）、存为模板、导出。每个模块（或整个容器）都可以改回浏览器菜单；页面背景默认是浏览器菜单，也可以改成主页菜单。按住 Shift 右击始终是浏览器菜单。
- 文字能否选中：可以按模块设置，也可以整页设置。
- 模块：时钟、搜索框、网站图标、书签文件夹、书签卡片、便签、待办、今日专注、天气、日历、新闻（RSS / Atom）、名言、世界时钟、倒计时、标志、文字、自定义卡片（用一小段 JSON 写文字、数字、进度条、链接、列表，不运行代码、不联网，见 [docs/WIDGETS.md](docs/WIDGETS.md)）、数据卡（读一个网址的公开 JSON、文字或日程（ICS），用同样的写法显示，只申请那个网站的权限；有 GitHub 仓库、JSON 数值、日程三个示例，私密日历地址这类密钥只存在本机，见 [docs/DATA_CARDS.md](docs/DATA_CARDS.md)）、阅读台（稍后读一次看一篇）、项目卡（下一步、清单、链接）、专注计时（按时间戳算、不弹窗，见 [docs/DESK.md](docs/DESK.md)）、习惯追踪（每天打卡、连续天数，见 [docs/HABIT.md](docs/HABIT.md)），以及书签栏、链接、Google 应用菜单、头像。
- 分页、模板和自定义 CSS：分页容器里可以放好几页模块；任何容器都能存成模板或导出成文件；还能写自己的 CSS。导出的模块、主题文件写明版本、用到的模块和需要的权限；导入时如果有这个版本不认识的模块、要读的网站或要你允许的权限，会先列出来再导入。
- 中英双语：界面跟随浏览器语言，也可以在「编辑 › 页面 › 其他」里切换。
- 所有东西都是模块，布局像网页：容器可以横排、竖排或网格排列子模块；每个模块都能设定位（跟随 / 吸顶 / 绝对 / 固定）、尺寸、外边距和内边距。编辑器里的「结构」树可以嵌套、排序、隐藏模块。
- 搜索框可以切换搜索引擎，有打字联想和你在主页上的最近搜索；允许读取浏览记录后，下拉里还会显示访问过的网页和在 Chrome 里搜过的内容（删除只是隐藏，不会动你的浏览记录）。
- 完整的书签栏和下拉菜单，放不下的收进「»」。
- 7 个内置主题（默认、经典、夜间、纸张、毛玻璃、瑞士网格、终端），带和实际一致的预览图：一键换配色、字体、圆角和背景，模块和内容不变。主页配方 = 主题 + 布局模板。都可以一次撤销。「模板目录」列出官方主题和配方，带预览、作者、版本、许可和兼容信息，随扩展提供、不联网。
- 隐私 / 演示模式（⇧⌘. 或 Ctrl+Shift+.）：给别人看屏幕、录屏时，一键把便签、待办、网站、书签、城市、订阅、标签页标题、背景图换成占位，天气、订阅、搜索建议、图标都不联网；布局不变，退出后照旧。「分享截图」把主页截成 PNG（私人内容全部换成占位，或者只导出结构预览），先看再下载，不用截屏权限。见 [docs/PRIVACY_MODE.md](docs/PRIVACY_MODE.md)。可以把当前外观存成「我的主题」、导出成文件；导入的主题文件先整页预览，再决定应用还是取消。
- 结构树：按名字搜索模块、折叠容器、锁定模块防止误拖误删（和隐藏是两个开关）；点一行，页面滚到那个模块。
- 拖动模块时，鼠标旁边写着会放到哪个容器、第几个，并画出插入线；不能放的地方写明原因。结构树和页面之间可以互相拖，按 Esc 取消。
- 编辑面板可以收起成一条窄边（窗口窄时自动收起），编辑时页面的排列和实际一样；「预览宽度」可以看 900 / 600 / 390 px 宽时的样子，不改设置。
- 工作空间：几套互相独立的主页（比如工作、学习、生活），各有自己的模块、主题和搜索引擎。可以新建、复制、改名、排序、归档、恢复；在编辑面板顶上、主页左下角或背景右击菜单里切换，重新打开浏览器还在原来的空间。每个空间可以单独选择要不要跟随账号同步，两台电脑都改了时两份都留下。
- 工作空间可以按时间自动换（默认关闭）：比如工作日 9–18 点用「工作」。只在进入新的时段时换一次，中间手动换的保留；正在编辑或打字时不换。
- 命令面板：在主页上按 ⌘K（Mac）或 Ctrl+K，搜主页上的链接、书签、工作空间和命令（编辑、新建空间、深色、导出…），也可以直接搜索或打开网址；字没打全（比如 gthb）也能找到，最近用过的排在前面，恢复默认这类命令要再按一次确认；不读浏览记录。
- 可以打开日夜自动切换：按系统深浅色或按时间，白天和夜间各用一个主题（默认关闭；手动换的主题保留到下一次切换）。
- 按住 Shift、⌘ 或 Ctrl 点同一个容器里的几个模块，可以一起包进新容器、复制、删除、锁定、隐藏、对齐、改占几列，每次都是一步撤销，有被锁住的就整批不做；还可以把一个模块的样子（卡片、内边距、颜色、对齐）复制到别的模块上（⌥⌘C / ⌥⌘V）。
- 首次安装的三步引导：选一个起点（像 Chrome 或四个主页配方之一）、网站从哪来、颜色；每选一下后面的页面就跟着换，每一步都能跳过，不强制任何权限。见 [docs/ONBOARDING.md](docs/ONBOARDING.md)
- 用 AI 写布局：写下想要的样子，复制提示词到你自己用的 AI，再把回答粘回来；按白名单检查、先预览再导入、可以撤销。Homebase 不连接任何 AI，也不上传数据，见 [docs/AI_LAYOUT.md](docs/AI_LAYOUT.md)。
- 配色、背景、每个部件的颜色都能改。背景可以加很轻的动态效果（流光、极光、微粒、内置 Shader 的丝绸和星云，或者自己的视频，默认关）：标签页在后台时停下，系统要求减少动态效果或电量低时只显示静止的画面；视频只存在本机、随时能删（见 [docs/THEMES.md](docs/THEMES.md#动态背景hb-048hb-049)）。
- 编辑器默认只显示常用属性（内容、尺寸、对齐、间距、颜色），其余收在「高级设置」里，并提示改过几项。
- 网站没有图标时，会依次尝试同站其他页面的图标、网站自己的 `/favicon.ico`，最后显示彩色字母。
- 快捷方式可以加标签、描述、自己的图标（字、emoji 或上传的小图）和颜色；「网站图标」可以选「智能收藏」，按标签、网站或书签文件夹自动列出，按最近添加或最常访问排序。来自 Chrome 书签的网站有小标记，删之前就知道删的是真书签。
- 入口组：把几个网页放成一组（比如「开始工作」），点一下先列出要打开哪些、可以逐个勾掉，再一起打开；最多 12 个，不会关闭任何标签页。
- 继续工作：把这个窗口里打开的网页存成一个会话（先列出来、可以勾掉，只存网址和标题，不关闭标签页），以后点一下再一起打开；还有稍后读：粘贴网址或在工具栏弹窗里点「稍后读」，可以固定、标为已读、写备注。保存窗口要读取标签页的权限，点的时候才申请。
- 点工具栏上的图标，可以一键把当前网页加到主页：能选加到哪个工作空间的哪个网站图标模块（记住上一次的选择），已经加过的会说出加在哪里。
- 布局可以跟随 Chrome 账号同步，也可以导出 / 导入备份。想把布局发给别人时用「分享布局」：先预览会去掉什么，默认不含便签、待办、网站、城市、头像、订阅地址和标签页标题，网址里的 token 也不会带出去。导入配置前会先列出导入后会变什么，导入后随时可以撤销或恢复。还有研究、开发、工作、极简四套官方主页配方，离线就能套用，可以保留自己的便签、待办和网站。
- 自定义 CSS 把页面弄乱、或者主页打不开时，可以从工具栏弹窗用安全模式打开；「编辑 → 更多 → 以前的版本」里每个空间自动保留最近 10 份布局（打开时、套用模板 / 恢复默认 / 导入之前），也可以起名字存一份（不会被挤掉）；恢复前先列出会变什么。见 [docs/RECOVERY.md](docs/RECOVERY.md)。
- 开发：模块的默认设置、编辑字段、怎么画、每秒更新和清理正在搬到模块注册表里（先是时钟、文字、新闻）；同一层的模块一起画，编辑时只重画改了设置的模块，见 [docs/MODULES.md](docs/MODULES.md)。

**从源码安装**：打开 `chrome://extensions`，打开「开发者模式」，点「加载已解压的扩展程序」，选择 `extension/` 文件夹。
