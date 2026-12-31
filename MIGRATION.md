# Migration to re-runes and torioki

## Status: in progress (resumed on the SSD, repository at `C:\work\chartbrew`)


Plan: `D:\work\small\re-runes\notes\PLAN-migrations.md`. Branch: `re-runes` (not pushed). No app code has changed.

Done:
- G1: the app runs with its own database and Redis, and `seed.mjs` seeds it.
- G2: `MIGRATION-BASELINE.md`.
- G3: 20 smoke flows passed three times in a row on the unchanged client (3 are `test.fail`, one per app bug below).
- G4 inventory: `MIGRATION-INVENTORY.md` (from static analysis and grep; no tests run).
- X14 (tests under `node --test`): a workaround works, 4/4 in three runs outside the repo. Copy in `scripts/migration/x14/`.
- Findings C-1 to C-3: `MIGRATION-FINDINGS.md`.

Not verified:
- `scripts/migration/x14/` was not run from its place in the repo (it needs its own dependencies).
- C-1 to C-3 have no failing test in the fork yet.

Next step: C1, then C2 (plan).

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

Smoke flows (API running, client on 3200; set `CB_CHROMIUM` if Playwright's own browser is not installed):

    node server/node_modules/@playwright/test/cli.js test -c scripts/migration/playwright.config.js --output <a temp folder>

## App bugs found before the migration (present on `master`)

1. A pin made while the page loads disappears from the screen: two `relog()` calls (`Main.jsx`, `UserDashboard.jsx`) and the
   last answer replaces the whole user (`slices/user.js`). The port should not copy this.
2. A pinned dashboard cannot be deleted: `DELETE /project/:id` answers 400 (foreign key from `PinnedDashboard`), and the
   client shows nothing.
3. Saving a Postgres connection without certificates sends a `/files` request that answers 400, while the success message
   appears (`postgres-connection-form.jsx`, `ConnectionWizard.jsx` ignores the result).

Also seen, server side, no test: deleting a dashboard or dataset leaves `ProjectRole` and `DataRequest` rows, and
`CleanChartCache.js` appears to delete entries younger than 23 hours.

