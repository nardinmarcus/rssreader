# Public read API: versioned projection, personal tokens, hand-written MCP

Namoo Reader now exposes a read-only API for agents and other programs through three entry points that share one projection: REST under `/api/v1`, a remote MCP endpoint at `POST /mcp`, and an Agent Skill served from `/skills/namoo-reader/SKILL.md`. Design details are in `docs/superpowers/specs/2026-12-14-public-api-mcp-skill-design.md`.

## Status

accepted

## Considered Options

1. **Document the existing `/api/*` as public** — no new code, but those responses change with the session cookie, carry internal fields, can return 500,000-character bodies, and would freeze the browser contract.
2. **A separate versioned projection (`lib/public-api.js`)** (chosen) — fixed fields, no session, shared by REST and MCP.
3. **MCP through `@modelcontextprotocol/sdk`** — upstream-maintained protocol handling, but version 1.32.2 adds about 17 runtime dependencies (including express 5 next to the existing express 4, hono, jose and ajv) and turns a code-only deploy into a full image build.
4. **A hand-written stateless MCP subset** (chosen) — `initialize`, `ping`, `tools/list`, `tools/call`, JSON responses only, no SSE and no session id.
5. **OAuth for personal data** — needed by web connectors such as Claude.ai and ChatGPT, but requires running an authorization server. Rejected for now; those clients get the public tools only.

## Decision

- `/api/v1` and `/mcp` never read the session cookie. Identity comes only from `Authorization: Bearer nmr_…`. A present but invalid token is a 401, not a silent downgrade to anonymous.
- Personal API tokens live in `api_tokens` (SHA-256 hash, display prefix, optional expiry, revocation, `last_used_at` written at most once a minute). Any signed-in user may hold up to 10 active tokens. Tokens resolve only for active accounts and never authenticate the cookie-based `/api/*` routes, so an administrator's token carries no admin rights. Tokens are managed through cookie-authenticated `/api/me/api-tokens` routes protected by the existing cross-site check.
- Anonymous callers get public content: entries and search, sources, periodicals, Chinese translation text, published Onepages. A token adds original plain text (100,000 characters, 1000 reads per account per day), translation source paragraphs, and the owner's stars, history, highlights and AI assets including unpublished Onepages.
- The projection performs no network fetch, AI call or write other than the token `last_used_at`.
- `/mcp` is exempt from the cross-site POST check. It has no cookie authority and no write capability, so a cross-site request gains nothing. Origin is not validated for the same reason; the DNS-rebinding guidance in the MCP specification targets servers that trust their network position.
- In-memory rate limits: 60 requests per minute per IP anonymously across REST and MCP (20 of them searches), 120 per minute per account with a token.

## Consequences

- The browser keeps its private `/api/*` contract and may change it freely; `/api/v1` field changes need a new version.
- The token gate on original text is a contract boundary, not secrecy: registration is open and the website's own `/api/entry/:id` still serves article bodies to anonymous browsers. Its value is attribution, revocation and a per-account quota.
- MCP protocol revisions must be tracked by hand. The supported list is `2025-11-25`, `2025-06-18`, `2025-03-26`; acceptance is checked with the official SDK client. If a mainstream client cannot use the subset, switching to the SDK changes only `lib/mcp-endpoint.js`.
- Rate-limit counters, including the daily full-text quota, reset on restart and are per process, which matches the single-container topology.
- One additive table and one index; rolling back to an image without this feature leaves them unused.
