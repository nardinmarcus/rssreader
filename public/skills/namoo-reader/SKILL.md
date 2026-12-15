---
name: namoo-reader
description: Query Namoo Reader (rss.namooca.com), a curated Chinese reading site for AI news, research papers, podcasts and GitHub trends, through its read-only API. Use when the user asks what is new in AI, wants today's/this week's/this month's Namoo digest (日报/周报/月报), searches Namoo for articles on a topic, wants an article's Chinese translation or one-page brief (速览), or asks about their own Namoo stars, reading history, highlights (划线) or AI assets. Triggers include "Namoo", "Namoo Reader", "namooca", "Namoo 日报", "Namoo 周报", "最近 AI 有什么新闻", "帮我在 Namoo 搜", "我的收藏", "我的划线".
---

# Namoo Reader

Read-only access to Namoo Reader. Base URL: `https://rss.namooca.com/api/v1`. All responses are JSON.

## Authentication

Public content needs no token. If the environment variable `NAMOO_READER_TOKEN` is set, send it on every request; it unlocks original full text and the `/me` endpoints:

```bash
AUTH=()
[ -n "$NAMOO_READER_TOKEN" ] && AUTH=(-H "Authorization: Bearer $NAMOO_READER_TOKEN")
curl -fsS "${AUTH[@]}" "https://rss.namooca.com/api/v1/periodicals/daily/latest"
```

Never print the token. If a `/me` endpoint returns `token_required`, tell the user to create a token at https://rss.namooca.com/me?tab=security and export it as `NAMOO_READER_TOKEN`.

## Pick the endpoint

| User intent | Request |
|---|---|
| Today's / this week's / this month's digest | `GET /periodicals/daily/latest`, `/periodicals/weekly/latest`, `/periodicals/monthly/latest` |
| A specific issue | `GET /periodicals/daily/2026-12-14`, `/periodicals/weekly/2026-W50`, `/periodicals/monthly/2026-12` |
| Past issues | `GET /periodicals/daily?limit=10` (follow `nextCursor` with `&cursor=`) |
| What is new | `GET /entries?limit=20` (optional `category=article\|news\|podcast`, `source=<id>`) |
| Search a topic | `GET /entries?q=<2-100 chars>&limit=20` (URL-encode `q`) |
| One article, its translation and brief | `GET /entries/<id>` |
| Which sources exist | `GET /sources` |
| My stars / history / highlights | `GET /me/starred`, `/me/history`, `/me/annotations` (token) |
| My translations / briefs / conversations | `GET /me/assets?type=translation\|onepage\|chat` (token) |

## Reading the results

- Entry fields: `id`, `title`, `titleZh`, `summary`, `summaryZh`, `url` (Namoo page), `originalUrl`, `source.name`, `publishedAt`, `assets.translation`, `assets.onepage`.
- `GET /entries/<id>` adds `translation.paragraphs` (Chinese text; with a token each paragraph also has `source`) and `onepage` (thesis, keyPoints, evidence, implications, questions). With a token it also returns `content` (original plain text); `contentLimited: true` means the daily full-text quota is used up.
- A digest returns `issue.overview`, `themes`, and `events`; each event has `summary`, `whySelected` and `sources` with links.
- Search covers recent entries only; for older material browse past digests.

## Answering

- Answer in the user's language. Summarize; do not paste whole translations or originals.
- Cite each item with its `url` and name the original source (`source.name` or `sourceName`).
- Errors come as `{"error":{"code","message"}}`. On `rate_limited` (HTTP 429) wait for `Retry-After` seconds; do not loop. Limits: 60 requests/min anonymous (20 searches), 120/min with a token.

## Terms

Free for personal and non-commercial use with attribution to Namoo Reader. Commercial use, resale, mirrors or bulk redistribution need prior authorization: https://rss.namooca.com/developers#terms
