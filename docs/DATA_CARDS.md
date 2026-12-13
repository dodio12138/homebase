# 只读数据卡（HB-046、HB-047）

最后核对：2026-12-13，v2.2.9。代码：`extension/core/datasrc.js`（页面里是 `HBData`）、`extension/core/net.js` 的 `maxBytes`、`extension/app.js` 的 `data` 模块（`dataEl`、`dataLoad`、`dataDraw`、`dataUpdate`）。HB-047 加了示例（`DATA_SAMPLES`、`dataEdit`）、日程（`HBData.parseIcs`）和本机密钥（`HBData.fill` / `secretIn`、`dataSecrets`）。测试：`tests/unit/datasrc.test.mjs`、`tests/unit/net.test.mjs`、场景 `data-card`、`data-samples`。

「数据卡」读一个网址的 JSON、文字或日程（ICS），用[自定义卡片](WIDGETS.md)的写法显示出来：读到的内容放在 `src` 里，比如 `{{ src.name }}`、`{ "list": "src.items", "item": … }`。它只读，不登录，不提交任何东西。

## 设置

| 设置 | 说明 |
|---|---|
| 数据地址 | 只能是 `http://` / `https://`，不能带用户名密码（`https://user:pw@…`），最长 500 个字符；要密钥的地方写 `{key}`（见下面「本机密钥」） |
| 内容格式 | JSON：`src` 就是读到的对象；文字：`src.text` 是全文，`src.lines` 是按行分开的数组（最多 500 行）；日程（ICS）：`src.events` 是接下来的日程（见下面「日程」） |
| 本机密钥 | 地址里的 `{key}` 用它代替；只存在这台电脑 |
| 多久更新一次 | 5 分钟、15 分钟、30 分钟（默认）、1 小时、3 小时、6 小时、1 天 |
| 显示更新时间 | 卡片底下写「更新于 N 分钟前」 |
| 怎么显示 | 自定义卡片的 JSON，用 `src` 读数据；默认显示 `title` / `name` / `full_name` 和 `description` / `summary`（文字格式显示第一行） |

## 权限和隐私

- **只申请这一个网站**：卡片先显示要访问的网站和「允许读取」按钮，点了才向 Chrome 申请这个网站（`https://网站/*`，可选权限）。没允许、拒绝了，卡片只显示说明，**不发请求**，主页其他部分照常。
- **请求不带你的身份**：不带 Cookie（`credentials: 'omit'`）、不带来源网址（`referrerPolicy: 'no-referrer'`），不加任何自定义请求头。所以它只能读公开的数据，或者地址本身就是钥匙的数据（私密日历地址、带 key 参数的接口）；需要登录的接口读不到，这是有意的。
- **隐私模式**（「停用 → 数据卡」，默认停用）：数据卡换成占位，不请求。
- **导入模板**：确认框列出数据卡要读的网站，和新闻模块一起（「新闻和数据卡要读取这些网站…」）；导入后同样要点「允许读取」才会读。

## 本机密钥（HB-047）

卡片的设置（包括数据地址）会随布局同步到别的电脑、导出到备份、分享成模板。所以密钥不能写在地址里：

- **地址里直接写了密钥就不读**：参数名是 `token`、`access_token`、`key`、`api_key`、`apikey`、`secret`、`client_secret`、`password`、`sig`、`signature`、`private_token` 等（不分大小写）且有值，或者路径里有私密日历常见的 `/private-<十六进制>`，卡片显示「地址里像是有密钥（…）」，不发请求。
- **写 `{key}` 代替**：比如 `https://calendar.google.com/calendar/ical/你的日历/{key}/basic.ics`、`https://api.example.com/v1/now?key={key}`，再把密钥填到编辑面板的「本机密钥」里。读的时候把 `{key}` 换成密钥（按网址规则编码）。
- **密钥存在哪**：本机 `storage.local` 的 `dataSecrets`（按卡片 id）。不在布局里，所以**不同步、不导出、不进备份、不进模板和截图**；缓存的键用带 `{key}` 的地址，也不含密钥。清空「本机密钥」就删掉；卡片删掉以后，下次打开页面时它的密钥也会清掉（只要卡片还在任何一个空间里就保留）。换一台电脑要重新填。
- `{key}` 只能在路径或参数里，不能在网站名里（不然申请的网站会跟着密钥变）；要 `{key}` 但没填密钥时，卡片提示去填，不发请求。

## 日程（ICS，HB-047）

内容格式选「日程（ICS）」时，`src` 是：

