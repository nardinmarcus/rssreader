> 审计留档：该文本是模型原始输出，含已撤回或尚未采纳的判断。最终裁决以 [综合报告](../synthesis.md) 为准。

七条都已按只读证据复核。先前把「目录离不开 Qiaomu」「小宇宙无法自托管」「资产 RSS 会输出全文 HTML」说得过满，这三处要修正。

## 逐条补正

**1. 修正。** 微信目录不必依赖 Qiaomu API。2026-09-23T05:03:34Z，`curl` 取得 `https://raw.githubusercontent.com/ginobefun/BestBlogs/main/opml/bestblogs_wechat2rss_opml_all.opml`，HTTP 200，97988 字节，SHA-256 `94c8501baa2472b8448667e4f1ae8b5d2ffd71bf8decf5f5d8b81289ab0fb457`。文件头标题是 `BestBlogs.dev Wechat2RSS Feeds`。375 个 `outline` 全部带 `xmlUrl`，375 个 URL 和 375 个名称都唯一，没有空名，`text` 与 `title` 一致。主机全是 `wechat2rss.bestblogs.dev`，URL 全部符合 `/feed/{40位hex}.xml`。`htmlUrl` 也等于 feed URL，没有公众号原文主页。05:05:15Z 再对 `GET /api/wechat/catalog?q=`：200，`total=377`。交集名称不一致为 0；OPML 独有 0；目录独有 2 个 id，其中一个是插件精选里注释为葬AI的 `1246d10fc107e600ae8897ec3dcb9be31cda79d7`。因此可以独立建目录。供应稳定性、条款和图片代理仍然未知，不能把这份 OPML 当成可商用或长期可用的承诺。

**2. 修正。** 「后端未开源」推不出「任意小宇宙链接无法自托管或不值得做」。05:03:34Z，节目页 HTTP 200，HTML 内有 `__NEXT_DATA__`。公开字段包括 `pid=626b46ea9cbbf0451cf5a962`、标题、21 字 brief、255 字 description、`episodeCount=156`，但本页只嵌入 15 集。首集有 `eid`、`enclosure.url`（`media.xyzcdn.net` 的 `.m4a`）、`media.source.mode=PUBLIC`、约 1546 字 `description`；`shownotes` 为 null。`transcript` 只有 `mediaId`，没有 text/segments。权限里 `AI_SUMMARIZE` 为 `DENIED`。这是一条可另行验证的公开页面适配路径，不是稳定接口承诺。本轮没有发现官方 RSS，这也不证明官方 RSS 不存在。

**3. 修正。** 当前资产 RSS 不输出原文 HTML。`publicAssetFeedItems` 只取已有翻译、改写、一页纸、划线、评论或对话的条目，`server.js:1470-1504`。`renderRssChannel` 每条只写 title、link、guid、pubDate、category、可选 `dc:creator` 和 `description`，没有 `content:encoded`，`server.js:1655-1670`。描述经 `assetPreviewDescription` 截到 220 字，`server.js:1219-1223`。真正已存在的公开正文面是 `GET /api/entry/:id` 返回 `entry.content`，`server.js:3295-3308`。若微信全文入库，要审计的是条目接口和阅读页，不是假设 `/assets.xml` 会转出全文 HTML。

**4. 修正。** 「五档中最重要的一档」和「阅读连续性收益小」都没有用户或产品数据，只是建议，不是事实。表中的「离线」收益不成立。两边播放器都是远程 URL、`preload=none`；本次详情返回的也是在线音频地址。已证实的收益只是按需播放远程音频，不能写成离线契约。

**5. 修正。** 不是任何情况都不能搬插件代码。GPL-3.0-only 允许在遵守 GPL 分发义务时复用；权利人也可另行书面授权，`COMMERCIAL-LICENSE.md` 本身不授予例外。对本 MIT 仓库，推荐仍是独立实现，避免把 GPL 义务带进 Namoo。这是本项目的分发选择，不是绝对的法律不能。

**6. 修正。** 先前的 `RemoteDisconnected` 只说明 urllib 那次没拿到响应，不能当成服务持续故障。05:04:38Z 用 `curl --max-time 20` 单独 GET 同一条目，HTTP 200，1.07 秒，9404 字节。`content` 2773 字符、纯文本约 1558 字，`summary` 320 字，音频仍在；链接带 `utm_source=rss`，这只是参数，不是官方 RSS 证据。正文没有「逐字稿」字样，长度与页面首集 description 同量级。推断这是节目描述，不是全文稿。

**7. 修正。** Namoo 的 `server.js`、`public/app.js` 和 `lib` 都没有 OPML 导入或导出。管理员现在是用 `requireAdmin` 的 JSON 接口维护共享源，不是维护一份 OPML。两件事要拆开：给已有共享源做 OPML 往返，只是现有名称和 feed URL 的格式适配，成本低，不改变授权模型；用户个人订阅平台才涉及归属、配额和 feed token 隐私。不能绑在一起估成中高成本。

## 最多 5 点更新建议

1. 微信目录改为直接使用这份 BestBlogs OPML，不再因 Qiaomu API 排后；订阅上线仍单独验证条款、稳定性和图片。
2. 撤回小宇宙「无法自托管」。公开页面能看到节目、音频和描述，但只是页面快照，且没有逐字稿文本；本轮仍不实施。
3. 接入微信时审计 `/api/entry/:id` 和阅读页，不要按资产 RSS 会转载全文来设计。
4. 删掉「最重要一档」「连续性收益小」「离线音频」这三句无数据或超契约的说法。
5. GPL 代码可以在合规分发或另获授权时复用；当前 MIT 产品仍以独立实现为推荐，而不是绝对禁止。
