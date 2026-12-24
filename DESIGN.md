---
version: 1.0
name: Namoo Reader Design System
description: >-
  Namoo Reader 的现行产品设计系统：以中性画布、多栏阅读工作区、紧凑控制界面和舒展正文为核心，支持浅色、深色与跟随系统三种主题模式。

colors:
  canvas: "var(--bg-0)"
  surface: "var(--surface)"
  surface-muted: "var(--bg-2)"
  surface-pressed: "var(--bg-3)"
  text-primary: "var(--text-0)"
  text-secondary: "var(--text-1)"
  text-tertiary: "var(--text-2)"
  accent: "var(--accent)"
  accent-soft: "var(--accent-soft)"
  on-accent: "var(--brand-logo-fg)"
  border: "var(--border)"
  border-subtle: "var(--border-subtle)"
  border-strong: "var(--border-strong)"
  focus: "#2f5f9f"
  focus-halo: "rgba(47, 95, 159, 0.18)"
  semantic-green: "#2f6f4e"
  semantic-blue: "#3e6383"
  semantic-amber: "#7b642f"
  semantic-red: "#d14b4b"
  light-canvas: "#f7f7f6"
  light-surface: "#ffffff"
  light-muted: "#f2f2f1"
  light-pressed: "#e8e8e6"
  light-text: "#171717"
  light-text-secondary: "#4f4f4a"
  light-text-tertiary: "#696963"
  dark-canvas: "#0a0a0a"
  dark-surface: "#141414"
  dark-muted: "#181818"
  dark-pressed: "#242424"
  dark-text: "#f4f4f5"
  dark-text-secondary: "#c7c7c7"
  dark-text-tertiary: "#858585"
  shell-side: "var(--fr-side)"
  shell-canvas: "var(--fr-canvas)"
  shell-text: "var(--fr-text)"
  shell-text-secondary: "var(--fr-text-2)"
  shell-text-tertiary: "var(--fr-text-3)"
  shell-accent: "var(--fr-accent)"
  shell-accent-soft: "var(--fr-accent-soft)"
  shell-line: "var(--fr-line)"
  shell-hover: "var(--fr-hover)"
  shell-active: "var(--fr-active)"
  shell-warn: "var(--fr-warn)"
  shell-light-accent: "#214a37"
  shell-light-text-tertiary: "#63636c"
  shell-dark-accent: "#6fbf95"
  shell-dark-text-tertiary: "#94949c"

typography:
  ui:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
    fontSize: 13px
    fontWeight: 560
    lineHeight: normal
    letterSpacing: normal
  ui-strong:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
    fontSize: 12.5px
    fontWeight: 780
    lineHeight: normal
    letterSpacing: normal
  meta:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
    fontSize: 11.5px
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: normal
  reader-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
    fontSize: "clamp(24px, 2.2vw, 32px)"
    fontWeight: 720
    lineHeight: 1.22
    letterSpacing: normal
  reader-body:
    fontFamily: "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', Georgia, serif"
    fontSize: 16.5px
    fontWeight: 400
    lineHeight: 1.88
    letterSpacing: normal
  reader-h2:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif"
    fontSize: 24px
    fontWeight: 820
    lineHeight: 1.32
    letterSpacing: normal

rounded:
  xs: 4px
  sm: 6px
  md: 8px
  lg: 10px
  pill: 999px

spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  xxl: 24px

components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.ui-strong}"
    rounded: "{rounded.md}"
    minHeight: 34px
    padding: 7px 12px
    borderColor: "{colors.accent}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-secondary}"
    typography: "{typography.ui-strong}"
    rounded: "{rounded.md}"
    minHeight: 34px
    padding: 7px 12px
    borderColor: "{colors.border-subtle}"
  icon-button:
    backgroundColor: transparent
    textColor: "{colors.text-tertiary}"
    rounded: "{rounded.sm}"
    minHeight: 32px
    minWidth: 32px
  search-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-primary}"
    typography: "{typography.ui}"
    rounded: "{rounded.md}"
    minHeight: 34px
    padding: 7px 11px
    borderColor: "{colors.border-subtle}"
  entry-card:
    backgroundColor: transparent
    textColor: "{colors.shell-text}"
    rounded: "{rounded.md}"
    padding: 10px 10px 11px 20px
    gap: 12px
  asset-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.md}"
    padding: 11px 12px
    borderColor: "{colors.border}"
  asset-section:
    backgroundColor: transparent
    textColor: "{colors.shell-text}"
    borderColor: "{colors.shell-line}"
    padding: 0
  ai-pane:
    backgroundColor: "{colors.shell-canvas}"
    textColor: "{colors.shell-text}"
    borderColor: "{colors.shell-line}"
    headerHeight: 50px
  reader-content:
    typography: "{typography.reader-body}"
    maxWidth: 70ch
    paragraphGap: 1.08em
  onepage-sheet:
    backgroundColor: "#fbfaf6"
    textColor: "#20221f"
    borderColor: "#d9dbd3"
    rounded: 3px
