# Migration findings: Chartbrew

Versions: @re-runes/react 0.19.0, torioki 0.31.1. Kinds: bug, cannot replace, rough.

Each finding has a test that fails for the reason given, in `client/test/findings/`. They are not in `npm test`: run them with
`npm run test:findings` in `client` (14 tests, 14 fail).

## C-1 (cannot replace): no way to run a rune file under Node

- Library: re-runes. App: `client/`, 58 tests run with `node --test` and no bundler.
- Smallest input: `node filter.rune.js`, a file with `import { $state } from "@re-runes/react"` and `export const filter = $state({})`. It throws "$state ran without being compiled". There is no Node loader and no public synchronous transform. The only public way in is the `transform` hook of the rollup plugin, which is async, so it cannot be used from `module.registerHooks`.
- Failing test: `client/test/findings/c1-rune-file-under-node.test.js`.
- Blocked: no. Worked around with an 80-line `vm` loader, `client/test/rune-loader.mjs`, which drops source maps. A test loads a rune file with it and names the fakes for the imports (`client/src/api.rune.test.js`).
- Change that would make it possible: a `@re-runes/react/node` loader, or a public synchronous `transform(code, filename)`.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-2 (rough): a test cannot say that it is a browser

- Library: re-runes (and torioki). Server detection is `typeof document`, read once at import.
- Smallest input: without `document`, `await todos.load(); todos.current` of a bound resource gives its `initial`.
- Failing test: `client/test/findings/c2-test-is-not-a-browser.test.js`.
- Blocked: no. The loader defines a stub `globalThis.document` before the libraries load. See C-6 for what torioki needs beside it.
- Change: a documented test switch, or a paragraph on Node tests in the docs.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-3 (rough, maybe by design): `loading` stays true after `load()` of a resource nobody follows

- Library: re-runes. `await todos.load()` on an unfollowed bound resource: `current` has the data and `loading` is `true`.
- Smallest input: `await todos.load(); todos.loading` with the default `staleTime` of 0. With `staleTime: Infinity` it is `false`.
- Failing test: `client/test/findings/c3-loading-after-load.test.js`.
- Blocked: no. The resources of the port have `staleTime: Infinity` for another reason (they ask only when the app asks, as the thunks did), so the flag is right there.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-4 (rough, docs): `refetch()` and `invalidate()` give nothing, and the docs read as if they gave the answer

- Library: re-runes (`docs/resource.md`, "Reading the result"). App: any read thunk whose caller used the payload.
- What happened: the table says of `refetch()` "The promise ends with the answer, and never rejects". It resolves with `undefined` (the type is `Promise<void>`), for a bound resource and for a plain one. In a JavaScript app nothing says so: the port first returned `refetch()` to the caller of a read.
- Smallest input: `await todos.refetch()` of a resource that a component shows.
- Failing test: `client/test/findings/c4-refetch-gives-nothing.test.js`.
- Blocked: no. A read that the app asks for uses `load()`, which gives the data, and `load({ throw: true })` where the caller had `.unwrap()`.
- Change: say "ends when the answer has come" in the docs, or let it resolve with the data as `load()` does.
- Status (2027-01-01, local builds `fixes-0101`): open. `refetch()` and `invalidate()` of a bound resource now ask the server, and still give nothing.

## C-5 (cannot replace): `.unwrap()` of a write has no counterpart in `action`

- Library: torioki (`action` of `torioki/re-runes/react`). App: 65 `.unwrap()` in `client/src`, first met in `components/SavedQueries.jsx`.
- What happened: `run()` never rejects and gives `undefined` on a failure, and `error` is "what the run that was started last threw". A caller in a `try` has to read `action.error` after `await run()`. If a later run started meanwhile, the failure of the first is nowhere: its caller gets `undefined` and no error, and goes on as if the write had succeeded.
- Smallest input: `const first = add.run("slow"); const second = add.run("quick")`, where the first answers 403 after the second answered 200. `await first` is `undefined` and `add.error` is `undefined`.
- Failing test: `client/test/findings/c5-failed-write-is-lost.test.js`.
- Blocked: no. Worked around by `write()` in `client/src/api.rune.js`: it wraps an `action`, catches the failure of each run inside the write and rethrows it from `unwrap(input)`. Tested in `client/src/slices/savedQuery.rune.test.js` (a write that fails while a later one succeeds).
- Change that would make it possible: a second method on an action that rejects (`add.runOrThrow(input)`), or an option `run(input, { throw: true })`, as `load({ throw: true })` of a resource has.
- Status (2027-01-01, local builds `fixes-0101`): fixed, `run(input, { throw: true })`. The workaround in `write()` is removed and the test uses the option.