| 字段 | 说明 |
|---|---|
| `src.events` | 从今天 0 点起 60 天内的日程，按开始时间排，最多 100 条。每条：`title`、`start`、`end`（毫秒时间戳，配 `date` / `time` / `rel` 用）、`allDay`、`location` |
| `src.count` | 60 天内一共多少条（可能比 `events` 多） |

- 时间：带 `Z` 的按 UTC；`TZID=…` 和没写时区的按这台电脑的时区（不换算别的时区）；`VALUE=DATE` 是全天。
- 重复：`RRULE` 的 `DAILY`、`WEEKLY`（含 `BYDAY`）、`MONTHLY`、`YEARLY`，支持 `INTERVAL`、`COUNT`、`UNTIL`；`EXDATE` 去掉的那次不显示。不认识的重复方式只显示第一次。每月 31 号这类，没有那天的月份跳过。
- 不显示：`STATUS:CANCELLED` 的、今天之前已经结束的。
- 折行（下一行以空格开头）会接回去，`\,` `\;` `\n` 会还原。

## 从示例开始（HB-047）

编辑面板「从示例开始」有三个按钮，都会换掉「怎么显示」（可以撤销）：

| 示例 | 做什么 |
|---|---|
| GitHub 仓库 | 填「作者/仓库」（或者整个 GitHub 网址），地址设成 `https://api.github.com/repos/作者/仓库`，30 分钟读一次。显示仓库名（链接）、星数、简介、未关闭的问题数、复刻数、最近提交。用的是公开接口，不用登录、没有令牌；GitHub 对不登录的请求每小时最多 60 次 |
| JSON 数值 | 显示 `src.label`（或 `src.name`）、大号的 `src.value` 和 `src.unit`；地址自己填 |
| 日程（ICS） | 内容格式改成日程、1 小时读一次，显示接下来 5 条（日期、时间、标题）；地址自己填，私密地址用 `{key}` |

## 超时、大小、缓存、刷新

| 项目 | 值 |
|---|---|
| 超时 | 10 秒（包括读内容的时间） |
| 回应大小 | 最多 256 KB：先看 `Content-Length`，再边读边数，超过就停下不读，显示「内容太大（超过 256 KB）」 |
| 缓存 | 存在本机 `storage.local` 的 `dataCache`；单条超过 256 KB 不存；总共最多 40 条、2 MB，先丢最旧的 |
| 刷新 | 打开页面时缓存还在刷新间隔内就直接显示，不请求；过了就先显示旧的再去读。页面一直开着时，到了刷新时间自动重读 |
| 失败后再试 | 自动重读失败后，至少等 1 分钟再试（不会每秒请求）；「重试」按钮马上再读 |
| 同一个地址 | 同时只发一个请求 |

出错时只影响这张卡片：

| 情况 | 有旧数据 | 没有旧数据 |
|---|---|---|
| 超时、断网、连不上、服务器出错、内容看不懂（不是 JSON）、内容太大 | 显示旧数据，顶上注明「没有更新（原因）· 重试」 | 「数据读取失败：原因」和「重试」 |
| 显示方式写错 | 卡片里列出哪里写错（同自定义卡片） | 同左 |

电脑时间被往回调过、缓存的时间在未来超过 1 分钟时，当作过期重读。

## 例子

公开的 JSON 接口（比如 `https://api.github.com/repos/作者/仓库`）：

```json
{ "view": { "col": [
  { "row": [ { "text": "{{ src.full_name }}", "weight": "bold" }, { "text": "★ {{ src.stargazers_count | num }}", "tone": "muted" } ], "justify": "between" },
  { "text": "{{ src.description }}", "size": "s", "tone": "muted", "lines": 2 },
  { "text": "{{ src.open_issues_count }} 个未关闭的问题 · 更新于 {{ src.pushed_at | rel }}", "size": "xs", "tone": "muted" }
] } }
```

文字格式（每行一条）：

```json
{ "view": { "list": "src.lines", "max": 5, "item": { "text": "· {{ it }}", "when": "it | trim" } } }
```

日程（ICS）：

```json
{ "view": { "col": [
  { "text": "接下来", "weight": "bold", "size": "s" },
  { "list": "src.events", "max": 5, "empty": "最近没有日程", "item": { "row": [
    { "text": "{{ it.start | date:'M/D' }}{{ it.allDay ? '' : ' ' + (it.start | time) }}", "size": "s", "tone": "muted" },
    { "text": "{{ it.title }}", "size": "s", "lines": 1 } ], "gap": 8, "align": "baseline" } }
], "gap": 6 } }
```