---

# Namoo Reader Design System

本文档描述 Namoo Reader 当前采用的设计语言和实现约束，供产品、设计与开发协作者共同使用。视觉 token 的权威实现位于 [`public/styles.css`](public/styles.css)，页面结构位于 [`public/index.html`](public/index.html)，普通阅读交互和主题行为位于 [`public/app.js`](public/app.js)；受模式控制、且不接管普通阅读状态机的精选期刊读取骨架隔离在 [`public/periodicals.js`](public/periodicals.js)。代码与本文档不一致时，以当前代码为准，并在同一次变更中更新本文档。

## Design Principles

Namoo Reader 是桌面应用式的聚合阅读工作区，不是创作工具，也不是营销型网页。界面需要同时容纳订阅范围、文章列表、阅读内容与 AI 上下文，因此设计重点是建立安静、清晰、可持续阅读的信息层级。

- **结构优先**：用分栏、表面色和 1px 边界建立层级，不依赖大阴影和装饰。
- **紧凑控制，舒展阅读**：导航和控制区保持高密度，正文保持足够字号、行高与行宽。
- **动作克制**：主题前景色承担主要动作；绿、蓝、琥珀、红只表达语义状态。
- **内容优先**：favicon、缩略图和正文图片是内容证据，不是背景装饰。
- **任务聚焦**：桌面并列展示工作区，窄屏只保留当前任务所需的主区域。

## Colors

### Theme System

产品支持浅色、深色和跟随系统三种模式。组件必须使用 `--bg-*`、`--surface`、`--text-*`、`--accent`、`--border*` 等语义变量，不要在组件内直接写死浅色或深色值。

| Role | Light | Dark |
|---|---|---|
| Canvas `--bg-0` | `#f7f7f6` | `#0a0a0a` |
| Primary surface `--surface` | `#ffffff` | `#141414` |
| Muted surface `--bg-2` | `#f2f2f1` | `#181818` |
| Pressed surface `--bg-3` | `#e8e8e6` | `#242424` |
| Primary text `--text-0` | `#171717` | `#f4f4f5` |
| Secondary text `--text-1` | `#4f4f4a` | `#c7c7c7` |
| Tertiary text `--text-2` | `#696963` | `#858585` |
| Accent `--accent` | `#111111` | `#f5f5f5` |
| Border `--border` | `#e2e2df` | `#2b2b2b` |

浅色模式使用暖灰画布和白色活动表面；深色模式使用近黑画布和分级黑灰表面。三级文字灰阶必须保留，不能把所有文字压成同一对比度。

### Semantic and Focus Colors

| Token | Value | Purpose |
|---|---|---|
| `--semantic-green` | `#2f6f4e` | 成功、正向状态 |
| `--semantic-blue` | `#3e6383` | 信息、对话状态 |
| `--semantic-amber` | `#7b642f` | 提醒状态 |
| `--semantic-red` | `#d14b4b` | 错误、风险、删除动作 |
| `--focus-ring` | `#2f5f9f` | 键盘焦点轮廓 |
| `--focus-halo` | `rgba(47, 95, 159, 0.18)` | 键盘焦点外圈 |

语义色通过 `color-mix()` 与当前主题表面混合形成背景和边界。它们不能替代主要动作色，也不能大面积铺满界面。

### Reader Shell Palette

阅读器主界面（侧栏、条目列表、阅读器，即 `#app:not(.workspace-page-open)` 下的三栏，以及右侧 AI 上下文栏 `#agent-pane`）使用一层独立的 `--fr-*` token，并在这些区域内把 `--accent`、`--text-*`、`--border*`、`--bg-*` 重新映射到它们。我的空间、管理后台和覆盖式弹窗仍使用上表的全局 token。

