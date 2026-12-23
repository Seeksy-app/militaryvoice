// Which saved studio a teleprompter save belongs to (server/studioNotes.ts). Run: npx tsx --test script/studio-notes.test.ts
import test from "node:test";
import assert from "node:assert/strict";
process.env.POSTGRES_URL = process.env.DATABASE_URL = "postgres://nobody@127.0.0.1:1/none"; // never a real database
const { saveTarget } = await import("../server/studioNotes.js");

test("a save goes to the studio its page was showing, even when the room has moved on", () => {
  assert.equal(saveTarget("a", "b", ["a", "b"], true), "a");
  assert.equal(saveTarget("b", "b", ["a", "b"], true), "b");
});
test("a page from before each studio had its own saves to the open one", () => assert.equal(saveTarget(undefined, "b", ["a", "b"], true), "b"));
test("typed before a studio was open: goes to it only when it has none of its own", () => {
  assert.equal(saveTarget("", "b", ["b"], false), "b");
  assert.equal(saveTarget("", "b", ["b"], true), "");
  assert.equal(saveTarget("", "", [], false), "");
});
test("a deleted studio never writes into another; still in its room, it keeps the room's notes", () => {
  assert.equal(saveTarget("gone", "b", ["b"], true), null);
  assert.equal(saveTarget("gone", "", ["b"], false), "");
});
