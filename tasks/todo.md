# Consolidate the reader UI states and interactions

## Plan

- [x] Add focused regressions for new-user defaults, four reader modes, dialog safety, direct keyboard navigation, responsive state, and toast semantics.
- [x] Make original content the guest/new-user default while preserving every existing saved user preference and public deep-link contract.
- [x] Replace conditional reader-mode navigation with four stable accessible tabs and remove the permanently hidden duplicate signal rail.
- [x] Make dialogs and keyboard article navigation deterministic without document-level Enter confirmation or artificial input delays.
- [x] Separate persisted AI-panel preference from viewport-derived collapse behavior and repair the 981-1180px cascade.
- [x] Simplify non-functional motion, improve live feedback semantics, and refresh exact frontend asset fingerprints.
- [x] Run focused/full tests, syntax checks, audit, diff checks, and isolated browser geometry/keyboard verification.

## Verification contract

1. Defaults -> verify: guests and newly created users open original content, while an existing saved rewrite preference remains unchanged.
2. Navigation -> verify: four reader tabs remain stable, deep links retain exact asset IDs, and switching modes clears stale asset focus without generating content.
3. Interaction -> verify: Escape/cancel/confirm are explicit, document-level Enter cannot confirm a destructive action, and rapid article shortcuts do not drop input.
4. Responsive state -> verify: viewport-derived collapse never overwrites the saved desktop preference; 1440, 1180, 1024, 900, 860, and 390px have no horizontal overflow or clipped primary panel.
5. Accessibility and motion -> verify: tab semantics, focus restoration, toast live-region behavior, reduced motion, and 44px mobile targets work in the rendered UI.
6. Safety -> verify: tests use an isolated `NAMOO_READER_DATA_DIR`; SQLite/runtime caches and unrelated dirty worktree files remain untouched.

## Review

- Defaults: guests and newly created accounts now enter the original article; explicit existing `original` and `rewrite` preferences remain unchanged, including databases with the legacy column default.
- Navigation: the reader exposes four persistent ARIA tabs (`原文 / 创作草稿 / Onepage / 中文翻译`), preserves exact asset/item IDs, fixes My Assets history, and keeps an unavailable Onepage as a read-only empty state.
- Interaction: confirmation uses a native dialog with cancel-first danger focus and focus restoration; reader shortcuts navigate immediately; toast feedback is a persistent polite live region.
- Responsive state: saved panel preferences are distinct from automatic and article-session state. The 1181+, 981-1180, 861-980, and <=860 layouts have explicit ownership; mobile tabs are 44px and the bottom context panel is capped at 38vh.
- Verification: the full suite passes 367/367, related regressions pass, syntax/diff checks pass, and `npm audit --omit=dev` reports zero vulnerabilities. Isolated browser checks at 1440, 1180, 1024, 900, 860, and 390px show no horizontal overflow; tab keyboard routing, rapid article navigation, dialog focus/Escape, dark mode, reduced motion, and zero console errors were verified.
- Safety: browser fixtures used `/tmp/rssreader-ui-019f6edb`; repository and production SQLite, raw snapshots, and runtime caches were untouched during implementation. Existing unrelated dirty files remain outside this change set.
- Publication: `f1dbbd4` was pushed to `origin/main`; production was backed up at `/opt/rssreader-backups/reader-ui-20260717T085421Z`, rebuilt, and force-recreated. Public `/` and `/api/me` return 200, shipped JS/CSS hashes match the commit, SQLite reports `quick_check=ok`, recent logs are clean, and live 1440px/390px browser geometry matches the contract.

---

# Repair duplicate public canonical metadata

## Plan

- [x] Confirm the isolated worktree is clean and pinned to `c26bd1cabd042ba2cb3f2ea8100947ff76a0c27c`.
- [x] Trace every public `renderIndex()` route and prove the duplicate `canonical` / `og:url` root cause on the unmodified implementation.
- [x] Add exact page-semantic regressions for the home page, article page, and every other public page rendered through `renderIndex()`.
- [x] Apply the smallest metadata-only fix without changing ASCII article slug generation or routing.
- [x] Run focused regressions, the full `npm test` suite, JavaScript syntax checks, and diff checks.
- [x] Review the final scope, commit the fix, and record the root cause and verification evidence here.

## Verification contract

1. Uniqueness -> verify: each rendered public HTML document contains exactly one `link[rel="canonical"]` and one `meta[property="og:url"]`.
2. Semantics -> verify: home metadata resolves to `/`, article metadata resolves to its ASCII canonical article path, and every other public `renderIndex()` route resolves to its own public URL.
3. Slug safety -> verify: the `c26bd1c` article URL regressions remain unchanged and passing.
4. Scope -> verify: only metadata rendering, its regression coverage, and this task record enter the commit; no production or VPS state changes.

## Review

- Root cause: `public/index.html` gained a static homepage SEO block after `renderIndex()` already appended `socialMetaTags()`, so every rendered shell retained the static canonical/`og:url` and added a second request-specific pair.
- The regression test failed on the unmodified implementation with the homepage returning two canonical URLs and two `og:url` values, then passed after the fix.
- `renderIndex()` now replaces one marked static social-metadata fallback block in place. Direct static index delivery keeps its homepage metadata, while all dynamic routes have one request-semantic metadata owner.
- The HTTP matrix covers 30 route instances across home, ASCII article and exact asset paths, every asset directory type, query canonicalization, contributor pages, and account-shell aliases. Focused metadata/article/brand regressions pass 20/20.
- The final full suite passes 388/388; all 93 tracked or newly added JavaScript files pass `node --check`; `git diff --check` passes.
- Scope remains metadata-only: no slug generator, article router, browser URL helper, service worker, SQLite data, runtime cache, production configuration, VPS, or deployment state changed.

---

# Add ByteByteGo as a built-in source

## Plan

- [x] Add the agreed ByteByteGo catalog entry after The Batch.
- [x] Preserve the standard RSS ingestion path with no source-specific filtering or refresh override.
- [x] Add focused regressions for endpoint, enablement, limit, label, priority, and initial order.
- [x] Run focused/full tests, syntax checks, and `git diff --check`.

## Verification contract

1. Catalog identity -> verify: stable ID `bytebytego` uses the official site and direct `/feed` endpoint without RSSHub.
2. Product defaults -> verify: the source is an enabled `article` source with `limit: 20`, label `产业`, and `normal` editorial priority.
3. Scheduling and content -> verify: no source-specific refresh policy or item filter is introduced, so the shared two-hour article cadence and original feed content remain in force.
4. Ordering -> verify: ByteByteGo appears immediately after The Batch without replacing persisted administrator preferences.
5. Safety -> verify: tests use no repository or production runtime data, frontend assets remain unchanged, and unrelated dirty files are preserved.

## Review

- Added `bytebytego` immediately after The Batch with the official direct feed, enabled article defaults, `limit: 20`, the `产业` label, and derived `normal` editorial priority. No RSSHub candidate, item filter, or refresh override was added.
- Added the Built-in Source and Custom Source terms to the project glossary without recording an ADR; the source classification and editorial defaults remain easy to reverse through the existing catalog and administrator preferences.
- Production preflight resolved the public Cloudflare addresses and parsed the current 1,027,832-byte feed in 289 ms: 20 items, 20 unique GUIDs, 20 valid dates, and 20 substantial `content:encoded` bodies.
- Verification passes: focused source catalog tests 6/6, full suite 380/380, all server/library/script/browser JavaScript syntax checks, and `git diff --check`.
- The first concurrent full-suite run had one unrelated translation-worker timing failure; that file passed 2/2 alone and the unchanged full command then passed 380/380. Dependency audit reports two pre-existing low-severity findings in `body-parser` and `dompurify`; no unrelated dependency upgrade was made.
- During implementation verification, repository and production SQLite, raw snapshots, caches, frontend assets, and production configuration remained untouched. Existing unrelated worktree edits remained outside the implementation commit.

## Deployment

- Published runtime commit `ebb5614` to `origin/main`; local, tracking, and remote branch SHAs matched before deployment.
- Created `/opt/rssreader-backups/bytebytego-20260722T162611Z` with mode `700`, configuration/runtime files, a mode-`600` SQLite `VACUUM INTO` snapshot, and the previous image tagged as `rssreader-namoo-reader:rollback-bytebytego-20260722T162611Z`. The backup reports `quick_check=ok`, zero foreign-key violations, and 1,893 entries.
- Deployed host and container `lib/sources.js` SHA-256 `6271fa6d1651b36a9e0d01f62f846e1adf7aa09a9d38f503558a30e97bc179fc` in image `sha256:e42a1df264c66082183c9afc63becbd161f3d96b33a9ab1ed2bef2293becd6a5`.
- Triggered a single-source refresh through the live server. SQLite now holds 20 ByteByteGo entries with 20 unique IDs, 20 valid publication dates, substantial bodies, and both enrollment posts preserved; the public entries API returns all 20.
- Production reports source status `ok`, `quick_check=ok`, zero foreign-key violations, zero container restarts, zero recent error lines, and HTTP 200 for internal/public `/` and `/api/me`.
- The versioned catalog places ByteByteGo after The Batch. The live workspace continues honoring its existing SQLite display preferences, so the current rendered predecessor may differ without changing the catalog default.

# Date-less feed mixed-list ordering

## Plan

- [x] Add a focused regression at the `fetcher.getEntries()` seam using an isolated SQLite data directory.
- [x] Preserve upstream publication semantics while exposing first-ingestion time on entry projections.
- [x] Apply the same effective ordering rule before the SQLite limit and in the service-level sort.
- [x] Prove repeat upserts retain first-ingestion time and dated entries keep publication ordering.
- [x] Run focused tests, syntax checks, the full suite, and `git diff --check`.
- [x] Review the committed diff against project standards and this behavior contract, then keep unrelated worktree changes out of the commit.

## Verification contract

1. Missing publication date -> verify: a newly ingested date-less entry can appear ahead of an older dated entry in the mixed list while `publishedTs` remains `0`.
2. Stable ingestion identity -> verify: re-upserting the same entry does not change its `createdAt` or make it newly ordered again.
3. Dated-source compatibility -> verify: entries with real upstream dates remain ordered by `publishedTs`.
4. Scope safety -> verify: only the ordering implementation, its regression test, and this task ledger enter the commit.

## Review

- Focused ordering/API regressions pass 34/34; the full suite passes 370/370.
- Server, library, script, browser, and regression-test syntax checks pass; `git diff --check` and the changed-file whitespace check are clean; `npm audit --omit=dev` reports zero vulnerabilities.
- Standards review: 0 findings; no documented-rule violations or baseline code smells.
- Spec review: 0 findings; no missing requirements, incorrect behavior, or scope creep.

# Extract the public Namoo Reader design system

## Plan

- [x] Fix the public production scope, locale, theme, authentication state, representative pages, and viewport matrix.
- [x] Capture stabilized screenshots, computed-style evidence, one primary-control state, and one responsive-navigation state under `.design-extract/`.
- [x] Summarize and normalize repeated rendered values before naming semantic tokens.
- [x] Write schema-compliant `DESIGN.md` without changing existing product behavior or runtime data.
- [x] Validate the document and visually cross-check the primary surface/CTA, typography hierarchy, and signature workspace layout.
- [x] Convert `DESIGN.md` from an extraction report into a current, repository-facing design system for long-term maintenance.

## Verification contract

1. Scope -> verify: the manifest records exact production URLs, access time, locale, light theme, unauthenticated state, viewports, states, and collection limitations.
2. Evidence -> verify: every exact frontmatter token is traceable to computed styles, readable CSS rules, DOM geometry, or repeated normalized evidence.
3. Document -> verify: `validate_design_md.py` reports no errors and every token reference resolves.
4. Visual fidelity -> verify: the primary action/surface, type hierarchy, and responsive three-pane workspace rules match the captured screenshots.
5. Safety -> verify: SQLite, raw snapshots, caches, production configuration, and unrelated dirty worktree files remain untouched.

## Review

- Scope: analyzed the unauthenticated light-theme public application across feed-list, article/rewrite reader, and public-asset states at 390x844, 1024x768, and 1440x900. The SPA asset state shares the root URL; protected workspace/admin states remain explicit gaps.
- Evidence: retained 10 PNG captures, 10 schema-v2 computed-style evidence files, a manifest, responsive CSSOM rules, and a cross-capture summary under ignored `.design-extract/`.
- Output: added `DESIGN.md` with the required eight frontmatter namespaces and eleven canonical prose sections. Exact frontmatter values come from stable CSS variables, computed styles, or repeated geometry; interpretation and recommendations remain in prose.
- Cross-check: the canvas/primary action matches the home and article captures; the 24px heading and 16.5px/1.93 reader body match the article capture; the 263px/340px desktop structure and 64px/326px mobile structure match rendered geometry.
- Known runtime finding: the 1024px viewport renders a 1072px-wide document because the `max-width: 1100px` grid still retains the agent column. The document records this as a current gap, not a design target.
- Verification: `validate_design_md.py` passes, Ruby parses the YAML with the exact required top-level key order, all evidence JSON files report collector schema v2, all screenshots have PNG signatures, the 10-entry manifest validates, and `git diff --check` passes.
- Safety: no application code, SQLite, raw source snapshots, caches, environment files, or production state changed. Existing unrelated worktree edits were preserved.
- Handoff cleanup: removed capture provenance, temporary page measurements, collection limits, missing-state inventory, and runtime bug notes from `DESIGN.md`; aligned the retained system with the current light/dark theme variables, reader settings, responsive modes, focus treatment, reduced-motion behavior, and Onepage surface in source.

---

# Repair invalid optional Onepage frameworks

## Plan

- [x] Trace the generated `framework.steps` value through provider retry and OnepageV1 validation.
- [x] Add a regression test that reproduces a one-step optional framework across the repair request.
- [x] Give the repair request an explicit `2-5 steps or framework=null` recovery rule without weakening validation.
- [x] Sweep sibling Onepage list constraints and run focused/full verification.
- [x] Commit and push the isolated Onepage fix without including unrelated worktree changes.
- [x] Back up production state, deploy the exact runtime file, and verify the live service.

## Verification contract

1. Reproduction -> verify: an isolated provider returning a one-step framework twice fails with the reported `framework.steps must contain 2-5 items` error.
2. Repair -> verify: the second provider request explicitly instructs `2-5` steps or `framework=null`, and a compliant retry succeeds.
3. Contract -> verify: `lib/onepage-contract.js` continues rejecting one-step frameworks; no model content is silently fabricated or accepted.
4. Scope -> verify: SQLite and runtime caches are untouched, and unrelated worktree changes remain unchanged.

## Review

- Root cause: article-dependent model output sometimes represented a single idea as a one-step `framework`; the validator correctly rejected it, while the only repair request repeated the generic structure instead of telling the model to remove the optional framework.
- The repair request now says that `framework` must contain 2-5 complete steps or be `null`. The OnepageV1 validator remains unchanged and still rejects one-step frameworks.
- The regression test first returns a one-step framework and only repairs it after the second request contains the explicit fallback rule; it failed with the reported error before the implementation and passes afterward.
- Sibling sweep: required `keyPoints`, `evidence`, `implications`, and `questions` counts remain aligned between the system prompt and validator; aggregate-length failures retain their existing concrete 900-character repair budget. No second optional list structure exists.
- Verification passes: Onepage suite 21/21, full suite 347/347, server/library/script/browser JavaScript syntax checks, and `git diff --check`.
- Implementation scope: no SQLite, raw snapshot, runtime cache, frontend asset, production configuration, or unrelated worktree file was changed. Deployment synchronized only `lib/deepseek.js`; `.env` and the data volume remained unchanged.

## Production rollout

- Commit `84ddca3` contains only `lib/deepseek.js`, its generation regression test, and this task record; it is published on `origin/main`.
- Preserved the previous runtime file, mode-600 `.env`, build configuration, and a 432,594,944-byte consistent SQLite snapshot at `/opt/rssreader-backups/onepage-framework-20260717T033545Z`; the backup database reports `quick_check=ok`, zero foreign-key violations, and 1,347 entries.
- Retained the previous image as `rssreader-namoo-reader:rollback-onepage-framework-20260717T033545Z`, then deployed image `sha256:0647093a2d291cc8b45d8f1974d6ab9e26503d46c6b23d9d05c487d97f538f74`.
- Host and container `lib/deepseek.js` both match committed SHA-256 `747e47a44ca52b6335685ce59297b1973d74983982163e12177caa09e5b84de6`; the container is running with zero restarts, internal/public `/` and `/api/me` return 200, live SQLite remains healthy, and recent error lines are zero.
- A non-persisting real DeepSeek canary returned a valid 169-character Onepage with 3 key points, 2 evidence items, 1 implication, 1 question, and `framework=null`.

---

# Reduce initial page latency and refresh-time stalls

## Plan

- [x] Add failing public-seam regression tests for startup polling, disabled Persona assets, anonymous entry-list caching, cache invalidation, and timing visibility.
- [x] Render the first SQLite-backed list immediately; while a background refresh is running, poll only source status and reload entries once after completion.
- [x] Stop shipping the disabled Persona widget CSS and JavaScript from the application shell.
- [x] Add a rebuildable anonymous `/api/entries` projection cache with bounded TTL and explicit invalidation after entry mutations or worker refresh completion.
- [x] Expose `/api/entries` application time through `Server-Timing` without changing the response contract.
- [x] Run focused/full tests, syntax checks, asset fingerprint checks, local HTTP measurements, and a real browser network/render verification.

## Verification contract

