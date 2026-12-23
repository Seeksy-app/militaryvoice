import { test } from "node:test";
import assert from "node:assert/strict";
import { readSkip, skipMismatch, SKIP_MAX } from "../server/voicedSkip.ts";
import { voicedLengthWrong } from "../agent/voicedIntro.ts";

test("no start time keeps the whole episode", () => {
  for (const x of [undefined, null, 0]) assert.equal(readSkip(x, "audio/mpeg"), 0);
  assert.equal(readSkip(undefined, "video/mp4"), 0);
});
test("a start time is used, to the hundredth", () => assert.equal(readSkip(9.104, "audio/mpeg"), 9.1));
test("a start time that isn't a sensible number is refused, never ignored", () => {
  for (const x of ["9", -1, NaN, Infinity, SKIP_MAX + 1, true, {}]) assert.equal(typeof readSkip(x, "audio/mpeg"), "string");
});
test("a video episode is refused", () => assert.equal(typeof readSkip(9, "video/mp4"), "string"));
test("a file that wasn't cut where asked is refused", () => {
  assert.equal(skipMismatch(9.1, undefined), true); // a worker from before this
  assert.equal(skipMismatch(undefined, 9.1), true);
  assert.equal(skipMismatch(9.1, 9.1), false);
  assert.equal(skipMismatch(undefined, undefined), false);
});
test("a finished file is refused unless the intro, the episode and the outro are all in it", () => {
  const ok = { introSec: 24, episodeSec: 1566, outroSec: 25, skipSec: 9.1, finishedSec: 1606 };
  assert.equal(voicedLengthWrong(ok), null);
  assert.equal(voicedLengthWrong({ ...ok, skipSec: 0, finishedSec: 1615 }), null);
  assert.equal(voicedLengthWrong({ ...ok, outroSec: 0, finishedSec: 1581 }), null);
  assert.match(voicedLengthWrong({ ...ok, introSec: 0, finishedSec: 1582 })!, /intro/);
  assert.match(voicedLengthWrong({ ...ok, finishedSec: 1581 })!, /add up/);
  assert.match(voicedLengthWrong({ ...ok, finishedSec: 1615 })!, /add up|^$/);
  assert.match(voicedLengthWrong({ ...ok, episodeSec: 35 })!, /too short/);
});
