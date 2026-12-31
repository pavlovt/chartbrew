# Migration to re-runes and torioki

## Status: C1 to C6 done, Redux is removed (repository at `C:\work\chartbrew`)

Plan: `D:\work\small\re-runes\notes\PLAN-migrations.md`. Branch: `re-runes` (not pushed).

Done:
- G1 to G4: the app runs with its own database and Redis, `MIGRATION-BASELINE.md`, smoke flows, `MIGRATION-INVENTORY.md`.
- C1: `@re-runes/react` 0.19.0 and `torioki` 0.31.1 from npm. `reRunes()` is before `react()` in `client/vite.config.js`.
  The re-runes lint rules run inside oxlint (`jsPlugins` in `client/.oxlintrc.json`). One torioki client, `client/src/api.rune.js`,
  with the token from a `headers` function, and `bind(api)`. Rune files run under `node --test` through
  `client/test/rune-loader.mjs` (X14).
  Since then `client/package.json` takes `torioki`, `@re-runes/react`, `core` and `transform` from the local tarballs in
  `C:\work\builds` (`file:../../builds/*.tgz`, with `overrides`), which have `keyed`. Their version numbers are the ones
  of npm, and npm warns about a peer dependency. They are outside the repository, so `npm install` works only on this
  machine (not in `Dockerfile` or CI) until the releases are on npm.
- C2: `savedQuery` and `ui` are rune files, and the pattern below. 22 smoke flows (2 added: saved queries; sidebar, feedback and chat).
- C3: `alert`, `chartTemplate`, `connection`, `integration`, `team`, `template` and `user`.
- C4, first of three: `project`, cut into `project.rune.js` (list, active one, layout), `projectFilters.rune.js` (variables,
  shared filters), `projectSharing.rune.js` (share links) and `publicDashboard.rune.js` (what visitors read; no state).
  30 smoke flows (4 added, first run on the Redux slice: filters and their order; share links and passwords; layout and
  report; a failed list and a quick change of dashboard).
- C4, second of three: `dataset`, cut into `dataset.rune.js` (list, responses, compile), `datasetRequests.rune.js` (data
  requests), `datasetVariables.rune.js` (variables) and `datasetIntelligence.rune.js` (no state). 33 smoke flows (3 added,
  first run on the Redux slice: the dataset editor with a variable and a failed query; a join; the list). One difference:
  a dataset that could not be saved ended the page, as `unwrap()` of Redux Toolkit gives a copy that is not an `Error` and
  `Dataset.jsx` put it in a message. `unwrap()` of `write()` gives the `Error`, and the page shows its messages.
- C4, third of three: `chart`, cut into `chart.rune.js` (list, one chart, the queue of saves), `chartData.rune.js` (runs,
  filters, the batch of a dashboard, export), `chartDatasets.rune.js` (the datasets of a chart) and `chartSharing.rune.js`
  (share links, what visitors read). The list is `$state.raw`. The bridges are gone: `publicDashboard.rune.js` and
  `project.rune.js` call `setCharts()`. 40 smoke flows (7 added, first run on the Redux slice: creation and saves; refresh, report,
  export and deletion; text widgets and a dragged layout; a filter answered out of order; a shared and an embedded chart with a
  password; the refresh of a public dashboard; a chart from the page of a dataset). One difference: a chart that could not be
  created from the page of a dataset ended the page, for the same reason as a dataset that could not be saved, and now the page
  shows its message (so that part of the flow could not run on the Redux slice).
- Findings C-1 to C-11 in `MIGRATION-FINDINGS.md`, with failing tests in `client/test/findings/` (C-8 has none).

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

Also seen, server side, no test: deleting a dashboard or dataset leaves `ProjectRole` and `DataRequest` rows, and
`CleanChartCache.js` appears to delete entries younger than 23 hours.

