// Edit clip's Picture tab: whose picture a shape shows, and how far it zooms (client/src/lib/clipAdjust.ts). Made-up places, no pictures.
import test from "node:test"; import assert from "node:assert/strict";
import { apartIn, insideBorders, keyOf, limits, middle, ours, oursOf, panels, placedVideo, roomsFor, same, settle, shownOf, toSend, withFoot, type Source } from "../client/src/lib/clipAdjust.js";
import { framesOf } from "../shared/clipFraming.js";
import type { Frame, Part } from "../shared/clipFraming.js";

const SIZE = { w: 1280, h: 720 }, WHOLE: Part = { x: 0, y: 0, w: 1, h: 1 };
/** Two wide pictures side by side in a 720p recording. */
const L: Part = { x: 0.0335, y: 0.3311, w: 0.464, h: 0.464 }, R: Part = { ...L, x: 0.5025 };
const head = (x: number): Frame => ({ x, y: 0.55, h: 0.4 }), BOTH = { vertical: { both: [[head(0.27)], [head(0.74)]] }, square: { both: [[head(0.27)], [head(0.74)]] } };
const clip = (x: Partial<Source>): Source => ({ url: "", start: 0, end: 30, people: [L, R], cuts: false, view: null, auto: BOTH, framing: {}, thumbs: {}, ...x });
const pairOf = (s: Source) => (s.people?.length === 2 ? [s.people[0], s.people[1]] as [Part, Part] : null);
/** The room the window uses for a shape that shows one person. */
function room(s: Source, shape: "vertical" | "square"): Part { const two = apartIn(s, pairOf(s)), i = shownOf(s, shape, two); return two && i !== null ? two[i] : roomsFor({ ...s, view: "speaker" }, null)[0]; }
const close = (a: number, b: number, d = 0.002) => assert.ok(Math.abs(a - b) < d, `${a} ${b}`);

test("an older clip that was made again (view null, both framed, one saved): zoom starts from what was saved", () => {
  const saved = { x: 0.2655, y: 0.5632, h: 0.4556 }, s = clip({ framing: { vertical: { speaker: [[saved]] } } }), r = room(s, "vertical"), panel = panels("vertical", 1)[0];
  assert.deepEqual(r, L);
  const [lo, hi, soft] = limits(r, panel, SIZE); close(soft, 0.394); close(hi, 0.464); close(lo, 0.464 * 0.45);
  assert.ok(saved.h > lo && saved.h < hi, "the saved zoom is inside what they can have");
  assert.ok(same([settle(saved, r, panel, SIZE)], placedVideo(s, "vertical", "speaker")), "it opens as it was saved: no dot");
  const next = settle({ ...saved, h: saved.h / 1.06 }, r, panel, SIZE); close(next.h, saved.h / 1.06); close(next.x, saved.x, 0.01);
  assert.deepEqual(room(s, "square"), L, "the other shape: the same person");
});
test("a 720p recording: close enough to take the space off above a head, and it's saved and cut as placed", () => {
  const src = { w: 1280, h: 720 }, panel = panels("vertical", 1)[0], [lo, hi, soft] = limits(WHOLE, panel, src); close(lo, 0.45); close(hi, 1); close(soft, 0.85);
  // The top of the head is 28% down. As close as it goes, the picture comes up until there's only a little above it.
  const f = settle({ x: 0.5, y: 0.25 + lo / 2, h: lo }, WHOLE, panel, src), top = f.y - f.h / 2; close(f.h, lo); close(top, 0.25);
  assert.ok((0.28 - top) / f.h < 0.08, "a small gap above the head");
  const kept = framesOf([[f]], 1); assert.ok(kept, "the server takes it"); assert.deepEqual(kept, [[f]]);
  for (const [w, h] of [[1920, 1080], [3840, 2160], [720, 1280]]) for (const s of ["vertical", "square", "wide"] as const) { const [a, b, c] = limits(WHOLE, panels(s, 1)[0], { w, h }); assert.ok(a <= b * 0.4501 && a <= c && c < b, `${w} ${s}: ${a} ${b} ${c}`); }
});
test("the saved frame says who, and one between the two is cut from all of the recording, as the clip maker does", () => {
  assert.deepEqual(room(clip({ framing: { vertical: { speaker: [[head(0.74)]] } } }), "vertical"), R);
  const s = clip({ framing: { vertical: { speaker: [[{ x: 0.5, y: 0.5, h: 1 }]] } } });
  assert.deepEqual(room(s, "vertical"), WHOLE); assert.deepEqual(room(s, "square"), L);
});
test("nothing saved: our framing, else the first person's", () => {
  assert.deepEqual(room(clip({}), "vertical"), L);
  assert.deepEqual(room(clip({ auto: { vertical: { speaker: [[head(0.74)]] } } }), "vertical"), R);
  assert.deepEqual(oursOf(clip({}), "vertical", [R], [1]), [{ ...head(0.74), h: 1 }]);
  assert.deepEqual(oursOf(clip({ auto: null }), "vertical", [L], [0]), [middle(L)]);
});
test("an older clip never made again: all of the recording, from the person we found", () => {
  const s = clip({ people: null, auto: null, cuts: null });
  assert.equal(apartIn(s, null), null); assert.deepEqual(room(s, "vertical"), WHOLE);
  assert.deepEqual(ours(s, "vertical", [WHOLE], L), [middle(L)]);
});
test("a two-person clip on both views", () => {
  assert.deepEqual(roomsFor(clip({ view: "both" }), null), [L, R]);
  assert.deepEqual(room(clip({ view: "speaker" }), "vertical"), L);
  assert.deepEqual(room(clip({ view: "speaker", framing: { vertical: { speaker: [[head(0.74)]] } } }), "square"), R);
  assert.equal(shownOf(clip({ view: "speaker", framing: { vertical: { speaker: [[{ x: 0.5, y: 0.5, h: 0.4 }]] } } }), "vertical", [L, R]), 0);
});
test("one person, and a clip that switches cameras", () => {
  const one = clip({ people: null, auto: { vertical: { speaker: [[{ x: 0.4, y: 0.4, h: 0.9 }]] } } });
  assert.deepEqual(room(one, "vertical"), WHOLE); assert.equal(shownOf(one, "vertical", null), 0);
  const cut = clip({ people: null, auto: null, cuts: true, view: "both" });
  assert.deepEqual(room(cut, "vertical"), WHOLE);
  assert.equal(apartIn(clip({ cuts: true }), [L, R]), null, "between cameras their places don't hold");
});