## C-6 (rough): torioki needs a `window` where re-runes needs a `document`, and warns in a test

- Library: torioki (`inBrowser()` in `cache.js`). App: every Node test of a rune file with a write.
- What happened: with the `document` stub of C-2 a bound resource keeps its answers, and an action that nothing follows has no `pending` and no `error`: torioki takes the client for one that visitors share. With a `window` defined too it works, and torioki then warns "a window and a document are defined, so this client counts as one visitor's" unless `NODE_ENV` is `test`, which `node --test` does not set.
- Smallest input: `globalThis.document = {…}` and no `window`; `await add.run("Milk")` against a 403; `add.error` is `undefined`.
- Failing test: `client/test/findings/c6-window-for-torioki.test.js`.
- Blocked: no. The loader sets `globalThis.window` and `process.env.NODE_ENV = "test"` beside the `document`.
- Change: one documented test switch for both libraries (see C-2), or the same rule in both.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-7 (rough): `set()` after a write comes too late to stop the request that the write started

- Library: torioki with re-runes (`resource` of `bind(api)`, the drop that a write makes). App: `client/src/slices/savedQuery.rune.js`, and every write thunk whose `fulfilled` case patched a list.
- What happened: `const saved = await api.post(url, data); list.set([...list.current, saved])` is how a reducer's patch is written. The write drops the path when its answer comes, and a resource that a component reads asks for the list again at once. The `set()` on the next line aborts that request a few milliseconds later. In the browser every save and delete sent a `GET /team/2/savedQuery` that was cancelled (`net::ERR_ABORTED`); the server still runs the query. Redux sent none.
- Smallest input: a resource that is read, `await api.post("/todos", …)`, then `todos.set(…)`. The requests are GET, POST, GET (aborted).
- Why a test did not see it: with `Response.json()` as the fake answer the `set()` runs before the request leaves. It shows when the body comes after the status, as over a network: `json()` in `client/test/network.mjs`.
- Failing test: `client/test/findings/c7-set-after-write-races-the-drop.test.js`.
- Blocked: no. Each write of the slice passes `{ invalidates: false }` and patches the list itself.
- Change: let the body of an `action` (or a write option, `api.post(url, data, { update: (answer) => … })`) patch a resource before the drop runs, so that a patched path is not asked for again; or say in the docs of `set()` that a write before it needs `invalidates: false`.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-8 (rough, dev only): a warning in the dev server that a component does not follow state which it does follow

- Library: re-runes (`warnUnfollowed`, development only). App: `client/src/components/SavedQueries.jsx` with `client/src/slices/savedQuery.rune.js`.
- What happened: when the dataset page is first shown, the dev server logs once: "re-runes: a component read `team_id` of shared state while rendering, but it does not follow that state, so it will not update when it changes." `team_id` is a field of `asked`, a `$state` that the rune file does not export; only the source function of the resource reads it. The component reads the resource (through `selectSavedQueries()`, or `savedQueries.current` directly: the warning is the same), and it does update when the list changes: the smoke flow of saved queries passes on the production build.
- Smallest input: not reduced. Suspected: the source function of a bound resource runs for the first time inside a render and its read of private `$state` is counted as a read of the component.
- Cause found (B5): the stacks of the reads are `resource.initial` in the rune file, under a selector called by a component that renders. Seen also for `teams`, `members` and the `team_id` of connections and integrations, on `/dashboards`, from `Main`, `UserDashboard`, `DashboardList`, `TopNav`, `ProjectForm` and `AiModal`.
- Failing test: none. The client has no DOM test runner, and the warning needs a rendered component. Seen with `npx vite` on `/datasets/<id>`.
- Blocked: no. The production build does not warn.
- Change: do not count what a resource's source reads as a read of the component that reads the resource.
- Status (2027-01-01, local builds `fixes-0101`): fixed. No "does not follow" warning on seven pages of the dev server.

