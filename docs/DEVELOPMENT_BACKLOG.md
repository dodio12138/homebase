# Homebase — 开发 Backlog 与执行优先级

> 这是产品设计文档的执行清单，不是已实现功能列表。所有任务初始为待开发；先验证、后修改，优先保住现有用户数据及新标签页速度。

- 更新日期：2026-12-11
- 产品基线：Manifest v2.2.0，main commit `ffe48751c148bbc8dddeb326e0ef334e8cc2b541`（实际 Git tree `2ee9013f996a1093053df0c9386b337919e67278`）
- 产品定义、完整功能规格：[PRODUCT_ROADMAP.md](PRODUCT_ROADMAP.md)
- 维护方式：每次开发前读取本文件，确认所选任务依赖；完成后更新状态与关联 commit/PR，禁止把未经验证的任务标记为完成。

## 1. 优先级和工作规则

| 级别 | 定义 | 退出条件 |
|---|---|---|
| P0 | 发布门槛：数据完整性、稳定性、安全、性能、可维护性最低保障 | 必须有复现/回归证据；不因功能发布日期跳过 |
| P1 | 核心产品差异化：主题、编辑器、工作空间、命令面板和模板 | 完成对应产品验收；允许随着试用反馈调整顺序 |
| P2 | 高频体验完善与进阶扩展 | P0 已通过，且对应基础设施可用 |
| P3 | 实验、生态拓展、尚未验证的需求 | 先验证需求与技术/权限边界再实施 |

状态采用 TODO / DOING / BLOCKED / DONE / DEFERRED；HB-001、HB-007 已 DONE，其余 TODO，P3 为 DEFERRED 候选。S=0.5–1 个有效人日，M=2–3 人日，L=4–6 人日，XL=7+ 人日，实际以拆分后复估为准。ID 保留原产品文档 HB-001 至 HB-010 的语义，其他 ID 不代表执行顺序。

### 开发约束

- 不推倒现有模块树，不用大框架替换原生 JS；先抽离纯逻辑，再做逐模块迁移。
- 保持已有配置、模块 ID、用户书签、待办、便签、背景及模板兼容；升级前建立可恢复快照。
- 保留中英双语、原始书签栏、右键原生菜单、撤销重做等既有行为。
- 不自动更改浏览器默认搜索引擎，不默认开启追踪或广告；新增权限按需申请。
- 自定义组件、模板与 AI 配置只能导入经验证的数据，不得执行远程下载的脚本。
- 不依赖网络才能打开主页；网络组件失败不得导致白屏。
- 单次 PR 只解决一个可验收任务或紧密原子任务；勿混入大规模无关格式化。

## 2. 任务总表（按版本与依赖排序）

### A. v2.3 — 基础质量与发布门槛

| ID | 优先级 | 任务 / 主要位置 | 依赖 | 工作量 | 验收 |
|---|---|---|---|---|---|
| HB-001 | P0 | **DONE** · 配置与模块树测试 fixtures；新增 tests/ | — | S | 提供旧格式、v4、异常结构、深层树样本，可重复执行 |
| HB-002 | P0 | **DONE** · 抽离 tree/normalize 纯函数，保留原渲染；app.js → core | HB-001 | M | 查找、移动、复制、删除、防环、唯一 ID，原布局行为不变 |
| HB-003 | P0 | **DONE** · 旧主题迁移、schema 验证；norm/toV4/初始化（v2.2.1 修数据丢失，v2.2.2 完成其余部分，见 [PERF_BASELINE](PERF_BASELINE.md) §4） | HB-001,002 | M | 旧用户配色不被非预期覆盖；类型、深度、ID、字段及 URL 合规；迁移幂等 |
| HB-004 | P0 | **DONE** · 保存、快速关闭、多标签页/设备冲突；storage（v2.2.3，复现和规则见 [tests/README](../tests/README.md)） | HB-001 | M | 记录复现；编辑后刷新/关页不丢；冲突保留副本，不静默覆盖 |
| HB-011 | P0 | **DONE** · 同步预算、失败反馈及可靠队列；sync（v2.2.6，见 [SYNC.md](SYNC.md)） | HB-004 | M | 实测序列化字节、超限提示、离线重试、可选择关闭同步；本地状态完整 |
| HB-005 | P0 | **DONE** · 完整私有备份与导入校验（v2.2.4，清单见 [BACKUP.md](BACKUP.md)） | HB-003,004 | M | 恢复模块、模板、背景、头像等明确声明的数据；畸形导入不污染当前配置；分享排除项定义 |
| HB-012 | P0 | **DONE** · 安全模式/恢复入口、布局快照 MVP（v2.2.7，见 [RECOVERY.md](RECOVERY.md)） | HB-005 | M | CSS 或配置导致异常时可禁用 CSS、恢复最后有效布局；不删除其他数据 |
| HB-006 | P0 | **DONE** · 权限和隐私审计；manifest, PRIVACY.md（v2.2.5，矩阵见 [PERMISSIONS.md](PERMISSIONS.md)） | — | M | 记录每个权限用途、拒绝行为和域名；按需拆分合适权限；拒绝时核心功能可用 |
| HB-007 | P0 | **DONE** · 冷/热启动、复杂布局、断网基准；DevTools, tests/ | HB-001 | S | 记录固定环境和 P50/P95；100 模块、1000 入口、断网、网络错误场景的基线 |
| HB-013 | P0 | **DONE** · 按模块隔离渲染错误、网络超时与缓存（v2.2.8，见 [RELIABILITY.md](RELIABILITY.md)） | HB-007 | M | 单模块出错、超时或权限拒绝不影响搜索与其余模块；错误可见且能重试 |
| HB-014 | P0 | **DONE** · 基础无障碍和跨 OS 快捷键回归（v2.2.9，见 [ACCESSIBILITY.md](ACCESSIBILITY.md)） | HB-007 | M | 键盘焦点、Esc、Ctrl/Cmd、图标可读标签、深浅色和窄窗口通过检查 |
| HB-015 | P0 | **DONE** · CI 与打包核查；scripts/package.sh, CI（见 [RELEASE.md](RELEASE.md)） | HB-001,002,003,005 | M | 自动执行核心测试，验证 Manifest、zip 排除私有配置、无敏感信息 |
| HB-010 | P0 | **DONE** · 真实安装回归、商店发布材料（见 [RELEASE.md](RELEASE.md)、[KNOWN_ISSUES.md](KNOWN_ISSUES.md)） | HB-004,005,006,011,012,013,014,015 | M | Chrome 正常加载/更新，真实截图图标清楚，中英说明和隐私声明一致；记录已知问题 |

**v2.3 交付门槛：** 核心功能可离线使用；导入/迁移/更新不丢数据；权限拒绝有可理解降级；性能基线已记录；通过打包检查。发布仅在真实安装回归后进行。

### B. v2.4 — 视觉体验与编辑器

| ID | 优先级 | 任务 | 依赖 | 工作量 | 验收 |
|---|---|---|---|---|---|
| HB-008 | P1 | **DONE** · 主题/布局/内容解耦，定义 Theme schema（见 [THEMES.md](THEMES.md)） | HB-003,005 | M | 切换/撤销主题不改变布局、快捷入口、内容和原有模块覆盖（除用户选择覆盖） |
| HB-009 | P1 | **DONE** · 官方主题和 Recipe 预览 MVP（见 [THEMES.md](THEMES.md)） | HB-008 | M | 至少经典、Glass、Swiss/Terminal 三种真实可应用预设；截图与实际一致 |
| HB-016 | P1 | **DONE** · 主题库界面、主题导入导出（见 [THEMES.md](THEMES.md)） | HB-008,009 | M | 缩略图、预览、取消、应用、撤销、离线内置主题及兼容检查 |
| HB-017 | P1 | **做完，等真人试** · 首次安装三步引导（见 [ONBOARDING.md](ONBOARDING.md)；「一分钟内得到可用主页」要找人试，完成后本地存储的 onboard.secs 就是用时） | HB-006,009 | M | 可跳过；不强制历史权限；用户测试在一分钟内得到可用主页 |
| HB-018 | P1 | **DONE** · 编辑器属性常用/高级分层（见 [EDITOR.md](EDITOR.md)） | HB-002 | M | 新用户只见核心属性；高级项保留，不影响旧配置字段 |
| HB-019 | P1 | **DONE** · 结构树搜索、折叠、锁定、显隐（见 [EDITOR.md](EDITOR.md)） | HB-002,018 | M | 锁定节点不误拖；隐藏与锁定语义分离；选中可定位到画布 |
| HB-020 | P1 | **DONE** · 拖放反馈、容器高亮、插入位置（见 [EDITOR.md](EDITOR.md)） | HB-002,019 | M | 目标容器/位置明确；拒绝非法放置；取消拖放状态一致 |
| HB-021 | P1 | **DONE** · 窄屏预览、密度和可读性（见 [EDITOR.md](EDITOR.md)） | HB-008,018,014 | M | 结构树/属性不挤占画布；窗口变窄可预览，不破坏实际布局 |
| HB-022 | P2 | **DONE** · 样式复制、多选、批量对齐/分组（见 [EDITOR.md](EDITOR.md)） | HB-019,020 | L | 批量操作为单个可撤销事务；禁止非法跨层级移动 |
| HB-023 | P2 | **DONE** · 日夜主题规则（见 [THEMES.md](THEMES.md)） | HB-016 | S | 规则默认关闭；自动切换只影响主题，保留手动覆盖 |

**v2.4 验收：** 至少三套独立视觉主题；已有用户可以无损应用；首用可跳过；编辑器基础操作更易理解。

### C. v2.5 — 工作空间与日常生产力

