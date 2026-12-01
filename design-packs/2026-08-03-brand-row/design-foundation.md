# Design Foundation — Sidebar Brand Row

## Authority state and evidence
`documented`。DESIGN.md 是完整权威的设计系统：克制、黑白灰 + 单色 accent、1px 边界、
8px 圆角、图标按钮 ≥32×32/6px。token 权威实现位于 public/styles.css。
本次为 `preserve`：不动品牌身份与 token，只统一 brand 行动作组的组件规格。

## Reference evidence and adaptation
`reference_mode: none`。未采用外部品牌参考。方向上借鉴了工具类产品（Linear/Vercel/Feedly）
「同组动作共享一个视觉规格」的普遍关系，但不复制任何品牌的 identity、token 或拓扑。

## Product character and principles
桌面阅读工作区，结构优先、动作克制、内容优先。brand 行是高频看到的身份行，
应安静、清晰、不抢正文。品牌名完整是底线（上一版 ellipsis 砍名被否）。

## Determined, provisional, and open elements
- determined：品牌名完整；精选/提交纯图标（已批准）；精选唯一入口（DESIGN.md:252）；token 不变。
- provisional：动作组统一规格 = 方向 A（30px/8px/text-1 无框幽灵，hover bg-2，active accent-soft）。
- open：无（实现细节为 calibration，见 surface-brief）。

## Candidate system matrix
四方向共享 typography/color token/spacing/motion/accessibility，差异集中在 shape + depth + components：

| 维度 | A(选) | B | C | D |
|---|---|---|---|---|
| shape | 30px/8px | 30px/8px | 容器8px/内32px | 26px/6px |
| depth | 无框无底,hover灰底 | 白底+灰边 | 1px外框+发丝线 | 无框,hover现 |
| components | 三枚同 ghost | 三枚相同 chip | 融合为一段 | 浅灰小点 |
| color(active) | accent-soft | 实心accent反白 | accent-soft | accent |
| 风险 | active较弱 | 略重 | 语义混杂 | 可发现性低 |

## Global versus surface decisions
- global（并入 DESIGN.md 组件规则）：brand 行内的「动作组」统一为一种图标按钮规格——
  无框、hover 弱表面、active accent-soft，不引入第二种按钮语言。
- surface（surface-brief）：brand 行的具体尺寸/间距/状态实现。

## Accessibility, localization, and platform constraints
- 保留 title + aria-label；30px 触达（桌面）；键盘焦点环 --focus-ring。
- 折叠/移动断点自治（既有 display:none 规则不受影响）。
- 深色模式用语义 token，不写死色值。

## Decisions requiring approval
无未决。方向 A 已经用户选择确认（selection.json source=user）。
