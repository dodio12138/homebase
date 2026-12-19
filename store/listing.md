# Chrome Web Store listing

Copy and answers for the store's submission form. Screenshots are in `store/screenshots/` (1280×800, 5 per language; suggested order: tabs, dash, edit, theme, palette) the store icon is `store/icon-128.png`, and the promo tiles are `store/promo-small-440x280.png` (required) and `store/promo-marquee-1400x560.png` (optional); regenerate all of them with `node store/shots.mjs` (sample data only, no personal bookmarks).

## Basics

- **Name:** Homebase
- **Category:** Productivity
- **Languages:** English, Chinese (Simplified)

## Short description (≤ 132 characters)

The store shows the extension's own description (`extension/_locales/*/messages.json`, `extDesc`). Keep these lines identical to it; `node scripts/check.mjs` fails if they differ.

**English**

> A new tab page you edit visually: nest modules in rows, columns and grids, restyle every color, and add any site from the toolbar.

**中文**

> 可视化编辑的新标签页：模块可以横排、竖排、网格嵌套，颜色随意改，工具栏一键把网页加到主页。

## Detailed description

**English**

Homebase replaces the new tab page with one you build yourself, right on the page.

Everything is a module, laid out like a web page:
• Containers arrange their modules as a row, a column or a grid, and can be nested.
• Every module has its own position (in flow, sticky, absolute or fixed), size, margin and padding.
• Tabs let you keep several pages of modules and switch between them.
• A layer tree shows the whole page, so you can drag to reorder, nest and hide.
• Narrow windows stack modules into one column automatically.

Get around faster:
• Command palette (⌘K on Mac, Ctrl+K on Windows and Linux): open links, bookmarks, spaces and commands from the keyboard.
• Workspaces: keep separate start pages for work, study or home, each with its own modules and theme, and switch in one click.
• Continue: save the tabs of a window as a session to reopen later, and keep a Read later list.

Modules:
Clock, search box (history and suggestions), site shortcuts, bookmark folders, bookmark cards, bookmarks bar, notes, to-do list, focus of the day, weather, calendar, news (RSS / Atom), quotes, world clock, countdown, text, links, the Google apps menu and your avatar.

Make it yours:
• Ready-made recipes for Research, Developer, Work and Minimal start pages, available offline; keep your own notes, to-dos and sites when you switch.
• Built-in themes (Default, Classic, Night, Paper, Frosted glass, Swiss grid, Terminal), a tint color, fonts, corner radius, frosted cards, background colors, gradients or your own image.
• Every color can be changed for the whole page or for a single module.
• Custom CSS for anything else.
• Save any container as a template, or export it as a file to share.
• Share layout: export your layout for others with notes, sites, city, avatar and feed addresses left out, and see the list before downloading.
• Undo and redo, export and import (with a preview of what will change, and one-click undo), and optional sync through your Chrome account.

Safe and accessible:
• If custom CSS hides the page or it fails to load, open safe mode from the toolbar popup.
• The last 10 versions of your layout are kept on your computer, so you can roll back.
• Keyboard-friendly editor, WCAG AA contrast in light and dark mode, and shortcuts that follow your OS (⌘ on Mac, Ctrl on Windows and Linux).

Private by design:
No account, no ads, no tracking, no analytics. Your layout stays in Chrome's storage. News feeds are fetched only from sites you allow. Open source under the MIT license.

**中文**

Homebase 把新标签页换成你自己搭的主页，直接在页面上编辑。

所有东西都是模块，布局像网页：
• 容器可以把模块横排、竖排或排成网格，还能一层套一层。
• 每个模块都能单独设定位（跟随、吸顶、绝对、固定）、尺寸、外边距和内边距。
• 分页：放好几页内容，点标签切换。
• 结构树显示整页，拖动就能排序、嵌套、隐藏。
• 窗口变窄时，模块自动排成一列。

更顺手：
• 命令面板（Mac 按 ⌘K，Windows 和 Linux 按 Ctrl+K）：用键盘打开链接、书签、空间和命令。
• 工作空间：工作、学习、生活各用一套主页，模块和主题互不影响，一键切换。
• 继续工作：把一个窗口的标签页存成会话以后再打开，还有稍后读清单。

模块：
时钟、搜索框（历史和联想）、网站图标、书签文件夹、书签卡片、书签栏、便签、待办、今日专注、天气、日历、新闻（RSS / Atom）、名言、世界时钟、倒计时、文字、链接、Google 应用菜单和头像。

