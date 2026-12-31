import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../../test/rune-loader.mjs";

// The app as it starts, with what the browser has kept
const start = async (stored) => {
  localStorage.clear();
  if (stored !== undefined) localStorage.setItem("_cb_sidebar_state", stored);
  const load = loader();
  const ui = await load(new URL("./ui.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  return { ...ui, follow };
};

test("the sidebar starts as the browser kept it, and expanded when it kept nothing", async () => {
  assert.equal((await start()).selectSidebarCollapsed(), false);
  assert.equal((await start("true")).selectSidebarCollapsed(), true);
  assert.equal((await start("false")).selectSidebarCollapsed(), false);
  assert.equal((await start("yes")).selectSidebarCollapsed(), false);
});

test("collapsing the sidebar is kept in the browser", async () => {
  const ui = await start();
  ui.toggleSidebar();
  assert.equal(ui.selectSidebarCollapsed(), true);
  assert.equal(localStorage.getItem("_cb_sidebar_state"), "true");
  ui.toggleSidebar();
  assert.equal(localStorage.getItem("_cb_sidebar_state"), "false");
  ui.setSidebarCollapsed(true);
  assert.equal(ui.selectSidebarCollapsed(), true);
  assert.equal(localStorage.getItem("_cb_sidebar_state"), "true");
});

test("a browser that refuses to keep anything still collapses the sidebar", async (t) => {
  const ui = await start();
  const said = t.mock.method(console, "error", () => {});
  t.mock.method(localStorage, "setItem", () => { throw new Error("Blocked"); });
  ui.toggleSidebar();
  assert.equal(ui.selectSidebarCollapsed(), true);
  assert.equal(said.mock.calls[0].arguments[0], "Error saving sidebar state to localStorage:");
});

test("a component that reads the state hears each change, also of one field of the conversation", async () => {
  const ui = await start();
  const seen = [];
  const stop = ui.follow(() => seen.push([ui.selectAiModalOpen(), ui.selectFeedbackModalOpen(), ui.selectActiveAiConversation()?.busy]));
  const step = async (change) => { change(); await new Promise((done) => setTimeout(done, 0)); };
  await step(() => ui.toggleAiModal());
  await step(() => ui.showFeedbackModal());
  await step(() => ui.setActiveAiConversation({ key: "one", busy: true }));
  await step(() => ui.updateActiveAiConversation({ key: "one", busy: false }));
  await step(() => ui.updateActiveAiConversation({ key: "other", busy: true }));
  await step(() => { ui.hideAiModal(); ui.hideFeedbackModal(); ui.toggleFeedbackModal(); });
  stop();
  assert.deepEqual(seen, [
    [false, false, undefined], [true, false, undefined], [true, true, undefined],
    [true, true, true], [true, true, false],
    // Each change is heard as it is made, not once for the three of them
    [false, true, false], [false, false, false], [false, true, false],
  ]);
});

test("the conversation that was given is not changed by a later update", async () => {
  const ui = await start();
  const given = { key: "one", busy: true };
  ui.setActiveAiConversation(given);
  ui.updateActiveAiConversation({ key: "one", busy: false, id: "saved" });
  assert.deepEqual(given, { key: "one", busy: true });
  assert.equal(ui.selectActiveAiConversation().id, "saved");
});