1. Startup polling -> verify: cached entries render after the initial request; a running refresh causes status-only polls and at most one later entries reload.
2. Asset delivery -> verify: the HTML shell no longer requests disabled Persona CSS or JavaScript, while shipped asset fingerprints still match file contents.
3. Entry-list cache -> verify: identical public requests reuse a rebuildable projection; authenticated requests reuse that projection and overlay fresh viewer-specific stats.
4. Invalidation -> verify: refresh completion and list-visible mutations clear the projection before the next anonymous request.
5. Observability -> verify: `/api/entries` emits a valid `Server-Timing` duration for both cache misses and hits.
6. Scope -> verify: SQLite remains authoritative; no runtime cache is used as durable truth, and no production configuration or deployment is changed.

## Review

- Startup now renders the first SQLite-backed list before waiting for a background refresh. Refresh polling calls only `/api/sources`, then performs one list reload after the worker is fully complete.
- The disabled Persona CSS and JavaScript were removed from the shell. A real isolated browser loaded one `/api/entries?limit=100` request, no Persona assets, and reported no browser errors; the application asset fingerprint matches the shipped JavaScript.
- `/api/entries` now keeps at most 128 serialized public projections for five minutes, keyed by normalized source/category/query/limit values. Logged-in requests reuse the public projection and overlay fresh viewer stats; list-visible writes and completed workers invalidate both list and asset projections while SQLite remains authoritative.
- Background title scans omit article bodies, asset summaries, and stats; automatic rewrite scans retain content but omit list-only metadata. Refresh completion now reloads the disk projection only once instead of twice.
- The invalid-limit-first regression exposed and fixed a cache-key collision that could temporarily replace the default list with an empty projection. The new fetcher contract test also proves that disabled projection fields are actually absent, not merely requested as flags.
- Verification passes: focused performance/background suite 14/14, full suite 347/347, all JavaScript syntax checks, `git diff --check`, immutable asset identity, and `npm audit --omit=dev` with zero vulnerabilities.
- Isolated HTTP measurement for `/api/entries?limit=100`: cold miss `27.7 ms` application / `31.2 ms` total; five warm hits `2.0-2.7 ms` total. Structural compact-read-model/index work, lazy article-asset hydration, and production HTTP/2 changes remain intentionally deferred to a separate rollout.

---

# Search and enabled-first ordering for managed sources

## Plan

- [x] Add a focused regression suite for source search composition and enabled/priority/order sorting.
- [x] Add an accessible keyword search field to the existing source filter row and combine it with every current filter.
- [x] Sort managed sources by enabled state, editorial priority, then persisted display order without changing SQLite preference semantics.
- [x] Refresh frontend asset fingerprints and run focused/full tests, syntax checks, diff checks, and a rendered desktop/mobile verification.

## Verification contract

1. Search -> verify: partial, case-insensitive text matches source name, description/note, or labels and composes with existing filters.
2. Ordering -> verify: all enabled sources precede disabled sources; enabled sources are grouped high, normal, then low priority; ties retain persisted display order.
3. Interaction -> verify: changing priority or enabled state immediately re-renders in the correct group, while manual order remains the tie-breaker.
4. Layout -> verify: the search control aligns with the filter row on desktop and wraps without horizontal overflow on mobile.
5. Scope -> verify: SQLite remains authoritative for enabled, priority, and display order; no persistence or API contract changes are introduced.

## Review

- Added an accessible `type="search"` control that performs trimmed, case-insensitive substring matching across source name, note/description, and labels; it composes with the existing label, priority, enabled-state, and fetch-state filters while re-rendering only the list so input focus is preserved.
- Managed sources now render enabled before disabled. Enabled sources are ordered high, normal, then low priority; persisted `displayOrder` remains the tie-breaker, and disabled sources retain their persisted order. No SQLite schema, stored preference, or API contract changed.
- Regression proof: the focused source-management/preferences/performance suite passes 15/15 and the full suite passes 341/341. Server, library, script, browser, and test syntax checks pass; asset fingerprints match the shipped files and `git diff --check` is clean.
- Rendered proof: local authenticated desktop and 390px mobile views have no horizontal overflow; search focus is retained while typing. Production Chrome shows 77 rows with all 54 enabled rows before the 23 disabled rows, enabled priorities are monotonic, `Anthropic` returns two matches, and combining it with the `研究` label returns only `Anthropic Research`. Browser errors: 0.
- Production proof: deployed image `sha256:eb6f31780b7d598607f7687f81f559961a147f65095a6211dfe02556437d87eb`; `/`, `/api/me`, exact public asset hashes, SQLite `quick_check`, foreign-key checks, recent logs, restart count, and authenticated UI behavior are healthy.
- Safety: backup `/opt/rssreader-backups/source-manage-search-20260715T170913Z` contains the previous frontend assets, environment file, and a consistent SQLite snapshot; rollback image `rssreader-namoo-reader:rollback-source-manage-search-20260715T170913Z` is retained.

---

# Sidebar drag ordering regression

## Plan

- [x] Reproduce the drag path in an isolated authenticated browser and separate same-category from cross-category behavior.
- [x] Trace the production asset and introducing commit to a specific root cause.
- [x] Add regression coverage for global ordering in the “全部” source view.
- [x] Preserve category-scoped ordering in the article, news, and podcast views.
- [x] Run focused tests, the full suite, syntax checks, and an authenticated browser drag/reload check.

## Verification contract

1. All-sources ordering -> verify: dragging across a category boundary emits an authenticated move request, changes the visible order, and survives reload.
2. Category ordering -> verify: dragging inside a type tab still skips sources from other categories.
3. Asset delivery -> verify: `public/index.html` references the SHA-256 prefix of the changed `public/app.js`.

## Review

- Root cause: the July 15 sidebar redesign made the mixed-type “全部” list the default while the drag target guard and move API still rejected every cross-category target, so a valid-looking vertical drop could end before any request was sent.
- The browser now sends an explicit `all` or `category` ordering scope. Global ordering swaps across category boundaries; article, news, and podcast views retain their existing category-only behavior and backward-compatible API default.
- Regression proof: the two focused tests failed before the implementation, the focused suite passes 27/27, and the full suite passes 342/342. JavaScript syntax checks, `git diff --check`, the static asset hash check, and `npm audit --omit=dev` all pass.
- Authenticated browser proof: a cross-category drop in “全部” emitted two adjacent move requests, changed the DOM order, and survived reload; a scoped news drop completed `dragstart -> dragover -> drop -> dragend`, emitted one move request, and kept every visible row in the news category.
- Production proof: image `sha256:64baa31fbdb5826e1c8f9857a14b9aafdf198d9b57b6f3c9f46412a8c6f8b990` serves `app.js?v=6446705f9709`; public `/` and `/api/me` return 200, the live script hash matches, SQLite reports `quick_check=ok`, the container-side global/category smoke test passes, and recent error lines are zero.
- Safety: backup `/opt/rssreader-backups/sidebar-drag-20260716T044451Z` contains the previous runtime files and a consistent SQLite snapshot; rollback image `rssreader-namoo-reader:rollback-sidebar-drag-20260716T044451Z` is retained.

# Recover complete Lilian Weng article bodies

## Plan

- [x] Compare the live article page, feed fields, persisted SQLite row, and reader API projection.
- [x] State one root-cause sentence that explains the matching truncated list and reader bodies.
- [x] Add a regression fixture that fails on the current extraction/persistence path.
- [x] Implement the smallest source-safe recovery and sweep every caller with the same shape.
- [x] Run focused and full tests, then repair and verify the affected production row without using caches as truth.

## Verification contract

1. Source completeness -> verify: the recovered body contains late-page sections, not only the first two feed paragraphs.
2. Persistence -> verify: SQLite retains the recovered body across a subsequent feed refresh.
3. Scope -> verify: complete full-content feeds keep their existing bodies and external-fetch safety checks remain unchanged.
4. Runtime -> verify: the real Lilian Weng entry renders the full extracted article, with API, SQLite integrity, and logs healthy.

## Review

- Root cause: Lilian Weng's RSS description is a long excerpt, and the generic content-length thresholds incorrectly treated it as complete original content.
- Change: hydrate every unattempted Lilian Weng feed entry through the existing safe original-page fetcher, then preserve the fetched document and raw snapshot across later feed refreshes.
- Regression proof: the new fixture failed before the fix because the article page was never requested; focused fetcher/recovery tests pass 23/23 and the full suite passes 338/338.
- Production proof: all 10 Lilian Weng entries now have fetched originals with no fetch errors; the reported entry grew from 1,177 to 66,602 HTML characters and contains `Harness Design Patterns`, `Future Challenges`, and `Appendix`.
- Integrity: production SQLite reports `quick_check=ok` and zero foreign-key violations; the container is healthy with zero restarts and no recent application errors.
- Safety: backup `/opt/rssreader-backups/lilian-fulltext-20260715T160023Z` contains the prior fetcher and a consistent SQLite snapshot; rollback image `rssreader-namoo-reader:rollback-lilian-fulltext-20260715T160023Z` is retained.

---

# Consolidate completed branches into main

## Plan

- [x] Refresh remote refs and inventory every local branch, remote branch, worktree, and pull request.
- [x] Classify `codex/add-xiaojun-podcast` as complete and the annotation-selection work as active because its plan and production rollout remain unfinished.
- [x] Install locked dependencies in the clean integration worktree and run the full suite plus syntax and diff checks.
- [x] Fast-forward `main` to the complete Podcast branch and push `origin/main`.
- [x] Preserve the completed branch worktree and refs because they now hold staged work for the still-active annotation task; defer cleanup until that task finishes.
- [x] Record the branch-closeout preference in the memory update queue and verify the published topology and production health.

## Verification contract

1. Scope -> verify: every commit from the completed Podcast branch is reachable from `main`, with no annotation work included.
2. Safety -> verify: the active staged annotation file set and byte hashes remain unchanged throughout consolidation.
3. Quality -> verify: the completed branch passes the full suite, syntax/diff checks, and immutable frontend asset checks before publication.
4. Publication -> verify: local `main` and `origin/main` share the same head and contain `5b68f2f` in their ancestry.
5. Cleanup -> verify: no branch or worktree holding active state is removed; completed refs are deleted only when they become clean and unused.

## Review

- Fast-forwarded `main` from `795ab45` through all 28 completed commits ending at `5b68f2f`, then pushed the exact history to `origin/main`.
- The clean integration worktree initially lacked dependencies and produced `Cannot find module 'express'`; `npm ci` installed 103 locked packages with 0 vulnerabilities, after which syntax checks, `git diff --check`, and the full suite passed (`332/332`).
- The only other task line is the annotation-selection fix at `9b10d74`. Its repository plan remains pending and production still serves Podcast assets `app.js?v=dd9f50565375` and `styles.css?v=d9a6686f7cfa`, so it was correctly retained as active rather than merged prematurely.
- The Podcast worktree contains five staged annotation-integration files. Their status and SHA-256 values were recorded and left unchanged; its local and remote branch refs remain available so the concurrent task can finish safely.
- Added `/Users/dapeng/.codex/memories/extensions/ad_hoc/notes/20260715-220321-merge-completed-branches.md` to remember that every genuinely completed task branch must be verified, merged into `main`, pushed, and cleaned when safe, with sibling branches inspected at closeout.
---

# Restore Command+C for an open annotation selection

## Plan

- [x] Reproduce the live keyboard-copy path and capture the selection, focus, and clipboard state.
- [x] Add a failing regression guard for copying the cached source selection from the annotation popover.
- [x] Route the browser `copy` event to the cached source text only when the popover input has no explicit text selection.
- [x] Verify native input-copy behavior, button-copy behavior, cleanup, and all annotation surfaces.
- [x] Run focused/full tests, refresh the application asset fingerprint, and verify the real interaction in Chrome and production.

## Verification contract

1. Source selection -> verify: after the popover takes focus, `Command+C` copies the highlighted source quote.
2. Input selection -> verify: explicitly selected text inside the annotation textarea still uses the browser's native copy behavior.
3. Scope -> verify: the copy override is active only while an annotation draft is open and never intercepts unrelated page copying.

## Review

- Root cause: focusing the annotation textarea collapses the native DOM Selection. The CSS Custom Highlight added for visual persistence paints the cached Range but does not participate in browser clipboard behavior, so `Command+C` targeted an empty textarea and copied nothing.
- Added a textarea-local `copy` handler that writes the cached source quote only when neither the textarea nor the document has an explicit selection. It leaves native textarea copying, unrelated page copying, the popover, and the highlight lifecycle unchanged.
- The regression suite failed first because the copy bridge did not exist, then passed 5/5. The base branch passes 334/334 tests; the production release branch passes 337/337, with syntax, asset identity, and diff checks also passing.
- Production Chrome copies exact `杀死 AI slop` with the textarea focused, preserves the popover and one highlight Range, and still copies an explicit textarea `ABC` selection natively. The existing copy button continues to copy the source and close the popover. Browser errors: 0.
- Sibling sweep found one shared annotation popover/input serving original, rewrite, and translation surfaces; no second same-shape keyboard-copy path exists.
- Deployed image `sha256:bed8741a10384ced1830c8f7a1d3b474cb28857c24c19edfdd3c934774be62ba`. Production serves `app.js?v=23cc1a3a706c` with an exact file-hash match; `/`, `/api/me`, SQLite `quick_check`, foreign-key checks, logs, and restart count are healthy.
- Backup: `/opt/rssreader-backups/annotation-keyboard-copy-20260715T145720Z`; rollback image: `rssreader-namoo-reader:rollback-annotation-keyboard-copy-20260715T145720Z`.

---

# YouTube Podcast reader completeness and layout

## Root cause

`normalizeItem()` promotes YouTube `media:description` plain text to full article `content`; the browser therefore collapses its newlines and the non-empty body suppresses original-content recovery, while this episode exposes neither subtitles nor automatic captions.

## Plan

- [x] Reproduce the production layout and compare SQLite content with the exact YouTube Atom field.
- [x] Verify whether the selected episode exposes subtitles or automatic captions.
- [x] Add failing regression coverage for a semantic video player, separated show notes, timestamp links, related links, and an explicit transcript boundary.
- [x] Render YouTube Podcast entries as video-first content without weakening HTML sanitization or generic RSS behavior.
- [x] Run focused/full tests and an isolated preview from the official Atom snapshot.
- [x] Back up production, deploy, refresh existing entries, and verify desktop/mobile screenshots plus SQLite/API/log health.

## Verification contract

1. Completeness -> verify: the full episode is playable in the reader even when YouTube provides no transcript.
2. Honesty -> verify: the page labels the text as show notes and states that a transcript is unavailable instead of presenting the description as full prose.
3. Structure -> verify: introduction, timeline, related links, disclaimer, and contact render as separate semantic blocks; timestamp and external links are clickable.
4. Safety -> verify: iframe origin and URL are derived from a validated YouTube video ID, sanitizer coverage remains intact, and non-YouTube feeds are unchanged.
5. Production -> verify: the reported episode renders cleanly at desktop and mobile widths, persists after refresh/restart, and public APIs plus logs remain healthy.

## Review

- Replaced the collapsed YouTube description with a video-first reader: a validated `youtube-nocookie.com` player plus separate introduction, timeline, related-links, disclaimer, and contact sections. The reported episode renders 6 clickable timestamps and 12 links.
- Verified that this episode exposes neither subtitles nor automatic captions. The reader therefore labels the text as show notes, explicitly states the transcript boundary, and presents the playable video as the complete source instead of claiming the description is a transcript.
- Kept the generic sanitizer unchanged. Stored article HTML contains only a validated player placeholder (`stored iframe count = 0`); the browser creates the trusted iframe from the strict 11-character YouTube video ID.
- Focused and complete tests pass (`332/332`), the real YouTube Atom feed produced 10 structured entries in the isolated VPS probe, and production Chrome verification passed at desktop and 390 px mobile widths with no horizontal overflow, console errors, or script exceptions.
- Deployed image `sha256:290cf766f0702b188dcb8dd5c86879cbccd28696972e0d881dc91a975d0066e8`. The targeted refresh updated all 10 `xiaojunpodcast` entries; SQLite `quick_check=ok`, internal/public endpoints return 200, recent error lines are 0, restart count is 0, and the concurrently added 潮流周刊 source remains present.
- Backup: `/opt/rssreader-backups/youtube-podcast-reader-20260715T132513Z`; rollback image: `rssreader-namoo-reader:rollback-youtube-reader-20260715T132513Z`.
- Application rollback (keeps later SQLite data intact):

  ```bash
  ssh myvps 'set -eu; cd /opt/rssreader; b=/opt/rssreader-backups/youtube-podcast-reader-20260715T132513Z; install -m 644 "$b/lib/fetcher.js" lib/fetcher.js; install -m 644 "$b/lib/store.js" lib/store.js; install -m 644 "$b/public/app.js" public/app.js; install -m 644 "$b/public/index.html" public/index.html; install -m 644 "$b/public/styles.css" public/styles.css; docker image tag rssreader-namoo-reader:rollback-youtube-reader-20260715T132513Z rssreader-namoo-reader:latest; docker compose up -d --no-deps --force-recreate --no-build namoo-reader'
  ```

---

# Add Zhang Xiaojun YouTube Podcast source

## Plan

- [x] Bind `@xiaojunpodcast` to its immutable YouTube channel ID and official Atom feed.
- [x] Add the enabled source to the Podcast catalog with a low-frequency refresh policy.
- [x] Add regression coverage for category, official feed identity, labels, and ordering.
- [x] Run a real parser probe plus focused/full tests.
- [x] Back up production, deploy the verified source catalog, refresh the new source, and verify the live API, SQLite rows, public UI, and logs.

## Verification contract

