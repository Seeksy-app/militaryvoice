// Two people in a clip: both whole heads, clear of the title band (Andrew, 23 Dec 2026).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { findPair, lands, pictureIn, samePair, squareHalves, whichOf, type Box } from "../agent/pairFrame.js";
import { frameAround, framingFor, render, titleBand } from "../agent/clipper.js";

delete process.env.ANTHROPIC_API_KEY; // no looks: where the heads are is given here
const FILE = "script/fixtures/studio-two-tiles.jpg"; // 960x540, two people side by side
const HEADS: Box[] = [{ x: 218, y: 150, w: 100, h: 160 }, { x: 684, y: 168, w: 92, h: 150 }]; // hair to chin, read off the picture
const TILES = [{ left: 12, top: 140, width: 463, height: 260 }, { left: 485, top: 140, width: 463, height: 260 }];
const BAND = 220;
const dir = mkdtempSync(path.join(os.tmpdir(), "pair-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const raw = async (s: sharp.Sharp) => { const { data, info } = await s.removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { rgb: new Uint8Array(data), w: info.width, h: info.height }; };

/** The same two one above the other, as our studio draws them: the show's logo in the corner, the second one on an upright phone. */
async function stacked() {
  const W = 436, H = 246, at = [{ left: 262, top: 18 }, { left: 262, top: 274 }], k = W / 463, j = H / 260;
  const top = await sharp(FILE).extract(TILES[0]).resize(W, H, { fit: "fill" }).png().toBuffer();
  const phoneW = 138, px = at[1].left + (W - phoneW) / 2;
  const phone = await sharp(FILE).extract({ left: 640, top: 150, width: 146, height: 240 }).resize(phoneW, H, { fit: "fill" }).png().toBuffer();
  const img = sharp({ create: { width: 960, height: 540, channels: 3, background: "#0b3a84" } }).composite([
    { input: top, ...at[0] },
    { input: { create: { width: W, height: H, channels: 3, background: "#000b24" } }, ...at[1] },
    { input: phone, left: px, top: at[1].top },
    { input: { create: { width: 50, height: 50, channels: 3, background: "#050505" } }, left: 24, top: 470 },
  ]).png();
  const kx = phoneW / 146, ky = H / 240;
  const heads: Box[] = [
    { x: at[0].left + (HEADS[0].x - 12) * k, y: at[0].top + (HEADS[0].y - 140) * j, w: HEADS[0].w * k, h: HEADS[0].h * j },
    { x: px + (HEADS[1].x - 640) * kx, y: at[1].top + (HEADS[1].y - 150) * ky, w: HEADS[1].w * kx, h: HEADS[1].h * ky },
  ];
  return { png: await img.toBuffer(), heads };
}
const source = async (from: "side" | "stacked") => (from === "side" ? { png: await sharp(FILE).png().toBuffer(), heads: HEADS } : stacked());
/** What's wrong with where a head ended up, or "" when all of it is in its half and under the band. */
const wrong = (head: Box, r: { crop: Box; to: Box }, band: number) => {
  const b = lands(head, r);
  return b.y < band ? "under the band" : b.x < r.to.x || b.x + b.w > r.to.x + r.to.w ? "cut at the side" : b.y + b.h > r.to.y + r.to.h ? "cut at the bottom" : "";
};

for (const from of ["side", "stacked"] as const) for (const band of [150, BAND, 300]) {
  test(`${from} in the recording, a ${band} band: both heads whole and clear of it`, async () => {
    const s = await source(from), f = await raw(sharp(s.png)), p = findPair(f.rgb, f.w, f.h);
    assert.equal(p?.from, from);
    const pics: [Box, Box] = [pictureIn(f.rgb, f.w, p!.first), pictureIn(f.rgb, f.w, p!.second)];
    if (from === "stacked") assert.ok(pics[1].w > 125 && pics[1].w < 142, `the phone without its bars: ${pics[1].w}`);
    const halves = squareHalves(pics, 1080, band, [s.heads[0], s.heads[1]]);
    assert.ok(halves);
    s.heads.forEach((head, i) => assert.equal(wrong(head, halves![i], band), "", `person ${i + 1}`));
  });
}

test("the check catches the crop that went out: one person followed, the other's head gone", async () => {
  const s = await stacked();
  const f = frameAround({ x: 405, y: 348, w: 150, h: 192 }, { x: 0, y: 0, w: 960, h: 540 }, 1080 / 860);
  assert.equal(wrong(s.heads[0], { crop: f, to: { x: 0, y: BAND, w: 1080, h: 860 } }, BAND), "under the band");
});

test("somebody whose head we can't place is never cropped on a guess", () => {
  const wide: Box = { x: 0, y: 0, w: 864, h: 472 }, phone: Box = { x: 0, y: 500, w: 272, h: 476 };
  assert.equal(squareHalves([wide, phone], 1080, BAND), null);
  assert.ok(squareHalves([phone, phone], 1080, BAND), "a phone keeps its whole width");
});

test("off to one side: followed, never past their own picture", () => {
  const p: Box = { x: 100, y: 0, w: 864, h: 472 };
  const [a, b] = squareHalves([p, p], 1080, BAND, [{ x: 100, y: 50, w: 90, h: 150 }, { x: 874, y: 50, w: 90, h: 150 }])!;
  assert.equal(a.crop.x, 100); assert.ok(Math.abs(b.crop.x + b.crop.w - 964) < 0.01);
});

test("just the speaker: their own picture only, and the top of the head stays in", () => {
  const tiles: [Box, Box] = [{ x: 528, y: 44, w: 864, h: 472 }, { x: 824, y: 560, w: 272, h: 476 }];
  const guest: Box = { x: 850, y: 750, w: 220, h: 270 };
  assert.equal(whichOf(tiles, guest), 1);
  const f = frameAround(guest, tiles[1], 1080 / 860);
  assert.ok(f.y <= guest.y && f.y >= tiles[1].y && f.x >= tiles[1].x && f.x + f.w <= tiles[1].x + tiles[1].w);
});

test("one person, or a picture with no flat background: no pair; a moved tile isn't the same pair", async () => {
  const f = await raw(sharp("script/fixtures/one-person-vertical.jpg"));
  assert.equal(findPair(f.rgb, f.w, f.h), null);
  const s = await raw(sharp((await stacked()).png)), p = findPair(s.rgb, s.w, s.h)!;
  assert.ok(samePair(p, p, s.w)); assert.equal(samePair(p, { ...p, first: { ...p.first, x: p.first.x + 60 } }, s.w), false); assert.equal(samePair(p, null, s.w), false);
});

// Through the real renderer: a bright marker on each head in the recording has to be there, whole, in the finished clip.
const MARK = [255, 0, 255];
const isMark = (d: Uint8Array, i: number) => d[i] > 170 && d[i + 1] < 90 && d[i + 2] > 170;
for (const from of ["side", "stacked"] as const) {
  test(`the finished clip, ${from} in the recording: every bit of both heads shows, square and vertical`, async () => {
    const s = await source(from), src = path.join(dir, `${from}.mp4`), png = path.join(dir, `${from}.png`);
    const marks = await Promise.all(s.heads.map(async (b) => ({ input: { create: { width: Math.round(b.w), height: Math.round(b.h), channels: 3 as const, background: { r: MARK[0], g: MARK[1], b: MARK[2] } } }, left: Math.round(b.x), top: Math.round(b.y) })));
    writeFileSync(png, await sharp(s.png).composite(marks).png().toBuffer());
    execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "8", "-r", "10", "-i", png, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv420p", src]);
    const m = { title: "Hold the line", caption: "", reason: "", startSec: 0, endSec: 8 }, short = { ...m, endSec: 1 };
    const job = { recordingId: 1, title: "", durationSec: 8, downloadUrl: "", show: "Morning Muster", host: "", transcript: [] };
    const geo = await framingFor(job as never, src, m, [], dir);
    const file = path.join(dir, "band.png"); writeFileSync(file, await titleBand(m.title, 1080, BAND, "MORNING MUSTER"));
    const two = (geo as unknown as { two: { pics: [Box, Box] } }).two;
    const cases = { known: { ...geo, two: { ...two, heads: s.heads } }, unknown: geo, old: { ...geo, left: null, right: null, stack: false, two: null, focus: { x: 405, y: 348, w: 150, h: 192 } } };
    /** Whether each head is in the finished frame, whole and with nothing over it. */
    const seen = async (name: keyof typeof cases, shape: "square" | "vertical") => {
      const out = path.join(dir, `${from}-${name}-${shape}.mp4`), shot = out.replace(".mp4", ".png");
      await render(src, out, short, shape, { file, height: BAND }, cases[name] as never, [], dir, [], null);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", out, "-frames:v", "1", shot]);
      const f = await raw(sharp(shot)), done = new Uint8Array(f.w * f.h), blobs: { w: number; h: number; y: number; fill: number }[] = [];
      for (let i = 0; i < done.length; i++) {
        if (done[i] || !isMark(f.rgb, i * 3)) continue;
        let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0, n = 0; const q = [i]; done[i] = 1;
        while (q.length) { const c = q.pop()!, x = c % f.w, y = (c - x) / f.w; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
          for (const o of [x > 0 ? c - 1 : -1, x < f.w - 1 ? c + 1 : -1, c - f.w, c + f.w]) if (o >= 0 && o < done.length && !done[o] && isMark(f.rgb, o * 3)) { done[o] = 1; q.push(o); } }
        if (n > 2000) blobs.push({ w: x1 - x0 + 1, h: y1 - y0 + 1, y: y0, fill: n / ((x1 - x0 + 1) * (y1 - y0 + 1)) });
      }
      // The blur behind a vertical's tiles has soft markers in it: a head counts when a whole one is there, square corners and all.
      return s.heads.map((h) => blobs.some((b) => b.y > BAND && b.fill > 0.97 && Math.abs(b.w / b.h - h.w / h.h) < 0.04));
    };
    for (const name of ["known", "unknown"] as const) for (const shape of ["square", "vertical"] as const) assert.deepEqual(await seen(name, shape), [true, true], `${name} ${shape}`);
    if (from === "stacked") assert.equal((await seen("old", "square"))[0], false, "the check sees the crop that went out");
  });
}
