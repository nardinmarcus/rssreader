> 审计留档：该文本是模型原始输出，含已撤回或尚未采纳的判断。最终裁决以 [综合报告](../synthesis.md) 为准。

公开 API 能读到的微信目录和小宇宙节目，并不在已开源后端里。Namoo 不该复制插件，也不该自建登录采集；能做的是消费已验证的公开 RSS，并明确标出正文、音频和逐字稿各自的边界。

## 1. 它实际解决什么

Qiaomu AI RSS 是 Obsidian 阅读客户端，不是采集器。插件 `0.19.8` 把三件事分开：读 `rss.qiaomu.ai` 上已经发布的频道、译文和改写；在本机订阅用户自己的 RSS/Atom；把标题、摘录和当前阅读版本写进库内日记或导出。它不登录、不扫码、不触发刷新或 AI 生成。见 `plugin/src/api.ts:51-64`、`plugin/docs/API.md:3-5`、`plugin/docs/PRIVACY.md:7-11`。【代码确认】

固定后端 `qmreader` 是另一套自托管阅读工作台：RSS/Atom、RSSHub、sitemap、HN、Product Hunt 等抓取，DeepSeek 翻译/改写，划线、评论和上下文对话。源注册表只有博客、聚合和 4 个播客，没有微信、小宇宙或 Podscribe。见 `backend/lib/sources.js:123-132`、`backend/README.md:17-25`。【代码确认】

能力边界因此是三层，不是“插件调开源后端”：

| 能力 | 插件 | 已开源后端 | 线上 `rss.qiaomu.ai` / 第三方 |
| --- | --- | --- | --- |
| 精选 RSS、独立博客目录、OPML、日记摘录、频道滚动位置 | 有，本机 | 无 OPML | 不参与个人源 |
| 共享源列表、译文、改写 | 只 GET 已有资产 | 有，但源表是旧的 | 有，且比仓库多出微信/小宇宙 |
| 公众号目录、Podscribe 搜索/文稿 | 只消费 API | 无对应路由 | 有，实现未开源 |
| 小宇宙采集 | 无；只显示服务端已启用源 | 无 | 有 5 个节目；采集器未公开 |
| 微信登录采集 | 无 | 无 | 本次未见 |

GitHub 当前 HEAD 与固定基线一致：插件 `4947601bad60fc0efc60765db1167fd0d79fdcd2`（2026-09-22，release `0.19.8`），后端 `95efab925273924963d2fdb474a67890261402e3`（2026-07-12）。线上多出来的接口不能算进这份开源后端。【本次运行确认】

## 2. 微信公众号

不是任意公众号，也没有登录采集。

发现与搜索在插件里走 `GET /api/wechat/catalog?q=`。返回 `{total, accounts:[{id, name, feedUrl}]}`，且 `feedUrl` 必须精确等于 `https://wechat2rss.bestblogs.dev/feed/{40位hex}.xml`，否则丢弃。见 `plugin/src/source-catalog.ts:4-37`。【代码确认】

2026-09-23T04:56:28Z 实测：

- `GET https://rss.qiaomu.ai/api/wechat/catalog?q=` → 200，`total=377`，377 条，feed 主机只有 `wechat2rss.bestblogs.dev`。
- `q=新智元` → 200，仍是 `total=377`，`accounts` 只剩 1 条：`e531a18b21c34cf787b83ab444eef659d7a980de`。

所以 `total` 是目录规模，不是搜索命中数；搜索是服务端在固定目录里过滤，不是微信全网搜索。【本次运行确认】

目录失败时，插件退回 8 个写死的 `https://rss.t5t6.com/weread/MP_WXS_{数字}.xml`，不自动订阅。见 `plugin/src/discovery.ts:35-47`、`plugin/src/discovery-view.ts:100-107`。【代码确认】

订阅与刷新都在客户端：直接 GET 该 RSS，SHA-256 做稳定 ID，最多 100 源，每源最多 50 篇；超过 5 分钟才在进入频道时刷新，失败保留旧缓存。见 `plugin/src/subscriptions.ts:24-72`、`plugin/src/feeds.ts:1-3`。【代码确认】

正文质量抽查，2026-09-23T04:59:22Z：

- BestBlogs「新智元」feed 首条：`description` 约 9 字，`content:encoded` 约 4949 字、29 张图，链接是 `mp.weixin.qq.com/s`。
- t5t6 同号 feed 首条：`description` 为空，`content:encoded` 约 3305 字、27 张图。
- 线上共享源 `wechat-kazike` 的 `GET /api/entry/6684f94f49dec3682ce66fe84826f09b` → 200，`content` 57864 字符，图片走 `wechat2rss.bestblogs.dev/img-proxy`，`audio` 为空。列表接口本身不带正文。

