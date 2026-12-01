> 审计留档：该文本是模型原始输出，含已撤回或尚未采纳的判断。最终裁决以 [综合报告](../synthesis.md) 为准。

# 审计补正说明（逐条）

## 1. `utm_source=rss` 与 Podscribe 供给链 —— **修正（部分收回）**

- **utm_source=rss 不能证明供应方或实现**。它只说明该条目列表来自某一“RSS 表示形态”，桥接方、抓取方式均不可知。原报告“强烈说明来自第三方桥接”降级为【推断】：小宇宙 5 个源的收录与音频是【本次运行确认】（`/api/sources/zhangxiaojun/entries` 200，含 `audio.url=media.xyzcdn.net/….m4a`），供给方身份【未确认】。
- **Podscribe 分支适用范围收窄明确**：`src/api.ts:71-73` 校验 `sourceId` 必须匹配 `/^podscribe-[a-z0-9-]+$/`；逐字稿路径有三条且**全部不适用于小宇宙源**：
  - `podcastEpisodes()`（api.ts:71-76）：仅 `podscribe-*`；
  - `article()` 的 `podcastSlug/episodeSlug` 直取文稿（api.ts:104-110）：仅 podscribe 条目（`podcastSlug` 只在 api.ts:80 对 podscribe 条目赋值，model.ts:16）；
  - 第三条 `${path}/podscribe-transcript`（api.ts:133-141）：仅 `sourceId === 'allin' || 'joerogan' || startsWith('podscribe-')`（view.ts:629 同口径）。
- **分项确认范围**：节目收录=5 个小宇宙源【本次运行确认】；音频=【本次运行确认】；简介（shownotes 作 summary）=【本次运行确认】；**逐字稿=小宇宙源零证据**（描述里“管理员可查看私人 AI 摘要与逐字稿”只是运营文案，无公开端点佐证）；全文稿=仅 Podscribe/HappyScribe 链路【代码确认】。原结论 1 把两条供给链合并表述，**修正为两条独立链路**。

## 2. `resumeRetainedReader` —— **修正（收回“已具备，无需”）**

- `resumeRetainedReader`（app.js:1400）仅在**工作台视图切换**（reading↔dashboard/contributor，经 `getWorkspaceNavigation` 的 `openReading(target.resume)`，app.js:1369）时恢复**当前唯一** `state.activeEntry` 的阅读资产加载；它不保存任何滚动位置。
- 全文核对：**没有频道（source）keyed 的 entry+listTop+readerTop 持久化**。localStorage 只存主题、tab 偏好、排序等（app.js:433-967），无滚动位置键；`state.filterSource` 仅经 URL 同步（app.js:2136）。刷新或关闭后列表滚动位置与“离开时正在读哪篇（按频道）”均丢失。
- 插件侧对应能力是每频道独立的 `listTop/readerTop` 保存与恢复（plugin/src/view.ts:41-50, 237-238）。
- **修正后结论**：我们具备“会话内离开/返回保留当前 reader”，**不具备**跨刷新/关闭的频道级阅读位置恢复。从“已具备，无需”改为“**实际缺口，可后做**”（低复杂度：按 sourceId 存 listTop/readerTop/entryId 到 storage，进入频道时恢复）。

## 3. 去重口径 —— **修正（原“contentHash 已是另一条路，不算缺口”表述有误）**

- `contentHash` 的真实用途：`changedEntriesAfterUpsert`（lib/fetcher.js:2025-2031，调用处 3591）是**版本变更检测**（upsert 后比对 hash 触发下游重处理），**不是去重**。
- 我们的实际去重：`dedupeEntries`（参考后端 lib/fetcher.js:1116，我方同名机制）只在**单次抓取批次内**按键 `entry.id || normalizeFeedEntryUrl(link) || sourceId:title` 去重；`normalizeFeedEntryUrl` 只去 `#hash`，**保留 query**。条目 id = `md5(source.id + '|' + (guid||link||title))`（lib/fetcher.js:1429-1430）。因此**同一公众号文章若以带/不带 utm 参数两种 link 出现，会生成两个 id、两条记录**——线上乔木数据恰好演示了此问题（zhangxiaojun entries 返回同标题两条，link 仅差 `utm_source=rss`）【本次运行确认】。
- 插件 `uniqueRemoteEntries` 的分组键是 `${entry.sourceId}:${articleKey}`（wechat-articles.ts:45-52），**同 source 内去重，不跨 source**；且仅在展示层折叠，保留已存数据。
- **修正后结论**：接入微信/小宇宙 feed 时，`__biz/mid/idx`（及 episode id）归一去重是**真实前置缺口**，不是“已有替代”；落地位置应在 normalizeItem 的 idKey 归一（服务端根治）或列表层（展示层借鉴）。

## 4. “插件只能行为借鉴” —— **修正（非法律绝对结论）**