1. Identity -> verify: the handle, channel ID, feed self-link, and feed author all resolve to Zhang Xiaojun Podcast.
2. Parsing -> verify: the application parser returns current videos with title, publication time, YouTube URL, description, and thumbnail.
3. Catalog -> verify: `xiaojunpodcast` is enabled under `podcast`, labeled `社区`, and ordered after the existing enabled Podcast sources.
4. Production -> verify: the live source reports `status=ok`, persisted entries belong to `xiaojunpodcast`, public endpoints remain healthy, and recent error logs are empty.

## Review

- Resolved `@xiaojunpodcast` to immutable channel ID `UC3Sv1JuKpbOx3csUO8FAo5g` and added its official YouTube Atom feed as enabled Podcast source `xiaojunpodcast` with a 12-hour refresh interval.
- Added Media RSS group parsing so nested YouTube descriptions and thumbnails survive normalization. The fixture regression covers title, link, author, publication time, description, content, and image.
- Focused tests passed, the full suite passed 330/330, JavaScript syntax and `git diff --check` passed, and an isolated VPS container fetched 10 real entries with `status=ok` before production was changed.
- Deployed image `sha256:0b5c2bbc9c29ea4ccfaab56ca1f760b361fa4b1be988f83b9f5bb054d6272231`. Host and container hashes match the tested `lib/fetcher.js` and `lib/sources.js`; `.env` and Compose remain byte-identical to their backups.
- Production refresh added 10 entries with 0 failures and no automatic rewrites. All 10 have thumbnails; the minimum summary and content lengths are 320 and 822 characters. Public source, list, detail, root readiness, and `/api/me` return HTTP 200; the source reports `status=ok`; SQLite `quick_check=ok`; recent error lines are 0; restart count is 0.
- Backup: `/opt/rssreader-backups/xiaojun-podcast-20260715T124113Z`; rollback image: `rssreader-namoo-reader:rollback-xiaojun-podcast-20260715T124113Z`.
- Application rollback (keeps the 10 inert SQLite rows so no later production data is overwritten):

  ```bash
  ssh myvps 'set -eu; cd /opt/rssreader; b=/opt/rssreader-backups/xiaojun-podcast-20260715T124113Z; install -m 644 "$b/fetcher.js" lib/fetcher.js; install -m 644 "$b/sources.js" lib/sources.js; docker image tag rssreader-namoo-reader:rollback-xiaojun-podcast-20260715T124113Z rssreader-namoo-reader:latest; docker compose up -d --no-deps --force-recreate --no-build namoo-reader'
  ```
---

# Onepage share link compatibility regression

## Plan

- [x] Trace the shared URL from `shareOnepage()` through the canonical article locator and reproduce the live percent-encoded path.
- [x] Verify an ASCII-only article alias preserves the exact Onepage version and redirects to the canonical public page.
- [x] Add a regression test that executes the real share-URL helper with a Chinese article title.
- [x] Use the ASCII compatibility URL only for Onepage sharing and copy fallback; keep canonical URLs unchanged elsewhere.
- [x] Refresh the application asset fingerprint and run focused/full/runtime verification.

## Verification contract

1. Linkifier compatibility -> verify: the shared URL contains only ASCII and has no percent-encoded Chinese slug.
2. Version identity -> verify: the shared URL still contains the immutable Onepage ID and resolves to the same canonical page.
3. Scope -> verify: article canonical URLs and all non-Onepage navigation remain unchanged.

## Review

- Root cause: `shareOnepage()` passed the canonical article URL, whose Chinese slug begins with percent-encoded bytes immediately after `/articles/`. All five live Onepage URLs had that shape, matching the receiver's exact link break point at the first `%`.
- Added `readerAssetShareUrl()` so Onepage native sharing and copy fallback use the existing ASCII alias `/articles/article--<short-id>/onepage/<onepage-id>`. The server redirects that alias to the unchanged canonical page, preserving the immutable Onepage ID.
- Regression guard executes the real browser helper against a Chinese title and fails unless the resulting URL is the exact ASCII alias with no `%` characters.
- Focused Onepage and asset-identity tests pass 11/11; the full suite passes 328/328; JavaScript syntax and `git diff --check` pass.
- Production browser proof captured the real `navigator.share` object and clipboard fallback. Both contained the complete ASCII URL; opening it reached the same canonical Onepage and browser errors were empty.
- Sibling sweep found one `navigator.share` call, now fixed. Existing `readerAssetUrl()` callers remain canonical navigation or explicit link-copy surfaces for other asset types and were left unchanged to avoid broadening this Onepage regression fix.
- Deployed image `sha256:ea333f97615849012177c7c1134fbcb127f037f8397bf890a9ea0a203438a44f`. Host, container, and public `app.js` match hash `ba1953239c6b`; internal/public probes return 200, SQLite reports `quick_check=ok`, recent error logs contain 0 matching lines, and the container has 0 restarts.
- Backup: `/opt/rssreader-backups/onepage-share-link-20260715T104058Z`; rollback image: `rssreader-namoo-reader:rollback-onepage-share-link-20260715T104058Z`.

---

# Preserve selected-text highlight while annotation popover is open

## Plan

- [x] Reproduce the live selection lifecycle and identify why the source highlight disappears.
- [x] Add a regression guard for a focus-independent draft highlight and its cleanup lifecycle.
- [x] Keep the selected source range visibly highlighted while the annotation popover owns focus.
- [x] Verify cleanup on dismiss, submit, navigation, and unsupported-browser fallback behavior.
- [x] Run focused/full tests, syntax and diff checks, then verify the rendered interaction in Chrome.

## Verification contract

1. Open state -> verify: after the annotation textarea receives focus, the popover is visible and the source text still has a dedicated rendered highlight.
2. Cleanup -> verify: dismissing, copying, sending, submitting, changing article, or closing the reader removes the draft highlight.
3. Compatibility -> verify: browsers without the CSS Custom Highlight API keep the native selection by skipping automatic focus.

## Review

- Root cause: `showAnnotationPopover()` automatically focused its textarea after caching only the selected string. Chrome then collapsed the document Selection; the `selectionchange` guard deliberately kept the focused popover open, producing the exact “popover visible, source highlight missing” state.
- The draft now clones its live Range into the CSS Custom Highlight registry before autofocus. `hideAnnotationPopover()` removes that highlight, and entry changes, reader close/reload, copy, send-to-AI, submit, Escape, and outside clicks all share that cleanup path. Unsupported browsers skip autofocus so their native selection remains visible.
- The new three-test regression suite proves registration, cleanup, fallback, cloned-Range wiring, and visible styling. The full base branch passes 332/332 tests; the production release branch, including the podcast work, passes 335/335. JavaScript syntax, asset hashes, and `git diff --check` pass.
- Local and production Chrome both show the annotation textarea focused while the native Selection is collapsed and one independent highlight Range remains. On the live screenshot article, `杀死 AI slop` keeps its blue-gray background while typing; Escape removes the popover and highlight. Browser errors: 0.
- Sibling sweep: the one shared selection/popover implementation serves original, rewrite, and translation surfaces. No second autofocus-driven annotation path exists, and all direct draft resets were routed through the shared cleanup.
- Deployed image `sha256:d2051b08128f0a59ca6d4e2f1e9426f2537b8d997f23b1abd376627a578956f3`. Public `/` and `/api/me` return 200, the public app/style hashes match the release files, SQLite reports `quick_check=ok` with zero foreign-key violations, recent error lines are 0, and the container is running with zero restarts.
- Backup: `/opt/rssreader-backups/annotation-selection-20260715T141539Z`; rollback image: `rssreader-namoo-reader:rollback-annotation-selection-20260715T141539Z`.

---

# Reader-submitted RSS classification diagnosis

## Plan

- [x] Record the screenshot symptoms and define the distinction between a submitted article and a subscribable feed.
- [x] Trace the homepage submission request through approval, fetching, persistence, and source projection.
- [x] Verify `https://weekly.tw93.fun/rss.xml` as a real feed and inspect its current production rows.
- [x] State the root cause, product impact, and the smallest safe behavior change without modifying application code.

## Verification contract

1. Submission routing -> verify: identify the exact branch that chooses `user-submitted` or creates a standalone source.
2. Feed identity -> verify: confirm the submitted URL's content type, feed metadata, and contained items from the origin response.
3. Production state -> verify: distinguish the moderation request, submitted entry, and actual subscription-source records in SQLite.
4. Scope -> verify: this turn remains diagnostic only; no business behavior is changed before the root cause is established.

## Fix plan

- [x] RED: approving a valid RSS/Atom submission creates or reuses a custom source, imports its items, and does not publish the feed URL as a `user-submitted` entry.
- [x] GREEN: classify only after administrator approval, preserving the zero-network pending queue and the existing HTML article path.
- [x] Make repeated or previously archived Feed recommendations idempotent without creating duplicate active sources.
- [x] Run focused and full tests, syntax checks, diff checks, and the same-shape submission-entry sweep.
- [x] Back up production, deploy the verified files, migrate the existing 潮流周刊 row, and verify the live source plus imported issues.

## Review

- Root cause: approved URLs always enter `submitLink()`, which accepts XML but runs the HTML article extractor and hardcodes `sourceId: user-submitted`; no RSS/Atom classification exists on the submission path.
- The origin is a valid RSS 2.0 feed (`application/xml`) with 12 items. Production instead contains one approved request, one `user_submissions` row, and one `entries` row under `user-submitted`; it contains zero `weekly.tw93.fun/posts/*` entries.
- The isolated production-code reproduction returns the same fallback entry: title `潮流周刊`, the RSS URL, and no feed items. The focused approval test passes and explicitly locks the current behavior to publishing one entry.
- A safe fix should preserve pre-approval quarantine, detect Feed content only after administrator approval, and route valid RSS/Atom into custom-source creation and refresh while retaining the existing article path for HTML.
- Implemented approval-time RSS/Atom classification with a single fetched response, built-in/custom-source reuse, archived-source restoration, same-process concurrent approval coalescing, and a 30-entry custom-source limit.
- Focused tests and the complete suite pass (`329/329`); syntax, diff, call-site, frontend cache-key, malformed XML, and production-drift checks also pass.
- Production backup: `/opt/rssreader-backups/reader-feed-20260715T130959Z`; rollback image: `rssreader-namoo-reader:rollback-reader-feed-20260715T130959Z`.
- Production now runs image `sha256:8bbc90f6fc044a4ab9989c4ddaf99034e92d503d3e47b5ca566ab5d81e226e7b`. The existing source ID was restored as `潮流周刊`, enabled at the original order, and refreshed with all 12 current issues (273 through 262).
- The mistaken `user-submitted` entry was soft-deleted, the approved request now points to the source, its related document/rewrite/stats/snapshot/state/submission history remains intact, and `PRAGMA quick_check` is `ok`.
- A post-deploy refresh through the public `refresh-hint` API completed with worker code 0 and retained 12 visible issues; the old entry returns 404 and the feed URL no longer appears under `读者提交`.

---

# Onepage sharing entry

## Plan

- [x] Trace the generated Onepage from private preview through publication and its stable public route.
- [x] Add a published-only share action that opens the native share sheet when available and copies the canonical link otherwise.
- [x] Keep private previews unshareable, keep content copy separate, and add focused regression coverage.
- [x] Run focused/full tests, syntax checks, asset hash verification, `git diff --check`, and local desktop/mobile browser checks.

## Verification contract

1. Privacy -> verify: a private Onepage still offers explicit publication but no public share action.
2. Sharing -> verify: a published Onepage exposes one clear share action with a stable versioned Onepage URL.
3. Fallback -> verify: browsers without Web Share copy the same public URL instead.
4. Scope -> verify: generation, persistence, publication, and other reader assets remain unchanged.

## Review

- Root cause: the Onepage integration extended the dormant generic link-copy helper but exposed only content copy and publication in the Onepage panel, so the stable public route had no discoverable in-panel share action.
- Published Onepages now show “分享”; supported browsers receive title, preview text, and the immutable version URL through Web Share, while unsupported browsers copy that same URL. Private previews still show only the explicit “发布” action.
- The focused Onepage and asset-hash suite passes 25/25; the full suite passes 327/327; JavaScript syntax and `git diff --check` pass.
- Isolated browser checks covered private/public visibility, native share, copy-link fallback, silent share cancellation, and a 390x844 viewport with no action overflow or page-level horizontal overflow.
- Sibling sweep: translation and rewrite retain their existing content-copy controls and link-copy surfaces in article summaries, My Space, and contributor pages. They were not changed because this task is the Onepage publication gap; no Onepage public surface remains without a stable link-copy path.
- Deployed production image `sha256:bf6936aab767e99665332c494dc2f35f7ac9e04fe7d60d4c7e9324539097291d`. Host, container, and public `app.js` hashes match; internal/public probes return 200, SQLite reports `quick_check=ok`, and recent error logs contain 0 matching lines.
- Backup: `/opt/rssreader-backups/onepage-share-20260715T093630Z`; rollback image: `rssreader-namoo-reader:rollback-onepage-share-20260715T093630Z`.

---

# Onepage 1200-character generation regression

## Plan

- [x] Reproduce an otherwise valid model payload that exceeds the aggregate 1200-character contract.
- [x] Add a regression proving the repair request receives a concrete compact-output budget and succeeds.
- [x] Align the initial Onepage prompt with the aggregate budget without weakening validation or provenance checks.
- [x] Run focused Onepage tests, the full suite, syntax checks, and `git diff --check`.

## Verification contract

1. Contract -> verify: direct `OnepageV1` normalization still rejects payload text above 1200 characters.
2. Generation -> verify: an oversized first provider response is repaired into a valid result instead of surfacing the 422 error.
3. Safety -> verify: unknown segment IDs, markup, URLs, and invalid structure still fail closed.

## Review

- Root cause: valid per-field maxima and maximum item counts could add up to 4,624 characters, while the provider received only a general 1,200-character request before the aggregate validator rejected the result.
- Kept the hard 1,200-character contract and added a 900-character generation target, minimum default item counts, field budgets, and an aggregate-length-aware repair instruction.
- The regression failed against the old generic retry and passes after the fix. Focused Onepage tests pass 19/19; the full suite passes 311/311; syntax and `git diff --check` pass.
- Deployed only `lib/deepseek.js` and `lib/onepage-contract.js` to production image `sha256:a3c947c6fc99...`. Internal/public HTTP return 200, live and backup SQLite both report `quick_check=ok`, and a real non-persisting DeepSeek probe generated a valid 345-character Onepage.
- Production backup: `/opt/rssreader-backups/onepage-length-20260715T123000Z`; rollback image: `rssreader-namoo-reader:rollback-onepage-length-20260715T123000Z`.

---

# Folo-inspired subscription-type navigation

## Plan

- [x] Add regression coverage for type-only sidebar navigation and contextual list actions.
- [x] Replace the duplicated all/unread/hot sidebar block with all/article/news/podcast type navigation.
- [x] Separate latest/hot ordering from the unread-only filter and keep both scoped to the selected type/source.
- [x] Move refresh, unread-only, and mark-read controls into the list header with explicit scope-aware labels.
- [x] Verify focused/full tests, syntax and diff checks, then compare desktop and compact browser captures with the Folo reference.

## Verification contract

1. Navigation semantics -> verify: the left primary row contains only subscription types; selecting a type filters both sources and entries without duplicating list modes.
2. Context preservation -> verify: latest/hot and unread-only never clear the selected type or source.
3. Scoped actions -> verify: refresh and mark-read labels name the current scope, and mark-read affects only visible entries.
4. Responsive behavior -> verify: the 264px sidebar and 64px compact rail remain usable without clipping or horizontal overflow.
5. Visual fidelity -> verify: the rendered hierarchy follows the selected Folo reference while retaining Namoo Reader tokens and `design-qa.md` ends with `final result: passed`.

## Review

- Replaced the duplicated reading-mode card with `全部 / 文章 / 资讯 / 播客`; counts now use an explicit `源` suffix and the selected type controls both the source list and entry query.
- Split list state into `listSort` and `unreadOnly`. Browser proof shows `资讯 -> 热门 -> 仅未读 -> 刷新` retains the `资讯` scope and each independent pressed state.
- The list header now shows the current scope and visible count, with scope-aware refresh, unread-only, and mark-read actions; search and `最新 / 热门` ordering occupy a separate row.
- Browser checks pass at 1440×900, 900×800, and 390×844. Expanded/collapsed widths are 264px/64px, no control overlaps, horizontal overflow is zero, and the current asset version has no console errors.
- Focused UI/performance tests pass 16/16; the full suite passes 312/312; JavaScript syntax, content hashes, and `git diff --check` pass. The Folo comparison and accessibility review are recorded in `design-qa.md` with `final result: passed`.

## Production deployment

- [x] Confirm `/opt/rssreader`, current container/image, public readiness, and remote file hashes before mutation.
- [x] Create a mode-safe backup of the five synchronized files, Compose/env configuration, and a verified SQLite snapshot.
- [x] Sync only the four runtime assets plus the Lucide generator source, rebuild, and recreate `namoo-reader`.
- [x] Verify live/backup SQLite integrity, container health/logs, internal and public HTTP, exact file hashes, and HTML asset versions.
- [x] Verify the live Folo-inspired hierarchy and scope-preserving interactions in a real browser, then record rollback evidence.

### Deployment verification contract

