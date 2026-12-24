# Private highlights

A signed-in reader selects a passage, saves it with an optional note, finds it again when reopening the article, and deletes it. Nobody else can see it.

## Sub-features

- `highlight-create` saves a selection and note.
- `highlight-reopen` shows the mark and card again after a reload, as current.
- `highlight-private` hides it from signed-out visitors.
- `highlight-delete` removes the mark and card. The row stays in SQLite, hidden with `is_public = 0`.

## How to get to it (user POV)

- Drag over text in the original or translation tab; a toolbar opens beside it: `划线` saves at once, `批注` opens the note field.
- Saved items sit under `我的划线` below the article and in `我的空间` → `我的贡献` → `划线`.

## Driving it with verify.mjs

Preconditions:

- Baseline instance with no highlight on `verify-agents`.

- **Create.** Sign in, drag over the paragraph, choose `批注`, type a note, choose `保存`. The card and an inline mark appear.
  ```js
  await login(run.reader);
  await openEntry("verify-agents");
  const box = await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector("#reader-content p"));
    const rect = range.getBoundingClientRect();
    return { left: rect.left, right: rect.right, y: rect.top + rect.height / 2 };
  });
  await page.mouse.move(box.left + 1, box.y);
  await page.mouse.down();
  await page.mouse.move(box.left + 60, box.y);
  await page.mouse.move(box.right - 1, box.y);
  await page.mouse.up();
  await page.waitForSelector("#annotation-popover", { state: "visible" });
  await shot("highlight-toolbar");
  await page.click("#annotation-popover-note");
  await page.fill("#annotation-popover-input", "verify note");
  await shot("highlight-draft");
  await page.click("#annotation-popover-submit");
  await page.waitForFunction(() => document.querySelector("#annotations-list").innerText.includes("verify note"));
  check((await text("#reader-content mark.text-annotation-mark")) === "Agent body for search and highlights.", "passage marked");
  await shot("highlight-saved");
  ```
- **Private.** Sign out and open the article. No mark, no note, and the API returns none.
  ```js
  await logout();
  await openEntry("verify-agents");
  check(await page.evaluate(() => !document.querySelector("mark.text-annotation-mark")), "no mark when signed out");
  check(!(await text("#reader")).includes("verify note"), "no note when signed out");
  const anonymous = await (await fetch(run.api + "/api/entry/verify-agents/annotations")).json();
  check(anonymous.annotations.length === 0, "anonymous API returns none");
  ```
- **Reopen as current.** Sign in again and open the article normally. The mark and note return without a `旧版本` badge, since the text did not change.
  ```js
  await login(run.reader);
  await openEntry("verify-agents");
  await page.waitForSelector("#reader-content mark.text-annotation-mark");
  await shot("highlight-reopened");
  const card = await text("#annotations-list");
  check(card.includes("verify note"), "note restored");
  check(!card.includes("旧版本"), "not flagged as an old version");
  ```
- **Reopen on a slow connection.** Do the same with the article response held back 500 ms, so the highlights arrive first. The result must be the same.
  ```js
  await page.goto(run.url + "/");
  await page.waitForSelector('.entry-card[data-id="verify-agents"]');
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (/\/api\/entry\/verify-agents$/.test(String(args[0]?.url || args[0]))) await new Promise(done => setTimeout(done, 500));
      return response;
    };
  });
  await openEntry("verify-agents");
  await page.waitForSelector("#reader-content mark.text-annotation-mark");
  await shot("highlight-reopened-slow");
  check(!(await text("#annotations-list")).includes("旧版本"), "not flagged as an old version when the article loads last");
  ```
- **Delete.** Choose `删除` on the card and confirm. The mark and card go, and stay gone after a reload.
  ```js
  await page.click("#annotations-list [data-annotation-delete]");
  await page.waitForSelector("#confirm-ok", { state: "visible" });
  await page.click("#confirm-ok");
  await page.waitForFunction(() => !document.querySelector("mark.text-annotation-mark"));
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#reader-content").innerText.includes("Agent body"));
  const left = await page.fetch("/api/entry/verify-agents/annotations");
  check(JSON.parse(left.body).annotations.length === 0, "server has no highlight left");
  ```

Second view while one exists: `verify.mjs db <run> "SELECT quote, body, surface FROM text_annotations"`.

## Gotchas

- `旧版本` on unchanged text is a real failure. It once came from highlights arriving before the article, which only the slow-connection step triggers reliably.
- The popover needs real mouse events. Setting a DOM selection from script does not prove the feature.
- The same delete button also exists in the margin rail when it is showing, so scope selectors to `#annotations-list`.