/** A video call's gallery of three in a 720p recording: two on top, one below. */
const THREE: Part[] = [[2, 1], [642, 1], [322, 361]].map(([x, y]) => ({ x: x / 1280, y: y / 720, w: 636 / 1280, h: 358 / 720 }));
const ALL = [[{ x: 0.25, y: 0.235, h: 0.46 }], [{ x: 0.75, y: 0.235, h: 0.46 }], [{ x: 0.48, y: 0.735, h: 0.46 }]];
const clip3 = (x: Partial<Source>) => clip({ people: THREE, view: "all", auto: { vertical: { all: ALL }, square: { all: ALL } }, ...x });
test("three people: where each goes, and their frames stay inside their own pictures", () => {
  assert.deepEqual(panels("vertical", 3).map((b) => [b.x, b.w]), [[0, 1080], [0, 1080], [0, 1080]]);
  const [a, b, c] = panels("square", 3); assert.ok(a.y === b.y && b.x > a.x + a.w && c.w === 1080 && c.y > a.y + a.h, "two on top, one full width below");
  for (const s of ["vertical", "square"] as const) for (const [i, f] of ours(clip3({}), s, THREE, null).entries()) {
    const p = panels(s, 3)[i], r = THREE[i], k = settle(f, r, p, SIZE), w = (k.h * SIZE.h * p.w) / p.h / SIZE.w;
    assert.ok(k.x - w / 2 >= r.x - 1e-6 && k.x + w / 2 <= r.x + r.w + 1e-6 && k.y - k.h / 2 >= r.y - 1e-6 && k.y + k.h / 2 <= r.y + r.h + 1e-6, `${s} ${i}`);
  }
});
test("two of three: from where their heads are, and kept under their own name", () => {
  assert.deepEqual(oursOf(clip3({}), "vertical", [THREE[0], THREE[2]], [0, 2]), [{ ...ALL[0][0], h: 1 }, { ...ALL[2][0], h: 1 }]);
  assert.deepEqual([keyOf([0, 2], 3), keyOf([0, 1], 2), keyOf([0, 1, 2], 3), keyOf([1], 3), keyOf(null, 3)], ["both:0,2", "both", "all", "speaker", "speaker"]);
  const s = clip3({ view: "both", pair: [0, 2], framing: { vertical: { "both:0,2": [ALL[0], ALL[2]] } } });
  assert.equal(placedVideo(s, "vertical", "both:0,1"), null, "another two never get their frames"); assert.equal(placedVideo(s, "vertical", "both:0,2")?.length, 2);
});
test("two of three: a head that's off to one side stays whole in the narrow half of a square", () => {
  // The square's bottom row is as wide as their picture, so its middle isn't the head, however short it is. The vertical is narrower, and on it.
  const auto = { vertical: { all: [ALL[0], ALL[1], [{ x: 0.4322, y: 0.735, h: 0.43 }]] }, square: { all: [ALL[0], ALL[1], [{ x: 0.5, y: 0.74, h: 0.42 }]] } }, pan = panels("square", 2)[1];
  for (const s of ["vertical", "square"] as const) assert.deepEqual(oursOf(clip3({ auto }), s, [THREE[1], THREE[2]], [1, 2])[1], { x: 0.4322, y: 0.74, h: 1 });
  const k = settle(oursOf(clip3({ auto }), "square", [THREE[1], THREE[2]], [1, 2])[1], THREE[2], pan, SIZE), w = (k.h * SIZE.h * pan.w) / pan.h / SIZE.w;
  assert.ok(k.x - w / 2 < 0.4322 - 0.05 && k.x + w / 2 > 0.4322 + 0.05, `the head is well inside: ${k.x} ${w}`);
});
test("one of three: the saved frame says who, and an older clip starts from the middle of each", () => {
  assert.equal(shownOf(clip3({ view: "speaker", framing: { vertical: { speaker: [ALL[2]] } } }), "vertical", THREE), 2); assert.equal(shownOf(clip3({ view: "speaker" }), "square", THREE), 0);
  assert.deepEqual(ours(clip3({ people: null, auto: null, cuts: null }), "vertical", THREE, null), THREE.map(middle)); assert.equal(apartIn(clip3({ cuts: true, view: null }), THREE), null);
});

