# 公开 API、远程 MCP 与 Agent Skill 设计

**日期：** 2026-12-14

**状态：** 已批准（2026-12-14，需求经三轮问答确认）；已实施，未部署

## 1. 背景

参考 aihot.news 的开放方式：匿名只读 REST（`/api/v1` + OpenAPI）、远程 Streamable HTTP MCP、一行命令安装的 Agent Skill、`llms.txt` 和开发者引导页。目标是让 Namoo Reader 的内容既能进站长自己的 agent 工作流，也能正式对外公开。

现有 `/api/*` 是浏览器私有契约，不适合直接开放：

- 带登录 cookie 时返回内容会变（管理员看到停用源，普通用户带个人 stats）。
- 返回中夹带内部字段（`deletedBy`、`originalFetchError`、`reactionByMe`、`refreshing`、`backgroundJob` 等）。
- `/api/entry/:id` 最多返回 50 万字原文。
- 形状随 UI 演进而变化，对外冻结它会反过来锁死前端。

所以新增一层只读、有版本号的公开投影，三个入口共用它。

## 2. 已确认的需求

| 项 | 决定 |
|---|---|
| 使用者 | 站长自己的 agent 工作流，同时正式公开，带接入说明和使用条款 |
| 匿名可读 | 文章列表与搜索、日报/周报/月报、订阅源、中文翻译全文（仅译文）、已发布速览 |
| 需要令牌 | 原文全文（第三方正文）；本人的收藏、已读与阅读历史、划线、本人生成的翻译/速览/对话（含未发布速览） |
| 个人令牌 | 所有注册用户可在 /me 创建和吊销；只读 |
| MCP 鉴权 | `Authorization: Bearer <token>`；面向 Claude Code、Codex、Cursor 等能配请求头的客户端；不做 OAuth |
| 使用条款 | 个人与非商业使用免费、需注明来源；商业产品、转售、公开镜像、批量再分发需事先授权，联系渠道为 GitHub Issues（`nardinmarcus/rssreader`），不公开个人邮箱 |
| 接入说明 | `/developers`（中文）与 `/en/developers`（英文）开发者页，带复制按钮；另有 OpenAPI 与 `llms.txt` |
| 语言 | 开发者页、OpenAPI 描述中英双语；Skill 一份文件、中英双语触发词 |
| 上线 | REST、MCP、Skill 一次上线 |

## 3. 目标与非目标

**目标**

- 任何人无需注册即可用 curl、MCP 或 Skill 读取公开内容。
- 注册用户用个人令牌让自己的 agent 读取自己的数据和原文全文。
- 对外契约与浏览器私有接口解耦：`/api/v1` 字段固定，前端改动不影响它。

**非目标**

- 不做写操作（收藏、投稿、触发翻译/速览/对话都不开放）。
- 不做 OAuth，因此 Claude.ai、ChatGPT 网页连接器只能用公开工具。
- 不做增量同步（snapshot/changes）、热榜、推送（SSE、Webhook）。
- 不开放公开的文章对话列表；本人对话通过个人接口读取。
- 个人列表 v1 不分页，只返回最新 200 条以内。
- 不新增服务、不加运行时依赖、不改 `package.json`。

## 4. 架构

```
REST  GET /api/v1/*   ─┐
MCP   POST /mcp       ─┼─> lib/public-api.js ──> fetcher / store / periodicals / onepage ──> SQLite
Skill (curl /api/v1)  ─┘        │
                                └─ 只读；忽略登录 cookie；只认 Bearer 令牌
```

- `lib/public-api.js`：把内部数据投影成 v1 字段。不读 `req.user`，只接收显式的 `viewer`（由令牌解析）。不发起任何网络抓取、不调用 AI、不写库（除令牌 `last_used_at`）。
- `lib/mcp-endpoint.js`：无状态 JSON-RPC 处理器，工具实现全部委托给 `public-api.js`。
- `lib/developer-page.js`：服务端渲染开发者页（内联 CSS 与少量内联脚本，不新增需要版本号的静态资源）。
- `server.js`：挂路由、令牌解析、CORS、限流、`/mcp` 跨站豁免。
- `lib/store.js`：`api_tokens` 表与令牌函数；补两条个人数据查询。

