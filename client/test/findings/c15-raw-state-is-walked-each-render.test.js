// C-15: a component that reads a `$state.raw` list through a function (every selector of the app) goes through all
// of the list on each render, also when nothing in it changed. The row counts how often it is looked into.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { loader } from "../rune-loader.mjs";

test("a render does not look into the rows of a raw list", async () => {
  const { Count, setRows } = await loader({})(new URL("./rows.rune.js", import.meta.url));
  let looked = 0;
  const row = new Proxy({ id: 1 }, {
    ownKeys(target) {
      looked += 1;
      return Reflect.ownKeys(target);
    },
  });
  setRows([row]);
  assert.equal(renderToString(createElement(Count)), "<p>1</p>");
  assert.equal(looked, 0);
});
