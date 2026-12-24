# Browse and read

A visitor scans the mixed list, narrows it by category or search, opens an article, switches between original, translation and 速览, and stars it to find it later.

## Sub-features

- `read-list` shows entries from enabled sources, newest first.
- `read-category` filters by 文章, 资讯 or 播客.
- `read-search` matches text and shows an empty state on a miss.
- `read-open` opens an article and gives it a shareable URL.
- `read-tabs` switches original, Chinese translation and 速览.
- `read-star` stars an article and lists it under 收藏.

## How to get to it (user POV)

- Open `/`, use the category icons in the sidebar, the `搜索文章…` box, and click a card.
- Open an article URL directly: `/articles/<slug>--<id>`, with `/translation` or `/onepage` for a tab.

## Driving it with verify.mjs

Preconditions:

- Baseline instance. No login needed until the star step.

- **List.** Open the home page. The three seeded entries appear newest first.
  ```js
  await page.goto(run.url + "/");
  await page.waitForSelector('.entry-card[data-id="verify-news"]');
  const ids = await page.evaluate(() => [...document.querySelectorAll(".entry-card")].map(card => card.dataset.id));
  check(ids.join() === "verify-reliable,verify-agents,verify-news", "newest first: " + ids);
  await shot("read-list");
  ```
- **Category.** Choose 资讯, then 全部. Only the news entry shows, then all three.
  ```js
  const count = n => page.waitForFunction(value => document.querySelectorAll(".entry-card").length === value, n);
  await page.click('[data-sidebar-category="news"]');
  await count(1);
  check((await text("#entry-list")).includes("Kernel release news"), "news only");
  await page.click('[data-sidebar-category="all"]');
  await count(3);
  ```
- **Search.** Search a hit, then a miss, then clear. One match, then `这里空空如也`, then all entries.
  ```js
  const count = n => page.waitForFunction(value => document.querySelectorAll(".entry-card").length === value, n);
  await page.fill("#search", "orchestration");
  await count(1);
  check((await text("#entry-list")).includes("Agent orchestration notes"), "title match");
  await page.fill("#search", "volcano");
  await count(0);
  check((await text("#entry-list")).includes("这里空空如也"), "empty state");
  await page.fill("#search", "");
  await count(3);
  ```
- **Open and switch tabs.** Open the translated article and use all three tabs. Each shows its own text and changes the URL.
  ```js
  await openEntry("verify-reliable");
  check((await text("#reader-content")).includes("Original paragraph one."), "original text");
  check((await page.url()).includes("/articles/reliable-systems--"), "article URL");
  await page.click("#reader-tab-translation");
  await page.waitForSelector("#translation-list", { state: "visible" });
  check((await text("#translation-list")).includes("原文第一段的译文。"), "translation text");
  check((await page.url()).endsWith("/translation"), "translation URL");
  await page.click("#reader-tab-onepage");
  await page.waitForFunction(() => document.querySelector("#onepage-content").innerText.includes("可靠性来自恢复能力。"));
  check((await page.url()).endsWith("/onepage"), "onepage URL");
  await shot("read-onepage");
  ```
- **Direct link.** Reload the 速览 URL. The same article and tab come back.
  ```js
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#onepage-content").innerText.includes("可靠性来自恢复能力。"));
  check((await text("#reader-title")).includes("可靠的系统"), "deep link restores the article");
  ```
- **Star.** Sign in, star an article, reload, open 收藏. The star survives and the list holds only that article.
  ```js
  await login(run.reader);
  await openEntry("verify-agents");
  await page.click('#reader-star[aria-pressed="false"]');
  await page.waitForSelector('.entry-card[data-id="verify-agents"] .entry-star');
  await page.reload();
  await page.waitForSelector('#reader-star[aria-pressed="true"]');
  await page.click('[data-view="starred"]');
  await page.waitForFunction(() => document.querySelectorAll(".entry-card").length === 1);
  check((await text("#entry-list")).includes("Agent orchestration notes"), "listed under 收藏");
  await shot("read-starred");
  ```

Second view of the star: `verify.mjs db <run> "SELECT * FROM user_entry_states WHERE entry_id = 'verify-agents'"`.

## Gotchas

- The reader shows `加载内容中…` first. `openEntry` waits for it to go; a hand-written click must too.
- The search box is debounced. Wait on the card count.
- Card titles use the Chinese title when there is one, so look for `可靠的系统`, not `Reliable systems`.
- Signed-out visitors can also star. That state lives in `localStorage`, so it proves nothing about the server.
- The star step expects an unstarred article and fails when rerun on the same instance.
- The translation and 速览 come from the seed. This does not prove AI generation.