## 5. 个人令牌

### 5.1 数据模型

随现有 `CREATE TABLE IF NOT EXISTS` 启动建表：

```sql
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,   -- sha256(token) hex，与 sessions 相同
  token_prefix TEXT NOT NULL,        -- 'nmr_' + 前 6 个字符，仅用于界面辨认
  created_at INTEGER NOT NULL,
  expires_at INTEGER,                -- NULL 表示永不过期
  last_used_at INTEGER,
  revoked_at INTEGER,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id, created_at DESC);
```

另为「本人全部速览」查询新增 `idx_entry_onepages_user_created ON entry_onepages(user_id, created_at DESC, entry_id)`，避免全表扫描；公开速览查询保持原 SQL 与原索引。

### 5.2 规则

- 格式 `nmr_` + 32 字节随机数的 base64url。明文只在创建响应里出现一次，库里只存哈希。
- 名称 1–40 字；有效期 30 / 90 / 365 天或永不，默认 90 天。
- 每个用户最多 10 个有效令牌（未吊销且未过期）。
- 账号停用后令牌立即失效（查询时与 `users.disabled_at` 联查，同 sessions）。
- 改密码不影响令牌；用户可逐个吊销。
- `last_used_at` 每个令牌最多每分钟写一次。
- 令牌只在 `/api/v1/*` 和 `/mcp` 生效。现有 `/api/*` 只认登录 cookie，所以管理员的令牌也没有任何管理权限。
- 令牌和 `Authorization` 头不得进入日志。

### 5.3 管理接口（登录 cookie，受现有跨站拦截保护）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/me/api-tokens` | 列出有效令牌：`id, name, prefix, createdAt, expiresAt, lastUsedAt` |
| POST | `/api/me/api-tokens` | 请求 `{ name, expiresInDays: 30\|90\|365\|0 }`；响应 `{ token: {...}, secret: "nmr_…" }` |
| DELETE | `/api/me/api-tokens/:id` | 吊销本人的令牌；他人令牌返回 404 |

### 5.4 界面

/me「账户安全」分区新增「API 令牌」卡片：令牌列表（名称、前缀、创建时间、有效期、最近使用）、创建表单（名称 + 有效期）、创建后一次性展示明文并带复制按钮、逐个吊销、指向 `/developers` 的链接。

## 6. REST `/api/v1`

### 6.1 通用约定

- 只接受 GET（和 OPTIONS 预检）。
- 鉴权：无 `Authorization` 头即匿名；带 `Bearer nmr_…` 且有效即为该用户；带了但无效、过期或已吊销返回 401，不降级为匿名。
- 忽略登录 cookie：同一请求带不带 cookie，结果完全一致，也不会设置 cookie。
- CORS：`Access-Control-Allow-Origin: *`，允许 `Authorization, Content-Type, Mcp-Protocol-Version`，暴露 `Retry-After`。
- 缓存：匿名响应 `Cache-Control: public, max-age=60`；带令牌响应 `private, no-store`；均带 `Vary: Authorization`。
- 错误：`{ "error": { "code": "...", "message": "..." } }`。code 取值：`invalid_request`（400）、`invalid_token`（401）、`token_required`（401）、`not_found`（404）、`rate_limited`（429）、`internal_error`（500）。
- 时间字段统一 ISO 8601 字符串，缺失为 `null`。

### 6.2 限流（固定常量，无环境变量）

| 范围 | 上限 |
|---|---|
| 匿名，按 IP，`/api/v1` 与 `/mcp` 合计 | 60 次/分钟 |
| 匿名搜索（带 `q` 或 `namoo_search`），按 IP | 20 次/分钟 |
| 带令牌，按用户（不是按令牌） | 120 次/分钟 |
| 原文全文，按用户 | 1000 次/天（只在实际返回原文时计数） |

超限返回 429 与 `Retry-After`。原文日限额用尽时，文章详情照常返回，只是 `content` 为 `null` 且 `contentLimited: true`。

### 6.3 文章对象

