# Operations notes

Current production runs **Namoo Reader** with Docker Compose from `/opt/rssreader` and exposes it through the existing reverse proxy at `https://rss.namooca.com`. `docker-compose.yml` is the only supported runtime; the earlier non-Docker systemd example has been retired.

The dated deployment notes from June and July 2026 and `qmreader.service` are preserved upstream QMReader history. They describe another maintainer's domains, paths, product name, and past deployments; they are not Namoo Reader production records and must not be rewritten as if those events happened on the current service.

[2026-11-22-source-ingestion-t9-acceptance-and-rollback.md](2026-11-22-source-ingestion-t9-acceptance-and-rollback.md) is a Namoo Reader record: local acceptance and rollback-drill evidence for PRD #26 / T9 (#35), run against isolated data only.

Selected periodicals run in production with `PERIODICALS_MODE=on`. [periodicals-shadow-verification.md](periodicals-shadow-verification.md) is the read-only verification procedure for periodical candidates; it never mutates production SQLite.
