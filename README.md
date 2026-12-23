# Namoo Reader

[English](README.md) | [简体中文](README.zh-CN.md)

<div align="center">

![Namoo Reader](assets/readme/hero.svg)

**Self-hosted RSS reading and creation workspace for AI research and writing.**

[Live site](https://rss.namooca.com) · [Security](SECURITY.md) · [License](LICENSE)

</div>

Namoo Reader pulls AI product news, research papers, and writing-relevant feeds into one reader, then keeps reading, translation, Onepage briefs, and article chat inside a single Node container with SQLite.

![Namoo Reader home](docs/assets/namoo-reader-home.png)

## Quick start

Requires **Node.js 22.16+** (uses built-in `node:sqlite`, including its `backup()` API). Lockfile: `package-lock.json` → use **npm**.

```bash
git clone https://github.com/nardinmarcus/rssreader.git
cd rssreader
npm ci
cp .env.example .env
node --env-file=.env server.js
```

Open [http://localhost:8080](http://localhost:8080).

Optional admin bootstrap in `.env` (created only on first start; later boots do not overwrite a password changed in the UI):

```dotenv
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=replace-with-a-strong-password
ADMIN_NAME=Namoo
```

> [!IMPORTANT]
> **Data:** runtime state lives under `./data` (SQLite `data/qmreader.sqlite`, optional `raw/` snapshots). Do not commit `.env`, SQLite/WAL, caches, or logs.
> **Network:** the app fetches public feeds and, when configured, calls your AI provider over HTTPS. Submitted links do no DNS/HTTP/AI work until an admin approves them.
> **AI keys:** server keys stay on the server, in env or encrypted in SQLite when saved through the admin console. User BYOK keys live only in browser `localStorage` and are sent only to this backend for provider calls. Use only on trusted devices. For signed-in users, profile names, providers, Base URLs, and models sync across devices through the account (`/api/me/ai-profiles`); keys never do, so each new device only needs its key re-entered.

### Docker Compose

```bash
cp .env.example .env
docker compose up -d --build
docker compose logs -f namoo-reader
```

- One service: `namoo-reader`
- Host: `127.0.0.1:3088` → container `8080`
- Volume: `./data:/app/data`
- Image base: `node:26-slim`

Put Caddy, Nginx, or OpenResty in front for HTTPS. PWA install needs a secure context; keep `/manifest.webmanifest` and `/sw.js` reachable and not long-cached over the app's `Cache-Control: no-cache`.

## What it does

Most RSS tools stop at the feed list. Namoo Reader is built for a collect → read → understand loop:

1. Aggregate feeds (direct RSS, RSSHub, sitemap, Hacker News, Product Hunt, GitHub Trending, Hugging Face Papers, and more).
2. Read full articles with unread / starred / history / search.
3. Translate, chat in article context, keep private highlights and notes, and generate Onepage briefs.
4. Optionally publish immutable Onepages and shareable public assets when rollout flags allow.

RSS and original reading work without AI keys. Translation, Onepage, and article chat need a configured model.

![Sources and article list](docs/assets/namoo-reader-article-list.png)

## Features

- **Multi-source ingestion**: direct RSS/Atom, RSSHub routes, sitemap, and built-in adapters. Catalog: **79** sources in `lib/sources.js`, **56** enabled by default. Per-source enablement, editorial priority, and sidebar order live in SQLite.
- **Reading modes**: articles, news, podcasts; latest, popular, unread, starred, history, search.
- **AI assist (optional)**: Chinese translation, article chat, Onepage (feature-flagged).
- **Private highlights**: signed-in readers highlight passages and attach notes; highlights are visible only to their author and never appear in public assets.
- **Link submissions**: signed-in users submit URLs into an isolated moderation queue. Admins approve or reject; only then does fetch start. Plain pages become articles; RSS/Atom URLs create or revive custom sources.
- **Admin workspace**: source controls, submission queue, user search/filter, disable/restore with audited impact.
- **Public assets**: published translations, Onepages, and chats can appear under `/assets` and `/assets.xml`.
- **PWA shell**: installable standalone window; Service Worker caches only the reading chrome, never articles or `/api/*`. Offline = shell only. See [ADR 0001](docs/adr/0001-pwa-installable-offline-shell.md).

## Configuration

Copy `.env.example` and fill what you need. Full defaults and comments live there.

| Variable | Default | Role |
| --- | --- | --- |
| `HOST` / `PORT` | `0.0.0.0` / `8080` | Listen address |
| `SITE_URL` | `https://rss.namooca.com` | Public site URL / analytics hostname |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | empty / empty / `大月 Namoo` | First-boot admin bootstrap |
| `COOKIE_SECURE` | example `1` | Session cookies HTTPS-only when `1` |
| `DEEPSEEK_*` or `AI_*` | see `.env.example` | Bootstrap server-funded AI; used while no default model is set in the admin UI |
| `AI_SECRETS_KEY` | empty | Random value of at least 16 characters that encrypts site AI API keys saved in the admin UI; when empty, keys cannot be saved |
| `RSSHUB_INSTANCES` | three public hubs | Comma-separated fallback list; no local RSSHub container |
| `PRODUCTHUNT_API_TOKEN` | empty | Server-only developer token for detailed Product Hunt briefs and summary-only history backfill |
| `VERSIONED_TRANSLATION_MODE` | `off` | `off` \| `shadow` \| `all` |
| `ONEPAGE_MODE` | `off` | `off` \| `admin` \| `all` |
| `NAMOO_READER_DATA_DIR` | `./data` | Data root (tests must use an isolated dir) |
| `UMAMI_SRC` / `UMAMI_WEBSITE_ID` | empty | Optional analytics; both must be valid or nothing is injected |

Administrators manage server-funded AI in the admin console at `/admin` → AI (sections: 概览, 审核, 订阅源, 用户, AI; personal settings stay in My Space at `/me`): add providers, pick a default model, and optionally route title translation, translation, Onepage, chat, and periodical summaries to different models. API keys are stored in SQLite encrypted with AES-256-GCM under `AI_SECRETS_KEY`; rotating or losing that value requires re-entering each provider key. Models are never typed in: the server fetches each provider's `/models` list when the provider is saved or refreshed, only fetched models can be enabled or routed, and a provider that cannot list its models is not supported. While no default model is set, the environment variables above apply.

Without AI keys, feeds and reading still work; AI features prompt for configuration.

Without `PRODUCTHUNT_API_TOKEN`, Product Hunt remains readable from its public Atom feed but may contain only the upstream tagline. After configuring the token, the next Product Hunt refresh backfills stored summary-only entries in the background.

Server AI always takes provider/model/key from the server (admin console first, then env). Browser-supplied routing is accepted only for explicit user-owned keys (BYOK); sampling tuning (temperature, max tokens) is always server-owned.

## Source management

Each source has four independent axes:

| Axis | Meaning |
| --- | --- |
| `enabled` | Fetch + default feed / sidebar visibility |
| `editorialPriority` | High / normal / low for editorial filters |
| `displayOrder` | Sidebar order within a category |
| `refreshPriority` | Fetch scheduler only; not content value |

Definitions live in `lib/sources.js`. Preferences live in SQLite. Disabling a source does not delete history; deep links remain.

## Rollouts and ops

<details>
<summary>Versioned translation pipeline</summary>

`VERSIONED_TRANSLATION_MODE` controls immutable document/translation writes:

| Mode | Behavior |
| --- | --- |
| `off` | Legacy path only; fastest software rollback (default) |
| `shadow` | Write immutable docs + raw evidence; translations still use legacy response, schema-1 versions stored for integrity |
| `all` | All server-AI translations use V2 jobs and immutable versions |

BYOK always stays on the synchronous legacy path. BYOK keys must not enter jobs, SQLite, or logs, and a BYOK request's endpoint and tuning must not be copied into jobs or logs. (Account-synced profile metadata, without keys, lives in `user_ai_profiles`.)

Before flipping modes: stop the container, backup `.env`, SQLite/WAL, and `raw/`. After switching, verify the pipeline read-only:

```bash
node scripts/verify-versioned-pipeline.js --data-dir=data --read-only
```

The one-time document and translation backfill scripts were retired after production completed its migration. A deployment whose data predates the versioned pipeline (before 2026-07-14) must first upgrade through commit `a7341a7` and run `scripts/backfill-article-documents.js` and `scripts/backfill-translation-versions.js` from that commit. Application rollback: set mode `off` and recreate the container; versioned tables can remain.

</details>

<details>
<summary>Onepage boundaries</summary>

`ONEPAGE_MODE` only gates who may generate and publish. Cap: 20 generations per user per 24h. Each Onepage binds to a pinned `article_documents` version, starts private, and enters public assets / contributor pages / RSS / sitemap only after explicit publish. Aggregate onepage text is hard-capped at **1200** characters. Stale versions are marked when the source document changes; they are never silently overwritten.

</details>

<details>
<summary>Data migration notes</summary>

Older builds stored source enablement overrides in `data/state.json`. Current builds no longer read that file; a deployment that still depends on it must first start once on commit `a7341a7`, which imports it into SQLite. SQLite is authoritative for articles, users, sessions, source prefs, moderation, versions, jobs, and published assets. `data/raw/` is evidence for versioned documents. `cache.json` and in-memory projections are rebuildable only; startup no longer copies `cache.json` entries back into SQLite.

The DB filename `qmreader.sqlite` is a compatibility name for in-place upgrades, not the product brand.

Retired features left tables behind: `entry_rewrites`, `commentaries`, `comment_reactions`, `text_annotation_replies`, `text_annotation_reactions`, and `rewrite` rows in `entry_ai_asset_contributions`. Current builds neither create nor read them, and upgraded databases keep the old rows as history; dropping them is a manual, backed-up decision.

</details>

## API, MCP and Agent Skill

A read-only public API for agents and other programs. Guide: [`/developers`](https://rss.namooca.com/developers) (中文) · [`/en/developers`](https://rss.namooca.com/en/developers). Design: [spec](docs/superpowers/specs/2026-12-14-public-api-mcp-skill-design.md), [ADR 0003](docs/adr/0003-public-read-api.md).

- **REST** `GET /api/v1/*`: entries and search, article detail with Chinese translation and published Onepage, sources, daily/weekly/monthly periodicals. Contract: [`/openapi.json`](public/openapi.json).
- **Remote MCP** `POST /mcp`: stateless Streamable HTTP with JSON responses. `claude mcp add --transport http namoo https://rss.namooca.com/mcp`.
- **Agent Skill**: [`/skills/namoo-reader/SKILL.md`](public/skills/namoo-reader/SKILL.md), installed with one `curl` into `~/.claude/skills/` or `~/.agents/skills/`.
- **Personal API tokens** (`nmr_…`): any signed-in user creates and revokes them under My space → Account security. A token adds original full text and the owner's stars, history, highlights and AI assets (including unpublished Onepages). Tokens work only on `/api/v1` and `/mcp`, never on the cookie-based `/api/*`, and carry no admin rights. Only a SHA-256 hash is stored.
- Both surfaces ignore the session cookie. Limits: 60 requests/min per IP anonymously (20 searches), 120/min per account with a token, 1000 full-text reads per account per day (counters live in memory and reset when the container restarts). Free for personal and non-commercial use with attribution; commercial use needs authorization via GitHub Issues.
- **Agent readiness** ([AgentReady](https://agentready.org) v2.0.1, [ADR 0004](docs/adr/0004-agent-ready-site.md)): every public page embeds a server-rendered snapshot of its answer in the initial HTML (hidden once JavaScript runs). The homepage, articles and periodical issues also serve Markdown (`/index.md`, `/articles/<slug>--<id>.md`, `/periodicals/<cadence>/<key>.md`, or `Accept: text/markdown`). Discovery: `/llms.txt`, `/.well-known/ai-catalog.json`, `/mcp/server-card`, plus `<link>` tags and a `Link` header on every page. Missing periodical issues and contributors return 404.

## Common API (not exhaustive)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/sources` | Enabled sources (admin: all + admin fields) |
| `PATCH` | `/api/sources/:id` | Admin: enablement / editorial priority |
| `POST` | `/api/sources/:id/move` | Admin: reorder in category |
| `POST` | `/api/refresh` | User: current source; admin: all |
| `POST` | `/api/submit-link` | Queue a link for moderation |
| `GET` | `/api/me` | Session, site AI, rollout capabilities |
| `POST` | `/api/auth/register` · `/login` · `/logout` | Session auth |
| `GET` | `/api/entries` | List without full body |
| `GET` | `/api/entry/:id` | Single entry |
| `GET`/`POST` | `/api/entry/:id/translation` | Read / generate translation |
| `GET` | `/api/translation-jobs/:jobId` | V2 job progress (authorized) |
| `GET`/`POST` | `/api/entry/:id/onepage` | Onepage versions |
| `POST` | `/api/onepages/:onepageId/publish` | Explicit publish |
| `GET` | `/api/admin/*` | Submissions, users, disable/restore |
| `GET` | `/api/admin/periodicals-status` | Admin-only selected-periodicals SQLite health |
| `GET` | `/assets` · `/api/assets` · `/assets.xml` | Public asset catalog, paginated articles (`asset`, `sort`, `q`, `after=nextCursor`) and RSS |
| `GET`/`POST`/`DELETE` | `/api/me/api-tokens` | List, create (secret shown once) and revoke personal API tokens |

## Development

```bash
npm ci
npm test
node --check server.js
find lib scripts -type f -name '*.js' -print0 | xargs -0 -n1 node --check
node --check public/app.js
npm audit --omit=dev
```

Fetch selected sources without AI (isolated data dir):

```bash
NAMOO_READER_DATA_DIR="$(mktemp -d)" \
  node scripts/refresh-worker.js \
  --kind=refresh \
  --fetch-only=1 \
  --sources=openai,anthropic,google-deepmind,google-ai,huggingface-blog,the-batch
```

`docker compose config` requires a local `.env`. Frontend assets: `public/index.html`, `public/app.js`, `public/styles.css` (asset query versions must match file hashes in tests; run `npm run shell:sync` after editing them). `npm run dev` loads `.env` when present.

CI (`.github/workflows/ci.yml`) runs these checks plus `npm run shell:check` on Node 22.16 and 26. `package.json` pins `css-what` 8.1.0 through `overrides` because cheerio 1.2 still depends on a vulnerable parser; remove the override once cheerio ships with `css-select` 7 or later. `domutils` points at `vendor/domutils`, a wrapper around the official 4.1.2 that restores the one helper cheerio 1.2 still needs; remove it once cheerio depends on `domutils` 4.1 or later.

## Security

- Do not expose server `.env`, user AI keys, SQLite, caches, or logs.
- Pending submissions perform no network or AI work before admin approval; approved fetches still block private addresses, unsafe redirects, and oversized bodies.
- Server AI ignores forged browser provider/model/key/base URL unless the request is explicit BYOK.
- AI base URLs must be HTTPS and non-private.
- Public assets may surface translations, Onepages, and chats. Do not put secrets there.

Report vulnerabilities privately via [SECURITY.md](SECURITY.md).

## Architecture (short)

```text
Browser (vanilla JS PWA)
    │
    ▼
Express server.js  ── single container
    │
    ├── lib/sources.js     versioned catalog
    ├── SQLite             authoritative app state
    ├── data/raw/          immutable fetch evidence
    └── optional HTTPS AI  DeepSeek / compatible
```

Project rules and boundaries: [CLAUDE.md](CLAUDE.md). Upstream QMReader ops history: [ops/README.md](ops/README.md).

## Upstream and license

Based on [QMReader](https://github.com/joeseesun/qmreader) by 向阳乔木 (Joe), with modifications by 大月 Namoo. MIT; see [LICENSE](LICENSE).