- COMMERCIAL-LICENSE.md 明确：GPL-3.0 下遵守条件即可免费商用；无法遵守 GPL 的闭源分发可**联系作者另行商业授权**（“作者只能就自己拥有的权利达成协议”）【代码确认，全文已读】。
- 精确表述：Namoo Reader 为 MIT（package.json），把 GPL 插件代码并入并分发需整体遵循 GPL 或获得作者单独授权。三条合规路线：**默认行为借鉴（净室重写）/ 另获商业授权 / 按距离评估是否值得**。原结论改为“在当前许可组合下，不引入 GPL 义务的最简路线是行为借鉴；这不是唯一合法选项”。

## 5. sources.js 与 OPML 导出 —— **修正（原建议路线有误）**

- sources.js **不是全部源**：存在动态层 `custom_sources` 表（store.js:433-447）+ `createCustomSource/updateCustomSource/archiveCustomSource`（lib/fetcher.js:446-476）+ admin `POST/PATCH /api/sources`（server.js:3912, 3958 附近）；实际生效源 = `mergedSources()`（静态 SOURCES ∩ source_preferences ∪ custom sources，lib/fetcher.js mergedSources）。
- 因此“从 sources.js 一键导出 OPML”**会漏掉全部 admin 自建源**，修正为：OPML 导出应基于 `mergedSources()`/`getSourcesMeta({includeDisabled:true})`。
- 更重要的路线修正：新增微信/小宇宙 feed **不应硬编码进 sources.js**，应复用既有机制——admin 的 `createCustomSource`，以及用户侧 submit → `approveSubmissionRequest` 的 feed 晋升路径（lib/fetcher.js:3347-3370，`parseSubmittedFeed`→`promoteSubmittedFeed`，server.js:3015）。这同时把“用户不能自助加源”的缺口从“新建功能”降级为“**已有机制未被参考场景利用**”。

## 6. 微信样本测量 —— **修正（收回“常为摘要+跳转”）**

- 149 字符测的是 **content:encoded** 提纯后长度（该条目 description 仅 94 字符）。复核同 feed 全部 10 条：content 提纯后 **9/10 为 2,479–10,922 字符**，仅 1 条 149 字符（且其正文本身是短帖，末尾“跳转微信打开”为 feed 统一页脚，10/10 均带该后缀）【本次运行确认，样本 feed=向阳乔木推荐看，n=10】。
- 原报告“feed 常为摘要+跳转，非全文”**收回**；修正为：“该样本 9/10 含实质全文；插件 docs/DISCOVERY.md:9 所称'some items contain only summaries'为按账号降级的偶发情况，本次样本未复现大面积摘要化”。局限：单 feed、10 条、单时点。
- 引文行号校准：`searchWechat` 实际起于 **src/source-catalog.ts:32**（wechatSchema/filter 逻辑在 32-38 行），原报告写 41-55 有误【代码确认，已重读】。

## 7. 两处“事实”降级为判断/假设

- “探索目录是插件形态所以不适用站内”：**无产品证据**。独立博客 JSON 目录（src/data/independent-blogs.json）确实以 Obsidian 库内静态数据形态交付，但“编辑精选目录”作为模式完全可以服务端化。降级为**产品判断假设**，从建议表“不做”改为“暂缓，视需求”。
- “现有用户群中文所以海外播客收益不匹配”：**无任何用户证据**（无访问量、用户构成数据被查阅）。降级为**未验证假设**；Podscribe 接入的“暂缓”理由改写为“依赖未开源于线上的 API 代理 + 中文播客文稿供给未验证”，收益匹配度留待主会话以真实用户数据判断。

---

## 更新后的建议优先级（≤5 点）

1. **微信接入路线改为“复用 custom-source/submission 机制 + 服务端 idKey 归一”**：先以 admin 试点 3–5 个 wechat2rss feed；在 `normalizeItem` 的 idKey 中对 `mp.weixin.qq.com/s` 链接归一为 `__biz/mid/idx`（或复用 episode-id 归一），否则 utm 变体会产生重复条目（lib/fetcher.js:1429 现状 + 本次 live 重复样本为证）。仍是“现在做”。
2. **OPML 导出改为基于 `mergedSources()`**，并补导入（校验+去重），纳入“现在做”。
3. **微信全文预期校准**：样本显示全文质量普遍可用，原“先量摘要率”的前置担忧降级；接入后以 per-account 监控（status/error/字数分布）代替悲观假设。
4. **频道级阅读位置恢复（跨刷新）确认为真缺口**，从“已具备”改为“后做”，低复杂度高确定性。
5. **小宇宙接入维持“后做”但前提改变**：卡点从“确认桥接服务”细化为“找到可稳定供给 audio+shownotes 的 RSS 桥”；
   Podscribe/HappyScribe 全文稿从“不做”改为“**未验证假设、暂缓**”，不再以用户群构成为由。

仍未验证项不变：小宇宙桥接方身份、线上 `/api/podscribe/*` 与 `/api/wechat/catalog` 的私有实现、微信原文抓取成功率。全程只读，本轮新增检查仅限本地源码重读与既有 scratch 样本重测。等待审计。
