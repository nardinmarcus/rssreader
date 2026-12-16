## Summary

Describe the user-visible change and any migration or deployment notes.

## Verification

- [ ] `npm test`
- [ ] `npm run shell:check` (after editing versioned shell JS or CSS)
- [ ] `node --check server.js`
- [ ] `find lib scripts -type f -name '*.js' -print0 | xargs -0 -n1 node --check`
- [ ] `node --check public/app.js`

## Safety

- [ ] I did not commit `.env`, API keys, tokens, cookies, SQLite files, cache files, logs, screenshots, or `node_modules`.
- [ ] Public docs/examples contain placeholders only.

## Screenshots Or Output

Add current screenshots/API output only when relevant, and remove secrets first.
