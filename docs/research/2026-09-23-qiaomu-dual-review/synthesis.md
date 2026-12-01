# Qiaomu AI RSS：双模型独立研究与审计综合

日期：2026-09-23。状态：**研究及证据复核完成；未实施、未部署。**

## 结论先行

值得吸收的是**站内信息源发现与接入、内容身份去重、阅读现场恢复、结构化导出**，不是 Obsidian 插件形态，也不是重新开发已有翻译、划线、音频播放器。

本次最重要的新增核实：

1. **公众号目录可以不依赖 Qiaomu API。** BestBlogs 官方仓库公开 OPML，本次取得 **375 个唯一 feed URL**，可以据此独立建立 Namoo 的发现目录。Qiaomu 在线目录为 377 个；两者交集是 375 个，额外两号为“elsewhere别处发生”和“葬AI”。不能承诺任意公众号都可订阅。
2. **小宇宙不必等到对方公开采集器才有接入路径。** 无登录访问的节目页含 `__NEXT_DATA__`，本次样本公开 15 集的 ID、标题、日期和音频地址；单集页还含节目说明。它是值得验证的页面适配路径，但并非稳定、完整的官方 API，也不证明参考后端用了这条路径。
3. **节目、音频、节目说明、逐字稿必须分开。** 样本中的 `transcript` 只有 `mediaId`，没有文稿文本；插件的 Podscribe/HappyScribe 是海外播客的另一条链路，不能当成小宇宙逐字稿接入证据。
4. 两个模型首稿均有会改变实现方向的推论错误。经原始证据质询后均作了补正；**本综合结论优先于随附初稿与模型补正**，不是将两份报告机械合并。

## 1. 调度与独立性

| 角色 | 实际运行模型 | 窗口 | 交付 |
|---|---|---|---|
| 研究 A | `openrouter/z-ai/glm-5.3-flash`，high | `qiaomu-glm`，`w1:t7 / w1:pM` | 独立首稿 + 7 项审计补正 |
| 研究 B | `xai/grok-4.7`，high | `qiaomu-grok`，`w1:t8 / w1:pN` | 独立首稿 + 7 项审计补正 |
| 主会话 | 调度、守护、审计、综合 | 原窗口 `w1:pB` | 原始证据复核、本报告 |

GLM 的 `zai-coding-cn` 通道在任何研究工具执行前返回额度耗尽；告知用户后改用 OpenRouter 的**同名模型**，未换成其他模型。启动栏与成功 assistant 消息的 provider/model 元数据均经过核对。

两位研究员使用相同任务书和固定源码快照；禁止读取此前研究、主会话历史与对方报告。先收回完整独立首稿，再分别提出证据质询。补证阶段带有主会话问题引导，不再宣称是完全盲审。

本轮守护是主会话持续执行期间的前台检查，不是常驻后台自动化：检查实际工具进展、模型身份、只读边界和工作区内容指纹；等待超时先核实状态，没有重复派发原任务。

### 固定基线

- 插件 `joeseesun/qiaomu-ai-rss`：`4947601bad60fc0efc60765db1167fd0d79fdcd2`。
- 公开后端 `joeseesun/qmreader`：`95efab925273924963d2fdb474a67890261402e3`。
- Namoo Reader：`cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7`，原工作区已有无关未提交改动。
- 两份参考源码均由上述 commit 的 `git archive` 提取，不含先前临时研究测试。

## 2. 接入机制：哪些确认，哪些没有

### 2.1 微信公众号

**代码确认：** 插件 `src/source-catalog.ts:32–38` 调用 `/api/wechat/catalog?q=...`，只接受 `https://wechat2rss.bestblogs.dev/feed/{id}.xml`。目录异常时由 `src/discovery.ts:35–47` 与发现界面提供 8 个 `rss.t5t6.com/weread/` 备选。选中后是普通 RSS 订阅，不是微信扫码登录或采集器。

**本次运行确认：**