| Role | Light | Dark |
|---|---|---|
| Sidebar `--fr-side` | `#f5f5f4` | `#18181a` |
| List / reader canvas `--fr-canvas` | `#ffffff` | `#111112` |
| Field `--fr-field` | `#f4f4f3` | `#1e1e21` |
| Hairline `--fr-line` | `#ececea` | `#26262a` |
| Hover `--fr-hover` | `rgba(24,24,27,.045)` | `rgba(255,255,255,.05)` |
| Selected `--fr-active` | `rgba(24,24,27,.075)` | `rgba(255,255,255,.085)` |
| Text `--fr-text` | `#18181b` | `#ededef` |
| Secondary `--fr-text-2` | `#52525b` | `#b4b4bb` |
| Tertiary `--fr-text-3` | `#63636c` | `#94949c` |
| Accent `--fr-accent` (Namoo 深绿) | `#214a37` | `#6fbf95` |
| Accent soft `--fr-accent-soft` | `rgba(33,74,55,.09)` | `rgba(111,191,149,.14)` |
| Starred `--fr-warn` | `#b7791f` | `#d9a441` |

- 深绿是阅读器主界面唯一的强调色：当前订阅类型、阅读标签选中态、链接、未读点和键盘焦点轮廓都用它。普通行的选中态用中性的 `--fr-active`，不用强调色铺底。
- 琥珀 `--fr-warn` 只用于收藏星标和抓取异常点，不承担动作。
- 三级文字 `--fr-text-3` 在画布、侧栏以及 hover / 选中行上都必须达到 4.5:1（由 `test/accessibility-floor.test.js` 守护）。
- 侧栏在任何页面（包括我的空间、管理后台）都使用这套 token；`#app` 内的键盘焦点统一为 2px `--fr-accent` 轮廓加 2px offset，不叠加 `--focus-halo`；唯一例外是 AI 栏输入框这类复合输入容器，由容器画 1px `--fr-accent` 边线代替内部文本框的轮廓。全局 `--focus-ring` 与 `--focus-halo` 用于 `#app` 之外的弹窗和独立页面。

## Typography

### UI Typography

界面统一使用系统 sans 栈 `--font-ui`。普通导航和列表文字主要处于 12.5–14px，辅助信息为 11–11.5px；通过 400–820 的字重变化建立层级。功能性文字（标签、计数、时间、徽标文案）不低于 11px；只有 favicon 首字母、拖拽手柄这类装饰性字形和 Onepage 纸张内的标注可以更小。

- 面板、标签和重要控件使用 750–820 的高字重。
- 普通导航和列表项使用约 560–700 的中等字重。
- 时间、计数和辅助说明使用三级文字色，不靠进一步缩小字号隐藏信息。
- 输入、按钮和原生控件继承 `--font-ui`，不建立局部字体系统。

### Reading Typography

正文默认使用 `--font-reading`，并允许读者切换苹方、宋体、楷体、衬线、等宽和黑体等阅读字体。

| Element | Default |
|---|---|
| Article title | 阅读器主界面为 `clamp(24px, 2.2vw, 32px)` / 1.22 / 720，`text-wrap: balance` |
| Body | 16.5px / 1.88；最大宽度 70ch |
| H2 | 24px / 1.32 / 820 |
| H3 | 19px / 1.32 / 820 |
| Paragraph gap | 默认 1.08em，并按语言配置调整 |

阅读设置可以修改字体、字号、行高和行宽。CJK 与混合语言内容会获得额外行高和相应段距，正文容器不得绕过这些变量硬编码尺寸。

## Spacing, Shape, and Depth

### Spacing

全局间距采用 4、8、12、16、20、24px 六级 scale。组件内部允许使用与具体几何相关的 6、7、10、11px，但不要把这些局部值扩展成第二套全局间距系统。

### Shape

- 8px 是输入、按钮、标签和普通卡片的主圆角。
- 4px 用于 favicon、微型控件和紧凑内容。
- 6px 用于图标按钮；10px 用于播客封面和较大入口。阅读器主界面不使用 7px 等中间值。
- 999px 只用于胶囊标签、分段选择和圆形控制。
- 普通工作区不使用大面积 16–24px 的软卡片语言。

### Depth

