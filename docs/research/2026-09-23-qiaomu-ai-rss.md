# Qiaomu AI RSS：可用于优化 Namoo Reader 的能力研究

> 研究时间：2026-09-23（北京时间）｜研究对象：joeseesun/qiaomu-ai-rss｜研究目标：吸收参考项目的能力，优化现有 Namoo Reader
>
> 范围校正：不开发或接入 Obsidian 插件，不新增独立客户端。参考项目的产品形态只是背景，判断标准是其能力能否改善我们当前产品。初稿将插件接入与 Obsidian 输出置于中心，偏离了用户目标；本稿已改为站内产品改进优先。

## 执行结论

**最值得吸收的是连续阅读、素材整理和来源管理能力，让用户在现有 Namoo Reader 中读得顺、找得到、用得上。不是另做一个插件。**

`qiaomu-ai-rss` 是 Obsidian 插件；生成中文翻译和改写的是它连接的 QMReader 服务。Namoo Reader 已经基于 QMReader 演进，因此翻译、改写、文章伴读、公开资产和抓取/AI 分离，大多不是这次研究发现的新能力。[S1][S8][N1]

对当前产品最有价值的三个方向：

1. **连续阅读的上下文恢复**：频道 A → B → A 后，恢复文章、阅读版本、筛选、搜索和位置，直接优化现有阅读器。
2. **从整篇收藏到可引用材料**：在当前选区和复制入口提供带来源、版本的摘录；完整正文可结构化导出。若进一步建设站内私人素材收集，应单独定义权限与存储，不把它混入公开点评。
3. **订阅发现与内容身份治理**：在现有源管理中加入精选目录、OPML 预览导入；对真实重复文章做稳定身份识别，保留旧收藏与深链。

多媒体文稿有研究价值，但应作为独立探索，不应把作者的公共接口当成已经可自托管的稳定模块。完整离线缓存则与 Namoo 现行 ADR 冲突，不列入顺手借鉴范围。

**推荐顺序：先优化现有阅读体验，再补摘录/导出和源管理；播客文稿作为后续内容能力验证。所有改进都落在当前 Namoo Reader，不以接入插件为前提。**

### 研究结果速览

| 候选能力 | 我们的现状 | 建议 |
| --- | --- | --- |
| 按频道恢复阅读现场 | 当前切源会 reload，缺少对方那样的完整 checkpoint | 第一优先，优化现有阅读器 |
| 选区摘录与材料整理 | 有划线点评、链接与正文复制，私人素材收集不等于公开点评 | 第二优先，先增强引用复制；站内保存另定边界 |
| 当前阅读版本导出 Markdown | 现有正文复制主要是纯文本 | 第二优先，补结构与来源/版本元数据 |
| OPML 与精选发现 | 有 Built-in/Custom Source 和审核入口，未见 OPML | 有价值，但保留管理员/审核边界 |
| 微信/播客稳定身份 | 现有源内 ID 主要依赖 GUID 或 URL | 针对真实重复样本做适配器 |
| 播客文稿 | 已有音频、YouTube 阅读入口；未见 Podscribe 管线 | 探索，不把“有播放”当“有逐字稿” |
| 插件接入与新客户端 | 不属于本次产品优化目标 | 排除；不为兼容插件新增 API |
| 全文离线、Vault 文件夹阅读 | 与 Web 服务产品边界不同 | 暂不纳入 Namoo Web |
| 整包复制插件代码 | 插件当前 GPL-3.0-only；Namoo 为 MIT | 不作为默认方案 |

## 一、研究范围与证据等级

本报告不是只读 README 的功能介绍。实际执行了以下工作：

- 克隆插件完整 Git 历史，并固定在 `4947601bad60fc0efc60765db1167fd0d79fdcd2`，对应 `0.19.8`。
- 获取公开 QMReader 源码，固定在 `95efab925273924963d2fdb474a67890261402e3`。
- 对照 Namoo 本地代码基线 `cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7`。工作区已有其他未提交修改，本研究没有改动它们。
- 阅读订阅解析、API schema、阅读状态、摘录、图片缓存、导出、公众号身份、多媒体处理和相关测试。
- 执行插件 `npm run check`：**10 个测试文件、92 个测试通过，TypeScript 与构建通过；lint 为 0 error、8 warning**。
- 执行上游只读 `test:live`，验证公开源、文章、资产接口与游标分页。
- 对两个生产站点做有限匿名 GET，不登录、不生成 AI、不刷新源、不写生产数据。
- 添加并运行两项研究专用合成探针，复现频道接口依赖以及版本化翻译信息丢失。这两项不是上游原有测试，不混记成上游 94 测试。

证据分级：**A1** 为本轮源码、GitHub API、测试或接口实测；**A2** 为维护者 README、旧验收记录和官方产品文档；**C** 为尚未独立复核的 issue/PR 自述；**判断** 为本报告的推论或建议。核心结论尽量由 A1 支撑。

没有完成的验证也很明确：没有把插件安装进用户的 Obsidian；没有手机真机测试；没有批量抓取 1,342 个博客；没有复核所有播客文稿的授权、完整性与持续可用性；没有证明 public QMReader checkout 能部署出当前线上全部能力。历史截图与作者旧验收记录不能替代这些缺口。

## 二、它究竟是什么：先拆开插件、服务与上游关系

### 2.1 一个界面里，实际有四条数据路径

Qiaomu AI RSS 把不同来源放进同一个阅读器，但它们的能力并不一样。[S2][S3][S4][S5]

**Qiaomu 服务内容**走 `RssApi`。插件读取源列表、文章列表、单篇正文，以及已有的翻译/改写。远端调用使用 GET，20 秒 UI 超时，Zod 验证返回结构。文章主体失败才阻断阅读；可选的翻译或改写失败会留下警告，不把整个文章一起丢掉。

