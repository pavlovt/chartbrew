// C-11: `$state` keeps the object it is given and copies a part of it when that part is read first. Until then a
// change of the object is a change of the state, one that nothing is told about; after it, it is not.
import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../rune-loader.mjs";

test("whether a later change of the given object is in the state does not depend on what was read", async () => {
  const { box } = await loader({})(new URL("./box.rune.js", import.meta.url));
  const nameAfterChange = (readFirst) => {
    const answer = [{ id: 1, name: "from the server" }];
    box.data = answer;
    if (readFirst) assert.equal(box.data[0].name, "from the server");
    answer[0].name = "changed by the caller";
    return box.data[0].name;
  };
  assert.equal(nameAfterChange(false), nameAfterChange(true));
});
