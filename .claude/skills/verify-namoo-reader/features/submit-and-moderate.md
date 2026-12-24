# Submit and moderate a link

A signed-in reader proposes an article URL. It waits in a queue without being fetched until an administrator approves or rejects it.

## Sub-features

- `submit-link` puts a URL and note in the queue.
- `moderate-reject` closes it without visiting the URL.
- `moderate-approve-fail` keeps a request pending, with a reason, when the URL cannot be fetched.
- `moderate-approve` fetches the page and publishes it under 读者提交.

## How to get to it (user POV)

- Reader: the `+` button (`发现与添加`) next to the logo, then the form at the bottom.
- Administrator: `/admin` → `审核`, or `我的空间` → `管理后台` → `审核`.

## Driving it with verify.mjs

Preconditions:

- Baseline instance, launched without `--online`.

- **Submit.** As the reader, submit a URL with a note. A toast says it is queued.
  ```js
  await login(run.reader);
  await page.click("#source-discovery-open");
  await page.fill("#submit-link-url", "https://example.org/verify-submission");
  await page.fill("#submit-link-note", "why it matters");
  await page.click("#submit-link-submit");
  await page.waitForFunction(() => document.querySelector("#toast").innerText.includes("投稿已进入审核队列"));
  await shot("submit-queued");
  await logout();
  ```
- **Approve without network.** As the administrator, approve it. The fetch fails, and the request stays pending with the reason.
  ```js
  await login(run.admin);
  await page.goto(run.url + "/admin?tab=moderation");
  await page.waitForSelector(".moderation-item");
  check((await text(".moderation-item")).includes("why it matters"), "note visible to the administrator");
  await page.click('[data-moderation-action="approve"]');
  await page.waitForSelector("#confirm-ok", { state: "visible" });
  await page.click("#confirm-ok");
  await page.waitForSelector(".moderation-error");
  check((await text(".moderation-error")).includes("原文链接域名无法解析"), "failure reason shown");
  await shot("moderate-approve-failed");
  ```
- **Reject.** Reject it. The queue is empty.
  ```js
  await page.click('[data-moderation-action="reject"]');
  await page.waitForSelector("#confirm-ok", { state: "visible" });
  await page.click("#confirm-ok");
  await page.waitForFunction(() => document.querySelector("#moderation-pending-list").innerText.includes("没有待审投稿"));
  await shot("moderate-rejected");
  ```

Second view: `verify.mjs db <run> "SELECT status, url FROM submission_requests"` shows `rejected`, and `SELECT count(*) AS n FROM entries` still shows 3.

To prove `moderate-approve`, launch a separate run with `--online`, submit `https://example.com/` the same way, and approve it. The queue empties, `submission_requests.status` is `approved`, and `entries` has a row with `source_id = 'user-submitted'`.

## Gotchas

- `moderate-approve` has not been proven yet. On a machine whose proxy answers DNS with fake addresses (`198.18.0.0/15`), the app correctly refuses with `原文链接不能解析到本机或内网地址`. Check with `node -p 'require("dns").lookup("example.com", console.log)'`; report the journey as blocked and do not bypass the address check.
- Confirmation is an in-page `<dialog>` (`#confirm-ok`), not a browser dialog.
- `目录暂时不可用` in the discovery window is expected offline: the source catalog is remote.
- The proof that nothing is fetched before approval is the entry count and `server.log`, not the toast.