工作区整体保持平面化。默认层级来自表面色、分区位置和发丝边界；常规选中态使用 `0 1px 1–3px` 的弱阴影，浮层和偏好面板才使用更明显的阴影。模糊只用于固定浮动控制或对话框背景，渐变只用于分隔线、阅读标记等结构提示；二者都不是基础表面语言。

## Layout

### Desktop Workspace

默认工作区由四个功能区域组成：订阅侧栏、条目列表、阅读器和 AI 上下文。区域彼此独立滚动，通过 4px 分隔/拖拽区域连接。

- 订阅侧栏基准宽度为 264px；64px 图标轨只由宽度派生（阅读模式空间不足、窄屏），没有手动切换按钮，也不读写保存偏好。
- 左侧只有一个折叠控件：阅读器顶栏左端的“收起左侧”，同时收起侧栏和条目列表；右端对称放置 AI 侧栏开关。两者使用不带箭头的 `tool-panel-left` / `tool-panel-right` 图标，不靠换图标表达状态：左侧是一个切换按钮，用 `aria-pressed` 和标题表达；右侧有意拆成两个动作按钮——AI 栏收起时顶栏右端的 `#agent-open`（“展开 AI 侧栏”）和栏头右端的 `#context-close`（“收起 AI 侧栏”），同一时刻只出现一个，位置相同（861px 以上，AI 栏的固定行与阅读区一样预留滚动条槽位，常驻滚动条下两者也重合；860px 以下 AI 栏在正文下方，不预留），开栏后由栏内按钮接替；用键盘操作其中一个后，焦点移到接替它的按钮上，不落回页面顶部。它们是“打开 / 关闭”动作而不是切换开关，因此**不加 `aria-pressed`**；状态由按钮名称和栏是否可见表达。不要只给其中一个加 `aria-pressed`，如需改成单一切换按钮，必须同时合并两者。
- 条目列表通常在 292–340px 之间；阅读模式会收窄或隐藏列表，把宽度让给正文。
- 阅读区占据剩余空间，正文内部仍以阅读行宽约束，不横向铺满。
- AI 上下文栏桌面基准宽度约 300px，可折叠；它是辅助区，不压缩正文到不可读宽度。
- AI 上下文栏与阅读区同为 `--fr-canvas` 平面，只用左侧一条 `--fr-line` 发丝线分隔，整栏不使用阴影和卡片（980–861px 阅读模式下它作为右侧覆盖层展开，此时按浮层规则保留投影）：
  - **栏头**：高 50px，与阅读顶栏同一条水平线，底部发丝线。“AI 伴读 / 我的划线”是无框文字标签：未选中 `--fr-text-3`，选中 `--fr-active` 底加 600 字重；右端“收起 AI 侧栏”是 30px 无框图标按钮。
  - **模型行**：模型选择为 `--fr-field` 底、无边框、6px 圆角、30px 高；设置为无框图标按钮；底部发丝线。
  - **对话**：AI 回复直接排在画布上，不套框；读者的提问用 `--fr-field` 底、8px 圆角、无边框；元信息与消息操作用 `--fr-text-3`。
  - **快捷提示词**：无边框胶囊，`--fr-field` 底、`--fr-text-2` 字。861px 以上换行显示，“…”（管理常用提示词）排在最后，不遮挡任何提示词；860px 以下保持单行横滑，右缘渐隐提示可滑动。
  - **输入框**：`--fr-field` 底、8px 圆角、无阴影，聚焦时只出现 1px `--fr-accent` 边线；发送是无框图标，可发送时为 `--fr-accent`。
  - **失活状态**：未登录或未配置模型时，快捷提示词和发送按钮只用一种方式降明（`--fr-text-3` 加约 0.8 不透明度），不叠加多重透明度，明暗主题下都要能看清。消息操作图标为 `--fr-text-3`、6px 圆角，不再额外降透明度。
  - **窄屏触控**：860px 以下栏头标签高至少 36px，“收起 AI 侧栏”至少 40×40px，“…”至少 36×36px。
  - 空态的“AI”圆标用 `--fr-field` 底和 `--fr-text-2`，不使用强调色。

### Selected Periodicals Workspace

精选期刊的唯一入口是侧栏视图栏右侧、收藏旁边的“期刊”图标（`view-periodicals` 图标，可访问名称“精选期刊”）；它与收藏同属个人视图，不是 Source、订阅类型或订阅组节点，也不计入订阅源数量。1181px 以上保持不变的 Source sidebar、Periodical navigation 与 Periodical document 三栏，AI context 及其分隔线不占列；861–1180px 使用现有 64px 图标轨与导航/正文并列；860px 以下切换为列表—详情模式。

