# Security Policy

## Supported Versions

Namoo Reader is maintained from the `main` branch. Public reports should target the latest published code unless a release tag says otherwise.

## Reporting A Vulnerability

Please do not open a public issue for vulnerabilities or leaked credentials.

Report security issues privately to the maintainer:

- GitHub: [@nardinmarcus](https://github.com/nardinmarcus)
- Email: [nardinmarcus@gmail.com](mailto:nardinmarcus@gmail.com)
- Website: [rss.namooca.com](https://rss.namooca.com)

Include:

- A short description of the issue.
- Affected route, file, or deployment mode.
- Reproduction steps or a minimal proof of concept.
- Whether any secret, account, or private content may be exposed.

## Secret Handling

- Keep `.env`, `.env.local`, runtime SQLite files, cache files, logs, and screenshots containing secrets or private/runtime data out of Git.
- The repository intentionally ships only `.env.example` with empty key values.
- Server-side provider keys come from environment variables, or from the admin console, which stores them in SQLite encrypted with AES-256-GCM under `AI_SECRETS_KEY`. They are never returned by an API or logged.
- User-supplied AI keys are stored in browser localStorage and are sent only to the Namoo Reader backend for provider calls.
- Translations, published Onepages, and article chat messages are public assets; do not paste private keys or confidential content into them. Highlights and notes stay private to their author.

## Network Boundary

Namoo Reader rejects non-HTTPS AI base URLs and blocks localhost/private network AI base URLs. This reduces SSRF risk but does not replace normal deployment hardening.
