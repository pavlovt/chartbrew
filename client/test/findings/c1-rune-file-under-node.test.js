// C-1: a rune file cannot be run by Node. Fails with "$state ran without being compiled".
import assert from "node:assert/strict";
import test from "node:test";

test("node imports a rune file", async () => {
  const { filter } = await import("./filter.rune.js");
  assert.deepEqual(filter, { done: false });
});