日报、周报和月报使用标准 tab/tabpanel 关系；URL 与 history state 共同恢复 cadence、period key、分页游标以及列表/正文滚动。期刊索引、正文和 evidence availability 只读取 SQLite 投影并保持 network-only；Service Worker 只缓存阅读 shell，不缓存任何业务 API。

期刊正文面向读者：事件标题直接打开站内主证据文章（不可用时打开原站链接），标题下只显示来源和时间；分数、入选理由和评分分量收在“入选理由”折叠区，证据列表保持折叠。没有 AI 摘要时（`summaryStatus: fallback`），概览在前端按事件数、来源数和主题重新表述，不直接展示已冻结的规则文案。

从期刊打开文章后，阅读器顶部显示“返回某期 · 第 N / M 篇”，文末显示本期上一篇 / 下一篇；`J`/`K`、方向键和窄屏返回键都沿用本期顺序。这个上下文只写在该次访问的 `history.state.periodical` 里：刷新和浏览器后退会恢复，从别处打开文章即清除，普通阅读的列表顺序不受影响。

### Reader

阅读器由顶栏、来源行与标题、正文/翻译/速览内容和“我的划线”区域构成。正文默认最大宽度 70ch，图片自适应容器；代码块和表格在空间不足时独立横向滚动。沉浸模式隐藏其他工作区，只保留阅读器。收起左侧或沉浸时，标题、目录和正文共用同一条左边缘，栏宽仍跟随读者的“栏宽”设置。

- **顶栏**：位于阅读栏顶层并铺满整栏，sticky，高约 50px（8px 上下内边距加 34px 控件行）。左端是“收起左侧”；右侧依次是阅读标签分段控件、细分隔线、无边框工具图标（标为未读、收藏、点赞、复制内容、分享、在浏览器打开原网页、字体设置）和 AI 侧栏开关。“标为未读”是 `tool-unread` 图标的切换按钮，快捷键 `m`；当前条目未读时按下态为 `--fr-accent`，打开条目仍会自动标为已读。分享优先调用系统分享面板，不支持时复制本页链接；没有网页链接的条目隐藏“打开原网页”。顶栏不再放“沉浸阅读”按钮：沉浸就是左右两侧都收起，快捷键 `i` 仍可切换，沉浸时左右两个开关保留可见，作为退出方式。静止时没有底边，开始滚动后才出现发丝线。字体设置面板挂在顶栏下方右对齐展开，滚动后仍在可视区。
- **来源行**：只保留来源图标与名称、作者和发布时间；日期未知时省略，不写“未知日期”。源级统计（已存篇数、历史覆盖说明）放在筛选单个源时的列表横幅里，站内访问数不在阅读器显示。
- **工具计数**：收藏、点赞计数为 0 时只显示图标。

阅读模式固定显示“原文 / 翻译 / 速览”三个标签，均为两字（完整名称“中文翻译”放在 tooltip 里；播客节目的“原文”显示为“节目说明”）。Onepage 在全站界面文案中统一称为“速览”（阅读器、我的空间、贡献主页、管理后台、站点 AI 路由、通知和订阅 feed 描述）；代码、路由、数据字段和 AI 提示词内部仍用 `onepage`。界面只有中文；如将来加入英文界面，“速览”对应 Overview。形态为图标加文字的分段控件；阅读栏宽度小于 700px 时，未选中的标签收成图标，当前标签保留文字。内容尚未生成时由对应面板展示空态，不能通过隐藏标签改变导航结构。默认打开原文；具体资产深链优先。

### Onepage

Onepage（界面名称“速览”）是文章衍生的编辑纸张，不复用普通卡片外观。它使用米白纸张 `#fbfaf6`、深色墨色 `#20221f`、3px 圆角和更强的编辑排版；深色主题切换为 `#191b18` 纸张和 `#edeee8` 文字。该样式只用于 Onepage 内容，不扩散到主工作区。

## Components

### Buttons and Inputs

