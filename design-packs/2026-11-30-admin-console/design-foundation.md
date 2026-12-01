# Design Foundation

## Authority state and evidence
- foundation_state: `documented`。根目录 `DESIGN.md` 与 2026-11-30 渲染截图一致：中性画布、8px 主圆角、黑色主按钮、13px 系统字体 UI、浅/深/跟随系统三主题。
- 用户在本轮把「视觉风格」列为差异维度，因此 B–D 可以偏离 DESIGN.md；A 是现状基线。

## Reference evidence and adaptation
未采用外部参考（`reference_mode: none`）。

## Product character and principles
- 后台是 Operate 表面：先回答「哪里需要处理」，再提供处理入口。
- 每项设置都写明影响范围（站点 / 所有读者）。
- 模型只能来自供应商拉取结果；Key 只写不读，显示后 4 位与验证时间。

## Determined, provisional, and open elements
- 已定：分区（概览、审核、订阅源、用户、AI）、AI 任务列表、Key 规则、模型来源规则、`/admin` 路由。
- 待选：导航结构、概览形态、AI 配置流程、密度、视觉风格（见下表）。
- 实现时校准：实时数字的接入方式、深色对比度实测、矩阵键盘导航细节。

## Candidate system matrix
第一轮矩阵已被否决（见 `round1/index.html`）。第二轮以 `linear.app` 为工艺参考，统一满足：图标导航与头像徽章、大字号强层级、质感与微动效；强调色统一为 Namoo 深绿。

| 维度 | A 精修现状 | B Namoo 工作台 | C 米色便当盒 | D 路由图谱 |
|---|---|---|---|---|
| typography | 标题与数字 30px 收紧字距 | 12.5px 紧凑，ID/快捷键等宽 | 问候 32px、数字 44px | 句式大字 30px，AI 标题 26px |
| color | 浅色中性 + 深绿 | 近黑四级表面 + 提亮绿 | Namoo 米色 + 深绿主卡 | 石墨深色 + 绿色连线 |
| spacing | 面板 16px | 列表行 11px，紧凑 | 宽松，卡片 16px | 节点 34px，正文 22px 边距 |
| shape | 12px 卡片 | 8px，胶囊标签 | 18px 大圆角 | 10–12px 节点，胶囊导航 |
| depth | 细线 + 淡投影，悬停抬起 | 细线 + 顶部高光，无投影 | 暖色投影，磨砂抽屉 | 高光 + 选中光圈，磨砂弹层 |
| layout | 大标题 + 胶囊标签 + 面板 | 图标侧栏 + 收件箱 + 预览面板 | 悬浮图标坞 + 便当盒 + 抽屉 | 胶囊导航 + 时间线 + 连线画布 |
| components | 大数字卡、模型芯片、带标识下拉 | 收件箱行、属性面板、模型开关 | 便当盒卡、供应商卡、模型胶囊 | 时间线事件、节点、弹出选择器 |
| imagery | 线性图标、头像叠放 | 线性侧栏图标、彩色标识 | 悬浮图标坞、头像叠放 | 任务图标、状态节点 |
| motion | 渐入、抬起、芯片过渡 | 预览滑入、开关滑动、保存栏浮出 | 渐入、抬起、坞放大、抽屉滑入 | 连线画出、弹层浮出、时间线右移 |
| accessibility | 沿用焦点环，44px | 深色对比度实测，44px 标签栏 | 米色对比度实测，44px 坞 | 连线图需列表等价视图与键盘选择 |

## Global versus surface decisions
- 全局：选中 A 不改 DESIGN.md；选中 B/C/D 需决定新风格只用于后台还是推广到全站。
- 表面：导航、概览形态、AI 流程只属于 `/admin`。

## Accessibility, localization, and platform constraints
- 中文为主，长供应商名与模型 ID 需要换行或截断规则。
- 手机端触控目标不小于 44px；三主题下状态色对比度需达标。

## Decisions requiring approval
- 选择一个主方向（可附加组合说明）。
- 若选 B/C/D：新视觉只用于后台，还是更新全站 DESIGN.md。
