# Surface Brief — Sidebar Brand Row

Selected direction: A — 现状收敛 · 统一为无框幽灵图标

## Scope and visitor mode
侧栏顶部 brand 行（桌面展开态）。visitor_mode=operate：高频看到的身份行 + 三个低频/中频动作。
不改拓扑、不改 token、不改深色语义。

## Audience, job, and action
读者每次打开都看到此行。任务：一眼识别品牌，且三个动作（精选/提交/收起）协调不抢戏。

## Evidence and real content
实测计算样式（design-read.md）：精选白底+灰边、提交透明无边、toggle 白底+999px 圆+26×32+text-2，
四者不一致是「乱」的根源。品牌名 "Namoo Reader" 完整（107px）为不可变内容。

## Design foundation binding
`documented` 基线 preserve。沿用 DESIGN.md token：--bg-2 hover、--accent-soft active、--text-1 默认、
8px 圆角、1px 发丝边界、单色 accent。不引入新按钮语言。

## Chosen direction and memorable moment
方向 A：三个动作收敛为**一组同规格无框幽灵图标**——30px/8px/text-1，hover 出 bg-2 灰底，
active 用 accent-soft。 memorable moment：三动作第一次「看起来像一组」，品牌名完整不被砍。

## Structure and responsive behavior
- 行结构：`[logo 30px][name][spacer][精选][提交][toggle]`，动作组右对齐、间 4px。
- 折叠/移动/periodicals 断点：label 本就 display:none，只显示图标，天然兼容，不动这些规则。
- toggle 保持 position:absolute 浮右缘（不占 flex 位）。

## Components, states, and motion
- ghost icon button：30×30、8px 圆角、透明底、无边、text-1；hover bg-2 + text-0；active accent-soft。
- motion：仅 hover 0.16s ease，无其它动画（dial motion=1）。
- 可访问性：title + aria-label 保留；键盘焦点 --focus-ring。

### 收起/展开按钮图标（全页统一，方案 2 ChatGPT 风）
- 图案：方框 rx2.5 + **加粗侧条（stroke 3.2）、无箭头**；展开态侧条在动作侧，收起态镜像。
- 四个图标 redraw（仅改 SVG，图标名不变，JS 切换逻辑不动）：
  - panel-left-close：框 + 左粗条（展开时，左栏可收起）
  - panel-left-open：框 + 右粗条（收起后，点可展开）
  - panel-right-close：框 + 右粗条（展开时，右栏可收起）
  - panel-right-open：框 + 左粗条（收起后，点可展开）
- 应用点位（全页统一）：#sidebar-toggle、#left-collapse-toggle、#context-close、#agent-open。
- 实现：只改 public/lucide-icons.js 四个图标的 path，HTML/JS 引用与 setElementIcon 逻辑零改动。

## Assets and implementation consequences
- 改 public/styles.css（brand-action ghost 规格 + toggle 统一）、public/lucide-icons.js（4 图标）。
- 前端资产 query version 需按文件 hash bump（index.html + sw.js + SHELL_CACHE token），并有回归断言。
- lucide-icons.js 也有版本断言（pwa-shell.test.js），改它需一并 bump。

## Constraints and anti-goals
- 不改品牌名、不改 token、不引入彩色/渐变/阴影。
- 不动其它断点行为；不增大 brand 行 min-height 64px。
- 不把 toggle 改成有底/描边样式（保持与精选/提交同一 ghost 语言）。

## Unresolved decisions
无。方向 A 与图标方案 2 均已用户确认。