**个人 RSS/Atom**走 Obsidian 的 `requestUrl`，直接向订阅地址请求。它不会把源上传到 Qiaomu，也不会为这些个人文章调用 Qiaomu AI。个人源默认只有原文，复用本地已读、收藏、图片和摘录。不要把“能订阅任何 RSS”解释为“任何 RSS 都能免费生成中文改写”。

**库内 Markdown**经 `VaultSources` 读取用户选择的文件或文件夹。标题优先使用 frontmatter 的 `title`，原文地址使用 `source` 或 `url`。正文由 Obsidian 原生渲染，能够处理内部链接和本地附件。这是 Obsidian 宿主能力，不是一个可直接移到 Web 的服务端文件扫描功能。

**海外播客文稿**走当前 Qiaomu 服务的 Podscribe 路由。插件能获取节目、单集和已有 segments，但不是自己转写音频。对 All-In、Joe Rogan，还会谨慎匹配已有视频频道条目；不能唯一匹配就不伪装成完整单集视频。[S2]

### 2.2 它和 Namoo 不是两个完全无关的项目

公开 QMReader README 明确包含 RSS 聚合、双语标题、正文翻译、乔木改写、文章对话、公开资产、贡献者页和 fetch/AI worker 分离。Namoo README 则明确标示基于 QMReader，并已发展出六段式创作草稿、Onepage、版本化翻译和自己的管理模型。[S8][N1]

因此，横向比较不能把这些共同基线当成插件的优势。对我们而言，插件更像是“同一家内容后端长出来的另一种消费方式”：Namoo 强在加工与发布，插件强在把内容放进个人笔记空间。它提供的不是替换 Namoo 的理由，而是一个检查输出端是否顺手的镜子。

这也解释了一个容易被名字误导的地方。项目叫 AI RSS，却不在插件里组织模型调用、付费额度、任务调度或内容生成权限。它消费已有 AI 资产，因而阅读端可以轻得多。把这种轻量感照搬成 Namoo 的全部产品形态，会丢掉我们原本要解决的创作与可追溯加工问题。

## 三、纵向分析：十六天的密集演进，如何塑造现在的形态

这个仓库很年轻。没有足够证据支撑“多年成熟路线”的叙事，也没有必要编造创始人动机。能可靠还原的是公开提交、发布记录、README 自述和用户反馈。以下日期以北京时间叙述；GitHub release 时间采用 UTC 时会相差一天。[S6][S7]

### 3.1 内容后端先出现，Obsidian 终端后来补上

QMReader 仓库创建于 2026-06-10。其公开 README 把产品定位成向阳乔木自用的 RSS 工作台：先抓取技术内容，再补中文翻译和风格改写，最后通过公开资产让阅读产出可复用。到 7 月，公开代码已经有抓取、AI、账号和公开阅读资产等基础。[S8]

这段前史决定了插件不必从零解决内容生产。它能够直接读取已有 API，把主要开发投入放到 Obsidian 里的阅读动作。插件 README 也说明，交互参考作者自己的 QMReader iOS，根据公共 API 独立开发，不是其他 Obsidian RSS 插件的 fork。[S1]

我们不必从“这是一个有 AI 的阅读器”开始学。真正的问题是：同样拿到文章、翻译和改写，Obsidian 宿主怎样改变了用户的下一步？

### 3.2 9 月 7 日：从阅读列表迅速转向“记下来”

仓库于 9 月 7 日建立，早期一系列版本集中补齐个人 RSS、Atom、OPML、精选发现与阅读设置。紧接着，重心转向 Daily Note：从简单保存内容，发展成文章标题、原文链接、选区摘录、回到读过版本的内部链接，以及旁边打开笔记的分屏行为。[S6]

这不是多一个导出按钮那么简单。每一轮修正都在减少阅读和写作之间的摩擦：新订阅后直接进入对应频道；读者选中文字时就能摘录；日记在旁边打开而不是把阅读器顶走；同篇文章重复摘录集中到同一个标题下面；追加笔记时读取编辑器尚未落盘的内容，避免覆盖用户正在输入的文字。[S3]

这些动作连接起来，才形成一个可持续使用的流程。RSS 文章不再只是读过即走的信息，而是写作桌面旁边随手可拿的材料。对 Namoo 最值得学习的正是这种连接，而不是它使用了哪个字体或把按钮放在哪个角落。

同时，这一阶段也暴露了宿主集成的成本：Vault 名称空格需要正确编码；Live Preview 的链接不是普通阅读视图链接；CodeMirror 拖放与原生文件拖放不同；现有笔记可能有未保存编辑。这些具体修复说明，“把内容传过去”通常只占一半工作，另一半是尊重接收端的数据与交互规则。

### 3.3 许可证分叉：同一个作者，不等于同一种可复用性

9 月 7 日的 `2dd4d79` 将插件整体改为 GPL-3.0-only，保存先前 MIT 声明并说明不撤销已授予许可。其前一个主线提交 `9c0bf60e7a1f9f27c2f1c60c1c75d7797779d406` 中，根 LICENSE 仍是 MIT。[S9]

这是一个真实的工程边界：当前插件、历史插件、公开 QMReader 后端不能共用一张许可结论。历史快照可按当时授予的许可评估，但后来新增的检查点、媒体、目录和导出代码，不会因为旧版本曾经是 MIT 就自动成为 MIT。

对我们更实用的方式，是把行为规范独立描述清楚，再沿 Namoo 现有架构实现；目录数据则从原始 MIT 数据源获取。只有当某段历史实现确实显著节约工作、且能固定清楚来源和版权时，才值得逐文件审查历史代码复用。

### 3.4 频道恢复与字体减重：从演示走向长时间使用

`0.17.0` 增加按频道持久化阅读检查点：文章、版本、搜索、筛选、已载入页面和两个滚动位置。切回已访问频道时不立即把它刷新掉，再次选择当前频道也不重置。针对图片晚到、布局变化和中途切换，代码配有 ResizeObserver 和请求代次控制。[S3]

