import test from "node:test";
import assert from "node:assert/strict";
import { autoFit, moved, sameFit, zoomed } from "../client/src/lib/heroPlace.js";
import { HERO_PUSH as PAST, cleanHeroFit, heroBox, placePicture } from "../shared/pictureFit.js";

const square = { w: 600, h: 600 }, wide = { w: 1280, h: 720 };
const boxes = [2, 3, 7].map((t) => ({ t, box: heroBox(t, "computer")! })).concat((["computer", "phone"] as const).map((d) => ({ t: 8, box: heroBox(8, d)! })));
const at = (f: any, pic: any, box: any) => { const p = placePicture(f, pic.w, pic.h, box.w, box.h)!; return { l: p.left / box.w, t: p.top / box.h, w: p.width / box.w, h: p.height / box.h }; };

test("a square cover in a wide box is shown whole until the host says otherwise", () => {
  assert.equal(autoFit(7, square, heroBox(7, "computer")!).mode, "fit");
  assert.equal(autoFit(3, square, heroBox(3, "computer")!).mode, "fill");
});
test("Move goes in all four directions and never changes the zoom, on every look, Fit or Fill", () => {
  for (const { t, box } of boxes) for (const pic of [square, wide]) for (const mode of ["fit", "fill"] as const) for (const [x, y] of [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]]) {
    const f = { ...autoFit(t, pic, box), mode, x: 0.5, y: 0.5 }, a = at(f, pic, box), g = moved(f, pic, box, x, y), b = at(g, pic, box);
    assert.equal(g.zoom, f.zoom);
    assert.ok(Math.abs(b.l - a.l - x) < 0.006 && Math.abs(b.t - a.t - y) < 0.006 && Math.abs(b.w - a.w) < 1e-9, `${t} ${mode} ${x},${y}`);
  }
});
test("no further than a fifth past the edge", () => {
  const box = heroBox(7, "computer")!, f = { ...autoFit(7, square, box), mode: "fill" as const };
  assert.ok(Math.abs(at(moved(f, square, box, 5, 0), square, box).l - PAST) < 0.002);
  assert.ok(Math.abs(at(moved(f, square, box, -5, 0), square, box).l + PAST) < 0.002);
});
test("Zoom keeps the middle, and back out leaves no gap", () => {
  const box = heroBox(2, "computer")!, f = { ...autoFit(2, square, box), mode: "fill" as const }, z = zoomed(f, square, box, 2), c = at(z, square, box);
  assert.ok(Math.abs(c.l + c.w / 2 - 0.5) < 0.004 && Math.abs(c.t + c.h / 2 - 0.5) < 0.004);
  const back = at(zoomed(moved(z, square, box, 0.4, 0.4), square, box, 1), square, box);
  assert.ok(back.l <= 0.001 && back.t <= 0.001 && back.l + back.w >= 0.999 && back.t + back.h >= 0.999);
});
test("what the window sends is kept as sent", () => {
  const box = heroBox(7, "computer")!, f = moved(zoomed({ ...autoFit(7, square, box), mode: "fill" }, square, box, 1.37), square, box, 0.33, -0.12);
  const kept = cleanHeroFit(JSON.parse(JSON.stringify(f)))!;
  assert.ok(sameFit(kept, f));
});
