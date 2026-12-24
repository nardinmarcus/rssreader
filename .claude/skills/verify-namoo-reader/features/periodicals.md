# Curated periodicals

A visitor opens the day's selected issue, sees why each event was chosen, and reads its articles in order before returning to the issue. Weekly and monthly issues are built from finished daily ones.

## Sub-features

- `periodical-daily` shows the current daily issue.
- `periodical-reasons` explains each event's score and evidence.
- `periodical-read-through` steps through the issue's articles and returns.
- `periodical-weekly-empty` shows a clear empty state.

## How to get to it (user POV)

- The `精选期刊` button in the sidebar, then 日报, 周报 or 月报.
- `/periodicals/daily/<YYYY-MM-DD>` directly, or the same path with `.md` for the Markdown mirror.

## Driving it with verify.mjs

Preconditions:

- Baseline instance. The server builds the daily issue from the seeded entries during launch.

- **Daily issue.** Choose `精选期刊`. The issue lists all three seeded events.
  ```js
  await page.goto(run.url + "/");
  await page.click("#periodicals-open");
  await page.waitForSelector(".periodical-event-link");
  check(/\/periodicals\/daily\/\d{4}-\d{2}-\d{2}$/.test(await page.url()), "dated issue URL");
  check((await page.evaluate(() => document.querySelectorAll(".periodical-event-link").length)) === 3, "three events");
  await shot("periodical-daily");
  ```
- **Reasons.** Expand `入选理由` on the first event. The score components appear.
  ```js
  await page.click(".periodical-score-details > summary >> nth=0");
  await page.waitForSelector(".periodical-score-components >> nth=0", { state: "visible" });
  check((await text(".periodical-score-components")).includes("来源质量"), "score components shown");
  await shot("periodical-reasons");
  ```
- **Read through.** Open the first event, go to the next article, then return to the issue.
  ```js
  await page.click('a.periodical-event-link[href="/articles/verify-reliable"]');
  await page.waitForSelector("#reader-periodical", { state: "visible" });
  check((await text("#reader-periodical-position")).includes("1 / 3"), "position 1 of 3");
  await page.click("#reader-periodical-next");
  await page.waitForFunction(() => document.querySelector("#reader-title").innerText.includes("Agent orchestration notes"));
  await shot("periodical-article");
  await page.click("#reader-periodical-return");
  await page.waitForSelector("#periodicals-document", { state: "visible" });
  check((await page.url()).includes("/periodicals/daily/"), "back on the issue");
  ```
- **Empty weekly.** Choose 周报. It says there is no weekly issue.
  ```js
  await page.click("#periodicals-tab-weekly");
  await page.waitForFunction(() => document.querySelector("#periodicals-empty").innerText.includes("暂无精选周报"));
  check((await page.url()).endsWith("/periodicals/weekly"), "weekly URL");
  ```

## Gotchas

- Days follow Asia/Shanghai. Seeded entries are 5 to 15 minutes old, so a launch in the first 15 minutes after Shanghai midnight can put them in the previous day. Expect missing events, or a launch that reports `no daily periodical built`. Launch again later.
- No AI is configured, so the issue says it has no AI summary and uses source text. That is the fallback path, not a failure.
- Issues with several sources per event, and weekly or monthly rollups, need more seeded history than this baseline has.
