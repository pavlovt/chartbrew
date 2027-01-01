# Migration to re-runes and torioki

## Status: done. C1 to C6, the attacks B1 and B3 to B6, and the review R1 (repository at `C:\work\chartbrew`)

Plan: `D:\work\small\re-runes\notes\PLAN-migrations.md`. Branch: `re-runes`.

Done:
- G1 to G4: the app runs with its own database and Redis, `MIGRATION-BASELINE.md`, smoke flows, `MIGRATION-INVENTORY.md`.
- C1: `@re-runes/react` 0.19.0 and `torioki` 0.31.1 from npm. `reRunes()` is before `react()` in `client/vite.config.js`.
  The re-runes lint rules run inside oxlint (`jsPlugins` in `client/.oxlintrc.json`). One torioki client, `client/src/api.rune.js`,
  with the token from a `headers` function, and `bind(api)`. Rune files run under `node --test` through
  `client/test/rune-loader.mjs` (X14).
  `keyed` (local build in `C:\work\builds`) was tried for C-9 and not adopted (C-12); the client stays on the published versions.
  The C-12 test needs that build and otherwise fails because `keyed` is missing.

Slices: 0 in Redux,
12 moved (`alert`, `chart`, `chartTemplate`, `connection`, `dataset`, `integration`, `project`, `savedQuery`, `team`, `template`, `ui`, `user`).

- C5: every `fetch` to the API goes through the torioki client, mostly as `request()` of `api.rune.js`, which gives the
  `Response` as `fetch` did. Calls that had no token send `authorization: null`. Calls that named no `accept` now send
  `accept: application/json` (the logo and the snapshot image keep `*/*`). `api.fetch` calls `fetch` a moment later than a
  plain call, so two tests of `chart.loading.test.js` wait for it. The one raw `fetch` left is the news feed of
  `TopNav.jsx`, which is not the API.
- After C5: the `dataRequest`, `error` and `tutorial` reducers are removed. Nothing wrote `dataRequest` in the live app,
  nothing read `error`, and nothing used `tutorial`. With them went `client/src/actions/`, the other files of
  `client/src/reducers/`, `DatarequestModal.jsx` (imported by nothing), every `connect` and `useDispatch`, and the
  second store of `shopify-report-view.jsx`.
- The two class components are error boundaries that do not read the store: they are left as they are.

- C6: `@reduxjs/toolkit`, `react-redux`, `redux`, `redux-first-history`, `redux-logger`, `redux-thunk`, the `Provider`,
  the store and `client/src/reducers/` are removed. The numbers after the migration are in `MIGRATION-BASELINE.md`.
  `client/tests/fixtures/shopify-report.jsx` lost its store; the fake user and connections it put there were not read since
  those slices moved, and the page was not run.

A `pending` or `loading` flag of `read()` / `write()` read in a component is checked in the browser by the template smoke
flow (`CustomTemplates.jsx`).

The dataset smoke flow (`a dataset is created, its request runs with a variable, ...`) fails now and then with a page error
`Canceled: Canceled` thrown while the Monaco editor is disposed: 1 of 3 runs after C6, 1 of 8 on the commit before it.
Not investigated, and not tried on `master`.

No smoke flow reaches `containers/PrintView/PrintView.jsx`, `containers/Variables/Variables.jsx` (no page shows them) or
`containers/Dataset/DatasetBuilder.jsx`. `Chart.jsx` never calls the `onChangeOrder` that `ProjectDashboard.jsx` gives it,
so `changeOrder` has no smoke flow.

## Pattern: moving one slice

Worked examples, to read first: `client/src/slices/savedQuery.rune.js` (data of the server, thunks, `unwrap`, sign-out) with
`components/SavedQueries.jsx`, and `client/src/slices/ui.rune.js` (plain state) with its 13 readers. The helpers are in
`client/src/api.rune.js`. One slice is one commit.

### Steps

1. Write `client/src/slices/X.rune.js` with the same exported names as `slices/X.js` (no default export: nothing needs the reducer).
2. `git rm client/src/slices/X.js`.
3. In every file that imports the slice: the path gets `.rune`, and the calls change as in the table. Find them with
   `grep -rn "slices/X\"" client/src` and `grep -rn "state\.X\b" client/src`.
