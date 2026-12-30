# Migration findings: Chartbrew

Versions: @re-runes/react 0.19.0, torioki 0.31.1. Kinds: bug, cannot replace, rough.

## C-1 (cannot replace): no way to run a rune file under Node

- Library: re-runes. App: `client/`, 58 tests run with `node --test` and no bundler.
- Smallest input: `node filter.rune.js`, a file with `import { $state } from "@re-runes/react"` and `export const filter = $state({})`. It throws "$state ran without being compiled". There is no Node loader and no public synchronous transform. The only public way in is the `transform` hook of the rollup plugin, which is async, so it cannot be used from `module.registerHooks`.
- Failing test: TODO (C1). Workaround example: `scripts/migration/x14/`
- Blocked: no. Worked around with a 74-line `vm` loader in `client/test/rune-loader.mjs`, which drops source maps.
- Change that would make it possible: a `@re-runes/react/node` loader, or a public synchronous `transform(code, filename)`.

## C-2 (rough): a test cannot say that it is a browser

- Library: re-runes (and torioki). Server detection is `typeof document`, read once at import.
- Smallest input: without `document`, `await todos.load(); todos.current` of a bound resource gives its `initial`.
- Failing test: TODO (C1). Workaround example: `scripts/migration/x14/`
- Blocked: no. The loader defines a stub `globalThis.document` before the libraries load.
- Change: a documented test switch, or a paragraph on Node tests in the docs.

## C-3 (rough, maybe by design): `loading` stays true after `load()` of a resource nobody follows

- Library: re-runes. `await todos.load()` on an unfollowed bound resource: `current` has the data and `loading` is `true`.
- Failing test: TODO (C1). Workaround example: `scripts/migration/x14/`
- Blocked: no.
