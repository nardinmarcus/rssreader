> 审计留档：该文本是模型原始输出，含已撤回或尚未采纳的判断。最终裁决以 [综合报告](../synthesis.md) 为准。

# 独立研究报告：Qiaomu AI RSS 对 Namoo Reader 的借鉴价值

## 一、基线核实

- 参考插件 `4947601bad…`（joeseesun/qiaomu-ai-rss）与参考后端 `95efab9252…`（joeseesun/qmreader）均与 GitHub 当前 main HEAD 一致【本次运行确认，2026-09-23T04:56Z，api.github.com】。
- 我方产品 HEAD `cd19628ba8…`，严格只读，未做任何修改【本次运行确认，git rev-parse】。
- 许可：插件为 **GPL-3.0**（另有商业授权文件 COMMERCIAL-LICENSE.md），后端 qmreader 为 **MIT**【代码确认，plugin/LICENSE、backend/LICENSE】。这直接影响“复制代码 vs 行为借鉴”的边界：插件侧只能行为借鉴，后端侧（本就同源）代码可复用。
- 一个关键事实：**开源后端 server.js（固定 SHA）中完全不存在 `wechat`、`podscribe` 相关代码**（全量 grep 为空，无 `/api/wechat`、`/api/podscribe` 路由）【代码确认】，但线上 `https://rss.qiaomu.ai` 提供这些 API【本次运行确认，见下】。即：微信与小宇宙的接入逻辑在**未开源的线上部署**里，不能把“插件能用”等同于“后端开源可自托管”。

## 二、项目是什么：模块与数据流

**后端 qmreader（MIT，12.6k 行）**：自托管 RSS 工作台。`lib/sources.js` 声明 61+ 源，feeds 支持 `{rsshub}` 多实例展开、`sitemap:`、`wpjson:`、`combineFeeds`/`fallbackFeeds`；`lib/fetcher.js`（2876 行）抓取+cheerio 清洗+`dedupeEntries`（lib/fetcher.js:1116）；`lib/background-jobs.js` 把“快速抓取”与“慢速 AI”拆成两个 worker；`lib/deepseek.js`（1577 行）做标题翻译/改写；`lib/store.js`（SQLite 3947 行）+ 公开资产（翻译/改写/点评/划线/对话均有深链与 RSS）【代码确认】。

**插件（GPL-3.0，3.2k 行）**：Obsidian 阅读前端。消费 qmreader 公共 API（`/api/sources`、`/api/sources/:id/entries`、`/api/entry/:id/translation|rewrite`），另有本地 RSS/Atom 订阅（本机抓取，无需乔木账号，README「我的订阅」节）、库内 Markdown 阅读、OPML 导入导出（src/feeds.ts:129,149）、今日日记/摘录/图片拖入、桌面 Markdown/PDF 导出、每频道滚动位置恢复（src/view.ts:41-50,237-238）【代码确认】。

**数据流分层**：抓取与去重在后端；AI 加工在后端（DeepSeek）；目录/发现类数据大部分是**插件内置静态清单**（src/discovery.ts 的 9 个精选作者、1,342 独立博客 JSON、8 个公众号 RSS 模板、10 个播客推荐），只有微信目录与播客搜索/逐字稿调线上私有 API。

## 三、微信公众号：真相是“目录 + 第三方 RSS”，无任何采集能力

- 插件不做采集。三条证据链：
  1. `src/source-catalog.ts:41-55`：`searchWechat` 调线上 `/api/wechat/catalog?q=`，且**只保留** `feedUrl === https://wechat2rss.bestblogs.dev/feed/{id}.xml` 的账号——即真实供给方是 **BestBlogs 的 wechat2rss 实例**，乔木后端只是做了目录代理和编排。【代码确认】
  2. 本次运行 `GET https://rss.qiaomu.ai/api/wechat/catalog?q=` → 200，63,344 字节，`total: 377` 个账号，全部指向 wechat2rss.bestblogs.dev【本次运行确认，2026-09-23T04:56Z】。线上 `/api/sources` 200/38,865 字节：88 源中 16 个 `wechat-*` 源，description 均为"BestBlogs 微信公众号图文 RSS"【本次运行确认】。
  3. 插件 `docs/WECHAT.md` 明确记录历史调研：Wechat2RSS 公共目录有覆盖限制；WeRSS 需扫码授权/Cookie 维护；wechat2rss 私有部署**条款禁止商用与内容分发**。“不把未经检查的路由填入精选”“未承诺任意公众号均可稳定抓取”。【代码确认】
