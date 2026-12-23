// Two people on a fade or a picture, not one flat colour (Andrew's bigger boxes, 23 Dec 2026: 45% wide, 84% tall).
// The people are made up. Run: npx tsx --test script/tiles-on-backgrounds.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { findPair, type Box } from "../agent/pairFrame.js";
import { studioTiles } from "../agent/clipper.js";

const FILE = "script/fixtures/studio-two-tiles.jpg", W = 1280, H = 720;
const PEOPLE = [{ left: 14, top: 142, width: 458, height: 256 }, { left: 487, top: 142, width: 458, height: 256 }];
const dir = mkdtempSync(path.join(os.tmpdir(), "bg-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const fade = (a: string, b: string, mid: string) => Buffer.from(`<svg width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
const BACK = { "the blue fade": fade("#0b1f4a", "#3b6fd6", "#0a3a8f"), "the green fade": fade("#2f3b1f", "#6b7d3a", "#4d5c2d"), "a photo": "client/public/dx/onair.jpg", "a picture with words": "client/public/dx/tue.jpg" };
const SIDE: Record<string, Box[]> = {
  "a 14 px gap": [{ x: 57, y: 58, w: 576, h: 605 }, { x: 647, y: 58, w: 576, h: 605 }],
  "a 30 px gap": [{ x: 49, y: 58, w: 576, h: 605 }, { x: 655, y: 58, w: 576, h: 605 }],
  "one above the other": [{ x: 346, y: 22, w: 589, h: 331 }, { x: 346, y: 367, w: 589, h: 331 }],
};
const NOT: Record<string, Box[]> = {
  "one person": [{ x: 192, y: 72, w: 896, h: 576 }],
  "nobody": [],
  "three people": [{ x: 30, y: 200, w: 390, h: 320 }, { x: 445, y: 200, w: 390, h: 320 }, { x: 860, y: 200, w: 390, h: 320 }],
  "four people": [{ x: 330, y: 30, w: 300, h: 320 }, { x: 650, y: 30, w: 300, h: 320 }, { x: 330, y: 370, w: 300, h: 320 }, { x: 650, y: 370, w: 300, h: 320 }],
};
/** The scene as our studio draws it. sway: how far each person has moved in their own box. */
async function scene(back: Buffer | string, boxes: Box[], sway = 0) {
  const tiles = await Promise.all(boxes.map(async (b, i) => ({
    input: await sharp(FILE).extract({ ...PEOPLE[i % 2], left: PEOPLE[i % 2].left + 10 + sway, width: 430 }).resize(b.w, b.h, { fit: "cover" }).png().toBuffer(), left: b.x, top: b.y,
  })));
  return sharp(await sharp(back).resize(W, H, { fit: "cover" }).composite(tiles).jpeg({ quality: 80 }).toBuffer());
}
const pairOf = async (s: sharp.Sharp) => { const { data, info } = await s.resize(480).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return findPair(new Uint8Array(data), info.width, info.height); };

for (const [name, back] of Object.entries(BACK)) {
  for (const [how, boxes] of Object.entries(SIDE)) test(`two people on ${name}, ${how}: both boxes, whole`, async () => {
    const p = await pairOf(await scene(back, boxes));
    assert.equal(p?.from, how.startsWith("one") ? "stacked" : "side");
    [p!.first, p!.second].forEach((t, i) => (["x", "y", "w", "h"] as const).forEach((d) => assert.ok(Math.abs(t[d] * (W / 480) - boxes[i][d]) <= 10, `${d} ${t[d] * (W / 480)} vs ${boxes[i][d]}`)));
  });
  for (const [who, boxes] of Object.entries(NOT)) test(`${who} on ${name}: no pair`, async () => assert.equal(await pairOf(await scene(back, boxes)), null));
}

/** Six seconds of video: each person sways, or nothing moves at all. */
async function video(name: string, back: Buffer | string, moves: boolean) {
  for (let i = 0; i < 12; i++) writeFileSync(path.join(dir, `${name}-${String(i).padStart(2, "0")}.jpg`), await (await scene(back, SIDE["a 14 px gap"], moves ? (i % 4) * 3 : 0)).toBuffer());
  const out = path.join(dir, `${name}.mp4`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "2", "-i", path.join(dir, `${name}-%02d.jpg`), "-r", "30", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "26", "-pix_fmt", "yuv420p", out]);
  return out;
}
test("in a video: two people who move are found, two still pictures on a slide are not", async () => {
  const t = await studioTiles(await video("people", BACK["a photo"], true), 0, 5);
  assert.ok(t, "the two people");
  assert.ok(Math.abs(t.left!.x - 57) <= 10 && Math.abs(t.right!.x - 647) <= 10, JSON.stringify([t.left, t.right]));
  assert.equal(await studioTiles(await video("slide", BACK["a photo"], false), 0, 5), null);
});