| ID | 优先级 | 任务 | 依赖 | 工作量 | 验收 |
|---|---|---|---|---|---|
| HB-024 | P1 | **DONE** · Workspace schema、旧布局迁移（见 [WORKSPACES.md](WORKSPACES.md)） | HB-003,004,005,008,011 | L | 现有 v4 变为默认空间，保留节点 ID/内容及回退备份 |
| HB-025 | P1 | **DONE** · 工作空间切换器与 CRUD（见 [WORKSPACES.md](WORKSPACES.md)） | HB-024 | M | 创建/复制/重命名/切换/归档/恢复；重启保留活动空间 |
| HB-026 | P1 | **DONE** · 多空间选择性同步与冲突处理（见 [WORKSPACES.md](WORKSPACES.md)「多空间同步」） | HB-011,024,025 | L | 多空间超限明确处理；每空间修订号、冲突副本及选择同步 |
| HB-027 | P1 | **DONE** · Cmd/Ctrl+K 命令面板 MVP（见 [COMMAND_PALETTE.md](COMMAND_PALETTE.md)） | HB-002,014,025 | M | 本地搜索入口、书签、空间；上下/Enter/Esc 可用；不依赖历史权限 |
| HB-028 | P1 | **DONE** · 命令注册表、模糊搜索及最近使用（见 [COMMAND_PALETTE.md](COMMAND_PALETTE.md)） | HB-027 | M | 搜索与命令分组，1000 条本地入口响应测量；危险命令需确认 |
| HB-029 | P1 | **DONE** · Popup 快速添加目标空间/模块（见 [WORKSPACES.md](WORKSPACES.md)「从工具栏弹窗加到别的空间」） | HB-025 | M | 可选名称、目标和重复检测；兼容原快捷添加 |
| HB-030 | P1 | **DONE** · 标签、描述、自定义图标、智能收藏（见 [SHORTCUTS.md](SHORTCUTS.md)） | HB-029,006 | M | 本地收藏与原生书签来源可见；拒绝历史权限仍可使用手动标签 |
| HB-031 | P2 | **DONE** · 快捷入口组（批量打开，见 [SHORTCUTS.md](SHORTCUTS.md#入口组hb-031)） | HB-029 | S | 打开前预览、可取消单项、有限数量；不擅自关闭标签 |
| HB-032 | P2 | **DONE** · Workspace 时段切换（见 [WORKSPACES.md](WORKSPACES.md#按时间自动切换hb-032)） | HB-025 | M | 规则默认关闭，可手动覆盖，单次切换不丢编辑数据 |
| HB-033 | P2 | **DONE** · 继续工作/Session Shelf/稍后读（见 [SHELF.md](SHELF.md)） | HB-025,006,030 | L | 手动保存和恢复会话，明确将打开的 URL；权限按需，无网页正文上传 |

**v2.5 验收：** 两个以上独立空间能正常保存、切换、导入和恢复；统一命令面板可在无历史权限状态下使用；同步与数据隔离通过回归测试。

### D. v2.6 — 模板、Recipe 与分享

| ID | 优先级 | 任务 | 依赖 | 工作量 | 验收 |
|---|---|---|---|---|---|
| HB-034 | P1 | **DONE** · 主题/布局/组件三个模板 schema（见 [TEMPLATES.md](TEMPLATES.md)） | HB-003,008,024 | M | 版本、兼容、类型、权限及样式数据验证；未知模块可提示 |
| HB-035 | P1 | **DONE** · 私有备份 vs 匿名分享导出（见 [BACKUP.md](BACKUP.md#完整备份和分享布局hb-035)） | HB-005,034 | M | 默认排除私人链接、内容、头像、历史、token；导出预览，并支持私有备份 |
| HB-036 | P1 | **DONE** · 模板导入预览与原子应用（见 [BACKUP.md](BACKUP.md#导入)） | HB-034,035,012 | M | 导入前显示改动；失败不改变当前布局；一键撤销/恢复 |
| HB-037 | P1 | **DONE** · 官方 Recipe（研究/开发/工作/极简）（见 [THEMES.md](THEMES.md#主页配方recipehb-009hb-037)） | HB-016,034,036 | M | 每套可离线安装，示例内容不含个人数据；允许独立替换内容 |
| HB-038 | P1 | **DONE** · 官方静态索引与模板目录（见 [THEMES.md](THEMES.md#官方模板目录hb-038)） | HB-034,036,037 | M | 静态 JSON 包含预览、作者、版本、许可、兼容信息；无远程执行代码 |
| HB-039 | P2 | **DONE** · 隐私/演示模式（见 [PRIVACY_MODE.md](PRIVACY_MODE.md)） | HB-035 | M | 一键隐藏私人数据，停用指定网络组件；退出可恢复 |
| HB-040 | P2 | **DONE** · 布局截图分享（见 [PRIVACY_MODE.md](PRIVACY_MODE.md#布局截图分享hb-040)） | HB-039 | M | 分享前确认，截图不泄漏被隐藏数据；允许仅导出预览 |
| HB-041 | P2 | **DONE** · 模板/空间版本历史与命名快照（见 [RECOVERY.md](RECOVERY.md#命名的版本hb-041)） | HB-012,024,036 | M | 保存/比较/恢复单空间版本，可保留恢复前副本 |
| HB-042 | P3 | 社区投稿、审核及反馈机制 | HB-038 | L | 先静态仓库贡献流程，许可/隐私与内容安全审核；未验证需求不做 SaaS |

**v2.6 验收：** 从零安装官方 Recipe、定制、匿名导出、预览导入的完整闭环；模板不隐含私人数据或远程脚本。

### E. v3.0 — 可扩展架构与高级组件

| ID | 优先级 | 任务 | 依赖 | 工作量 | 验收 |
|---|---|---|---|---|---|
| HB-043 | P2 | **DONE** · Module Registry / 生命周期（见 [MODULES.md](MODULES.md)） | HB-002,013,024 | L | 以 clock/text/RSS 试点；defaults/fields/render/update/dispose 一致，既有模块正常 |
| HB-044 | P2 | **DONE** · 局部渲染与异步占位（见 [MODULES.md](MODULES.md#一起画和局部重画hb-044)） | HB-007,013,043 | L | 用基准对比编辑/首开；网络结果延迟不阻塞本地模块；无显著回归 |
| HB-045 | P2 | **DONE** · 受限声明式自定义 Widget（见 [WIDGETS.md](WIDGETS.md)） | HB-034,043 | XL | 只接受白名单布局、属性、数据表达/格式；无 eval、远程 JS；有大小/深度限制 |
| HB-046 | P2 | **DONE** · 只读数据卡基础设施（见 [DATA_CARDS.md](DATA_CARDS.md)） | HB-006,013,043 | L | 授权域名、超时、缓存、响应大小、刷新及错误状态；拒绝权限不影响主页 |
| HB-047 | P2 | **DONE** · GitHub 公共数据/JSON/ICS 示例卡（见 [DATA_CARDS.md](DATA_CARDS.md#从示例开始hb-047)） | HB-046 | L | 可显示公开仓库状态/日程/数值；无必须账号登录；token 不进入分享/同步 |
| HB-048 | P2 | **DONE** · 动态背景：轻动画与可见性节能（见 [THEMES.md](THEMES.md#动态背景hb-048)） | HB-007,016 | M | CSS 动画/粒子可关闭，隐藏时暂停，遵循减少动态设置，静态回退 |
| HB-049 | P2 | **DONE** · 本地视频与内置 Shader 预设（见 [THEMES.md](THEMES.md#动态背景hb-048hb-049)） | HB-048 | L | 资源可删除，低功耗回退，无远程运行逻辑，快速打开未显著回归 |
| HB-050 | P2 | **DONE** · 阅读台、项目卡、轻量专注计时（见 [DESK.md](DESK.md)） | HB-043,033 | M | 本地内容可编辑；专注计时基于时间戳；不增加默认弹窗 |
| HB-051 | P3 | **DONE** · AI 自然语言生成布局 JSON（见 [AI_LAYOUT.md](AI_LAYOUT.md)） | HB-034,036,045 | L | 默认不用 AI，不上传个人数据；用户预览/确认；仅允许 schema 验证后的数据 |
| HB-052 | P3 | 习惯追踪 **DONE**（见 [HABIT.md](HABIT.md)）；像素宠物、天气景观 **待定**（要按试用反馈拆分，等试用以后再定。2026-12-15 天气景观做过一版：先是 2D 画布画的平面风景，效果太简单；又换成 WebGL 着色器画，云、山、雨雪、闪电都有，450×180 的卡片每帧约 3.5 毫秒显卡时间。试过以后决定先不用，没有合进来。要再做时注意：噪声哈希不能用 `fract(大数)` 那种写法，显卡上相邻格子对不上会出方块） | HB-043,048 | L | 可选模块，性能开关，遵循本地优先；按试用反馈拆分 |
| HB-053 | P3 | **研究完成** · Edge/Firefox 兼容及侧栏 Companion 研究（见 [BROWSERS.md](BROWSERS.md)；实测和上架要注册账号、装浏览器，等你决定） | HB-043 | XL | 先验证 API 和权限/商店规则；不影响 Chrome 主线 |

**v3.0 验收：** 模块生命周期稳定；声明式组件可被安全导入；数据卡及动态背景是独立可选能力，不使基础主页依赖网络或持续动画。

## 3. 立即执行的首轮 Sprint

首轮重点是建立可信基线和消除配置损坏风险；不承诺一次完成所有 P0。按有效人日规划 5–8 人日的第一批，再根据测试结果安排剩余 P0。

| 顺序 | 任务 | 最小交付 |
|---|---|---|
| 1 | HB-001 + HB-007 | 固定当前 v2.2.0 行为、基础 fixtures、性能/离线记录 |
| 2 | HB-002 | 抽离树函数、基本单元测试；不改变 UI |
| 3 | HB-003 | 迁移回归，修复非预期主题重置；异常配置验证 |
| 4 | HB-004 | 测试快速关页、多标签并发保存，记录问题并优先解决数据丢失 |
| 5 | HB-005（设计/测试部分） | 备份包含/排除字段清单，导入原子性测试 |
| 并行可做 | HB-006 | 权限矩阵、文档一致性审查，别无证据地删权限 |

下一批补完 HB-005、HB-011、HB-012、HB-013、HB-014、HB-015、HB-010，确认 v2.3 门槛再进入 HB-008。

### 推荐单个开发任务模板

```text
Task: HB-xxx — 标题
Priority: P0/P1/P2/P3
Status: TODO
Dependencies: HB-xxx
Goal: 一句话用户价值
Scope: 本次允许改动的文件/功能
Implementation: 迁移和技术步骤
Acceptance: 可重复测试与预期结果
Compatibility: 历史配置、语言、权限、回退
Evidence: test/截图/性能对比/PR
```

## 4. 版本发布与 Done 标准

每项任务只有满足以下条件才标记 DONE：

- 所有依赖已完成，或替代路径有记录。
- 实际实现符合验收，而不是仅新增 UI 或空占位。
- 对应的测试通过；需人工验证的记录 Chrome/OS、配置和结果。
- 未引入数据丢失、迁移破坏、隐私泄露、明显的性能回归。
- 新增用户可见文本有中英双语；已有原生浏览器习惯不被破坏。
- 文档、权限与隐私声明在需要时同步更新；无密钥/用户私有数据进入仓库。
- 记录关联 commit/PR 与测试证据；版本仅在阶段门槛通过时发布。

## 5. 当前最重要的产品取舍

1. v2.3 不加入新组件，只稳定基础。重构分批执行，不一次性换框架。
2. 先证明主题与内容分离、基础编辑体验，再做空间/模板生态。
3. 命令面板与 Workspace 以本地 MVP 起步，不依赖 SaaS、AI 或新登录系统。
4. 不为社区开放任意远程脚本；模板和组件是声明式配置。
5. 推迟广告、订阅、多人协作、通用自动化和大型应用内 AI 对话。
6. 定期回看产品路线图；任务编号固定，优先级可调整，已实施以实际测试记录为准。

## 6. 进度记录

| 日期 | 事件 | 结果 |
|---|---|---|
| 2026-12-11 | 创建产品路线图及初始开发 Backlog | 规划建立；所有开发任务尚未实施，不代表代码存在故障或发布已完成 |
| 2026-12-11 | HB-001 完成：tests/ 回归测试（无头 Chrome + 模拟 chrome API，无 npm 依赖），19 个样本 | `node tests/run.mjs`：18 通过、1 个已知问题、0 失败，连续两次一致；快照在 tests/fixtures/snapshots/ |
| 2026-12-11 | HB-007 完成：tests/bench.mjs，8 个场景 × 冷/热各 15 次 | 基线与环境见 [PERF_BASELINE.md](PERF_BASELINE.md)；断网 / 500 / 慢网不阻塞主页 |
| 2026-12-11 | 测试中发现的问题 | HB-003：kids 非数组 → 启动中断并在约 3 秒后用默认布局覆盖本地和同步存储（数据丢失）；无 v23 标记时主题被重置；重复 ID、字段类型、非容器根节点未校验。HB-013：网络错误显示原始英文错误，天气不检查 HTTP 状态，无重试、无超时。HB-044：1000 书签热启动比冷启动慢，待真实环境确认 |
| 2026-12-11 | v2.2.1：先行修复 HB-003 中的数据丢失路径 | norm() 容忍非数组 kids、非对象 lay；读不了的布局备份到 layoutBroken、显示默认布局且不自动保存 / 同步；同步版本坏了退回本地；启动完成前不收发同步。新增样本 deep-overflow-5000、sync-broken-newer；旧代码上 4 个样本失败，修复后 21/21 通过。HB-003 其余部分（主题重置、ID 和字段校验）仍 TODO |
| 2026-12-11 | HB-002 完成：模块树纯函数抽到 extension/core/tree.js | app.js 的 norm / walk / locate / dup / remove / moveBy / moveNode / wrapInBox / unwrap 改成调用 core，函数名和行为不变。单元测试 27 个全过（含 2000 次随机操作不变量）；新增页面内编辑器用例 editor-ops；回归 22/22 通过且所有快照不变，连跑两次一致；基准无明显变化。顺带修复：拖到已不存在的目标时，原来会先把模块从树里摘掉再出错 |
| 2026-12-11 | HB-003 完成（v2.2.2）：extension/core/schema.js | 主题迁移只换还停在 v2.3 前默认值（跟随系统 + #3a6df0）的配色，用户选的深色、强调色、背景保留；读取时校验：嵌套 ≤ 256 层（不递归检查）、按默认值修正字段类型、page 的枚举字段、ID 缺少 / 重复 / 类型不对 / 与根重名时换新、根不是容器时包进根容器、清空 javascript: / vbscript: / data: 地址。修正分 safe / save / lossy 三级：lossy 先把原数据备份到 layoutBackup 再保存，save 直接保存，safe 不保存。单元测试 43 个；新增样本 v4-old-theme-defaults、unsafe-urls；新增通用检查「页面上没有危险链接」「刷新后读取不再需要修正」；旧代码上 5 个样本失败，现在 24/24 通过；基准无变化 |
| 2026-12-11 | HB-004 完成（v2.2.3）：关页前保存、冲突保留副本 | 测试环境支持同一上下文开多个标签页（共用模拟存储、跨标签页 onChanged）、像用户一样关标签页。8 个场景在 v2.2.2 上全部复现丢失：关页 / 刷新丢掉刚打的字、关页时没推送同步、两个标签页互相覆盖、编辑中的标签页退出后显示旧内容、没推送的改动被同步来的版本覆盖（运行中和打开时）。修复：pagehide / 切走时立刻保存并推送；规则是「最后保存的生效，另一份存进 layoutConflicts（最多 10 份）并提示，可一键换过去、可撤销」；编辑中或有没保存的改动时，不采用别处的更新，退出编辑时再采用；新增 syncPushedAt 记录推送时间，用来判断有没有没推送的改动。8 个场景全部通过，回归 32/32 连跑两次一致；新旧代码交替跑基准，启动时间相同。已知限制：两个标签页在几毫秒内同时保存时仍可能检测不到；关页时写入在真实 Chrome 里还要手动确认；副本列表界面留给 HB-012 |
| 2026-12-11 | HB-005 完成（v2.2.4）：extension/core/backup.js、docs/BACKUP.md | 备份加入头像，定义包含 / 不包含 / 分享时去掉的字段。5 个场景在 v2.2.3 上全部复现问题：头像没备份；别的应用的文件、单个模块的文件被当成备份导入；远程背景图地址和坏模板被存下来，模板列表打不开；写入失败时导入了一半；导入不能撤销。修复：导入前完整校验；布局、图片、模板和导入前的备份一次写入，成功后才换掉页面；提示里可以撤销整个导入；启动时过滤坏模板；import.local.json 走同样的校验。单元测试新增 14 个（共 57 个）；回归 37/37 连跑两次一致；新旧代码交替跑基准没有差别 |
| 2026-12-11 | HB-006 完成（v2.2.5）：docs/PERMISSIONS.md | 逐项对照代码写了权限矩阵：用途、缺少或拒绝时的行为、会访问的外部地址。按证据调整：history、topSites 改成可选权限（安装时不再提示读取浏览记录），在搜索模块设置和「最常访问」模块里点「允许」才请求；去掉 open-meteo 的两个主机权限（接口返回 ACAO *，真实扩展页面里不带权限请求返回 200）。在真实 Chrome 里用 Extensions.loadUnpacked 验证：v2.2.4 原地升级后 history、topSites 仍保留，全新安装没有这两个权限、API 是 undefined。新增 3 个权限场景（缺少 API、拒绝 RSS 权限、允许 / 拒绝可选权限）。README、商店说明、PRIVACY.md 同步更新；商店说明里漏掉的图标请求和 gstatic 也补上了 |
| 2026-12-11 | HB-011 完成（v2.2.6）：extension/core/sync.js、docs/SYNC.md | 同步的编码、大小计算、错误分类、重试间隔拆到 core/sync.js。写之前先算大小，超过上限不写（原同步数据不变）并只提示一次，变小后自动恢复；写入失败按类型重试（限流等窗口过去，其他错误逐步拉长），连续失败 3 次提示；同步设置里显示已用 KB / 100 KB、上次同步时间、「立即重试」。在真实 Chrome 158 扩展页面里核对：估算的字节数和 getBytesInUse 逐字节一致；还发现 Chrome 实际的错误信息是 Resource::kQuotaBytes 这种写法，和文档不同，已兼容。模拟环境按真实配额和错误信息拒绝写入；新增 3 个场景（sync-too-big、sync-retry、sync-off），前两个在旧代码上失败；单元测试 7 个 |
| 2026-12-11 | HB-012 完成（v2.2.7）：docs/RECOVERY.md | 复现：自定义 CSS 可以把整个页面连同编辑按钮藏起来，没有任何恢复入口；启动时的意外错误让页面一片空白；「恢复默认」直接删掉背景图，刷新后布局也找不回。新增安全模式（?safe、工具栏弹窗入口、连续两次启动未完成时自动进入）：不套用自定义 CSS、不隐藏编辑按钮，提示条可停用 CSS（保留内容，新增 page.cssOff）、打开以前的版本、退出。启动出错时显示原因和恢复入口，不写存储。布局快照存在 layoutSnapshots（最多 10 份）：打开时（间隔 ≥30 分钟）、套用模板 / 恢复默认 / 导入 / 恢复之前；恢复默认那份带背景图；「更多 → 以前的版本」可恢复并撤销。4 个场景在旧代码上全部失败，新代码通过；快照规则 5 个单元测试；启动速度不变（快照在第一屏之后） |
| 2026-12-11 | HB-013 完成（v2.2.8）：extension/core/net.js、docs/RELIABILITY.md | 复现：一个模块的渲染一直不结束时，整页停在那里，之后的更新也全部卡住；报错的模块失去 data-id，编辑时选不中、删不掉；天气 500 时显示 JSON 解析的英文错误，新闻显示「HTTP 500」，都没有重试；服务器不回应时一直「正在获取」；断网时打的词被记成「没有联想」，恢复后也不再联想。修复：模块渲染按模块隔离（报错显示原因和重试，3 秒未完成先占位）；HBNet.fetchChecked 统一超时（天气、新闻 8 秒，联想 3 秒）、检查状态码、把失败分成 6 类并给出中英文说明；有缓存时显示旧数据并注明没有更新和时间；联想只在成功或服务器明确回应时记结果。测试环境新增 hang 网络模式、中途切换网络；3 个场景在旧代码上全部失败；单元测试 7 个。断网、500、延迟 5 秒时就绪时间不变 |
| 2026-12-11 | HB-014 完成（v2.2.9）：tests/harness/a11y.js、docs/ACCESSIBILITY.md | 检查工具注入每个测试页面：可读名称、alt、焦点框、WCAG 对比度、横向溢出。复现：编辑侧栏约 150 个输入框没有名称；默认主题色上的白字 3.3:1、侧栏灰字 3.7:1；便签、待办、今日专注没有键盘焦点框；结构树不能用键盘选中，侧栏重画后焦点丢失；中文输入法选词时按回车就提交了待办和今日专注；Windows 上快捷键提示写 ⌘。全部修复，4 个场景在旧代码上失败。另外排查 save-close-fast 偶发失败（约 20%）时发现：启动期间别的标签页写入的更新被忽略，之后保存会覆盖它且不留副本（已修复，新场景 tabs-write-during-boot）；测试环境的跨标签页通知在页面先读取过新数据时会丢（已修复，60 次无失败） |
| 2026-12-11 | HB-015 完成：scripts/check.mjs、scripts/package.sh、.github/workflows/ci.yml、docs/RELEASE.md | check.mjs 检查 Manifest（版本格式、引用文件、图标尺寸、本地化、商店字数、CSP）、每个权限在 PERMISSIONS.md 有说明、远程/内联脚本和 eval、JS 语法、英文翻译、仓库里的密钥/邮件地址/本机路径/私钥文件、import.local.json 的网址没进代码；--zip 检查包只含跟踪的扩展文件。package.sh 改成只打包 git 跟踪的文件（以前靠排除规则，私有文件改名就会进包）。在仓库副本里制造 17 种问题全部被检查出来；场景测试在 UTC、美西时区下 55/55。第一次 CI 运行（42529b6）在 Linux 上 53/55：测试工具在 Node 24 里 JSON.stringify 5000 层数据栈溢出（Node 25 不会，扩展本身不受影响），改用不递归的 tests/lib/json.mjs，本机关掉新实现模拟 Node 24 后 55/55 |
| 2026-12-12 | HB-010 完成：tests/install.mjs、store/shots.mjs、store/icon-128.png、docs/KNOWN_ISSUES.md、PRIVACY.md 中文版 | 真实 Chrome 里安装 zip：新标签页被替换、页面和弹窗无报错、只有必需权限；从 1.0.0 / 2.1.0 / 2.2.4 原地升级：便签和主题色保留、换成新格式、有快照、history / topSites 权限保留（4/4，连续两次；坏包 4/4 失败），并加进 CI。商店截图用示例数据重拍（旧图是 v2.1.0 的配色）；商店图标补上 16 px 透明边距。核对发现并改正：listing 简介和扩展 extDesc 不一致、README 和隐私声明没说明浏览记录是可选权限、隐私声明里的选项名和界面不符、Edge 未测却写「可用」、ACCESSIBILITY.md 说不能用键盘排序（其实有上移 / 下移按钮）。check.mjs 新增商店材料一致性检查（5 种故障都能发现）。所有 P0 完成，扩展代码没有改动，版本仍是 2.2.9 |
| 2026-12-12 | HB-008 完成：extension/core/theme.js、docs/THEMES.md | 主题只管视觉字段（配色、字体、圆角、毛玻璃、背景、整页部件颜色），模块树、模块自己的颜色、自定义 CSS 和其他设置不变；主题没写的字段用默认值，先换 A 再换 B 等于直接换 B。编辑 › 页面 › 主题：4 个内置主题（默认、夜间、纸张、毛玻璃），换之前存「以前的版本」，一次撤销完全换回；用着背景图片时默认保留；可选同时清除模块颜色。主题文件格式 v1 和校验（颜色只接受安全写法，不能借颜色注入 CSS），导入导出界面留给 HB-016。测试：单元 11 个；场景 theme-apply-undo / theme-module-colors / theme-background-image / theme-contrast。故意改坏 6 处（改动自定义 CSS、不存以前的版本、默认清除模块颜色、不保留背景图、分两次保存、深色主题用太浅的强调色），各自被对应测试抓到。写测试时发现：按下状态的按钮（含已有的「窄屏预览」）文字对比度 2.83，已改；浅强调色在深色模式下白字只有 3.6，内置主题已避开，用户自选强调色的情况记入 KNOWN_ISSUES。单元 90、场景 59/59（含模拟 Node 24）、发布检查通过；典型布局冷启动 P50 新旧交替各两轮 137/134 → 140/134 ms，无变化。扩展版本没改（v2.3 / v2.4 的版本号由你决定） |
| 2026-12-12 | HB-009 完成：extension/app.js（pageLook、themeThumb、RECIPES）、core/theme.js、docs/THEMES.md | 内置主题 7 个：新增经典（接近 Chrome）、瑞士网格、终端，每个有一句说明。主题卡片带预览图：预览图和页面共用 pageLook 和同一条 CSS 规则，theme-preview-matches 逐个比较预览和套用后的配色模式、背景和 9 个 CSS 变量。主页配方 3 个（专注 = 纸张 + 极简、仪表盘 = 毛玻璃 + 卡片仪表盘、开发 = 终端 + 左右分栏）：一次改动、存以前的版本、一次撤销。主题文件里主题色、强调色、背景色改为只收 #rrggbb。对比度检查改为按真实页面背景（含渐变的每个颜色）计算，因此发现毛玻璃主题渐变上的次要文字 3.27，已调亮。测试：单元 13 个；场景 theme-preview-matches、recipe-apply-undo，theme-contrast 扩到 7 个主题并检查说明的英文。故意改坏 6 处（预览图漏掉部件颜色、预览图缺深色默认值、配方不存以前的版本、配方分两次保存、毛玻璃次要文字用回默认灰、主题色接受 rgb()），各自被抓到。单元 92、场景 61/61（含模拟 Node 24）、真实安装 4/4、发布检查通过；典型布局冷启动 P50 新旧交替 30 次各两轮 134/136 → 137/137 ms，无变化。扩展版本没改 |
| 2026-12-12 | HB-018 完成：extension/app.js（ADV_LAY、ADV_CONTENT、ADV_PAGE、splitTier、advToggle）、docs/EDITOR.md | 模块属性和页面设置分「常用 / 高级」：常用只含内容、尺寸、对齐、间距、颜色，其余放进默认收起的「高级设置」（带 aria-expanded，展开状态记在本机）。只改显示，不改配置：高级项照常保存和生效；收起时显示「N 项已改」。典型布局里收起时 9–20 项，展开后和以前一样 15–28 项。写测试时发现展开后高级「内容」项没画出来（嵌套数组只展开一层），已改。测试：场景 editor-tiers（每种模块、页面设置；另用写死的清单核对定位、类名等不在常用里）。故意改坏 6 处（定位放回常用、展开后漏画布局高级项、已改数量不算布局、不记住展开、自定义 CSS 放回常用、去掉 aria-expanded），各自被抓到。单元 92、场景 62/62（含模拟 Node 24）、真实安装 4/4、发布检查通过。启动流程没改（只多读一次 localStorage），没有重跑性能基准。扩展版本没改 |
| 2026-12-12 | HB-016 完成：extension/core/theme.js（classify、libraryEntry、cleanLibrary、entryFile）、core/backup.js（myThemes）、extension/app.js（主题库一节）、docs/THEMES.md | 编辑 › 页面 › 主题加了「我的主题」：把当前外观存成主题（不改布局，不重复存）、点卡片换上（能撤销）、导出、删除（能撤销）；「导出当前外观」。导入主题文件先识别和校验（备份、模块、更新版本、坏文件给出说明），再整页预览：只换看到的样子，不改配置、不保存、不写 boot 缓存；Esc、取消、改布局、退出编辑都回到原样；「应用」和点主题一样能撤销，并存进我的主题；丢掉的字段列在预览条里。我的主题存在本机（myThemes，最多 50 个，不同步），进完整备份，别的标签页跟着更新。测试：单元 5 个（classify、libraryEntry、cleanLibrary、entryFile、备份里的 myThemes）；场景 theme-library、theme-import-preview。故意改坏 15 处（预览改了 page、预览写 boot 缓存、保存不结束预览、Esc 不取消预览、退出编辑不结束预览、应用不去重、导入不校验、备份不带主题、导入备份不读主题、别的标签页不更新、存主题时也存布局、删除撤销无效、错误说明没有 role=alert、内置主题也能存成我的主题、预览条对比度不足），各自被抓到。截图检查时发现预览条在窄窗口挡住侧栏顶部，改成窄窗口放到底部。单元 97、场景 64/64（含模拟 Node 24）、真实安装 4/4、发布检查通过；典型布局冷启动 P50 新旧交替两轮 161/176 → 162/175 ms，无变化。扩展版本没改 |
| 2026-12-12 | HB-019 完成：extension/core/tree.js（isLocked、pathTo、lockOf、lockedIn、lockBlocker、moveBlocker）、extension/app.js（结构树、锁定）、docs/EDITOR.md | 结构树加了搜索（名称、类型；只显示命中的行和外层，高亮、计数；回车选中第一个，Esc 只清空搜索）、折叠（只记在本机 localStorage.hbTreeFold，不进配置）、锁定（lay.lock，只在锁定时写；锁定的模块和锁定容器里的模块不能拖动、移动、删除、拆开，也不能往里放；设置和内容照常能改；被挡住时提示原因并可直接解锁），和隐藏是两个独立开关；点结构树的一行，画布滚到那个模块并闪一下（在别的分页会先切过去）；在画布上选中会展开外层；方向键、Home / End 导航。顺带修了选中行对比度不够（2.83，HB-014 没覆盖）和隐藏行对比度不够；图标改成解析一次再复制。证据：单元 101 通过（新 4 个）；场景 66/66（新 tree-lock、tree-search-fold），模拟 Node 24 完整跑了三次都通过；真实安装 4/4；发布检查通过；故意改坏 25 处全部抓到；打开新标签页速度不变，编辑时选中一个模块慢 1.5–3 ms（数字见 EDITOR.md） |
| 2026-12-12 | HB-020 完成：extension/core/tree.js（planMove）、extension/app.js（拖放）、docs/EDITOR.md | 画布和结构树共用一套拖放状态和落点规则（HBTree.planMove），可以互相拖。拖动时鼠标旁边写清会放到哪里（「放到「天气」后面」「放进「右侧」」「作为新的一页放进「分页」」）和「在「主体」里，第 N 个」；画布上画插入线、框出接收的容器，结构树标出行和接收的容器；原地不动写「位置不变」，放进自己里面、锁定的容器写原因，都不能放，放下不改也不进撤销；拖到画布和结构树以外不能放。放下按最后显示的落点移动。Esc、放在别处、拖出窗口后提示和状态全部清掉。另外：点手柄没拖起来就松开，模块不再一直可拖；自由定位拖到一半按 Esc 回到原处；只是选中模块就多一步撤销（颜色面板写空的 colors）已修。证据：单元 103 通过（新 2 个，其中随机 3000 次核对落点和实际移动一致）；场景 67/67（新 drag-feedback，用 CDP 真实拖动），模拟 Node 24；真实安装 4/4；发布检查通过；故意改坏 21 处全部抓到；每次 dragover 0.4–0.5 ms，打开新标签页和编辑模式速度不变。键盘把模块移进别的容器仍未做（KNOWN_ISSUES）。测试本身：theme-preview-matches 在机器忙时偶发失败（页面背景 0.35 秒的颜色过渡没走完就读颜色），改成读之前先结束过渡；把等待缩到 50 ms 时改前必失败、改后通过 |
| 2026-12-13 | HB-021 完成：extension/app.js（realPageWidth、预览宽度、编辑面板收起）、docs/EDITOR.md | 复现：窗口 1024 及以下时一进编辑就变成窄屏排列（编辑的和实际看到的不一样），900 以下画布只剩 227–526 px。修复：是不是窄屏排列按页面实际宽度算（编辑时把面板占的宽度加回来）；面板可以收起成 50 px 的窄边（展开、撤销、重做、完成），点过记在本机 hbSideMin，没点过时窗口窄于 900 自动收起；「预览宽度」实际 / 900 / 600 / 390 放进页面设置的常用里，只改编辑时看到的宽度，不改配置、不进撤销，放不下的宽度不能选，窗口变窄放不下时自动退出；面板文字不小于 11.5 px（以前最小 10 px）。证据：新场景 editor-width（8 种窗口宽度），改之前的代码上复现；单元 103；场景 68/68（模拟 Node 24）；真实安装 4/4；发布检查通过；故意改坏 21 处全部抓到；打开新标签页和编辑速度不变 |
| 2026-12-13 | HB-022 完成：extension/core/tree.js（siblingSet、groupNodes、dupNodes、removeNodes、batchBlocker、copyStyle、pasteStyle）、extension/app.js（多选、批量操作面板、复制样式）、docs/EDITOR.md | 新功能：编辑时按住 Shift / ⌘ / Ctrl 点画布或结构树（结构树里也可以 Shift+回车）多选同一个容器里的模块，跨容器不能多选；多选时右侧可以包进新容器、复制、删除（也可以按删除键）、锁定、隐藏、对齐、占几列、粘贴样式，每个操作是一步撤销，有一个被锁挡住就整批不做；复制样式（⌥⌘C / ⌥⌘V）只带卡片、内边距、磨砂、颜色、内容对齐和 CSS 类名，不带位置、尺寸、外边距、隐藏、锁定；Esc 先结束多选再退出编辑。证据：单元 108（新 5 组）；新场景 multi-select（真实的 Shift 点击和快捷键）；场景 69/69（模拟 Node 24）；真实安装 4/4；发布检查通过；故意改坏 31 处全部抓到（第一版漏 2 处，加强测试后抓到）；打开新标签页和编辑速度不变 |
| 2026-12-13 | HB-023 完成：extension/core/theme.js（cleanRule、slotAt、nextSwitch、dueSlot、ruleThemeFile）、extension/app.js（日夜自动切换）、docs/THEMES.md | 新功能：编辑 › 页面 › 主题里的「日夜自动切换」，默认关闭、没打开过不写进布局；按系统深浅色或按时间（可跨午夜）分白天和夜间，各选一个内置主题或我的主题（我的主题存副本，换电脑、删掉后照样能用）；只在时段变了时切换，所以手动换的主题保留到下一次切换，提示条里能「换回来」；打开时先换好再画；编辑、预览主题时先不换；后台标签页不自己换；只改主题字段，保留背景图片；每次切换一步撤销。证据：单元 113（新 5 组）；新场景 day-night（假时钟、模拟系统深浅色、两个标签页同时到点）；场景 70/70（模拟 Node 24）；真实安装 4/4；发布检查通过；故意改坏 25 处全部抓到；打开和编辑速度在波动以内。顺带：tabs-editing-conflict 改成等另一个标签页的通知到了再继续（完整回归时偶尔失败）；KNOWN_ISSUES 记了两个早就存在的同步时间问题 |
| 2026-12-13 | HB-024 完成：extension/core/spaces.js（新，HBSpaces：fresh、clean、migrate、forBackup）、extension/app.js（启动迁移、保存带空间 id、备份导入带空间）、extension/core/backup.js、docs/WORKSPACES.md | 存储格式：当前空间的布局还在 layout（v4，加 space 字段），旧版本照样能打开；新的 spaces 是索引和其他空间的布局；第一次迁移前原样的布局存进 layoutV4Backup（只写一次）。迁移幂等，布局本身不改（节点 id 和内容不变），全新安装第一次打开不多写；坏索引原样存进 spacesBroken 再重建；任何修正都不丢布局。完整备份带空间，导入旧备份只换当前空间。证据：单元 121（新 8 组）；新场景 spaces-migrate（旧用户、刷新、模拟退回旧版本、v1 / v2、坏索引、全新安装、备份导入和撤销）；场景 71/71（模拟 Node 24）；真实安装 4/4；发布检查通过；故意改坏 24 处全部抓到（第一版漏 1 处，加强后抓到）；打开速度在波动以内 |
| 2026-12-13 | HB-025 完成：extension/core/spaces.js（add、rename、switchTo、archive、unarchive、remove、putBack、move）、extension/app.js（工作空间一节：换空间、新建、复制、改名、排序、归档、恢复、删除；编辑面板顶上的空间按钮、主页左下角的切换按钮、背景右击菜单；多个标签页跟着换；同步只跟随默认空间；以前的版本按空间分开）、style.css、i18n-en.js、docs/WORKSPACES.md、SYNC.md、ACCESSIBILITY.md、KNOWN_ISSUES.md | 换空间一次写入 layout 和 spaces，撤销记录清空，重新打开浏览器还在原来的空间；删除只能删已归档的，点两次确认、8 秒内可撤销；别的标签页换了空间时，这里没保存的改动存回原来的空间。证据：单元 125（新 4 组）；新场景 spaces-switch（3 次重复都通过）；完整回归 71/72，唯一失败是 editor-width 查出「同步」标签 11 px 小于下限，改成 11.5 px 后 editor-width、spaces-switch 都通过；真实安装 4/4；发布检查通过；故意改坏 35 处抓到 34 处，剩 1 处行为不变（第一版漏 2 处，加强后抓到）；截图中文、英文、深色；打开速度在波动以内 |
| 2026-12-13 | HB-026 完成：extension/core/sync.js（encodeSpace、decodeSpace、spaceIds、spaceKeys、bytesOf、fitsWith）、extension/core/spaces.js（entry 带 sync / rev / pushedAt、syncDirty、syncPull）、extension/app.js（工作空间的同步一节：推送、拉取、冲突、停止同步、容量；默认空间推送时算上其他空间）、style.css、i18n-en.js、docs/WORKSPACES.md、SYNC.md、KNOWN_ISSUES.md、README | 默认空间还用原来的键（旧版本能读）；其他空间在「更多 › 同步」里各自打开，默认不同步，存在 spm_ / spc_ 键，带修订号。两边都改了时保存时间更晚的用着、另一份存成这个空间的冲突副本，提示里一键换过去；所有同步的空间共用 100 KB，放不下时不写、提示是哪个空间，空出容量后自动再试。测试里发现并修好：两台电脑同时推送同一修订号时一份被悄悄盖掉（改成按修订号判断、推送时修订号接着同步里的往上）；同步来的版本保存时间比本机时钟晚时之后的改动不推送（保存时间只增不减）；默认空间每次推送前多读一遍同步，打乱了日夜主题自动切换的时序（day-night 场景稳定失败，改用拉取时记下的数后 5 次都通过）；编辑时另一台电脑推送了、这里推送会盖掉那份（推送前先看有没有没看过的版本）；还没保存完时同步来的更新要等下一次退出编辑（保存完就拉取）；重新打开同步时直接盖掉同步里的那份（先拉取）；列表里两个标签挤掉名字（只显示提醒）。证据：单元 130（新 5 组）；新场景 spaces-sync（4 次重复都通过）；完整回归 73/73；真实安装 4/4；发布检查通过；故意改坏 34 处抓到 30 处，剩 4 处行为不变（Chrome 整个拒绝超限写入、自己写入的事件判为内容一样、修订号已由推送前检查保证），第一版漏 9 处，加强后抓到；截图中文、英文、容量不够；打开速度 5 轮交替：冷启动中位数旧 143 / 新 156 ms、热 83 / 89 ms，每轮波动 137–175 ms，在波动以内 |
| 2026-12-13 | HB-027 完成：extension/core/palette.js（新，HBPalette：score、homeLinks、rank、bookmarks、spaces、step）、extension/app.js（命令面板一节、⌘K / Ctrl+K、背景右击菜单入口）、index.html、style.css、i18n-en.js、docs/COMMAND_PALETTE.md（新）、ACCESSIBILITY.md、PERMISSIONS.md、README | 新功能：主页上按 ⌘K / Ctrl+K（搜索框、便签里也行；Mac 文字框里的 Ctrl+K 留给系统）打开，搜主页上的链接、书签（去掉主页上已有的）和工作空间，第一项是用页面搜索框的引擎搜索（像网址时先是打开网址）；↑↓ 绕回、Enter 按页面的打开方式、⌘Enter 新标签页、Esc 关闭（编辑时不退出编辑）、Tab 不移出、关闭后焦点回原处；对话框 + combobox + listbox + aria-activedescendant；只用书签权限，不读浏览记录。测试里发现并修好：深色主题选中行的灰字对比度 4.46（改成正文色，场景加了深色对比度检查，去掉修复后能抓到）；「完全相同的标题加分」是多余的（短标题本来就在前），去掉。证据：单元 134（新 4 组）；新场景 palette；完整回归 74/74；真实安装 4/4；发布检查通过；故意改坏 29 处抓到 28 处，剩 1 处行为不变（输入框去掉名字后占位文字还能当名字），第一版漏 4 处（测试页默认新标签页打开、打开前焦点不确定），加强后抓到；截图中文、英文、深色，对比度检查 0；打开速度 5 轮交替：冷启动中位数旧 152 / 新 163 ms、热 87 / 88 ms，每轮波动 139–191 ms，在波动以内 |
| 2026-12-13 | HB-028 完成：extension/core/palette.js（fuzzy、score 加别名和模糊、rank 加最近使用、cleanRecent、recentAdd）、extension/app.js（命令注册表 palCommands、最近使用 palRecent、危险命令确认、书签改成打开时读整棵树、resetPage）、style.css、i18n-en.js、docs/COMMAND_PALETTE.md、PERF_BASELINE.md、BACKUP.md、PERMISSIONS.md、ACCESSIBILITY.md、README | 新功能：命令面板里能搜命令（编辑、撤销重做、新建/复制空间、四种配色、同步设置、以前的版本、导出导入、界面语言、恢复默认、清除最近使用），按 id 注册、用不了的不出现；字没打全也能找到（gthb → GitHub）；在面板里打开过的链接、用过的命令和空间记在这台电脑上（palRecent，最多 20 条，不同步、不进备份），没输入时列在最上面、搜索时加分；恢复默认和清除最近使用要再按一次 Enter（读屏也读出来，换一项就取消），恢复默认前先存以前的版本。测试里发现并修好：Chrome 自己的书签搜索只认连着的字、模糊搜不到书签（改成打开时读一次书签树、自己排序）；确认中的红字在深色下对比度 2.47（浅色、深色各用一个红）；1000 条书签的测速第一次在后台标签页、计时器被推迟、测到的是没输入时的数（改成前台、等书签结果出来再读）；配色命令的图标是空的、每个命令下面重复写「命令」（截图发现）；最近使用的去重写了两遍（去掉多余的）。HB-027 推送后 CI（Linux）里 palette 场景按 Ctrl+K 打不开面板，见下一条。证据：单元 137（新 3 组，含 1000 条每次 20 ms 以内）；新场景 palette-cmd（重复 4 次都通过）；1000 条：排序 1.6–2.6 ms、页面里从输入到书签结果 4–10 ms；完整回归 75/75；真实安装 4/4；发布检查通过；故意改坏 30 处抓到 29 处，剩 1 处是多余的代码（已去掉）；截图中文、英文、深色、确认中，对比度检查 0；打开速度 5 轮交替：冷启动中位数旧 142 / 新 151 ms、热 82 / 81 ms；有两轮两边几乎一样（139 / 140、140 / 141），新的有一轮 191 ms，启动时只多读一个很小的 palRecent，看作波动 |
| 2026-12-13 | 修 HB-027 / HB-028：extension/core/palette.js（homeLinks）、tests/lib/scenarios.mjs、tests/unit/palette.test.mjs、docs/COMMAND_PALETTE.md | ① CI 失败的原因（场景里加的诊断查出来的）：测试页面的平台固定报成 Mac（cdp.mjs 的 MacIntel），测试却按跑测试的系统选按键，Linux 上按了 Ctrl+K；页面按 Mac 处理，搜索框里的 Ctrl+K 是系统的「删到行尾」，照设计不拦。是测试的错，产品没问题：命令面板的场景改成一律按 ⌘K，另外测 Mac 上文字框里的 Ctrl+K 不拦、文字框外能打开，再开一个 Windows 平台的页面测搜索框里 Ctrl+K 能打开、提示写 Ctrl+Enter。② 做 HB-029 时发现的真问题：网站图标模块「快捷方式」来源的值是 `list`，命令面板写成了 `mine`，所以自己列表里的网站一直没出现在「主页上的链接」里（单元测试照着错的值写，测试页面的网站图标来源又是书签，都没发现）。改成 `list`，单元测试和场景都用真实的值，改回错的值场景能抓到。证据：单元 137；palette、palette-cmd 通过 |
| 2026-12-13 | HB-029 完成：新 extension/core/quickadd.js（HBQuick：targets、hits、pick、add、remove、rename）、extension/popup.html / popup.js / popup.css、extension/i18n-en.js、scripts/check.mjs、tests/lib/server.mjs、tests/harness/mock-chrome.js、tests/lib/scenarios.mjs、tests/unit/quickadd.test.mjs、docs/WORKSPACES.md、docs/BACKUP.md、README.md、tests/README.md | 弹窗里选「空间 › 模块」（只列来源是「快捷方式」的网站图标，跳过归档空间），记住上次的目标（popupTarget，不进备份）；已加过的说出加在哪里；写入前重新读存储，不盖掉主页刚存的改动；其他空间写进 spaces.data、savedAt 一定变大。原来的快捷添加照旧（只有一个目标时不显示选择）。顺带修了弹窗原有的对比度：主按钮白字 3.26 → 压暗底色；「已在主页」4.17、浅色下灰字 4.19 → 都过 4.5。check.mjs 以前只查 HTML 属性里的中文有没有英文，现在也查标签之间的文字（「添加到」漏掉时抓不到才发现）。证据：单元 143（新 6 个）；场景 popup-target（7 步）；完整回归 76/76（Node 24 模拟）；故意改坏 20 处抓到 19 处（第一轮漏 3 处：当前空间在索引里有残留副本时列两次、写入前不重读、HTML 文字没英文，补了单元、场景步骤和 check 后都抓到；剩下的「两个键都写」没有可见影响，因为写入前刚重读过）；popup-target 第一次完整回归时偶发失败，查下来是测试的等待太短（主页在后台标签页、计时器约 1 秒一次；负载高时写入超过 300 毫秒），改成等到状态变了再查，加负载连跑 18 次都通过；真实 Chrome 安装 4/4（弹窗无报错）；截图浅色 / 深色 / 英文 lowContrast、unnamed 都是 []。新标签页没改（app.js、index.html 不变），不用测速 |
| 2026-12-13 | HB-030 完成：新 extension/core/links.js（HBLinks）；extension/core/schema.js（cleanLinkMeta、cleanTags、cleanIcon，fixUrls 里调用）、extension/core/palette.js（标签和描述可搜）、extension/core/quickadd.js（记下加入时间）、extension/app.js（智能收藏来源、来源标记、「修改网站」的附加项和上传图标、网站来源改成下拉框）、extension/index.html、extension/style.css、extension/i18n-en.js；tests/unit/links.test.mjs、palette / quickadd 单元测试、场景 link-meta；docs/SHORTCUTS.md 和 BACKUP、SYNC、PERMISSIONS、ACCESSIBILITY、PERF_BASELINE、README、tests/README | 本地收藏和 Chrome 书签分得清：书签来源编辑时有标记、× 写「从 Chrome 书签里删除」、模块说明写明改的是真书签；智能收藏里的书签一直有标记。没有浏览记录权限时，智能收藏照样按标签、网站、书签文件夹用，只是「最常访问」排序退回原顺序。图标不接受网址（隐私）和 svg，上传的图缩到 6000 字符以内。截图里发现并修好：英文对话框里「Clear」超出边框；智能收藏的网站名在编辑时也有可编辑的虚线；结构树里智能收藏显示成旧的文件夹名；「网站来源」四个选项挤不下（改成下拉框）。证据：单元 151；场景 link-meta；完整回归 77/77（Node 24 模拟）；故意改坏 32 处抓到 30 处，另 2 处是多余代码已删；截图浅色 / 深色 / 英文 lowContrast、unnamed 都是 []；测速见 PERF_BASELINE |
| 2026-12-13 | HB-031 完成：extension/core/schema.js（cleanGroups，fixUrls 里调用）、extension/core/links.js（groupPlan）、extension/core/backup.js（分享时去掉 groups）、extension/app.js（入口组图标、打开前确认、编辑对话框、编辑面板按钮、命令面板命令、Esc）、extension/style.css、extension/i18n-en.js、tests/harness/mock-chrome.js（windows.create）、新场景 link-groups、docs/SHORTCUTS.md 等 | 单元 155 通过；完整回归（模拟 Node 24）78/78；安装 4/4；发布检查通过；故意改坏 32 处全部抓到；截图浅色 / 深色 / 英文：对比度和无名控件都是 0，文字不溢出；测速见 PERF_BASELINE |
| 2026-12-13 | HB-032 完成：extension/core/spaces.js（cleanAuto、ruleOn、autoSlot、autoDue、autoMark、autoNext，clean / forBackup 带上 auto）、extension/app.js（启动时先换、定时器、退出编辑 / 切回标签页时看、忙的时候不换、「换回来」、设置里的规则；`nameControls` 给下拉框补名字）、extension/style.css、extension/i18n-en.js、tests/harness/a11y.js（下拉框的选项文字不算名字）、新场景 space-auto、docs/WORKSPACES.md 等 | 单元 160 通过；完整回归（模拟 Node 24）79/79；安装 4/4；发布检查通过；故意改坏 42 处抓到 41 处（1 处是 HB-025 就有的多一层保险）；截图浅色 / 深色 / 英文：对比度和无名控件都是 0；测速见 PERF_BASELINE |
| 2026-12-13 | HB-033 完成：新 extension/core/shelf.js（HBShelf：clean、fromTabs、addSession、renameSession、remove、putBack、addLater、updateLater、sessionsFor、laterView、hasLater）；extension/app.js（「继续工作」模块 R.shelf、saveWindowSession、shelfAsk、putShelf 先重读存储再写、openGroup 加上限参数、命令面板的会话命令、备份导出 / 导入 / 撤销带上 shelf、对话框淡出时 inert）；extension/popup.*（稍后读按钮）；manifest 可选权限加 tabs；core/backup.js 带上 shelf；scripts/check.mjs 核对代码请求的权限都写进 manifest；mock-chrome 的 tabs 权限和窗口标签页；docs/SHELF.md、PERMISSIONS、PRIVACY、store/listing、BACKUP、ACCESSIBILITY、KNOWN_ISSUES、README、tests/README | 单元测试 166 个通过（新加 shelf 5 个、backup 1 个）；新场景 `shelf` 连续多次通过；Node 24 模拟下全量回归 80/80；真实安装和升级 4/4；发布检查通过、包里没有私人文件；故意改坏 53 处全部发现（第一轮漏掉 6 处后补了测试：超长网址、备份复制、在别的空间保存、别的标签页刚写入时不重读、弹窗按钮状态、manifest 缺权限）；截图浅色 / 深色 / 英文 / 对话框：对比度不够、没名字的控件、溢出都是 0（修了已读条目对比度 4.38、模块被长标题撑宽、会话行居中）；性能见 PERF_BASELINE.md | 
| 2026-12-13 | HB-034 完成：新 extension/core/template.js（HBTpl：cmpVer、kindOf、modulesIn、needs、cssRemote、inspect、build）；extension/app.js（导出的组件和主题用模板外壳；从文件导入模块、导入配置前用 inspect 检查，tplNotes / tplConfirm 列出不认识的模块、要求的新版本、权限、网站、CSS 加载的网站；自己的完整备份只在有不认识的模块时问；放错入口的文件说清楚；对话框 Tab 循环加上 textarea）；core/backup.js（拒绝 component / theme / 更新版本的 layout）、core/theme.js（classify 认得 component 和 tpl）；docs/TEMPLATES.md、THEMES、ACCESSIBILITY、KNOWN_ISSUES、README、tests/README | 单元测试 175 个通过（新加 template 8 个）；新场景 `templates` 连续多次通过，`shelf` 加了 Tab 循环的检查；Node 24 模拟下全量回归 81/81（第一次跑出导入自己的备份也会先问，改成只在有不认识的模块时问）；真实安装和升级 4/4；发布检查通过；故意改坏 51 处全部发现（第一轮漏掉 1 处：订阅源不是 http / https 也算网站，补了测试）；截图浅色 / 深色 / 英文：对比度不够、没名字的控件、溢出都是 0（英文里的顿号和中文引号改成跟随语言）；性能见 PERF_BASELINE.md | 
| 2026-12-13 | HB-035 完成：extension/core/backup.js（SHARE_CATS 按类别列出个人字段，补上文字、链接、头像链接；stripSecrets、shareLayout 去掉个人内容并计数、可选保留网站（去掉密钥参数）和不带 CSS、图片背景换成主题背景；shareable 改成调用 shareLayout）；extension/app.js（「分享布局…」预览对话框 shareDlg：名字、作者、两个选项、会去掉 / 会留下的清单，下载布局模板；「更多」里的按钮和命令面板）；style.css；docs/BACKUP、PRIVACY、README、ACCESSIBILITY、KNOWN_ISSUES、tests/README | 单元测试 177 个通过（新加 3 个）；新场景 `share-export` 连续多次通过；Node 24 模拟下全量回归 82/82；真实安装和升级 4/4；发布检查通过；故意改坏 36 处全部发现（第一轮漏掉 1 处：勾「保留网站」后预览不更新，测试同时点了两个选项把它盖住了，改成每点一个检查一次）；截图浅色 / 深色 / 英文：对比度不够、没名字的控件、溢出都是 0（修了选项的复选框和文字贴在一起）；性能见 PERF_BASELINE.md | 
| 2026-12-13 | HB-036 完成：extension/core/backup.js（importDiff：模块增减、会被换掉的个人内容、外观、标题、空间、图片、我的模板 / 主题、继续工作、是否完全一样）；extension/app.js（导入拆成 prepareImport 校验和 commitImport 写入；「导入配置」先显示改动和模板检查，按「导入」才写；写入前重新取导入前的样子；importUndoMeta 让「更多」里一直有「撤销上次导入 · 时间」，撤销后变成「恢复刚才撤销的导入」，可以来回切换）；style.css；i18n-en.js；docs/BACKUP、KNOWN_ISSUES、ACCESSIBILITY、README、tests/README | 单元测试 181 个通过（新加 4 个）；新场景 `import-preview` 多次通过，`templates` 场景改成先看预览；Node 24 模拟下全量回归 83/83；真实安装和升级 4/4；发布检查通过；故意改坏 32 处全部发现（第一轮漏 3 处：模板内容一样但不是同一个数组、只改了模块设置、写入前就改了页面状态，补了单元测试并修正了故障位置）；截图浅色 / 深色 / 英文 / 「更多」：对比度不够、没名字的控件、溢出都是 0（修了深色下红字对比度 3.41、清单和提示文字重叠）；性能见 PERF_BASELINE.md | 
| 2026-12-13 | HB-037 完成：新文件 extension/core/recipes.js（HBRecipes：研究、开发、工作、极简四套配方的数据，build 翻译文字、给待办加 id、倒计时按套用那天算；carry 把自己的内容按类型搬进配方，和默认值一样的不算）；extension/app.js（RECIPES 改用 HBRecipes，去掉旧的专注、仪表盘；recipeResult 算套用后的样子不改现在的；点卡片先弹 recipeDlg：预览图、改动清单、「换上配方的主题」「保留我现在的内容」两个选项；套用时重新算、存以前的版本、一次撤销）；index.html；style.css；i18n-en.js；docs/THEMES、ACCESSIBILITY、README、tests/README、store/listing | 单元测试 187 个通过（新文件 recipes.test.mjs 6 个：四套配方都能当布局模板通过检查、不要权限不读网络、网址都是公开首页、中文都有英文、build、carry）；新场景 `recipes-official` 多次通过，`recipe-apply-undo` 改成先看预览；Node 24 模拟下全量回归 84/84；真实安装和升级 4/4；发布检查通过；故意改坏 33 处全部发现（第一轮漏 2 处：书签文件夹做的网站没连来源一起搬、默认网站盖掉示例网站，补了场景检查；另删掉一行多余的代码）；截图浅色 / 深色 / 英文对话框：对比度不够、没名字的控件、溢出都是 0（修了预览图被截断、提示文字压住清单）；性能见 PERF_BASELINE.md | 
| 2026-12-13 | HB-038 完成：新文件 extension/core/catalog.js（HBCatalog：索引格式 v1，clean 去掉格式不对的条目——远程路径、`..`、缺字段、重复、id 不合规，最多 200 条——并标出不兼容的条目和原因：版本太新、格式太新、没有的主题 / 配方 / 模块）；scripts/build-catalog.mjs 从内置主题和官方配方生成 extension/catalog/index.json 和 11 个条目文件（主题文件、布局模板，带大小和 SHA-256；英文取自 i18n-en.js；结果和日期无关）；extension/app.js 新增「模板目录…」（「页面」标签和命令面板）：预览图、作者、版本、许可、适用版本，筛选主题 / 配方，套用主题一次撤销、套用配方先看配方预览，下载前核对摘要，不兼容的写原因不给「套用」；只读扩展包里的文件，不联网。scripts/check.mjs 检查目录和生成结果一致、只有 JSON。测试：单元测试 6 个（catalog.test.mjs）；场景 catalog；故意改坏 31 处全部发现；全量回归（Node 24 模拟）85/85；安装测试 4/4；截图浅色、深色、英文、有不兼容条目时对比度、无名控件、溢出都是 0（灰掉的「套用」对比度 1.99，改成不给按钮）；性能见 PERF_BASELINE。文档：THEMES（官方模板目录、索引格式、怎么更新）、RELEASE、ACCESSIBILITY、README、tests/README |
| 2026-12-13 | HB-039 完成：新文件 extension/core/privacy.js（HBPrivacy：8 类可以藏的内容、4 个可以停的联网组件；clean 缺的按默认全部藏、全部停；hideCat 判断模块要不要换成占位，名言只在用了自己的句子时藏，分页容器不藏）；extension/app.js：guardRender 在画模块之前换成占位（不读内容、不联网），标签页标题、背景图换成默认，搜索框不列搜索记录和最近访问、搜过的不记、不要联想，网站图标只用本机缓存，命令面板不列网站、会话、入口组、不搜书签；隐私模式下不能编辑；开关：⇧⌘. / Ctrl+Shift+.、命令面板、「更多 › 隐私模式」（可以逐项选）、左下角「隐私模式 · 退出」；设置只存在这台设备（storage.local 的 privacy），启动时在第一次画之前读，别的标签页跟着变。测试：单元测试 5 个（privacy.test.mjs）；场景 privacy（含 MutationObserver 查重新打开时有没有画出过私人内容、全程无外部请求、从没打开过的设备）；故意改坏 34 处全部发现；全量回归（Node 24 模拟）86/86；安装测试 4/4；截图浅色、深色、英文、设置对比度和无名控件都是 0（占位撑满卡片、顶栏里的占位变矮、图标那一项文字改短）；性能见 PERF_BASELINE。修了：分页容器（tabs）一开始被当成要藏的模块，会把里面所有模块藏掉。文档：PRIVACY_MODE（新）、PRIVACY（中英）、KNOWN_ISSUES、ACCESSIBILITY、README、tests/README |
| 2026-12-13 | HB-040 完成：新文件 extension/core/shot.js（HBShot：cleanCss / cleanUrl 去掉外部地址，size 尺寸和像素比，wrap 包成 SVG，fileName，privateStrings 取布局里的私人网址、长文字和标题，findLeaks 原样或转义后都查）；core/privacy.js 加 skeleton（结构预览：除了容器都换成名字）；extension/app.js 新增「分享截图…」（「更多 › 备份与迁移」和命令面板）：截图时临时用全部藏起来、全部不联网的隐私模式重画，只克隆背景和页面，去掉链接、提示文字、外部图片，放进 SVG foreignObject 画成 PNG，截完恢复；生成前自查（私人网址和文字、被藏模块里只能有占位），不对就停下不给下载；先看预览再下载 / 复制。不用截屏权限、不联网。测试：单元测试 6 个（shot.test.mjs）；场景 screenshot；故意改坏 34 处全部发现；全量回归（Node 24 模拟）87/87；安装测试 4/4；截图浅色、深色、英文对话框对比度、无名控件、溢出都是 0；截一张图中位数约 120 ms；性能见 PERF_BASELINE。文档：PRIVACY_MODE（截图分享一节）、PRIVACY（中英）、KNOWN_ISSUES、ACCESSIBILITY、README、tests/README |
| 2026-12-13 | HB-041 完成：core/backup.js 的快照加上命名的版本（name，最长 60 字，内容相同也存，不被自动保存挤掉，合起来最多 20 份）、自动保存按空间各留 10 份（合起来最多 30 份；去重和「打开时」间隔按空间算，只和自动的比）、at 当作 id 不重复、renameSnapshot / deleteSnapshot / snapshotsFor（含已删除空间的版本，不自动删）；extension/app.js 的「以前的版本」：起名字存、改名、删除和撤销删除，列表分命名 / 自动 / 已删除空间的版本，恢复前先比较（沿用导入预览的改动清单），可勾选把现在的样子另存为命名版本；命令面板「存为命名版本…」。旧的快照照常读。测试：单元测试 3 个新的（backup.test.mjs）；场景 named-versions，snapshot-restore 改成先确认；故意改坏 45 处全部发现；全量回归（Node 24 模拟）88/88（第一次 5 个和命令面板、对话框有关的场景超时，单独和整轮重跑都通过）；安装测试 4/4；截图浅色、深色、英文的列表和对话框对比度、无名控件、溢出都是 0；性能见 PERF_BASELINE。文档：RECOVERY、README、PRIVACY（中英）、ACCESSIBILITY、tests/README |
| 2026-12-13 | HB-042 跳过：社区投稿要先定投稿内容的许可、谁来审核和怎么处理举报，需要维护者决定，见最后的跳过清单 |
| 2026-12-13 | HB-043 完成：新文件 extension/core/modules.js（HBModules：check 检查模块说明，define 注册，render / tick / sweep 管实例：update 只对页面上的、离开页面后 dispose 一次并中止 signal、没放上去的 30 秒后才清理、update 出错隔离并在连续 3 次后停掉；stats）；extension/app.js 里时钟、文字、新闻改成 defMod 注册（TYPES 里就是注册表的那份，R 交给 HBModules.render），时钟的每秒更新从全局按 [data-clock] 找改成每个实例的 update，新闻结果回来时先看 ctx.alive()，页面重画后不再往旧元素里写。用户数据不变。测试：单元测试 7 个（modules.test.mjs）；场景 module-registry（并检查所有模块的说明都合格）；recipes / catalog 单元测试读模块类型的正则认 defMod 写法，并明确检查读到 clock / text / rss；故意改坏 24 处全部发现（另有 1 处 dispose 的重复保护从公开接口到不了，是等价改动，去掉）；全量回归（Node 24 模拟）89/89（之前两次各有几个和对话框、按键有关的场景在屏幕关掉的那几分钟失败，单独和整轮重跑都通过）；安装测试 4/4；截图浅色、深色、英文的整页和新闻、文字模块对比度、无名控件、溢出都是 0；性能：冷启动和热启动各慢约 2 ms，见 PERF_BASELINE。文档：新文件 docs/MODULES.md、README、tests/README |
| 2026-12-13 | HB-044 完成：extension/app.js 里容器的子模块一起画（Promise.all，顺序照旧，一个画不出来只影响它自己）；MOD_SLOW 3 秒 → 半秒（一起画以后最慢的那个决定整页等多久）；编辑面板改一个模块的设置只重画这个模块（renderNodeSoon / renderParts），找不到旧元素、根节点、整页重画已经排上或正在进行、出错时退回整页；画的时候要放焦点的地方（打开时的搜索框、加待办和稍后读后的输入框）改成等元素放到页面上再放（focusWhenShown）——一起画以后这几处原来的写法会丢焦点，全量回归里 shelf 场景抓到。测试：场景 partial-render；故意改坏 15 处全部发现（另有 2 处是等价改动，去掉）；全量回归（Node 24 模拟）90/90；安装测试 4/4；截图浅色、深色、英文对比度、无名控件、溢出都是 0。另外修了测试工具：拖动测试等事件超时可能先于 await 到达，没处理的拒绝会让整个测试进程退出（屏幕关掉时遇到过），现在先挂上处理。性能：典型布局冷启动 140.5 → 124.5 ms、热启动 86.5 → 65 ms；100 个模块冷启动 303 → 218.5 ms、热启动 264 → 89.5 ms；编辑时改设置约 32 → 2 ms。文档：MODULES（一起画和局部重画）、RELIABILITY、README、tests/README、PERF_BASELINE |
| 2026-12-13 | HB-045 完成：新 extension/core/widget.js（HBWidget：compile、check、render、evalTemplate、evalExpr）；extension/app.js 的 widget 模块（用模块注册表写：widgetEl、widgetUpdate、widgetDom、WG_MSG）、导入提示；core/template.js（inspect 数出内容有问题的卡片 widgetErrors）；core/privacy.js（卡片算「自己写的内容」）；style.css；i18n-en.js | 卡片是一小段 JSON：元素只有 text big icon row col bar link list hr space，属性只能从固定的名字里选，不能写 CSS；模板 {{ 表达式 \| 格式 }} 由自己的小解析器求值（没有 eval / Function / innerHTML，不联网），名字只有 now data src it i，只读自己的属性、不能用 __proto__ / constructor / prototype；链接只能 http / https；大小、层数、元素数、文字和表达式长度、列表项、画出来的元素数、计算量都有上限。写错时卡片上列出位置和原因（JSON 给出行列），导入有问题的卡片先提示。用到时间的每秒算一遍、结果变了才换。测试：unit/widget.test.mjs（13 项，包括文档里的例子都能用）、场景 custom-widget；故意改坏 35 处全部发现（另有 1 处是等价改动，去掉）；全量回归（Node 24 模拟）91/91（module-registry 写死的注册表列表加上 widget 后通过）；安装测试 4/4；截图浅色、深色、英文对比度、无名控件、溢出都是 0。性能：典型布局不变；100 个模块第一次测 +12 ms，对照测试看不出是新脚本造成的（见 PERF_BASELINE）。文档：新 WIDGETS.md；README、MODULES、TEMPLATES、PRIVACY_MODE、tests/README |
| 2026-12-13 | HB-046 完成：新 extension/core/datasrc.js（HBData：cleanUrl、originOf、refreshMs、key、isFresh、shape、put、FETCH）；core/net.js（fetchChecked 的 maxBytes：先看 Content-Length，再边读边数，超过就停下，错误类型 too-big）；extension/app.js 的 data 模块（dataEl、dataLoad、dataDraw、dataUpdate；用模块注册表写，显示用自定义卡片的 src）、netMsg 加 too-big、隐私模式的「停用 → 数据卡」；core/template.js（导入时列出数据卡要读的网站）；core/privacy.js（NET.data） | 只申请卡片那一个网站（点「允许读取」才申请），没允许、拒绝时只显示说明、不发请求、主页照常；请求不带 Cookie 和来源网址；10 秒超时、最多 256 KB；缓存在 storage.local 的 dataCache（单条 256 KB、总共 40 条 2 MB，先丢最旧的），按卡片的刷新间隔（5 分钟到 1 天）算新旧，页面开着时到时间自动重读、失败后至少隔 1 分钟再试；出错时有旧数据先显示旧的并说明，没有就只这张卡片报错。截图时发现数据卡里卡片的样式（粗细、大小、颜色）没生效（样式挂在 .wg 下，数据卡的外框没有这个类），已修并加了检查。测试：unit/datasrc.test.mjs（8 项，包括文档里的例子都能用）、unit/net.test.mjs 加了大小上限、场景 data-card；故意改坏 24 处全部发现（2 处改成用单元测试查：浏览器里走不到）；全量回归（Node 24 模拟）92/92（module-registry 写死的注册表列表加上 data 后通过）；安装测试 4/4；截图浅色、深色。性能：差别在 2 ms 以内。文档：新 DATA_CARDS.md；PERMISSIONS、RELIABILITY、PRIVACY_MODE、PRIVACY（中英）、TEMPLATES、WIDGETS、README、tests/README |
| 2026-12-13 | HB-047 完成：core/datasrc.js 加 secretIn、fill（地址里的 {key} 换成本机密钥）、parseIcs（日程：UTC / 本地 / 全天、折行、转义、RRULE 的 DAILY / WEEKLY BYDAY / MONTHLY / YEARLY、INTERVAL、COUNT、UNTIL、EXDATE、取消的不显示、很早以前开始的重复直接跳到今天附近展开、最多 200 条）；core/modules.js 的模块说明可以有 edit；extension/app.js：数据卡的内容格式加「日程（ICS）」、编辑面板的「从示例开始」（GitHub 仓库、JSON 数值、日程）和「本机密钥」（存在 storage.local 的 dataSecrets，按卡片 id；打开页面 5 秒后清掉已经不在任何空间里的卡片的密钥）、地址里直接写密钥时不读并说明 | GitHub 用公开接口，不登录、没有令牌；密钥不进布局，所以不同步、不导出、不进备份和模板，缓存的键也用带 {key} 的地址。截图时发现密钥输入框没套面板样式、英文写成「Updated Just now」，都已修。测试：unit/datasrc.test.mjs（17 项，在 UTC、洛杉矶、加尔各答、奥克兰几个时区都跑过；UTC 和本机时间的区别换成上海时区测，因为这台电脑在 UTC+0）、unit/modules.test.mjs 加 edit、场景 data-samples；故意改坏 29 处全部发现（第一轮漏了 3 处：测折行的日程在过去被滤掉了、这台电脑 UTC+0 看不出时区、edit 不是函数没测，补了测试）；全量回归（Node 24 模拟）第一轮在显示器关掉后 25 个失败，逐个重跑 24 个通过，day-night 在新旧两个版本各跑两次都通过（偶发）；安装测试 4/4；截图浅色、深色、英文。性能：算在波动里。文档：DATA_CARDS（本机密钥、日程、示例）、PERMISSIONS、PRIVACY（中英）、README、tests/README、backup.js 的说明 |
| 2026-12-13 | HB-048 完成：新 extension/core/bgfx.js（HBBgfx：state、dotCount、makeDots、step、due）；extension/app.js 页面设置 bgFx（关、流光、极光、微粒，默认关；写错的值变回关）、bgfxApply / bgfxStart / bgfxStop / bgfxDraw，visibilitychange、prefers-reduced-motion、resize；style.css 的 #bgfx；core/backup.js 导入预览的外观差异加 bgFx | 关着时不建图层、不跑循环；流光和极光是只动 transform 的 CSS 动画，微粒是画布（最多每秒 30 帧、60 个点、1.5 倍像素）；后台时停下，减少动态效果时只显示静止的，安全模式不开；不挡点击、aria-hidden。测试：unit/bgfx.test.mjs（4 项）、场景 bg-motion；故意改坏 22 处全部发现（第一轮漏的「写错的值」是测试改存储的方式不对，已改；「静止时的 CSS」和减少动态的媒体查询重复，删掉了）；全量回归（Node 24 模拟）94/94；安装测试 4/4；截图浅色、深色、英文 × 三种效果，没有报错、没有对比度不足。性能：打开新标签页算在波动里；打开动态背景后的主线程占用见 PERF_BASELINE。文档：THEMES（动态背景）、ACCESSIBILITY、README、tests/README |
| 2026-12-13 | HB-049 完成：core/bgfx.js 加丝绸、星云两个内置 Shader（源码写死、只用四个输入、输出带透明度）、我的视频、lowPower、shaderSize、rgb、checkVideo；extension/app.js：bgfxGl（WebGL，低功耗、没有硬件加速时不用）、拿不到 WebGL / 编译失败 / 上下文丢了换成流光、换走时放掉上下文且不会误换；视频存在 IndexedDB（homebase-media / files / bgVideo），bgVideoSave、bgVideoRemove、mediaGet / Put / Del；电量低又没充电时静止（开了动态背景才问电量）；隐私模式不显示视频；选了视频时显示「压暗」 | 视频只收 MP4 / WebM、最大 100 MB，不同步、不进备份和分享，删除后从 IndexedDB 删掉并放掉网址；坏文件提示一次、背景照常；另一台电脑上没有视频时什么都不显示。截图时发现亮的视频上字看不清，加了「压暗」；测性能时发现启动时问电量大约慢 10 ms，改成开了才问。测试：unit/bgfx.test.mjs（8 项）、场景 bg-media（读像素确认 Shader 画出了很淡的颜色、录一段 WebM 当视频）；故意改坏 26 处全部发现；全量回归（Node 24 模拟）95/95；安装测试 4/4；截图浅色、深色、英文。性能见 PERF_BASELINE（这一轮电脑很忙）。文档：THEMES（内置 Shader、我的视频）、BACKUP、PRIVACY（中英）、PRIVACY_MODE、PERMISSIONS、ACCESSIBILITY、README、tests/README |
| 2026-12-14 | HB-050 完成：新 extension/core/desk.js（HBDesk：阅读顺序、本周读完、项目卡校验和改动、专注计时状态）；core/shelf.js 稍后读加可选的 doneAt（标为已读的时间，旧数据照常读）；extension/app.js 三个用 defMod 注册的模块：reading（阅读台：一次一篇、读完了可撤销、下一篇、改备注、粘贴网址加入、本周读完）、project（项目卡：名字、状态、截止日期、下一步、清单、链接都在卡片上改，进度条）、timer（专注计时：状态按模块 id 存在 storage.local.timers，只记结束时间，每秒按当前时间算；标签页标题提示可选、默认关）；隐私模式和分享的类别（core/privacy.js、core/backup.js） | 不弹窗、不出声、不发通知、不要新权限；计时不进布局、不同步、不进备份。截图时发现计时每秒重新排版（进度条改成 transform）、主按钮和「进行中」对比度不够、英文的「暂停」按钮译成了 Paused，都已改。测试：unit/desk.test.mjs（6 项）、场景 desk-modules（含两个标签页同步、重开页面接着走、电脑睡眠后按当前时间算、没有弹窗）；故意改坏 41 处全部发现（第一轮漏的 8 处补了测试）；全量回归（Node 24 模拟）95/96，day-night 是之前就有的时好时坏（旧版本同样的失败）；安装测试 4/4；截图浅色、深色、英文，没有对比度问题。性能见 PERF_BASELINE。文档：新 DESK.md、SHELF、MODULES、PRIVACY_MODE、README、tests/README |
| 2026-12-14 | HB-051 完成：新 extension/core/aiplan.js（HBAiPlan：prompt 生成提示词、extract 从回答里取出 JSON、value 按字段种类检查、fromPlan 把布局计划变成布局）；extension/app.js：aiCatalog（从模块注册表和设置面板生成，同名字段合并选项，去掉容器、自定义卡片、数据卡、顶栏里的模块、网址字段、背景图片和视频）、aiDlg、aiPreview（走 prepareImport、HBTpl.inspect、importPreview，预览加上去掉了什么）；入口在「更多 › 备份与迁移」和命令面板 | 扩展不连接任何 AI、不上传数据：提示词只有用户写的要求和模块说明；回答按白名单检查，只换页面主体，顶栏和自定义 CSS 不动，先预览、确认后才换、可以撤销。做的时候把导入预览改坏过一次（没有模板提示时 null 展开出错），回归里的导入场景发现了，已修。测试：unit/aiplan.test.mjs（5 项）、场景 ai-layout；故意改坏 36 处全部发现（第一轮漏的 2 处补了测试，1 处是多余的代码，已删）；全量回归（Node 24 模拟）97/97；安装测试 4/4；截图浅色、深色、英文，没有对比度问题。性能见 PERF_BASELINE。文档：新 AI_LAYOUT.md、PRIVACY（中英）、COMMAND_PALETTE、README、tests/README |
| 2026-12-14 | HB-053 研究：新 docs/BROWSERS.md，按代码里用到的每个扩展 API 查了 Edge 和 Firefox 的支持情况、两边商店的规则，以及侧栏（sidePanel / sidebar_action） | 没改代码，这台电脑上没有 Edge 和 Firefox，没有实测。结论：Edge 很可能不用改；Firefox 要单独的版本（gecko id、数据收集声明、没有 _favicon、搜索联想的网站权限在 MV3 里是可选的）。要不要做、先做哪个、Firefox 的数据收集怎么声明，需要你决定；侧栏建议以后单独作为一项 |
| 2026-12-15 | HB-052 拆出习惯追踪并完成：新 extension/core/habit.js（HBHabit：本机日期的天号、最近 371 天打卡记录的十六进制位图编码、校验、加 / 改名 / 删 / 打卡、连续天数、最长连续、最近 n 天）；extension/app.js 新模块 habit（defMod，在卡片上打卡、补前几天、改名、删；显示 7 / 14 / 28 天；过了零点自己换一天）；隐私模式归「自己写的内容」；分享时去掉习惯和记录 | 内容存在模块里，跟着布局同步、备份、撤销；不提醒、不弹窗。截图时发现英文窄卡片里名字被挤成两行、隐藏的删除按钮占了一行，已修；试过用 container query 让格子换行，结果整列主体变窄，改成 flex 换行。测试：unit/habit.test.mjs（5 项，四个时区都跑过；天号按 UTC 算的错误这台电脑是 UTC+0 测不出，改成在别的时区开进程再算）、场景 habit-tracker、module-registry 加上 habit；故意改坏 29 处全部发现（第一轮漏 4 处：2 处改归单元测试，2 处补了测试）；全量回归（Node 24 模拟）98/98；安装测试 4/4；截图浅色、深色、英文没有对比度问题。性能见 PERF_BASELINE。像素宠物、天气景观还是待定 |
| 2026-12-15 | HB-017 做完：新 extension/core/onboard.js（HBOnboard：什么时候弹、选择的校验、记录）；extension/app.js 引导对话框（起点：像 Chrome 或四个主页配方，带预览图；网站从哪来：起点自带 / 书签栏 / 最常访问；颜色：用起点的 / 跟随系统 / 浅色 / 深色），启动时全新安装、没从同步拿到布局、没完成也没跳过过才弹；closeGroupDlg 加了关掉时的回调 | 每选一下后面的页面马上换但不保存；完成才保存，一次撤销回默认；跳过、Esc、点外面都换回默认、不保存；只有选「最常访问」才请求权限，拒绝也能继续；没有读浏览记录的选项。记录（选了什么、用了几秒）只在本地。测试环境默认当作已经跳过过引导（mock-chrome.js），不然从空存储开始的场景会被挡住。做的时候发现并修了：第一步按钮旁多出 null 文字、「最常访问」的点击被绑了两次（拒绝权限后还是选上了）、跳过的提示只显示 1.4 秒。测试：unit/onboard.test.mjs（3 项）、场景 onboarding、安装测试（真正的 Chrome 里全新安装会弹、跳过后不写布局、不多权限、再开不弹）；故意改坏 28 处全部发现（第一轮漏了「颜色选择被忽略」：开发起点本来就是深色，改成选浅色；另一处改动和原来行为一样，去掉了）；全量回归第一次 14 个失败，都是负载太高时超时之类，单独重跑全部通过，第二次 99/99；安装测试 4/4；截图浅色、深色、英文没有对比度问题。性能见 PERF_BASELINE。还差真人试一分钟 |
| 2026-12-15 | 做天气景观时顺手改的三处（天气景观本身先不用）：同一个城市几个天气模块同时要天气时只请求一次（wxLoad 记下正在取的，取完或失败就清掉；以前每个模块各取一次）；设置项写了说明的都在下面显示（以前只有「允许」按钮显示，背景「动态效果」写好的说明一直没显示出来）；习惯追踪在模块列表和结构树里有了自己的图标。新场景 weather-one-request、field-hints，habit-tracker 加了图标的检查；故意改坏 5 处都被发现 |
| 2026-12-19 | 全新安装时主页放用户自己的网站；说明怎么隐藏 Chrome 底部的「自定义 Chrome」那一栏：core/onboard.js 加 HBOnboard.seedLinks（先书签栏上直接放的，再文件夹第一层的，不够 10 个用最常访问的补，只要 http / https、去重、名字去后缀）；app.js 启动时全新安装读一次书签栏（BM.getSubTree，只读）复制到默认的网站图标，先不保存（以前有最常访问权限时会马上保存，现在统一）；引导第 2 步写明「你书签栏里的网站，已经放了 N 个」；引导第 3 步和「更多 › 关于」加底栏说明 | Chrome 原来新标签页上自己加的快捷方式扩展读不到，底部页脚扩展也关不掉、读不到开没开（Chrome 138 起才有），只能说明右键隐藏或在「自定义 Chrome」面板里关。测试：unit/onboard.test.mjs 加 1 项、新场景 first-install-sites；样本 fresh 的快照更新（全新安装不再马上保存，和 KNOWN_ISSUES 里写的一致）；故意改坏 13 处，第一轮漏了「已有布局也被换掉」（样本里没有自己列表的网站图标），补了测试后全部发现；全量回归 101/102，唯一失败的就是这个快照，更新后通过；安装测试 4/4；截图浅色、深色、英文没有报错和对比度问题。只在全新安装时多读一次书签，没测性能 |
| 2026-12-19 | 版本号改成 2.3.0 并打包（dist/homebase-2.3.0.zip）：重新生成模板目录（适用版本跟着变成 2.3.0）；商店说明里 bookmarks 权限的用途加上「全新安装时把书签栏的网站复制到默认主页（只读）」 | 测试里写死的「当前版本 2.2.9」改成读 manifest.json（unit/catalog.test.mjs、场景 catalog、share-export、templates），以后改版本号不用改测试。全量回归 101/102，唯一失败是 catalog 场景里写死的版本文字，改完单独重跑通过；安装测试（全新安装、从 1.0.0、2.1.0、2.2.4 升级）4/4；包的检查通过，52 个文件 |
| 2026-12-24 | 独立审查后修 bug（31 处）：同步加版本向量（core/sync.js：bumpVV、mergeVV、missesMine、unseen；app.js：meetRemote、takeSync、onSyncMeta）；新电脑原样用同步来的主页、引导让位（onbYield）；日夜主题收到同步后只在本机换；冲突副本和读不了的原数据列进「以前的版本」；分享布局改成默认去掉；天气查城市（新 core/cities.js，编辑面板能选同名的地方）；工具栏弹窗在没有布局时也能加网站（popupPending）；网址识别 HBPalette.toUrl；重画时保留正在输入的字（keepTyping）、输入法选词时不重画；排序、弹窗、删书签、恢复默认、导入撤销等不再丢东西；书签栏按 folderType 找；窄窗口、长文字、零点、时差 | 审查由没参与开发的 agent 做，每条先在旧版本上复现再改。新场景 7 个（sync-new-device、sync-two-devices、links-safe-edit、typing-safe、recovery-list、popup-before-layout、weather-places），放到旧版本上全部失败；故意改坏 28 处全部抓到。同步是用模拟的 chrome.storage.sync 测的，没有用两台真电脑试 |
| 2026-12-24 | 版本号改成 2.3.1 并打包（dist/homebase-2.3.1.zip）：重新生成模板目录 | 单元测试、发布检查、真实安装和升级（含 2.3.0 → 2.3.1）、模板目录和同步相关场景 |