随你打扮：
• 研究、开发、工作、极简四套主页配方，离线就能套用，换的时候可以保留自己的便签、待办和网站。
• 内置主题（默认、经典、夜间、纸张、毛玻璃、瑞士网格、终端），主题色、字体、圆角、毛玻璃卡片、纯色 / 渐变 / 自己的图片做背景。
• 每种颜色都能整页改，也能只改一个模块。
• 还可以写自定义 CSS。
• 任何容器都能存成模板，或导出成文件分享。
• 分享布局：导出给别人用的布局，便签、网站、城市、头像、订阅地址都会去掉，下载前先列出来给你看。
• 撤销重做、导出导入（导入前先看会改变什么，导入后一键撤销），可选通过 Chrome 账号同步。

稳妥、好用：
• 自定义 CSS 把页面弄乱、或者主页打不开时，可以从工具栏弹窗用安全模式打开。
• 最近 10 份布局保存在你的电脑上，随时可以改回以前的版本。
• 编辑器可以用键盘操作，浅色和深色界面的文字对比度都达到 WCAG AA，快捷键跟随系统（Mac 用 ⌘，Windows 和 Linux 用 Ctrl）。

隐私：
不用注册、没有广告、不追踪、不统计。布局只存在 Chrome 的存储里；新闻只从你允许的网站读取。开源，MIT 许可证。

## Single purpose

Replaces the new tab page with a customizable start page.

## Permission justifications

| Permission | Why it is needed |
|---|---|
| `bookmarks` | Show the bookmarks bar, bookmark folders and bookmark cards, and let the user edit a bookmark folder that backs a shortcuts module. On a fresh install, copy the sites on the bookmarks bar onto the default page (read only). |
| `favicon` | Show site icons for shortcuts and bookmarks from Chrome's own favicon cache. |
| `storage`, `unlimitedStorage` | Save the layout, notes, to-dos and the background image on this computer; optional sync of the layout through the user's Chrome account. |
| `activeTab` | The toolbar popup reads the current tab's title and URL so the user can add it to the start page. |
| Host permissions (Google, Bing, Baidu, DuckDuckGo suggest APIs) | Search suggestions while typing, from the engine the user picked. |
| Optional `history` | Requested only when the user clicks "Allow" in the search module settings. Shows recently visited pages and recent searches from the user's browsing history in the search box, and finds site icons from other pages of the same site. Without it, the search box works with its own search history. |
| Optional `tabs` | Requested only when the user clicks "Save this window" in the Continue module. Reads the URLs and titles of the tabs in the current window so they can be saved as a session on this computer. Page content is never read, and no tab is closed or changed. Without it, Read later and opening saved sessions still work. |
| Optional `topSites` | Requested only when the user picks the "Most visited" source in a shortcuts module and clicks "Allow". |
| Optional host permissions (`https://*/*`, `http://*/*`) | Requested at runtime, per site, only when the user adds an RSS feed and clicks "Allow". Used solely to download that feed. |

## Data usage (privacy practices form)

- Does not collect or transmit personal data. Nothing is sent to the developer.
- Network requests go only to: the search-suggestion service the user picked, open-meteo.com for weather (no host permission needed; it allows cross-origin requests), RSS feed URLs the user entered, websites' own favicon files when Chrome has no cached icon (or Google's favicon service if the user picks it), and Google's static image servers for the Google apps menu. Chrome sync goes through the user's own Chrome account.
- Privacy policy: see `PRIVACY.md` in the repository.

## Release checklist

1. Make sure CI is green on the commit you are releasing (release checks, unit tests, scenario tests, real install and upgrade).
2. `scripts/package.sh` → `dist/homebase-<version>.zip` (it checks the zip contents).
3. `node tests/install.mjs dist/homebase-<version>.zip`: installs the zip in a real Chrome and upgrades from 1.0.0, 2.1.0 and 2.2.4.
4. If the UI changed, `node store/shots.mjs` and look at the new screenshots.
5. Upload the zip in the Chrome Web Store developer dashboard.
6. Paste the descriptions above for both languages; upload `store/icon-128.png`, the two promo tiles and `store/screenshots/*.png` (English screenshots for English, Chinese for Chinese). Category: Productivity. Remote code: No. Data usage: nothing collected.
7. Fill in permission justifications and data usage from the tables above. Privacy policy URL: the `PRIVACY.md` page on GitHub.
8. Known issues for this release: `docs/KNOWN_ISSUES.md`.
9. The same zip should also work for Microsoft Edge Add-ons, but it has not been tested in Edge yet.
