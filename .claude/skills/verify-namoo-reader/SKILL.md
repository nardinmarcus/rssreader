---
name: verify-namoo-reader
description: Launch a disposable, seeded Namoo Reader (this repo's Express + vanilla JS web reader) and prove behavior in a real browser and over HTTP. Use when a change to server.js, lib/ or public/ needs end-to-end proof beyond npm test, or when asked to run, screenshot or verify the reader, highlights, link submission, periodicals, /api/v1 or MCP.
---

# Verify Namoo Reader

The primary surface is the web reader. Secondary surfaces are `/api/v1`, `/mcp` and the Markdown mirrors. `scripts/verify.mjs` owns one disposable instance per run name; `features/` says what to prove. Read [features/README.md](features/README.md), then the file for the feature you touched.

Needs Node 22.16+, `ego-browser` on `PATH` with ego lite running, and `lsof`. Run everything from the repo root:

```bash
V=.claude/skills/verify-namoo-reader/scripts/verify.mjs
```

## Launch

```bash
npm ci                      # only when node_modules is missing
$V launch my-change         # run name: lowercase letters, digits, hyphens
```

It seeds an empty data dir through the app's own store, starts `node server.js` on a free port, and returns only when the seeded entries, the admin account and today's daily issue are served. That takes a few seconds. It prints `url` (browser), `api` (curl and Node) and `evidence`.

- Each run has its own data dir, port and `<run>.localhost` origin, so runs can go side by side without sharing cookies or `localStorage`.
- Every key in `.env.example`, `.env` and `.env.local` is blanked before launch, so real keys and the repo's `data/` are never used.
- Outbound DNS is blocked in the server and its workers, because opening an article refreshes its source and would mix live entries into the seed. Use `launch <run> --online` only for a journey that must fetch.
- Accounts: `reader@verify.test` and `admin@verify.test`, password `verify-password-123`.
- Seed: `verify-reliable` (translation and published 速览), `verify-agents`, `verify-news`.

## Doctor

```bash
$V doctor my-change
```

Read-only; exits 1 with a `problems` list. It checks that the process and port belong to this run, the commit matches, no server code was edited since launch, `app.js` matches this checkout, the seed is served and SQLite passes `quick_check`. Run it first whenever something looks off. After any code edit, clean up and launch again.

## Drive

Run a mapped feature, every step in order:

```bash
$V feature my-change browse-and-read
```

Or drive your own steps. The script is `ego-browser nodejs` JavaScript, not Playwright; run `ego-browser skill` for its API:

```bash
$V browser my-change <<'JS'
await login(run.reader);
await openEntry("verify-agents");
check((await text("#reader-title")) === "Agent orchestration notes", "article opened");
await shot("my-proof");
JS
```

Predefined: `run` (`url`, `api`, `reader`, `admin`, `password`, `evidence`), `task`, `page`, `check(ok, label)`, `text(selector)`, `shot(name)`, `login(email)`, `logout()`, `openEntry(id)`. The page persists between calls; variables do not. A failed `check` or wait exits 1.

HTTP and database checks:

```bash
curl -s "<api>/api/v1/entries?limit=2"
$V db my-change "SELECT quote, body FROM text_annotations"
```

Prefer element ids, `data-*` attributes and ARIA roles. Wait for a condition, never a fixed time.

## Evidence

Everything lands in `/tmp/namoo-reader-verify/<run>/evidence/`: `shot` writes `<name>.png` and `<name>.aria.txt` (URL plus accessibility snapshot), `feature` writes `<name>.results.txt`, and the server writes `server.log`. Copy it elsewhere if it must outlive a reboot.

- Use the real user path: click and type in the page. Do not call page functions, write rows, or treat an API call as proof of a UI step.
- Capture the action and the state it caused, not only the last screen. Look at the PNG before citing it.
- Confirm a mutation twice: in the UI after a reload, and with `db` or a second reader such as `/api/v1`.
- Only the AI model output and outbound DNS are faked. Say so when a claim depends on either.
- Report a failed step as failed. Never soften a check to get a pass.

## Cleanup

```bash
$V cleanup my-change
```

Run it after every attempt, including failed ones. It clears the run's browser origin, closes its task space, stops only the recorded process, deletes `scratch/`, and keeps `evidence/`. Never kill `node` by name: other sessions run servers on this machine.