这类能力往往比醒目的 AI 按钮更决定长期使用感受。连续研究通常会在几个信息源之间来回切换，恢复现场可以减少“我刚才读到哪儿”的反复寻找。

同一天的 `0.18.0` 又把先前五套离线字体缩成一个 7,554 codepoint 的朱雀仿宋子集，其他字体用系统字体，把构建预算压到 5 MB。当前 release 的 `main.js` 为 4,995,332 bytes，本轮本地构建显示约 4.8 MiB。[S6][S7]

这次减重不是纯视觉选择，而是宿主插件分发成本的取舍。不过，字体小了并不代表状态存储和文章列表就轻了。读者数量、源数量和文章数量增长后，另一个瓶颈开始显现。

### 3.5 手机卡顿反馈：快迭代不等于规模化成熟

Issue #29 仍开放，用户反馈手机端“好卡”；目前可见评论为空。PR #30 提出条件请求、失败退避、正文与配置分离、列表窗口化、稍后读与阅读统计，仍为 OPEN。[S10]

PR 作者报告了 90 个订阅、2,081 篇缓存场景下的大文件写入和同步问题。这些数字是贡献者自述，不能当作本轮独立测量。源码能够确认的事实是：现有 `persist()` 会保存完整 `state`；每个刷新完成的源都会调用持久化；文章正文可能同时存在于订阅、最近缓存、收藏、savedArticles 和 channelStates 中。[S3][S4]

所以可以下的判断是“存在全量状态写入与重复持有正文的增长压力”，不能下的判断是“手机卡顿已经被证明由某一函数造成”，更不能把未合并 PR 的能力写成当前版本已经具备。

这个案例对 Namoo 的价值在于提示我们：借鉴检查点行为时，只保存必要的引用和位置；不要因为对方 API 简洁就复制其整包状态模型。

### 3.6 9 月 21—23 日：向多媒体扩张，也开始修正内容身份

后续版本新增原生音频播放、YouTube 嵌入，以及公众号目录和播客文稿。移动端安全区连修数次，说明桌面窄窗检查并不足以覆盖手机宿主布局。当前验证文档仍明确存在真机未验证项。[S6][S11]

播客方向尤其有信息量。最初把 YouTube 频道视作播客源，会把 Shorts 混进完整单集；后续版本改用 Podscribe 单集目录，再根据标题和日期唯一匹配视频。媒体可播放、文稿可读、中文改写可用，被拆成不同条件。[S2]

公众号方向则暴露了另一类问题：服务端的共享源目录会混入用户订阅，插件用固定精选名单修正频道呈现；同一篇微信文章又可能因为不同跟踪参数和日期被保存为多个 entry。当前插件用 `__biz/mid/idx` 在列表展示层合并，并保留原有保存记录。[S5]

到 `0.19.8`，All-In 被从“乔木精选”移出，但仍可由用户搜索订阅。这不是失去播客能力，而是在重新区分“平台主动推荐”与“用户自行选择”。同样的区分对 Namoo 的 Built-in Source、Custom Source 和未来个人订阅很重要。

### 3.7 维护活跃，但不能拿 release 数证明成熟度

本轮 GitHub API 快照显示：插件 88 stars、16 forks；contributors 列表有 1 名；完整主线历史可达 64 个 commits；API 返回 34 个 releases。仓库显示 3 个 open items，实际是 2 个 issue 加 1 个 PR，而不是 3 个独立故障。[S7][S10]

这些数据只能说明当前体量和维护方式。大量集中在同一天的版本发布，说明开发密集，不等于经历了长期使用验证。CHANGELOG 仍主要停在 `0.18.2`，新增媒体和导出需以 releases 与代码为准；VALIDATION 中“无 Node/Electron 依赖”的旧描述也不能套在当前桌面导出上。当前 `desktop-export.ts` 在桌面分支使用 Electron 和 Node 文件接口。[S12]

**维护者记录了不少限制，这是优点；阅读者必须继续区分记录适用的版本，这是我们的责任。**

## 四、横向分析：真正的增量在哪里

### 4.1 与 Namoo Reader：加工能力不是缺口，输出和连续阅读才是

Namoo 的当前方向是读、理解、创作。已有六段式草稿约束作者补充真实经验；版本化翻译保留 document/version/hash；Onepage 绑定文档版本并区分私有和显式发布；公开资产有稳定深链；还有期刊、用户与源管理。[N1][N2]

Qiaomu 插件不替代这些。它没有插件端 AI 任务编排，也没有 Namoo 的 Onepage 与期刊语义。它的原文/翻译/改写 schema 只关心可读正文，不理解我们的 stale 状态、不可变版本、生成任务或发布权限。

反过来，Namoo 的 `copyReaderContent()` 调用 `activeReaderCopyText()`，主要从当前内容 DOM 取 `innerText`；已有复制链接能定位文章、翻译、改写、Onepage 或具体资产，但尚未将这些能力组合成结构化“保存到知识库”的输出。[N3]

这里的增量可以非常小而有用：

- 选区复制时，带上文章标题、原文、Namoo 当前资产深链与版本标识。
- 全文导出时，保留 Markdown 标题、链接、列表、表格、代码块，而不只是纯文本。
- 对 Onepage 或创作草稿，明确“这是派生资产”，不是把它包装成原作者原文。
- 输出之后，用户能在 Obsidian 的指定笔记或日记里继续写，而不强迫他们先到公开评论区留下文字。

这比新建一套“本地 RSS + 本地收藏 + 本地生成器”更贴近现有产品，也不会再制造两个互相不同步的阅读状态系统。

### 4.2 与公开 QMReader：最危险的是把线上能力误判成可部署代码

公共 QMReader checkout 最新主线提交日期为 2026-07-12；仓库 `pushed_at` 更晚并不能证明主线已包含 9 月服务能力。对该 checkout 的路由检索没有找到插件使用的频道分页、WeChat catalog 和 Podscribe 路由。[S8]

