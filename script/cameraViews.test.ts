// A clip that switches between cameras: telling them apart, the exact frame of each cut, knowing them again, and coming a little closer
// (agent/cameraViews.ts, shared/cameraViews.ts). Made-up rooms drawn here, nobody's picture.
// Run: npx tsx --test script/cameraViews.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraOf, comeCloser, PRINT, sameViews, viewsIn, type Shot, type Views } from "../agent/cameraViews.js";
import { framesFor, isCameraId } from "../shared/cameraViews.js";

const FPS = 30, clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const dice = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
/** A room with shelves and pictures on the wall, and somebody in front of it at (x, y), `big` wide. plain: a bare dark wall. */
function room(seed: number, plain = false) {
  const roll = dice(seed * 7919 + 1), wall = plain ? [14, 14, 18] : [40 + roll() * 150, 40 + roll() * 150, 40 + roll() * 150], bits = plain ? [] : Array.from({ length: 26 }, () => ({ x: roll() * 30, y: roll() * 16, w: 2 + roll() * 5, h: 1 + roll() * 4, c: [roll() * 255, roll() * 255, roll() * 255] })), shirt = [roll() * 255, roll() * 255, roll() * 255], noise = dice(seed + 5);
  return (x = 16, y = 5, big = 5, pan = 0): Uint8Array => {
    const out = new Uint8Array(PRINT.size);
    for (let j = 0; j < PRINT.h; j++) for (let i = 0; i < PRINT.w; i++) {
      let c = wall; for (const b of bits) if (i + pan >= b.x && i + pan < b.x + b.w && j >= b.y && j < b.y + b.h) c = b.c;
      if (Math.abs(i - x) < big / 2 && Math.abs(j - y) < big * 0.7) c = [205, 160, 130]; else if (j > y + big * 0.7 && Math.abs(i - x) < big * 1.3) c = shirt;
      for (let k = 0; k < 3; k++) out[(j * PRINT.w + i) * 3 + k] = clamp(c[k] + (noise() - 0.5) * 6);
    }
    return out;
  };
}
type Room = ReturnType<typeof room>;
const film = (...parts: Uint8Array[][]) => { const all = parts.flat(), out = new Uint8Array(all.length * PRINT.size); all.forEach((f, i) => out.set(f, i * PRINT.size)); return out; };
/** So many frames of somebody talking: they sway a little all the time. */
const talk = (r: Room, frames: number, x = 16) => Array.from({ length: frames }, (_, i) => r(x + Math.sin(i / 9) * 0.6, 5 + Math.sin(i / 13) * 0.4));
const mix = (a: Uint8Array, b: Uint8Array, k: number) => a.map((v, i) => clamp(v + (b[i] - v) * k));
const shotsOf = (v: Views): Shot[] => { assert.ok(!("why" in v), `no views: ${"why" in v ? v.why : ""}`); return v.shots; };
const why = (v: Views) => ("why" in v ? v.why : `${v.views.length} views`);
const A = room(1), B = room(2), C = room(3);

