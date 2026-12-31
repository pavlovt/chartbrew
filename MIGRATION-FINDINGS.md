# Migration findings: Chartbrew

Versions: @re-runes/react 0.19.0, torioki 0.31.1. Kinds: bug, cannot replace, rough.

Each finding has a test that fails for the reason given, in `client/test/findings/`. They are not in `npm test`: run them with
`npm run test:findings` in `client` (6 tests, 6 fail).

## C-1 (cannot replace): no way to run a rune file under Node

- Library: re-runes. App: `client/`, 58 tests run with `node --test` and no bundler.
- Smallest input: `node filter.rune.js`, a file with `import { $state } from "@re-runes/react"` and `export const filter = $state({})`. It throws "$state ran without being compiled". There is no Node loader and no public synchronous transform. The only public way in is the `transform` hook of the rollup plugin, which is async, so it cannot be used from `module.registerHooks`.
- Failing test: `client/test/findings/c1-rune-file-under-node.test.js`.
- Blocked: no. Worked around with an 80-line `vm` loader, `client/test/rune-loader.mjs`, which drops source maps. A test loads a rune file with it and names the fakes for the imports (`client/src/api.rune.test.js`).
- Change that would make it possible: a `@re-runes/react/node` loader, or a public synchronous `transform(code, filename)`.

## C-2 (rough): a test cannot say that it is a browser

- Library: re-runes (and torioki). Server detection is `typeof document`, read once at import.
- Smallest input: without `document`, `await todos.load(); todos.current` of a bound resource gives its `initial`.
- Failing test: `client/test/findings/c2-test-is-not-a-browser.test.js`.
- Blocked: no. The loader defines a stub `globalThis.document` before the libraries load. See C-6 for what torioki needs beside it.
- Change: a documented test switch, or a paragraph on Node tests in the docs.

## C-3 (rough, maybe by design): `loading` stays true after `load()` of a resource nobody follows

- Library: re-runes. `await todos.load()` on an unfollowed bound resource: `current` has the data and `loading` is `true`.
- Smallest input: `await todos.load(); todos.loading` with the default `staleTime` of 0. With `staleTime: Infinity` it is `false`.
- Failing test: `client/test/findings/c3-loading-after-load.test.js`.
- Blocked: no. The resources of the port have `staleTime: Infinity` for another reason (they ask only when the app asks, as the thunks did), so the flag is right there.

## C-4 (rough, docs): `refetch()` and `invalidate()` give nothing, and the docs read as if they gave the answer

- Library: re-runes (`docs/resource.md`, "Reading the result"). App: any read thunk whose caller used the payload.
- What happened: the table says of `refetch()` "The promise ends with the answer, and never rejects". It resolves with `undefined` (the type is `Promise<void>`), for a bound resource and for a plain one. In a JavaScript app nothing says so: the port first returned `refetch()` to the caller of a read.
- Smallest input: `await todos.refetch()` of a resource that a component shows.
- Failing test: `client/test/findings/c4-refetch-gives-nothing.test.js`.
- Blocked: no. A read that the app asks for uses `load()`, which gives the data, and `load({ throw: true })` where the caller had `.unwrap()`.
- Change: say "ends when the answer has come" in the docs, or let it resolve with the data as `load()` does.

## C-5 (cannot replace): `.unwrap()` of a write has no counterpart in `action`

- Library: torioki (`action` of `torioki/re-runes/react`). App: 65 `.unwrap()` in `client/src`, first met in `components/SavedQueries.jsx`.
- What happened: `run()` never rejects and gives `undefined` on a failure, and `error` is "what the run that was started last threw". A caller in a `try` has to read `action.error` after `await run()`. If a later run started meanwhile, the failure of the first is nowhere: its caller gets `undefined` and no error, and goes on as if the write had succeeded.
- Smallest input: `const first = add.run("slow"); const second = add.run("quick")`, where the first answers 403 after the second answered 200. `await first` is `undefined` and `add.error` is `undefined`.
- Failing test: `client/test/findings/c5-failed-write-is-lost.test.js`.
- Blocked: no. To be worked around with the first slice (C2): a helper that wraps an `action` and catches the failure of each run inside the write.
- Change that would make it possible: a second method on an action that rejects (`add.runOrThrow(input)`), or an option `run(input, { throw: true })`, as `load({ throw: true })` of a resource has.

## C-6 (rough): torioki needs a `window` where re-runes needs a `document`, and warns in a test

- Library: torioki (`inBrowser()` in `cache.js`). App: every Node test of a rune file with a write.
- What happened: with the `document` stub of C-2 a bound resource keeps its answers, and an action that nothing follows has no `pending` and no `error`: torioki takes the client for one that visitors share. With a `window` defined too it works, and torioki then warns "a window and a document are defined, so this client counts as one visitor's" unless `NODE_ENV` is `test`, which `node --test` does not set.
- Smallest input: `globalThis.document = {…}` and no `window`; `await add.run("Milk")` against a 403; `add.error` is `undefined`.
- Failing test: `client/test/findings/c6-window-for-torioki.test.js`.
- Blocked: no. The loader sets `globalThis.window` and `process.env.NODE_ENV = "test"` beside the `document`.
- Change: one documented test switch for both libraries (see C-2), or the same rule in both.

## Answers to the plan's guesses

- X14 (tests under `node --test`): a way that works, the loader of C-1. No fix in re-runes was needed to go on.
- X13 (no TypeScript), so far: the ESLint plugin runs inside oxlint as a JS plugin (`jsPlugins` in `client/.oxlintrc.json`, alias `re-runes`), and both rules report in `.jsx`: a factory, and a `resource(…)` of `bind(api)`, called in render, and a write to a snapshot in a handler. What it does not catch in JavaScript is in C-4.