## C-9 (not covered): reads of one resource that run at the same time all give the last answer

- Library: torioki (`load()` of a bound `resource`), through `read()` in `client/src/api.rune.js`. App: `getChartTemplate`, dispatched with `Promise.all` once for each template, with `.unwrap()` (`sources/jira/jira-template-setup.jsx`, `sources/stripeOfficial/stripeOfficial-template-setup.jsx`).
- What happened: a resource has one source. Each `read()` writes its input there before the load of the one before has answered, so the first caller gets the answer of the last one. With the thunk each caller got its own template.
- Smallest input: `Promise.all([getTodos.unwrap("first"), getTodos.unwrap("second")])` gives the answer for "second" twice.
- Failing test: `client/test/findings/c9-parallel-reads.test.js`.
- Blocked: no. `getChartTemplate` is a `write()` around `api.get` with `active` in `$state`, so each caller gets its own answer (`client/src/slices/chartTemplate.rune.js`, tested in `chartTemplate.rune.test.js`); the pattern has a row for it. The failing test stays: `read()` still cannot do this.
- Answer of the maintainer: `keyed(make, { max })` of `@re-runes/react/reactivity`, one resource for each key (tarballs of `C:\work\builds`). Tried with `of(slug).load()`: many keys at once each give their own, one key twice shares one request, a resource with a request running is not evicted at `max`, and a failed load is asked for again. `getChartTemplate` does not use it: a sign-out during the load resolves the caller with `undefined` (C-12), where the `write()` gives it its template (tested in `chartTemplate.rune.test.js`), and the app keeps nothing between two reads of a template, so the `write()` is also the smaller code. `getIntegration` is not this case: it puts its answer into the list.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails. `keyed` (now without C-12) was not tried again.

## C-10 (not covered): a patch with `set()` while the list loads drops the load

- Library: torioki with re-runes (`resource` of `bind(api)`). App: `client/src/slices/connection.rune.js`, `savedQuery.rune.js`, `integration.rune.js`.
- What happened: `set()` says "this is the answer" and drops a request that runs. A reducer patched the list, and the load that ran replaced it afterwards. `ConnectionWizard.jsx` asks for the list and for one connection at once: with `set()` the list stayed at that one connection.
- Smallest input: a resource that loads, then `todos.set([item])` before the answer. The answer of the server is never shown.
- Failing test: `client/test/findings/c10-set-drops-the-load.test.js`.
- Blocked: no. `patch()` in `client/src/api.rune.js` uses `update()` while the resource loads, `set()` otherwise. `update()` alone does nothing when no answer is kept (a first load that failed). The writes of `connection`, `savedQuery` and `integration` use it, each with a test (`alert` and `template` since C-17; the first load: C-18).
- Change: nothing in the library may be needed; a single call that changes what is kept or makes it, and leaves the load running, would avoid the `loading` test in the app.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-11 (rough): whether `$state` follows the object it was given depends on what was read

- Library: re-runes (`$state`). App: none; seen with random runs of the rune files of `dataset`.
- What happened: `$state` keeps the object it is given and copies a part of it when that part is first read. Until then, a caller that changes the answer it got changes the state too, and nothing is told; the changed value shows up at some later write. After the read, the same change is not in the state. `coming-from-zustand.md` says "An object you keep a reference to after putting it into state is not the state", which holds only for what was read.
- Smallest input: `box.data = answer; answer[0].name = "x"; box.data[0].name` gives `"x"`, or the old name if `box.data[0].name` was read before the change.
- Failing test: `client/test/findings/c11-state-follows-the-source-until-read.test.js`.
- Blocked: no. No caller changes the answer of a thunk: Redux froze it, so a change threw. With the rune files it no longer throws.
- Change: say it in the docs, and in development warn about it or freeze the given object.
- Status (2027-01-01, local builds `fixes-0101`): documented by the library as its behaviour; the test still fails.

## C-12 (bug): a `load()` that `clear()` cuts off resolves with `undefined`, also with `{ throw: true }`