因此「全文」来自这两个 RSS 供应商，不是插件抓微信。共享阅读器那 16 个 `wechat-*` 源带 `bestblogsWechatId`，站点都是 `https://mp.weixin.qq.com/`，同样指向 BestBlogs 管道；它们的 feed URL 不在公开源列表里，开源 `sources.js` 也没有。【本次运行确认】【推断：共享源复用同一供应商】

去重只发生在展示层：同一 `sourceId` 下，用 `__biz/mid/idx` 合并带不同跟踪参数的链接，不按标题合并，也不改已存数据。见 `plugin/src/wechat-articles.ts:4-16,40-53`。文档承认服务端 `wechat-elsewhere` 仍有历史重复。`plugin/docs/DISCOVERY.md:23`。【代码确认】

`plugin/docs/WECHAT.md:1-16` 写明那是 2026-09-07 的历史调研，不是当前功能。当前代码没有 Cookie、扫码或微信登录。任意号、私有 Wechat2RSS 部署都未实现。【代码确认】

可独立复现的只有：已知公开 RSS 的解析、订阅和 `__biz/mid/idx` 去重。目录搜索依赖未开源的 Qiaomu API；新号能否出现取决于 BestBlogs / t5t6，不取决于这两份仓库。

## 3. 小宇宙

节目已收录，不等于拿到全文稿。

插件不解析小宇宙链接。它只把 `/api/sources` 里 `category=podcast`、`enabled`、且 `siteUrl` 主机为 `www.xiaoyuzhoufm.com` 的源列出来。精选 ID 写死为张小珺、Next Token、42章经、晚点聊、半拿铁。见 `plugin/src/discovery.ts:62-81`、`plugin/src/discovery-view.ts:175-190`。订阅已有源只是记一个 follow id，再读服务端条目；任意链接会因不是 `podscribe-*` 而直接报「播客标识无效」。见 `plugin/src/main.ts:248-255`。【代码确认】

2026-09-23T04:56:28Z，`GET /api/sources` → 200，88 源，小宇宙恰好这 5 个，`siteUrl` 是 `/podcast/{id}`。开源后端 0 个。【本次运行确认】【代码确认】

2026-09-23T04:57:28Z，`GET /api/sources/zhangxiaojun/entries?limit=2` → 200。两条标题相同的「153. 和曾鸣聊产业史观」，链接都在 `www.xiaoyuzhoufm.com`，`summary` 各 320 字，列表 `content` 为空。音频分别是 `dts-api.xiaoyuzhoufm.com/...m4a`（`audio/mp4`）和 `media.xyzcdn.net/...m4a`（`audio/mpeg`）。这证明单集更新和音频封装已经在线上，也证明身份合并没在服务端做完。插件只会按 `/episode/{id}` 折叠展示。`plugin/src/wechat-articles.ts:22-37`。【本次运行确认】【代码确认】

同一条目的 `GET /api/entry/b0f3ab05c1bc0c5aaca699a020f4abe7` 和备用 ID 均 `RemoteDisconnected`。节目简介是否在正文详情里，【未确认】。不能把列表摘要当成全文 shownotes。

逐字稿：插件 README 明确写「小宇宙完整逐字稿尚未接入」。`plugin/README.md:74`。列表字段也没有 transcript。没有后台采集器证据。【代码确认】【未确认：线上是否另有未暴露的转写任务】

海外播客是另一条路。`GET /api/podscribe/search?q=lex` → 200，返回 HappyScribe 节目，Lex Fridman 标了 `episodes_with_transcripts: 212`。`GET /api/podscribe/episodes/acquired/vanguard/transcript` → 200，`Content-Length: 231964`，前 80KB 已有约 280 个 `text` 片段。这是 Podscribe/HappyScribe 代理，不是小宇宙，也不在开源后端。`plugin/src/api.ts:71-110`。【本次运行确认】

Namoo 已有张小珺，但是 YouTube：`lib/sources.js:185-186` 用 `youtube.com/feeds/videos.xml`。2026-09-23T04:59:36Z，`GET https://rss.namooca.com/api/entries?source=xiaojunpodcast&limit=1` → 200，链接是 `youtube.com/watch?v=69iJSe2n3ls`。代码把 YouTube 描述做成简介和时间轴，并写明「未提供逐字稿」。`lib/fetcher.js:626-628`。播放器只在条目自带 `audio` 时出现。`public/app.js:9732`。【代码确认】【本次运行确认】

## 4. 其余能力，对照 Namoo 现码