test("who shows on a clip nobody told us about: what its own video shows, each shape on its own", () => {
  const found = [L, R] as [Part, Part], one = (who: 0 | 1) => ({ view: "speaker" as const, who, frames: [middle(found[who])] });
  const never = (shown: Source["shown"]) => clip({ people: null, view: null, auto: null, cuts: null, guess: true, shown });
  assert.equal(shownOf(never({ vertical: one(1), square: one(0) }), "vertical", found), 1); assert.equal(shownOf(never({ vertical: one(1), square: one(0) }), "square", found), 0);
  assert.equal(shownOf(never({ vertical: null, square: one(1) }), "vertical", found), 1, "can't tell: the one the other shape has"); assert.equal(shownOf(never({ vertical: null, square: null }), "vertical", found), 0);
  assert.equal(shownOf(clip({ shown: { square: one(1) } }), "vertical", found), 0, "told about: only the shape we read");
});

test("a recording's black borders are found the way the clip maker trims them, and never guessed", () => {
  const w = 160, h = 90, at = (light: number, border: number) => Uint8Array.from({ length: w * h * 3 }, (_, i) => { const p = Math.floor(i / 3), x = p % w, y = Math.floor(p / w); return x >= 20 && x < 140 && y >= 10 && y < 80 ? light : border; });
  const r = insideBorders([at(120, 0)], w, h)!; assert.deepEqual([r.x * w, r.y * h, r.w * w, r.h * h].map(Math.round), [21, 11, 118, 68]);
  assert.equal(insideBorders([at(120, 10)], w, h), null, "nearly black: can't be sure"); assert.equal(insideBorders([at(120, 60)], w, h), null, "no borders"); assert.equal(insideBorders([at(0, 0)], w, h), null, "all black");
  assert.ok(insideBorders([at(0, 0), at(120, 0)], w, h), "one dark moment doesn't hide the picture");
});

