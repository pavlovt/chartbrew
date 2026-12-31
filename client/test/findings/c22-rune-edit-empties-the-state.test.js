// C-22: an edit of a *.rune file in the Vite dev server runs the module again, with its state as at the start. The
// page is not reloaded and no component is mounted again, so nothing loads the data a second time. The plugin adds
// no `import.meta.hot` code that would keep the state or reload the page.
import assert from "node:assert/strict";
import test from "node:test";
import reRunes from "@re-runes/react/vite";

test("the state of a rune file is kept, or the page reloaded, when the file changes", async () => {
  const source = `import { $state } from "@re-runes/react";
const ui = $state({ data: [] });
export const selectData = () => ui.data;
`;
  const { handler } = reRunes().find((plugin) => plugin.name === "re-runes").transform;
  const { code } = await handler.call({ addWatchFile() {}, resolve: async () => null }, source, "/src/list.rune.js");
  assert.match(code, /import\.meta\.hot/);
});
