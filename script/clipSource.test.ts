import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cutFromClean, WHOLE_CLEANED } from "../shared/clipSource.js";

const clip = (x = {}) => ({ source: "", reason: WHOLE_CLEANED, startSec: 0, endSec: 72, ...x });
const clean = (x = {}) => JSON.stringify({ status: "done", videoKey: "clean/a.mp4", durationSec: 80, removedSec: 8, at: "", ...x });

test("a short recording's one clip is in the cleaned copy's seconds, trimmed or not", () => {
  assert.equal(cutFromClean(clip(), clean()), true);
  assert.equal(cutFromClean(clip({ endSec: 73 }), clean()), true);
  assert.equal(cutFromClean(clip({ startSec: 10, endSec: 60 }), clean()), true);
  assert.equal(cutFromClean(clip({ endSec: 40 }), clean()), true);
});

test("no cleaned video: the original", () => {
  assert.equal(cutFromClean(clip({ endSec: 80 }), clean({ videoKey: undefined, removedSec: 0 })), false);
  for (const c of [clean({ status: "failed" }), clean({ status: "running" }), "", null, undefined, "{", "null"]) assert.equal(cutFromClean(clip(), c), false);
});

test("cleaned only later: the clip is as long as the original, so that's its file", () => {
  assert.equal(cutFromClean(clip({ endSec: 80 }), clean()), false);
});

test("every other clip keeps to its own mark", () => {
  assert.equal(cutFromClean(clip({ reason: "A story" }), clean()), false);
  assert.equal(cutFromClean(clip({ reason: "Marked by you in the Viewer", source: "clean" }), ""), true);
});

test("the worker still writes that reason", () => {
  assert.ok(readFileSync(new URL("../agent/clipper.ts", import.meta.url), "utf8").includes(`reason: "${WHOLE_CLEANED}"`));
});