test("two cameras: every cut to the exact frame, also around a shot of 2.4 seconds, and there and back is the same camera", () => {
  const got = viewsIn(film(talk(A, 600), talk(B, 223), talk(A, 72), talk(B, 300)), FPS), s = shotsOf(got);
  assert.deepEqual(s.map((x) => [x.from, x.to]), [[0, 600], [600, 823], [823, 895], [895, 1195]]); assert.deepEqual([s[0].view === s[2].view, s[1].view === s[3].view, s[0].view !== s[1].view], [true, true, true]);
  for (const fps of [24, 25, 60]) assert.equal(shotsOf(viewsIn(film(talk(A, 6 * fps), talk(B, 5 * fps)), fps))[1].from, 6 * fps, `${fps} a second`);
});
test("a cut right at the start or the end, down to one frame, is still found", () => {
  for (const few of [1, 2, 5, 10, 14, 20]) {
    const s = shotsOf(viewsIn(film(talk(A, few), talk(B, 200), talk(A, 200), talk(B, few)), FPS)); assert.deepEqual(s.map((x) => x.from), [0, few, few + 200, few + 400], `${few} frames`); assert.deepEqual([s[0].view, s[3].view], [s[2].view, s[1].view]); assert.equal(s[3].to, 400 + few * 2);
  }
});
test("somebody leaning right across the picture, fast, is still the same camera", () => {
  const lean = [...Array.from({ length: 10 }, (_, i) => A(16 + i * 0.6, 5 + i * 0.1, 5 + i * 0.5)), ...Array.from({ length: 70 }, () => A(22, 6, 10)), ...Array.from({ length: 10 }, (_, i) => A(22 - i * 0.6, 6 - i * 0.1, 10 - i * 0.5))];
  assert.deepEqual(shotsOf(viewsIn(film(talk(A, 200), lean, talk(A, 200), talk(B, 200)), FPS)).map((x) => x.from), [0, 490]); assert.equal(why(viewsIn(film(talk(A, 200), lean, talk(A, 200)), FPS)), "one");
});
test("a fade: it changes in the middle", () => {
  for (const len of [6, 15, 30]) { const fade = Array.from({ length: len }, (_, i) => mix(A(), B(), (i + 1) / (len + 1))), s = shotsOf(viewsIn(film(talk(A, 200), fade, talk(B, 200)), FPS)); assert.equal(s.length, 2); assert.ok(Math.abs(s[1].from - (200 + len / 2)) <= 1.5, `${len}: ${s[1].from}`); }
});
test("a flash of something else for a few frames isn't a camera", () => {
  const white = Array.from({ length: 4 }, () => new Uint8Array(PRINT.size).fill(255)), s = shotsOf(viewsIn(film(talk(A, 150), white, talk(A, 100), talk(B, 150)), FPS)); assert.deepEqual(s.map((x) => [x.from, x.to]), [[0, 254], [254, 404]]);
  const black = Array.from({ length: 10 }, () => new Uint8Array(PRINT.size)), t = shotsOf(viewsIn(film(talk(A, 150), black, talk(B, 150)), FPS)); assert.equal(t.length, 2); assert.ok(t[1].from >= 150 && t[1].from <= 160);
});
test("not sure means no views, and the clip is made as today", () => {
  assert.equal(why(viewsIn(film(talk(A, 400)), FPS)), "one"); assert.equal(why(viewsIn(film(talk(A, 20)), FPS)), "short"); assert.equal(why(viewsIn(new Uint8Array(0), FPS)), "short"); assert.equal(why(viewsIn(film(talk(A, 100)), 0)), "short");
  assert.equal(why(viewsIn(film(...Array.from({ length: 7 }, (_, i) => talk(room(20 + i), 60))), FPS)), "many"); assert.equal(why(viewsIn(film(...Array.from({ length: 6 }, (_, i) => talk(room(20 + i), 60))), FPS)), "6 views");
  // A camera that pans slowly across a room.
  assert.equal(why(viewsIn(film(Array.from({ length: 400 }, (_, i) => C(16, 5, 5, i / 40))), FPS)), "moves");
  // Two people, each in front of the same bare dark wall: there's nothing behind them to go by.
  const D = room(8, true), E = room(8, true), dark = viewsIn(film(Array.from({ length: 200 }, () => D(13, 6, 6)), Array.from({ length: 200 }, () => E(19, 5, 5))), FPS); assert.ok("why" in dark, "never two cameras for certain");
});
test("known again by what it looks like, never by its order; a new one is new; two alike aren't matched at all", () => {
  const p = (r: Room, x = 16) => r(x, 5); assert.deepEqual(sameViews([p(A), p(B)], [p(B, 18), p(A, 14)]), [1, 0]); assert.deepEqual(sameViews([p(A), p(B)], [p(C), p(B)]), [null, 1]); assert.deepEqual(sameViews([], [p(A), p(B)]), [null, null]);
  assert.equal(sameViews([p(A), p(A, 17)], [p(A), p(B)]), "close"); assert.equal(sameViews([p(A), p(B)], [p(A), p(A, 17)]), "close"); assert.equal(cameraOf(p(A), p(A)), "same"); assert.equal(cameraOf(p(A), p(B)), "other"); assert.equal(sameViews([p(A), p(B)], [mix(p(A), p(B), 0.2), p(B)]), "close");
});

