# 自定义卡片（HB-045）

最后核对：2026-12-13，v2.2.9。代码：`extension/core/widget.js`（页面里是 `HBWidget`，Node 里可以 `require`），`extension/app.js` 里的 `widget` 模块（`widgetEl`、`widgetDom`、`WG_MSG`）。测试：`tests/unit/widget.test.mjs`、场景 `custom-widget`。

「自定义卡片」模块让你用一小段 JSON 写一张卡片：文字、大号数字、图标、进度条、链接、列表，内容可以用今天的日期和你自己写在卡片里的数据算出来。它**不是**网页代码：只认下面列出的元素、属性、表达式和格式，别的一律报错。

## 安全边界

- **不运行任何代码**：没有 `eval`、`new Function`、`innerHTML`；表达式由一个很小的解析器求值，只能做算术、比较和下面的格式。单元测试会检查 `widget.js` 里没有这些写法，也没有联网和定时器。
- **不联网**：卡片只读自己的 `data` 和当前时间。图片、远程脚本、样式表都不能写。链接只是可以点的 `<a>`，点开和其他链接一样按「点击网站」的设置打开，不会自动请求。
- **只有白名单里的元素和样式**：每种元素对应固定的标签和类名（`div`、`span`、`a`、`hr`），样式只能从固定的名字里选（`size`、`tone`、`weight`、`align`…），不能写 CSS。写进文字里的 HTML 原样当文字显示。
- **链接只能是 `http://` / `https://`**：写死的其他链接直接报错；用模板算出来的不是 http / https，就只显示文字，不变成链接。
- **不能碰原型**：表达式里不能用 `__proto__`、`constructor`、`prototype`；数据里也不能有这些键；只读对象自己的属性，`data.toString` 之类读出来是空。
- **有大小和计算量上限**（见下表）：超过的报错或截断，不会让页面卡住。

| 限制 | 值 |
|---|---|
| 整张卡片的 JSON | 8000 个字符 |
| 嵌套层数 | 8 层 |
| 写出来的元素 | 120 个 |
| 画出来的元素（列表展开后） | 400 个，多的不画 |
| 一段文字 | 300 个字符，里面最多 12 个 `{{ }}` |
| 一个表达式 | 200 个字符 |
| 列表 | 每个最多 50 项 |
| 数据嵌套 | 6 层 |
| 每次画的计算量 | 20000 步，超过显示「计算太多了」 |

写错的地方卡片上会直接列出来（最多 4 条，带位置，比如 `view.col[2].size：值不对，可以是：xs / s / m / l / xl / xxl`）；JSON 本身写错时给出第几行第几个字。导入的模板里有写错的卡片，导入前的确认框会提示「N 张自定义卡片的内容有问题」，导入后卡片自己显示原因。隐私模式下，自定义卡片和便签、文字一样藏起来（「自己写的内容」一类）。

## 格式

```json
{
  "v": 1,
  "data": { "goal": 12, "done": 5, "trip": "2027-02-06" },
  "view": { "col": [
    { "text": "{{ now | date:'M月D日 dddd' }}", "size": "s", "tone": "muted" },
    { "row": [ { "big": "{{ data.trip | until }}" }, { "text": "天后出发", "tone": "muted" } ], "gap": 6, "align": "baseline" },
    { "text": "读书 {{ data.done }} / {{ data.goal }} 本", "size": "s" },
    { "bar": "data.done", "max": "data.goal", "tone": "accent" }
  ], "gap": 8 }
}
```

顶层只能有 `v`（现在是 1）、`data`（自己的数据，纯 JSON）、`view`（要画的元素）。

### 元素

每个元素是只有一个「种类」键的对象：

| 种类 | 值 | 可以加的属性 |
|---|---|---|
| `text` | 模板 | `size`、`tone`、`weight`、`align`、`lines`（最多显示几行，1–6） |
| `big` | 模板（大号数字或短字） | 同 `text` |
| `icon` | 模板（emoji，最多 8 个字） | `size` |
| `row` / `col` | 元素数组（横排 / 竖排） | `gap`（0–32）、`align`（start center end stretch baseline）、`justify`（start center end between around）、`wrap` |
| `bar` | 表达式（进度，0–1） | `max`（表达式，给了就按 值 / max 算）、`tone`、`label`（模板，显示在上面） |
| `link` | `https://…` 或模板 | `label`（模板）、`size`、`tone`、`weight` |
| `list` | 表达式（数组） | `item`（每一项画成什么，里面用 `it` 和 `i`）、`empty`（空的时候显示的模板）、`max`（1–50）、`dir`（col / row）、`gap`、`wrap` |
| `hr` | `true` | |
| `space` | 0–48 | |