```json
{
  "id": "a975258dabc73f3b4f8d005bf3ebf5d8",
  "title": "openai/openai-cookbook",
  "titleZh": null,
  "summary": "纯文本，最多 400 字",
  "summaryZh": null,
  "author": "",
  "url": "https://rss.namooca.com/articles/<slug>--<short-id>",
  "originalUrl": "https://github.com/openai/openai-cookbook",
  "source": { "id": "github_trending", "name": "GitHub Trending", "category": "news" },
  "publishedAt": null,
  "discoveredAt": "2026-12-14T08:00:35.665Z",
  "assets": { "translation": false, "onepage": false }
}
```

### 6.4 端点

| 路径 | 参数 | 响应 |
|---|---|---|
| `/api/v1/entries` | `category`（article\|news\|podcast）、`source`、`q`（2–100 字）、`limit`（1–50，默认 20） | `{ entries: [文章] }`，按混合列表时间倒序 |
| `/api/v1/entries/:id` | `id` 可为完整 id 或 12 位短 id | `{ entry }`：文章对象，外加 `translation`、`onepage`；带令牌时外加 `content`、`contentTruncated`、`contentLimited` |
| `/api/v1/sources` | 无 | `{ sources: [{ id, name, category, siteUrl, description, labels, entryCount, latestAt }] }`，只含启用的源 |
| `/api/v1/periodicals/:cadence` | `cadence`（daily\|weekly\|monthly）、`cursor`、`limit`（1–30，默认 10） | `{ issues: [{ cadence, periodKey, volumeNo, status, periodStart, periodEnd, eventCount, url }], nextCursor }` |
| `/api/v1/periodicals/:cadence/:periodKey` | `periodKey` 为 `YYYY-MM-DD` / `YYYY-Www` / `YYYY-MM` 或 `latest` | `{ issue, themes, events }`，见 6.5 |
| `/api/v1/me` | 需令牌 | `{ user: { id, displayName }, token: { id, name, expiresAt } }` |
| `/api/v1/me/starred` | 需令牌；`limit`（1–200，默认 50） | `{ entries: [文章 + starredAt] }` |
| `/api/v1/me/history` | 需令牌；`limit` 同上 | `{ entries: [文章 + readAt + viewedAt] }`，按最近一次已读或浏览倒序 |
| `/api/v1/me/annotations` | 需令牌；`limit` 同上 | `{ annotations: [{ id, entryId, entry: { title, url }, surface, quote, note, createdAt, updatedAt }] }` |
| `/api/v1/me/assets` | 需令牌；`type`（translation\|onepage\|chat，必填）；`limit` 同上 | 见 6.6 |

期刊未开放（`PERIODICALS_MODE` 非 `on`）时，期刊端点返回 404。

### 6.5 详情中的 AI 资产与期刊结构

- `translation`：`{ id, titleZh, summaryZh, model, contributor, createdAt, stale, paragraphs }`。匿名时 `paragraphs` 只有 `{ target }`；带令牌时为 `{ source, target }`。没有翻译时为 `null`。读取路径与现有阅读接口一致：`VERSIONED_TRANSLATION_MODE=all` 走版本化翻译，否则读旧表。
- `onepage`：最新的已发布速览 `{ id, title, thesis, keyPoints, evidence, implications, framework, questions, author, model, publishedAt, stale }`，只保留文字字段（去掉 `segmentIds`）。详情接口永远只返回已发布的速览，即便带了令牌。
- `content`：原文纯文本（HTML 去标签、保留段落换行），最多 100,000 字，超出时 `contentTruncated: true`。只返回库里已有内容，不触发抓取原文。
- 期刊 `issue`：`{ cadence, periodKey, volumeNo, status, timezone, periodStart, periodEnd, overview, url }`；`themes`：`[{ key, title, trendNote }]`；`events`：`[{ id, title, summary, theme, whySelected, importanceScore, effectiveAt, sources: [{ entryId, sourceName, title, titleZh, originalUrl, url }] }]`。

### 6.6 本人 AI 资产

