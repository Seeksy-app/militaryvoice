// Two windows on one studio: what an old window's whole list may do (shared/studioText.ts). Run: npx tsx --test script/studio-scripts.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { keepsMost, mergeOldList, type Script } from "../shared/studioText.js";
const s = (id: string, text = id, min = 0): Script => ({ id, name: id, text, at: `2026-12-23T19:${String(min).padStart(2, "0")}:00.000Z` });

test("an old window's list never removes a script it didn't know about", () => {
  const m = mergeOldList([s("holiday"), s("evan"), s("perez")], [s("holiday")], {});
  assert.deepEqual(m.list.map((x) => x.id), ["holiday", "evan", "perez"]);
  assert.deepEqual([m.added, m.changed.length], [0, 0]);
  assert.equal(mergeOldList([s("a")], [], {}).list.length, 1);
});
test("it adds its new one, and changes only what it changed", () => {
  const m = mergeOldList([s("a", "new words", 9), s("b", "old", 1)], [s("c", "c", 12), s("a", "older words", 3), s("b", "edited", 11)], {});
  assert.deepEqual(m.list.map((x) => [x.id, x.text]), [["c", "c"], ["a", "new words"], ["b", "edited"]]);
  assert.deepEqual(m.changed.map((c) => c.before.text), ["old"]);
});
test("one deleted since stays deleted, unless that window changed it after", () => {
  const gone = { a: s("", "", 5).at };
  assert.equal(mergeOldList([], [s("a", "a", 2)], gone).list.length, 0);
  assert.equal(mergeOldList([], [s("a", "more", 8)], gone).list.length, 1);
});
test("the same script twice in one list is one", () => assert.equal(mergeOldList([], [s("a"), s("a")], {}).list.length, 1));
test("edited or replaced", () => {
  const a = "Welcome to the show. My guest today is an Army veteran.";
  assert.ok(keepsMost(a, a + " Thank you for coming."));
  assert.ok(keepsMost(a, a.replace("today", "tonight")));
  assert.ok(keepsMost("", "anything"));
  assert.ok(!keepsMost(a, ""));
  assert.ok(!keepsMost(a, "Major Perez, tell us about the mission."));
  assert.ok(!keepsMost(a, "Welcome"));
});
