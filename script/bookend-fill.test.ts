// What the editor's Intro and Outro open with, and what the Length line adds (22 Dec 2026). Run: npx tsx --test script/bookend-fill.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addedLength, endsToFill } from "../shared/bookendFill.js";

const show = { intro: "SHOW-INTRO", outro: "SHOW-OUTRO" };

test("a new episode opens with the show's intro and outro", () => {
  assert.deepEqual(endsToFill(null, show), { intro: "SHOW-INTRO", outro: "SHOW-OUTRO" });
  assert.deepEqual(endsToFill(null, { intro: "I", outro: null }), { intro: "I", outro: null });
});

test("a saved draft with empty ends gets the show's (the Riccoh case: it kept them empty for good)", () => {
  assert.deepEqual(endsToFill({ intro: null, outro: null }, show), { intro: "SHOW-INTRO", outro: "SHOW-OUTRO" });
  assert.deepEqual(endsToFill({ intro: null, outro: null }, { intro: "I", outro: null }), { intro: "I" });
});

test("an end the person removed on purpose stays removed", () => {
  assert.deepEqual(endsToFill({ intro: null, outro: null, introOff: true }, show), { outro: "SHOW-OUTRO" });
  assert.deepEqual(endsToFill({ intro: null, outro: null, introOff: true, outroOff: true }, show), {});
});

test("what the person chose is never replaced", () => {
  assert.deepEqual(endsToFill({ intro: "MINE", outro: "MINE-OUT" }, show), {});
  assert.deepEqual(endsToFill({ intro: "MINE", outro: null }, show), { outro: "SHOW-OUTRO" });
});

test("with nothing saved on the show, a draft is left as it is", () => {
  assert.deepEqual(endsToFill({ intro: null, outro: null }, { intro: null, outro: null }), {});
});

test("the Length line names only the ends it counted, and counts nothing it doesn't know", () => {
  assert.deepEqual(addedLength(8, 12), { sec: 20, note: " with intro and outro" });
  assert.deepEqual(addedLength(8, undefined), { sec: 8, note: " with intro" });
  assert.deepEqual(addedLength(null, 12), { sec: 12, note: " with outro" });
  assert.deepEqual(addedLength(undefined, undefined), { sec: 0, note: "" });
  assert.deepEqual(addedLength(0, -3), { sec: 0, note: "" });
});
