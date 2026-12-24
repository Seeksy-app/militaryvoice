// The one picture rule for all eight website looks: never crop a picture whose shape does not match its box.
// Run: npx tsx --test script/picture-fit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHeroFit, heroBox, heroPlace, pictureFit, placePicture, FIT_TOLERANCE } from "../shared/pictureFit.js";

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

// ---- the main picture as the host placed it (24 Dec 2026) ----
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
test("fit shows the whole picture in the middle; fill covers the box", () => {
  const fit = placePicture({ mode: "fit", zoom: 1, x: 0.5, y: 0.5, dx: 0, dy: 0 }, 1000, 1000, 400, 300)!;
  near(fit.width, 300); near(fit.height, 300); near(fit.left, 50); near(fit.top, 0);
  const fill = placePicture({ mode: "fill", zoom: 1, x: 0.5, y: 0.5, dx: 0, dy: 0 }, 1000, 1000, 400, 300)!;
  near(fill.width, 400); near(fill.height, 400); near(fill.left, 0); near(fill.top, -50);
});
test("x and y reach each edge exactly, and a picture that covers its box never leaves a gap", () => {
  for (const [w, h] of [[400, 300], [300, 300], [1600, 900], [390, 776]]) for (const zoom of [1, 1.7, 3]) for (const x of [0, 0.3, 1]) for (const y of [0, 0.8, 1]) {
    const p = placePicture({ mode: "fill", zoom, x, y, dx: 0, dy: 0 }, 1200, 800, w, h)!;
    assert.ok(p.left <= 0.01 && p.top <= 0.01 && p.left + p.width >= w - 0.01 && p.top + p.height >= h - 0.01, `${w}x${h} zoom ${zoom} at ${x},${y}`);
  }
  near(placePicture({ mode: "fill", zoom: 2, x: 0, y: 1, dx: 0, dy: 0 }, 100, 100, 50, 50)!.left, 0);
  near(placePicture({ mode: "fill", zoom: 2, x: 0, y: 1, dx: 0, dy: 0 }, 100, 100, 50, 50)!.top, -50);
});
test("a size we don't know yet places nothing", () => {
  for (const a of [[0, 0, 100, 100], [100, 100, 0, 0], [NaN, 5, 5, 5]] as const) assert.equal(placePicture({ mode: "fit", zoom: 1, x: 0.5, y: 0.5, dx: 0, dy: 0 }, ...a), null);
});
test("a placement is cleaned: ranges kept, middle when missing, anything else is the automatic rule", () => {
  assert.deepEqual(cleanHeroFit({ mode: "fill", zoom: 9, x: -1, y: "2", more: 1 }), { mode: "fill", zoom: 3, x: 0, y: 0.5, dx: 0, dy: 0 });
  assert.deepEqual(cleanHeroFit({ mode: "fit" }), { mode: "fit", zoom: 1, x: 0.5, y: 0.5, dx: 0, dy: 0 });
  for (const bad of [null, undefined, "fill", {}, { mode: "stretch" }, []]) assert.equal(cleanHeroFit(bad), null);
});
test("a box is given only for the looks that draw the main picture", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].filter((t) => heroBox(t, "phone")), [2, 3, 7, 8]);
});
test("dx and dy move a side that exactly meets its box, up to a fifth of the box, and never change the size", () => {
  const at = { mode: "fill" as const, zoom: 1, x: 0.5, y: 0.5, dx: 0, dy: 0 }, still = placePicture(at, 1000, 1000, 1600, 900)!, moved = placePicture({ ...at, dx: 0.1, dy: -0.2 }, 1000, 1000, 1600, 900)!;
  near(still.left, 0); near(moved.left, 160); near(moved.top - still.top, -180); near(moved.width, still.width); near(moved.height, still.height);
  assert.deepEqual(cleanHeroFit({ mode: "fit", dx: 5, dy: -0.12345 }), { mode: "fit", zoom: 1, x: 0.5, y: 0.5, dx: 0.2, dy: -0.123 });
});
test("a placement is used only on the picture it was made for", () => {
  const fit = cleanHeroFit({ mode: "fill" })!, own = "https://example.com/own.jpg", cover = "https://example.com/cover.jpg";
  assert.equal(heroPlace({ heroUrl: own, heroFit: fit }, own), fit);
  assert.equal(heroPlace({ heroUrl: own, heroFit: fit }, cover), null);
  const onCover = { ...fit, src: cover };
  assert.equal(heroPlace({ heroUrl: "", heroFit: onCover }, cover), onCover);
  assert.equal(heroPlace({ heroUrl: "", heroFit: onCover }, "https://example.com/new-cover.jpg"), null, "a new cover starts fresh");
  for (const [h, d] of [[null, cover], [undefined, cover], [fit, ""], [fit, null]] as const) assert.equal(heroPlace({ heroUrl: "", heroFit: h }, d), null);
});