const pic = { x: 0, y: 0, w: 1280, h: 720 }, today = { x: 400, y: 0, w: 640, h: 720 }, head = { x: 640, y: 200, w: 150, h: 200 };
test("a little closer: the empty wall over the head goes, the shoulders stay, and the head is whole wherever it was", () => {
  const c = comeCloser(today, [head, { ...head, x: 660 }, { ...head, y: 210 }], pic); assert.ok(c.h < today.h); assert.ok(Math.abs(c.w / c.h - today.w / today.h) < 1e-9, "nothing stretched"); assert.ok(Math.abs((200 - c.y) / c.h - 0.07) < 0.01, `air ${(200 - c.y) / c.h}`); assert.ok(Math.abs(c.y + c.h - 720) < 0.01, "same bottom edge");
  let closer = 0; const roll = dice(4);
  for (let k = 0; k < 4000; k++) {
    const t = { ...today, x: roll() * 640, w: 300 + roll() * 340 }, h = 60 + roll() * 300, base = { x: t.x + roll() * t.w * 0.7, y: roll() * 500, w: h * 0.75, h }, looks = [0, 1, 2].map(() => ({ ...base, x: base.x + (roll() - 0.5) * h * 0.6, y: base.y + (roll() - 0.5) * h * 0.3 })), got = comeCloser(t, looks, pic);
    if (got === t) continue; closer++;
    assert.ok(got.h <= t.h && got.h >= t.h / 1.5 - 1e-6, "closer only, and never past 1.5 times"); assert.ok(got.x >= -1e-6 && got.y >= -1e-6 && got.x + got.w <= 1280 + 1e-6 && got.y + got.h <= 720 + 1e-6, "inside the picture");
    for (const b of looks) assert.ok(b.x >= got.x - 1e-6 && b.x + b.w <= got.x + got.w + 1e-6 && b.y >= got.y - 1e-6 && b.y + b.h <= got.y + got.h + 1e-6, "the head whole");
  }
  assert.ok(closer > 500, String(closer));
});
test("no head, one look, or looks that don't agree: exactly today's cut", () => {
  for (const looks of [[], [null, null, null], [head], [head, null, null], [head, head, { ...head, x: 100 }], [head, { ...head, h: 330 }, head], [{ ...head, y: -5 }, { ...head, y: -5 }], [{ ...head, y: 40 }, { ...head, y: 42 }]]) assert.equal(comeCloser(today, looks, pic), today);
});
test("what draws each camera: their place, else ours; a camera with neither, and it's today's way", () => {
  const f = (h: number) => ({ x: 0.5, y: 0.5, h }), v = (id: string, auto = {}) => ({ id, at: 1, on: [[0, 5]] as [number, number][], auto });
  assert.deepEqual(framesFor([v("c1", { square: f(0.9) }), v("c2", { square: f(0.8) })], { square: { c2: f(0.4) }, vertical: { c1: f(0.1) } }, "square"), { c1: f(0.9), c2: f(0.4) }); assert.equal(framesFor([v("c1", { square: f(0.9) }), v("c2")], {}, "square"), null); assert.equal(framesFor([], {}, "square"), null);
  assert.deepEqual(["c1", "c42", "c0", "1", "c", null, "c1x"].map(isCameraId), [true, true, false, false, false, false, false]);
});
