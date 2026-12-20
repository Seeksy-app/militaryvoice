// The YouTube tick in an episode's publish box and the YouTube list row (20 Dec 2026, Andrew via PM, after a tick armed Riccoh's #338).
// Run: npx tsx --test script/youtube-tick.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { showPatchForTick, youtubeRow, youtubeTickStart } from "../client/src/lib/youtubeTick.js";

test("the tick starts ticked only for a show on Post my videos, connected, not kept off", () => {
  assert.equal(youtubeTickStart({ youtubeReady: true, mode: "always", ytState: "" }), true);
  assert.equal(youtubeTickStart({ youtubeReady: true, mode: "ask", ytState: "" }), false);
  assert.equal(youtubeTickStart({ youtubeReady: true, mode: "", ytState: "" }), false);
  assert.equal(youtubeTickStart({ youtubeReady: false, mode: "always", ytState: "" }), false);
  assert.equal(youtubeTickStart({ youtubeReady: true, mode: "always", ytState: "skipped" }), false);
});

test("ticking never writes the show's mode, on any mode, ticked or not", () => {
  for (const ytOn of [true, false]) for (const showPrivacy of ["public", "unlisted", ""]) for (const privacy of ["public", "unlisted", "private"]) {
    const patch = showPatchForTick({ ytOn, privacy, showPrivacy });
    assert.ok(!("youtubeMode" in patch), JSON.stringify({ ytOn, privacy, showPrivacy, patch }));
  }
});

test("only who can see it is saved, and only when ticked and changed", () => {
  assert.deepEqual(showPatchForTick({ ytOn: true, privacy: "unlisted", showPrivacy: "public" }), { youtubePrivacy: "unlisted" });
  assert.deepEqual(showPatchForTick({ ytOn: true, privacy: "public", showPrivacy: "public" }), {});
  // Unticked: nothing is saved at all, so leaving YouTube off for one episode changes nothing on the show.
  assert.deepEqual(showPatchForTick({ ytOn: false, privacy: "unlisted", showPrivacy: "public" }), {});
});

const base = { yt: {}, sent: false, status: "published" as const, later: false, wanted: false, always: false };

test("an armed episode that is already published has Don't post (Riccoh's #338)", () => {
  assert.deepEqual(youtubeRow({ ...base, wanted: true }), { kind: "soon", action: "skip" });
  assert.deepEqual(youtubeRow({ ...base, wanted: true, always: true }), { kind: "soon", action: "skip" });
});

test("an armed episode set for later still has Don't post", () => {
  assert.deepEqual(youtubeRow({ ...base, wanted: true, later: true }), { kind: "later", action: "skip" });
});

test("the other rows are as they were", () => {
  assert.deepEqual(youtubeRow({ ...base, sent: true, yt: { state: "sent" } }), { kind: "sent", action: "open" });
  assert.deepEqual(youtubeRow({ ...base, yt: { state: "skipped" } }), { kind: "skipped", action: "undo" });
  assert.deepEqual(youtubeRow({ ...base, yt: { state: "working" } }), { kind: "working", action: null });
  assert.deepEqual(youtubeRow({ ...base, yt: { state: "failed", error: "x" } }), { kind: "failed", action: "retry" });
  assert.deepEqual(youtubeRow({ ...base }), { kind: "none", action: "post" });
  assert.deepEqual(youtubeRow({ ...base, status: "draft", always: true }), { kind: "draft-always", action: "skip" });
  assert.deepEqual(youtubeRow({ ...base, status: "draft", always: false }), { kind: "draft-ask", action: null });
});

test("kept off wins over armed: a skipped episode shows Undo, not Don't post", () => {
  assert.deepEqual(youtubeRow({ ...base, wanted: true, yt: { state: "skipped" } }), { kind: "skipped", action: "undo" });
});
