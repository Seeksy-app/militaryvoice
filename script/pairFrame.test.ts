// A square clip with two people: both whole heads, clear of the title band (Andrew, 23 Dec 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { findPair, lands, squareHalves } from "../agent/pairFrame.js";

const FILE = "script/fixtures/studio-two-tiles.jpg"; // 960x540, the two side by side
// Head to chin in that frame, read off the picture.
const HEADS = [{ x: 218, y: 150, w: 100, h: 160 }, { x: 684, y: 168, w: 92, h: 150 }];
const TILES = [{ left: 12, top: 140, width: 463, height: 260 }, { left: 485, top: 140, width: 463, height: 260 }];
const raw = async (s: sharp.Sharp) => { const { data, info } = await s.removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { rgb: new Uint8Array(data), w: info.width, h: info.height }; };
/** The same two people one above the other, as our studio's stacked scene draws them. */
async function stacked() {
  const at = [{ left: 262, top: 8 }, { left: 262, top: 276 }], k = 436 / 463;
  const parts = await Promise.all(TILES.map((t, i) => sharp(FILE).extract(t).resize(436, 256, { fit: "fill" }).png().toBuffer().then((input) => ({ input, ...at[i] }))));
  const img = sharp({ create: { width: 960, height: 540, channels: 3, background: "#0b3a84" } }).composite(parts).png();
  return { png: await img.toBuffer(), heads: HEADS.map((f, i) => ({ x: at[i].left + (f.x - TILES[i].left) * k, y: at[i].top + (f.y - 140) * (256 / 260), w: f.w * k, h: f.h * (256 / 260) })) };
}

for (const from of ["side", "stacked"] as const) for (const band of [150, 216, 300]) {
  test(`${from} in the recording, band ${band}: nobody's head is under the band or cut off`, async () => {
    const s = from === "side" ? { png: FILE as string | Buffer, heads: HEADS } : await stacked();
    const f = await raw(sharp(s.png));
    const p = findPair(f.rgb, f.w, f.h);
    assert.equal(p?.from, from);
    const halves = squareHalves(p!, 1080, band);
    s.heads.forEach((head, i) => {
      const r = halves[i], b = lands(head, r);
      assert.ok(b.y >= band, `person ${i + 1}'s head starts at ${b.y.toFixed(0)}, under the ${band} band`);
      assert.ok(b.x >= r.to.x && b.x + b.w <= r.to.x + r.to.w, `person ${i + 1} is cut at the side: ${b.x.toFixed(0)}..${(b.x + b.w).toFixed(0)} in ${r.to.x}..${r.to.x + r.to.w}`);
      assert.ok(b.y + b.h <= 1080);
    });
  });
}

test("the check itself: a picture that starts at the very top does put a head under the band", async () => {
  const f = await raw(sharp(FILE)), p = findPair(f.rgb, f.w, f.h)!;
  const r = squareHalves(p, 1080, 0)[0];
  assert.ok(lands(HEADS[0], r).y < 216);
});

test("someone off to one side is followed, and never past their own tile", async () => {
  const p = { from: "side" as const, first: { x: 0, y: 100, w: 400, h: 225 }, second: { x: 410, y: 100, w: 400, h: 225 } };
  const [a, b] = squareHalves(p, 1080, 200, [0.05, 0.95]);
  assert.equal(a.crop.x, 0); assert.ok(Math.abs(b.crop.x + b.crop.w - 810) < 0.01);
  const narrow = squareHalves({ ...p, first: { x: 0, y: 0, w: 100, h: 400 } }, 1080, 200)[0];
  assert.equal(narrow.crop.y, 0, "a tall tile loses its bottom, not its top"); assert.ok(narrow.crop.h < 400);
});

test("one person, or no flat background: no pair", async () => {
  const f = await raw(sharp("script/fixtures/one-person-vertical.jpg"));
  assert.equal(findPair(f.rgb, f.w, f.h), null);
});