- **任意公众号？否。** 只有 377 个被第三方收录的账号；无登录采集能力（插件、开源后端均无）。docs/DISCOVERY.md:9 另记录 8 个 `rss.t5t6.com/weread/` 兜底 feed，“部分条目只有摘要和原文链接”，并声明这是第三方生成的端点。【代码确认】
- **正文质量**：我抽样 GET 了 wechat2rss.bestblogs.dev 的“向阳乔木推荐看”feed（200，511KB，20 条），其中《马斯克的 Grok 4.7 上线了！》一条 content 提纯后仅 **149 字符**，且带“跳转微信打开”——即**摘要+跳转，非全文**；同 feed 其他条目更长但长短差异大【本次运行确认】。插件对微信条目不做二次抓正文（无 mp.weixin 正文抓取逻辑，仅做 biz/mid/idx 去重键，src/wechat-articles.ts:1-15）【代码确认】。
- **去重**：`biz/mid/idx` 三元组归一化跨 feed 去重、小宇宙 episode id 去重，且只在展示层折叠、不污染已存数据（src/wechat-articles.ts:47-53）。这是干净的可借鉴行为。

## 四、小宇宙：分两类，证据必须切开

1. **已收录节目（5 个中文播客）**：线上 `/api/sources` 中 5 个源 `siteUrl=xiaoyuzhoufm.com/podcast/...`，description 明说“管理员可查看私人 AI 摘要与逐字稿”【本次运行确认】。本次 `GET /api/sources/zhangxiaojun/entries?limit=3` → 200：条目含 `audio:{url:...media.xyzcdn.net/....m4a}`、shownotes 作 summary、`utm_source=rss` 链接【本次运行确认】。`utm_source=rss` 强烈说明这些源来自**某个第三方小宇宙→RSS 桥接**，而非自建采集器；开源后端无任何 xiaoyuzhou 代码【代码确认】。**接口里有音频和简介，没有任何公开逐字稿证据——不能推断其后台有 ASR。**
2. **英文播客全文稿（Podscribe）**：插件 `src/api.ts:39-64` 调 `/api/podscribe/podcasts/{slug}/episodes`，条目链接默认 `podcasts.happyscribe.com/...`——**全文稿供给方是 HappyScribe 的公开播客文稿目录**；单集逐字稿走 `/api/podscribe/episodes/{slug}/{episode}/transcript`（src/api.ts:92-95），把 segments 拼成 HTML。搜索 `/api/podscribe/search` 本次运行 200：返回 The Daily（1009 集有稿）等 12 个节目，带 episodes_with_transcripts/views 字段【本次运行确认】。这是“海外播客 → 公开文稿站”的行为借鉴点，不涉及自建 ASR。

## 五、对照 Namoo Reader：哪些是真缺口

我们与 qmreader 同源（server.js/lib 结构一致），很多能力已超参考：更强的版本化翻译管线（lib/translation-jobs.js:602 行、chunk/rollout/worker 分离）、contentHash 去重与原文更新检测（lib/fetcher.js:2027）、periodicals/onepage/划线点评公开资产（server.js:1845-1863）、播客音频播放（public/app.js:9732 `#reader-audio`）、用户提交链接（server.js:3357）、RSSHUB 多实例（lib/sources.js:3-28）【代码确认】。

实际缺口（代码证据）：
1. **零微信接入**：全库无 wechat/weixin【代码确认，grep 空】。
2. **零小宇宙源**：仅“张小珺”走 YouTube（lib/sources.js:185），无 xiaoyuzhoufm 源【代码确认】。
3. **无 OPML**：server.js 与 public/app.js 中 `opml` 均 0 次【代码确认】。
4. **用户不能自助加源**：`POST /api/sources` 为 requireAdmin（server.js:3912）；普通用户只有 submit-link。
5. 显示层去重（跨 tracking 参数归一）未见现成实现（我们靠 contentHash，已是另一条路，不算缺口）。

## 六、建议表（优先级明确）

