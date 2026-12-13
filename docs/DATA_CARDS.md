# 只读数据卡（HB-046）

最后核对：2026-12-13，v2.2.9。代码：`extension/core/datasrc.js`（页面里是 `HBData`）、`extension/core/net.js` 的 `maxBytes`、`extension/app.js` 的 `data` 模块（`dataEl`、`dataLoad`、`dataDraw`、`dataUpdate`）。测试：`tests/unit/datasrc.test.mjs`、`tests/unit/net.test.mjs`、场景 `data-card`。

「数据卡」读一个网址的 JSON 或文字，用[自定义卡片](WIDGETS.md)的写法显示出来：读到的内容放在 `src` 里，比如 `{{ src.name }}`、`{ "list": "src.items", "item": … }`。它只读，不登录，不提交任何东西。

## 设置

| 设置 | 说明 |
|---|---|
| 数据地址 | 只能是 `http://` / `https://`，不能带用户名密码（`https://user:pw@…`），最长 500 个字符 |
| 内容格式 | JSON：`src` 就是读到的对象；文字：`src.text` 是全文，`src.lines` 是按行分开的数组（最多 500 行） |
| 多久更新一次 | 5 分钟、15 分钟、30 分钟（默认）、1 小时、3 小时、6 小时、1 天 |
| 显示更新时间 | 卡片底下写「更新于 N 分钟前」 |
| 怎么显示 | 自定义卡片的 JSON，用 `src` 读数据；默认显示 `title` / `name` / `full_name` 和 `description` / `summary`（文字格式显示第一行） |

## 权限和隐私

- **只申请这一个网站**：卡片先显示要访问的网站和「允许读取」按钮，点了才向 Chrome 申请这个网站（`https://网站/*`，可选权限）。没允许、拒绝了，卡片只显示说明，**不发请求**，主页其他部分照常。
- **请求不带你的身份**：不带 Cookie（`credentials: 'omit'`）、不带来源网址（`referrerPolicy: 'no-referrer'`），不加任何自定义请求头。所以它只能读公开的数据；需要登录的接口读不到，这是有意的——卡片设置会随布局同步和导出，不能放密码或令牌。
- **隐私模式**（「停用 → 数据卡」，默认停用）：数据卡换成占位，不请求。
- **导入模板**：确认框列出数据卡要读的网站，和新闻模块一起（「新闻和数据卡要读取这些网站…」）；导入后同样要点「允许读取」才会读。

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

GitHub、JSON、ICS 的示例卡见 HB-047。