1. Scope -> verify: production changes are limited to `public/index.html`, `public/app.js`, `public/styles.css`, `public/lucide-icons.js`, and `scripts/generate-lucide-icons.js`.
2. Durability -> verify: pre-deploy assets, Compose/env, and a consistent SQLite snapshot are recoverable with restrictive permissions.
3. Identity -> verify: the rebuilt container contains byte-identical deployed files and live HTML references the tested content-hash URLs.
4. Runtime -> verify: `/api/me`, internal HTTP, public HTTPS, container health/logs, and SQLite `quick_check` are healthy after recreation.
5. Behavior -> verify: production preserves type -> sort -> unread scope, 264px/64px layouts, zero horizontal overflow, and a clean current-version console.

### Deployment review

- Deployed production image `sha256:2d737f3ce5de587275f847bdf1b22fe2f6600332a1b3f3d1617c5735fdea867d`. The pre-change image remains tagged as `rssreader-namoo-reader:rollback-folo-nav-20260715T053605Z`.
- Preserved the five synchronized sources, Compose/env configuration, and a mode-600, 225,132,544-byte SQLite snapshot at `/opt/rssreader-backups/folo-nav-20260715T053605Z`; the backup root is mode 700 and the snapshot returns `PRAGMA quick_check=ok`.
- The running container is stable with zero restarts. Live SQLite returns `quick_check=ok` and `journal_mode=wal`; internal/public `/` and `/api/me` all return HTTP 200; current logs contain one normal startup and zero error-level lines.
- Container hashes match the tested files exactly: `index.html=82afa1d4c61e`, `app.js=9d2330ebd756`, `styles.css=2858cc1f9070`, `lucide-icons.js=cb5472ff6d82`, and `generate-lucide-icons.js=9b5341cb2967`. The public HTML references the same three immutable asset versions.
- Production browser verification passed at 1456px, 980px, and 390px with 264px/64px sidebar widths, four visible type controls, zero horizontal overflow, and an empty current-version console. `资讯 -> 热门 -> 仅未读` preserved all three states; a full-page reload then atomically returned to `全部 -> 最新 -> 全部文章`, preventing a persisted type label from disagreeing with the query scope.
- Final production captures: `/Users/dapeng/.codex/visualizations/2026/07/15/019f6401-63fb-7300-8fb3-ca1d033e2960/rssreader-folo-production-desktop-final.png` and `/Users/dapeng/.codex/visualizations/2026/07/15/019f6401-63fb-7300-8fb3-ca1d033e2960/rssreader-folo-production-mobile-final.png`.
- Rollback command:

  ```bash
  ssh myvps 'set -eu; cd /opt/rssreader; b=/opt/rssreader-backups/folo-nav-20260715T053605Z; cp -a "$b/public/." public/; cp -a "$b/scripts/generate-lucide-icons.js" scripts/; docker image tag rssreader-namoo-reader:rollback-folo-nav-20260715T053605Z rssreader-namoo-reader:latest; docker compose up -d --no-deps --force-recreate --no-build namoo-reader'
  ```

---

# Sidebar redesign — selected direction 2

## Plan

- [x] Add regression coverage for the selected sidebar hierarchy, theme modes, and explicit 264px/64px states.
- [x] Move link submission into the brand header and split navigation into primary reading filters plus secondary shortcuts.
- [x] Move theme control beside the account area with system/light/dark selection and keyboard-safe menu behavior.
- [x] Remove the 188px half-expanded desktop state while preserving reading, collapsed, and mobile layouts.
- [x] Verify focused/full tests, syntax and diff checks, then compare browser captures with the selected visual target.

## Verification contract

1. Brand integrity -> verify: expanded title is fully visible; compact layouts intentionally hide it instead of clipping it.
2. Navigation hierarchy -> verify: all/unread/hot are primary; favorite/history/contributors are secondary; counts and active states still update.
3. Theme behavior -> verify: system/light/dark persist, system follows OS changes, and the menu supports pointer and keyboard use.
4. Responsive behavior -> verify: desktop uses only 264px expanded or 64px collapsed; reading and mobile layouts remain usable.
5. Visual fidelity -> verify: local browser captures match the selected option 2 and `design-qa.md` ends with `final result: passed`.

## Review

- Reworked the sidebar around the selected direction 2: full 264px brand header, quiet `提交` action, edge collapse control, 3+3 navigation, one-line source tools, and a 64px icon rail.
- Moved theme selection beside the account area and added persistent `浅色 / 深色 / 跟随系统` modes with pointer and complete keyboard behavior.
- Added hierarchy, width, theme, and content-hash regressions. Focused tests pass 16/16; the full suite passes 310/310; JavaScript syntax and `git diff --check` pass.
- Browser verification passes at 1280px, 980px, and 390px: the title is not clipped, expanded/collapsed widths are 264px/64px, horizontal overflow is zero, reading-mode Escape behavior is preserved, and the console is clean.
- Three rounds of visual comparison against the selected target are recorded in `design-qa.md`; the final expanded, theme-menu, and collapsed captures pass with no actionable P0-P2 differences.

## Production deployment

- [x] Confirm the current VPS path, container health, and the four changed runtime assets plus their icon generator source.
- [x] Back up the production assets, Compose configuration, environment file, and SQLite database before mutation.
- [x] Copy only the verified sidebar assets and icon generator, then rebuild/recreate `namoo-reader`.
- [x] Verify SQLite integrity, `/api/me`, public HTTPS, asset hashes, container logs, and rendered sidebar behavior.
- [x] Record the deployed image, backup path, and rollback command.

### Deployment verification contract

1. Scope -> verify: runtime changes are limited to `public/index.html`, `public/app.js`, `public/styles.css`, and `public/lucide-icons.js`; `scripts/generate-lucide-icons.js` is synchronized as their generation source.
2. Durability -> verify: SQLite and `.env` have timestamped pre-deploy backups and the database passes `PRAGMA quick_check` after recreation.
3. Runtime -> verify: the container is healthy, `/api/me` and public HTTPS return 200, and recent logs contain no startup errors.
4. Frontend identity -> verify: production hashes exactly match the locally tested files and HTML references their content-hash versions.
5. Behavior -> verify: the live browser shows 264px expanded, 64px collapsed, an untruncated brand, the bottom theme menu, and no horizontal overflow or console errors.

### Deployment review

- Deployed production image `sha256:e88e578bfc36...`, replacing `sha256:9b1373d11d80...`; the previous image remains tagged as `rssreader-namoo-reader:rollback-sidebar-v2-20260715T033716Z`.
- Preserved the previous assets, build configuration, mode-600 `.env`, and a 213,131,264-byte SQLite snapshot at `/opt/rssreader-backups/sidebar-v2-20260715T033716Z`. The live and backup databases both returned `PRAGMA quick_check=ok`; the backup root is mode 700.
- Container and public `/` plus `/api/me` return HTTP 200. The new container's five deployed-file hashes match the locally tested files exactly, and the live HTML references the three immutable content-hash asset URLs.
- Production browser verification passes at 1456px, 980px, and 390px: 264px expanded, 64px collapsed, full brand title, upward theme menu, visible compact theme control, zero horizontal overflow, and zero console warnings/errors.
- Rollback command:

  ```bash
  ssh myvps 'set -eu; cd /opt/rssreader; b=/opt/rssreader-backups/sidebar-v2-20260715T033716Z; cp -a "$b/public/." public/; cp -a "$b/scripts/generate-lucide-icons.js" scripts/; docker image tag rssreader-namoo-reader:rollback-sidebar-v2-20260715T033716Z rssreader-namoo-reader:latest; docker compose up -d --no-deps --force-recreate --no-build namoo-reader'
  ```

---

# Reader tabs single-row regression

## Plan

- [x] Reproduce the screenshot symptom and trace the active desktop layout rule.
- [x] Add a regression test requiring the three reader tabs to share one equal-width row.
- [x] Fix the stale two-column rule without changing tab behavior or mobile overflow.
- [x] Verify focused/full tests, desktop and 390px browser geometry, then deploy and recheck production.

## Review

- Root cause: the desktop compact-reader rule still declared a two-column grid after the third Onepage tab was added, so CSS correctly laid the controls out as two items plus a second row.
- Updated both reader-tab column declarations to three equal tracks and advanced the stylesheet cache key to `v=161`; no tab behavior, Onepage permissions, or content layout changed.
- The regression test failed against `repeat(2, ...)` before the fix and passes after it. Focused tests pass 5/5; the full suite passes 308/308; `git diff --check` and syntax checks pass.
- Local and production browser geometry both show one row with equal-width controls at 1280px and 390px with no horizontal overflow; the production page has no console/page errors.
- Deployed production image `sha256:9b1373d11d80...`; the exact pre-fix CSS, HTML, and image are preserved at `/opt/rssreader-backups/reader-tabs-20260714T173612Z` and its matching rollback tag.

---

# Brand title truncation fix

---

# Onepage implementation plan

> Implementation, the admin-only production canary, and promotion to all signed-in users are complete. Production uses `ONEPAGE_MODE=all` as of 2026-09-20; anonymous generation remains denied and previews stay private until explicitly published.

## Product scope

- [x] Add only the six approved sources: Claude Blog, LangChain Blog, Every, Thinking Machines Lab, Lilian Weng, and Google Research.
- [x] Add a reader-level `Onepage` workspace; keep translation, creation draft, comments, and chat behavior unchanged.
- [x] Generate Onepage on demand for signed-in users. Do not auto-generate it during feed refresh or background rewrite jobs.
- [x] Save each Onepage as a private preview first; publish it to the public asset directory, contributor page, RSS, sitemap, and canonical article routes only after an explicit publish action.
- [x] Use `onepage` as the only code, route, query, storage, and UI identifier; add a regression scan preventing the superseded name from entering product copy or identifiers.
- [x] Defer Comic completely. This stage adds no Comic schema, route, prompt, provider, image generation, media storage, or image-host integration.

## Recommended first-release contract

### Onepage

- One responsive standalone page, not a claim that all content must fit in one viewport.
- One fixed light editorial template in the first release; no template gallery or style picker.
- Structured sections: title, one-sentence thesis, 3–5 key points, evidence, framework/steps when present, implications/questions, and source footer.
- Maximum target length: 1,200 Chinese characters, excluding source metadata.
- Every factual point carries one or more `article_documents` segment IDs; the renderer exposes “查看原文依据” without copying large source passages.
- The model returns validated JSON only. HTML, CSS, links, source metadata, and escaping are produced deterministically by the renderer.

## Architecture and module seams

### Source of truth

- [x] Read article material from the current SQLite `article_documents` row and its stable segments/resources, not from `cache.json` or ad-hoc HTML extraction.
- [x] Pin every artifact version to `document_id`, `source_hash`, `pipeline_hash`, and `prompt_version`.
- [x] When the current article document changes, mark the old artifact stale; do not silently overwrite it or mutate an existing public URL.

### Deep Onepage module

- [x] Add `lib/onepage.js` with a small external interface:
  - `generateOnepage(entry, options)` returns a cached version or creates a new private version.
  - `getOnepage(entryId, options)` returns one authorized version plus freshness and publication state.
  - `publishOnepage(onepageId, viewer)` performs the explicit private-to-public transition.
- [x] Keep prompt construction, JSON validation, provenance checks, deterministic rendering, caching, and freshness rules behind that interface.
- [x] Reuse the current site-AI/BYOK request configuration path; do not add a new provider abstraction for this text-only stage.

### Additive SQLite model

- [x] Add `entry_onepages` as immutable versions with: `id`, `entry_id`, `document_id`, owner fields, `schema_version`, `source_hash`, `pipeline_hash`, `prompt_version`, `generation_hash`, `title`, `preview_text`, `payload_json`, `visibility`, `published_at`, provider/model metadata, and timestamps.
- [x] Enforce database checks for `visibility IN ('private','public')`, owner consistency, valid JSON payloads at the module interface, and document/entry identity.
- [x] Make generation hashes cache identical non-force requests; force regeneration creates a new immutable version and keeps old public links stable.
- [x] Keep existing translation/rewrite tables intact; this is an additive migration, not a rewrite of the current asset model.

### Routes and public asset integration

- [x] Add authenticated routes:
  - `POST /api/entry/:id/onepage`
  - `GET /api/entry/:id/onepage`
  - `POST /api/onepages/:id/publish`
- [x] Add the stable public route `/articles/<slug>--<short-id>/onepage/<onepage-id>`.
- [x] Extend the existing asset type normalizer, counts, previews, reactions, contributor aggregation, canonical metadata, structured data, RSS, and sitemap behavior for published artifacts only.
- [x] Keep private Onepages out of list projections, public APIs, SEO metadata, RSS, sitemap, contributor pages, and anonymous direct access.

## Phased delivery

### Phase 0 — contracts and exact source scope

- [x] Add the six selected source configurations and an exact allowlist regression test; do not add other candidates from the XiaoHu audit.
- [x] Write the `OnepageV1` JSON contract and validator before adding the model call.
- [x] Add representative article-document fixtures: research paper, product launch, long essay, sparse feed article, and article with images/links.
- [x] Lock the user-facing vocabulary and URL grammar around `Onepage` / `onepage`.

### Phase 1 — Onepage foundation

- [x] Add idempotent SQLite migrations, store queries, immutable version behavior, private/public visibility, and stale-source detection.
- [x] Implement the Onepage module with an injected model function; prove the full lifecycle through a fake model without an external call.
- [x] Add route authorization and a recommended default limit of 20 Onepage generations per user per day.

### Phase 2 — Onepage end to end

- [x] Build the Onepage prompt from article-document segments and resources, requiring segment-level evidence references.
- [x] Reject missing/unknown segment IDs, unsupported sections, excessive text, empty claims, external URLs not present in article resources, and model-generated HTML.
- [x] Render the validated payload with a deterministic, responsive light template.
- [x] Add the Onepage reader tab with empty, generating, ready, stale, failed, private, and published states.
- [x] Support copy link, publish, regenerate, and expandable source-evidence excerpts. Defer PNG export until the responsive HTML version is accepted.

### Phase 3 — Onepage public surface and canary

- [x] Add published Onepage items to the asset directory, My Space, contributor pages, reactions, RSS, sitemap, and social metadata.
- [x] Add the local rollout gate `ONEPAGE_MODE=off|admin|all` (default `off`) and verify fixtures, provenance, mobile layout, stale behavior, and restart persistence locally.
- [x] Promote to signed-in users only after the canary passes and production logs show no job, migration, or authorization errors.

### Phase 4 — release candidate and deployment gate

- [x] Run clean install, full tests, syntax checks, migration-twice/idempotency checks, SQLite `quick_check`, dependency audit, Docker build, and `git diff --check`.
- [x] Verify populated SQLite still serves articles and generated artifacts independently of `cache.json`.
- [x] Browser-test desktop and 390px mobile paths, with API regressions covering stale source, retries, private denial, canonical links, restart persistence, and public asset projections.
- [x] Stop after local verification and request separate deployment approval.
- [x] After approval, back up production SQLite and environment, deploy the exact verified image, run an admin canary generation, restart the container, and reverify internal/public health.
- [x] Preserve the previous image and consistent SQLite/environment/application backups as the rollback point. Rollback was not invoked because all deployment gates passed; the database backup remains untouched.

## Verification contract

1. Data authority -> verify: article documents and generated artifacts come from SQLite when runtime cache files are absent.
2. Provenance -> verify: every factual Onepage item resolves only to segment IDs in its pinned article document.
3. Immutability -> verify: regeneration creates a new version while every previously published URL keeps its original content.
4. Privacy -> verify: private previews are inaccessible anonymously and absent from every public projection.
5. Idempotency -> verify: identical non-force requests reuse an existing private version; force regeneration creates one new immutable version.
6. Secret boundary -> verify: model keys never enter responses, logs, SQLite payloads, or Git diffs; browser-owned keys remain browser-owned.
7. Rendering safety -> verify: model output cannot inject HTML, scripts, CSS, arbitrary links, or untrusted image URLs.
8. Product continuity -> verify: translation, creation drafts, comments, chat, source management, moderation, and current public asset URLs are unchanged.
9. Production -> verify: private canary Onepages survive container restart and remain anonymous 404 until explicit publication; explicitly published URLs return 200, SQLite is healthy, and recent logs contain no migration or generation errors.

## Decisions to confirm before implementation

- [x] Confirm the recommended publication rule: private preview first, explicit publish second.
- [x] Confirm the first Onepage template direction: fixed warm-white editorial layout with no theme picker.
- [x] Defer Comic, image generation, image providers, media storage, and image-host integration to a later project stage.

## Review

- Added only the six approved sources through their official endpoints. The 2026-07-14 live parse snapshot found 185 Claude Blog sitemap URLs, 469 LangChain Blog sitemap URLs, 50 Every RSS items, 6 Thinking Machines Lab RSS items, 53 Lilian Weng RSS items, and 100 Google Research RSS items.
- Onepage reads authoritative SQLite article documents, validates every claim against pinned segment IDs, renders escaped responsive HTML, and exposes short expandable source excerpts. Each generated version is immutable, private by default, explicitly publishable, and stale-aware.
- Published Onepages now participate in the existing asset directory, My Space, contributor pages, helpful reactions, RSS, sitemap, canonical article route, and metadata surfaces. Private previews remain absent from every public projection and anonymous direct reads.
- Clean `npm ci` and the final full suite pass 307/307. Syntax checks, `git diff --check`, app asset hashing, scope scans, dependency audit (0 vulnerabilities), migration-twice plus SQLite `quick_check`, Compose validation, and Docker builds pass.
- Real-browser verification covered private generation, explicit publication, stable public URL after restart, asset directory projection, desktop layout, 390px mobile stacking with no horizontal overflow, no images, and no console errors. API regressions cover stale source, anonymous denial, rate limiting, and restart persistence.
- Deployed the admin-only canary to production image `sha256:21d4518024bd...` with `ONEPAGE_MODE=admin`. The six approved sources refreshed 56 entries without source errors; after restart SQLite reports `quick_check=ok`, 0 foreign-key violations, 1 private Onepage, and 0 public Onepages.
- The real DeepSeek canary exposed and fixed two production-only contract boundaries: Onepage now reserves 4,500 output tokens without changing other AI calls, and one contract-invalid response receives one validation-guided retry before failing closed. The final private canary survived restart, contains no images, and remains anonymous 404; it was not published.
- Production desktop and 390px browser checks pass with no horizontal overflow, console errors, or private-Onepage leakage. The rollback package is `/opt/rssreader-backups/onepage-20260714T170142Z`; Comic and every image-generation/media-storage integration remain intentionally absent.

