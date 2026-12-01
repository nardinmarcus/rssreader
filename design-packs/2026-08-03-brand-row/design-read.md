# Design Read — Sidebar Brand Row

## Target and job
侧栏顶部 brand 行：品牌身份（logo + Namoo Reader）+ 三个动作（精选 / 提交 / 收起侧栏）。
任务：让这一行从「三个各自为政的按钮」变成「一个协调的工具组」，同时保住完整品牌名。

## Audience and usage scene
桌面阅读工作区的高频入口行。用户每次打开都看到它；精选/提交是低频动作，toggle 是中频。
264px 侧栏内必须同时容纳身份与动作。

## Incumbent evidence（实测计算样式，非截图猜测）
| 元素 | 尺寸 | 背景 | 边框 | 圆角 | 颜色 |
|---|---|---|---|---|---|
| brand-name | 107×18 | — | — | 0 | text-0 / 760 |
| 精选 | 30×30 | **白底** | 灰边 | 8px | text-1 |
| 提交 | 30×30 | **透明** | 无 | 8px | text-1 |
| toggle | 26×**32** | **白底** | 有 | **999px** | text-2 |

四处不一致：①精选有底/提交无底 ②toggle 圆形其它方形 ③高度 30/30/32 不齐 ④toggle 用更浅的 text-2。
截图的「乱」= 三个动作三种视觉语言，没有统一的节奏与对齐。

## Design authority state
`documented`。DESIGN.md 完整且权威：克制、黑白灰 + 单色 accent、1px 边界、8px 圆角、
图标按钮 ≥32×32/6px 圆角、动作克制。DESIGN.md:252 已批准「精选只通过品牌头部唯一触发器进入」——
精选在 brand 行是既定产品决策，不动。

## Determined and missing elements
已定：品牌名完整保留（上次教训）、精选/提交改纯图标（已批准）、token 与圆角体系。
待 workshop 定：**三个动作按钮的统一视觉规格**（尺寸/底/边/圆角/颜色的共同契约）。

## Reference intent
`named`-ish：Linear / Vercel / Feedly 的工具组做法——同组动作共享一个视觉规格。
不复制品牌，只借鉴「工具组一致性」这一关系。

## Preserve, extend, replace, or create
`preserve`：不动品牌身份、拓扑、token。只统一 brand 行动作组的组件规格。

## Functional and content invariants
- 品牌名 "Namoo Reader" 完整，永不省略
- 精选触发器唯一入口（DESIGN.md:252），periodicals-mode off 时隐藏
- 提交仍打开 openSubmitLinkModal；toggle 仍折叠侧栏
- label 留 DOM，折叠/移动断点自治
- 不改 token、不改深色模式语义

## Visual opportunity
把三个零散按钮收敛成一个共享尺寸/底/边/圆角的工具组，用一致性消除「乱」，同时保住完整品牌名。

## Constraints and anti-goals
- 不引入彩色/渐变/装饰；维持黑白灰 + 单色 accent
- 不改名字为 RSSReader（已评估否决，动不了乱、伤品牌）
- 不动其它断点的既有行为
- 不增大 brand 行高度（min-height 64px）

## Open facts
- 精选按钮当前「白底+灰边」是否是有意的 active 语义？（hover/active 才该有底，默认应克制）

## Initial dials
- variance: 2 — 工具类既有世界，只做组件规格收敛，不发明新语言
- motion: 1 — 高频工具区，仅 hover 过渡
- density: 7 — 导航/控制高密度，符合「紧凑控制」原则
