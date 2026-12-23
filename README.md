<p align="center"><img src="extension/icons/icon128.png" width="88" alt=""></p>

<h1 align="center">Homebase</h1>

<p align="center">A new tab page for Chrome that you edit visually.<br>Drag modules around, restyle every color, and add any site straight from the toolbar.</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/homebase/cepimdbjbggondjgkhmompjeaibhddfe"><img src="https://img.shields.io/chrome-web-store/v/cepimdbjbggondjgkhmompjeaibhddfe?label=Chrome%20Web%20Store" alt="Chrome Web Store version"></a>
  <a href="https://github.com/dodio12138/homebase/actions/workflows/ci.yml"><img src="https://github.com/dodio12138/homebase/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

![Editing a Homebase start page: the page on the left, the module tree on the right](store/screenshots/en-edit.png)

Most new tab pages let you pick a wallpaper and a few widgets. Homebase lets you build the page itself: everything on it is a module you can move, nest, restyle or remove, and you see the result as you edit. There is no account, no ads and no analytics.

## Install

**[Add Homebase from the Chrome Web Store](https://chromewebstore.google.com/detail/homebase/cepimdbjbggondjgkhmompjeaibhddfe)**, then open a new tab. A three-step guide helps you pick a starting layout; you can skip it.

<details>
<summary>Install from source</summary>

1. Clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension/` folder.
4. Open a new tab.

There is no build step. To carry your settings over from another install, export them (Edit → More → Export), save the file as `extension/import.local.json` and load the folder: Homebase imports it the first time it opens. Git ignores `*.local.json`, and the store package leaves it out.

</details>

Homebase is developed and tested on Chrome. It has not been tested on Edge, and it does not run on Firefox yet ([research notes](docs/BROWSERS.md), in Chinese).

## Getting started

- **Edit the page:** click the pencil in the bottom-right corner. Drag modules, add new ones, and change size, spacing and colors in the panel. Undo with ⌘Z / Ctrl+Z.
- **Add a site:** click the Homebase icon in the toolbar while you are on that page.
- **Find anything:** press ⌘K / Ctrl+K on the start page.
- **If something breaks:** open safe mode from the toolbar popup, or go back to an earlier version under Edit → More.

## Features

**Layout and editing**

- Containers arrange modules as rows, columns or grids, and can be nested. Tabs hold several pages of modules.
- A structure tree lets you search, reorder, lock and hide modules, by mouse or keyboard.
- Select several modules to group, align, resize or delete them in one undo step, and copy a module's look onto others.

**Modules**

- *Everyday:* clock, search box, weather, calendar, world clock, countdown, news (RSS / Atom), quotes, text.
- *Links:* site shortcuts, bookmarks bar, bookmark folders and cards, groups of pages that open together.
- *Work:* notes, to-do list, focus of the day, project card, focus timer, habit tracker, reading desk, saved sessions and Read later.
- *Build your own:* a [custom card](docs/WIDGETS.md) written in JSON, or a [data card](docs/DATA_CARDS.md) that reads a public JSON, text or calendar (ICS) address. Neither runs code.

**Look**

- Seven themes and four ready-made page recipes, all available offline. Switching themes keeps your modules and content.
- Change colors, fonts, corners and the background for the whole page, or colors for a single module. Optional day and night themes, and custom CSS.

**Everyday use**

- Workspaces: separate start pages for work, study or home, switched by hand or by time of day.
- A command palette for links, bookmarks, spaces and commands.
- [Privacy mode](docs/PRIVACY_MODE.md) hides personal content when you share your screen.
- Optional sync through your Chrome account, JSON backups, and the last 10 versions of your layout.
- English and Simplified Chinese.

| Themes | Command palette |
| --- | --- |
| ![The theme picker with seven built-in themes](store/screenshots/en-theme.png) | ![The command palette listing links and commands](store/screenshots/en-palette.png) |

## Privacy and permissions

Homebase has no server. Your layout is stored by Chrome on your computer and, if you leave sync on, in your own Chrome account. Some features contact other services when you use them: weather sends the city you enter to Open-Meteo, and search suggestions send what you type to a search engine. [PRIVACY.md](PRIVACY.md) lists every case.

| Permission | Why |
| --- | --- |
| `bookmarks` | Show your bookmarks, and edit them when you do so on the page |
| `favicon` | Read site icons from Chrome's local cache |
| `storage`, `unlimitedStorage` | Save your layout, settings and background |
| `activeTab` | Read the current page's title and address when you click the toolbar icon |
| Google, Bing, Baidu and DuckDuckGo suggestion hosts | Search suggestions as you type |

These are optional. Homebase asks only when you turn on the feature that needs them:

| Optional permission | Why |
| --- | --- |
| `history` | Show recently visited pages and past searches in the search box, sort by most visited, find missing icons |
| `topSites` | Show your most visited sites as shortcuts |
| `tabs` | Save the pages open in this window as a session |
| Access to a site you name | Read a news feed or a data card address, one site at a time |

What happens when you decline each one: [docs/PERMISSIONS.md](docs/PERMISSIONS.md) (in Chinese).

## Development

Plain HTML, CSS and JavaScript, with no dependencies to install. The tests need Node 22 or later and a local copy of Chrome.

```bash
node scripts/check.mjs                 # manifest, permissions, translations, secrets
node --test 'tests/unit/*.test.mjs'    # unit tests
node tests/run.mjs                     # scenario tests in headless Chrome
./scripts/package.sh                   # build and check dist/homebase-<version>.zip
```

```
extension/   the extension; load this folder in Chrome
  core/      logic modules covered by the unit tests
  catalog/   built-in themes and recipes
scripts/     packaging and release checks
tests/       unit, scenario, install and performance tests
store/       Chrome Web Store text and screenshots
docs/        design notes and file formats (in Chinese)
```

Good places to start reading: [tests](tests/README.md), [modules](docs/MODULES.md), [theme and template files](docs/TEMPLATES.md), [releases](docs/RELEASE.md) and [known issues](docs/KNOWN_ISSUES.md).

## Contributing

Questions, bug reports and ideas are welcome in [Issues](https://github.com/dodio12138/homebase/issues), in English or Chinese. For a bug, include your Chrome version, your Homebase version and the steps to reproduce it. Please don't attach a full settings export, because it contains your notes and links; use **Share layout** instead.

For pull requests:

- Open an issue first if the change is large.
- Run the first three commands above. CI runs them on every pull request.
- Give new interface text an English translation in `extension/i18n-en.js`; the check fails without it.
- To add a language, start from `extension/i18n-en.js`, which maps each Chinese string to its translation.

By contributing, you agree that your work is released under this project's MIT license.

## Credits

- Weather data by [Open-Meteo](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Its free API is for non-commercial use.
- The undo and redo icons follow [Lucide](https://lucide.dev/) ([ISC license](https://github.com/lucide-icons/lucide/blob/main/LICENSE)).

Product names and logos shown in Homebase belong to their owners. Homebase is not affiliated with or endorsed by Google.

## License

[MIT](LICENSE) © 2026 Homebase contributors

You may use, change and redistribute the code, including commercially, as long as you keep the copyright and license notice. It comes with no warranty. The MIT license covers this repository's code, not the third-party data, names and logos listed under Credits.
