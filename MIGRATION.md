# Migration to re-runes and torioki

## Status: paused on 2026-12-31 at the owner's request

Do not resume until the owner or the coordinator says so. `npm ci` in `server` has been stopped by a pause three times, so `server/node_modules` is still half-written; it needs one uninterrupted run. Nothing else changed.

Plan: `D:\work\small\re-runes\notes\PLAN-migrations.md`. Branch: `re-runes` (not pushed). No app code has changed.

Done:
- G4 inventory: `MIGRATION-INVENTORY.md` (from static analysis and grep; no tests run).
- X14 (tests under `node --test`): a workaround works, 4/4 in three runs outside the repo. Copy in `scripts/migration/x14/`.
- Findings C-1 to C-3: `MIGRATION-FINDINGS.md`.
- `client/node_modules` is installed (`npm ci` finished, 360 packages, 33 minutes).

Half-done:
- **`server/node_modules` is half-written** (`npm ci` was stopped). Run `npm ci` in `server` again; it replaces the folder.
- G1: containers, env file and seed script are written; the app has never been started.
- G3: 17 smoke flows in `scripts/migration/smoke.spec.js`.

Not verified:
- `seed.mjs` was never run; its request shapes are guesses from the server code.
- The smoke flows passed `node --check` only; several selectors are guesses.
- The client install was not tried (no lint, test or build run).
- `scripts/migration/x14/` was not run from its place in the repo (it needs its own dependencies).
- C-1 to C-3 have no failing test in the fork yet.

Next step (finish G1):
1. In `server`: `CB_SKIP_PLAYWRIGHT_INSTALL=1 npm ci` (slow: D: is a hard disk, do not kill it).
2. Start the containers (below), copy `scripts/migration/env.example` to `.env`, run the server (port 3201) and client (3200).
3. `node scripts/migration/seed.mjs`, fix it, check the app in a browser, then G2 baseline and G3.

## How to run

Database and Redis (ports 3232 and 3279; `docker compose ... stop` keeps the data):

    docker compose -p mig-chartbrew -f scripts/migration/docker-compose.yml up -d