- Qiaomu `/api/wechat/catalog?q=` 返回 HTTP 200、377 个账号。
- BestBlogs 官方 [OPML](https://raw.githubusercontent.com/ginobefun/BestBlogs/main/opml/bestblogs_wechat2rss_opml_all.opml) 返回 HTTP 200、375 个唯一 URL。
- 主会话独立做了集合比较：OPML 的 375 个 URL 全部在 Qiaomu 目录内；Qiaomu 额外 2 个。目录来源可独立取得，无须代理对方私有接口。
- GLM 抽查的单一 feed 实际有 10 条，不是初稿所写的 20 条。其中一条正文可见文本约 145 字，其他较长；“跳转微信打开”是统一页脚。**短文本、长文本或该页脚都不能单独证明正文是否完整。** Grok 另抽查两个 feed，见到长 `content:encoded`，但未逐字比对原网页。

**推荐落点：** 在现有源管理中加入“微信公众号”发现入口：读取/缓存 OPML → 搜索/预览 → 明确选择 → 复用 Custom Source 与现有抓取。普通用户沿用现有提交/审核路径，不顺带变更共享源权限模型。

**未确认：** 375 个源的整体活性、更新时效、图片代理寿命和供应方长期服务约束。OPML 可取得不等于持续更新有保证；第三方代码许可与内容使用范围也不是同一件事。

### 2.2 小宇宙

**参考项目代码确认：** `src/discovery.ts:62–81` 从 `/api/sources` 里筛选 `category=podcast`、已启用、`siteUrl` 主机为小宇宙的源；`src/main.ts:248–267` 保存关注 ID。其精选节目不等于任意节目链接解析，更不是导入用户在小宇宙上的关注列表。

**本次运行确认：**

- Qiaomu 的 88 个公开源中有 5 个小宇宙节目；Namoo 的 57 个公开源中没有小宇宙主页源。Namoo 已有张小珺的 YouTube 来源，不能把它说成“没有播客能力”。
- Qiaomu 的张小珺频道返回两条相同单集记录：同一 `/episode/6a97f287f03e74ee6b03ea5b`，一条带 `utm_source=rss`，一条不带，ID 不同。参数只能证明链接差异，**不能识别后台供应方或采集算法**。
- 主会话独立 GET [公开节目页](https://www.xiaoyuzhoufm.com/podcast/626b46ea9cbbf0451cf5a962) → HTTP 200，`__NEXT_DATA__.props.pageProps.podcast` 中有节目 ID、标题、更新日期及 15 个单集。首集 `payType=FREE`、`isPrivateMedia=false`，含 `enclosure.url`。
- 主会话独立 GET [公开单集页](https://www.xiaoyuzhoufm.com/episode/6a97f287f03e74ee6b03ea5b) → HTTP 200，description 1546 字符、shownotes 3690 字符。节目列表中该集 shownotes 为空，不能只解析列表就宣称拿到了完整节目说明。
- `transcript` 仅为 `{ mediaId: ... }`，不是逐字稿文本。没有做转写，也没有请求受限账号/付费内容。

**推荐落点：** 优先使用核实可用的节目官方 RSS；对于未取得 RSS 的公开节目，单独验证“公开节目页适配器 → 既有 normalized entry/audio 管线”。这属于独立实现，不是移植对方未知采集器。

**必须保留的范围限制：** 当前只确认一个节目和一集的页面形状。15 个嵌入单集不等于全部历史；分页、补历史、页面变更、节目下架、权限变化、实际音频播放和长期更新仍需验证。字段存在不等于可绕过访问限制，也不应把在线音频扩写成离线承诺。

### 2.3 海外文稿不是小宇宙文稿

`src/api.ts:71–110,133–149` 的 Podscribe 路径面向 `podscribe-*` 条目，以及限定的 `allin` / `joerogan` 特例。公开后端固定基线没有这些新增路由。

因此，“小宇宙节目能看见”与“海外播客接口返回逐字稿”是两件独立事实。Podscribe 可作为后续文稿来源研究，但不应作为本轮公众号/小宇宙接入的隐性依赖。

## 3. 对现有 Namoo 的最小改进顺序

这是研究后的建议分层，**不是自动扩大实施授权的任务列表**。

| 顺序 | 改进 | 当前落点与用户收益 | 验收边界 |
|---|---|---|---|
| P0 | 公众号发现与导入 | BestBlogs OPML → 现有管理员 Custom Source；不再让用户手找 RSS URL | 目录可搜索，选中才添加；重复导入不产生新源；目录失败不影响已订阅源；正文和图片实测 |
| P0 | 小宇宙公开节目接入验证 | 官方 RSS 优先；公开页面适配作为备选，复用已有 audio 播放与源刷新 | 区分节目、单集、说明与稿件；不把前 15 集当全量历史；失败不清空旧数据；不触发付费/登录绕过 |
| P0 配套 | 平台内容身份去重 | 微信 `__biz/mid/idx`、小宇宙 episode ID；避免参数不同重复出现 | 保留原 entry ID、收藏、划线与资产深链；同 source 折叠与跨 source 合并分开设计 |
| P1 | 按频道恢复阅读现场 | 在现有 Workspace navigation ownership 上补频道状态，不另造导航系统 | A→B→A 恢复文章、列表和正文位置；异步内容变化不串台；刷新恢复仅保存定位元数据，不缓存全文 |
| P1 | 结构化摘录/导出 | 复用已有划线、版本化翻译和复制内容能力，补来源/版本/定位信息 | 导出与当前阅读版本一致，保留原文链接与过期状态；不是再造一套划线系统 |
| P1 | 共享源 OPML 往返 | 基于实际合并后的动态源，而不只读 `sources.js` | 覆盖 custom sources；规范校验、预览、去重；不暴露受限 feed 信息；不等同于新增个人订阅平台 |
| 单独研究 | 自动逐字稿、个人源平台、全文离线 | 涉及新的供给、权限或产品契约 | 不纳入此次接入的默认承诺 |

### 已有能力，不能再记作新增收益

- `lib/fetcher.js:418–465` 已有 Custom Source 创建/编辑；`server.js` 管理员源路由已有权限校验。
- `lib/fetcher.js:1446–1448` 已解析音频 enclosure；`public/app.js:9732` 已渲染音频播放器。
- `lib/translation-reading.js:95–166` 已有版本化翻译、document/version 关联与过期原因。
- `public/app.js:1262–1299` 已有当前阅读内容复制；划线、评论、创作草稿、一页纸与资产深链也已存在。

### 两个容易误判的“已有”

1. `resumeRetainedReader()`（`public/app.js:1400`）是保留当前 reader 的返回流程，不是按 source 保存完整阅读现场。`selectSource()`（9939）进入 `reload()` / `reloadContent()`（9892–9908）会清空活动文章；`loadEntry()` 在 9733 行置顶。参考插件 `src/view.ts:35–63` 则明确有频道 keyed 状态、`listTop`、`readerTop`。
2. `contentHash` 用于内容变化/版本新鲜度，不等于平台文章身份去重。现有条目 ID 在 `lib/fetcher.js:1429–1430` 中由 source 与 GUID/链接等生成。**不要直接改历史 ID 规则“根治去重”**；既有收藏、划线与深链需要保留，新增 canonical identity 或展示折叠应单独设计兼容路径。

## 4. 审计裁决，而不是模型投票

| 原始说法 | 裁决与依据 |
|---|---|
| GLM：阅读恢复已具备，没必要补 | 收回。混淆当前 reader retention 与按频道现场恢复；已沿调用链复核 |
| GLM：contentHash 已覆盖去重 | 收回。变更检测不是同文章身份；线上同 episode 双记录提供反例 |
| GLM：小宇宙第三方 RSS 桥接 + HappyScribe 是同一供给链 | 收回。URL 参数不能识别供应方；源码分支是不同路径 |
| GLM：该微信 feed 常为摘要，样本 20 条 | 收回。保存的 XML 为 10 条；短帖与统一页脚不足以证明截断 |
| GLM 补正：Namoo 有参考后端同名 `dedupeEntries` 机制 | 未采纳。主会话在当前 `lib/fetcher.js` 未找到该函数，不能将上游函数直接归给 Namoo |
| GLM 补正：直接修改 `normalizeItem` 的 ID 键 | 不作为既定方案。会改变已有条目身份；采用保留 ID 的兼容设计要求 |
| Grok：目录离不开 Qiaomu，暂不做 | 修正。官方 OPML 已独立抓取与解析，375 项可以直接提供目录 |
| Grok：采集器未开源，所以小宇宙无法自托管/不值得做 | 修正。公开页面有可验证数据路径；但不能因此承诺稳定任意节目支持 |
| Grok：详情 RemoteDisconnected 说明取不到 | 修正。curl 补证 HTTP 200；不能把一次 urllib 传输失败当持续服务故障 |
| Grok：资产 RSS 会转载全文 HTML | 修正。`server.js:1655–1670` 只输出 description 等字段；真正的公开正文面是文章详情 API 与阅读页 |
| 两者：GPL 插件代码绝对不能复用 | 校准。GPL 条件下复用或另获授权均是可能路径；当前 MIT 产品建议独立实现，不能把工程选择写成绝对禁令 |
| 未经用户数据支持的“中文用户不需要海外文稿”“阅读恢复收益小” | 降级为判断，不能作为事实排除能力 |

许可核查以插件 `package.json`、`LICENSE`、`COMMERCIAL-LICENSE.md` 与后端 `LICENSE` 为准。未将第三方服务可访问误写为自由转载授权，也未将一种 Wechat2RSS 私有部署条款套到所有公开 RSS 供应方。

## 5. 验证与剩余证据

- 两个模型的首稿与补正均已实际读取，不以窗口 `done` 状态替代结果。
- 主会话重新核查关键源码调用链；独立请求目录、两站源列表、小宇宙频道、BestBlogs OPML、公开节目页与单集页。
- 研究员完成时，对研究前记录的 **218 个工作区文件**逐一比较 SHA-256：无修改、删除或新增；随后只由主会话添加本研究目录。
- 没有运行产品实现测试或浏览器播放测试，因为本轮没有实施；本报告中的“页面字段存在”“代码路径确认”不冒充端到端产品验证。
- 未提交、未部署、未做线上写操作；两个研究窗口保留供继续查看，没有留下常驻守护任务。

### 留待实施阶段验证

1. 多个公众号的更新、图片及正文质量；目录更新/下架时保留已有订阅。
2. 多个小宇宙节目、单集详情、缺失字段、付费/不可见单集、历史分页和失败保留。
3. URL 安全检查、重定向、响应体上限、错误缓存及节流，接入既有公共网络抓取防护。
4. 已有条目身份兼容；重复源恢复/停用语义；收藏、划线、深链不失效。
5. 真浏览器音频播放、移动端体验与源码之外的供应稳定性；不承诺未测的离线/后台播放。

## 6. 材料与复查入口

- [GLM 独立初稿（含已撤回结论）](./reports/glm-initial.md)
- [GLM 审计补正](./reports/glm-audit-response.md)
- [Grok 独立初稿（含已撤回结论）](./reports/grok-initial.md)
- [Grok 审计补正](./reports/grok-audit-response.md)
- [运行与完整性回执](./evidence/verification.json)
- [主会话公开 GET 回执](./evidence/live-receipts.json)
- [独立目录/节目页核查](./evidence/independent-provider-receipt.json)
- [目录差异](./evidence/catalog-difference.json)
- [单集页面字段核查](./evidence/xiaoyuzhou-detail-observation.json)

原始 HTTP 响应和终端捕获留在 `/tmp/qiaomu-independent-20260923T045405Z/`，未将第三方完整文章或整段会话复制进仓库。研究所引参考源码可由上面的 commit 在 GitHub 永久链接中定位。