4. Remove `useDispatch` and `dispatch` where nothing is dispatched any more, also as a parameter passed down (lint says where).
5. Move the slice's tests (below), add the test file to `test:runes` in `client/package.json`.
6. In `client`: `npm test`, `npm run test:ai`, `test:onboarding`, `test:data-api`, `npx oxlint` (silent), `npm run build`; then the smoke flows.
   If no smoke flow touches the slice, add one to `scripts/migration/smoke.spec.js` first and run it on the code before the change.

### Old and new

| Redux | Rune file |
| --- | --- |
| `initialState` fields that the client owns | one private `const ui = $state({ … })`, never exported |
| reducer `name: (state, action) => { … }` | `export function name(payload) { … }`, the same body on the private state |
| `dispatch(name(payload))` | `name(payload)` |
| `selectY = (state) => state.X.y` | `export const selectY = () => ui.y` |
| `useSelector(selectY)` | `selectY()` in the component |
| `useSelector((state) => state.X.y)` | export a `selectY` from the rune file and call it |
| `createSelector(…)` | a private `const y = $derived(…)` and `export const selectY = () => y` (no moved slice has one yet: check the first with a test) |
| a field that a thunk fills from the server | a private `resource(() => asked.id && { url, query }, { initial, keepPrevious: true, staleTime: Infinity, groups: [visitor] })`, and a private `asked = $state({ … })` with the arguments of the last read |
| thunk that reads | `export const getX = read(data, (input) => { asked.id = input.id; })` |
| thunk that reads and whose answer goes to its caller (run several times at once, one item into a list, or nothing kept) | `export const getX = write((input) => api.get(url))`, which sets `$state` or `data.set(next)` where the reducer kept the answer: not a `resource`, so each caller gets its own answer (C-9) |
| `fulfilled` case that patches a list which may be loading at that moment | `patch(data, (list) => next)` of `api.rune.js`: `set()` drops a load that runs, and the list with it (C-10) |
| a call of someone who is not signed in | `headers: { authorization: null }` on the call: the client adds the token to every call (`slices/user.rune.js`) |
| thunk that does not look at the status, so the body of a refusal is its answer | `api.fetch(url, { cache: false, invalidates: false })` and `.json()` (`slices/connection.rune.js`); `testRequest` gives the `Response` itself |
| a slice still in Redux reads the state of the moved one | the rune file calls listeners, at once, on each change and `App.jsx` dispatches the value into that slice (`onCharts` in commit `274b172c`; none is left). Not `useSelector` over rune state: it keeps the old result |
| thunk dispatched and then aborted (`request.abort()`) | where the abort matters, an `AbortController` of the component, and its `signal` in the input of the `write` (`getProject`, `getReport`; `ProjectBoard.jsx`). A `signal` cannot be in the source of a `resource`. Else the write itself leaves out a late answer that no longer applies (`getTeam`) |
| a thunk that dispatches an action of a slice still in Redux | the rune file calls listeners, and `App.jsx` dispatches (as in the row above). Of a moved one: it calls the exported function (`setCharts` of `slices/chart.rune.js`) |
| a list of large plain objects that goes to `cloneDeep` or ECharts | `$state.raw` (`slices/chart.rune.js`): what is read is the object itself, not a snapshot. Nothing may change in place, each change is a new list, and a frozen list in the test shows it |
| a case that compares `action.meta.requestId` | `tracked()` of `slices/chart.rune.js` gives each run an id, to `pending` and to the end |
| a thunk that awaits a queue outside the slice and reads `getState()` | the queue is a private `Map` of the rune file (`saveChart` of `slices/chart.rune.js`) |
| a `fulfilled` case that changes the same item in two places | give each place a new object (`changeProject` of `slices/project.rune.js`): after `active = list.find(…)` both are one object, and a `push` on each adds twice |
| one `loading` / `error` for several thunks | `loading`: `a.pending \|\| b.pending`, `true` until the last one ends; `error`: a private `$state` that each operation empties when it starts and sets when it fails (`slices/chartTemplate.rune.js`). To keep the flags exactly as Redux had them: `tracked()` of `slices/project.rune.js`, or of `slices/dataset.rune.js` where a late answer for another team must change nothing |
| thunk that writes, with its `fulfilled` case | `export const createX = write(async (input) => { const answer = await api.post(url, body, { invalidates: false }); data.set(next); return answer; })` |
| `dispatch(thunk(input))`, result not used | `thunk.run(input)` |
| `await dispatch(thunk(input)).unwrap()` | `await thunk.unwrap(input)` |
| `.then((res) => res.payload)` / `res.error` | `run` gives the payload, or `undefined` after a failure; where the two branches differ use `unwrap(input).then(ok, failed)` |
| `state.X.loading`, `state.X.error` | `export const selectXLoading = () => data.loading`, `data.error`; of a write: `createX.pending`, `createX.error` |
| `extraReducers` for an action of another slice | the other rune file calls an exported function of this one. While the other slice is in Redux: no moved slice needs it (`logout` and `clearUser` call `clearVisitor()` themselves) |
| reset at sign-out | `groups: [visitor]` on each resource, and `onSignOut(() => { asked.id = null; })` for the source and the plain state |