### Signed-in rollout — 2026-09-20

- User authorized promotion from `admin` to `all` after checking the canary and production logs. Preflight found 35 persisted Onepages (15 private, 20 public), with zero Onepage error, SQLite/migration error, or fatal markers in the available last-24-hour container logs (119 lines).
- Added anonymous/member/admin access coverage for `off`, `admin`, and `all`, including generation and publication endpoints. The HTTP lifecycle regression now uses an ordinary member, not an administrator. All 24 Onepage tests pass, including private-to-public publication, restart persistence, and the 20-request daily limit.
- A real browser against an isolated fixture and mock provider verified ordinary-member generation, private rendering, anonymous private-read 404, explicit publication followed by anonymous read 200, and a 390px layout without horizontal overflow. No synthetic users, generated content, or publication actions were added to production.
- Backed up SQLite and configuration at `/opt/rssreader-backups/onepage-all-20260920T152523Z`; the consistent backup passed `quick_check=ok` and zero foreign-key violations. Only `/opt/rssreader/.env` changed (`ONEPAGE_MODE=admin` → `all`). Recreated only `namoo-reader` once, without a build or pull, using the existing image override.
- Production retains source revision `a7f5bf60a0afcfcca9152c7d99f36de0bb7aa2a5` and image `sha256:82e67565df973e6b940a84b01780fb8a5a866221b5acf7cce3092b230db77a36`. Container `898c4f52f31c3adc57dc9cd4d9772b99c714ccfda45e8a44b12a2223a7fee9b1` is running with restart count 0. Onepage rows, user identities/password hashes/roles, and Source preferences match their pre-rollout digests; live SQLite passes `quick_check` and foreign-key checks, with no Onepage/SQLite/fatal log markers after activation.
- Public `/`, `/api/me`, and `/api/sources` return 200. `/api/me` reports `onepageMode=all` and `onepageEnabled=false` for anonymous visitors; anonymous generation remains 401. Production browser checks confirm the new mode, 100 rendered article cards, clean page-error output, and no horizontal overflow at 390px. Authenticated generation/publication was verified only in the isolated fixture, not by mutating a production account.

---

# Task 11 - immutable translation versions and ownership

## Plan

- [x] RED/GREEN: publish immutable translation versions with explicit ownership and promotion policies.
- [x] RED/GREEN: keep the current pointer, legacy projection, user contribution, and optional durable-job fence in one transaction.
- [x] Backfill current translations and user contributions with stable identities, original attribution/timestamps, resumable cursors, dry-run, and verify-only modes.
- [x] Prove idempotency, no-overwrite behavior, ownership isolation, failure resume, and cache independence.

## Review

- The fixed seam is `publishTranslationVersion(version, { promotion, jobFence? })`; `auto`, `never`, `admin`, and `legacy` make pointer policy independent from immutable ownership.
- System publications cannot impersonate users, and user-owned history remains addressable even when policy does not promote it. A failed stale-document promotion or lost job lease rolls back the version, compatibility projection, contribution, pointer, and job transition together.
- The migration preserves legacy contribution IDs, entry/document identity, owner/author, provider/model, translated title/summary/content, and original creation time. Unverifiable legacy hashes use `legacy_unknown`; deterministic identities include entry and document so identical text on different articles cannot collide.
- Focused Task 11 tests pass 18/18. The existing versioned-document store regression passes 8/8; syntax checks and `git diff --check` pass. Dry-run and verify-only make no writes, cursor pagination resumes after the last safe record, and a decoy `cache.json` is ignored.

## Task 15A - versioned pipeline maintenance verification

- [x] RED/GREEN: add a read-only CLI with safe JSON output and fail-closed argument/database handling.
- [x] Verify SQLite integrity, current document/translation ownership, snapshot gzip/hash/size/canonical paths, and orphan raw blobs.
- [x] Report migration counts without returning stored HTML, prompts, paths, or credentials.
- [x] Document rollout modes, the synchronous BYOK boundary, backups, ordered backfills, verification, and rollback.

### Task 15A review

- The first RED proved the CLI did not exist; later REDs covered missing documentation and a valid blob referenced through a non-canonical path.
- `--read-only` never creates a missing database. Initialized empty and healthy databases pass, while integrity, pointer, snapshot, and orphan faults return nonzero with fixed codes and counts only.
- `body_path` must exactly match `raw/sha256/<2>/<2>/<hash>.html.gz`; gzip output is capped at 5 MiB before its SHA-256 and declared size are checked.
- Focused observability tests pass 9/9. Script/test syntax checks and `git diff --check` pass.

---

# Versioned structured translation pipeline

## Plan

- [x] Phase A: establish immutable raw snapshots and versioned article documents behind `shadow` mode.
- [x] Phase B: migrate legacy documents and translations without triggering a global regeneration storm.
- [x] Phase C: add TranslationInputV2, complete long-form chunking, deterministic resource rendering, and durable jobs.
- [x] Phase D: switch API and reader through canary, then complete production rollout with rollback proof.

Detailed plan: `docs/superpowers/plans/2026-07-14-versioned-translation-pipeline.md`

## Verification contract

1. Source fidelity -> verify: raw evidence, normalized documents, resource manifests, and source hashes remain reproducible without reading `cache.json`.
2. Translation completeness -> verify: every translatable segment appears exactly once and no partial long-form result can become current.
3. Version safety -> verify: source changes mark old translations stale; successful versions switch atomically; history and attribution remain addressable.
4. Operational recovery -> verify: jobs survive restart, BYOK secrets never persist, and every rollout mode can return to the old read path without data deletion.

## Task 10 - long-form translation orchestration

- [x] RED/GREEN: partition every segment exactly once in stable order, prefer heading boundaries, and fail explicit document/segment hard limits without truncation.
- [x] RED/GREEN: retry only the invalid chunk once; any second schema failure prevents publication.
- [x] RED/GREEN: render translated text from the immutable document AST and resource manifest with fail-closed completeness and fixed safe attributes.
- [x] Add the smallest DeepSeek V2 adapter while preserving the complete legacy `translateEntry()` path.
- [x] Run focused chunker/pipeline/renderer tests plus the legacy translation regression suite and document the evidence below.

### Task 10 review

- RED first exposed the three missing modules, both absent hard-limit failures, the second-chunk retry gap, and V2 acceptance of a missing provider finish reason.
- GREEN partitions stable segment inputs without slicing, retries only the invalid chunk once, and returns no renderable result after a second schema failure.
- Rendering uses the same ArticleDocument AST and resource manifest, reuses Task 9 title/summary segment identities, escapes every model string, ignores event attributes, fixes external-link/image safety attributes, and rejects missing translations or unsafe resources.
- V2 provider strictness is explicitly gated by `strictStructuredOutput`; tool/refusal payloads and missing finish reasons fail closed only for `translateChunkV2`, while the legacy `translateEntry()` completion behavior remains unchanged.
- Focused Task 10 and legacy translation verification passes 34/34; ArticleDocument plus TranslationInputV2 dependency regressions pass 24/24; the full repository suite passes 188/188; syntax checks and `git diff --check` pass.

## Task 13 - asynchronous API and compatible reads

- [x] RED/GREEN: site-AI canary/all requests enqueue durable user-owned jobs and return `202`, `Location`, the compatible current translation, and stable deduplication.
- [x] RED/GREEN: job status is owner/admin-only and exposes progress plus generic errors without tuning, prompts, secrets, chunks, or provider response bodies.
- [x] RED/GREEN: current and historical immutable versions retain the top-level `translation` shape and render HTML only from their bound document/resources.
- [x] Preserve synchronous BYOK without any durable job or secret persistence; make missing/corrupt V2 state canary-fallback and all-mode fail-closed.
- [x] Associate current reads with an owner's active user job first, otherwise the public article-level system job; expose aggregate pipeline status only to administrators.
- [x] Extract reusable user/system request construction without worker-process side effects.

### Task 13 review

- The API computes one generation identity from document, source, pipeline, owner, provider, model, and the exact V2 tuning; repeated requests by one user reuse a job while different users and system work remain isolated.
- Historical `assetId` reads select `translation_versions` before legacy contributions, bind rendering to that version's document, and report `fresh`, `stale_source`, `stale_pipeline`, or `legacy_unknown` without hiding the last good translation.
- Migrated schema-1 versions remain compatible projections with `renderedHtml: null`; only schema 2 enters the deterministic renderer. A raw-only document change with the same `sourceHash` remains fresh.
- Browser keys stay on the legacy synchronous path; the regression proves zero job rows and no secret bytes in SQLite.
- Canary read/write anomalies emit structured warnings and retain the legacy response; all mode fails closed instead of silently bypassing the versioned contract.
- Focused API, queue, version, status, source, and security verification passes 44/44; the expanded API/source/security matrix passes 25/25. Syntax, diff, and final full-suite evidence follow in the final task review.

## Task 14 - reader progress and fail-closed rendering

- [x] Accept legacy `200` and V2 `202`, poll safe progress, and reload the server-selected current pointer after success.
- [x] Keep the last good translation visible through queued, running, stale, retry, failed, and superseded states.
- [x] Render schema-2 output only from server `renderedHtml`; DOMPurify absence fails closed.
- [x] Fence delayed entry, asset, job, and request responses and cancel polling on reader navigation.
- [x] Version `app.js` by its shipped SHA-256 prefix.

### Task 14 review

- The reader shows completed/total chunk progress, preserves the old translation during work, clears terminal job state after publication, and fetches the new immutable pointer rather than combining model output with the browser's current source DOM.
- V2 content never enters the legacy structure-enrichment path. Resource URLs come from the bound server document, and a missing DOMPurify instance leaves V2 HTML unrendered.
- The shipped script URL uses `ae2152d4f28b`; brand, performance, navigation-race, and original-recovery regressions are covered by the final full suite.

## Task 16 - release-candidate verification

- [x] Run all Node syntax checks, full tests, production dependency audit, whitespace check, and tracked-diff secret scan.
- [x] Re-run both migrations and the verifier against a consistent SQLite backup, never the working database.
- [x] Validate Compose, rebuild the production image, and smoke-test `/api/me`, schema initialization, SQLite, and Worker presence.
- [x] Exercise the full local protocol path with a rich four-chunk fixture and a mock provider at the Worker seam.
- [x] Complete the real-browser acceptance matrix on the public HTTPS canary after deployment.

### Task 16 review

- Full suite: 289/289; audit: 0 production vulnerabilities; syntax, diff whitespace, local `.env` absence, and tracked-diff secret scan all pass.
- A consistent copy of 303 local entries migrated 293 documents, skipped 10 empty entries, verified idempotently, and ended with `quick_check=ok`, zero foreign-key/pointer faults, zero raw orphans, and verifier `ok=true`. The source database was never modified.
- Image `namoo-reader:versioned-translation-rc` (`sha256:646558760153...`) builds successfully. Isolated smoke confirms `/api/me` exposes only `{user, siteAi}`, all five versioned tables exist, SQLite is healthy, the verifier passes, and the Worker script is present.
- Protocol acceptance returned `202`, `Location`, the old translation, and progress `0/4`; after four mock-provider chunks it returned schema 2 `fresh`, cleared the active job, and preserved the exact link, image URL, code, list/quote structure, and table. Localhost browser reload was policy-blocked, so the public HTTPS browser pass remains an explicit release gate.
- Public HTTPS acceptance now passes in both `canary` and `all`: the translated article renders 11 headings, 11 code nodes, 3 tables, 39 links, and 32 images with zero broken images, page errors, or console errors; a missing-translation route also fails safely without browser errors.

## Audit fixes - authoritative current document identity

- [x] RED/GREEN: refresh shadow documents from the post-upsert SQLite entry so a short feed payload cannot replace recovered full content.
- [x] RED/GREEN: include every normalized fetched translation input, including title and summary, in immutable document/source identity.
- [x] Run focused and full verification and record the evidence below.

## Final audit fixes - monotonic publication and durable recovery

- [x] RED/GREEN: prevent a late same-source old-document result from replacing a current-document translation.
- [x] RED/GREEN: let a current-pipeline user version replace a stale-pipeline system pointer.
- [x] RED/GREEN: reopen terminal jobs only when their document/source is current and no version already exists.
- [x] RED/GREEN: reschedule a crashed Worker from persisted active jobs and keep the default lease longer than the provider retry window.
- [x] RED/GREEN: preserve the legacy `content_hash` domain in the V2 compatibility projection.
- [x] Reject persisted jobs from an obsolete pipeline before any provider call.
- [x] Treat `superseded` as a terminal browser state, stop polling it, and reload the authoritative current translation.
- [x] RED/GREEN: separate stable contribution asset IDs from immutable version IDs and resolve each asset head to its latest user version.
- [x] RED/GREEN: dual-write post-backfill legacy/BYOK saves into immutable schema-1 versions without changing the legacy response path.
- [x] Make migration verification compare normalized content, owner, document/source identity, and the contribution asset head before canary cutover.
- [x] Rerun focused, full-suite, syntax, diff, audit, migration, Docker, and isolated-container acceptance checks.
- [x] Complete the public HTTPS browser and production data-path acceptance checks after canary deployment.

### Final audit review

- Same-source automatic promotion is monotonic: an older document can fill a missing or `stale_source` pointer, but cannot replace a pointer already bound to the current semantic source, including after repeated raw-only evidence advances.
- User promotion checks only the current system pointer's source and pipeline. A matching historical system version no longer blocks a current-pipeline user result from replacing a `stale_pipeline` pointer.
- Re-enqueue reopens `failed` or `superseded` generations only for the exact current document/source and only when no immutable version exists; successful chunks survive while unfinished chunks are reset.
- The parent process now recovers abnormal Worker exit from persisted active jobs with bounded backoff. The default 240-second lease covers two 90-second provider attempts plus margin, and obsolete-pipeline jobs stop before a provider call.
- V2 current and user compatibility projections retain the legacy `hash(title + "\\n" + content)` domain so `off` rollback does not invent a source change.
- Stable contribution IDs now resolve through a validated monotonic `translation_version_id` head, while complete immutable IDs remain usable across reads, reactions, annotations, and notifications without truncation.
- Shadow/canary legacy and BYOK saves atomically dual-write schema-1 history; off-mode writes atomically clear stale version pointers without deleting history. Migration reruns compare normalized projections and ownership through a transactional source fence.
- Raw snapshots are bound only to the body from the same fetch observation, Hacker News components remain explicit evidence, unsafe image placeholders cannot hide valid lazy candidates, and stale current documents are detected regardless of provenance.
- Site-AI `force` creates a distinct durable generation while ordinary requests remain deterministic and deduplicated. Legacy replay keeps the current pointer and stable user asset head on the same publication.
- The final pre-canary full suite passes 285/285. Syntax, diff, secret, dependency, consistent-copy migration, verifier, Compose, image build, and isolated-container checks pass; production canary evidence is tracked below.

### Audit fix review

- Added three regressions covering recovered-full-content preservation plus fetched title and summary identity changes; each failed before its minimal implementation and now passes.
- Related content hash, compiler, pipeline, and fetcher tests pass 37/37; `git diff --check` passes.
- The pre-final-audit full run passes 257/257. Independent counterexample review then found terminal retry, monotonic promotion, Worker crash recovery, lease-window, and legacy-hash gaps; the checklist above gates release until each has a regression and the full suite is green again.

## Production canary correction - output-token budget

- [x] Stop expansion and return production from `canary` to `shadow` without deleting failed-job evidence.
- [x] RED/GREEN: derive durable chunk boundaries from the configured provider output-token budget.
- [x] RED/GREEN: preserve code locally instead of asking the provider to echo immutable bytes.
- [x] Bump the pipeline identity so old chunk shapes and failed generations cannot be reused under the new policy.
- [x] Pass focused, full-suite, syntax, diff, secret, and production dependency checks.
- [x] Rebuild, push, redeploy, and repeat the five-entry real-provider canary before enabling `all`.

### Production canary correction review

- The first real-provider canary produced one complete version, three `finish_reason=length` failures, and one repeated schema-invalid code-heavy chunk. The queue, lease, retry, and atomic-publication paths behaved correctly and published no partial result.
- Root cause: production intentionally had `maxTokens=2000`, while the initial chunker used a fixed 12,000-character ceiling. Two failed chunks contained over 5,000 source characters; the schema-invalid chunk also required the model to echo 477 code characters exactly.
- Production was immediately returned to `shadow`; public reads stayed on the legacy path while failed jobs remained available for diagnosis.
- The corrected policy reserves output headroom, accounts for JSON overhead, fails an individually oversized translatable segment before provider execution, and injects code locally. The new prompt/validation identity produces a new `pipelineHash`.
- Focused translation verification passes 71/71; the expanded full suite passes 289/289. Syntax, diff, secret, and production dependency checks pass.
- Corrected image `namoo-reader:versioned-translation-budget-rc` (`sha256:b19d52384162...`) builds successfully; isolated smoke confirms `/api/me` and the new pipeline hash `0043ce0a57d2...`.