- **Primary button**：使用 `--accent` 背景和 `--brand-logo-fg` 前景，默认高度至少 34px、8px 圆角。一个局部区域只保留一个主要动作。
- **Secondary button**：使用活动表面、弱边界和次级文字；hover 提高边界与文字对比度。
- **图标**：全站只用 MingCute 一套图标（线性 `_line` 为主，侧栏视图栏用实心 `_fill`），不混用 Lucide 或手绘 SVG。图标源是 `scripts/mingcute-icons.json`，新增或替换图标改这个文件后运行 `npm run icons:generate` 重新生成 `public/lucide-icons.js`（文件名沿用历史，内容已全是 MingCute），并同步资源 hash。阅读器顶栏和工具用 `tool-*` 系列；纯图标按钮图标 18px，与文字并排时 16px。
- **Icon button**：默认至少 32×32px、6px 圆角；阅读器主界面的桌面紧凑图标（品牌行“+”、侧栏账号区、顶栏工具）允许 28–30px 方形，860px 以下提升到至少 40px（480px 以下阅读器顶栏工具为 34×40px）；窄屏主导航入口保持约 44×36/38px。
- **Search and form controls**：使用活动表面、弱边界、8px 圆角和系统 UI 字体；搜索框高度 34px。
- disabled 状态降低不透明度并保留清晰的禁用指针，不通过颜色变化伪装成可用控件。

### Navigation and Selection

- 普通导航行保持透明，hover 使用 `--fr-hover`，选中使用中性的 `--fr-active` 加 600 字重。订阅类型按钮的选中态在完整侧栏只把图标和文字变成 `--fr-accent`，在 64px 图标轨与 860px 以下再加 `--fr-accent-soft` 底色；键盘焦点只显示焦点轮廓，不借用选中色。
- 双段或多段选择器使用 8px 容器/按钮圆角；选中项使用活动表面、较强边界和极浅阴影。
- 类型 badge 使用胶囊形状、弱边界和小字号，只承担状态说明。
- **我的空间**（`#my-dashboard-page`，沿用全局 token）是一张平面：右上角“公开页 / RSS / 管理后台”只用 1px 边界、不加阴影；“个人资料 / 我的 AI / 我的贡献 / 账户安全”分页标签不套外框容器，标签透明，hover 使用 `--bg-2`，选中使用 `--accent-soft` 底与 `--accent` 文字，均不加阴影。

**侧栏结构**（自上而下）：

1. 品牌行：Logo 与名称，右侧唯一的“+”入口（发现与添加）。
2. 视图栏：一行实心圆角图标（`view-*` 系列），图标下只显示数字，不显示名称。左侧是订阅类型（全部 / 文章 / 资讯 / 播客，数字为该类型列表首屏最新 100 篇中的未读篇数，超过 99 显示 `99+`，为 0 或尚未加载时不显示数字；计数范围必须与列表首屏一致，不按时间窗统计，以免“全部标为已读”后仍残留数字），细竖线后是个人视图（收藏，数字为收藏篇数，为 0 时不显示；期刊，不显示数字；期刊功能关闭时只剩收藏）。名称和数字放在悬停或键盘聚焦时出现的 tooltip 里（名称加计数小块），也写进可访问名称；触屏不弹 tooltip。打开收藏或期刊时，当前订阅类型降为三级文字色，只表示下方订阅源列表的范围；收藏选中为琥珀色实心星，期刊选中为深绿。64px 图标轨中两组纵向排列，以横线分隔。
3. “订阅源 N”标题与来源行，视图栏和来源列表之间不插入其他行。来源行高约 30px、透明、不是卡片；右侧计数始终显示（含 0），为纯数字不套胶囊，0 使用 `--fr-text-3` 与 400 字重。
4. 账号与主题控制。

**发现与添加**：同一任务只保留一个入口。“+”打开“发现与添加”对话框：上方搜索公众号与播客目录并申请接入；底部固定一行“没找到？提交一篇文章链接”的表单。在搜索框粘贴 `http(s)` 链接时不再查询目录，而是把链接填入底部表单并高亮。

### Cards