| 参考能力 | 现状/缺口（证据） | 站内最小改进 | 用户收益 | 依赖/复杂度 | 验收条件 | 结论 |
|---|---|---|---|---|---|---|
| 微信目录+第三方 RSS | 无微信源 | 把若干 wechat2rss.bestblogs.dev RSS 作为**普通 RSS 源**加入 sources.js；列表去重采用 biz/mid/idx 归一键（行为照搬 wechat-articles.ts 逻辑，自写实现） | 中文公众号内容进站内翻译/划线/创作草稿链路 | 低；仅依赖第三方 feed 可用性 | 对应源 status=ok 且条目 link 为 mp.weixin.qq.com/s?__biz=…；同文章不重复出现 | **现在做**（小步：3–5 个源试点） |
| 微信全文 | feed 常为摘要+跳转（本次样本 149 字符） | 复用现有 originalFetch 机制对微信链接抓原文；不可得时明示“仅摘要” | 不产生“假全文”体验 | 中；mp.weixin 反爬不确定 | ≥70% 样本条目 originalFetchedAt 成功，失败显示占位 | **后做**，先量成功率 |
| 小宇宙节目 | 无 xiaoyuzhou 源 | 先以运营方式确认可用第三方桥接 feed，再按普通播客 RSS 源接入（音频播放已具备） | 中文科技播客+音频+shownotes 进阅读器 | 低-中；桥接服务稳定性未知 | 条目含 audio.url 且能播放；周更正常 | **后做**（依赖确认桥接，不承诺任意节目） |
| Podscribe 全文稿 | 无 | 行为借鉴：对英文播客站接 podcasts.happyscribe.com 公开文稿（仅公开页面），做成可选增强 | 英文播客可读全文稿并进翻译管线 | 中；第三方页面结构变动风险 | 抽 3 个节目能取到 transcript 文本并缓存 | **不做/暂缓**：与现有用户群（中文）收益不匹配，且 API 属未开源于线上 |
| OPML 导出 | 无（0 处） | 从 sources.js 一键导出 OPML 2.0（约 30 行） | 源可迁移，降低锁定感 | 低 | 导出文件可被插件 feeds.ts:129 的校验逻辑接受 | **现在做** |
| 用户自助订阅目录 | 仅 admin 加源、用户仅 submit-link | 短期不做全量自助；可先允许用户把候选 RSS 提交进现有 submit 队列 | — | 高（滥用/速率/质量） | — | **不做** |
| 探索目录静态清单（1,342 博客等） | 无 | 暂不做，属插件形态（Obsidian 库内）能力 | — | — | — | **不做** |
| 每频道滚动恢复/阅读连续性 | 我们已有 reader retention（app.js:1400 resumeRetainedReader） | 无需 | — | — | — | 不涉及（已具备） |

## 七、最有把握的结论（3–5 条）

1. 【代码确认+本次运行确认】**微信与小宇宙的“接入”本质是目录聚合 + 第三方 feed 供应**：微信=wechat2rss.bestblogs.dev（377 账号目录，线上 API 代理），小宇宙=第三方 RSS 桥接 + Podscribe/HappyScribe 公开文稿。参考项目**没有任何登录采集或自建 ASR**，开源后端里甚至没有这两个模块——借鉴边界必须是“消费现成 RSS/公开文稿”，不是复制采集器。
2. 【本次运行确认】微信 feed 全文质量不稳定（样本出现 149 字符摘要条目），任何接入必须带“摘要/全文”降级显示，不能假装全文。
3. 【代码确认】我们缺的是“接入口”，不是阅读能力：音频播放、翻译管线、去重、公开资产 RSS 均已具备，接入微信/小宇宙只需把第三方 feed 当普通源+补去重键。
4. 【代码确认】插件 GPL-3.0/后端 MIT 的许可组合决定了：后端机制可复用代码，插件只能行为借鉴（我们的去重键、OPML 校验都应自写）。
5. 【代码确认】值得照抄的三个“小而硬”的行为：biz/mid/idx 与 episode-id 显示层去重（不动已存数据）、OPML 导入去重+上限校验、“目录结果仅展示、用户点击才落订阅”（discovery 不预取 feed）。

## 八、不确定/待验证假设（≥3 条）

1. 【未确认】生产 5 个小宇宙源的具体桥接服务是哪家（仅 `utm_source=rss` 旁证）；其稳定性与条款未知，接入前需实测 2–4 周。
2. 【未确认】线上 `/api/podscribe/*` 与 `/api/wechat/catalog` 的实现（缓存策略、是否实时抓 happyscribe）不在开源后端中，本报告未调用 transcript 端点以免触发其抓取任务；该端点的口径与成本无法验证。
3. 【未确认】wechat2rss.bestblogs.dev 的服务条款/长期可用性（供应商是 BestBlogs，非 wechat2rss.xlab.app 官方；后者条款禁止商用分发）。
4. 【未验证】微信原文抓取在我们部署环境（境外 VPS）下对 mp.weixin.qq.com 的可达性与反爬压力，需要一次小样本实验才能定“现在做”里的第 2 步。
5. 【未确认】参考插件宣称的“1,342 独立博客”清单质量未逐条核验（属静态 JSON，与接入能力无关，对 Namoo 价值存疑）。

---
实际使用模型：GLM-5.3-Flash（glm 通道）。检查基线：插件 4947601、后端 95efab92（均=GitHub HEAD）、Namoo cd19628（工作区含无关未提交改动，未触碰）。未验证项：podscribe transcript 线上端点、微信原文抓取成功率、小宇宙桥接服务身份。研究全程只读，live 探测仅 4 个无凭据 GET（sources、wechat/catalog、podscribe/search、zhangxiaojun entries）+1 个公开 RSS feed 抓取，产物均在 /tmp/qiaomu-independent-20260923T045405Z/glm。现在停下等待审计。
