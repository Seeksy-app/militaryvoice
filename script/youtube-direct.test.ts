// Direct YouTube upload: the pure rules (22 Dec 2026). Made-up posts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHUNK, DIRECT_BUDGET, contentRange, directBlocked, directSettingKey, hasRoom, lockedToPrivate, nextRange, pacificDay, receivedFrom, resultForUpload, unitsFor, videoBody } from "../shared/youtubeDirect";

test("Riccoh's profile never goes direct; others can", () => {
  assert.equal(directBlocked("mv-3"), true);
  assert.equal(directBlocked("mv-9"), false);
});

test("the switch key is per account, lower-cased", () => {
  assert.equal(directSettingKey("  Host@Example.TEST "), "social:youtube-direct:host@example.test");
});

test("units: an insert is 1,600 plus a read; extras add theirs", () => {
  assert.equal(unitsFor({ thumbnail: false, captions: false, playlist: false }), 1601);
  assert.equal(unitsFor({ thumbnail: true, captions: true, playlist: true }), 1601 + 50 + 400 + 50);
});

test("it stops at 9,000 units and the post uses Upload-Post", () => {
  assert.equal(hasRoom(0, 2101), true);
  assert.equal(hasRoom(DIRECT_BUDGET - 1601, 1601), true);
  assert.equal(hasRoom(DIRECT_BUDGET - 1600, 1601), false);
});

test("YouTube's day is Pacific time", () => {
  assert.equal(pacificDay(Date.parse("2026-12-22T07:59:00Z")), "2026-12-21");
  assert.equal(pacificDay(Date.parse("2026-12-22T08:01:00Z")), "2026-12-22");
});

test("chunks: multiples of 256 KiB, the last one short, none when all is sent", () => {
  assert.equal(CHUNK % 262144, 0);
  const total = CHUNK * 2 + 1000;
  assert.deepEqual(nextRange(0, total), { start: 0, end: CHUNK - 1 });
  assert.deepEqual(nextRange(CHUNK * 2, total), { start: CHUNK * 2, end: total - 1 });
  assert.equal(nextRange(total, total), null);
  assert.equal(contentRange({ start: 0, end: 99 }, 1000), "bytes 0-99/1000");
});

test("what YouTube already has comes from the Range header", () => {
  assert.equal(receivedFrom("bytes=0-262143"), 262144);
  assert.equal(receivedFrom(null), 0);
});

test("a scheduled post uploads private with its time; an immediate one keeps its privacy", () => {
  const now = Date.parse("2026-12-22T19:00:00Z");
  const sched = videoBody({ title: "T", scheduledDate: "2026-12-23T08:05:00Z", privacyStatus: "public" }, now);
  assert.deepEqual([sched.status.privacyStatus, (sched.status as any).publishAt], ["private", "2026-12-23T08:05:00.000Z"]);
  const nowPost = videoBody({ title: "T", privacyStatus: "unlisted" }, now);
  assert.deepEqual([nowPost.status.privacyStatus, (nowPost.status as any).publishAt], ["unlisted", undefined]);
  assert.equal(videoBody({ title: "T" }, now).status.privacyStatus, "public");
  assert.equal(videoBody({ title: "x".repeat(300) }, now).snippet.title.length, 100);
});

test("tags stop before YouTube's 500 characters", () => {
  const b = videoBody({ title: "T", tags: Array.from({ length: 30 }, (_, i) => `tag-${i}-${"x".repeat(40)}`) }, 0);
  assert.ok((b.snippet.tags ?? []).join("").length <= 450);
});

test("YouTube turning a public or unlisted upload private is the lock; a schedule is not", () => {
  assert.equal(lockedToPrivate("public", "private", false), true);
  assert.equal(lockedToPrivate("unlisted", "unlisted", false), false);
  assert.equal(lockedToPrivate("private", "private", true), false);
  assert.equal(lockedToPrivate("public", "private", true), false);
});

test("the Social screen's YouTube row follows the upload's state", () => {
  const u = (state: string, videoId = "", error = "") => ({ state, videoId, error, updatedAt: "2026-12-22T19:00:00Z" });
  assert.equal(resultForUpload(u("queued"))?.waiting, true);
  assert.equal(resultForUpload(u("uploading"))?.retryAt, "");
  assert.deepEqual([resultForUpload(u("done", "abc"))?.ok, resultForUpload(u("done", "abc"))?.url], [true, "https://www.youtube.com/watch?v=abc"]);
  assert.match(resultForUpload(u("failed", "", "No."))!.error, /No\./);
  assert.equal(resultForUpload(u("fallback")), undefined);
});