Why these options, so do not drop them:
- `staleTime: Infinity`: a thunk asked the server only when it was dispatched. Without it a resource asks again each time a component mounts or the window gets focus.
- `keepPrevious: true`: Redux kept the list while the next one loaded, and after a failed load.
- `initial`: the value in `initialState`, so `selectX()` never gives `undefined`.
- `{ invalidates: false }` with `data.set(next)`: Redux patched the list from the answer and asked for nothing. Without the option every write sends a list request that `set()` then aborts (finding C-7). Use `set`, not `update`: `update` does nothing after a first load that failed.
- `patch(data, change)`, and never a bare `set()`, where the list may be loading (C-10, C-17, C-18).
- `responseType: "json"` and the `onResponse` hook of the client: an answer that is not JSON, or is empty, is a failure (C-16, C-19).
- `read` and `write` instead of `resource.refetch()` and a bare `action`: `refetch()` gives no data (C-4), and a failed write is lost when another started (C-5).

### Tests

- A reducer test `state = reducer(state, action(x))` becomes: load the rune file with `loader()` of `client/test/rune-loader.mjs`, call the functions, read the selectors (`client/src/containers/Ai/activeConversation.test.js`). One `loader()` is one fresh copy of the state.
- Data of the server: `loader({ "./config/settings": { API_HOST }, "./modules/auth": { getAuthToken } })`, a fake `globalThis.fetch` that receives a `Request`, and `follow(() => selectX())` of `client/test/follow.rune.js` as the component that reads. Answer with `json()` of `client/test/network.mjs`, not `Response.json()`, or the test misses requests (C-7). Assert the exact list of requests for each write.
- Cover what the slice did: nothing asked before the first read, one request per read, failed read, each write patching, failed write (`run` gives `undefined`, `unwrap` rejects), sign-out (`clearVisitor()`).

### What differs from Redux, and is accepted

- A failure is a `ToriokiError` with `status` and `data`; the thunks threw `new Error(response.status)` or a text. Check every `catch` that reads `error.message`.
- Before the first read (no source) `set()` shows the one answer, as Redux did. The next read loads the list.
- What a component reads from state is a read-only snapshot: copy before sorting or changing (`[...list].sort()`). `re-runes/no-snapshot-mutation` reports it in handlers.
- A change is heard at once, each one: three changes in a handler are three runs of an `$effect` (seen in `client/src/slices/ui.rune.test.js`; how often React renders was not measured).
- A flag that stayed `true` for ever because a thunk had no `rejected` case is not copied: `pending` ends when the write ends. Write each such place in the commit message.
- The dev server may warn that a component "does not follow" the private state of a resource's source (C-8). The page still updates.

### Stop and report, do not improvise

- A place the table does not cover: a thunk that dispatches other thunks or reads `getState()` of another slice, a slice still in Redux that listens to an action of the moved one, `createEntityAdapter`, a stream, an upload with progress.
- A behaviour that cannot be kept: write a finding in `MIGRATION-FINDINGS.md` (same fields) with a failing test in `client/test/findings/`, and leave the slice in Redux.
- Never change `server/`, never weaken a check or a smoke flow to pass.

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

## B1: attacks on the render

