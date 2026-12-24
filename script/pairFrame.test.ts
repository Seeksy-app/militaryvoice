// Two people in a clip: both whole heads, clear of the title band (Andrew, 23 Dec 2026).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { captionSpot, findPair, halvesFor, headOver, landsAt, lookAgain, lookTimes, lands, pictureIn, samePair, whichOf, wholeIn, MATCH_UP, type Box, type Head } from "../agent/pairFrame.js";
import { parseClipOptions } from "../shared/schema.js";
import { frameAround, framingFor, render, titleBand } from "../agent/clipper.js";

delete process.env.ANTHROPIC_API_KEY; // no looks: where the heads are is given here
// The people in every picture here are made up (our own Alex and Lori): this repository is public, so no customer's picture goes in it.
const FILE = "script/fixtures/studio-two-tiles.jpg"; // 960x540, two people side by side
const HEADS: Box[] = [{ x: 204, y: 156, w: 128, h: 134 }, { x: 650, y: 168, w: 127, h: 140 }]; // hair to chin
const TILES = [{ left: 12, top: 140, width: 463, height: 260 }, { left: 485, top: 140, width: 463, height: 260 }];
const BAND = 220;
const dir = mkdtempSync(path.join(os.tmpdir(), "pair-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const raw = async (s: sharp.Sharp) => { const { data, info } = await s.removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { rgb: new Uint8Array(data), w: info.width, h: info.height }; };

/** The same two one above the other, as our studio draws them: the show's logo in the corner, the second one on an upright phone (close: held near, so the head fills most of it). */
async function stacked(close = false) {
  const W = 436, H = 246, at = [{ left: 262, top: 18 }, { left: 262, top: 274 }], k = W / 463, j = H / 260;
  const top = await sharp(FILE).extract(TILES[0]).resize(W, H, { fit: "fill" }).png().toBuffer();
  const phoneW = 138, px = at[1].left + (W - phoneW) / 2;
  const pw = close ? phoneW : 88, ph = close ? H : 145, dx = (phoneW - pw) / 2, dy = H - ph;
  const person = await sharp(FILE).extract({ left: 640, top: 150, width: 146, height: 240 }).resize(pw, ph, { fit: "fill" }).png().toBuffer();
  const phone = await sharp({ create: { width: phoneW, height: H, channels: 3, background: "#d8d4cc" } }).composite([{ input: person, left: dx, top: dy }]).png().toBuffer();
  const img = sharp({ create: { width: 960, height: 540, channels: 3, background: "#0b3a84" } }).composite([
    { input: top, ...at[0] },
    { input: { create: { width: W, height: H, channels: 3, background: "#000b24" } }, ...at[1] },
    { input: phone, left: px, top: at[1].top },
    { input: { create: { width: 50, height: 50, channels: 3, background: "#050505" } }, left: 24, top: 470 },
  ]).png();
  const kx = pw / 146, ky = ph / 240;
  const heads: Box[] = [
    { x: at[0].left + (HEADS[0].x - 12) * k, y: at[0].top + (HEADS[0].y - 140) * j, w: HEADS[0].w * k, h: HEADS[0].h * j },
    { x: px + dx + (HEADS[1].x - 640) * kx, y: at[1].top + dy + (HEADS[1].y - 150) * ky, w: HEADS[1].w * kx, h: HEADS[1].h * ky },
  ];
  return { png: await img.toBuffer(), heads };
}
type From = "side" | "stacked" | "close";
const source = async (from: From) => (from === "side" ? { png: await sharp(FILE).png().toBuffer(), heads: HEADS } : stacked(from === "close"));
/** What's wrong with where a head ended up, or "" when all of it is in its half and under the band. */
const wrong = (head: Box, r: { crop: Box; to: Box }, band: number) => {
  const b = lands(head, r);
  return b.y < band ? "under the band" : b.x < r.to.x || b.x + b.w > r.to.x + r.to.w ? "cut at the side" : b.y + b.h > r.to.y + r.to.h ? "cut at the bottom" : "";
};

for (const from of ["side", "stacked"] as const) for (const H of [1080, 1920]) for (const band of [150, BAND, 300]) {
  test(`${from} in the recording, ${H === 1080 ? "square" : "vertical"}, a ${band} band: both heads whole, clear of it and of the captions`, async () => {
    const s = await source(from), f = await raw(sharp(s.png)), p = findPair(f.rgb, f.w, f.h);
    assert.equal(p?.from, from);
    const pics: [Box, Box] = [pictureIn(f.rgb, f.w, p!.first), pictureIn(f.rgb, f.w, p!.second)];
    if (from === "stacked") assert.ok(pics[1].w > 125 && pics[1].w < 142, `the phone without its bars: ${pics[1].w}`);
    const halves = halvesFor(pics, 1080, H, band, [s.heads[0], s.heads[1]]);
    assert.ok(halves);
    halves.forEach((r, i) => { const p = pics[i]; assert.ok(r.crop.x >= p.x - 0.01 && r.crop.y >= p.y - 0.01 && r.crop.x + r.crop.w <= p.x + p.w + 0.01 && r.crop.y + r.crop.h <= p.y + p.h + 0.01, "only their own picture"); assert.ok(Math.abs(r.crop.w / r.crop.h - r.to.w / r.to.h) < 0.001, "not stretched"); });
    const faces = s.heads.map((b, i) => lands(b, halves[i])), words = 212, spot = captionSpot(faces.map((usual) => ({ usual, looks: [] })), H, band, words, H === 1080 ? 929 : band + (H - band) / 2, H === 1920), ink = words * spot.scale * 0.425;
    for (const f of faces) assert.ok(spot.centre - ink >= f.y + f.h || spot.centre + ink <= f.y, "captions clear of the face");
    assert.ok(spot.centre + (words * spot.scale) / 2 <= H * 0.98 && spot.scale >= 0.9, `captions in the clip and readable: ${spot.scale}`);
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
  assert.equal(halvesFor([wide, phone], 1080, 1080, BAND), null);
  assert.ok(halvesFor([phone, phone], 1080, 1080, BAND), "a phone keeps its whole width in a square");
  for (const p of [wide, phone]) assert.equal(halvesFor([p, p], 1080, 1920, BAND), null, "a vertical's half cuts more: never without the head");
  const big: Box = { x: 20, y: 520, w: 230, h: 230 };
  assert.equal(halvesFor([phone, phone], 1080, 1920, BAND, [big, big]), null, "a head taller than the half: the tiles stay whole");
});

test("a close-up on a phone: a vertical keeps the tiles whole, and the captions still miss both faces", async () => {
  const s = await stacked(true), f = await raw(sharp(s.png)), p = findPair(f.rgb, f.w, f.h)!;
  assert.equal(halvesFor([pictureIn(f.rgb, f.w, p.first), pictureIn(f.rgb, f.w, p.second)], 1080, 1920, BAND, [s.heads[0], s.heads[1]]), null);
  const faces = [p.first, p.second].map((t, k) => lands(s.heads[k], wholeIn(t, { x: 0, y: BAND + k * 850, w: 1080, h: 850 }))), c = captionSpot(faces.map((usual) => ({ usual, looks: [] })), 1920, BAND, 212, 1070, true);
  for (const b of faces) assert.ok(c.centre - 90 * c.scale >= b.y + b.h * 0.86 || c.centre + 90 * c.scale <= b.y + b.h * 0.34, "off eyes, nose and mouth");
});

// Podcasting's look at finished clips (23 Dec 2026): a wide camera over a phone held upright. In the square the host's head was
// twice the guest's and higher up.
const OVER: [Box, Box] = [{ x: 870, y: 95, w: 249, h: 275 }, { x: 912, y: 745, w: 115, h: 120 }];
const over = async () => { const f = await raw(sharp("script/fixtures/studio-over-phone.jpg")), p = findPair(f.rgb, f.w, f.h); assert.equal(p?.from, "stacked"); return [pictureIn(f.rgb, f.w, p!.first), pictureIn(f.rgb, f.w, p!.second)] as [Box, Box]; };
for (const H of [1080, 1920]) test(`a wide camera over a phone, ${H === 1080 ? "square" : "vertical"}: heads alike in size, eyes at one height, no bars`, async () => {
  const pics = await over();
  assert.ok(pics[1].x >= 819 && pics[1].x + pics[1].w <= 1100, `the phone's bars are off: ${JSON.stringify(pics[1])}`);
  const halves = halvesFor(pics, 1080, H, BAND, OVER)!, at = OVER.map((h, i) => lands(h, halves[i]));
  const eyes = at.map((h, i) => h.y + h.h * 0.45 - halves[i].to.y);
  assert.ok(Math.abs(eyes[0] - eyes[1]) < 2, `eyes ${eyes}`);
  assert.ok(Math.min(at[0].h, at[1].h) / Math.max(at[0].h, at[1].h) > 0.84, `heads ${at.map((h) => Math.round(h.h))}`);
  OVER.forEach((h, i) => { assert.equal(wrong(h, halves[i], BAND), ""); const c = halves[i].crop, q = pics[i]; assert.ok(c.x >= q.x - 0.01 && c.x + c.w <= q.x + q.w + 0.01 && c.y >= q.y - 0.01 && c.y + c.h <= q.y + q.h + 0.01, "only their own picture"); });
  assert.ok(halves[1].to.w / halves[1].crop.w <= Math.max(MATCH_UP, 1080 / pics[1].w) + 0.01, "never enlarged past what stays clear");
});

test("somebody who leans: everywhere their head goes is in, and matching never closes in past it", async () => {
  const pics = await over();
  const host: Head = { ...OVER[0], w: 180, x: 905, reach: { x: 900, y: 90, w: 270, h: 285 } }, guest: Head = { ...OVER[1], reach: { x: 880, y: 735, w: 170, h: 140 } };
  for (const H of [1080, 1920]) { const halves = halvesFor(pics, 1080, H, BAND, [host, guest])!; [host, guest].forEach((h, i) => assert.equal(wrong(h.reach!, halves[i], BAND), "", `${H}, person ${i + 1}`)); }
  // Without looking at more than one moment, the lean is cut: what the reach is for.
  const once = halvesFor(pics, 1080, 1080, BAND, [{ ...OVER[0], w: 180, x: 905 }, OVER[1]])!;
  assert.equal(wrong({ ...host.reach!, x: 890, w: 280 }, once[0], BAND), "cut at the side");
});

test("several looks: the usual place, everywhere it goes, and never somebody else's head", () => {
  const usual: Box = { x: 905, y: 95, w: 180, h: 275 }, right: Box = { ...usual, x: 1000 }, down: Box = { ...usual, y: 150, x: 860 };
  const h = headOver([down, usual, usual, null, usual, { x: 912, y: 745, w: 115, h: 120 }, right])!;
  assert.deepEqual([h.x, h.y, h.w, h.h], [905, 95, 180, 275]);
  assert.deepEqual(h.reach, { x: 860, y: 95, w: 320, h: 330 });
  assert.equal(headOver([null, null]), null);
  assert.deepEqual(headOver([usual])!.reach, usual);
});

test("a lean near the end and a look down near the start: both in, and the captions clear of all of it", async () => {
  const pics = await over(), guest = headOver([OVER[1], OVER[1], OVER[1]])!, u: Box = { x: 905, y: 95, w: 180, h: 275 };
  const looks = [{ ...u, x: 885, y: 118 }, u, u, u, { ...u, x: 958 }], host = headOver(looks)!;
  for (const H of [1080, 1920]) {
    const halves = halvesFor(pics, 1080, H, BAND, [host, guest])!;
    for (const b of looks) assert.equal(wrong(b, halves[0], BAND), "", `${H}: ${JSON.stringify(b)}`);
    const words = 170, spot = captionSpot([landsAt(host, halves[0]), landsAt(guest, halves[1])], H, BAND, words, H === 1080 ? 929 : BAND + (H - BAND) / 2, H === 1920), half = words * spot.scale * 0.425;
    assert.equal(spot.scale, 1);
    for (const b of [...looks.map((k) => lands(k, halves[0])), lands(OVER[1], halves[1])]) assert.ok(spot.centre - half >= b.y + b.h || spot.centre + half <= b.y, `${H}: off all of it`);
  }
  // Up and down more than a half can hold: still each in their own half, their usual place whole.
  const jumpy = headOver([{ ...u, y: 40 }, u, u, u, { ...u, y: 230 }])!, v = halvesFor(pics, 1080, 1920, BAND, [jumpy, guest])!;
  assert.equal(wrong(u, v[0], BAND), "");
});

test("when to look: close in at both ends, inside the clip, never a dozen for a short one", () => {
  for (const len of [2, 6, 15, 30, 62, 180]) {
    const t = lookTimes(len);
    assert.ok(t.length >= 3 && t.length <= 9 && t.every((v, i) => v >= 0 && v < len && (!i || v > t[i - 1])), `${len}: ${t}`);
  }
  const t = lookTimes(62);
  assert.ok(t.some((v) => v >= 1.5 && v <= 2) && t.filter((v) => v > 59.5).length === 3);
});

test("a lean further than a square can hold: the cut waits, then goes with them; captions keep off all of it", async () => {
  const pics = await over(), u: Box = { x: 905, y: 95, w: 180, h: 275 }, b = (dx: number): Box => ({ ...u, x: u.x + dx });
  const guest = headOver([OVER[1], OVER[1]], [1, 30])!;
  const first = headOver([u, u, u, u, b(200)], [0.4, 10, 20, 37, 39.5])!;
  assert.deepEqual(lookAgain(first, pics[0]), [38.25], "looks again between the two that differ");
  assert.deepEqual(lookAgain(headOver([u, u, b(20)], [1, 2, 9])!, pics[0]), [], "a small move needs no more looks");
  const host = headOver([u, u, u, u, u, b(90), b(200)], [0.4, 10, 20, 37, 38.25, 38.9, 39.5])!;
  const [h, g] = halvesFor(pics, 1080, 1080, BAND, [host, guest])!;
  assert.ok(h.pan && !g.pan);
  assert.ok(h.pan!.slice(0, 5).every((k) => Math.abs(k.x - h.pan![0].x) < 0.5), "still until they move");
  host.seen!.forEach((k, i) => assert.equal(wrong(k.b, { ...h, crop: { ...h.crop, x: h.pan![i].x, y: h.pan![i].y } }, BAND), "", `at ${k.t} s`));
  for (const k of h.pan!) assert.ok(k.x >= pics[0].x - 0.01 && k.x + h.crop.w <= pics[0].x + pics[0].w + 0.01, "never past their own picture");
  for (const b of landsAt(host, h).looks) assert.ok(b.x >= h.to.x - 0.5 && b.x + b.w <= h.to.x + h.to.w + 0.5, "the captions know where the cut puts them");
  const v = halvesFor(pics, 1080, 1920, BAND, [host, guest])!;
  host.seen!.forEach((k, i) => assert.equal(wrong(k.b, v[0].pan ? { ...v[0], crop: { ...v[0].crop, x: v[0].pan[i].x, y: v[0].pan[i].y } } : v[0], BAND), "", `vertical at ${k.t} s`));
});

test("off to one side: followed, never past their own picture", () => {
  const p: Box = { x: 100, y: 0, w: 864, h: 472 };
  const [a, b] = halvesFor([p, p], 1080, 1080, BAND, [{ x: 100, y: 50, w: 90, h: 150 }, { x: 874, y: 50, w: 90, h: 150 }])!;
  assert.equal(a.crop.x, 100); assert.ok(Math.abs(b.crop.x + b.crop.w - 964) < 0.01);
});

test("a vertical leaves out the name card's strip, unless the head needs it", () => {
  const p: Box = { x: 0, y: 0, w: 864, h: 472 }, high: Box = { x: 370, y: 60, w: 160, h: 250 }, low: Box = { x: 370, y: 190, w: 160, h: 250 };
  const [a, b] = halvesFor([p, p], 1080, 1920, BAND, [high, low])!;
  assert.ok(a.crop.y + a.crop.h <= 472 * 0.88 + 0.01); assert.ok(b.crop.y + b.crop.h >= 440);
});

test("captions: PM's order, one size, lower half or between the two, never on eyes, nose or mouth", () => {
  const f = (y: number, h: number): Box => ({ x: 300, y, w: 400, h }), at = (usual: Box, ...looks: Box[]) => ({ usual, looks });
  const clear = (c: { centre: number; scale: number }, h: number, b: Box, a = 0, z = 1) => c.centre - h * c.scale * 0.425 >= b.y + b.h * z - 0.01 || c.centre + h * c.scale * 0.425 <= b.y + b.h * a + 0.01;
  assert.deepEqual(captionSpot([], 1920, 220, 212, 1070, true), { centre: 1070, scale: 1 });
  // One over the other: between them, and a dip of one doesn't change the size or send them away (734).
  const up = f(300, 440), down = f(1175, 490), calm = captionSpot([at(up), at(down)], 1920, 220, 212, 1070, true);
  assert.equal(calm.scale, 1);
  const lean = f(300, 660), dip = f(430, 440), v = captionSpot([at(up, up, lean, dip), at(down)], 1920, 220, 212, 1070, true);
  assert.equal(v.scale, 1); assert.ok(v.centre > 520 && v.centre < 1420); for (const b of [up, dip, down]) assert.ok(clear(v, 212, b), JSON.stringify(v));
  // Clip 746 as it was measured (24 Dec 2026): the words sat right under the upper chin and touched it with every word they said.
  // Now clear of it through an ordinary lean, at full size, over a little of the lower one's hair and never near their brows.
  for (const h of [180, 212]) {
    const host = f(325, 605), guest = f(1088, 592), move = (b: Box, ...by: number[]) => by.map((y) => ({ ...b, y: b.y + y }));
    const w = captionSpot([at(host, ...move(host, 0, 0, 0, -20, 40)), at(guest, ...move(guest, 0, 0, 0, -20, 20))], 1920, 220, h, 1070, true), top = w.centre - h * 0.425, foot = w.centre + h * 0.425;
    assert.equal(w.scale, 1); assert.ok(top >= 930 + 50, `${h}: ${930 - top} px over the chin`); assert.ok(foot <= 1088 + 592 * 0.25, `${h}: down to ${foot}`);
  }
  // A square: under both chins, at full size, and still there when one dips low.
  const l = f(330, 415), r = f(400, 400), low = f(410, 440), q = captionSpot([at(l, l, low), at(r)], 1080, 220, 212, 929);
  assert.equal(q.scale, 1); assert.ok(q.centre > 650 && q.centre + 106 <= 1080 * 0.98 + 0.01); assert.ok(clear(q, 212, l) && clear(q, 212, r) && clear(q, 212, low, 0.34, 0.86));
  // Tight between two big heads: 90%, never less, over a chin or hair before a mouth or eyes.
  const a = f(300, 720), b = f(1150, 720), t = captionSpot([at(a), at(b)], 1920, 220, 212, 1070, true);
  assert.ok(t.scale === 1 || t.scale === 0.9); for (const k of [a, b]) assert.ok(clear(t, 212, k, 0.34, 0.86), JSON.stringify(t));
  // Looking right down for a moment (734): they stay low, as far off the mouth as there's room for. Down for most of it: up.
  const bow = f(560, 440), brief = captionSpot([at(l, l, l, bow, l, l), at(r)], 1080, 220, 212, 929), most = captionSpot([at(l, bow, bow, bow, bow, bow, l), at(r)], 1080, 220, 212, 929);
  assert.ok(brief.centre > 900 && brief.scale >= 0.9, JSON.stringify(brief)); assert.ok(most.centre < 750, JSON.stringify(most));
  // Nothing below keeps a mouth clear: only then up over their heads.
  const deep = f(560, 520), top = captionSpot([at(deep), at(deep)], 1080, 220, 212, 929);
  assert.ok(top.centre < 650 && clear(top, 212, deep, 0.34, 0.86), JSON.stringify(top));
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

// Through the real renderer: a bright marker on each head, a colour each, in the recording has to be there, whole, in the finished clip.
const WORDS = "two full lines of words so the captions are at their very tallest here".split(" ").map((text, i) => ({ text, start: i * 0.02, end: i === 13 ? 1 : i * 0.02 + 0.02 }));
const MARK = [[255, 0, 255], [0, 255, 0]];
const isMark = (d: Uint8Array, i: number, k: number) => (k ? d[i] < 90 && d[i + 1] > 170 && d[i + 2] < 90 : d[i] > 170 && d[i + 1] < 90 && d[i + 2] > 170);
for (const from of ["side", "stacked", "close"] as const) {
  test(`the finished clip, ${from} in the recording: every bit of both heads shows, square and vertical`, async () => {
    const s = await source(from), src = path.join(dir, `${from}.mp4`), png = path.join(dir, `${from}.png`);
    const marks = await Promise.all(s.heads.map(async (b, k) => ({ input: { create: { width: Math.round(b.w), height: Math.round(b.h), channels: 3 as const, background: { r: MARK[k][0], g: MARK[k][1], b: MARK[k][2] } } }, left: Math.round(b.x), top: Math.round(b.y) })));
    writeFileSync(png, await sharp(s.png).composite(marks).png().toBuffer());
    execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "8", "-r", "10", "-i", png, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-pix_fmt", "yuv420p", src]);
    const m = { title: "Hold the line", caption: "", reason: "", startSec: 0, endSec: 8 }, short = { ...m, endSec: 1 };
    const job = { recordingId: 1, title: "", durationSec: 8, downloadUrl: "", show: "Morning Muster", host: "", transcript: [] };
    const geo = await framingFor(job as never, src, m, [], dir);
    const file = path.join(dir, "band.png"); writeFileSync(file, await titleBand(m.title, 1080, BAND, "MORNING MUSTER"));
    const two = (geo as unknown as { two: { pics: [Box, Box] } }).two;
    assert.equal((geo as { stack?: boolean }).stack, true);
    const cases = { known: { ...geo, two: { ...two, heads: s.heads } }, unknown: geo, old: { ...geo, left: null, right: null, stack: false, two: null, focus: { x: 405, y: 348, w: 150, h: 192 } } };
    /** Whether each head is in the finished frame, whole and with nothing over it. */
    const seen = async (name: keyof typeof cases, shape: "square" | "vertical") => {
      const out = path.join(dir, `${from}-${name}-${shape}.mp4`), shot = out.replace(".mp4", ".png");
      await render(src, out, short, shape, { file, height: BAND }, cases[name] as never, [], dir, name === "known" ? WORDS : [], null);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", out, "-frames:v", "1", shot]);
      const f = await raw(sharp(shot));
      return s.heads.map((h, who) => {
        const done = new Uint8Array(f.w * f.h);
        for (let i = 0; i < done.length; i++) {
          if (done[i] || !isMark(f.rgb, i * 3, who)) continue;
          let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0, n = 0; const q = [i]; done[i] = 1;
          while (q.length) { const c = q.pop()!, x = c % f.w, y = (c - x) / f.w; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
            for (const o of [x > 0 ? c - 1 : -1, x < f.w - 1 ? c + 1 : -1, c - f.w, c + f.w]) if (o >= 0 && o < done.length && !done[o] && isMark(f.rgb, o * 3, who)) { done[o] = 1; q.push(o); } }
          // The blur behind whole tiles has soft markers in it: a head counts when a whole one is there, square corners and all.
          const w = x1 - x0 + 1, tall = y1 - y0 + 1;
          if (n > 2000 && y0 > BAND && n / (w * tall) > 0.97 && Math.abs(w / tall - h.w / h.h) < 0.04) return true;
        }
        return false;
      });
    };
    for (const name of ["known", "unknown"] as const) for (const shape of ["square", "vertical"] as const) assert.deepEqual(await seen(name, shape), [true, true], `${name} ${shape}`);
    if (from === "stacked") assert.equal((await seen("old", "square"))[0], false, "the check sees the crop that went out");
  });
}

test("Both people on a clip with one person in it: never split down the middle", async () => {
  const src = path.join(dir, "one.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "4", "-r", "5", "-i", "script/fixtures/one-person-vertical.jpg", "-vf", "scale=960:540:force_original_aspect_ratio=increase,crop=960:540", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", src]);
  const m = { title: "x", caption: "", reason: "", startSec: 0, endSec: 4 };
  const go = (layout: string) => framingFor({ recordingId: 1, title: "", durationSec: 4, downloadUrl: "", show: "", host: "", transcript: [], options: { formats: [], captions: "animated", layout } } as never, src, m, [], dir);
  assert.equal((await go("both") as { stack: boolean }).stack, false);
  assert.equal((await go("stacked") as { stack: boolean }).stack, true, "stacked would have");
});

test("the clip's view goes through to the worker", () => {
  assert.equal(parseClipOptions({ layout: "both" }).layout, "both"); assert.equal(parseClipOptions({ layout: "nonsense" }).layout, undefined);
});
test("a dark wall behind somebody isn't a phone's bars; real bars still go", () => {
  const w = 480, h = 270, tile = { x: 20, y: 20, w: 215, h: 226 };
  const draw = (at: (x: number, y: number) => number[]) => { const rgb = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(at(x, y), (y * w + x) * 3); return rgb; };
  const head = (x: number, y: number) => ((x - 127) / 52) ** 2 + ((y - 110) / 68) ** 2 < 1, wall = [4, 7, 14];
  const whole = pictureIn(draw((x, y) => (head(x, y) ? [170, 130, 105] : wall)), w, tile);
  assert.ok(whole.w > 200, `the whole picture, not ${whole.w} wide`);
  // Held upright, with bars: a light room, then a room so dark on one side that only the other bar has a clear edge.
  for (const room of [() => [170, 165, 150], (x: number) => (x > 140 ? wall : [120, 110, 100])]) {
    const pic = pictureIn(draw((x, y) => (x < 85 || x > 170 ? wall : head(x, y) ? [170, 130, 105] : room(x))), w, tile);
    assert.ok(pic.x >= 85 && pic.x <= 90 && pic.w < 110, JSON.stringify(pic));
  }
});

test("a picture moved past its edge puts a head at the join: the captions go under the last person, never over that head. Not moved: where they always are", () => {
  const face = (x: number, y: number, h: number) => { const b = { x, y, w: h * 0.75, h }; return { usual: b, looks: [b] }; };
  for (const [H, faces, seam] of [[1080, [face(200, 270, 200), face(740, 240, 220), face(420, 540, 260)], 564], [1920, [face(420, 300, 260), face(420, 990, 260), face(420, 1300, 270)], 1354]] as const) {
    const h = 150, last = faces[2].usual, now = captionSpot([...faces], H, 220, h, seam, true, true), still = captionSpot([...faces], H, 220, h, seam, true), ink = (h * now.scale * 0.85) / 2;
    assert.ok(still.centre < last.y + last.h, "at the join, as today"); assert.ok(now.centre - ink >= last.y + last.h, `under the chin: ${now.centre}`); assert.ok(now.centre + ink <= H * 0.98);
  }
  const clear = [face(200, 260, 150), face(740, 260, 150), face(420, 760, 200)];
  assert.deepEqual(captionSpot(clear, 1080, 220, 150, 564, true, true), captionSpot(clear, 1080, 220, 150, 564, true), "room at the join: the same place");
});