- **Entry card**：无边框、无阴影的透明行，内边距 10px 10px 11px 20px（左侧留给未读点）、列间距 12px、8px 圆角；hover 使用 `--fr-hover`，选中使用 `--fr-active`，不靠边界或阴影区分状态。按订阅类型切换形态：
  - **文章**：来源与时间一行，标题 14px/640 最多两行，摘要 12.5px 最多两行，右侧 72px 方形缩略图（无图则省略）。
  - **资讯**：严格单行，约 35px 高：favicon、标题（13.5px/560，单行截断）、时间、收藏星标各占一列，下方不再显示摘要或元信息。
  - **播客**：左侧 56px 封面（10px 圆角），右侧节目名、标题与一行摘要。
  - 未读点在左侧边距内，单行行与内容垂直居中；已读标题降为 `--fr-text-2` 与 500 字重。
- **Asset card**：活动表面、1px 边界、11×12px 内边距和 8px 圆角，用于我的空间、贡献主页等列表中区分原始文章与沉淀资产。
- **Asset section**（阅读器内的中文翻译面板，以及标签下方的“我的划线”）：不套卡片框——无背景、无边框、无阴影、无内边距，与文章标题和正文共用同一条左边缘。翻译的分节条是左侧 12px/600 `--fr-text-3` 标签加右侧操作，下方一条发丝线；“我的划线”以上方发丝线分节。分节条内次要按钮和下拉框只保留 `--fr-line` 边线、无阴影，主按钮保留 `--fr-accent` 底、无阴影；操作过多时换行到右侧，标签不折行，按钮不被拉伸。阅读滚动区保留稳定的滚动条槽位；861px 以上阅读列宽度跟随读者的“栏宽”设置（`--reader-measure-setting`），不随内容语言变化，所以切换“原文 / 翻译 / 速览”时标题和左边缘保持不动，只有正文行宽在列内按语言调整（`--reader-measure`）。译文与原文共用 `.reader-content` 正文排版；“对照”在每个段落上方以次级文字色显示原文，译文保持主文字色，代码和未改动的文字不重复，选择跨文章记住（`fr_translation_compare`）。
- **Empty state**：直接位于画布上，使用低对比图标和简短说明，不额外套大卡片。
- **Loading / failed state**：首批订阅源和文章返回之前，条目列表显示静态占位行和“正在加载订阅内容…”，侧栏显示“正在加载订阅源…”，计数保持空白；空态文案只在数据确实为空时出现。首次加载失败时列表保留原因和“重新加载”操作，重新渲染不得把它替换成空态。占位行不做持续动画。
- **Popover / preferences**：活动表面、8px 圆角、明确边界和较强阴影；仅浮层使用该深度。
- **划线工具条**（`#annotation-popover`）：选中正文后在选区上方居中出现一行“划线 / 批注 / 问AI / 复制”（图标 16px 加文字，按钮高 32px），只有“划线”用 `--accent`；触屏或上方空间不足时放到选区下方，滚动时跟随选区。它不抢焦点，不重复显示选中的原文。点“批注”才在原位换成无内框的输入区，由浮层画 1px `--accent` 边线，选区用琥珀底色预览划线效果；`Esc` 只关闭浮层，不退出阅读。

### Media

favicon 使用居中 cover 和 4px 圆角；条目缩略图使用 cover 裁切；正文图片保持 `max-width: 100%`、自动高度和 8px 圆角。第三方图片颜色不进入产品调色板。

## Interaction and Accessibility

- 常规交互使用约 140–160ms 的颜色、边界、阴影或透明度过渡；列表与卡片 hover 不使用上浮位移。
- hover 只能作为补充反馈；所有可操作元素必须保留 `:focus-visible`。
- 键盘焦点使用 2px `--focus-ring`、2px offset 和 `--focus-halo` 外圈。
- `prefers-reduced-motion: reduce` 下，动画和过渡缩短到 1ms，并删除 hover/active 位移。
- 图标按钮必须提供可访问名称；状态切换使用适当的 `aria-*` 属性表达当前值。
- 阅读模式使用标准 tab/tabpanel 关系，并支持方向键、Home 和 End；文章切换快捷键不能抢占表单、链接、按钮或标签页按键。
- 危险确认使用原生对话框，默认焦点落在取消操作，Enter 不得作为 document 级隐式确认；Toast 使用常驻 polite live region。
- 覆盖式弹窗（登录、发现与添加、常用提示词、AI 模型配置）的面板声明 `role="dialog"`、`aria-modal="true"` 并由标题命名；打开时焦点进入弹窗，Tab 在弹窗内循环，关闭后焦点回到触发它的控件。
- 表单字段使用可见标签，占位符只承载格式提示，不能充当字段名称。
- 正文颜色、语义色和失活状态都必须在明暗主题下保持可辨识度。