Scripts and how to run them: `scripts/migration/attacks/b1/` (`page/` is run over the rune files and over the slices of `master`,
`app.mjs` on the real app, `smoke.config.js` runs the smoke flows against another address).

| Case | Result |
| --- | --- |
| `StrictMode` on (it is on in `main.jsx`; it acts only in the dev server) | Holds. All smoke flows pass on the dev server. A read that an effect starts twice is one request (Redux: two). |
| React Compiler (not configured; added for the test, 225 components compiled, 227 left out by the compiler) | Holds, with a condition that is not of the port: with the default options `/datasets` throws, because the compiler reads `datasetToDelete.id` in render while it is `null`; the compiled source of `master` has the same read. With `enableTreatFunctionDepsAsConditional` the smoke flows pass, except one that failed once on an API answer of 22 s and passed when run again. Taken one by one, 239 components compile after re-runes and 240 without it. |
| A state change in a transition | Holds, as Redux: it shows at once, the old page stays, readers in one commit never differ, and a route that is still loading arrives. |
| Under a Suspense boundary, or in a hidden `Activity` | Holds, as Redux: a change made while the reader waits or is hidden is there when it shows, and later ones arrive. |
| Unmount while a request runs | The page holds: 8 pages left after 30, 120 and 300 ms showed what a fresh load shows. The request of a `resource` is aborted and asked for again (Redux let it end). The `load()` that waits for it gives a wrong answer: C-13. |
| 10,000 rows, one changed | One render of the list and of one row, as Redux. Time: C-14 (the port, fixed) and C-15 (the library). |

| 10,000 datasets, production build, median | `master` | before C-14 | now |
| --- | --- | --- | --- |
| Attack page: mount / one row changed | 19 to 25 / 7 to 9 ms | 208 / 18 ms | 15 / 1.9 ms |
| `/datasets`: answer to list on screen | 55 to 63 ms | 250 to 281 ms | 101 to 109 ms |
| `/datasets`: answer of a save to the changed row | 39 to 42 ms | 94 to 95 ms | 71 to 121 ms |

## B3: attacks on the network

Scripts: `scripts/migration/attacks/b3/`. `sweep.mjs` puts one fault at a time into each request of ten pages, `writes.mjs`
breaks writes, order, connection and session, `repeat.mjs` repeats the pins and gives the time of the API. All run on the port
and on a production build of `master` served at 3210, and compare what the two show. The API of the test took up to 33 s for
some writes, on both builds, so the scripts wait that long.

| Case | Result |
| --- | --- |
| One request of a page fails: 500, 401, 429, no network, a page of HTML with 200, no body (246 faults on ten pages) | 243 the same as `master`, during the fault and after it. HTML with 200 broke the app (C-16, the port, fixed before this count). The other 3 were lists with no body (C-19, the library); with the workaround all 41 faults of that kind are the same too. |
| Answers in the wrong order | Holds. Two dashboards changed quickly, there and back, and 24 changes of page with answers after 0 to 1.5 s end as on `master`. A list asked for again aborts the request before it, so the older answer cannot win. |
| A write is refused, then tried again: rename, pin and unpin, layout drag, order of the filters, variable, second of three deletes (401, 429, 500, no network, HTML) | Holds: what is shown goes back, or stays open for another try, and the second try is saved, as on `master`. |
| A write while its list loads | Broke: C-17 and C-18 (the port, fixed). |
| A page left while its write runs | Holds: the new name is in the list. |
| Offline and back | Holds, as Redux: seven pages offline, then the same seven as before. Nothing is asked for by itself when the network is back, on either. |
| 401, 429 or an abort for every request in the middle of the work | Holds, as Redux: 8 requests while broken on both, no request is repeated by itself (`retry-after` is not read), and all pages come back. |
| Ten components ask for the same list | At the same moment: one request (Redux: ten), also when it is refused with 429, and all ten get the answer. 20 ms apart, with an answer that takes 100 ms: ten requests, nine aborted, and the list shows after 428 ms, because each new request starts the wait again. No page of the app asks like that. |

## B4: attacks on the session

Scripts: `scripts/migration/attacks/b4/`. `session.mjs` changes the user, the token and the team in a browser and notes each
frame that shows a name of the first user; `public.mjs` opens the pages for visitors next to a session; both run on the port and
on a build of `master` at 3210. `late.mjs`, `team.mjs` and `cache.mjs` run the rune files under Node.

