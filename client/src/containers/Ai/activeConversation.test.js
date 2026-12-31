import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../../../test/rune-loader.mjs";
import { getStudioConversationPath, isActiveConversationFor, isConversationBarHiddenOnRoute, readActiveConversation, writeActiveConversation } from "./activeConversation.js";

// The state of the app as it starts, as `reducer(undefined, …)` gave it
const start = () => loader()(new URL("../../slices/ui.rune.js", import.meta.url));

test("the conversation bar stays hidden on settings and public pages", () => {
  for (const pathname of ["/settings", "/settings/", "/settings/profile", "/settings/team/ai", "/login", "/report/example", "/chart/1/embedded"]) {
    assert.equal(isConversationBarHiddenOnRoute(pathname), true, pathname);
  }
  for (const pathname of ["/", "/dashboards", "/dashboard/1", "/dashboard/1/settings", "/settings-example"]) {
    assert.equal(isConversationBarHiddenOnRoute(pathname), false, pathname);
  }
});

test("Home hides quick access while an inline chat is visible and restores it after minimize", async () => {
  const ui = await start();
  ui.setActiveAiConversation({ key: "restored", id: "saved" });
  ui.setInlineAiConversationKey("home-chat");
  assert.equal(isConversationBarHiddenOnRoute("/", ui.selectInlineAiConversationKey()), true);
  assert.equal(isConversationBarHiddenOnRoute("/dashboard/1", ui.selectInlineAiConversationKey()), false);
  ui.clearInlineAiConversationKey("home-chat");
  assert.equal(isConversationBarHiddenOnRoute("/", ui.selectInlineAiConversationKey()), false);
  assert.equal(ui.selectActiveAiConversation().id, "saved");
});

test("navigation and dismissal keep saved history but reject late updates from older requests", async () => {
  const ui = await start();
  ui.setActiveAiConversation({ key: "first", id: "saved", userId: 1, teamId: 2, studio_chart_id: null });
  ui.showAiModal();
  assert.equal(ui.selectAiModalConversationId(), "saved");
  ui.hideAiModal();
  assert.equal(ui.selectActiveAiConversation().id, "saved");
  ui.setActiveAiConversation({ key: "second", busy: true });
  ui.updateActiveAiConversation({ key: "first", id: "wrong" });
  assert.equal(ui.selectActiveAiConversation().key, "second");
  ui.updateActiveAiConversation({ key: "second", id: "new-saved", busy: false });
  assert.equal(ui.selectActiveAiConversation().id, "new-saved");
  ui.dismissAiConversation("first");
  assert.ok(ui.selectActiveAiConversation());
  ui.dismissAiConversation("second");
  ui.updateActiveAiConversation({ key: "second", id: "new-saved" });
  assert.equal(ui.selectActiveAiConversation(), null);
  ui.setInlineAiConversationKey("new");
  ui.clearInlineAiConversationKey("old");
  assert.equal(ui.selectInlineAiConversationKey(), "new");
  ui.clearInlineAiConversationKey("new");
  assert.equal(ui.selectInlineAiConversationKey(), null);
});

test("refresh remembers only an ID, with separate references for each account and team", () => {
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key), setItem: (key, value) => entries.set(key, value), removeItem: (key) => entries.delete(key) };
  writeActiveConversation(1, 2, { id: "saved", title: "Private title", messages: ["Private data"] }, storage);
  assert.deepEqual([...entries.values()], ["saved"]);
  const restored = readActiveConversation(1, 2, storage);
  assert.equal(restored.id, "saved");
  assert.equal(isActiveConversationFor(restored, "1", "2"), true);
  assert.equal(isActiveConversationFor(restored, 3, 2), false);
  assert.equal(isActiveConversationFor(restored, 1, 3), false);
  assert.equal(readActiveConversation(3, 2, storage), null);
  assert.equal(readActiveConversation(1, 3, storage), null);
  writeActiveConversation(1, 2, null, storage);
  assert.equal(readActiveConversation(1, 2, storage), null);
  const blocked = { getItem: () => { throw Error("Blocked"); }, setItem: () => { throw Error("Blocked"); } };
  assert.equal(readActiveConversation(1, 2, blocked), null);
  assert.doesNotThrow(() => writeActiveConversation(1, 2, { id: "saved" }, blocked));
});

test("studio chats keep request tracking but do not reopen the modal or persist the bottom bar", async () => {
  const entries = new Map();
  const storage = { getItem: (key) => entries.get(key), setItem: (key, value) => entries.set(key, value), removeItem: (key) => entries.delete(key) };
  writeActiveConversation(1, 2, { id: "old-studio" }, storage);
  const chat = { key: "studio", id: "saved", userId: 1, teamId: 2, studio_chart_id: 42, busy: true };
  const ui = await start();
  ui.setActiveAiConversation(chat);
  ui.showAiModal();
  assert.equal(ui.selectAiModalConversationId(), null);
  assert.equal(ui.selectActiveAiConversation().busy, true);
  ui.updateActiveAiConversation({ key: "studio", busy: false });
  ui.hideAiModal();
  ui.toggleAiModal();
  assert.equal(ui.selectAiModalConversationId(), null);
  writeActiveConversation(1, 2, ui.selectActiveAiConversation(), storage);
  assert.equal(readActiveConversation(1, 2, storage), null);
  ui.showAiModal({ conversationId: "explicit" });
  assert.equal(ui.selectAiModalConversationId(), "explicit");
});

test("studio navigation requires an authorized destination and preserves the conversation ID", () => {
  const conversation = { id: "saved", studio_chart_id: 42, studioChart: { id: 42, project_id: 9 } };
  assert.equal(getStudioConversationPath(conversation), "/dashboard/9/chart/42/edit?conversation=saved");
  assert.equal(getStudioConversationPath({ ...conversation, studioChart: null }), null);
  assert.equal(getStudioConversationPath({ ...conversation, studio_chart_id: null }), null);
});

test("a restored conversation cannot redirect the modal before its chart link is checked", async () => {
  const ui = await start();
  ui.setActiveAiConversation({ key: "restored", id: "saved" });
  ui.showAiModal();
  assert.equal(ui.selectAiModalConversationId(), null);
  ui.updateActiveAiConversation({ key: "restored", studio_chart_id: null });
  ui.showAiModal();
  assert.equal(ui.selectAiModalConversationId(), "saved");
});