但同一天实测 `rss.qiaomu.ai`，这些接口确实存在。于是有三个不同层次：

1. **插件客户端代码开源且可构建。**
2. **生产服务返回了插件需要的数据。**
3. **公开后端源码可完整复现生产服务。**

本轮证明了前两条，没有证明第三条。它们不能互相代替。

对集成决策的影响很直接。如果仅为个人试用，可以消费作者提供的公开服务；若要把播客全文稿变成 Namoo 的长期能力，则需要我们自己的 provider adapter、数据许可、失败策略和维护能力，或者等待上游提供明确可复现的后端实现。不能因为插件里有一个 URL，就把它写进“直接集成即可”的开发清单。

### 4.3 从剪藏工具抽取产品机制，而不是引入其宿主

官方 Web Clipper 支持保存网页元数据，并按模板将内容追加到已有笔记或日记。[X1] 这里可借鉴的是“保存的内容必须带着上下文”：来自哪篇文章、哪种阅读版本、何时保存，以及重复保存如何处理。

对 Namoo，这些机制应落在现有阅读页的选区动作、引用复制和导出入口。原文、翻译、草稿切换之后，必须处理当前可见内容，而不是隐藏 DOM 或上一篇文章。若将来增加站内素材收藏，同篇文章可聚合多条摘录，同时保持每条摘录自己的版本和来源。

Obsidian 模板、URI 和客户端集成不纳入本次建议。它们是研究时查看的外部机制，不是用户要求的交付方向。

### 4.4 与 Readwise：值得学的是输出约定，而非再造云服务

Readwise 的 Obsidian 官方集成文档说明：可以自动同步新 highlight；新文章创建笔记，已有文章的 highlight 追加到底部；采用 append-only，避免覆盖用户在 Obsidian 的修改；模板使用 Jinja2 定制。[X3]

这给 Qiaomu 的“按文章分组摘录”提供了一个更长期的对照。稳定输出系统必须回答：何时重复、何时追加、用户编辑后如何处理、来源改变是否覆盖、再次同步会不会把手写内容弄丢。

Qiaomu 已经在编辑器缓冲区、串行写入、重复摘录合并方面做了具体处理，值得参考；但它的 Daily Note 功能仍依赖链接段落识别，没有通用可配置的插入锚点。Issue #28 正在请求把摘录放进日记中特定二级标题，而不是任意追加到末尾。[S3][S10]

Namoo 若从“复制 Markdown”开始，可以暂时不承担自动同步复杂度；如果用户后来真的需要自动同步，必须另设客户端存储、cursor、idempotency 和冲突策略。不要先做一个看起来像同步的 URI 按钮，再被迫补齐一个同步系统。

### 4.5 与 Miniflux：标准接口比私有路径更适合长期集成

Miniflux 官方 API 明确提供源、文章、分类、用户、OPML 导入导出和 integration 状态，并支持按应用创建 API key。[X4]

它对本研究的启发不是“应该换成 Miniflux”，而是让我们分清标准交换和专用客户端耦合：OPML 是订阅清单的交换格式；Markdown 是内容输出格式；Qiaomu 的 `/api/sources/:id/entries` 则是项目私有契约。前三者中的标准格式通常能服务多个工具，私有路由只解决特定客户端的接入。

Namoo 暂时不需要为了一个插件完整兼容第三方阅读器 API。但如果未来有多个客户端，至少应先提供稳定版本的 read contract、能力发现、分页规则、认证范围和错误语义，再谈跨端已读/收藏同步。当前 Qiaomu 插件没有把网站账户状态同步过来，匿名公共读取不能被当作完整客户端协议。

## 五、逐项拆解：哪些借行为，哪些接标准，哪些不要搬

### 5.1 第二优先：增强现有选区操作，形成带来源与版本的摘录

Qiaomu 的成功点是“一次选择，一次捕获，回得去”。`appendToDailyNote()` 将文章快照放入 `savedArticles`，先持久化，再写笔记；写入串行执行；笔记已在编辑器打开时读取 editor buffer 并局部替换，避免待保存内容被磁盘版本覆盖。[S3]

但它的快照不能直接等同于 Namoo 的不可变文档。保存 key 是 origin 加 entry ID，后续捕获同一篇文章会更新该 key 指向的 bundle；链接有阅读 mode，却没有 documentId/versionId。它解决的是“缓存淘汰后还能回去”，并不证明“未来永远回到捕获时的精确版本”。

**Namoo 应借用交互，不应降低版本模型。** 建议把一次摘录表示为：文章 ID、资产类型、精确资产/文档版本、选区文本、原文 URL、可用的精确 Namoo 深链、捕获时间。若原文没有可公开定位的固定版本，应在导出里保存选区文本与版本信息，并明确深链可能打开当前原文，不能假称所有原文链接已经可按历史 documentId 回放。

可以先只输出，无需立即新增服务端表。用户复制/下载得到 Markdown，能直接用于 Obsidian、其他笔记工具或写作稿件；未来需要私有摘录管理时，再引入有身份与权限的持久化实体。不能把私人摘录悄悄发布成既有的公开 Highlight Annotation。

建议验收包括：原文、翻译、草稿、Onepage 四种版本；同篇不同版本不能混为一份；标题含特殊字符不破坏 Markdown；无选区和空正文不能导出“成功”；引用的来源及版本要和实际正文相同；重复触发的去重只适用于本功能自己的捕获状态，不改用户手写内容。

### 5.2 第二优先：结构化 Markdown 导出，而不只是全文复制

插件当前 `article-export.ts` 用 Turndown/GFM 转换清理后的 DOM，保留标题、来源、作者、日期、版本和原文链接。桌面实现把图片保存到旁边的 `.assets` 文件夹，图片失败保留远程链接并提示；文件使用排他写入，避免静默覆盖。[S12]

这些细节适合转成 Namoo 的行为需求，但 Electron 的保存对话框、Node 文件系统和后台 BrowserWindow 不能直接拿到 Web 环境使用。

