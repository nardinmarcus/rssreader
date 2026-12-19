# Agent-ready site: server-rendered snapshots, Markdown mirrors and discovery files

Namoo Reader follows [AgentReady](https://agentready.org) v2.0.1 (`agentready-org/standard`, November 2026). Before this change every public page was an empty single-page-app shell, so an agent that fetches HTML without running JavaScript found no articles, translations or digests. That breaks `AR-READ-01` (MUST), the requirement the studies tie most directly to agent failure.

## Status

accepted

## Considered Options

1. **Full server-side rendering of the reader UI** — one source of markup, but it rewrites `public/app.js` and the reader shell.
2. **A separate prerendered page per route** — simple for agents, but two URLs for one page and a second canonical to maintain.
3. **One snapshot of the page's answer inside the existing shell** (chosen) — `lib/agent-snapshot.js` renders a page model as `<main id="agent-snapshot">` before `#app`, and the same model as Markdown.

## Decision

- Every shell route (`/`, `/articles/*`, `/periodicals*`, `/assets*`, `/contributors*`, `/me`) goes through `sendShell` in `server.js`. The snapshot replaces `<!-- agent-snapshot -->` in `public/index.html`.
- Snapshots read only what anonymous callers already get: the `/api/v1` projection for home, articles and periodicals, and the existing structured data for directories and contributors. Article snapshots show the summary, the public Chinese translation and the published Onepage, never the original full text. The token boundary of ADR 0003 holds.
- The head script adds `html.js`. Inline CSS then hides the snapshot when JavaScript runs and hides `#app` when it does not. The hiding is done by a stylesheet rule, not `hidden` or inline `display:none`, because readability-style extractors drop those. The visible app and the snapshot show the same content, so this is not cloaking.
- Markdown mirrors exist for home (`/index.md`), articles (`<canonical>.md`) and periodical issues (`<issue>.md`). The same URLs answer `Accept: text/markdown` with `Vary: Accept`. Each page advertises its mirror with `<link rel="alternate" type="text/markdown">` and a `Link` header.
- Discovery: `/llms.txt` uses the llmstxt.org link-list shape. `/robots.txt` is one `User-agent: *` group. `/.well-known/ai-catalog.json` (AI Catalog 1.0) lists the MCP server card, OpenAPI, Skill, llms.txt and the docs. `/mcp/server-card` follows SEP-2127 and the v1 server-card schema. Every page links llms.txt, OpenAPI (`rel="service-desc"`) and the catalog in its head and its `Link` header.
- Status codes: a periodical issue or contributor that does not exist now returns 404 while still rendering the shell.
- A snapshot that fails to build is logged and skipped. It never fails the page.
- Developer docs tag code blocks with a language and state pricing ("free") next to the rate limits.

## Consequences

- Homepage HTML grows by the snapshot (about 30 entries). The service worker still precaches `/` as the offline shell, and the snapshot stays hidden there.
- `SECTION_ITEM_LIMIT` (30) caps list sections. Articles carry their full public translation.
- Not done: WebMCP (`AR-ACT-07`) waits for a stable `document.modelContext` API. OAuth metadata (`AR-ACT-01` delegated access) stays out of scope per ADR 0003.