- Library: re-runes (`load()` of a `resource`, so also of `keyed` and of `bind(api)`). App: none with `keyed`; `read().unwrap()` of `client/src/api.rune.js` goes through this `load()`.
- What happened: `clear()` (or the `clear()` of a group) while a load runs: a resource that nothing reads resolves the promise with `undefined`. The docs give `undefined` with `throw: true` to an idle source only. When the next user has asked for the same key before the old promise ends, the caller from before the sign-out gets that new answer.
- Smallest input: `const answer = userOf.of(1).load({ throw: true }); group.clear(); await answer` gives `undefined`.
- Failing test: `client/test/findings/c12-clear-during-load.test.js`.
- Blocked: no. The app does not use `keyed`.
- Change: reject with an abort error, and do not give a caller from before the `clear()` an answer asked for after it.
- Status (2027-01-01, local builds `fixes-0101`): fixed (0.20.1), its test passes.

## C-13 (bug): a `load()` whose last reader leaves resolves with `undefined` or `initial`, also with `{ throw: true }`

- Whose: the library's (re-runes, `load()` of a `resource`, so also of `bind(api)`). Same family as C-12, another way in: here a component unmounts.
- What happened: when the last component that reads the resource unmounts, the request is aborted (documented), and the promise of a `load()` that waits for it resolves as if there was an answer: with `undefined`, or with the `initial` of the resource (`[]`), which looks like an empty list from the server. The docs give `undefined` to an idle source or a failed request, and say that `throw: true` rejects with what the request threw. With Redux the thunk went on and gave the data.
- Smallest input: `const leave = follow(() => todos.current); const answer = todos.load({ throw: true }); leave(); await answer` gives `[]`.
- Failing test: `client/test/findings/c13-last-reader-leaves-during-load.test.js`.
- Blocked: no. The callers of `read()` that use the answer read `teams`, which `Main.jsx` always reads; the others look at the state, which is asked for again when a reader comes back.
- Change: reject with an abort error (with `throw: true`), or let the request of a `load()` that somebody waits for end.
- Status (2027-01-01, local builds `fixes-0101`): fixed, its test passes.

## C-14 (the port's mistake, fixed): the dataset lists were in a deep `$state`

- Whose: the port's. `state.md` of re-runes says to use `$state.raw` for large data that is replaced rather than changed, and the pattern table of `MIGRATION.md` says it for the charts; `slices/dataset.rune.js` did not.
- What happened: a deep state makes a copy of every part of the list when it is first shown. 10,000 datasets took 208 ms to mount in the attack page (Redux: 23 ms) and 250 to 281 ms on `/datasets` from the answer to the screen (`master`: 59 to 63 ms). The datasets also hold the result rows of their requests.
- Fixed: both lists are `$state.raw`, and frozen all the way down as Redux had them (`client/src/modules/freeze.js`), because of C-15. The attack page mounts in 15 ms and changes a row in 1.9 ms (Redux: 7 to 9 ms). `/datasets` shows the list in 101 to 109 ms; what is left of the difference was not looked for.
- Test: "the lists hold the objects of the answers themselves, not copies" in `client/src/slices/dataset.rune.test.js`; it failed before the fix.

## C-15 (bug): a component that reads a large `$state.raw` value through a function goes through all of it on each render

- Whose: the library's (re-runes, `frozenView()`, run on what a function gives to a render). `state.md` says "`$state.raw` is not deep".
- What happened: the result of a selector is searched for state at every depth on every render, also when it did not change. Beside an unchanged raw list a render takes 28 ms with 10,000 small rows and 411 ms with 100,000 (10 rows: 0.2 ms; production build, `scripts/migration/attacks/b1/raw`). Every selector of the app is such a function.
- Smallest input: `let rows = $state.raw([]); const selectRows = () => rows;` and a component that reads `selectRows().length`.
- Failing test: `client/test/findings/c15-raw-state-is-walked-each-render.test.js`, which counts how often a row is looked into.
- Blocked: no. A frozen value is not searched: with `Object.freeze(list)` the 100,000 rows take 0.0 ms. The dataset lists are frozen (C-14). The charts were measured in B5 and are frozen now: on a dashboard of three charts with 0, 1,000 and 10,000 added rows each, one load and ten resizes spent 9, 54 and 436 ms searching the chart list (54 searches), and 0 ms with the frozen list (`slices/chart.rune.js`).
- Change: keep the answer of the search per object, or do not search what comes from `$state.raw`; until then say in `state.md` to freeze a large raw value.
- Status (2027-01-01, local builds `fixes-0101`): fixed for lists that did not change, by the code and the release note of the library. Objects are still walked on each render, and selectors of the app give objects, so `modules/freeze.js` stays. The test looks at a first render only, so it still fails and does not check the fix.