### Production rollout review

- Commit `ae888c0` was pushed with an exact remote-ref match. Production runs image `sha256:911742910873...` from the 139-file commit archive with mode `all` and pipeline hash `0043ce0a57d2...`.
- The correction rollback point is `/opt/rssreader-backups/versioned-budget-20260714T145950Z` plus image tag `namoo-reader:rollback-budget-20260714T145950Z`; the pre-feature backup remains at `/opt/rssreader-backups/versioned-20260714T143418Z`.
- The five planned real-provider samples plus one stale-user-pointer remediation sample completed 44/44 durable chunks on the first attempt. A subsequent source-hash invalidation automatically created and completed another 10/10-chunk generation, leaving seven corrected-pipeline jobs and 54/54 chunks succeeded.
- Final immutable-output audit proves 419/419 segment IDs, 34/34 exact code segments, and 130/130 resource occurrences; the rich sample retains 3 tables. The historical user asset remains addressable as schema 1 with explicit `stale_source` while its new system version is current.
- Public `/api/me`, `/`, `/assets.xml`, fresh V2 reads, missing reads, and historical asset reads pass. Final maintenance verification reports 973/973 current documents, `quick_check=ok`, zero foreign-key/pointer/snapshot/blob/orphan faults, and no failures.

---

# Upstream merge assessment

## Plan

- [x] Fetch all configured remote refs without merging or rebasing.
- [x] Compare local `main` with the remote default branch at commit and file level.
- [x] Simulate the merge against the current commit without touching the working tree.
- [x] Run proportionate checks on both branch tips and state whether it is safe to merge.

## Verification contract

1. Remote state -> verify: fetched refs and ahead/behind counts identify every upstream-only commit.
2. Merge mechanics -> verify: an isolated merge simulation reports whether conflicts exist.
3. Behavior -> verify: relevant tests/checks pass against the prospective merged result.
4. Worktree safety -> verify: the pre-existing `tasks/todo.md` change remains present and no merge is performed.

## Review

- `origin/main` is already aligned with local `main`; the actual upstream is the fork parent `joeseesun/qmreader`, which is not configured as a local remote.
- Local `main` has 14 unique commits and upstream `main` has 4 unique commits after common ancestor `93193ab`. The upstream range changes 21 files with 4,874 insertions and 528 deletions.
- The four upstream updates add submission security/content-pipeline hardening, Node 22 character decoding compatibility, pre-fetch submission quarantine/moderation, and fail-closed DeepSeek V4 Flash routing.
- An isolated three-way merge fails with 47 conflict blocks across `README.md`, `lib/fetcher.js`, `lib/store.js`, `public/app.js`, `public/index.html`, `public/styles.css`, and `server.js`. Several automatically merged files also require semantic review.
- Both tips are independently healthy: the current Namoo branch passes 37 tests and upstream passes 67 tests under a clean `npm ci`. No combined-tree claim is possible until conflicts are deliberately resolved.
- Recommendation: integrate the upstream security chain on top of the Namoo architecture rather than accepting upstream files wholesale. Preserve SQLite as source of truth, Namoo branding/configuration, source preferences, original-content recovery, list performance work, and browser-owned custom AI profiles.
- No merge, rebase, branch switch, remote addition, application-code change, or production change was performed.

## Implementation decision

- Use a capability backport from upstream commits `10ba811`, `2db6d4f`, `7ac96a6`, and `95efab9`; do not merge or cherry-pick their complete trees.
- Keep the Namoo branch as the architectural base. SQLite remains the article/source source of truth; `cache.json` remains a rebuildable runtime projection only.
- Keep the single-container boundary. In-memory request rate limits are acceptable for burst control, while durable pending quotas and moderation state live in SQLite.
- Keep one account workspace. Moderation becomes a My Space tab instead of restoring upstream's separate admin page.
- AI routing follows credential ownership: requests without a browser-owned key cannot control provider, endpoint, model, temperature, or token limits; BYOK requests may control their own custom provider settings.
- Implementation and local verification may proceed on a dedicated branch after approval. Push and production deployment require separate gates.

## Implementation plan

### Phase 0 — isolate and baseline

- [x] Configure a read-only `upstream` remote for `joeseesun/qmreader` and pin the reviewed baseline at `95efab9`.
- [x] Create `codex/backport-upstream-security` from the current `main`; preserve and inventory the existing unstaged `tasks/*.md` changes without staging them into application commits.
- [x] Record the current 37-test baseline, Node syntax checks, dependency audit, Docker build, SQLite `quick_check`, API response shapes, and list/detail/browser performance timings.
- [x] Add an upstream-coverage ledger mapping every relevant upstream test and behavior to a local implementation phase so that manual backporting cannot silently omit a cleanly auto-merged change.

### Phase 1 — network and browser security boundary

- [x] Add failing local tests for private/mapped/documentation IP rejection, DNS pinning, redirect revalidation, response byte limits, safe favicon types, declared charset decoding, cross-site write rejection, and baseline security headers.
- [x] Add the required pinned/direct dependencies (`dompurify`, `iconv-lite`, and `undici`) while preserving Namoo package metadata and the Node 26 container image.
- [x] Port the public-network fetch primitives into `lib/fetcher.js`: URL shape validation, public DNS resolution, pinned dispatchers, manual redirect handling, total deadlines, bounded response reads, and Node 22-compatible decoding.
- [x] Port security headers, same-origin write checks, bounded in-memory rate-limit primitives, favicon hardening, and the versioned `/purify.min.js` route into `server.js`.
- [x] Remove `public/purify.min.js` only after the dependency-backed route passes browser and cache-header verification.

### Phase 2 — additive SQLite moderation model

- [x] Add failing store tests for pending requests, per-user/global quotas, review transitions, disabled-user authentication, session revocation, submission soft deletion, and user restoration.
- [x] Add the `submission_requests` table and `users.disabled_at/disabled_by/disabled_reason` columns through the existing additive schema path in `lib/store.js`.
- [x] Port the moderation/query functions while preserving `NAMOO_READER_DATA_DIR`, source preferences, slim entry projections, original-content metadata, and the existing administrator-password bootstrap behavior.
- [x] Make login/session lookups reject disabled users and ensure disabling an account atomically rejects its pending requests, revokes sessions, and soft-deletes its published submissions.
- [x] Run the migration twice against a temporary database and a copy of local SQLite; require idempotency, `quick_check=ok`, unchanged article/source counts, and unchanged existing administrator hashes. Production backup/migration remains a deployment gate.

### Phase 3 — quarantined submission workflow

- [x] Add API tests proving anonymous submission returns 401, authenticated submission returns 202, and no DNS/HTTP request occurs before approval.
- [x] Backport queue/approve/reject behavior into `lib/fetcher.js`; only administrator approval may call the hardened fetch path and persist a public entry.
- [x] Add the admin submission/user endpoints to `server.js`, including explicit confirmation for destructive moderation actions.
- [x] Apply the upstream limits: 6 submissions/hour and 20/day per user, at most 3 pending per user, and at most 500 pending globally; keep durable quotas in SQLite.
- [x] Verify duplicate submission idempotency, approval/rejection transitions, private/redirected URL rejection, failed approvals remaining safely retryable, and disabled-user behavior.

### Phase 4 — fetch, cache, and content-pipeline hardening

- [x] Port bounded refresh concurrency, source-failure persistence, hardened RSS parsing, retry deadlines, and atomic cache-write locking from `lib/fetcher.js` and `lib/background-jobs.js`; keep the local worker's required `fetchOnly` CLI behavior.
- [x] Adapt cache locking to protect only the runtime projection; retain SQLite-backed `getEntries()`, `getEntryById()`, source counts, source preferences, and the content-free list projection.
- [x] Preserve the local TLDR multi-article extractor, metadata-only source hydration, `original_fetched_at` overwrite protection, actual publication-date preference, and 500,000-character detail bound.
- [ ] Port the full upstream structured translation/resource-preservation/hash-invalidation pipeline. This is intentionally deferred; retry, finish-reason, refusal, short-output, and persistence guards are complete.
- [x] Run upstream fetch/translation/background-job tests together with local source-truth, performance, publication-date, and original-content regressions.

### Phase 5 — AI credential ownership and DeepSeek lock

- [x] Add `lib/request-ai-config.js` with one ownership seam: no browser key returns no caller overrides; a browser-owned key may carry caller-owned provider configuration.
- [x] Route model discovery, connection tests, translation, Namoo drafts, chat, and streaming through that seam; background jobs continue to use server environment configuration directly.
- [x] For server-owned DeepSeek and BYOK profiles identified as DeepSeek, allow only the official DeepSeek origin and `deepseek-v4-flash`; reject legacy models and alternate endpoints before any outbound request.
- [x] Preserve BYOK custom OpenAI-compatible providers, including their caller-owned endpoint/model/tuning, subject to the existing public-HTTPS boundary.
- [x] Update the browser's official DeepSeek preset to expose only V4 Flash. Site-AI requests send no `X-AI-*` routing/tuning headers; BYOK profiles continue sending their complete owned configuration.
- [x] Verify that malicious headers cannot redirect a server-funded call, custom BYOK remains caller-owned, no browser key is persisted server-side, and server AI metadata never exposes its secret.

### Phase 6 — My Space moderation UI and brand-safe integration

- [x] Add a `moderation` dashboard tab visible only to administrators, implemented inside the existing My Space workspace.
- [x] Add pending-review, user-submission, disable, restore, and approval/rejection UI using the new APIs; lazy-load the moderation data only when that tab is active.
- [x] Preserve `/me?tab=sources`, source CRUD/archive/priority/drag ordering, `/admin` compatibility, browser history behavior, the original-content recovery state, and mobile account access.
- [x] Port only the moderation-specific CSS. Do not restore upstream's `admin-page`, source-management modal, old sidebar controls, or QMReader layout.
- [x] Audit runtime copy, metadata, package fields, README, icons, domains, analytics defaults, and prompts. Remaining old names are limited to the disabled upstream source, compatibility database filename, and attribution text.

### Phase 7 — combined acceptance

- [x] Run clean `npm ci`, the full combined test suite, `node --check` for server/workers/store/fetcher/AI/frontend, `git diff --check`, and the production dependency audit.
- [x] Build the exact Docker image and validate Compose using a temporary secret-free `.env`; verify the worker script exists inside the image.
- [x] Re-run the SQLite source-of-truth test with an empty cache and a populated database, plus source-preference, administrator-password-restart, list-projection, detail-bound, and TLDR recovery regressions.
- [x] Run the list-projection/performance regression and real-browser moderation path; no full article content returned to list queries and no interaction regression was observed.
- [x] Browser-test registration/login submission, zero-fetch pending quarantine, admin approval, disable/restore, My Space routing, and back/forward navigation; API regressions cover site AI, BYOK, source management, and article recovery.
- [x] Review every one of the 21 upstream-changed files against the coverage ledger; no automatically merged file is accepted without explicit semantic review.

### Phase 8 — review, rollout, and rollback gate

- [x] Present the final diff, test evidence, migration proof, unresolved trade-offs, and proposed commit scope for approval before push or deployment.
- [x] After explicit deployment approval, back up the production SQLite database and environment, record the old image, deploy the verified application payload, and run internal plus public smoke tests.
- [ ] Use a disposable account and harmless public article for a live moderation mutation. Deliberately skipped to avoid leaving synthetic production users/content; the exact flow passed local HTTP and browser E2E tests.
- [x] Re-check SQLite integrity, entry/source counts, public performance, `/api/me`, source management, article detail, and site-AI metadata after container restart. BYOK ownership remains covered by the 91-test suite without transmitting a real user key.
- [x] Prepare a rollback image and consistent database/environment backup. Rollback was not invoked because every post-deploy gate passed.

## Implementation review

- Backported the upstream security/reliability capabilities onto the Namoo branch without a tree merge: quarantined submissions, moderation, public-network hardening, browser security headers, bounded refresh concurrency, projection-safe cache writes, AI credential ownership, and DeepSeek V4 Flash locking.
- Preserved SQLite as the source of truth, the single-container boundary, Namoo branding/prompts, My Space, source management, TLDR recovery, content-free list projections, and browser-owned custom AI providers.
- Clean install and host tests pass 91/91; the same 91 tests pass against the exact production image after injecting only the test directory. Production dependency audit reports zero vulnerabilities.
- Docker image `namoo-reader:upstream-backport` builds successfully, contains the refresh worker, serves `/api/me` with HTTP 200, and creates a database with `PRAGMA quick_check = ok`. Compose validation passes with a temporary secret-free `.env`.
- A copied local SQLite database survives two schema initializations with unchanged entry, source-preference, user, and administrator-hash snapshots; the copy remains `quick_check = ok`.
- Real-browser verification proved pending submission makes zero outbound requests, approval makes exactly one fetch and public entry, disabling removes the entry and revokes access, restoring does not republish it, My Space history works, and the console remains clean.
- Deliberately deferred: the upstream full structured-translation block coverage, HTML resource preservation/sanitization, targeted completion, and stale-hash invalidation pipeline. The independent retry, finish-reason, refusal, short-output, and persistence guards are included and tested.
- Committed and pushed the implementation as `2d15dac`, followed by README route correction `56045f1`, on `origin/codex/backport-upstream-security`.
- Production backup: `/opt/rssreader-backups/upstream-security-20260714T093759Z`; rollback image: `rssreader-namoo-reader:rollback-20260714T093759Z`.
- Deployed the commit-derived application tree to `/opt/rssreader`, rebuilt and recreated `namoo-reader`, and preserved `.env` byte-for-byte.
- Post-deploy proof: `/api/me`, sources, entries, DOMPurify, and homepage return 200; cross-site logout returns 403; anonymous `/api/submit-link` returns 401; SQLite remains 938 entries, 2 users, 1 administrator, and `quick_check=ok`; recent error lines are zero.
- Production browser proof: Namoo branding is fully visible, 100 entry cards render, no old static Purify script loads, and the console has no warning/error entries.

## Proposed reviewable commit boundaries

1. `fix(security): harden public fetch and request boundaries`
2. `feat(moderation): quarantine and review reader submissions`
3. `fix(pipeline): backport fetch and translation reliability`
4. `fix(ai): isolate server-funded routing from BYOK configuration`
5. `feat(ui): add moderation to the Namoo workspace`
6. `test(docs): verify and document the upstream backport`

## Implementation verification contract

1. Data authority -> verify: populated SQLite with an empty cache returns the same entries, counts, preferences, and detail content.
2. Submission safety -> verify: pending submissions perform zero DNS/HTTP work; approval alone can fetch and publish through the hardened network boundary.
3. Account safety -> verify: disabled accounts cannot authenticate, existing sessions are revoked, administrators cannot disable themselves, and restoration is explicit.
4. AI ownership -> verify: server-funded calls ignore every caller routing/tuning header; BYOK custom providers retain only their caller-owned configuration.
5. Product continuity -> verify: Namoo branding, My Space, source management, original-content recovery, draft prompts, and performance remain unchanged except for the approved moderation additions.
6. Release safety -> verify: migration, full tests, Docker/browser checks, production backup, live smoke tests, and rollback evidence all pass before completion.

---

# Recent 24-hour article volume diagnosis

## Plan

- [x] Establish the exact production query semantics: distinguish ingestion time from upstream publication time and list/UI limits.
- [x] Count production entries created in the last 24 hours, grouped by source, and compare their upstream publication dates.
- [x] Inspect each enabled source's persisted refresh state, recent worker logs, and scheduler policy for failures or skipped runs.
- [x] Trace the list API and client-side filters to determine whether the observed 20–30 items are a presentation limit rather than missing data.
- [x] State one evidence-backed explanation, with a source-by-source exception list and no code/data changes.

## Verification contract

1. Database -> verify: the live SQLite query returns the exact 24-hour count and per-source breakdown.
2. Fetch health -> verify: source refresh timestamps/statuses and service logs identify failed, stale, or normally quiet sources.
3. UI -> verify: API parameters and visible filters explain the observed list size and source mix.
4. Conclusion -> verify: one cause accounts for every reported symptom; deviations are explicitly enumerated.

## Review

- Root cause: there is no cross-source refresh outage. The public list orders entries by upstream `published_ts`, and in the verified 24-hour window Hacker News supplied 38 of the 52 upstream-recent entries. Its high-frequency 5-minute policy and inherently high publishing volume dominate 45 enabled sources that are mostly weekly/monthly blogs and newsletters.
- Production SQLite is the source of truth: from 2026-07-12T18:09:52Z to 2026-07-13T18:09:52Z, 108 rows were newly ingested but only 52 had an upstream publication timestamp in that window. The 56-row difference is normal delayed/backfill ingestion: Hugging Face Papers 14, GitHub Trending 11 (no source publication time), Dan Koe 10, plus older items from several sources.
- Current-public list verification: `/api/entries?limit=100` returns 100 items, 81 from Hacker News. It is not a 20–30 item client cap; the client starts at 100 and can load up to 400. The user-facing perception is driven by sort order and the 52 truly recent upstream publications.
- Fetch health: all 45 enabled sources report `ok` with no current error; SQLite `quick_check` returns `ok`. The production container restarted three hours before the check with startup full refresh intentionally disabled, but freshness sweeps continued and persisted HN rows through 2026-07-13T17:34:54Z. The current logs contain no refresh failures, though successful per-source refreshes are not logged in enough detail for long-term operational auditing.
- No application code or production data was changed. A future product decision, not a bug fix, would be to cap/down-rank Hacker News in the mixed feed or introduce a curated/all-source view; that changes editorial behavior and requires approval.

