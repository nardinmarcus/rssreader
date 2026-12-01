# Design References

## Selection basis
第一轮四个方向（存档于 `round1/index.html`）被整体否决，理由是「不够现代、不够时尚」。用户进一步说明想要三种效果：图标侧栏和头像徽章、大字号和强层级、质感和微动效；不要品牌渐变。后台是 Operate 表面，参考对象应当是成熟的产品界面，而不是营销页。

## Recommendation and rationale
- 推荐：`linear.app`。它的价值在于产品界面的工艺：分层的表面、发丝线、精确的字号层级、单一强调色、键盘优先。这正好覆盖用户要的三种效果，也适合管理工具。
- 主要代价：这种风格被大量模仿，必须靠 Namoo 自己的品牌色和内容细节做出辨识度。
- 用户决定：接受推荐，`linear.app` 作为唯一主参考，不设对照参考。

## Transferable traits
- 表面阶梯：用 3–4 级明度区分画布、面板、悬浮层，少用阴影。
- 发丝线边框，以及抬起的面板顶部那条极淡的高光边。
- 标题用负字距，正文和标题用同一套字体；眉题用略正的字距做分类标签。
- 强调色只出现在主按钮、焦点环、选中态和品牌标识上。
- 键盘优先：⌘K 跳转，列表可以用方向键操作。

## Rejected traits and collision risks
- 不用 Linear 的薰衣草蓝 `#5e6ad2`，改用 Namoo 品牌深绿 `#214a37`（深色界面里提亮使用）。
- 不照搬 Linear 的字体、Logo、文案、导航结构和截图式营销版面。
- 不采用「只做深色」的规则：后台需要支持浅色、深色和跟随系统三种主题，四个方向里浅色和深色各占一半。
- 和 DESIGN.md 的冲突点：DESIGN.md 禁止大面积渐变、玻璃模糊和持续动画。本轮只在抽屉或浮层上用轻微模糊，动效只在进入页面和交互反馈时出现，不做循环动画。

## Project adaptation
- 强调色来自 Namoo 品牌图标里的深绿和米色。
- 内容和数据形状来自现有后台：审核、订阅源、用户、站点 AI 的七个任务，Key 只写不读，模型只能拉取后选择。
- 中文排版：标题负字距按中文适当减小，正文保持系统中文字体。

## Applied supplements and exclusions
`linear.app` 在内置参考库里没有补充文档，本轮只使用核心分析文档。

## Provenance and known gaps
- 来源：`library:linear.app`，冻结副本在 `references/linear.app/DESIGN.reference.md`。
- 这份参考分析的对象是 Linear 的营销站，不是 Linear 应用本身；应用内的密度和交互细节属于推断，标为推断。