test("Move never zooms: any way, at any zoom, on any shape, and it stops a fifth past the edge", () => {
  const src = { w: 1280, h: 720 };
  for (const s of ["vertical", "square", "wide"] as const) for (const n of [1, 2, 3]) for (const [i, p] of panels(s, n).entries()) {
    const room = n === 1 ? WHOLE : n === 2 ? [L, R][i] : THREE[i], [lo, hi] = limits(room, p, src), w = (h: number) => (h * src.h * p.w) / p.h / src.w;
    for (const h of [hi, (lo + hi) / 2, lo]) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const at = settle({ x: room.x + room.w / 2, y: room.y + room.h / 2, h }, room, p, src), f = settle({ ...at, x: at.x + dx, y: at.y + dy, past: true }, room, p, src);
      close(f.h, at.h, 1e-9); assert.equal(f.past, true, `${s} ${n} ${dx} ${dy}`); assert.ok(dx ? f.x !== at.x && Math.abs(f.y - at.y) < 1e-9 : f.y !== at.y && Math.abs(f.x - at.x) < 1e-9, "only the way it was pulled");
      const over = Math.max(room.x - (f.x - w(f.h) / 2), f.x + w(f.h) / 2 - room.x - room.w) / w(f.h), under = Math.max(room.y - (f.y - f.h / 2), f.y + f.h / 2 - room.y - room.h) / f.h; close(dx ? over : under, 0.2, 0.002);
      const kept = framesOf([[f]], 1); assert.ok(kept && same([kept[0][0]], [f]) && kept[0][0].past, "the server takes it as it is");
    }
  }
});
test("inside the picture nothing is marked as past it, and without past it stops at the edge as before", () => {
  const p = panels("vertical", 1)[0], src = { w: 1280, h: 720 };
  assert.deepEqual(toSend([settle({ x: 0.5, y: 0.5, h: 0.6, past: true }, WHOLE, p, src)]).map(([f]) => Object.keys(f)), [["x", "y", "h"]]);
  const f = settle({ x: 0.5, y: 0.9, h: 0.6 }, WHOLE, p, src); close(f.y, 0.7); assert.equal(f.past, undefined);
});
test("moved up past a name label: how much to leave out goes along, only while it's needed", () => {
  const w = 640, h = 360, data = new Uint8ClampedArray(w * h * 4).fill(200), shot = { data, width: w, height: h, colorSpace: "srgb" } as ImageData, p = panels("wide", 1)[0];
  for (let y = 336; y < h; y++) for (let x = 0; x < 120; x++) { const ink = y > 342 && y < 354 && x > 8 && x < 110 && x % 6 < 2; data.set(ink ? [255, 255, 255, 255] : [28, 60, 120, 255], (y * w + x) * 4); }
  const seen = new Map(), up = withFoot({ x: 0.5, y: 0.65, h: 1, past: true }, WHOLE, p, shot, seen); assert.ok(up.foot! > 0.06 && up.foot! < 0.09, String(up.foot)); assert.equal(up.past, true);
  assert.equal(withFoot({ ...up, y: 0.45 }, WHOLE, p, shot, seen).foot, undefined, "moved down: the label is in the picture, whole");
  assert.equal(settle({ ...up, y: 0.5 }, WHOLE, p, { w, h }).foot, undefined, "back inside");
});
test("an upright phone's picture zooms out until all of it shows, only when the clip maker says so; nobody else's does", () => {
  const src = { w: 1920, h: 1080 }, phone = { x: 0.6, y: 0, w: (1080 * 9 / 16) / 1920, h: 1 };
  for (const [s, n] of [["vertical", 1], ["vertical", 2], ["square", 1], ["square", 3], ["wide", 1]] as const) {
    const p = panels(s, n)[0], [lo, hi, soft] = limits(phone, p, src), [lo2, hi2, soft2] = limits(phone, p, src, true);
    close(hi2, 1, 1e-9); assert.ok(hi < 0.98 && lo === lo2 && soft === soft2, "how close it comes is the same");
    const f = settle({ x: 0.7, y: 0.5, h: hi2, out: true }, phone, p, src); close(f.h, 1, 1e-9); assert.equal(f.out, true); assert.equal(f.past, undefined);
    assert.equal(settle({ x: 0.7, y: 0.5, h: hi2 }, phone, p, src).out, undefined); close(settle({ x: 0.7, y: 0.5, h: hi2 }, phone, p, src).h, hi, 1e-6);
    assert.equal(settle({ ...f, h: hi * 0.9 }, phone, p, src).out, undefined, "zoomed back in: as any other");
    const moved = settle({ ...f, y: f.y + 0.1, past: true }, phone, p, src); close(moved.h, f.h, 1e-9); assert.ok(moved.out && moved.past, "Move keeps the zoom");
    const kept = framesOf([[moved]], 1); assert.ok(kept?.[0][0].out && kept[0][0].past, "the server takes it as it is");
  }
  for (const [room, s, n] of [[WHOLE, "vertical", 1], [L, "vertical", 2], [WHOLE, "wide", 1], [THREE[0], "square", 3]] as const) { const p = panels(s, n)[0], size = { w: 1280, h: 720 }; assert.deepEqual(limits(room, p, size, true), limits(room, p, size), "a picture as wide as it's tall, or wider: as before"); }
});