Namoo HEAD `cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7`。工作区有无关未提交改动，未当作产品行为。线上 `GET /api/sources` → 200，57 源，微信 0，小宇宙 0，播客 3，且都是既有 RSS/YouTube。【本次运行确认】

已经有、不应算作借鉴价值的：

- 译文、改写、一页纸、划线、评论、上下文对话、期刊。Namoo 还能登录后触发生成；插件只读已有资产。`server.js:2949-3055` 一带的路由，对比 `plugin/src/api.ts:120-145`。
- 管理员自定义 RSS。`POST /api/sources` 要 `requireAdmin`；类别只能是 article/news/podcast；已有 enclosure 音频解析。`server.js:3912`、`lib/fetcher.js:418-431,1446-1448`。
- 已读/星标/浏览时间，以及标题、摘要、源名的客户端搜索。`lib/store.js:324` 附近 `user_entry_states`；`public/app.js:2755-2775`。
- 源失败后的多 feed 回退，在现有抓取器里已有。

真实缺口：

- 没有公众号目录，也没有微信文章身份去重。
- 没有小宇宙音频源；张小珺只有 YouTube 简介。
- 没有用户级 OPML。插件的导入不抓取、按 URL 去重、分组变路径。`plugin/src/feeds.ts:132-148`。
- 打开文章时阅读区被置顶，没有按频道记住 `listTop/readerTop`。`public/app.js:9733`。插件有。`plugin/src/model.ts:40-46`、`plugin/src/view.ts:38-62`。
- 摘录进日记、拖图片进笔记、库内 Markdown，是 Obsidian 形态。Namoo 已有划线和资产页，不构成新的阅读产品。

搜索两边都不是全文检索。独立博客 1342 条是 MIT 目录快照，插件自己也没逐条验活。`plugin/docs/DISCOVERY.md:13-17`。这不是当前优先缺口。

## 5. 建议

| 参考能力 | Namoo 现状 | 站内最小改动 | 收益 | 依赖 / 复杂度 | 验收 | 决定 |
| --- | --- | --- | --- | --- | --- | --- |
| 已知公众号公开 RSS | 0 个微信源；管理员可加任意 RSS，但无目录、无文章键去重 | 只加已抽查可用的公开 feed；用 `__biz/mid/idx` 去重；正文失败时留摘要和原文链接；图片走现有清洗，不引入登录 | 中文源从 YouTube/博客扩到可更新的公众号全文 | 依赖 BestBlogs 或 t5t6；低代码，高供应风险 | 不登录即可出现新文；同一文不同跟踪参数只显示一条；源 5xx 时旧文仍在；公开资产流不转载全文 HTML | 现在做 |
| 377 号在线目录 | 无 | 不做 Qiaomu 目录代理。若要目录，单独核 BestBlogs 自己的公开列表和条款 | 发现面更大，但不是阅读闭环 | 未开源 API，不能自托管 | 目录来源、更新频率、下架行为有书面或接口证据 | 后做 |
| 小宇宙已收录节目的音频 | 张小珺只有 YouTube；播放器已能播 `audio` | 先找到可公开核验的 RSS enclosure，再按普通 podcast 源加入；沿用现有播放器；按 episode id 去重 | 离线/原站音频，而不是只看视频描述 | 采集器未开源；中 | 条目有可播 HTTPS 音频和节目页链接；重复跟踪参数不产生两条；页面明示没有逐字稿 | 后做 |
| 任意小宇宙链接、小宇宙全文稿 | 无，对方也无 | 不建解析器，不推测采集器 | 无可靠收益 | 无私有 API 证据；高，且有版权风险 | 不能验收 | 不做 |
| Podscribe 海外逐字稿 | YouTube 路径已明确声明无稿 | 不代理 HappyScribe | 长文稿有阅读价值，但来源不可自托管 | 第三方文稿版权未核；高 | 有可再分发授权前不做 | 不做 |
| 频道滚动位置 | 有已读/星标，打开文章即回顶 | 按源记住列表和正文偏移 | 小 | 低 | 切换源再回来，位置误差在一个视口内；刷新不丢已读 | 后做 |
| 用户 OPML / 个人订阅 | 只有管理员自定义源 | 若产品仍是编辑精选，不要为了像插件而做个人源平台 | 迁移成本下降 | 中，且改变权限模型 | 导入不抓取；重复 URL 跳过；失败不覆盖旧缓存 | 后做 |
| 日记摘录、新客户端、字体和博客墙 | 划线、一页纸、改写已在 | 不移植 GPL 插件，不做 Obsidian 客户端 | 形态相似，不是能力缺口 | GPL 传染 | 无 | 不做 |

