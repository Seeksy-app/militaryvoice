// The editor's saved draft keeps the show's own intro and outro. Run: npx tsx --test script/edit-draft.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDraftBookend, VOICED_KEY, HAND_KEY } from "../shared/editDraft.js";

test("an uploaded video or a guest card is kept, as before", () => {
  assert.deepEqual(cleanDraftBookend({ key: "show-assets/abc-1.mp4", name: "My intro", dur: 12 }, false), { key: "show-assets/abc-1.mp4", name: "My intro", dur: 12 });
  assert.deepEqual(cleanDraftBookend({ key: "show-assets/card.png", name: "Guest card: Sam" }, true), { key: "show-assets/card.png", name: "Guest card: Sam", dur: undefined });
});

test("the show's voiced intro and outro are kept while Intro & outro is on (they used to become null, so the next open lost them)", () => {
  assert.deepEqual(cleanDraftBookend({ key: VOICED_KEY, name: "Matilda + your music", dur: 11 }, true), { key: "voiced", name: "Matilda + your music", dur: 11 });
  assert.deepEqual(cleanDraftBookend({ key: "voiced", name: "Your show's outro" }, true), { key: "voiced", name: "Your show's outro", dur: undefined });
});

test("with Intro & outro off in settings a voiced chip is dropped, so the worker is never asked for one it can't make", () => {
  assert.equal(cleanDraftBookend({ key: "voiced", name: "Matilda + your music" }, false), null);
});

test("a hand-made show's \"Same as last episode\" is kept", () => {
  assert.deepEqual(cleanDraftBookend({ key: HAND_KEY, name: "Same as last episode", dur: 14 }, false), { key: "hand", name: "Same as last episode", dur: 14 });
});

test("nothing else gets through: no key, wrong keys, paths outside show-assets, odd values", () => {
  for (const v of [null, undefined, "voiced", 5, {}, { key: 7 }, { key: "" }, { key: "../secret.mp4", name: "x" }, { key: "show-assets/../x", name: "x" }, { key: "other", name: "x" }, { key: "recordings/1.mp4", name: "x" }]) {
    assert.equal(cleanDraftBookend(v, true), null, JSON.stringify(v));
  }
});

test("names are cut to 120 characters and a bad length is dropped", () => {
  const c = cleanDraftBookend({ key: "voiced", name: "n".repeat(500), dur: "abc" }, true)!;
  assert.equal(c.name.length, 120);
  assert.equal(c.dur, undefined);
  assert.equal(cleanDraftBookend({ key: "voiced", name: "a", dur: -5 }, true)!.dur, undefined);
});
