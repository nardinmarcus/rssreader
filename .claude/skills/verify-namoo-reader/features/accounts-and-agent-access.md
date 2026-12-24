# Accounts and agent access

A visitor registers and signs out. A signed-in reader creates a read-only API token so an agent can read their stars and highlights over REST or MCP. Public data needs no token.

## Sub-features

- `account-register` creates an account and signs in.
- `account-admin-gate` keeps ordinary readers out of the admin console.
- `token-create` shows a new token once, and `token-revoke` stops it working.
- `api-public` serves public entries over REST, MCP and Markdown.
- `api-personal` needs a token.

## How to get to it (user POV)

- `登录 / 注册` at the bottom of the sidebar; `/me` → `账户安全` for tokens and `退出登录`.
- Agents: `/api/v1`, `POST /mcp`, `/llms.txt`, `/index.md`, `/articles/<slug>.md`, documented at `/developers`.

## Driving it with verify.mjs

Preconditions:

- Baseline instance with no `new@verify.test` account.

- **Register.** Create an account. The sidebar shows its name.
  ```js
  await page.goto(run.url + "/");
  if (await page.evaluate(() => !document.querySelector("#account-info").classList.contains("hidden"))) await logout();
  await page.click("#auth-open");
  await page.click('.auth-tab[data-mode="register"]');
  await page.fill("#auth-email", "new@verify.test");
  await page.fill("#auth-password", run.password);
  await page.fill("#auth-name", "New Reader");
  await page.click("#auth-submit");
  await page.waitForSelector("#account-info", { state: "visible" });
  check((await text("#account-info")).includes("New Reader"), "signed in after registering");
  await shot("account-registered");
  ```
- **Admin gate.** Open `/admin` as that reader. It lands on `我的空间` with a refusal.
  ```js
  await page.goto(run.url + "/admin");
  await page.waitForFunction(() => location.pathname === "/me");
  check((await text("#dashboard-title")) === "我的空间", "personal space shown");
  check((await page.fetch("/api/admin/overview")).status === 403, "admin API refuses");
  await logout();
  ```
- **Token.** As the seeded reader, create a token, use it over REST and MCP, then revoke it. It works, then returns 401.
  ```js
  await login(run.reader);
  await page.goto(run.url + "/me");
  await page.click('[data-dashboard-tab="security"]');
  await page.fill("#api-token-name", "verify-agent");
  await page.click("#api-token-submit");
  await page.waitForSelector("#api-token-secret", { state: "visible" });
  const token = await text("#api-token-secret-value");
  check(token.startsWith("nmr_"), "token shown once");
  await shot("token-created");
  const headers = { authorization: "Bearer " + token, "content-type": "application/json", accept: "application/json, text/event-stream" };
  const me = () => fetch(run.api + "/api/v1/me", { headers });
  check((await me()).status === 200, "REST accepts the token");
  const call = await fetch(run.api + "/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "namoo_my_starred", arguments: {} } }) });
  const reply = await call.json();
  check(call.status === 200 && reply.result && !reply.result.isError, "MCP accepts the token");
  const revoke = page.click('#api-token-list button:has-text("吊销")');
  const receipt = await revoke;
  if (receipt?.dialog) await page.acceptDialog();
  await page.waitForFunction(() => !document.querySelector("#api-token-list").innerText.includes("verify-agent"));
  check((await me()).status === 401, "revoked token is refused");
  await shot("token-revoked");
  ```
- **Public access.** Read as an anonymous agent. Public data is open and personal data is not.
  ```js
  const get = async path => { const r = await fetch(run.api + path); return { status: r.status, body: await r.text() }; };
  const list = await get("/api/v1/entries?limit=2");
  check(list.status === 200 && JSON.parse(list.body).entries.length === 2, "entry list with limit");
  check((await get("/api/v1/me")).status === 401, "personal data needs a token");
  check((await get("/index.md")).body.startsWith("# Namoo Reader"), "home Markdown");
  check((await get(new URL(JSON.parse(list.body).entries[0].url).pathname + ".md")).body.includes("可靠的系统"), "article Markdown");
  const search = await fetch(run.api + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "namoo_search", arguments: { query: "orchestration" } } }) });
  const found = JSON.stringify(await search.json());
  check(found.includes("verify-agents") && !found.includes("verify-news"), "MCP search returns only the match");
  await (await import("node:fs/promises")).writeFile(run.evidence + "/api-public.json", list.body + "\n" + found);
  ```

## Gotchas

- Revoking uses the browser's native `confirm()`. Accept it with `page.acceptDialog()` or the page stays blocked.
- `/api/*` is the browser's private API. Test agents against `/api/v1` and `/mcp`, which ignore the session cookie.
- An article's Markdown mirror is its canonical URL plus `.md`. `/articles/<entry id>.md` returns 404.
- Use `run.api` from Node; `<run>.localhost` is for the browser and curl.