建议拆成两层：纯转换层负责输入资产到 Markdown 与 provenance；Web 交付层负责下载、复制或用户选定的存储。第一版先用远程图片 URL，并明确不承诺离线附件；确有需求再增加带资源的 ZIP 或客户端附件保存。否则，简单导出会演变成图片代理、抓取权限、跨域、容量和清理任务。

转换器可以直接评估 MIT 的 Turndown，而不是复制 GPL 的包装函数。若图片代理放到服务器，必须走现有的 URL、DNS/IP、重定向和大小限制；插件在用户本机 fetch 一个地址的信任模型，不适用于云端服务器 fetch。

PDF 的增量低于 Markdown。它有阅读和分享价值，但对后续搜索、双链、修改和写作引用不如 Markdown 灵活。可以后续补浏览器打印样式，不必为追平插件而立即引入 Electron 或 Headless Chromium 服务。

### 5.3 第一优先：按频道恢复阅读，而不是保存整个世界

插件保存了频道 entries、bundle、mode、filter、query、cursor、unread session 和滚动位置。优点是完整；问题是整个正文集合进入持久状态，频道越多越重。[S3]

Namoo 可以保存更窄的 checkpoint：用户/站点作用域、Workspace View、source/filter/query、entryId、assetId/mode、列表位置与正文锚点、更新时间。正文仍从现有在线 API 读取；恢复期间如果版本改变，应提示或用逻辑锚点定位，不能盲目把旧像素位置应用到新文档。

这里要保留 Namoo 自己的语义。当前点击已选源会取消源筛选；插件点击当前频道只是关闭选择器。两种行为各有逻辑，不能以“借鉴检查点”为名改掉我们现有的 toggle 语义。检查点应与是否取消筛选分开设计。

当前前端已经有 Workspace navigation owner 及异步失效保护。新增恢复应纳入已有导航所有权，不再平行添加第二套互相竞争的 generation 全局变量。重点测试 A→B→A、请求乱序、同频道操作、图片晚到、用户主动滚动取消恢复，以及在原文/翻译版本切换时的位置隔离。[N3]

这种“在线重新取内容 + 恢复引用和位置”不必违反 Offline Shell 的 ADR。持久化全文、离线显示文章则是另一个产品决定，需要重新讨论。

### 5.4 第二优先：OPML 作为迁移能力，发现目录作为编辑工具

插件的 OPML 行为清楚：导入先解析和预览；URL 去重；嵌套分组合并成路径；导入本身不抓取内容；超量拒绝；不覆盖既有名称和分组。个人源最大 100 个，单源检查前 200 项，最多缓存 50 篇和约 1 MB，正文超过 100,000 字符会截断提示。[S4]

这些边界值得学，但不能按默认值照抄。Namoo 是共享服务器，Custom Source 当前由管理员管理；普通用户提交链接先进入隔离审核。在这里开放“上传 OPML 即添加 100 个源并抓取”，会绕开现有产品与网络边界。

推荐的最小版本是管理员 OPML 导入导出：先预览新增、重复、非法与超量项；确认后按现有 Custom Source 管理流程处理；抓取在后台有界执行。普通用户若有需要，可把导入变成一批待审建议，而不是隐式开放个人订阅系统。

精选发现也不应追求数量。Qiaomu 提供 9 个精选作者，另把 1,342 个独立博客单独作为可搜索目录；浏览目录不逐一请求源，一键订阅时才验证。这个“短精选 + 大目录”的分层，比把上千个地址塞入 Built-in Source 更合适。[S5]

目录应从 `timqian/chinese-independent-blogs` 原始 MIT 数据快照获取，记录 revision、许可证和导入规则。当前快照并未全量活性验证，不能把 1,342 写成“1,342 个已验证可用全文源”。对 Namoo，优先从现有 AI/创作主题中挑小规模高质量目录，且避免覆盖管理员已经设置的启用状态、编辑优先级和显示顺序。

### 5.5 第二优先：对特定平台做稳定内容身份

微信的跟踪 URL 与小宇宙的 RSS 参数让同一内容出现多条记录。插件按微信 `__biz/mid/idx` 或小宇宙 episode path 提取 key，且只在同 source 内做展示合并；没有按标题粗暴去重。[S5]

Namoo 的 RSS entry ID 目前主要是 `source.id + GUID/URL/title` 的哈希，对 HN 有专门处理。我们不应直接改全站 ID 算法：已读、收藏、资产、注释和深链可能都依赖它。[N4]

更稳妥的是新增独立的 canonical identity 或 alias 映射：保留旧 ID、原始 URL 和导入证据；对已经证明等价的内容建立关联。先做同源展示去重，再评估抓取端归并与历史迁移。不同站点对同一事件的报道仍应是不同文章；内容归一和事件聚类必须分开。

验收要有“相同文章不同 tracking”“同标题不同正文”“同内容跨源”“微信短链接无法提取 tuple”以及旧收藏回跳。不支持的 URL 形态应返回 unknown，不猜 key。

### 5.6 探索项：把播客当研究材料，而不仅是播放器

我们已有 `audio` enclosure 解析和前端 `<audio>`，也有 YouTube 内容与播放器入口。播放器本身不是新增价值。[N4]

潜在新增价值是：完整单集身份、可查来源的逐字稿、时间标记/说话人（若提供）、中文翻译和基于文稿的创作材料。但当前插件把 segments 的文本拼成段落，并不构成完备的带时间轴研究系统；它也明确不保证小宇宙完整逐字稿可用。[S2][S11]

合理的独立实验可以只选少数高价值节目，逐集核对：是真正的完整节目还是 Shorts；文稿是否匹配标题、日期和主持人；文稿是源提供还是机器转写；能否公开再分发；不可用时能否退回原节目链接。

技术上应保留 `media`、`transcript`、`translation`、`creation draft` 四种派生产物的身份，而不是把播客摘要塞进 `content` 后就称作“全文”。转写成本、provider 合同、失效降级和错误匹配，比再放一个播放按钮更值得投入验证。

