// A YouTube upload stopped by YouTube's daily limit is held and sent again after the reset (22 Dec 2026). Made-up posts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isYoutubeLimit, nextPacificMidnight, resultsFromHistory, retryAtFor, youtubeSentAgain, type HistoryRow } from "../shared/youtubeHold";

const LIMIT = "YouTube's daily upload limit for Upload-Post's Google Cloud project has been reached. It resets at midnight Pacific Time (2026-12-23 08:00 UTC). Retrying before then fails again.";
const row = (o: Partial<HistoryRow>): HistoryRow => ({ platform: "youtube", success: false, post_url: null, error_message: null, upload_timestamp: "2026-12-22T18:01:47.172Z", ...o });
const limited = row({ error_code: "youtube_project_daily_upload_limit", error_message: LIMIT });

test("the limit is told by its code, or by its words", () => {
  assert.equal(isYoutubeLimit(limited), true);
  assert.equal(isYoutubeLimit(row({ error_message: "The daily upload limit was reached" })), true);
  assert.equal(isYoutubeLimit(row({ error_message: "Video too long" })), false);
  assert.equal(isYoutubeLimit({ ...limited, platform: "instagram" }), false);
  assert.equal(isYoutubeLimit({ ...limited, success: true }), false);
});

test("it goes out five minutes after the reset the message names", () => {
  assert.equal(retryAtFor(LIMIT, Date.parse("2026-12-22T18:05:00Z")), "2026-12-23T08:05:00.000Z");
});

test("no time named, or one already past: after the next midnight Pacific", () => {
  assert.equal(retryAtFor("", Date.parse("2026-12-22T20:00:00Z")), "2026-12-23T08:05:00.000Z");
  assert.equal(retryAtFor(LIMIT, Date.parse("2026-12-23T09:00:00Z")), "2026-12-24T08:05:00.000Z");
  // Summer time: midnight Pacific is 07:00 UTC.
  assert.equal(retryAtFor(null, Date.parse("2026-07-10T20:00:00Z")), "2026-07-11T07:05:00.000Z");
});

test("midnight Pacific is the next one, even on the stroke of it", () => {
  assert.equal(new Date(nextPacificMidnight(Date.parse("2026-12-23T08:00:00Z"))).toISOString(), "2026-12-24T08:00:00.000Z");
  assert.equal(new Date(nextPacificMidnight(Date.parse("2026-12-23T07:59:59Z"))).toISOString(), "2026-12-23T08:00:00.000Z");
});

test("a held YouTube row says waiting, and the other platforms stay as they went out", () => {
  const out = resultsFromHistory([
    row({ platform: "instagram", success: true, post_url: "https://example.com/reel", upload_timestamp: "2026-12-22T18:01:47.123Z" }),
    row({ platform: "linkedin", success: true, post_url: "https://example.com/post", upload_timestamp: "2026-12-22T18:00:24.802Z" }),
    limited,
  ], Date.parse("2026-12-22T18:05:00Z"), true);
  assert.equal(out.length, 3);
  const yt = out.find((x) => x.platform === "youtube")!;
  assert.deepEqual([yt.ok, yt.waiting, yt.retryAt, yt.error], [false, true, "2026-12-23T08:05:00.000Z", ""]);
  assert.equal(out.find((x) => x.platform === "instagram")!.ok, true);
  assert.equal(out.find((x) => x.platform === "linkedin")!.waiting, undefined);
});

test("with nothing kept to send again (or tries used up), it stays a plain failure", () => {
  const yt = resultsFromHistory([limited], Date.parse("2026-12-22T18:05:00Z"), false)[0];
  assert.deepEqual([yt.ok, yt.waiting], [false, undefined]);
  assert.match(yt.error, /daily upload limit/);
});

test("sent again: one row per platform, the success wins, and a newer failure replaces an older one", () => {
  const sent = row({ success: true, post_url: "https://example.com/watch", upload_timestamp: "2026-12-23T08:06:10.000Z" });
  const ok = resultsFromHistory([limited, sent], Date.parse("2026-12-23T08:30:00Z"), true);
  assert.equal(ok.length, 1);
  assert.deepEqual([ok[0].ok, ok[0].waiting, ok[0].url], [true, undefined, "https://example.com/watch"]);
  const again = resultsFromHistory([limited, { ...limited, upload_timestamp: "2026-12-23T08:06:10.000Z" }], Date.parse("2026-12-23T08:30:00Z"), true);
  assert.equal(again.length, 1);
  assert.equal(again[0].waiting, true);
  assert.equal(again[0].retryAt, "2026-12-24T08:05:00.000Z");
});

test("a send-again is on its way until Upload-Post has a newer YouTube row", () => {
  assert.equal(youtubeSentAgain([limited], "2026-12-23T08:05:30.000Z"), false);
  assert.equal(youtubeSentAgain([limited, row({ upload_timestamp: "2026-12-23T08:06:10.000Z", success: true })], "2026-12-23T08:05:30.000Z"), true);
});
