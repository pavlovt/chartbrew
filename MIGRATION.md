# Migration to re-runes and torioki

## Status: in progress (resumed on the SSD, repository at `C:\work\chartbrew`)


Plan: `D:\work\small\re-runes\notes\PLAN-migrations.md`. Branch: `re-runes` (not pushed). No app code has changed.

Done:
- G1: the app runs with its own database and Redis, and `seed.mjs` seeds it.
- G2: `MIGRATION-BASELINE.md`.
- G4 inventory: `MIGRATION-INVENTORY.md` (from static analysis and grep; no tests run).
- X14 (tests under `node --test`): a workaround works, 4/4 in three runs outside the repo. Copy in `scripts/migration/x14/`.
- Findings C-1 to C-3: `MIGRATION-FINDINGS.md`.

Half-done:
- G3: 17 smoke flows in `scripts/migration/smoke.spec.js`, not yet run.

Not verified:
- `scripts/migration/x14/` was not run from its place in the repo (it needs its own dependencies).
- C-1 to C-3 have no failing test in the fork yet.

Next step: G3, the smoke flows three times in a row, before any app change.

## How to run

Database and Redis (ports 3232 and 3279; `docker compose ... stop` keeps the data):

    docker compose -p mig-chartbrew -f scripts/migration/docker-compose.yml up -d

Once, after the containers are first created: copy `scripts/migration/env.example` to `.env`, `npm ci` in `server` and `client`
(with `CB_SKIP_PLAYWRIGHT_INSTALL=1`), and `npm run db:migrate` in `server`.

API (port 3201), in `server`:

    NODE_ENV=development node index

Client (port 3200), in `client`:

    cp ../.env .env && npm run prepareSettings && npx vite

Seed data (API running):

    node scripts/migration/seed.mjs
