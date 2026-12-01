# Design Read

## Target and job
目标：Namoo Reader 管理后台整体重构。后台从「我的空间」中独立为 `/admin`，以两张代表屏验证方向：**概览**（管理员进入后台的第一屏）和 **AI**（站点供应商、拉取模型、任务模型、Key 状态）。
任务：管理员快速知道哪里需要处理，并能可靠地配置站点付费 AI，过程中不手填模型 ID。

## Audience and usage scene
- 主用户：站点管理员（当前 1 人，即站长），偶发、低频进入，桌面为主，偶尔用手机处理审核。
- 次用户：普通读者不进入 `/admin`；他们在 `/me` 的「我的 AI」中只读看到站点 AI 状态。

## Incumbent evidence
- 2026-11-30 本地隔离实例截图（1440×900、390×844）：我的空间 8 个标签，分「个人」「站点管理」两组；站点管理含 用户管理 / 内容审核 / 订阅源 / 站点 AI。
- `DESIGN.md`（documented）：中性画布、8px 主圆角、黑色主按钮、13px UI、浅/深/跟随系统三主题。
- `public/index.html`、`public/app.js`（`renderSiteAiAdmin`、`siteAiRouteRowHtml`）、`public/styles.css`。
- 服务端：`/admin` 路由已存在（`server.js:2162`）；`/api/admin/versioned-pipeline-status`、`/api/admin/periodicals-status` 已实现但前端未使用。
- 评审结论（同会话 impeccable critique，25/40）：两个 AI 入口语义冲突；站点 AI 先路由后供应商的顺序倒置；每行「下拉 + 模型 ID 自由输入」；卡片套卡片；手机端标签占约 200px。

## Design authority state
- foundation_state: `documented`（`DESIGN.md` 与渲染界面一致）。
- 用户本轮明确允许「视觉风格」作为差异维度，因此 B–D 可偏离 DESIGN.md 的配色或材质；A 为现状基线。若最终选中偏离方向，合同动作需升级为 `replace`（仅限后台表面或全站，选定后确认）。

## Determined and missing elements
已确定（用户决策）：
- 后台独立为 `/admin`；「自带 Key」留在 `/me`，后台 AI 页只管站点配置。
- 模型只能「拉取后选择」，不允许自定义模型 ID；列不出模型的供应商不支持。
- 站点 Key 只写不读；保存后显示后 4 位、验证时间和「更换 Key」。
- 范围包含 P1–P3 全部与手机端。
待工作坊决定：导航结构、概览形态、AI 配置流程、信息密度、视觉风格。

## Reference intent
`none`：用户未指定外部参考品牌。

## Preserve, extend, replace, or create
`extend`：在既有产品世界中新增独立后台表面；视觉是否替换由选定方向决定。

## Functional and content invariants
- 后台分区：概览、审核（投稿 + 订阅源申请）、订阅源、用户、AI。
- AI 任务固定为：默认、标题翻译、全文翻译、改写草稿、Onepage、文章对话、期刊摘要。
- 供应商协议：OpenAI 兼容 / Anthropic 兼容；Base URL 必须公网 HTTPS。
- Key 永不回显；供应商被任务使用时不可删除或停用。
- 模型来自 `GET /models` 拉取结果，服务端校验任务模型必须在供应商已启用的模型中。

## Visual opportunity
最大机会是让「这项设置影响谁、现在是否正常」在第一眼可见；值得保留的是现有的克制中性色、紧凑 UI 与 8px 几何。

## Constraints and anti-goals
- 原生 JS、单容器，不引入新框架或服务。
- 不做仪表盘式装饰指标、不虚构数据；草图中的数字均为示例数据形状。
- 不做卡片套卡片；不把后台做成营销页。
- 手机端触控目标 ≥44px。

## Clarification record
- Q：两个 AI 入口放哪？A：拆开放（后台只管站点，`/me` 管自带 Key）。→ 后台 AI 页不出现自带 Key。
- Q：列不出模型的供应商？A：直接不支持。→ 拉取失败即不能保存。
- Q：从哪开始？A：先出版式草图。→ 本 Design Pack。
- Q：差异维度？A：导航结构、信息密度、概览页形态、AI 配置流程、视觉风格全选。→ 四个方向在五个维度都拉开。
- Q：代表页面？A：概览和 AI 两屏都画。

## Open facts
- 抓取异常、待审数等实时数字需接入现有接口；草图使用示例值。
- 选中偏离 DESIGN.md 的方向时，是否只用于后台还是推广到全站，待选定后确认。

## Initial dials
- variance 6：用户允许视觉探索，但后台是 Operate 表面，结构熟悉度仍重要。
- motion 2：低频管理操作，只需要状态反馈，不需要动效叙事。
- density 7：管理员需要一屏看到供应商、模型和任务映射。
