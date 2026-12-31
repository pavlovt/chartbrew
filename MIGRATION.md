# Migration to re-runes and torioki

## Status: C1 done, C2 in progress (repository at `C:\work\chartbrew`)

Plan: `D:\work\small\re-runes\notes\PLAN-migrations.md`. Branch: `re-runes` (not pushed).

Done:
- G1 to G4: the app runs with its own database and Redis, `MIGRATION-BASELINE.md`, 20 smoke flows, `MIGRATION-INVENTORY.md`.
- C1: `@re-runes/react` 0.19.0 and `torioki` 0.31.1 from npm. `reRunes()` is before `react()` in `client/vite.config.js`.
  The re-runes lint rules run inside oxlint (`jsPlugins` in `client/.oxlintrc.json`). One torioki client, `client/src/api.rune.js`,
  with the token from a `headers` function, and `bind(api)`. Rune files run under `node --test` through
  `client/test/rune-loader.mjs` (X14).
- Findings C-1 to C-6, each with a failing test in `client/test/findings/`: `MIGRATION-FINDINGS.md`.

Slices: 12 in Redux, 0 moved.

Next step: C2 (`savedQuery`, then `ui`, and the pattern below).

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

Client tests, in `client`: `npm test`, and `npm run test:ai`, `test:onboarding` and `test:data-api`, which `npm test` leaves out.
The tests of the findings fail on purpose: `npm run test:findings`.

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

