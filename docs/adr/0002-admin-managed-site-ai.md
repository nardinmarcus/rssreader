# Site AI: administrator-managed providers and per-task model routing

Server-funded AI is no longer configured only through environment variables. Administrators manage providers, API keys, a default model, and optional per-task models in the "站点 AI" dashboard tab; the configuration is stored in SQLite. This replaces the earlier rule that server-funded AI uses server environment configuration only.

## Status

accepted

## Considered Options

1. **Environment only** — previous behaviour. Switching provider or model required editing `.env` and restarting, and DeepSeek had a privileged branch pinned to one model.
2. **Routing in SQLite, keys in the environment** — the admin UI picks among providers whose keys are named in `.env`. Safest for secrets, but adding a provider still needs a deploy.
3. **Providers, encrypted keys, and routing in SQLite** (chosen) — everything is managed in the admin UI; keys are encrypted at rest under a master secret from the environment.
4. **Plaintext keys in SQLite** — zero setup, but every database copy and backup would carry usable credentials.

## Decision

- `site_ai_providers` holds id, name, protocol (`openai_compatible` or `anthropic_compatible`), base URL, model list, enabled flag, and the API key as AES-256-GCM ciphertext. The cipher key is derived from `AI_SECRETS_KEY` with HKDF, and the provider id is bound as additional authenticated data so ciphertext cannot be moved between rows.
- `site_ai_routes` holds one `default` route and optional routes for `title`, `translation`, `onepage`, `chat`, and `periodical`. (A former `rewrite` route may remain in older databases; it is ignored.) A task without its own route follows the default.
- `getConfig` resolves in this order: an explicit browser-owned key (BYOK, unchanged); the managed provider recorded on a queued job; the managed route for the task; the `DEEPSEEK_*` / `AI_*` environment.
- Managed providers are not restricted to one DeepSeek model or origin. The official-origin and `deepseek-v4-flash` restrictions still apply to the environment fallback and to BYOK profiles identified as DeepSeek.
- A provider cannot be deleted or disabled while a route points at it.

## Consequences

- Upgrading changes nothing until an administrator sets a default model; clearing the default returns to the environment.
- `AI_SECRETS_KEY` is a new deployment prerequisite for saving keys. Without it the admin UI can read state but refuses to save a key. Rotating or losing it makes stored keys undecryptable; providers then report an unusable key and must be re-entered.
- Keys are write-only through the API: responses carry only a four-character hint. Keys must not appear in logs, job rows, or snapshots.
- Base URLs are validated as public HTTPS on save and again on every use.
- Versioned translation jobs record provider id and model. Jobs already queued keep their recorded model; if that provider is later removed and the environment has no matching provider, the job fails as unconfigured. New jobs under a different model produce a different generation hash and therefore a new translation version.
- Amendment 2026-11-30: model IDs are no longer typed. Saving or refreshing a provider makes the server fetch its `/models` list into `available_models_json` with `models_fetched_at`; enabled models must come from that list (a model that later vanishes may stay enabled until its task is moved), routes must use an enabled model that is still listed, and a provider whose list is empty or unreachable cannot be saved. Provider requests refuse redirects, resolve the host once, reject private or reserved addresses, and connect only to the validated address, so neither a redirect nor DNS rebinding can reach the internal network.
- Task tuning (`temperature`, token budgets) is still defined per generation function. Consolidating it, merging the browser preset list with a server catalog, and splitting `lib/deepseek.js` remain open.