| Case | Result |
| --- | --- |
| Sign out in the menu, sign in as another user, seven pages | Holds, as `master`: nothing of the first on screen, no name or token in the storage. The keys `__cb_active_team`, `__cb_dashboard_visits_…` and `chart-creations:…` stay, with ids only (App bugs, 12). |
| An answer that comes after the sign-out | Broke: 24 of 139 operations kept it (two of the others send nothing in the test), and a late `relog` signed the first user in again (C-20, fixed). `master` still does it. |
| An invitation signs the first out, the second signs in, no reload | Holds. `master` goes on showing the team, dashboards and datasets of the first. |
| The token is gone, the app goes to the login page, the second signs in, no reload | **Fails, on `master` too** (App bugs, 9): the team, dashboards and datasets of the first stay on screen until a reload. |
| Another tab signs the first out and the second in | **Fails, on `master` too** (App bugs, 10): this tab keeps the lists of the first, and sends the token of the second. After a reload nothing of the first is left. |
| The token is renewed while requests are on their way | Holds: every later request has the new token, and the page is complete. |
| A dashboard is renamed elsewhere while this tab is open | As `master`: the list has the old name until the dashboard is opened. |
| Switch the team with slow answers of the first team | Holds on screen, also when its list of dashboards comes 6 s late. In the state, 22 of 135 operations add their late answer for the old team (`team.mjs`); the reducers of `master` that were read (projects, connections, integrations) do the same. |
| `/b/…`, `/report/…` and an embedded chart, public and private, as nobody, the first and the second user | The same on both: what is shown, which requests are sent and with whose token. An embedded chart sends none. Back in the app, the second user sees no chart of the public dashboard. |
| What torioki keeps | Empty after a sign-out. With a changed token and no sign-out it still has the answers of the first user (C-21); no screen was found that shows them. |

## B5: time and memory

| Attack | Result |
|---|---|
| 200 navigations, production build | Heap 21.2 to 25.9 MB, then 27.3 and 27.5 MB at 400 and 600. DOM nodes and listeners unchanged. No leak found. |
| Dev server: edit of a component that reads a rune | Shown at once, no reload, state of the component and the list kept. |
| Dev server: edit of a rune file | No reload, no console error, but its state is empty: the dashboard list stays empty until a reload, the charts until the dashboard is opened again (C-22). |
| Dev server: move of a rune file, 43 importers | The page reloads once, no console error. A later edit of the moved file behaves as above. |
| Source maps, `vite build --sourcemap` | An error thrown in `slices/project.rune.js` maps to its line (134). |
| Large `$state.raw` chart list (C-15) | 436 ms in 54 searches with 10,000 added rows a chart, 0 ms frozen. Fixed: the charts are frozen. |
| Dev server warnings "does not follow" | Cause found: the source function of a resource, run inside a render (C-8). |

## B6: a hunt by readers told nothing of the findings

| Found | Result |
|---|---|
| The Shopify link page says the teams could not load after every load (`sources/shopify/shopify-link.jsx`) | The port's mistake (C-23), fixed. Not seen in the browser. |
| An alert created just before switching charts is added to the other chart's list | On `master` too (by reading), App bugs, 13. |
| A failed load of a chart's alerts leaves the alerts of the chart before | On `master` too (by reading), App bugs, 14. |

Not read in full by the hunt: most of the `dataset`, `project`, `template`, `connection`, `team` and `publicDashboard` slices,
and most of the `.run` and `.unwrap` callers in the screens.

## Revalidation on the fixed builds (2027-01-01)

The client installs `@re-runes/core`, `@re-runes/react`, `@re-runes/transform` 0.20.1 and `torioki` 0.31.1 from
`C:\work\builds\fixes-0101` (`file:` entries in `client/package.json`): unreleased builds, so the branch installs only on
this machine until they are published. Then the entries go back to versions.

Client tests 273 of 273, oxlint and build clean, smoke flows 40 of 40. Fixed: C-5, C-8, C-12, C-13, C-24, C-25, and C-15
for lists. Removed from the app: the error capture in `write()` and the second `load()` in `read()`. Heap, times and
bundle sizes were not measured again.

