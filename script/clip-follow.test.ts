// A clip's picture keeps to its sound on the host's page (shared/clipFollow.ts). Run: npx tsx --test script/clip-follow.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { follow, HOLD_MAX_MS } from "../shared/clipFollow.js";

test("the picture waits for the sound, but not for ever", () => {
  assert.deepEqual(follow({ at: 0, going: false }, 0.5, 14, 0, 9e9), { do: "hold" });
  assert.deepEqual(follow({ at: 3, going: false }, 3.2, 14, HOLD_MAX_MS, 9e9), { do: "play", rate: 1 });
});

test("together: left alone. A little off: a little faster or slower. Far off: it goes there, not over and over", () => {
  assert.deepEqual(follow({ at: 5, going: true }, 5.03, 14, 0, 9e9), { do: "play", rate: 1 });
  const slow = follow({ at: 5, going: true }, 5.2, 14, 0, 9e9), fast = follow({ at: 5, going: true }, 4.9, 14, 0, 9e9);
  assert.ok(slow.do === "play" && slow.rate < 1 && slow.rate >= 0.85 && slow.to === undefined);
  assert.ok(fast.do === "play" && fast.rate > 1 && fast.rate <= 1.15 && fast.to === undefined);
  assert.deepEqual(follow({ at: 5, going: true }, 6.1, 14, 0, 9e9), { do: "play", rate: 1, to: 5 });
  const again = follow({ at: 5, going: true }, 6.1, 14, 0, 300);
  assert.ok(again.do === "play" && again.to === undefined && again.rate === 0.85);
});

test("a looping clip: one just started again is not 14 seconds off", () => {
  const a = follow({ at: 0.05, going: true }, 13.95, 14, 0, 9e9), b = follow({ at: 13.98, going: true }, 0.02, 14, 0, 9e9);
  assert.ok(a.do === "play" && a.to === undefined && a.rate > 1);
  assert.ok(b.do === "play" && b.to === undefined && b.rate <= 1);
  assert.ok(follow({ at: 5, going: true }, 5, NaN, 0, 0).do === "play");
});

test("they come together: from 0.3 s off in a few seconds, without going past", () => {
  let sound = 10, pic = 10.3;
  for (let i = 0; i < 60; i++) { const f = follow({ at: sound, going: true }, pic, 90, 0, 9e9); assert.ok(f.do === "play"); pic += 0.1 * f.rate; sound += 0.1; }
  assert.ok(Math.abs(pic - sound) <= 0.041, String(pic - sound));
});
