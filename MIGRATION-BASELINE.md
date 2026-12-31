# Baseline before the migration

Measured on 2026-12-31 on branch `re-runes`, where `client/` and `server/` were identical to `master`
(3559e1a3). Windows 11, Node v26.15.1, repository on an SSD.

## Checks

| Check | Result |
|---|---|
| Client tests in the `test:*` scripts (10 scripts) | 183 passed, 0 failed |
| Client test files in no script (27 files) | 82 passed, 2 failed |
| Client lint (`oxlint`) | passes, no output |
| Client type check | none (JavaScript) |
| Client build | passes |
| Server `test:pure` | 1763 passed, 6 failed (4 of 169 files) |
| Server `test:database` | not run |

Failing before any change:

- `client/src/modules/chartRuntimeFilters.test.js` and `dashboardFilters.test.js` import `vitest`, which the client does not install.
- `server/tests/unit`: `advisoryTriage` (2, timeouts), `logoUploadSecurity` (1, expects a POSIX path),
  `sourceExecution` (2) and `sourceExecutionSources` (1, timeouts and order of records). Not checked on Linux or in a second run.

## Client bundle

| | Files | Raw bytes | Gzip bytes |
|---|---|---|---|
| All JS and CSS in `dist/` | 412 | 52,156,273 | 15,625,077 |
| Linked from `index.html` | 54 | 5,701,193 | 1,499,247 |

## Speed and memory (X18)

`node scripts/migration/measure.mjs` against `vite preview` on 3200, headless Chromium, seeded data.
If Playwright's own browser is not installed, set `CB_CHROMIUM` to one that is.

| Measure | Value |
|---|---|
| Time to the first chart on "Sales dashboard", new browser context (median of 5) | 1053 ms |
| Heap after a warm-up round, garbage collected | 19.6 MB |
| Heap after 200 more navigations between four pages | 23.7 MB |

One machine, other sessions running at the same time: treat differences under about 10% of the time as noise.

## After the migration (C6)

Measured on 2026-12-31 on branch `re-runes` after C6, same machine and methods.

| Check | Before | After |
|---|---|---|
| Client tests in the `test:*` scripts, without `test:findings` | 183 passed, 0 failed (10 scripts) | 261 passed, 0 failed (11 scripts) |
| Client test files in no script | 82 passed, 2 failed (27 files) | 78 passed, 2 failed (26 files) |
| `test:findings` (tests that fail on purpose) | none | 0 passed, 10 failed |
| `oxlint` | passes | passes |
| `oxlint -D no-undef` | not run | 10 errors, all `setImmediate` in test files |
| Client build | passes | passes |
| Smoke flows | | 39 passed, 1 failed (intermittent, see `MIGRATION.md`) |
| All JS and CSS in `dist/`: files, raw, gzip | 412, 52,156,273, 15,625,077 | 410, 52,231,418, 15,666,011 |
| Linked from `index.html`: files, raw, gzip | 54, 5,701,193, 1,499,247 | 52, 5,767,117, 1,537,018 |
| Time to the first chart (median of 5) | 1053 ms | 1046 ms |
| Heap after a warm-up round | 19.6 MB | 21.0 MB |
| Heap after 200 more navigations | 23.7 MB | 25.6 MB |

The two failures of the files in no script are the `vitest` imports of the baseline. `server/` is unchanged, so its tests
were not run again.

| Against `master` | Files changed | Lines added | Lines removed |
|---|---|---|---|
| `client/src` | 250 | 5,904 | 13,470 |
| `client/src/slices` | 49 | 3,557 | 6,288 |
| `client/src` without `*.test.js` | 225 | 3,877 | 13,116 |
| `client/src/slices` without `*.test.js` | 33 | 1,704 | 6,048 |