和直觉相反的一点：最像「接入小宇宙」的部分，恰恰不该现在做。线上有 5 个节目和音频，但 feed、调度和鉴权都不在 MIT 仓库里；文章详情两次断开，节目简介全文未证实；逐字稿被插件自己否定。Namoo 已经用 YouTube 覆盖了其中最重要的一档，并诚实地标明无稿。先补这个声明，好过做一个无法自托管的假接入。

微信则相反。两条公开 RSS 都已看到 `content:encoded` 长文，共享阅读器的一条详情也是长 HTML。最小价值是「订阅已知 feed」，不是「搜索任意公众号」。

## 6. 许可、权限、失败

插件整体 `GPL-3.0-only`，另有单独协商的商业授权，不自动授予闭源例外。`plugin/package.json:4`、`plugin/COMMERCIAL-LICENSE.md:1-7`。Namoo 是 MIT，版权含向阳乔木与大月 Namoo。`LICENSE:1-8`。把插件源码抄进 Namoo 再分发，会把 GPL 义务带进来。可以重新实现行为，不能搬 `source-catalog.ts`、`wechat-articles.ts`、`feeds.ts`。

后端 MIT 只覆盖仓库里的抓取和阅读工作台。公开 GET 能打到 `/api/wechat/catalog` 和 `/api/podscribe/*`，不能推出后端已开源或可自托管。当前 GitHub 后端 HEAD 仍是 7 月 12 日那次提交，仓库内无这些路由。【代码确认】【本次运行确认】

权限模型：插件个人源不上传正文，OPML 导入不抓取；带 token 的 feed URL 明文落在库内。`plugin/docs/PRIVACY.md:29-35`。Namoo 自定义源是管理员共享源，批准提交链接还会公开收录。`public/app.js:7766` 附近的批准文案。微信全文若进入 Namoo 的公开 assets RSS，就是再分发，不是个人阅读缓存。插件自己也只把权利声明当署名，不当授权。`plugin/docs/DISCOVERY.md:23`。

失败降级值得学：目录挂了用 8 个精选；播客搜索挂了仍留推荐；文稿 404/409/422 与网络错误文案分开；个人源失败不冲掉缓存。不要学它把未开源服务当成默认依赖。

BestBlogs 与 t5t6 的服务条款、频率限制和图片代理寿命，本轮没有核完。历史文档说私有 Wechat2RSS 禁止商用分发；这不等于 BestBlogs 公共 feed 的条款，两者不能混用。【未确认】

## 7. 高把握结论

1. 插件是只读客户端；微信目录、小宇宙 5 档和 Podscribe 文稿都在未开源的线上服务或第三方，不在固定后端。
2. 微信是 377 个固定公开 RSS，不是任意号，也没有登录采集。抽查到的 BestBlogs / t5t6 条目有长 `content:encoded`。
3. 小宇宙目前只证明「5 档已收录、列表有音频和 320 字摘要、服务端有重复条目」。没有逐字稿，也没有任意链接接入。
4. Namoo 已有阅读工作台、管理员 RSS、音频播放和 YouTube 节目笔记。缺的是微信文章身份、可选的小宇宙音频 feed，以及不把无稿说成有稿。
5. 行为可以借鉴；GPL 插件代码不能并入 MIT 产品。公开 API 可访问不等于可自托管。

## 仍未验证

1. 线上 16 个微信源和 5 个小宇宙源的真实 feed URL、刷新周期、是否含登录态。小宇宙文章详情两次 GET 都断开，正文是否只有摘要【未确认】。
2. BestBlogs / t5t6 是否允许 Namoo 长期抓取、缓存和公开展示；377 是否会增减。
3. Namoo 现有 HTML 清洗会不会拆掉微信 RSS 的图片和样式。本轮没有把样本送进本地解析器。
4. Podscribe 文稿是代理、缓存还是转载，以及再分发是否被授权。响应形状已见，采集器未见。
5. `wechat2rss.bestblogs.dev` 首页是前端壳，本轮没拿到它自己的目录 JSON，所以不能证明 Namoo 可以绕开 Qiaomu 复现搜索。

## 基线

- 模型：`grok-4.7`（xai）。
- 插件基线：`4947601bad60fc0efc60765db1167fd0d79fdcd2`，与 GitHub HEAD / release 0.19.8 一致。
- 后端基线：`95efab925273924963d2fdb474a67890261402e3`，与 GitHub HEAD 一致；线上服务超前于该仓库。
- Namoo：`cd19628ba8ddc7e46ec1f7ec1afbeaa94eb04ba7`，只读；未读 `docs/research/` 或其他研究员输出。
- 探测只做了公开 GET，时间集中在 2026-09-23T04:56:28Z 至 04:59:50Z。未发刷新、翻译或生成请求。