- `translation`：`[{ id, entryId, entry: { title, url }, titleZh, summaryZh, snippet, model, createdAt }]`。全文通过 `/api/v1/entries/:id` 读取当前翻译；读取本人某个历史翻译版本不在 v1 范围。
- `onepage`：本人全部速览，包括未发布的，结构同 6.5，另加 `visibility`。需要在 `lib/store.js` 增加包含私有速览的查询。
- `chat`：`[{ id, entryId, entry: { title, url }, role, content, model, createdAt }]`。

## 7. 远程 MCP `/mcp`

- 传输：Streamable HTTP 的无状态子集。只接受 `POST`，每个请求一条 JSON-RPC 消息，响应 `application/json`，不开 SSE，不发 `Mcp-Session-Id`。`GET`、`DELETE` 返回 405。
- 协议版本：支持 `2025-11-25`、`2025-06-18`、`2025-03-26`。`initialize` 时客户端请求的版本受支持就原样返回，否则返回 `2025-11-25`。
- 方法：`initialize`、`ping`、`tools/list`、`tools/call`；任何通知（无 `id`）返回 202 空响应；其他方法返回 `-32601`；JSON 数组（批量）返回 `-32600`。
- 鉴权：与 REST 相同。无令牌时 `tools/list` 只列公开工具；有效令牌时额外列出个人工具；无效令牌返回 HTTP 401。
- `/mcp` 豁免现有跨站 POST 拦截：它不读 cookie、没有写能力，豁免不会带来 CSRF 风险。OPTIONS 预检返回 204 和 CORS 头。
- 限流与 REST 共用。
- 工具结果：`content: [{ type: "text", text: <JSON 字符串> }]`，内容与对应 REST 响应一致。参数错误返回 `isError: true` 的结果；未知工具返回 JSON-RPC `-32602`。
- 所有工具标注 `readOnlyHint: true`。描述中英双语。

| 工具 | 参数 | 对应 REST |
|---|---|---|
| `namoo_latest` | `category?`、`source?`、`limit?` | `/api/v1/entries` |
| `namoo_search` | `query`、`category?`、`limit?` | `/api/v1/entries?q=` |
| `namoo_get_article` | `id` | `/api/v1/entries/:id` |
| `namoo_get_periodical` | `cadence`、`period_key?`（默认 latest） | `/api/v1/periodicals/:cadence/:periodKey` |
| `namoo_list_sources` | 无 | `/api/v1/sources` |
| `namoo_my_starred` | `limit?` | `/api/v1/me/starred`（需令牌） |
| `namoo_my_history` | `limit?` | `/api/v1/me/history`（需令牌） |
| `namoo_my_annotations` | `limit?` | `/api/v1/me/annotations`（需令牌） |
| `namoo_my_assets` | `type`、`limit?` | `/api/v1/me/assets`（需令牌） |

接入示例：

```bash
claude mcp add --transport http namoo https://rss.namooca.com/mcp
claude mcp add --transport http namoo https://rss.namooca.com/mcp --header "Authorization: Bearer nmr_…"
```

## 8. Agent Skill

- 文件：`public/skills/namoo-reader/SKILL.md`，由现有静态目录直接提供，URL `https://rss.namooca.com/skills/namoo-reader/SKILL.md`。
- 内容：何时使用（中英触发词）、基础 URL、各端点与参数、curl 示例、令牌用法（读取环境变量 `NAMOO_READER_TOKEN`，存在时加 `Authorization` 头）、引用规则（引用 `url` 并注明来源）、限流说明。
- 安装（开发者页提供复制按钮）：

```bash
mkdir -p ~/.claude/skills/namoo-reader && curl -fsSL https://rss.namooca.com/skills/namoo-reader/SKILL.md -o ~/.claude/skills/namoo-reader/SKILL.md
mkdir -p ~/.agents/skills/namoo-reader && curl -fsSL https://rss.namooca.com/skills/namoo-reader/SKILL.md -o ~/.agents/skills/namoo-reader/SKILL.md
```

- 不安装的用法：让 agent 先读上面的 SKILL.md URL 再按说明调用。
- 只出一份文件：两个语言版本同时安装会争抢触发。

## 9. 文档与发现

