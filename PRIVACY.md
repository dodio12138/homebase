# Privacy Policy

_Last updated: 24 December 2026_ · [中文](#隐私政策)

Homebase is a new tab page extension. It does not have a server, does not collect analytics, and does not sell or share your data.

## What stays on your computer

- **Layout, settings, saved templates and saved themes** are saved in Chrome's extension storage on your computer.
- **Background image, background video and uploaded avatar** are saved on your computer only (the background video is kept in the extension's own IndexedDB, is never synced or backed up, and can be deleted at any time in Edit › Page › Background).
- **Custom CSS** you write is stored with your layout and only styles your own page.
- **Earlier versions of your layout** (up to 10 per space, saved when you open the page, apply a template, theme or recipe, reset or import, plus up to 20 versions you name yourself) and copies kept when two tabs or devices changed the layout at the same time are saved on your computer only, so you can roll back.
- **Bookmarks** are read locally to show your bookmark bar and bookmark modules. On a fresh install, the sites on your bookmarks bar are copied onto your default page, where they are kept like any site you add yourself. **Browsing history and most-visited sites** are optional: Homebase asks for them only when you click "Allow" (in the search module settings, or in a "Most visited" shortcuts module), and then reads them locally to show recent searches, recently visited pages and shortcuts. You can use Homebase without them. Homebase never changes or deletes your bookmarks or history unless you edit a bookmark yourself from the page.
- **Saved sessions and Read later** (the Continue module) keep the URLs and titles you choose, plus your own notes, on your computer only; they are not synced. Saving a window asks for permission to read your tabs, and only when you click "Save this window". Homebase reads the URLs and titles of the tabs in that window, never their content, and never closes or changes your tabs.
- **Exported files** are created on your computer and go only where you send them. A full backup ("Export settings") contains everything, including your notes and links, so keep it private. "Share layout" makes a file without personal content: notes, to-dos, text, sites, city, avatar, feed addresses and the tab title are left out by default, and you see the list before downloading. Hiding a search entry only hides it in Homebase.
- **Privacy mode** (for sharing your screen or demos) is a setting kept on this computer only. While it is on, the private content you choose is hidden on the page, and weather, feeds, search suggestions and icon lookups make no network requests.
- **Screenshots** ("Share screenshot") are drawn inside the page, without screen-capture permission or network access, with all private content replaced by placeholders; the image is saved or copied only when you choose to.

## What leaves your computer, and only when you use the feature

- **Chrome sync** (optional, on by default): your layout and settings are synced through your own Chrome account using Chrome's built-in sync storage. Background images and avatars are not synced. The synced data includes a random ID for each computer, used only to notice when two computers changed the layout at the same time. You can turn this off in Edit → More.
- **Search suggestions**: what you type in the search box is sent to a suggestion service (Google, Bing, Baidu or DuckDuckGo; by default the one matching your search engine, or the one you pick under "Suggestion source"), without cookies. You can turn "Suggestions" off in the search module settings.
- **Search**: when you press Enter, your query is opened on the search engine you chose.
- **Weather module**: the city name you enter, and the coordinates of the place found or chosen, are sent to [Open-Meteo](https://open-meteo.com/) to look up the forecast.
- **News module**: Homebase downloads the RSS or Atom feeds whose addresses you enter. It asks for permission to access each feed's site first, and talks to no other site. Downloaded headlines are cached on your computer for 30 minutes.
- **Data cards**: Homebase reads the address you enter in a data card. It asks for permission to access that site first, and the request carries no cookies and no referrer. The content (up to 256 KB) is cached on your computer and refreshed at the interval you choose. If an address needs a key (for example a secret calendar address), you write {key} in the address and enter the key separately: it is kept only on your computer and is never synced, exported or included in backups or shared templates. Addresses that contain a key directly are not read.
- **Missing site icons**: when Chrome has no cached icon for a site, Homebase may request that site's own `/favicon.ico`. If you choose "Then use Google" under "If icon is missing" (Edit → Page), the site's domain is sent to Google's favicon service. Choose "Use letter" to make no icon requests at all.
- **Google apps menu**: product icons are loaded from Google's static image servers (`gstatic.com`).
- **Lay out with AI**: Homebase sends nothing and connects to no AI. "Copy prompt" only puts a prompt on your clipboard; it contains what you typed and the list of modules, not your current page. Whether you paste it into an AI service, and which one, is up to you.
- **First-run guide**: the three-step guide on a new install sends nothing. It stores your choices and how many seconds it took only on this computer (`onboard` in local storage). It asks to read your most visited sites only if you choose "Most visited", and you can say no.

## Contact

Questions or concerns: open an issue in this project's GitHub repository.

---

# 隐私政策

_最后更新：2026 年 12 月 24 日_ · [English](#privacy-policy)

Homebase 是一个新标签页扩展。它没有服务器，不做统计，不出售也不分享你的数据。

## 只保存在你电脑上的

- **布局、设置、保存的模板和主题**存在你电脑上 Chrome 的扩展存储里。
- **背景图、背景视频和上传的头像**只保存在你的电脑上（背景视频存在扩展自己的 IndexedDB 里，不同步、不进备份，可以随时在「编辑 › 页面 › 背景」里删除）。
- **你写的自定义 CSS** 和布局存在一起，只用来改你自己的页面。
- **以前的布局**（每个空间最多 10 份，另外最多 20 份自己起名字的，在打开主页、套用模板、换主题或主页配方、恢复默认、导入时保存），以及两个标签页或两台设备同时改了布局时留下的副本，只保存在你的电脑上，用来改回以前的版本。
- **书签**在本机读取，用来显示书签栏和书签模块；全新安装时把书签栏里的网站复制到默认主页上，和你自己加的网站一样保存。**浏览记录和最常访问的网站**是可选的：只有在你点「允许」时（在搜索框的设置里，或在「最常访问」网站图标模块里点「允许读取」）Homebase 才会申请，之后在本机读取，用来显示最近的搜索、最近访问的网页和网站图标。不允许也能正常使用。
- **保存的会话和稍后读**（「继续工作」模块）只保存你选的网址、标题和你自己写的备注，只在你的电脑上，不同步。保存窗口时要读取标签页的权限，只在你点「保存这个窗口」时才申请；只读那个窗口里各个标签页的网址和标题，不读网页内容，也不会关闭或改动你的标签页。
- **导出的文件**在你的电脑上生成，只会到你发给的人那里。完整备份（「导出配置」）什么都带，包括便签和网站，请自己保管好。「分享布局」生成的文件不含个人内容：便签、待办、文字、网站、城市、头像、订阅地址和标签页标题默认都会去掉，下载前会列出来给你看。除非你自己在主页上编辑书签，Homebase 不会修改或删除你的书签和浏览记录；在搜索框里删除一条记录只是在 Homebase 里隐藏它。
- **隐私模式**（给别人看屏幕、演示时用）的设置只保存在这台电脑上。开着时，你选的私人内容在页面上隐藏，天气、订阅、搜索联想和网站图标都不联网。
- **截图**（「分享截图」）在页面里自己画，不用截屏权限、不联网，私人内容全部换成占位；只有你选了下载或复制才会保存。

## 只有在你使用相应功能时才会发出的

- **Chrome 同步**（可选，默认打开）：布局和设置通过你自己的 Chrome 账号、用 Chrome 自带的同步存储同步。背景图和头像不同步。同步的数据里有每台电脑的一个随机编号，只用来发现两台电脑同时改了布局。可以在「编辑 → 更多」里关掉。
- **搜索联想**：你在搜索框里打的字会发给联想服务（Google、Bing、百度或 DuckDuckGo；默认跟随搜索引擎，也可以在「联想来源」里选），不带 Cookie。可以在搜索框的设置里关掉「打字联想」。
- **搜索**：按回车时，在你选的搜索引擎里打开搜索结果。
- **天气模块**：你填的城市名、查到或选定的经纬度会发给 [Open-Meteo](https://open-meteo.com/)，用来查询天气预报。
- **新闻模块**：Homebase 下载你填写的 RSS 或 Atom 地址。下载前会先请你允许访问每个新闻源的网站，不会访问其他网站。下载的标题在你电脑上缓存 30 分钟。
- **数据卡**：Homebase 读取你在数据卡里填写的网址。读取前会先请你允许访问那个网站；请求不带 Cookie 和来源网址。读到的内容（最多 256 KB）缓存在你电脑上，按你选的间隔更新。地址要用密钥时（比如私密日历地址），地址里写 {key}，密钥另外填：它只存在你的电脑上，不同步、不导出、不进备份和分享的模板。地址里直接带密钥的不读。
- **缺少的网站图标**：Chrome 没有缓存某个网站的图标时，Homebase 可能会向这个网站要它自己的 `/favicon.ico`。如果你在「编辑 → 页面」的「缺图标时」里选了「再用 Google」，网站的域名会发给 Google 的图标服务。选「用字母」就完全不请求图标。
- **Google 应用菜单**：产品图标从 Google 的静态图片服务器（`gstatic.com`）加载。
- **用 AI 写布局**：Homebase 什么都不发出，也不连接任何 AI。「复制提示词」只把一段提示词放到剪贴板，里面是你写的要求和模块说明，不含你现在的页面内容。要不要粘到 AI 服务里、粘到哪个，由你决定。
- **首次安装的引导**：三步引导什么都不发出。选了什么、用了几秒只存在这台电脑（本地存储里的 `onboard`）。只有选「最常访问」时才请求读取最常访问的网站，可以不允许。

## 联系

有问题或疑虑：在本项目的 GitHub 仓库里提一个 issue。