### 5.7 不建议直接迁移的三种能力

**完整离线存储**：插件天然依赖 Vault，Namoo 当前明确只允许 Offline Shell，不缓存 API 或正文。直接把最近 40 篇、收藏全文和图片缓存加进 Service Worker，违反已接受 ADR。若以后要做，需单独解决账号退出清理、容量、过期、权限和来源撤回。[N5]

**把服务端当 Vault 扫描器**：库内 Markdown 阅读在 Obsidian 内合理，但把个人笔记上传给 Namoo 服务并扫描，不是同一件事。可以以后做客户端桥接或用户显式导入，但不能作为本次 RSS 借鉴的顺带功能。

**以私有源全量轮询和 data.json 全量写入替代现有后台**：Namoo 的 SQLite、源刷新调度、不可变文档和任务管线已有自己的职责。插件的本机模型服务的是不同约束，没有迁移理由。

## 六、技术取证：哪些是可借鉴实现，哪些仍依赖外部服务

本章保留已做的接口与 schema 检查，作用是识别能力供应边界，不是提出插件接入任务。Namoo 不需要为了本次优化而兼容参考项目的专有路由。

### 6.1 两站匿名 GET 对照

以下为 2026-09-23 本轮观测，不是服务可用性承诺。仅列事实，不把单次时延当性能基准。[E1]

| 路径/能力 | Qiaomu 线上 | Namoo 线上 |
| --- | --- | --- |
| `/api/sources` | 200，88 个返回源 | 200，57 个返回源 |
| `/api/entries?limit=2` | 200 | 200 |
| 所选文章 detail/rewrite/translation | 均 200，资产可为 null | 均 200，翻译含 V2 状态字段 |
| `/api/sources/:id/entries?limit=2` | 200，hasMore 与 nextCursor | 404 |
| `/api/wechat/catalog` | 200，377 个账号 | 404 |
| `/api/podscribe/search?q=lex` | 200，5 个节目结果 | 404 |

Namoo 57 个匿名可见源不是“源目录只有 57 个”；README 的 77 个定义、默认启用数和线上启用集合属于不同维度，不能混为一谈。同理，上游 README 里的 61 个源属于 7 月快照，不能覆盖本轮 88 个返回源。

### 6.2 这些检查对现有产品优化的实际意义

**接口不同不等于产品缺陷。** Namoo 当前用 `/api/entries?source=...` 提供源内列表，不必为了参考项目新建相同路径。需要借的是分页与恢复的用户行为，不是 URL 命名。

**保留已有版本语义，不采用更弱的模型。** Namoo V2 已有 documentId、versionId、staleReasons 和 renderedHtml。研究探针表明，参考客户端会丢弃这些字段，只显示翻译 pairs。[N2][S2] 所以新做摘录、导出和阅读恢复都应沿用 Namoo 自己的版本数据，而不是搬它的 bundle schema。

**目录和文稿是两个独立供应问题。** 目录可以从有明确许可的原始数据源导入；播客全文稿则需要检查实际 provider、覆盖范围与失败行为。公开接口返回 200，不代表公开 backend checkout 可复现，也不等于内容获得再分发许可。

### 6.3 三种能力吸收方式

- **交互独立实现**：频道恢复、摘录聚合、订阅后进入对应源，都沿 Namoo 当前 UI 与数据模型实现。
- **基础组件/数据复用**：Markdown 转换器、OPML 标准、原始博客目录可分别评估，不需要引入整套插件。
- **外部供应适配**：播客文稿等真实依赖外部服务的能力，单独建立有来源、状态和降级策略的 adapter，不与阅读器核心绑定。

插件 fork、Obsidian 客户端、跨应用同步均从本次候选范围排除。

## 七、许可证与数据边界：能借鉴，不代表能原样合并

插件当前 `package.json` 与 README 明确为 **GPL-3.0-only**；公开 QMReader 后端是 **MIT**；Namoo 当前也是 MIT。[S9][S8][N1]

应分别处理四类对象：

- **产品行为与独立实现**：可参考用户流程、数据边界和测试目标，用自己的实现满足这些需求；不等于照搬表达、代码或资产。
- **当前 GPL 插件代码**：若复制并组合成派生分发，需要按相应 GPL 义务处理，不能继续把组合交付简单标成只有 MIT。GPL 并非禁止商业使用；也不要把 GPL 与带网络交互条款的 AGPL 混为一谈。浏览器收到 JS 本身就是代码分发，不能笼统说“只是 SaaS 所以没有问题”。
- **旧 MIT 快照**：既有许可不被后续变更撤销；可固定具体历史版本评估，但需逐文件核对贡献和第三方部分。不要把后来的修复整段混进旧快照后仍称 MIT。
- **第三方依赖与目录数据**：Turndown、marked、Zod 等有自己的许可；DOMPurify 为 Apache-2.0 OR MPL-2.0；朱雀仿宋为 OFL；博客目录上游为 MIT。若只需某个能力，优先从其原始项目取得，而不是穿过 GPL 包装层复制。

本轮不执行代码复用或许可证变更。许可证仅影响具体代码复用方式，不妨碍围绕现有产品独立实现所需行为；不应让插件许可讨论取代产品价值判断。

## 八、建议的实施顺序与验收门槛

以下是可供批准的候选拆分，不是已创建的 issue、承诺排期或已获授权实施。相对工作量包含设计与验证，不是精确工时报价。

### 阶段 A：让当前阅读器切换不丢现场

**范围**：按源保存文章、阅读版本、筛选/搜索与列表/正文位置；恢复逻辑复用现有 Workspace navigation ownership。不持久缓存全文，不改变当前点击已选源取消筛选的语义。

**用户收益**：在几个源之间来回阅读时，不需要反复找到刚才的文章和段落。

**相对工作量：中。证据门槛**：A→B→A 恢复正确；请求乱序不覆盖新页面；图片晚到能恢复位置；用户主动滚动后不被拉回；账号和版本状态不串用。