每个元素都可以加 `"when": "表达式"`，算出来是假（`false`、`0`、空文字、空数组、`null`）就不画。

`size`：xs s m l xl xxl。`tone`：default muted accent good warn bad。`weight`：normal bold。`align`（文字）：start center end。

### 模板和表达式

模板是文字里夹 `{{ 表达式 | 格式:参数 }}`。表达式可以用：

- 数字、`'文字'` 或 `"文字"`、`true` / `false` / `null`；
- 括号里也可以用格式：`(data.tasks | len) - 1`；
- 名字：`now`（现在：`now.year month day weekday hour minute second`，`now` 本身可以直接给日期格式用）、`data.xxx`、`src.xxx`（数据卡读到的内容，见 [DATA_CARDS.md](DATA_CARDS.md)；自定义卡片里是空）、列表项里的 `it`、`i`（从 0 开始）；数组用 `.序号`（`data.items.0`）；
- `+ - * / %`（有文字时 `+` 是接起来）、`< <= > >= == !=`、`&& || !`、`条件 ? 甲 : 乙`、括号。

算不出来（除以 0、文字乘数字、读不到的名字）就是空。

### 格式

| 格式 | 作用 | 例子 |
|---|---|---|
| `date:'格式'` | 日期（`YYYY YY MMMM MMM MM M DD D dddd ddd HH H hh h mm ss A`） | `now \| date:'YYYY-MM-DD'` |
| `time` | `HH:mm` | |
| `until` / `since` | 离那天还有 / 过了几天（按自然日）；`'MM-DD'` 表示每年的那一天，今年过了就算明年 | `'12-25' \| until` |
| `rel` | 「明天」「3 天后」「in 3 days」 | |
| `num:小数位` | 按语言加千分位 | `1234.5 \| num:1` |
| `pct:小数位` | 百分比 | `data.done / data.goal \| pct` |
| `fixed:位` `round` `floor` `ceil` `abs` `clamp:最小,最大` | 数字 | |
| `upper` `lower` `trim` `pad:宽度,字符` | 文字 | `now.minute \| pad:2` |
| `default:值` | 空的时候换成 | `data.city \| default:'—'` |
| `len` `first` `last` `join:分隔` `slice:起,止` | 数组和文字 | |
| `sum:'键'` `count:'键'` | 数组求和、数真的个数 | `data.tasks \| count:'done'` |
| `yesno:甲,乙` | 真就甲，假就乙 | |

用到 `now` 或 `until` / `since` / `rel` 的卡片每秒算一遍，结果变了才换内容；没用到的只在画页面时算一次。

## 更多例子

**今天的进度**

```json
{ "view": { "col": [
  { "text": "{{ now | date:'dddd' }}", "tone": "muted", "size": "s" },
  { "big": "{{ (now.hour * 60 + now.minute) / 1440 | pct }}" },
  { "bar": "(now.hour * 60 + now.minute) / 1440" }
] } }
```

**清单**

```json
{ "data": { "tasks": [ { "t": "交报告", "d": true }, { "t": "订机票" }, { "t": "买牛奶" } ] },
  "view": { "col": [
    { "text": "还有 {{ (data.tasks | len) - (data.tasks | count:'d') }} 件", "weight": "bold" },
    { "list": "data.tasks", "item": { "text": "{{ it.d ? '✓' : '○' }} {{ it.t }}" } }
  ] } }
```

`tone`、`size` 这些样式只能写固定的名字，不能用表达式；想按条件换样式，就写两个元素，各用 `when` 决定显示哪个。

**几个链接**

```json
{ "data": { "links": [ { "n": "日报", "u": "https://example.com/daily" }, { "n": "看板", "u": "https://example.com/board" } ] },
  "view": { "list": "data.links", "dir": "row", "gap": 12, "item": { "link": "{{ it.u }}", "label": "{{ it.n }}" } } }
```

## 以后

- 数据卡（HB-046，见 [DATA_CARDS.md](DATA_CARDS.md)）把读到的 JSON 或文字放进 `src`，用同样的元素和格式显示。
- HB-051（AI 生成布局）只能生成通过这里检查的卡片。