---

# Missing article content diagnosis

## Plan

- [x] Reproduce the exact TLDR AI article from production and inspect its persisted content, summary, link, and source metadata.
- [x] Compare the upstream RSS item with the original webpage and trace the fetcher normalization/extraction path.
- [x] State one root cause that explains why the list has a title/summary while the reader body is empty.
- [x] Sweep sibling sources and entries for the same data shape, then recommend the smallest safe fix without changing code in this diagnosis-only turn.

## Verification contract

1. Persisted state -> verify: the exact entry row proves whether content was lost before or after storage.
2. Upstream boundary -> verify: the RSS item and original page show which layer actually contains the body.
3. Code path -> verify: the responsible fallback/condition is identified in a concrete function.
4. Scope -> verify: count matching empty-content entries and affected sources in production.

## Review

- Root cause: TLDR's successful official RSS item contains only title/link/date/category/creator metadata. `normalizeItem()` therefore persists empty `summary` and `content`, while ordinary source hydration only fetches webpages for Hacker News and Paul Graham. The July 7 reader redesign also removed the visible `#reader-fetch-original` button even though the server endpoint and client handler remain.
- Exact production entry `02fa9b72a841d6756098d4a33307e205` has `summaryLength=0`, `contentLength=0`, and no original-fetch attempt. The original page returns HTTP 200 and about 69 KB of HTML, so this is an ingestion gap rather than detail rendering, response truncation, or cache loss.
- The English line in the list is the untranslated original title shown below `titleZh`, not an RSS summary. With both persisted fields empty, `renderOriginalContent()` correctly reaches its current no-content fallback.
- Production sibling sweep: 26 of 844 visible entries have both content and summary empty: `huggingface-blog` 12, `tldrai` 8, `google-deepmind` 5, and `openai` 1. All 26 have no original-fetch attempt.
- A button-only restoration would still be incomplete: the TLDR page contains 16 valid `<article>` blocks totaling about 6,455 text characters, while the generic extractor sorts candidates and keeps only the largest block (about 710 characters).
- Recommended fix: add a TLDR multi-article extractor, trigger or expose original fetching when detail content is empty, keep failed fetches retryable, and backfill the 26 persisted empty entries. No application code or production data was changed during this diagnosis.

## Implementation plan

- [x] Add a failing regression fixture proving a TLDR issue with multiple article blocks is extracted in full and in order.
- [x] Implement the smallest TLDR-specific extraction path and reuse it from the existing original-content API.
- [x] Add a failing UI regression guard for an empty-body fetch/retry state, then render that state without restoring toolbar clutter.
- [x] Add controlled background hydration for empty feed items and focused coverage that existing longer content remains authoritative.
- [x] Backfill the 26 production rows only after local/full/runtime verification, then verify SQLite, live API, browser UI, and recent logs.

## Implementation review

- Added a TLDR newsletter extractor that keeps every editorial/sponsor article and section heading in page order while choosing the first non-sponsored article for the summary.
- Empty and summary-only reader states now expose `获取正文`, preserve `打开原文`, show upstream errors, and keep failed requests retryable. Per-entry in-flight tracking prevents stale requests from overwriting a newly opened article.
- Automatic hydration is limited to the four confirmed metadata-only sources, one eligible article per source refresh, a 10-second fetch timeout, and a six-hour failure cooldown. Manual retry remains immediately available.
- RSS upserts preserve content marked with `original_fetched_at`, so a later empty feed refresh cannot erase a successful recovery.
- All 35 local tests and syntax/diff checks passed before deployment. Production backup: `/opt/rssreader-backups/original-content-20260713T150106Z`.
- Production recovery reduced empty content+summary rows from 26 to 0: Hugging Face 12, TLDR AI 8, Google DeepMind 5, OpenAI 1. SQLite `quick_check` is `ok`, all recovery errors are empty, public/internal HTTP checks pass, and the exact TLDR article contains Seedance, Fable, and OpenAI sections.
- A real browser confirmed the new empty-state card and visible fetch button before recovery. The browser automation daemon then stalled during its click wait, so successful extraction was independently verified through the same production POST API, persisted SQLite row, and public detail API rather than treating browser runtime state as authoritative.

---

# Website performance diagnosis and fix

## Plan

- [x] Measure cold and warm timings for the homepage, static assets, source list, entry list, and entry detail paths.
- [x] Trace browser interactions through client rendering, API handlers, SQLite/cache access, and any background work.
- [x] State one evidence-backed root cause that explains the reported symptoms before changing application code.
- [x] Apply the smallest root-cause fix and add a focused regression/performance guard.
- [x] Run the sibling-pattern sweep, full tests, and real browser/runtime verification with before/after timings.

## Verification contract

1. Baseline segmentation -> verify: cold/warm TTFB and total time identify which layer owns the delay.
2. Source and entry interactions -> verify: clicking a source and opening an entry have measured request and render timings tied to exact code paths.
3. Fix -> verify: the same probes are materially faster without changing returned content or interaction behavior.
4. Regression safety -> verify: focused guard, full test suite, syntax checks, and `git diff --check` pass.
5. Runtime -> verify: the real production/browser path is responsive and recent service logs remain clean.

## Review

- Root cause: the single Node process synchronously selected full article bodies for every list request, then discarded them at the API boundary. The production database contained about 9 million content characters in the 400-item list, including one 4-million-character article, so that read plus repeated title/asset queries blocked unrelated requests on the same event loop. Client startup also serialized/repeated wide requests, rendered 400 cards, and started source refresh work before showing the selected source.
- Replaced list reads with an explicit content-free SQLite projection, batched title/asset lookups, removed public-route asset N+1 queries, bounded detail responses at 500,000 characters without changing stored content, and kept SQLite as the source of truth. Public derived projections use a short TTL only as a rebuildable optimization.
- Parallelized the initial client requests, removed the duplicate reload, started article detail first, moved source refresh hints after the visible list response, and changed the homepage to 100 entries with a 100-at-a-time button up to the previous 400-entry ceiling. Low-priority lazy images no longer compete with API requests.
- Production before: the all-entry endpoint took roughly 0.87-1.88 seconds internally and 1.68-2.67 seconds publicly; a source containing the oversized article took 2.44-3.21 seconds, and a heavy public asset request could hold `/api/me` for about 6 seconds.
- Production after: the final real-browser run loaded 100 homepage entries in 0.60 seconds, selected the OpenAI source in 0.24 seconds, and returned article detail in 0.42 seconds. The source refresh hint began only after the 0.24-second list response. The list DOM fell from about 7,191 nodes to 2,950 while the load-more control restored access to 400 entries.
- Added `test/performance-regression.test.js`; all 32 tests, syntax checks, `git diff --check`, SQLite `quick_check`, live HTTPS, container health, and production browser interactions pass. Production backup: `/opt/rssreader-backups/performance-20260713T135009Z`.

---

# Consolidate Git branches into main

## Plan

- [x] Fetch and inspect local/remote branch topology and working-tree state.
- [x] Preserve uncommitted changes, fast-forward `main` to the feature branch, and publish `main`.
- [x] Remove fully merged redundant branches and restore the working tree.

## Verification contract

1. Mainline -> verify: local and `origin/main` both point to commit `69b2cd0`.
2. Cleanup -> verify: no non-main local or remote branches remain.
3. Worktree -> verify: the pre-existing uncommitted file set is restored unchanged.

## Review

- Fast-forwarded `main` from `7aee8bd` to `69b2cd0` and pushed it to `origin/main`.
- Deleted the merged local `codex/unify-site-ai`, `list`, and `ls` branches, plus the merged remote `origin/codex/unify-site-ai` branch.
- Restored the nine pre-existing uncommitted files through a temporary stash; the restored status exactly matched the pre-merge snapshot.

---

## Plan

- [x] Trace the rendered brand row and identify the exact width constraint causing the ellipsis.
- [x] Give the expanded desktop sidebar enough width for the full brand and both controls.
- [x] Add a regression guard and verify the rendered desktop and collapsed layouts.

## Verification contract

1. Expanded desktop sidebar -> verify: `Namoo Reader` renders in full beside both header controls.
2. Collapsed sidebar -> verify: the existing icon-only layout remains unchanged.
3. Regression -> verify: the automated brand/layout check and full test suite pass.

## Review

- Root cause: the desktop sidebar remained 232px after the brand grew to `Namoo Reader`, leaving only 79px for the title and triggering the existing ellipsis fallback.
- Increased the expanded desktop sidebar token to 264px in the default, 1101-1380px, and explicitly expanded reading layouts; the 64px collapsed layout remains unchanged.
- Added a layout regression guard and passed all 30 automated tests, JavaScript syntax validation, and `git diff --check`.
- Browser verification at 1200px and 1440px reports `clientWidth=104`, `scrollWidth=104`, with both header controls visible; collapsed mode remains 64px and hides the title and theme control.
- Deployed the exact CSS change to production. The public page returns HTTP 200 and repeats the same full-title browser measurements. Backup: `/opt/rssreader-backups/brand-title-20260712T142318Z`.

---

# QMReader production deployment

## Umami production tracking configuration

### Plan

- [x] Confirm the production container and current masked Umami environment state.
- [x] Back up the production environment file and configure the supplied Umami script URL and website ID.
- [x] Recreate the existing application container without changing runtime data.
- [x] Verify live script injection, tracker loading, and a real analytics event write.

### Verification contract

1. Configuration -> verify: the running container exposes the expected Umami script URL and website ID without printing unrelated secrets.
2. Public HTML -> verify: `https://rss.namooca.com` contains the injected tracker and restricts it to `rss.namooca.com`.
3. Event ingestion -> verify: a real browser pageview reaches the Umami collection endpoint and appears in website statistics.

### Review

- Configured `UMAMI_SRC=https://umami.namooca.com/script.js` and website ID `b97bb0f8-cef7-40f3-bf2d-899ff9bde8d2` in `/opt/rssreader/.env`; pre-change backup: `/opt/rssreader-backups/umami-config-20260712T041312Z`.
- Force-recreated the existing `namoo-reader` container while preserving `/opt/rssreader/data:/app/data` and the `unless-stopped` restart policy.
- Public HTML contains the exact tracker tag plus `data-domains="rss.namooca.com"`; the tracker script and browser CORS request return HTTP 200.
- Verified a real browser pageview end to end. Umami returned a session and visit ID, and PostgreSQL stored a `website_event` row for `rss.namooca.com` at `/` on `2026-07-12T04:18:30.034Z`.
- Public homepage, entries API, and sources API remain healthy, and recent container logs contain zero startup-level error lines.

## Goal

Deploy `nardinmarcus/rssreader` as an independent production service on `myvps`, expose it at `https://rss.namooca.com`, preserve runtime data across restarts, and verify the live application and public APIs.

## Plan

- [x] Confirm the target domain is unused and inventory the VPS runtime, ports, DNS, and OpenResty layout.
- [x] Validate the repository locally with dependency install, syntax checks, and an HTTP smoke test.
- [x] Prepare the smallest production configuration without committing secrets or runtime data.
- [x] Deploy the app to an isolated VPS directory and start it on loopback port `3088`.
- [x] Add DNS and HTTPS reverse proxy integration for `rss.namooca.com`.
- [x] Verify container/service health, persistence after restart, live HTTPS, static assets, and public APIs.

## Verification contract

1. Local runtime -> verify: `/`, `/api/sources`, and `/api/entries?limit=1` return usable responses.
2. VPS runtime -> verify: the app is reachable on `127.0.0.1:3088` and remains healthy after restart.
3. Public ingress -> verify: `https://rss.namooca.com` returns HTTP 200 with the expected Namoo Reader assets.
4. Functional smoke -> verify: sources and entries APIs return structured non-empty data; recent logs contain no startup-level errors.

## Review

- Deployed to `myvps:/opt/rssreader` as Docker Compose service `qmreader`, container `qiaomu-qmreader`, bound only to `127.0.0.1:3088`.
- Added Cloudflare DNS `rss.namooca.com -> 23.238.7.202` and integrated the existing 1Panel OpenResty with a renewable Let's Encrypt certificate.
- Fixed the production Docker image by copying `scripts/`; without it, `server.js` could serve HTTP but every background refresh failed because `/app/scripts/refresh-worker.js` was missing.
- Updated transitive `undici` from `7.27.2` to `7.28.0`; production audit now reports zero vulnerabilities.
- Initial refresh completed `40/40` attempts and stored 334 entries. `theresanaiforthat` was disabled after repeatable upstream HTTP 403 responses; all 40 remaining enabled sources are error-free.
- Initialized `admin@namooca.com`, disabled repeated full refresh on container startup, and retained incremental freshness sweeps.
- Forced container recreation preserved the first entry ID, source override, admin session, SQLite data, and the `unless-stopped` restart policy.
- Public HTTP redirects to HTTPS; public HTTPS homepage, assets, sources API, entries API, admin session, and browser-rendered article detail all passed.
- Source changes are intentionally not committed or pushed because the user requested deployment, not the full GitHub publish workflow.

---

# Add Anthropic Research source

## Plan

- [x] Verify that Anthropic Research entries are present in the official sitemap and share the publication-date metadata shape.
- [x] Add the dedicated `/research/` sitemap source with its editorial metadata.
- [x] Add catalog regression coverage and run the full test suite.
- [x] Deploy, refresh the new source, and verify its persisted articles and public API output.

## Verification contract

1. Catalog -> verify: `anthropic-research` is enabled, high priority, and restricted to `/research/`.
2. Ingestion -> verify: the production refresh writes research URLs only.
3. Public API -> verify: the new source exposes non-empty entries with real publication timestamps.

## Review

- Added enabled, high-priority `Anthropic Research` source with the official sitemap and strict `/research/` path boundary.
- Added it to both `官方` and `研究` labels and updated the source-order persistence assertion affected by the new catalog position.
- Passed all 29 automated tests, JavaScript syntax validation, and `git diff --check`.
- Deployed the rebuilt `namoo-reader` container, refreshed 15 articles, and restarted the service to load the updated in-memory cache.
- Production database and public API confirm 15 entries, all URLs under `/research/`, with real publication timestamps from 2024-12-18 through 2026-07-08.

---

# Namoo Reader personalization design

## Plan

- [x] Audit brand, sources, prompts, public assets, analytics, RSSHub, documentation, and deployment naming.
- [x] Confirm product positioning, source behavior, persistent ordering, single-container boundary, and visual direction.
- [x] Present the design in sections and receive user approval.
- [x] Write and self-review the design specification.
- [x] Receive user review of the written specification.
- [x] Produce the detailed implementation plan.
- [x] Receive user approval of the implementation plan.
- [x] Implement, verify, and deploy the approved changes.

## Verification contract

1. Design completeness -> verify: architecture, components, data flow, error handling, migration, testing, and production acceptance are explicit.
2. Scope safety -> verify: no product implementation occurs before the written specification is approved.
3. Commit isolation -> verify: the design commit contains only the approved specification.

## Implementation review

- Personalized 68 retained and new sources with labels, editorial priority, persistent enable state, and category-local sidebar ordering. Production currently has 46 enabled and 22 disabled sources.
- Moved source preferences into SQLite and migrated legacy `state.json` without rewriting it. Article lists and source counts now read from SQLite, so an empty runtime cache cannot hide 530 persisted articles.
- Added authenticated source management APIs and browser-tested the admin label, priority, enabled, and fetch-status filters, plus enable/disable and up/down controls.
- Replaced the writing prompt with the six-part Namoo creation draft, preserved source links, and enforced explicit placeholders for first-hand experience and personal judgment.
- Replaced public branding, metadata, favicon, touch icon, screenshots, Compose naming, documentation, analytics defaults, and admin defaults while preserving the approved light and dark themes.
- Passed 25 automated tests, syntax checks, the Chinese punctuation gate, zero-vulnerability production audit, Docker Compose validation, local browser tests, and a final VPS Docker image build.
- Deployed one `namoo-reader` container at `127.0.0.1:3088`, with HTTPS 200 at `https://rss.namooca.com`, 530 active SQLite articles, stable source preference hash and first-entry ID after restart, and zero recent error log lines.
- Production backup: `/opt/rssreader-backups/namoo-reader-20260711-033134`.
- Configured a browser-scoped DeepSeek profile using `deepseek-v4-flash`; the live `/api/ai/test` flow reported a successful connection. The API Key remains in the trusted browser and is not stored in the server database or repository.
- Completed real-model production acceptance on entry `1936c586ef4a`: generated and persisted a 27-block Chinese translation, a 9-heading Namoo creation draft, and a two-message article conversation. The chat survived a browser reload, the database contained all three asset types, recent AI error logs were empty, and the public homepage remained HTTP 200.

---

# Administrator login recovery

## Plan

- [x] Reproduce the login response and verify the configured production account without exposing credentials.
- [x] Preserve an existing administrator password when the service restarts.
- [x] Add regression coverage for changing the password and restarting the server.
- [x] Deploy the fix, rotate to a one-time recovery password, and verify login plus persistence after restart.
- [x] Record the recovery lesson and live verification evidence.

## Verification contract

1. Authentication baseline -> verify: configured credentials return HTTP 200 and a mismatched password returns the reported HTTP 401 error.
2. Password persistence -> verify: a password changed through `/api/me/password` remains valid after server restart and the bootstrap password remains invalid.
3. Production recovery -> verify: the one-time recovery password logs in over HTTPS, sets a secure session cookie, and still works after a controlled container restart.

## Review

