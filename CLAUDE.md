# Namoo Reader project rules

Namoo Reader is a single-container Node.js RSS reader and creation workspace. Keep changes scoped to the current architecture: Express, vanilla browser JavaScript, SQLite, and the existing `./data` volume.

## Source-of-truth boundaries

- SQLite `data/qmreader.sqlite` is authoritative for articles, users, sessions, source preferences, moderation, versions, jobs, published assets, and site AI providers and model routing.
- `data/raw/` is authoritative evidence for captured source snapshots used by versioned documents.
- `data/cache.json`, `data/state.json`, browser state, and in-memory projections are rebuildable caches or migration evidence; never use them as final truth.
- `lib/sources.js` is the versioned source catalog. Per-source enablement, editorial priority, and display order belong in SQLite.
- Tests and local diagnostics that may write data must use an isolated `NAMOO_READER_DATA_DIR`; never point them at repository or production data.

## Architecture boundaries

- Keep the production topology to one `namoo-reader` application container. Do not introduce Redis, a queue service, object storage, or a second RSSHub container without an approved design.
- The public UI lives in `public/index.html`, `public/app.js`, and `public/styles.css`. Browser asset query versions must match shipped file hashes; update the exact regression assertions with every frontend asset change. Icons are MingCute only: edit `scripts/mingcute-icons.json`, then `npm run icons:generate` (see `DESIGN.md` → Buttons and Inputs).
- `VERSIONED_TRANSLATION_MODE=off|shadow|all` controls the immutable document/translation pipeline. BYOK remains on the synchronous compatibility path and its key must not enter jobs, SQLite, or logs.
- `ONEPAGE_MODE=off|admin|all` controls generation access. Onepages are immutable, private by default, explicitly published, and bound to a pinned article document.
- Keep the Onepage validator hard limit at 1200 aggregate text characters. Generation guidance and retry output must leave headroom below that contract.
- Server-funded AI is resolved by `getConfig` in `lib/deepseek.js`: administrator-managed providers and per-task routing in SQLite (`lib/site-ai-store.js`) first, then the `DEEPSEEK_*` / `AI_*` environment as bootstrap fallback. See `docs/adr/0002-admin-managed-site-ai.md`.
- Site AI API keys are stored only as AES-256-GCM ciphertext under `AI_SECRETS_KEY`. They must never be returned by an API, logged, or copied into jobs.
- Caller routing is accepted only with an explicit browser-owned key. Sampling tuning (`temperature`, max tokens) is server-owned per task and never accepted from the browser.

## Security and data safety

- Pending submitted links perform no DNS, HTTP, or AI work before administrator approval.
- Preserve public-network validation, redirect revalidation, response-size limits, and private-address blocking on every external fetch path.
- Never commit `.env`, credentials, SQLite/WAL files, raw snapshots, caches, logs, or screenshots containing private/runtime data.
- Administrator passwords in environment files are bootstrap credentials. Startup must not overwrite a password changed through the authenticated UI.
- Do not rewrite dated files in `ops/`; `ops/README.md` defines them as upstream QMReader history.

## Commands

```bash
npm ci
cp .env.example .env
node --env-file=.env server.js
npm test
node --check server.js
find lib scripts -type f -name '*.js' -print0 | xargs -0 -n1 node --check
node --check public/app.js
npm audit --omit=dev
```

`docker compose config` requires an `.env` file. Production runs from `racknerd:/opt/rssreader` (SSH alias; formerly `myvps`) behind `https://rss.namooca.com`; verify `/`, `/api/me`, container state, SQLite `PRAGMA quick_check`, and recent logs after deployment.

Code-only deploys use one directory per release under `racknerd:/opt/rssreader-deployments/<name>-<commit>/`, copied from the previous release:
1. `backup.sh` checks the live container ID, image ID, `.env`, compose file, previous override hash and free disk space. Only then does it tag the old image as `rssreader-namoo-reader:rollback-<name>-<ts>` and run `VACUUM INTO /opt/rssreader-backups/<name>-<commit>-<ts>`, then verify the copy with `quick_check` and `foreign_key_check`.
2. `Dockerfile.overlay` builds `FROM` the current production image and replaces only `lib`, `scripts`, `public`, `server.js`, `package.json` and `README.md`. If `package.json`, the lockfile, `vendor` or the `Dockerfile` changed, do a full image build instead.
3. `rsync -a --exclude data --exclude .env source/ /opt/rssreader/`, then `docker compose -f docker-compose.yml -f <dir>/image.override.json up -d --no-build --force-recreate`.
4. Verify, then write `deployment-receipt.json`.

Keep only the newest database backup: after the new deploy is verified, delete the older backup directories without asking, and report the deletion. Keep the rollback image tags.

## Route map

- Public reading: `/api/sources`, `/api/entries`, `/api/entry/:id`, `/assets`, `/assets.xml`.
- Session and personal workspace: `/api/auth/*`, `/api/me*`.
- Moderation and user governance: `/api/admin/*` plus administrator source routes.
- Site AI management: `/api/admin/ai`, `/api/admin/ai/providers*`, `/api/admin/ai/routing`.
- AI assets: `/api/entry/:id/translation`, `/onepage`, `/chat`; private highlights use `/api/entry/:id/annotations`; versioned translation jobs use `/api/translation-jobs/:jobId`.
- Public read API for agents: `/api/v1/*` (REST), `POST /mcp` (remote MCP), `/developers`, `/openapi.json`, `/skills/namoo-reader/SKILL.md`. Both API surfaces ignore the session cookie and accept only personal tokens, managed through `/api/me/api-tokens`. See `docs/adr/0003-public-read-api.md`.
- Agent discovery and snapshots: `/llms.txt`, `/robots.txt`, `/.well-known/ai-catalog.json`, `/mcp/server-card`, Markdown mirrors `/index.md`, `/articles/<locator>.md`, `/periodicals/<cadence>/<key>.md`. Shell pages embed `lib/agent-snapshot.js` output at `<!-- agent-snapshot -->` in `public/index.html`; snapshots read only the anonymous `/api/v1` projection or public directory data. See `docs/adr/0004-agent-ready-site.md`.

## Documentation map

- `README.md` — user onboarding, configuration, deployment, common API, and current operating boundaries.
- `docs/superpowers/specs/` — approved architecture and product decisions.
- `docs/superpowers/plans/` — implementation baselines and completed rollout plans.
- `ops/README.md` — boundary between current Docker production and dated upstream history.
- `tasks/lessons.md` — recurring project-specific failure patterns; add only after an actual correction.

## Agent skills

### Issue tracker

Issues and PRDs are tracked in GitHub Issues for `nardinmarcus/rssreader`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the canonical labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout rooted at `CONTEXT.md`, with ADRs under `docs/adr/`. See `docs/agents/domain.md`.