## R1: independent review of the port

Verdict: a careful, faithful and well-tested port, with no visible regression in current Chromium. The answers to its remarks:

| Remark | Answer |
|---|---|
| `AbortSignal.any` stopped every request in Safari before 17.4, Chrome before 116, Firefox before 124 | Fixed (`either` in `api.rune.js`, with a test); torioki's own use is C-25. Not tried in a real old browser. |
| A list was not asked for again after going back to an earlier source | Fixed in `read()`, with a test; the library's side is C-24. |
| `unwrap` can resolve with `undefined` when the last reader leaves | The library's (C-13). Cannot happen in the app today. |
| A chart save in flight at sign-out was sent twice | Fixed (`api/chartHistory.js`); no test of its own. |
| Test gaps: `api.invalidate()`, `staleTime`, `keepPrevious` not noticed by a test; one abort assertion weaker | The no-reader path now has a test. The rest declined: the assertion follows a real change (`ProjectBoard.jsx`), the others are left as gaps. |
| Five workarounds, all commented and recorded | No change: C-5, C-10, C-15, C-18, C-19, C-20. |
| `cache: false`, `invalidates: false` and hand patches, not the style of the docs | Declined for a port (C-7). |
| Small things, the same on `master` | Declined. |

Not read by the review: about 100 of the 165 changed callers beyond a mechanical comparison.

## App bugs found before the migration (present on `master`)

1. A pin made while the page loads disappears from the screen: two `relog()` calls (`Main.jsx`, `UserDashboard.jsx`) and the
   last answer replaces the whole user (`slices/user.js`). The port should not copy this.
2. A pinned dashboard cannot be deleted: `DELETE /project/:id` answers 400 (foreign key from `PinnedDashboard`), and the
   client shows nothing.
3. Saving a Postgres connection without certificates sends a `/files` request that answers 400, while the success message
   appears (`postgres-connection-form.jsx`, `ConnectionWizard.jsx` ignores the result).

4. After "New Link" in the sharing drawer, "Open direct link" opens the token of the link before it until the new token has
   come: a deleted link gives the visitor 401 (`SharingSettings.jsx`; the smoke flow waits for the token).
5. A dashboard with shared filters cannot be deleted either: 400, foreign key (the smoke sweep removes the filters first).

6. A variable of a query that cannot be saved or removed says "Variable saved successfully" or "Variable deleted
   successfully" (`sql-builder.jsx`; the other builders have the same text and were not tried). The state is right: it is not
   changed (`attacks/b3/writes.mjs variable`).
7. When `GET /team` fails while the app starts, the loading screen stays, also after the network is back and on other
   pages, until the page is loaded anew (`UserDashboard.jsx`, `attacks/b3/sweep.mjs`).
8. A layout whose save is answered with HTML shows the text of the parser: "Unexpected token '<' … is not valid JSON".
9. After the token is gone (expired, or removed), the login page leaves the state as it was. Whoever signs in next without a
   reload sees the team, dashboards and datasets of the user before (`attacks/b4/session.mjs`, case `expired`). In the port,
   `clearVisitor()` before a sign-in of another user would be enough.
10. A tab does not notice that another tab signed somebody else in: it shows the lists of the first user with the token of the
   second. If it opens a dashboard, the 403 leaves the loading screen until a reload (cases `otherTabLists` and `otherTab`).
11. "Sign out" while `POST /user/relog` is on its way, with a slow login page: the answer writes the cookie, and the user is
   signed in again (case `lateRelog`). The port no longer does this (C-20).
12. Sign-out leaves `localStorage` as it is. By the code (not run), this includes `_cb_filters` (values of dashboard filters) and
   `reportPassword` (the password of a shared report, as plain text).
13. An alert created on one chart, with a switch to another chart before the answer, is added to the other chart's list
    (`slices/alert.rune.js`; `master` by reading, not run).
14. When the alerts of a chart fail to load, the alerts of the chart before stay on screen (`master` by reading, not run).

Also seen, server side, no test: deleting a dashboard or dataset leaves `ProjectRole` and `DataRequest` rows, and
`CleanChartCache.js` appears to delete entries younger than 23 hours.

