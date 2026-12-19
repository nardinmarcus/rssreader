# Namoo Reader

[English](README.md) | [简体中文](README.zh-CN.md)

<div align="center">

![Namoo Reader](assets/readme/hero.svg)

**自托管的 RSS 阅读与创作工作台，面向 AI 资讯研究与写作。**

[在线站点](https://rss.namooca.com) · [安全说明](SECURITY.md) · [许可证](LICENSE)

</div>

Namoo Reader 把 AI 产品动态、研究文章和创作相关信息源收进同一个阅读器，再把翻译、速览和文章对话放在同一条阅读链路里。整站是一个 Node 容器，状态落在 SQLite。

![Namoo Reader 首页](docs/assets/namoo-reader-home.png)

## 快速开始

需要 **Node.js 22.16+**（使用内置 `node:sqlite` 及其 `backup()` API）。锁文件是 `package-lock.json`，请用 **npm**。

```bash
git clone https://github.com/nardinmarcus/rssreader.git
cd rssreader
npm ci
cp .env.example .env
node --env-file=.env server.js
```

浏览器打开 [http://localhost:8080](http://localhost:8080)。

如需管理员账号，在 `.env` 中填写（仅首次启动用于创建管理员；之后不会覆盖你在网页里改过的密码）：

```dotenv
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=replace-with-a-strong-password
ADMIN_NAME=大月 Namoo
```

> [!IMPORTANT]
> **数据：** 运行时状态在 `./data`（SQLite `data/qmreader.sqlite`，可选 `raw/` 快照）。不要把 `.env`、SQLite/WAL、缓存和日志提交进 Git。
> **网络：** 会抓取公开信息源；配置 AI 后会向供应商发起 HTTPS 请求。用户投稿在管理员批准前不会做 DNS、HTTP 或 AI 访问。
> **密钥：** 站点 AI 密钥只留在服务端：环境变量，或经管理后台保存后加密存入 SQLite。用户自带密钥（BYOK）只保存在浏览器 `localStorage`，仅经本后端转发调用，请只在可信设备上使用。登录用户的配置名、服务商、Base URL 和模型会跟账号在设备间同步（`/api/me/ai-profiles`），密钥不同步，新设备只需补填密钥。

### Docker Compose

```bash
cp .env.example .env
docker compose up -d --build
docker compose logs -f namoo-reader
```

- 单服务：`namoo-reader`
- 宿主机：`127.0.0.1:3088` → 容器 `8080`
- 数据卷：`./data:/app/data`
- 镜像基础：`node:26-slim`

生产环境建议用 Caddy、Nginx 或 OpenResty 终止 HTTPS。PWA 安装需要 secure context；请保证 `/manifest.webmanifest` 与 `/sw.js` 可达，且不要用长期缓存覆盖应用返回的 `Cache-Control: no-cache`。

## 它做什么

多数 RSS 工具停在列表页。Namoo Reader 面向「读 → 懂 → 写」：

1. 聚合信息源（直连 RSS、RSSHub、sitemap、Hacker News、Product Hunt、GitHub Trending、Hugging Face Papers 等）。
2. 阅读全文，支持未读 / 收藏 / 历史 / 搜索。
3. 中文翻译、文章上下文对话、私有划线与批注，以及速览（Onepage）。
4. 在 rollout 开关允许时生成可追溯 Onepage，并发布可分享的公开资产。

没有 AI key 时，RSS 抓取和原文阅读仍然可用；翻译、Onepage 和对话会提示先配置模型。

![信息源与文章列表](docs/assets/namoo-reader-article-list.png)

## 功能

- **多源抓取**: 直连 RSS/Atom、RSSHub、sitemap 与内置适配器。目录：`lib/sources.js` 中 **79** 个源，默认启用 **56** 个。启用状态、编辑优先级、侧栏顺序保存在 SQLite。
- **阅读视图**: 文章 / 资讯 / 播客；最新、热门、未读、收藏、历史、搜索。
- **可选 AI**: 中文翻译、文章对话、Onepage（受功能开关控制）。
- **私有划线**: 登录读者可划线并写批注；划线只有本人可见，不进入公开资产。
- **链接投稿**: 登录用户提交 URL 进入隔离审核队列；管理员批准后才抓取。普通网页记为文章，RSS/Atom 会创建或恢复自定义源。
- **管理后台**: 信息源控制、投稿审核、用户检索筛选、带影响确认的停用 / 恢复。
- **公开资产**: 已发布的翻译、Onepage 与对话可出现在 `/assets` 与 `/assets.xml`。
- **PWA 壳**: 可安装为独立窗口；Service Worker 只缓存阅读壳，不缓存文章或 `/api/*`。离线仅有壳。详见 [ADR 0001](docs/adr/0001-pwa-installable-offline-shell.md)。

## 配置

复制 `.env.example` 后按需填写。完整默认值与注释以示例文件为准。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `HOST` / `PORT` | `0.0.0.0` / `8080` | 监听地址 |
| `SITE_URL` | `https://rss.namooca.com` | 公开站点与统计域名 |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | 空 / 空 / `大月 Namoo` | 首次启动管理员引导 |
| `COOKIE_SECURE` | 示例为 `1` | 为 `1` 时 session cookie 仅 HTTPS |
| `DEEPSEEK_*` 或 `AI_*` | 见 `.env.example` | 站点 AI 的引导配置；后台未设置默认模型时生效 |
| `AI_SECRETS_KEY` | 空 | 至少 16 位随机值，用于加密后台保存的站点 AI API Key；留空则后台无法保存 Key |
| `RSSHUB_INSTANCES` | 三个公共实例 | 逗号分隔回退列表；不需要本地 RSSHub 容器 |
| `VERSIONED_TRANSLATION_MODE` | `off` | `off` \| `shadow` \| `all` |
| `ONEPAGE_MODE` | `off` | `off` \| `admin` \| `all` |
| `NAMOO_READER_DATA_DIR` | `./data` | 数据根目录（测试必须用隔离目录） |
| `UMAMI_SRC` / `UMAMI_WEBSITE_ID` | 空 | 可选统计；两者均合法才注入脚本 |

站点 AI 由管理员在管理后台 `/admin` → AI 管理（后台分区为概览、审核、订阅源、用户、AI；个人设置仍在 `/me` 我的空间）：可添加多个供应商，设置默认模型，并为标题翻译、全文翻译、Onepage、文章对话、期刊摘要分别指定模型。API Key 以 AES-256-GCM 加密存入 SQLite，主密钥是 `AI_SECRETS_KEY`；更换或丢失主密钥后需重新填写各供应商的 Key。模型不能手填：保存或刷新供应商时由服务端拉取它的 `/models` 列表，只有拉取到的模型才能启用和分配给任务；列不出模型的供应商暂不支持。后台没有设置默认模型时，回落到上表的环境变量。浏览器侧的路由只在显式 BYOK 请求中生效；采样参数（temperature、max tokens）始终由服务端决定。

## 信息源管理

每个源有四组互不混用的状态：

| 轴 | 含义 |
| --- | --- |
| `enabled` | 是否抓取，以及是否进默认信息流 / 侧栏 |
| `editorialPriority` | 高 / 普通 / 低，供编辑筛选 |
| `displayOrder` | 同分类内侧栏顺序 |
| `refreshPriority` | 只影响抓取调度，不代表内容价值 |

源定义在 `lib/sources.js`，个人偏好在 SQLite。关闭源不会删历史，深层链接仍可用。

## 上线与运维

<details>
<summary>版本化翻译管线</summary>

`VERSIONED_TRANSLATION_MODE` 控制不可变文档 / 翻译写入：

| 模式 | 行为 |
| --- | --- |
| `off` | 仅旧路径；最快软件回滚（默认） |
| `shadow` | 写不可变文档与 raw 证据；翻译仍返回旧响应，同时落 schema-1 版本做完整性验证 |
| `all` | 所有站点 AI 翻译走 V2 任务与不可变版本 |

BYOK 始终走同步旧路径；BYOK 密钥不得进入任务、SQLite 或日志，单次 BYOK 请求的 endpoint 与调参不得写入任务或日志。（跟账号同步的配置元数据不含密钥，存于 `user_ai_profiles`。）

切换模式前：停容器，完整备份 `.env`、SQLite/WAL 与 `raw/`。切换后用只读模式校验：

```bash
node scripts/verify-versioned-pipeline.js --data-dir=data --read-only
```

一次性的文档与翻译 backfill 脚本已在生产迁移完成后退役。数据早于版本化管线（2026-07-14 之前）的部署，需要先升级到提交 `a7341a7`，用该提交里的 `scripts/backfill-article-documents.js` 和 `scripts/backfill-translation-versions.js` 完成迁移。应用回滚：设 `off` 后重建容器即可，版本化表可保留。

</details>

<details>
<summary>Onepage 边界</summary>

`ONEPAGE_MODE` 只决定谁能生成与发布。上限：每用户 24 小时内 20 次。结果绑定当前 `article_documents` 版本，默认私有；显式发布后才进入公开资产、贡献者页、RSS 与 sitemap。Onepage 聚合正文字符硬上限 **1200**。原文变更时旧版本标为 stale，不会被静默覆盖。

</details>

<details>
<summary>数据迁移说明</summary>

旧版把源启停覆盖写在 `data/state.json`。当前版本不再读取该文件；仍依赖它的部署需要先在提交 `a7341a7` 上启动一次，把它导入 SQLite。文章、用户、会话、源偏好、审核、版本、任务与公开资产以 SQLite 为准；`data/raw/` 是版本化文档证据；`cache.json` 与内存投影可重建，启动时不再把 `cache.json` 里的文章写回 SQLite。

库文件名 `qmreader.sqlite` 只为兼容原地升级，不代表产品品牌。

已退役功能留下的表：`entry_rewrites`、`commentaries`、`comment_reactions`、`text_annotation_replies`、`text_annotation_reactions`，以及 `entry_ai_asset_contributions` 中的 `rewrite` 行。当前版本既不创建也不读取它们，升级上来的库保留旧数据作为历史；是否删除需在备份后人工决定。

</details>

## API、MCP 与 Agent Skill

面向 agent 和其他程序的只读公开接口。接入说明：[`/developers`](https://rss.namooca.com/developers) · [`/en/developers`](https://rss.namooca.com/en/developers)（English）。设计：[spec](docs/superpowers/specs/2026-12-14-public-api-mcp-skill-design.md)、[ADR 0003](docs/adr/0003-public-read-api.md)。

- **REST** `GET /api/v1/*`：文章列表与搜索、文章详情（含中文翻译和已发布速览）、订阅源、日报/周报/月报。契约见 [`/openapi.json`](public/openapi.json)。
- **远程 MCP** `POST /mcp`：无状态 Streamable HTTP，直接返回 JSON。`claude mcp add --transport http namoo https://rss.namooca.com/mcp`。
- **Agent Skill**：[`/skills/namoo-reader/SKILL.md`](public/skills/namoo-reader/SKILL.md)，一行 `curl` 装进 `~/.claude/skills/` 或 `~/.agents/skills/`。
- **个人 API 令牌**（`nmr_…`）：登录用户在「我的空间 → 账户安全」创建和吊销。带令牌可额外读取原文全文，以及本人的收藏、阅读历史、划线和 AI 资产（含未发布速览）。令牌只在 `/api/v1` 和 `/mcp` 生效，不能调用基于 cookie 的 `/api/*`，也没有管理权限；库里只存 SHA-256 哈希。
- 两个入口都忽略登录 cookie。限流：匿名每 IP 每分钟 60 次（搜索 20 次），带令牌每账号每分钟 120 次，原文全文每账号每天 1000 次（计数在内存中，容器重启后清零）。个人与非商业使用免费、需注明来源；商用需通过 GitHub Issues 申请授权。
- **Agent 就绪**（[AgentReady](https://agentready.org) v2.0.1，[ADR 0004](docs/adr/0004-agent-ready-site.md)）：每个公开页面的初始 HTML 都内嵌服务端渲染的内容快照（JavaScript 运行后隐藏）。首页、文章和期刊单期另有 Markdown 版本（`/index.md`、`/articles/<slug>--<id>.md`、`/periodicals/<cadence>/<key>.md`，或请求头 `Accept: text/markdown`）。发现入口：`/llms.txt`、`/.well-known/ai-catalog.json`、`/mcp/server-card`，每个页面都带 `<link>` 标签和 `Link` 响应头。不存在的期刊单期和贡献者返回 404。

## 常用 API（非完整）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/sources` | 启用源（管理员：全部 + 管理字段） |
| `PATCH` | `/api/sources/:id` | 管理员：启用 / 编辑优先级 |
| `POST` | `/api/sources/:id/move` | 管理员：同分类排序 |
| `POST` | `/api/refresh` | 用户刷新当前源；管理员刷新全部 |
| `POST` | `/api/submit-link` | 投稿进入审核队列 |
| `GET` | `/api/me` | 会话、站点 AI、rollout 能力 |
| `POST` | `/api/auth/register` · `/login` · `/logout` | 会话认证 |
| `GET` | `/api/entries` | 列表（不含全文） |
| `GET` | `/api/entry/:id` | 单篇 |
| `GET`/`POST` | `/api/entry/:id/translation` | 读 / 生成翻译 |
| `GET` | `/api/translation-jobs/:jobId` | V2 任务进度（需权限） |
| `GET`/`POST` | `/api/entry/:id/onepage` | Onepage 版本 |
| `POST` | `/api/onepages/:onepageId/publish` | 显式发布 |
| `GET` | `/api/admin/*` | 投稿、用户、停用 / 恢复 |
| `GET` | `/assets` · `/api/assets` · `/assets.xml` | 公开资产目录、文章分页（`asset`、`sort`、`q`、`after=nextCursor`）与 RSS |
| `GET`/`POST`/`DELETE` | `/api/me/api-tokens` | 列出、创建（明文只显示一次）和吊销个人 API 令牌 |

## 开发与验证

```bash
npm ci
npm test
node --check server.js
find lib scripts -type f -name '*.js' -print0 | xargs -0 -n1 node --check
node --check public/app.js
npm audit --omit=dev
```

隔离数据目录下只抓取、不触发 AI：

```bash
NAMOO_READER_DATA_DIR="$(mktemp -d)" \
  node scripts/refresh-worker.js \
  --kind=refresh \
  --fetch-only=1 \
  --sources=openai,anthropic,google-deepmind,google-ai,huggingface-blog,the-batch
```

`docker compose config` 需要本地 `.env`。前端资产：`public/index.html`、`public/app.js`、`public/styles.css`（资源 query 版本须与测试中的文件哈希一致；改完运行 `npm run shell:sync`）。`npm run dev` 会在存在时加载 `.env`。

CI（`.github/workflows/ci.yml`）在 Node 22.16 与 26 上运行以上检查和 `npm run shell:check`。`package.json` 用 `overrides` 固定 `css-what` 8.1.0，因为 cheerio 1.2 仍依赖有漏洞的解析器；cheerio 改用 `css-select` 7 及以上后即可删除该覆盖。

## 安全

- 不要公开服务器 `.env`、用户 AI key、SQLite、缓存和日志。
- 待审投稿在批准前不做网络或 AI 请求；批准后的抓取仍会拒绝私有地址、危险重定向和超限响应体。
- 站点 AI 忽略浏览器伪造的供应商 / 模型 / 密钥 / base URL，除非是显式 BYOK。
- AI base URL 必须是 HTTPS，且不能指向私有网段。
- 公开资产可能展示翻译、Onepage 与对话，勿写入机密。

漏洞请按 [SECURITY.md](SECURITY.md) 私下报告。

## 架构（简）

```text
浏览器（原生 JS PWA）
    │
    ▼
Express server.js  ── 单容器
    │
    ├── lib/sources.js     版本化源目录
    ├── SQLite             权威状态
    ├── data/raw/          不可变抓取证据
    └── 可选 HTTPS AI      DeepSeek / 兼容协议
```

项目边界见 [CLAUDE.md](CLAUDE.md)。上游 QMReader 运维史料见 [ops/README.md](ops/README.md)。

## 上游与许可证

基于向阳乔木的 [QMReader](https://github.com/joeseesun/qmreader)，由大月 Namoo 修改。MIT，见 [LICENSE](LICENSE)。