### 阶段 B：补齐材料使用与来源管理

这几项应独立交付，而不是捆成一次大改：

- **摘录与导出**：增强现有选区/复制入口，生成带来源和版本的引用；提供当前阅读资产的结构化 Markdown。暂不新增私人素材库，避免把公开点评误当私人笔记。
- **发现与 OPML**：在现有源管理中提供小规模精选目录、导入预览与去重；复用 Custom Source 和审核边界，不默认导入上千个源。
- **内容去重**：仅针对确认的重复样本增加 canonical identity/alias；保留旧 ID、收藏与资产深链，不做泛化的标题合并。

**相对工作量：每项小到中。证据门槛**：正文与版本一致，标题/表格/代码格式保留；导入预览不发网络请求，不覆盖既有设置；同标题不同内容不误合并，旧链接仍有效。

### 阶段 C：增强站内研究材料能力

- **私人摘录集合**：若确有持续收集材料的需求，在站内按文章聚合摘录，明确私人权限、版本回溯及与创作草稿的关系。这是产品候选，不是参考项目直接提供给我们的现成模块。
- **播客源文稿**：选少量高价值节目验证全文稿，使现有播客阅读页从“听节目”扩展为“读文稿、引用、加工”。保留来源和生成方式，失败退回节目原页。

**相对工作量：中到大。** 两者都服务现有 Namoo Reader，不新增插件或独立客户端。

## 九、横纵交汇：对我们真正重要的判断

### 9.1 历史说明：它最强的部分来自宿主，而不是更多 AI

后端已经完成文章加工，插件才有余力围绕 Daily Note、原生编辑器、附件、链接与分屏打磨。优势来自内容后端与本地知识库的分工。

对 Namoo 的启发不是复制宿主形态，而是把阅读与使用材料之间的动作做顺：切源不丢位置、摘录保留来源、草稿引用可以回溯。用户继续使用当前产品，就应获得这些收益。

### 9.2 阅读状态和知识资产需要不同的生命周期

插件用最近缓存、收藏、savedArticles 和频道状态解决多个需求，易于快速迭代，却会重复持有正文。Namoo 已有文档与资产版本，可以让检查点引用内容、让摘录标记来源、让发布状态单独存在。

短期阅读位置可以被替换；捕获证据不能无提示漂移；私人笔记不应自动公开；共享源不应等同于个人关注。这些对象看起来都叫“保存”，实际承担不同承诺。将它们分开，比照抄一套本地 state 更重要。

### 9.3 开放的是代码、接口还是内容，必须逐项回答

这次最有分量的事实不是源码里有多少模块，而是插件、公开后端和已部署服务不同步。一个功能可能在客户端可见、在线可用，却无法从公开 backend checkout 复现。

因此评估外部项目时，至少问三次：实现在哪里？谁在运营？我们拿到什么权利？对博客目录，答案比较清楚；对公开播客文稿，答案还不完整；对现有 AI 阅读资产，技术可读不等于可自由再发布。

### 9.4 三个后续剧本

**最可能：阅读恢复和结构化摘录改善高频使用。置信度：中高。** 前提是用户确实在多源之间持续阅读、复用材料；可用真实任务验证，而不只看功能存在。

**最危险：逐项追平参考项目，给当前产品堆上大量目录、缓存和外部依赖。置信度：中。** 风险是功能变多却让信息噪声、维护成本和状态复杂度增长。

**最乐观：现有阅读、素材与创作链路连贯起来。置信度：中。** 前提是优先把站内的文章/资产身份和私人/公开边界处理清楚，再有选择地扩展文稿来源，不另造一个产品。

### 9.5 对本报告的反驳

**反驳一：阅读恢复未必是最大痛点。** 成立。当前排序依据源码中可确认的缺口和使用频率推断，尚无用户行为统计；若实际主要痛点是信息源质量或材料整理，应相应调序。

**反驳二：素材收集可能和现有收藏/划线重叠。** 成立。应先增强现有入口，再验证是否需要独立私人摘录集合；不能仅因参考项目有日记功能，就给 Namoo 再加一个笔记系统。

**反驳三：卡顿 issue 和公开源码滞后未必代表未来质量。** 成立。未合并 PR 可能很快解决部分问题，后台也可能随后公开。因此本报告固定日期与 SHA；它给的是当前决策，不是永久否定。后续只需重新检查相关差异，不必重做所有研究。

最终判断是：**把参考项目的能力翻译成当前产品的具体改进：先连续阅读，再摘录/导出与源管理，最后按实际需求扩展站内素材和播客文稿。参考形态不是交付目标。**

## 十、证据索引与复核记录

所有外部来源访问日期为 2026-09-23。代码引用固定到研究 SHA，避免主线更新改变结论。文档自述不代表本轮已经重跑其全部验证。

### 插件与后端一手来源

