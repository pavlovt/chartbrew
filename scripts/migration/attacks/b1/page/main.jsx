import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Deferred, First, Members, Root, Rows, change, load } from "@state";
import { count } from "./work";

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const COUNT = Number(new URLSearchParams(window.location.search).get("rows") || 10000);
const requests = [];
const answers = {
  "/team/1/datasets": () => Array.from({ length: COUNT }, (_, i) => ({
    id: i + 1, legend: `d${i + 1}`, draft: false, team_id: 1, project_ids: [1, 2], DataRequests: [{ id: i + 1, method: "GET", Connection: { id: 1, name: "c" } }],
  })),
  "/team/1/members": () => [{ id: 1 }, { id: 2 }],
};
window.fetch = async (input) => {
  const request = new Request(input);
  const path = new URL(request.url).pathname;
  const entry = { path, aborted: false };
  requests.push(entry);
  request.signal.addEventListener("abort", () => { entry.aborted = true; });
  await wait(path.endsWith("members") ? 40 : 0);
  if (entry.aborted) throw new DOMException("aborted", "AbortError");
  return new Response(JSON.stringify(answers[path]()), { headers: { "content-type": "application/json" } });
};

const Row = React.memo(function Row({ dataset }) {
  count("row");
  return <li>{dataset.legend}</li>;
});
const box = document.getElementById("root");
let root;
async function show(node) {
  root?.unmount();
  root = createRoot(box);
  root.render(<React.StrictMode><Root>{node}</Root></React.StrictMode>);
  await wait(30);
}
const text = (id) => document.getElementById(id)?.textContent;
const visible = () => [...new Set([...box.querySelectorAll(".first, .fallback")].filter((n) => n.offsetParent !== null || n.className === "fallback").map((n) => n.textContent))].join(",");
const gate = () => {
  let open;
  const promise = new Promise((done) => { open = done; });
  return { promise, open };
};

// React holds back what replaces a fallback for 300 ms.
const REVEAL = 450;

// Holds a value and gives its setter to the attack.
let set;
function Stage({ initial, children }) {
  const [value, setValue] = React.useState(initial);
  set = setValue;
  return children(value);
}
const Boundary = ({ children }) => <React.Suspense fallback={<b className="fallback">wait</b>}>{children}</React.Suspense>;