## C-16 (the port's mistake, fixed): a page of HTML with the status 200 became the list, and the app fell over

- Whose: the port's. `calls.md` of torioki says that a body is read by its content type, and to set `responseType: "json"` on a client whose answers are all JSON.
- What happened: a proxy, a sign-in page after a redirect or a captive network answers `GET /team` or `GET /team/:id/connections` with HTML and 200. The string became the list: "Unexpected Application Error! x.find is not a function", and it stayed after the network was right again. `response.json()` of the thunk failed, and Redux kept the list.
- Fixed: `responseType: "json"` on the client of `client/src/api.rune.js`. `request()` gives the `Response` as before.
- Test: "a page of HTML with the status 200 is a failure" in `client/src/api.rune.test.js`; it failed before the fix. In the browser: `scripts/migration/attacks/b3/sweep.mjs`, fault "page of HTML".
- Not the same as `master`: `getTeams` there also refused JSON that is not a list. The source of a bound resource has no place for such a check, so `{}` with the status 200 would still be taken.

## C-17 (the port's mistake, fixed): an alert or a template made while its list loads dropped the load

- Whose: the port's. C-10 again: `slices/alert.rune.js` and `slices/template.rune.js` still patched with `set()`, not with `patch()`.
- What happened: a chart is opened on a slow network and an alert is made before the alerts have come. The load was dropped, and the list held the new alert alone, beside those of the chart shown before. In Redux the list came.
- Fixed: both use `patch()`.
- Test: "an alert made while the list is loaded again keeps the list, and the load goes on" in `client/src/slices/alert.rune.test.js`, and "a template made while the list is loaded again does not drop the load" in `template.rune.test.js`; both failed before the fix.

## C-18 (the port's mistake, fixed): a patch during the first load of a list was not shown, and was lost if the load failed

- Whose: the port's, in `patch()` of `client/src/api.rune.js`, the workaround of C-10. `resource.md` says of `update()`: "Without an answer it does nothing."
- What happened: during the first load for a team or a chart there is no answer to change, so `update()` did nothing: the server had saved the item, and it was not on screen until the list came, and never if the list failed (offline, 429, 500). Redux showed it at once and kept it.
- Smallest input: `getChartAlerts.run(chart)`, then `createAlert.run(…)` answers, then the list fails: `selectAlerts()` was `[]`.
- Fixed: where `update()` had nothing to change, `patch()` sets the list and asks for it again. This costs one aborted `GET`, at most once for each first load, and the new answer is from after the write. The caller of the first load gets the new answer.
- Test: "an alert made during the first load shows at once, and the list still comes" and "… that then fails is not lost" in `client/src/slices/alert.rune.test.js`; both failed before the fix.

## C-19 (rough): an answer with no body is `undefined`, also with `responseType: "json"`

