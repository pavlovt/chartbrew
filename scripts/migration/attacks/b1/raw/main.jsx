// What it costs to render again beside a large `$state.raw` list that did not change.
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { again, selectRows, selectTick, setRows } from "./rows.rune.js";

function Count() {
  const rows = selectRows();
  return <p>{selectTick()} {rows.length}</p>;
}
const make = (n) => Array.from({ length: n }, (_, i) => ({ id: i, tags: [1, 2], request: { id: i, connection: { id: 1 } } }));
createRoot(document.getElementById("root")).render(<Count />);
const wait = () => new Promise((done) => { setTimeout(done, 30); });
const measure = async (rows) => {
  setRows(rows);
  await wait();
  const times = [];
  for (let i = 0; i < 15; i += 1) {
    const start = performance.now();
    flushSync(again);
    times.push(performance.now() - start);
  }
  return `${times.sort((a, b) => a - b)[7].toFixed(1)} ms`;
};
await wait();
window.names = ["render beside raw rows"];
window.attack = async () => `10 rows ${await measure(make(10))}, 10,000 rows ${await measure(make(10000))}, 100,000 rows ${await measure(make(100000))}, 100,000 rows with Object.freeze(list) ${await measure(Object.freeze(make(100000)))}`;
window.ready = true;