const attacks = {
  async rows() {
    await show(<p>empty</p>);
    const began = performance.now();
    flushSync(() => root.render(<React.StrictMode><Root><Rows Row={Row} /></Root></React.StrictMode>));
    const mount = performance.now() - began;
    await wait(100);
    const before = { ...window.renders };
    const times = [];
    for (let i = 1; i <= 21; i += 1) {
      const id = i * 7;
      const node = box.querySelector(`li:nth-child(${id})`);
      const seen = new Promise((done) => { new MutationObserver((_, self) => { self.disconnect(); done(); }).observe(node, { childList: true, characterData: true, subtree: true }); });
      const start = performance.now();
      change(id, `changed ${i}`);
      await seen;
      times.push(performance.now() - start);
      if (node.textContent !== `changed ${i}`) return "wrong text";
      await wait(5);
    }
    times.sort((a, b) => a - b);
    return `mount ${mount.toFixed(0)} ms; change median ${times[10].toFixed(1)} ms, worst ${times[20].toFixed(1)}; per change list ${(window.renders.list - before.list) / 21}, rows ${(window.renders.row - before.row) / 21}`;
  },
  // 200 readers of 1 ms render in a transition; the state changes in the middle, from outside.
  async tearing() {
    change(1, "a");
    const commits = [];
    const watch = new MutationObserver(() => commits.push(visible()));
    await show(<Stage initial={0}>{(n) => <div><First />{Array.from({ length: n }, (_, i) => <First key={i} slow={1} />)}</div>}</Stage>);
    watch.observe(box, { childList: true, characterData: true, subtree: true });
    React.startTransition(() => set(200));
    for (const value of ["b", "c", "d"]) {
      await wait(40);
      change(1, value);
    }
    await wait(1500);
    watch.disconnect();
    return `${commits.some((c) => c.includes(",")) ? "TORN" : "whole"} ${commits.join(" ")}; end ${visible()}`;
  },
  // The state changes in the transition that also shows something that is not ready.
  async transition() {
    change(1, "a");
    const { promise, open } = gate();
    await show(<Stage initial={0}>{(n) => <Boundary><First key={n} wait={n ? promise : undefined} /></Boundary>}</Stage>);
    React.startTransition(() => {
      set(1);
      change(1, "b");
    });
    await wait(50);
    const during = visible();
    change(1, "c");
    await wait(50);
    const later = visible();
    open();
    await wait(100);
    const end = visible();
    change(1, "d");
    await wait(20);
    return `while it waits ${during}, after a change ${later}, ready ${end}, then ${visible()}`;
  },
  async "transition, reader outside"() {
    change(1, "a");
    const { promise, open } = gate();
    const Wait = () => { React.use(promise); return <b className="first">ready</b>; };
    await show(<><Deferred /><Stage initial={0}>{(n) => <Boundary>{n ? <Wait /> : <First />}</Boundary>}</Stage></>);
    React.startTransition(() => { set(1); change(1, "b"); });
    await wait(50);
    const during = `${visible()} ${text("deferred")}`;
    open();
    await wait(80);
    return `while it waits ${during}, ready ${visible()} ${text("deferred")}`;
  },
  async "suspense, first mount"() {
    const out = [];
    for (const after of [false, true]) {
      change(1, "a");
      const { promise, open } = gate();
      await show(<Boundary><First wait={promise} after={after} /></Boundary>);
      change(1, "b");
      const during = visible();
      open();
      await wait(REVEAL);
      const end = visible();
      change(1, "c");
      await wait(20);
      out.push(`${during} ${end} ${visible()}`);
    }
    return out.join("; read after it waits: ");
  },
  async "suspense, hidden again"() {
    change(1, "a");
    const { promise, open } = gate();
    const Wait = () => { React.use(promise); return null; };
    await show(<Stage initial={0}>{(n) => <Boundary><First />{n ? <Wait /> : null}</Boundary>}</Stage>);
    set(1);
    await wait(30);
    const hidden = visible();
    change(1, "b");
    await wait(20);
    open();
    await wait(REVEAL);
    const end = visible();
    change(1, "c");
    await wait(20);
    return `${hidden} ${end} ${visible()}`;
  },
  async activity() {
    change(1, "a");
    await show(<Stage initial="visible">{(mode) => <React.Activity mode={mode}><First /></React.Activity>}</Stage>);
    set("hidden");
    await wait(30);
    change(1, "b");
    await wait(30);
    set("visible");
    await wait(30);
    const back = visible();
    change(1, "c");
    await wait(20);
    return `${back} ${visible()}`;
  },
  async deferred() {
    change(1, "a");
    await show(<Deferred />);
    change(1, "b");
    await wait(30);
    return text("deferred");
  },
  async "unmount in flight"() {
    requests.length = 0;
    await show(<Members />);
    await show(<p>other page</p>);
    await wait(100);
    const away = requests.map((r) => (r.aborted ? "aborted" : "ok")).join(",");
    await show(<Members />);
    await wait(100);
    return `gone: ${away}; back: ${requests.length} requests in all, shows ${text("members")}`;
  },
  async "hidden in flight"() {
    requests.length = 0;
    await show(<Stage initial="visible">{(mode) => <React.Activity mode={mode}><Members /></React.Activity>}</Stage>);
    set("hidden");
    await wait(100);
    set("visible");
    await wait(120);
    return `${requests.map((r) => (r.aborted ? "aborted" : "ok")).join(",")}; shows ${text("members")}`;
  },
};

window.attack = async (name) => attacks[name]();
window.names = Object.keys(attacks);
await load();
window.ready = true;