- **[S1] 项目定位、能力与隐私（A2）**：[README](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/README.md)。个人源不生成 AI、状态不跨站同步、Obsidian 1.13+、目录数量与安装方式。
- **[S2] API 与 schema（A1）**：[api.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/api.ts)、[model.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/model.ts)、[API.md](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/docs/API.md)。公共 GET、校验、分页、播客匹配、翻译字段。
- **[S3] 摘录、持久化与检查点（A1）**：[main.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/main.ts)、[daily-note.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/daily-note.ts)、[view.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/view.ts)、[vault-source.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/vault-source.ts)。
- **[S4] RSS、OPML 与订阅刷新（A1）**：[feeds.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/feeds.ts)、[subscriptions.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/subscriptions.ts)。
- **[S5] 目录与身份（A1/A2）**：[discovery.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/discovery.ts)、[source-catalog.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/source-catalog.ts)、[wechat-articles.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/wechat-articles.ts)、[DISCOVERY.md](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/docs/DISCOVERY.md)、[博客原始快照](https://github.com/timqian/chinese-independent-blogs/tree/4fbded82114fc10f16770d53f287e3af951678cd)。
- **[S6] 演进（A1/A2）**：[提交历史](https://github.com/joeseesun/qiaomu-ai-rss/commits/main/)、[Releases](https://github.com/joeseesun/qiaomu-ai-rss/releases)、[CHANGELOG](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/CHANGELOG.md)。以 release/commit 为准，不以旧 changelog 推断新能力。
- **[S7] 元数据与最新发布（A1）**：[GitHub repo API](https://api.github.com/repos/joeseesun/qiaomu-ai-rss)、[0.19.8](https://github.com/joeseesun/qiaomu-ai-rss/releases/tag/0.19.8)、[contributors API](https://api.github.com/repos/joeseesun/qiaomu-ai-rss/contributors)。数量为时点快照，不是趋势。
- **[S8] 公开后端（A1/A2）**：[QMReader README](https://github.com/joeseesun/qmreader/blob/95efab925273924963d2fdb474a67890261402e3/README.md)、[server.js](https://github.com/joeseesun/qmreader/blob/95efab925273924963d2fdb474a67890261402e3/server.js)、[MIT LICENSE](https://github.com/joeseesun/qmreader/blob/95efab925273924963d2fdb474a67890261402e3/LICENSE)。
- **[S9] 许可证（A1）**：[当前 package.json](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/package.json)、[GPL 变更提交](https://github.com/joeseesun/qiaomu-ai-rss/commit/2dd4d79)、[此前 MIT 快照](https://github.com/joeseesun/qiaomu-ai-rss/blob/9c0bf60e7a1f9f27c2f1c60c1c75d7797779d406/LICENSE)、[第三方声明](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/THIRD_PARTY_NOTICES.md)。
- **[S10] 用户反馈与未合并提案（状态 A1；性能自述 C）**：[Issue #28](https://github.com/joeseesun/qiaomu-ai-rss/issues/28)、[Issue #29](https://github.com/joeseesun/qiaomu-ai-rss/issues/29)、[PR #30](https://github.com/joeseesun/qiaomu-ai-rss/pull/30)。
- **[S11] 历史验证与媒体（A2/A1）**：[VALIDATION](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/docs/VALIDATION.md)、[media.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/media.ts)。
- **[S12] 导出与渲染（A1）**：[article-export.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/article-export.ts)、[desktop-export.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/desktop-export.ts)、[content.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/content.ts)、[images.ts](https://github.com/joeseesun/qiaomu-ai-rss/blob/4947601bad60fc0efc60765db1167fd0d79fdcd2/src/images.ts)。

### Namoo 对照证据

- **[N1] 产品与许可**：本地 `README.zh-CN.md`、`CONTEXT.md`、`LICENSE`；对应[固定提交 README](https://github.com/nardinmarcus/rssreader/blob/cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7/README.zh-CN.md)。
- **[N2] 版本化翻译**：[translation-reading.js](https://github.com/nardinmarcus/rssreader/blob/cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7/lib/translation-reading.js)，尤其 `versionedTranslationState()` 的兼容 content 投影和 renderedHtml；[server.js](https://github.com/nardinmarcus/rssreader/blob/cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7/server.js) 3267–3500 行的列表与资产读取。
- **[N3] 输出与导航**：[public/app.js](https://github.com/nardinmarcus/rssreader/blob/cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7/public/app.js)，1156–1300 行的深链、内容复制，9939 行附近的 `selectSource()`；实际检查当前本地运行代码，不以旧计划代替。
- **[N4] 抓取身份与媒体**：[lib/fetcher.js](https://github.com/nardinmarcus/rssreader/blob/cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7/lib/fetcher.js)，1418–1465 行附近的 ID/audio；`public/app.js` 的播放器与 YouTube 渲染。
- **[N5] 离线边界**：[ADR 0001](https://github.com/nardinmarcus/rssreader/blob/cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7/docs/adr/0001-pwa-installable-offline-shell.md)：accepted，Offline Shell 不缓存文章与 API。

### 有限机制对照

- **[X1] Obsidian Web Clipper 官方模板文档（A2）**：[Templates](https://obsidian.md/help/web-clipper/templates)，并读取官方帮助仓库原始 Markdown 复核行为。
- **[X2] Obsidian URI 官方说明（A2）**：[URI](https://github.com/obsidianmd/obsidian-help/blob/master/en/Extending%20Obsidian/Obsidian%20URI.md)，`new`/`daily`、content/clipboard、append、x-success。
- **[X3] Readwise 官方 Obsidian 导出说明（A2）**：[Obsidian export](https://docs.readwise.io/readwise/docs/exporting-highlights/obsidian)，自动同步、append-only 与模板。
- **[X4] Miniflux 官方 API（A2）**：[API reference](https://miniflux.app/docs/api.html)，OPML、应用级 API key 与 integrations。

### 本轮执行记录

- **[E1]** `live-probe.json`：双站匿名 GET 的状态、响应字段与计数；`probe.mjs` 可复核。上游 `live.log` 单独记录其只读 API smoke。
- **[E2]** `check.log`：上游原始候选 `npm run check`，92 测试、构建与 lint 结果。
- **[E3]** `research-compatibility.test.ts` 与 `compatibility-check.log`：2 项合成契约探针；不安装宿主，不等同于真实 Obsidian 端到端通过。
- 原始仓库 API、release、issue 和 contributor JSON 随研究归档；大份克隆与 node_modules 留在临时研究目录，不进入产品仓库。

## 方法说明

本报告使用历时与同期对照：纵向根据版本、提交和用户反馈解释产品如何成形；横向以 Namoo 的真实代码与契约识别增量，再用少数一手产品机制做校准。对象历史仅十六天，篇幅重点放在可验证的实现与集成判断，不以泛行业叙事补齐不存在的历史。报告是研究建议，不构成实施、部署、许可证变更或向外部项目提交 issue/PR 的授权。