- Root cause: startup admin seeding unconditionally replaced the stored password hash with `ADMIN_PASSWORD`, so a password changed in the web UI could be silently reverted after restart.
- Changed existing-account seeding to preserve the stored password while still maintaining the configured administrator name and role; `ADMIN_PASSWORD` is now bootstrap-only.
- Added an API regression test that changes the administrator password, restarts the server, rejects the bootstrap password, and accepts the changed password.
- Passed the focused regression, all 25 automated tests, syntax checks, and `git diff --check`.
- Deployed the rebuilt image to the existing single `namoo-reader` container. After a second controlled restart, internal and public HTTPS login returned 200, the old bootstrap password returned 401, and the session cookie remained Secure, HttpOnly, and SameSite=Lax.
- Consistent SQLite backup: `/opt/rssreader-backups/login-fix-20260711-124510/qmreader-login-fix-20260711-124510.sqlite`.

---

# Sidebar drag ordering and category visibility

## Plan

- [x] Reproduce the arrow-only ordering, disappearing zero-unread counts, and off-screen categories in production.
- [x] Replace arrow controls with direct drag-and-drop ordering inside the active category.
- [x] Keep article, news, and podcast category selectors visible at the top of the source list.
- [x] Show each source's total stored article count without competing with ordering controls.
- [x] Add a regression guard, deploy to the existing container, and verify the real rendered sidebar.

## Verification contract

1. Ordering -> verify: an administrator can drag a source across multiple positions inside one category and the order survives reload.
2. Counts -> verify: source totals remain visible before, during, and after dragging, including a source with zero unread entries.
3. Categories -> verify: article, news, and podcast selectors are simultaneously visible without scrolling through another category's sources.

## Review

- Root cause: `renderSidebar()` implemented the requested ordering as two arrow buttons, rendered an empty value when unread count reached zero, and stacked 38 article sources before the news and podcast headings.
- Replaced the arrows with whole-row drag ordering and before/after drop indicators. A multi-position drop reuses the existing adjacent-move API until the visible source reaches the requested position, including across disabled sources.
- Added sticky article/news/podcast category tabs. Full-width sidebars show labels and enabled-source counts; collapsed sidebars retain short category selectors.
- Source rows now display the server-provided persisted `entryCount` total with fixed flex sizing, so zero and multi-digit counts remain visible without competing with sorting controls.
- The regression test failed on the arrow implementation and now passes. All 26 automated tests, syntax checks, and `git diff --check` pass.
- Local browser verification moved OpenAI from first to third, preserved the order after reload, exposed all three categories, displayed zero totals, and passed the collapsed-sidebar check.
- Production verification repeated the multi-position drag and reload, then restored the original order. The source-preference hash returned to `2c9934273da0fb527ef7424f3c543afbc370d44496b9386d84c38f3b5413deaa`, recent error logs remained empty, and the public homepage returned HTTP 200.
- Production backup: `/opt/rssreader-backups/sidebar-drag-20260711-172608`.

---

# Administrator email migration

## Plan

- [x] Confirm the live administrator record and deployment configuration without exposing secrets.
- [x] Back up the production SQLite database and environment configuration.
- [x] Migrate the existing administrator email to `nardinmarcus@gmail.com` without changing its user ID or password hash.
- [x] Recreate the container and verify the new account, removed old account, public health, and clean startup logs.

## Verification contract

1. Identity preservation -> verify: the administrator user ID and password hash remain unchanged while only the email and update timestamp change.
2. Configuration consistency -> verify: `ADMIN_EMAIL` and the single live administrator row both resolve to `nardinmarcus@gmail.com` after restart.
3. Production health -> verify: `https://rss.namooca.com` remains HTTP 200 and recent container logs contain no startup-level errors.

## Review

- Migrated the sole production administrator from `admin@namooca.com` to `nardinmarcus@gmail.com` in place, preserving user ID `c005c17b-8e00-47ee-b76e-46ce88ec37de`, role, and password hash.
- Updated `/opt/rssreader/.env` to the same email and force-recreated the existing `namoo-reader` container so future restarts keep one consistent administrator identity.
- Created a consistent pre-migration SQLite and environment backup at `/opt/rssreader-backups/admin-email-20260711T140053Z`.
- Production verification reported SQLite `quick_check=ok`, one administrator, zero rows for the old email, one row for the new email, HTTP 200 for the internal and public app paths, and zero recent startup error lines.

---

# My Space responsive cleanup

## Plan

- [x] Remove the duplicate “刷新与任务” workspace tab and preserve its status card in “订阅源”.
- [x] Keep personal and site-management tabs on one desktop row.
- [x] Restore a compact mobile account entry and make the opened workspace full width.
- [x] Add regression coverage, verify authenticated desktop/mobile paths, and deploy the static assets.

## Review

- Removed the duplicate operations panel and its unreachable refresh-all handler; source status and auto-draft controls remain in the subscription management tab.
- At 390px, the signed-in avatar opens “我的空间”, the sidebar is hidden while it is open, the workspace is 358px wide, and the page has no horizontal overflow.
- At 1440px, personal and site-management groups render on the same row; the legacy `?tab=operations` route falls back to personal profile.
- Passed 27 automated tests, syntax and diff checks, local authenticated browser checks, and public deployment verification. Production backup: `/opt/rssreader/backups/mobile-workspace-20260712T033255Z`.

---

# Unified site AI deployment

## Plan

- [x] Make translation, creation drafts, article chat, and automatic drafts share the server-side site AI by default.
- [x] Keep browser-scoped AI profiles as explicit per-purpose overrides without exposing the site API Key.
- [x] Add regression coverage for safe site-AI metadata across bootstrap and login responses.
- [x] Back up production, rebuild the container with the configured DeepSeek environment, and verify the live AI path.
- [x] Commit the complete approved worktree, push the release branch, and record the production evidence.

## Verification contract

1. Secret boundary -> verify: `.env` is ignored, the site Key is absent from Git diffs and API responses, and browser localStorage never receives it.
2. Shared configuration -> verify: translation, rewrite, chat, and background drafts resolve to the same site provider and model unless a personal override is explicitly selected.
3. Production behavior -> verify: the rebuilt container reports a configured site AI, a real DeepSeek connection succeeds, and the automatic-draft status no longer reports `AI not configured`.

## Review

- Passed all 28 automated tests, JavaScript syntax checks, `git diff --check`, Docker Compose validation on the deployment host, and `npm audit --omit=dev` with zero vulnerabilities; the staged secret scan found no API key.
- Created a consistent pre-deployment SQLite backup with `VACUUM INTO`, plus `.env`, Compose, and source snapshots at `/opt/rssreader-backups/site-ai-20260712T073948Z`.
- Rebuilt and force-recreated the single `namoo-reader` container while preserving `/opt/rssreader/data:/app/data` and the `unless-stopped` restart policy.
- Verified the container and public `/api/me` report `DeepSeek · deepseek-v4-flash · configured`, expose no API Key, and complete a real model connection in 1092 ms.
- Ran the production Hacker News automatic-draft path through the authenticated API: 10 new drafts, 0 cached, 0 skipped, and 0 failed. The persisted database now contains 12 total rewrites, including 10 Hacker News rewrites.
- Verified SQLite `quick_check=ok`, 694 entries, 2 users, public HTTP 200, the rendered “站点默认 AI” option, and no recent fatal, worker, SQLite, or missing-AI configuration errors.
- Published release commit `5ac56b3` to remote branch `codex/unify-site-ai`; production is running the same runtime code represented by that commit.
# Fix article-list publication timestamps

## Plan

- [x] Trace the list timestamp from UI rendering through the API and SQLite.
- [x] Reproduce the incorrect Anthropic timestamp against the live row and source page.
- [x] Parse the article's actual publication date before falling back to sitemap `lastmod`.
- [x] Add a regression test for Anthropic's embedded `publishedOn` field.
- [x] Run focused and full tests, refresh production data, and verify the rendered list.

## Verification contract

1. Parser -> verify: an Anthropic page containing `_updatedAt` and `publishedOn` resolves to `publishedOn`.
2. Persistence -> verify: refreshing Anthropic updates the affected SQLite row to the actual publication timestamp.
3. UI -> verify: the production article card no longer shows `9 天前` and its `<time datetime>` matches the publication date.

## Review

- Root cause: Anthropic uses a sitemap feed whose `lastmod` is the page modification time; the page's actual date lives in embedded Next.js data as `publishedOn`.
- Extended structured publication-date extraction to prefer `datePublished`, then `publishedOn`, then the CMS creation timestamp before falling back to sitemap `lastmod`.
- Added a regression fixture containing both `_updatedAt=2026-07-03` and `publishedOn=2025-02-24`; the parser resolves the latter.
- Passed the focused 3-test file, all 29 project tests, syntax validation, `git diff --check`, and a live Anthropic page parser probe.
- Deployed the rebuilt container, refreshed Anthropic successfully, and corrected 3 persisted rows. The affected production row now stores `2025-02-24T14:38:00.000Z`.
- Browser verification on `https://rss.namooca.com` shows the card as `2025/2/24` with matching `<time datetime="2025-02-24T14:38:00.000Z">`.

---

# Content moderation tab cache regression

## Plan

- [x] Reproduce the authenticated production click and capture the resulting tab, panel, and URL.
- [x] Trace the deployed HTML and JavaScript versions to the exact fallback branch.
- [x] Add a failing regression guard and invalidate the stale application script cache.
- [x] Run focused and full tests, deploy the exact commit, and verify the moderation panel in the authenticated production browser.

## Verification contract

1. Cache identity -> verify: the version in the `app.js` URL equals a deterministic hash of the shipped script.
2. Tab behavior -> verify: clicking “内容审核” leaves `moderation` active and shows its panel, including the legitimate empty state when there are no pending submissions.
3. Production -> verify: a previously stale authenticated browser receives the new script URL and reaches `/me?tab=moderation` without console errors.

## Review

- Root cause: commit `2d15dac` shipped the new moderation markup and JavaScript while retaining `/app.js?v=159`; the server marks versioned static assets immutable for one year, so an existing browser kept the older script whose tab allowlist did not contain `moderation` and normalized the click to `profile`.
- Replaced the manual numeric version with the shipped script's SHA-256 prefix `ad1abccf67a6` and added a regression test that fails whenever the URL and script content diverge.
- Passed all 91 automated tests, JavaScript syntax validation, and `git diff --check`.
- Deployed commit `e851749` to the existing `namoo-reader` container. Production asset identity matches, SQLite `quick_check=ok`, internal and public probes return HTTP 200, and recent error logs are empty.
- Authenticated production browser verification keeps `moderation` active at `/me?tab=moderation`, shows the moderation panel, reports 0 pending submissions with the explicit empty state, and lists 2 managed accounts.
- Production backup: `/opt/rssreader-backups/moderation-cache-20260714T100718Z`; rollback image: `rssreader-namoo-reader:rollback-20260714T100718Z`.

---

# User management implementation

## Plan

- [x] Confirm the product boundary, information architecture, master-detail layout, and account-disable confirmation behavior.
- [x] Write, review, and approve the user-management design specification.
- [x] Produce the detailed RED/GREEN implementation plan.
- [x] Receive user approval of the implementation plan.
- [x] Add the audit schema, paginated user queries, and user detail aggregation.
- [x] Make disable, restore, and submission takedown atomic, auditable, and idempotent.
- [x] Extend the protected administrator user APIs without weakening the compatibility route.
- [x] Split User Management from Content Moderation inside My Space.
- [x] Implement desktop master-detail and mobile detail navigation.
- [x] Add safe confirmation, conflict refresh, and non-optimistic account actions.
- [x] Pass store, HTTP, security, static asset, full-suite, and authenticated browser verification.
- [x] Back up production, deploy the verified build, and complete non-destructive production acceptance.

## Verification contract

1. Source of truth -> verify: users, status, impact counts, and audit history come from SQLite with empty or stale runtime caches.
2. Authorization -> verify: anonymous requests return 401, signed-in non-admin requests return 403, and no management response exposes secrets.
3. Atomic governance -> verify: disable updates account, sessions, pending requests, public submissions, and audit together or rolls all of them back.
4. Restore boundary -> verify: login is re-enabled while old sessions and hidden content remain inactive.
5. UI behavior -> verify: routes, filters, pagination, master-detail selection, mobile return, confirmation, and 409 refresh work in an authenticated browser.
6. Production safety -> verify: migration preserves user/admin/article counts and the administrator password hash; live acceptance performs no synthetic destructive mutation.

## Review

- Added atomic, idempotent disable/restore/submission-takedown transactions, exact impact conflicts, session revocation, SQLite-only public projection rebuilding, and immutable audit rows. Implementation commits: `ce007e3` and `841c08f`.
- `npm test` passes 326/326. The asset identity suite passes 5/5, the dialog regression suite passes 15/15, JavaScript syntax checks pass, and `git diff --check` is clean.
- Authenticated browser proof used 59 synthetic users, 55 submissions, two sessions, and one pending request. Desktop pagination returned 50 then 5 submissions; 390x844 master-detail navigation had zero horizontal overflow; unsafe display-name markup rendered as text; ordinary users normalized `/me?tab=users` and `/admin` to `/me`; browser warnings/errors were empty.
- A browser-only Escape regression was found before deployment. The application keydown boundary now closes the governance dialog directly instead of depending on a browser-emitted native `cancel` event; the failed regression test turns green and the real dialog closes without submitting.
- A local SQLite copy initialized twice with unchanged facts and `quick_check=ok`; `admin_action_logs` migrated from absent to present with zero rows. Production migration preserved 2 users, 1 administrator, 1098 entries, and administrator password digest `fce88356911c4c1a`; live SQLite remains WAL with `quick_check=ok` and zero audit rows.
- Deployed image `sha256:5b5252a32d7eb48f81a035d0b744fc3bdbad6e11a28361765c2d90ce3db91af3`. All six container file hashes match the locally tested files, public HTML references `styles.css?v=20c2e3e7f969` and `app.js?v=a8c5625599c1`, and internal/public root, `/api/me`, sources, and entries return 200 while anonymous user management returns 401. Recent production error lines: 0.
- The production bootstrap password correctly failed with 401 because it is no longer the account's current password; it was not reset. Full authenticated list/detail/submission GET acceptance ran against the exact deployed image plus a production SQLite snapshot in an isolated disposable container, returned 200 throughout, exposed no password/session fields, and executed no governance action. The live database remained at 2 users and zero audit rows.
- Backup: `/opt/rssreader-backups/user-management-20260715T085942Z` (root mode 700; SQLite/config mode 600; snapshot `quick_check=ok`). Rollback image: `rssreader-namoo-reader:rollback-user-management-20260715T085942Z`.
- Rollback command:

  ```bash
  ssh myvps 'set -eu; cd /opt/rssreader; b=/opt/rssreader-backups/user-management-20260715T085942Z; install -m 644 "$b/lib/store.js" lib/store.js; install -m 644 "$b/lib/fetcher.js" lib/fetcher.js; install -m 644 "$b/server.js" server.js; install -m 644 "$b/public/index.html" public/index.html; install -m 644 "$b/public/app.js" public/app.js; install -m 644 "$b/public/styles.css" public/styles.css; docker image tag rssreader-namoo-reader:rollback-user-management-20260715T085942Z rssreader-namoo-reader:latest; docker compose up -d --no-deps --force-recreate --no-build namoo-reader'
  ```

---

# 精选期刊最终设计稿

## Plan

- [x] 核对现有来源目录、SQLite 来源偏好、文章/行为数据、前端工作区和设计文档惯例。
- [x] 固化不改变来源侧栏、唯一头部入口、三栏期刊工作区和日报/周报/月报结构。
- [x] 定义事件证据、保守聚类、可解释评分、AI 边界、持久化模型和冻结生命周期。
- [x] 完成歧义、迁移、错误状态和验收标准自审，并检查文档 diff。

## Verification contract

1. Product boundary -> verify: the draft preserves the source-first sidebar and adds no feed/group/hot-stream semantics.
2. Source of truth -> verify: SQLite and versioned source definitions are authoritative; runtime caches are projections only.
3. Explainability -> verify: every score component and “why selected” can be reconstructed from persisted evidence.
4. Lifecycle -> verify: open daily issues freeze after day end; weekly/monthly consume frozen daily issues only.
5. Implementation readiness -> verify: schema, routes, UI states, AI fallback, migration, and acceptance tests have explicit contracts.
6. Scope -> verify: only the new specification and this task record change; no production code or UI is modified.

## Review

- Final draft: `docs/superpowers/specs/2026-07-30-namoo-reader-curated-periodicals-design.md`.
- Repository fit: the design follows the current `lib/sources.js` + SQLite `source_preferences` authority split, current entry/user statistics, existing route state, and `DESIGN.md` workspace/responsive rules.
- Ambiguity review fixed four boundaries: manual `user-submitted` content is outside RSS candidates; AI cannot merge events; wall-clock progress alone cannot rebuild an open issue; and the first weekly/monthly issue starts with a complete post-enable period.
- Product defaults are implementation-ready: behavior scoring is supported but off in v1, pre-launch backfill is deferred, and scoring thresholds, caps, freeze grace, fallback, migration, and acceptance contracts are explicit.
- Documentation checks pass: required sections and invariants are present, code fences are balanced, and `git diff --check` is clean. The final specification, Matt workflow configuration, and this task record are the only repository documents in scope; no production code, UI, runtime data, or cache was modified.
- ADR alignment: periodical APIs follow the accepted Online Content Contract and never enter the Service Worker cache; offline mode shows a network-required state instead of a cached Issue.
- Implementation tracker: `nardinmarcus/rssreader` issues #4–#13 are published with `ready-for-agent`; all native blocking edges were read back and match the approved dependency graph. Issue #4 is the only initial frontier.