- Whose: the library's (torioki). `calls.md` has it in its table ("no body … an empty JSON body: `undefined`"), but next to "`res.json()` failed on it", which is why `responseType: "json"` is there, and an empty answer passes that check.
- What happened: `GET /team/:id/connections` or `/integration` answered with a 204 (or a 200 cut off before its body) makes `current` of a resource `undefined`, in spite of its `initial`: "Unexpected Application Error! Cannot read properties of undefined (reading 'find')", until the page is loaded anew. With Redux `response.json()` failed and the list stayed.
- Smallest input: `createClient({ responseType: "json" })` and `api("/todos")` against an empty 200 gives `undefined`.
- Failing test: `client/test/findings/c19-empty-body-of-json.test.js`.
- Blocked: no. An `onResponse` hook in `client/src/api.rune.js` refuses an empty answer to a `GET`. It reads the first part of a clone, because the `content-length` is gone from an answer that torioki keeps. Tested in `client/src/slices/connection.rune.test.js`.
- Change: let `responseType: "json"` given by hand refuse an empty 200, or give a resource its `initial` for no body.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-20 (the port's mistake, fixed): an answer that came after the user had left was kept

- Whose: the port's. `clearVisitor()` empties the resources and the state, but only `project`, `chart` and `dataset` looked whether the user was still there when an answer came. 24 of 139 operations put a late answer back (`attacks/b4/late.mjs`): the user, the active team, a connection, an integration, a template.
- What happened: five of them sign in, and wrote the cookie again. "Sign out" while a sign-in check (`relog`) was on its way, with a login page that took 2.5 s: the first user was signed in again. `master` does the same (App bugs, 11), and never cleared more than the user.
- Fixed: `clearVisitor()` in `client/src/api.rune.js` aborts every request of the user who leaves. Now 0 of 139.
- Test: "an answer that comes after clearUser signs nobody in" in `client/src/slices/user.rune.test.js`.

## C-21 (rough, docs): two accounts in one tab share the kept answers of a client

- Whose: the library's (torioki). The table in `re-runes.md` says of a `query`: "Two accounts in one tab: kept apart by the key of the cache". The key has a hash of the credential only for a call that sends another credential than its client (`cache.md`), not when the `headers` function of the client gives the token of another user.
- What happened: with a `staleTime`, the second user is given the answer of the first, without a request, if the token changes with no `api.invalidate()` between. Another tab that signs somebody else in does that. `api.peek()` gives it also with no `staleTime` (`attacks/b4/cache.mjs`).
- Smallest input: `createClient({ headers: () => ({ authorization: token }) })`, `api("/team", { cache: { staleTime: 60_000 } })`, change `token`, the same call.
- Failing test: `client/test/findings/c21-two-accounts-in-one-tab.test.js`.
- Blocked: no. The app sets no `staleTime` on a call, and each read of a slice asks again, so no screen was found that shows it. After a sign-out the cache is empty.
- Change: say in the table that it needs a `scope`, or put the hash of the client's own credential in the key in a browser too.

## Answers to the plan's guesses

- X14 (tests under `node --test`): a way that works, the loader of C-1. No fix in re-runes was needed to go on.
- X13 (no TypeScript), so far: the ESLint plugin runs inside oxlint as a JS plugin (`jsPlugins` in `client/.oxlintrc.json`, alias `re-runes`), and both rules report in `.jsx`: a factory, and a `resource(…)` of `bind(api)`, called in render, and a write to a snapshot in a handler. What it does not catch in JavaScript is in C-4.
- X15 (snapshots), so far: none of the 13 files that read the `ui` slice changes what it read, and `no-snapshot-mutation` reported nothing in them. `setActiveAiConversation(object)` does not change the object it was given when the state is updated later (tested in `client/src/slices/ui.rune.test.js`).
- `project` (C4), tried and held, so no finding: a patch with `update()` during a first load that then fails is kept; `cache: "no-store"` of a call reaches `fetch`; runs of one `write` at the same time each give their own answer; an abort through `signal` rejects with `AbortError`; `$state` is not touched when the object it was given is frozen (changed later: see C-11); `cloneDeep` of a snapshot can be changed. Random runs of the 20 thunks (2,135 calls, 648 groups at once, one in five refused) gave the same requests, answers and state in the Redux slice and in the rune files.
- `dataset` (C4), tried and held, so no finding: a `$derived` filter of a list and a nested list read in render keep their identity until they change, so an effect with them does not loop; answers out of order, for another team or after sign-out change nothing. Cost of a large result in deep `$state`: the first snapshot of 50,000 rows of 10 fields takes about 300 ms (1,000 rows: 13 ms), and later ones less than 1 ms, also after a change next to it. Random runs of the 24 thunks (four seeds, 15,917 calls, over 1,300 groups at once in each run, with refusals and network failures) gave the same requests, answers and state in the Redux slice and in the rune files.
- `chart` (C4), tried and held, so no finding: ECharts drew the same picture from a plain option, from one in `$state.raw`, from a frozen one and from a proxy of a deep `$state`, and changed none of them, also after a resize, a second `setOption` and a click on the legend (tried by hand with server rendering, not kept as a test); an effect that writes the raw list it reads runs again and ends; 20,000 writes one after the other to a raw list that nobody follows stay right; runs of a chart answered out of order, an aborted batch, and answers after sign-out change nothing (`client/src/slices/chart.rune.test.js`, `chart.loading.test.js`). Random programs of the 21 thunks and four plain changes (530 of 35 steps each, answers in any order, refusals, network failures, bodies that are not JSON, aborts) gave the same requests, answers and state in the Redux slice and in the rune files, except where the list held the same chart twice: a batch changed the first of the two in Redux, and now changes both.
- Status (2027-01-01, local builds `fixes-0101`): documented by torioki; the behaviour is the same and the test still fails.

## C-22 (rough): an edit of a rune file in the Vite dev server empties its state, and the page stays

- Library: re-runes (the Vite plugin). App: every `client/src/slices/*.rune.js`.
- What happened (B5): with the dashboard list open, an edit of `slices/project.rune.js` ran the module again with `data: []`. No reload, no error: the list was empty, also after leaving the page and coming back, because the list is loaded once. On a dashboard, an edit of `slices/chart.rune.js` took the charts away until the page was opened again. The edit of a component kept its state and the lists.
- Smallest input: a rune file with `const ui = $state({ data: [] })`, filled once by an effect of the app; change any line of the file.
- Failing test: `client/test/findings/c22-rune-edit-empties-the-state.test.js`, which looks for `import.meta.hot` in the output of the plugin.
- Blocked: no. Reloading the page brings the data back. The production build is not concerned.
- Change: keep the state of a rune file over a hot update, or have the plugin reload the page (`import.meta.hot.invalidate()`); say in `faq.md` what happens, which now speaks of components only.
- Status (2027-01-01, local builds `fixes-0101`): open, its test still fails.

## C-23 (the port's mistake, fixed): the Shopify link page reported a failed team load on every load

- App: `client/src/sources/shopify/shopify-link.jsx`. `getTeams.run()` answers the list itself; the page still read `result.payload`, as the thunk answered.
- Effect: "Could not load your teams." after a successful load; after a failed one the read of `undefined` threw and the spinner stayed.
- No test: the client tests do not load components. Not seen in the browser (the route leads to the login page without a Shopify code).
- Blocked: no.


## C-24 (bug): `load()` sends nothing when it moves the source to an answer that is kept and fresh

- Library: re-runes (`resource.load()`, with `staleTime`). App: every list read through `read()` with `staleTime: Infinity`; found by the review (R1).
- What happened: the chart editor went 1, 2, 1 and the alerts of chart 1 were not asked for again; the thunk asked each time.
- Smallest input: a resource with `staleTime: Infinity`; set the source to A, `load()`, B, `load()`, A, `load()`: two requests, not three.
- Failing test: `client/test/findings/c24-load-back-to-a-kept-answer.test.js`.
- Blocked: no. `read()` in `client/src/api.rune.js` calls `load()` once more when the first left nothing loading; test in `slices/alert.rune.test.js`.
- Change: `load()` should fetch whether or not the source moved, or the docs should say when it does not.
- Status (2027-01-01, local builds `fixes-0101`): fixed, its test passes. The second `load()` in `read()` is removed.

## C-25 (rough): torioki needs `AbortSignal.any` for a `timeout` and for the `signal` of a query

- Library: torioki. App: none today (no `timeout`, no query with a `signal`); found while fixing the app's own use of `AbortSignal.any` (R1).
- What happened: the port called `AbortSignal.any` for every request, so in Safari before 17.4, Chrome before 116 and Firefox before 124 no call was sent. torioki does the same in the two cases above, and its docs name no oldest browser.
- Failing test: `client/test/findings/c25-needs-abortsignal-any.test.js`.
- Blocked: no.
- Change: join the signals by hand where `AbortSignal.any` is missing, or say which browsers are needed.
- Status (2027-01-01, local builds `fixes-0101`): fixed, its test passes. `either` in `api.rune.js` stays, it is for the app's own call.
