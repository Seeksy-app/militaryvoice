// What a finished clip really shows, read from its picture (client/src/lib/clipSeen.ts; PM, 24 Dec 2026: clips 756, 757 and 758). Made-up pictures.
import test from "node:test"; import assert from "node:assert/strict";
import { findIn, grayOf, sameMade, shownBy, type Look } from "../client/src/lib/clipSeen.js";
import { SIZES, panels } from "../client/src/lib/clipAdjust.js";
import type { FramedShape, Part } from "../shared/clipFraming.js";
import type { Box } from "../agent/pairFrame.js";

const W = 480, H = 270, NAVY = 8, L: Part = { x: 0.02, y: 0.15, w: 0.47, h: 0.7 }, R: Part = { x: 0.51, y: 0.15, w: 0.47, h: 0.7 }, TWO: [Part, Part] = [L, R];
type Paint = (x: number, y: number) => number;
/** Soft shapes, different for each person, that move a little with t. */
const person = (seed: number, t: number, back = 90): Paint => (u, v) => {
  const blob = (cx: number, cy: number, r: number, light: number) => light * Math.exp(-((u - cx - 0.01 * Math.sin(t + seed)) ** 2 + (v - cy) ** 2) / (r * r));
  return Math.max(0, Math.min(255, back + blob(0.4 + seed * 0.08, 0.35, 0.14, 110) - blob(0.38 + seed * 0.08, 0.3, 0.05, 90) + blob(0.45 + seed * 0.05, 0.85, 0.28, seed ? 90 : -70) + (back < 30 ? 0 : 35 * Math.sin(u * (9 + seed * 5) + seed) * Math.cos(v * (7 - seed * 3)))));
};
const recording = (t: number, back = 90): Paint => (x, y) => {
  const at = (p: Part, k: number) => (x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h ? person(k, t, back)((x - p.x) / p.w, (y - p.y) / p.h) : null);
  return at(L, 0) ?? at(R, 1) ?? 0;
};
const gray = (w: number, h: number, f: Paint) => { const d = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.fill(f((x + 0.5) / w, (y + 0.5) / h), (y * w + x) * 4, (y * w + x) * 4 + 3); return grayOf(d, w, h); };
/** A finished picture: each crop (of the recording, as fractions) in its place, a title on top, and captions across it. */
function made(s: FramedShape, crops: Box[], t: number, back = 90, to: Box[] = panels(s, crops.length), captions = true) {
  const [fw, fh] = SIZES[s], k = 480 / Math.max(fw, fh), rec = recording(t, back);
  return gray(Math.round(fw * k), Math.round(fh * k), (u, v) => {
    const x = u * fw, y = v * fh;
    if (y < 220) return NAVY;
    if (captions && Math.abs(v - 0.72) < 0.03 && Math.abs(u - 0.5) < 0.35) return Math.floor(u * 40) % 2 ? 255 : 0;
    const i = to.findIndex((p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
    return i < 0 ? NAVY : rec(crops[i].x + ((x - to[i].x) / to[i].w) * crops[i].w, crops[i].y + ((y - to[i].y) / to[i].h) * crops[i].h);
  });
}
/** A crop of the panel's shape round a place. h: of the recording's height. */
const crop = (s: FramedShape, count: number, i: number, x: number, y: number, h: number): Box => { const p = panels(s, count)[i], w = (h * H * (p.w / p.h)) / W; return { x: x - w / 2, y: y - h / 2, w, h }; };
const TIMES = [1, 4, 7, 10, 13], look = (s: FramedShape, at: (t: number, n: number) => Box[], back = 90, to?: Box[]): Look[] => TIMES.map((t, n) => ({ made: made(s, at(t, n), t, back, to), rec: gray(W, H, recording(t, back)) }));
const close = (a: number, b: number, d = 0.02) => assert.ok(Math.abs(a - b) < d, `${a} ${b}`);

for (const s of ["vertical", "square"] as const) {
  const both = [crop(s, 2, 0, 0.24, 0.45, 0.5), crop(s, 2, 1, 0.75, 0.47, 0.5)];
  test(`${s}: both people, and where each is framed`, () => {
    const got = shownBy(look(s, () => both), s, TWO); assert.equal(got?.view, "both"); close(got!.frames[0].x, 0.24); close(got!.frames[1].x, 0.75); close(got!.frames[1].h, 0.5);
  });
  test(`${s}: one person, and which`, () => {
    for (const who of [0, 1] as const) { const got = shownBy(look(s, () => [crop(s, 1, 0, who ? 0.75 : 0.25, 0.5, 0.6)]), s, TWO); assert.equal(got?.view, "speaker"); assert.equal(got!.who, who); close(got!.frames[0].x, who ? 0.75 : 0.25); close(got!.frames[0].h, 0.6); }
  });
  test(`${s}: switches between the two people: can't tell`, () => { for (const odd of [0, 2, 4]) assert.equal(shownBy(look(s, (_, n) => [crop(s, 1, 0, n === odd ? 0.75 : 0.25, 0.5, 0.6)]), s, TWO), null); });
  test(`${s}: one person whole and the other cut off: can't tell`, () => assert.equal(shownBy(look(s, () => [crop(s, 1, 0, 0.42, 0.5, 0.69)]), s, TWO), null));
  test(`${s}: people in front of dark navy, one shown, isn't both`, () => { const got = shownBy(look(s, () => [crop(s, 1, 0, 0.25, 0.5, 0.6)], NAVY), s, TWO); assert.notEqual(got?.view, "both"); if (got) assert.equal(got.who, 0); });
}
test("a square that's still the small picture of both side by side: can't tell", () => assert.equal(shownBy(look("square", () => [{ x: 0, y: 0, w: 1, h: 1 }], 90, [{ x: 0, y: 350, w: 1080, h: 607 }]), "square", TWO), null));
test("nothing loaded, or nothing in the picture: can't tell", () => {
  assert.equal(shownBy([], "vertical", TWO), null);
  const black = gray(270, 480, () => 0); assert.equal(findIn(black, { x: 0, y: 55, w: 270, h: 425 }, gray(W, H, recording(1)), { x: 10, y: 40, w: 220, h: 190 }), null);
});
test("the same picture, with and without captions, and another one", () => {
  const a = made("square", [crop("square", 1, 0, 0.25, 0.5, 0.6)], 3), b = made("square", [crop("square", 1, 0, 0.25, 0.5, 0.6)], 3, 90, undefined, false), c = made("square", [crop("square", 1, 0, 0.75, 0.5, 0.6)], 3);
  assert.ok(sameMade(a, b, "square")); assert.ok(!sameMade(a, c, "square"));
});