## Responsive Behavior

响应式策略是切换工作模式，而不是等比缩小桌面四栏。

- **1500px 以下的阅读模式**：侧栏折叠为 64px 图标轨，并逐步收窄条目与上下文栏。
- **1181px 以上**：允许完整桌面工作台；AI 上下文尊重桌面保存偏好，空间不足时可以临时收起。
- **1180–981px 的阅读模式**：隐藏条目列表，保留 64px 图标轨、阅读器和按需右侧 AI 上下文。
- **980–861px 的阅读模式**：阅读器独占主区域；AI 默认收起，显式打开时作为右侧覆盖层，不压缩正文。
- **980px 以下的列表模式**：保留 64px 图标轨与单一内容列，隐藏上下文栏和拖拽线。
- **980px 以下的文章模式**：侧栏和条目列表都已隐藏，阅读器头部首位显示高度至少 44px 的“返回”控件；它关闭阅读器、把列表地址写入新的历史记录，并把焦点和滚动位置落回刚读的条目。沉浸模式下不显示。
- **860px 以下的文章模式**：阅读器占满视口；顶栏第一行是“返回”、工具图标（不含沉浸阅读；复制内容、打开原网页、字体设置和删除收进“更多操作”菜单）和 AI 侧栏开关（标签与工具之间的竖分隔线在此宽度隐藏），触控目标至少 40px；480px 以下“返回”只保留箭头（可访问名称不变），工具图标宽 34px、高 40px，保证 360px 宽度时仍在同一行；第二行是四列等宽阅读标签，高度至少 44px 并保留文字；来源行为纯文本；AI 默认收起，显式展开时位于下方，最大约 38vh。
- **窄屏正文**：使用约 20px 横向和 64px 底部内边距，文章模式顶部为 10px；图片自适应，代码块和表格独立滚动。
- **720px 以下的“我的 AI”**：配置列表完整展开、随页面滚动，不放进固定高度的小滚动框；同步状态是列表下方一行 12px `--text-2` 小字，与配置名左对齐，不加灰底和分隔线；底部操作栏（获取模型 / 测试连接 / 删除 / 保存）固定在视口底部，四个按钮等宽排成一行，不透明 `--surface` 底加一条上方发丝线，不用向上的雾状阴影遮挡表单。
- **560px 以下**：进一步压缩阅读偏好、上下文 tabs 和局部复杂组件，不改变主导航模型。

响应式自动收起属于当前视口的派生状态，不得写入用户保存的桌面偏好。没有活动文章时上下文保持关闭且不显示开启入口；`focus=chat` 等明确路由意图可以覆盖当前视口默认值。

## Usage Rules

### Do

- 用语义变量实现组件，确保浅色、深色和跟随系统模式同时成立。
- 优先使用分区、表面色和边界建立层级，保持 8px 主圆角与轻阴影。
- 保持紧凑 UI 与舒展正文的双重节奏。
- 保持主要动作稀缺，语义色只用于状态和反馈。
- 在移动端隐藏次要区域，让当前阅读或浏览任务占据主区域。
- 修改组件时同步验证键盘焦点、减少动态效果和两套主题。

### Don't

- 不要把普通列表全部改成带厚阴影的白色大卡片。
- 不要用饱和语义色替代主题主动作色。
- 不要把装饰渐变、玻璃模糊、霓虹发光或持续动画扩展为大面积视觉语言。
- 不要把移动端做成桌面四栏的缩小版本。
- 不要把 12–14px 的 UI 密度复制到长文正文。
- 不要在组件中绕过主题、阅读和间距变量写死局部体系。
- 不要为同一任务设置两个相似入口（例如分开的“添加”和“发现”），也不要为同一区域设置两级折叠按钮。
- 不要在文章阅读头部展示源级统计或站内访问数。

## Maintenance

设计变更应先落在现有架构中：样式修改 [`public/styles.css`](public/styles.css)，结构修改 [`public/index.html`](public/index.html)，普通阅读交互修改 [`public/app.js`](public/app.js)。受模式控制的精选期刊读取交互保持在 [`public/periodicals.js`](public/periodicals.js)，不得接管普通阅读的历史与状态机。新增 token 前先确认现有语义变量无法表达需求；修改前端资产时，同时更新页面中的资源版本和对应回归断言。