- `public/openapi.json`：OpenAPI 3.1，描述采用「English / 中文」格式，`info.termsOfService` 指向 `/developers#terms`，声明 `bearerAuth`。
- `/developers` 与 `/en/developers`：快速开始（Skill、MCP、REST 三栏，各带复制按钮）、端点表、令牌说明（链接 `/me?tab=security`）、限流、使用条款（`#terms`）、OpenAPI 与 llms.txt 链接。两页互相链接，`<link rel="alternate" hreflang>` 互指。
- `/llms.txt`：新增 "Agent access" 段，列出开发者页、OpenAPI、MCP、Skill 与条款。
- `sitemap.xml`：加入两张开发者页。
- README（中英）：新增「API / MCP / Skill」一节。
- `docs/adr/0003-public-read-api.md`：记录对外契约与私有接口分离、令牌边界、手写 MCP 的决定。

## 10. 关键取舍

1. **新开 `/api/v1` 投影层，不直接开放现有 `/api/*`**：见第 1 节。代价是两套接口并存；收益是前端可以继续自由演进。
2. **MCP 协议层自己写，不用官方 SDK**：`@modelcontextprotocol/sdk` 1.32.2 会带入约 17 个运行时依赖（包括与现有 express 4 并存的 express 5、hono、jose、ajv），并让部署从只替换代码变成整镜像重建。本服务只需要 4 个方法的无状态子集。代价是协议升级要自己跟进；验收时用官方 Inspector 连测。
3. **原文全文只给带令牌的请求**：注册是开放的，网站自身的 `/api/entry/:id` 也仍对匿名浏览器返回原文，所以这道门槛的作用是「对外契约不鼓励匿名批量转载，带令牌可追责、可吊销、可限额」，不是保密。匿名读翻译时同步去掉对照原文段落，避免契约内自相矛盾。
4. **限流按用户算**：同一用户建多个令牌不能叠加额度。

## 11. 风险

- **批量抓取**：搜索未命中缓存时在内存扫描最多 5000 条。应对：`q` 长度上限、`limit` 上限、搜索单独限流、复用现有 5 分钟公开列表缓存。
- **协议兼容**：手写 MCP 可能与个别客户端不兼容。应对：Claude Code 实测 + 官方 Inspector 连测；不兼容时再评估换 SDK，REST 与 Skill 不受影响。
- **限流在内存里**：重启清零、单实例有效。符合单容器拓扑，可接受。

## 12. 测试

全部使用隔离的 `NAMOO_READER_DATA_DIR`。

- 令牌：创建只返回一次明文；库里只有哈希；超过 10 个拒绝；过期、吊销、账号停用后 401；吊销他人令牌 404；令牌调用 `/api/me/*` 无效（仍要求登录）。
- REST 匿名：各端点字段形状；非法 `category` / `cadence` / `periodKey` / `q` / `limit` 返回 400；未知 id 返回 404；带管理员 cookie 与匿名的响应逐字节一致且无 `Set-Cookie`；匿名永远拿不到 `content` 和翻译 `source`；CORS 头存在。
- REST 带令牌：返回 `content` 和翻译 `source`；只读得到本人的收藏、历史、划线、资产（含未发布速览）；他人数据不可见。
- 限流：匿名超限 429 + `Retry-After`；原文日限额用尽后 `content: null` 且 `contentLimited: true`。
- MCP：`initialize` 版本协商；`tools/list` 按有无令牌变化；每个工具调用成功；参数错误 `isError`；未知方法 `-32601`；批量 `-32600`；通知 202；GET 405；带跨站 Origin 的 POST 可用。
- 页面：`/developers`、`/en/developers` 返回 200 且互相链接；`/skills/namoo-reader/SKILL.md`、`/openapi.json` 可访问；`llms.txt` 包含新段落。
- 前端资源变动后运行 `npm run shell:sync`，`npm run shell:check` 通过。

## 13. 交付与回滚

- 改动只涉及 `lib`、`public`、`server.js`、文档与测试；`package.json` 不变，按现有只替换代码的流程部署。
- 数据库只新增 `api_tokens` 表。回滚切回上一镜像即可，旧版本忽略这张表。
- 部署后在 CLAUDE.md 清单之外再验证：`/api/v1/entries?limit=1`、`/api/v1/periodicals/daily/latest`、`POST /mcp` 的 `tools/list`、`/developers`。
