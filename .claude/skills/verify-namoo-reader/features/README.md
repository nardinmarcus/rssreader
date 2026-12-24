# Namoo Reader verification map

The maintained source for verifying user-facing behavior. Read this index, then use the matching feature file as the recipe.

## Baseline preconditions

- `verify.mjs launch <run>` succeeded and `verify.mjs doctor <run>` reports `ok: true`.
- The instance is fresh. Steps change data, and registration (5 per hour) and link submission (6 per hour per user) are rate limited per instance.
- Never drive an instance this verification run did not start, and never production.

## Driving conventions

- `verify.mjs feature <run> <file name without .md>` runs all steps of a file in order. Steps share one browser page, so later steps rely on earlier ones.
- Each file starts by loading the page itself, so files can run in any order on one instance.
- To cover several files quickly, launch one run per file and run them in parallel, at most three at a time.
- To run one step alone, pipe its block to `verify.mjs browser <run>`.

## Proof and skip reporting

- Cite the feature ID, the entry point used and the evidence file.
- A step that cannot run is reported with the command tried and the unmet precondition. It is not covered by a different path.
- When a step fails, run `doctor` before blaming the app.

## Feature entry contract

An H1 title and one paragraph, then exactly four H2s: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify.mjs`, `Gotchas`. A step is a `- **Label.** action and expected result` bullet followed by one indented `js` block; `feature` depends on that shape.

## Features

- [Browse and read](./browse-and-read.md): list, categories, search, article, translation, 速览, star.
- [Private highlights](./highlights.md): select, annotate, reopen (also on a slow connection), privacy, delete.
- [Submit and moderate a link](./submit-and-moderate.md): reader submission, admin rejection and approval.
- [Curated periodicals](./periodicals.md): daily issue, reading through an issue, empty weekly.
- [Accounts and agent access](./accounts-and-agent-access.md): register, sign out, admin gate, API tokens, REST, MCP, Markdown.

Not mapped yet: AI generation (translation, 速览, article chat), admin source, user and site AI management, source catalog, contributors and `/assets`, PWA install and offline shell, mobile layout.
