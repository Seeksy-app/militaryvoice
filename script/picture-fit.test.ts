// The one picture rule for all eight website looks: never crop a picture whose shape does not match its box.
// Run: npx tsx --test script/picture-fit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { pictureFit, FIT_TOLERANCE } from "../shared/pictureFit.js";

test("a square cover in a square box fills it", () => assert.equal(pictureFit(1400, 1400, 240, 240), "fill"));
test("a square cover in a wide box (hero, 4:3, 3:2, 16:9) is shown whole", () => {
  for (const [w, h] of [[400, 300], [300, 200], [1280, 720], [1100, 440]]) assert.equal(pictureFit(1400, 1400, w, h), "whole", `${w}x${h}`);
});
test("a tall picture in a square box is shown whole; in a tall box of the same shape it fills", () => {
  assert.equal(pictureFit(800, 1200, 160, 160), "whole");
  assert.equal(pictureFit(800, 1200, 200, 300), "fill");
});
test("a wide picture in a square box is shown whole; in a wide box of the same shape it fills", () => {
  assert.equal(pictureFit(1920, 1080, 160, 160), "whole");
  assert.equal(pictureFit(1920, 1080, 640, 360), "fill");
});
test("a small difference in shape still fills (a 4:3 photo in a 1.4:1 box), a big one does not", () => {
  assert.equal(pictureFit(1200, 900, 420, 300), "fill");
  assert.equal(pictureFit(1200, 900, 450, 300), "whole");
});
test("the tolerance is 12% either way", () => {
  const box = [100, 100] as const;
  assert.equal(pictureFit(100 * (1 + FIT_TOLERANCE) - 0.01, 100, ...box), "fill");
  assert.equal(pictureFit(100 * (1 + FIT_TOLERANCE) + 1, 100, ...box), "whole");
  assert.equal(pictureFit(100, 100 * (1 + FIT_TOLERANCE) + 1, ...box), "whole");
});
test("unknown sizes (not loaded, not laid out yet) fill, never throw", () => {
  for (const a of [[0, 0, 100, 100], [100, 100, 0, 0], [NaN, 5, 5, 5], [-1, 5, 5, 5]] as const) assert.equal(pictureFit(...a), "fill");
});
