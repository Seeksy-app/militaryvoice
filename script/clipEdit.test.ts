// The Edit clip window's one save: what's a change, what's refused, and that a refusal names its part (shared/clipEdit.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { captionStyleOf, changesAll, readEdit, type Edit, type EditNow } from "../shared/clipEdit.js";
const NOW: EditNow = { startSec: 100, endSec: 140, title: "Hold the line", subtitle: "Morning Muster", captionStyle: "", caption: "Words", view: "both", people: 2, shapes: ["vertical", "square"], cuts: false, length: 600.4 };
const F2 = [[{ x: 0.25, y: 0.5, h: 0.8 }], [{ x: 0.75, y: 0.5, h: 0.8 }]], F1 = [F2[0]];
const ok = (b: unknown, now: Partial<EditNow> = {}): Edit => { const r = readEdit(b, { ...NOW, ...now }); assert.ok("edit" in r, JSON.stringify(r)); return r.edit; };
const no = (b: unknown, now: Partial<EditNow> = {}) => { const r = readEdit(b, { ...NOW, ...now }); assert.ok("no" in r, JSON.stringify(r)); return [r.no.part, r.no.shape]; };
test("only what changed", () => {
  assert.deepEqual(ok({}), {}); assert.deepEqual(ok(null), {});
  assert.deepEqual(ok({ trim: { startSec: 100.2, endSec: 139.8 }, title: " Hold  the line ", subtitle: "Morning Muster", captionStyle: { scale: 1, pos: null }, view: "both", caption: "Words\r\n" }), {});
  const e = ok({ trim: { startSec: 98, endSec: 150 }, title: "New", subtitle: "", captionStyle: { scale: 1.25, pos: 0.7 }, view: "speaker", frames: { vertical: F1, square: null }, caption: "More" });
  assert.deepEqual(e, { startSec: 98, endSec: 150, title: "New", subtitle: "", captionStyle: '{"scale":1.25,"pos":0.7}', view: "speaker", frames: { vertical: F1, square: null }, caption: "More" });
  assert.equal(changesAll(e), true); assert.equal(changesAll(ok({ frames: { vertical: F2 }, caption: "x" })), false);
  assert.deepEqual(ok({ captionStyle: "" }, { captionStyle: '{"scale":1.25,"pos":null}' }), { captionStyle: "" });
  assert.equal(captionStyleOf('{"scale":1.25,"pos":0.7}'), '{"scale":1.25,"pos":0.7}');
});
test("a part that can't be used is named, one at a time", () => {
  for (const t of [null, {}, { startSec: 1 }, { startSec: "1", endSec: 20 }, { startSec: -3, endSec: 20 }, { startSec: 10, endSec: 14 }, { startSec: 0, endSec: 181 }, { startSec: 580, endSec: 602 }]) assert.deepEqual(no({ trim: t }), ["trim", undefined], JSON.stringify(t));
  assert.deepEqual(ok({ trim: { startSec: 580, endSec: 601 } }), { startSec: 580, endSec: 601 }); assert.ok(ok({ trim: { startSec: 580, endSec: 640 } }, { length: 0 }));
  assert.deepEqual(no({ title: "  " }), ["title", undefined]); assert.deepEqual(no({ title: "x".repeat(91) }), ["title", undefined]); assert.deepEqual(no({ subtitle: "x".repeat(71) }), ["subtitle", undefined]); assert.deepEqual(no({ subtitle: 5 }), ["subtitle", undefined]);
  for (const c of ["{", 5, { scale: 3 }, { scale: 1, pos: 2 }, { scale: "1" }, []]) assert.deepEqual(no({ captionStyle: c }), ["captions", undefined], JSON.stringify(c));
  assert.deepEqual(no({ view: "all" }), ["view", undefined]); assert.deepEqual(no({ view: "both" }, { view: null, people: 1 }), ["view", undefined]); assert.deepEqual(ok({ view: "speaker" }, { view: null }), {});
  assert.deepEqual(no({ caption: "x".repeat(2201) }), ["caption", undefined]); assert.deepEqual(no({ caption: null }), ["caption", undefined]);
  assert.deepEqual(no({ title: "Fine", caption: 5 }), ["caption", undefined]);
});
test("framing: for the view it will have, and only shapes the clip has", () => {
  assert.deepEqual(no({ frames: { vertical: F1 } }), ["frames", "vertical"]); assert.deepEqual(no({ frames: { vertical: F2, square: F1 } }), ["frames", "square"]);
  assert.deepEqual(no({ frames: { square: F2 }, view: "speaker" }), ["frames", "square"]); assert.ok(ok({ frames: { square: F1 } }, { view: null }).frames);
  assert.deepEqual(no({ frames: { square: F2 } }, { shapes: ["vertical"] }), ["frames", "square"]); assert.deepEqual(no({ frames: { wide: F2 } }), ["frames", undefined]); assert.deepEqual(no({ frames: [] }), ["frames", undefined]);
  assert.deepEqual(no({ frames: { square: F1 } }, { view: null, cuts: true }), ["frames", "square"]); assert.deepEqual(ok({ frames: { square: null } }, { cuts: true }), { frames: { square: null } });
});

test("shapes that show different people: either choice is a change, and each framing is read for its own shape", () => {
  const mixed = { view: null, views: { vertical: "speaker", square: "both" } as const };
  assert.deepEqual(ok({ view: "both" }, mixed), { view: "both" }); assert.deepEqual(ok({ view: "speaker" }, mixed), { view: "speaker" });
  assert.ok(ok({ frames: { square: F2 } }, mixed).frames); assert.deepEqual(no({ frames: { vertical: F2 } }, mixed), ["frames", "vertical"]); assert.ok(ok({ view: "both", frames: { vertical: F2 } }, mixed).frames);
});

test("a clip nobody has looked at: the page finds the two, and either choice is kept", () => {
  const old = { view: null, views: {}, unknown: true };
  assert.deepEqual(ok({ view: "both" }, old), { view: "both" }); assert.deepEqual(ok({ view: "speaker" }, old), { view: "speaker" });
  assert.deepEqual(ok({ view: "both", frames: { vertical: F2 } }, old), { view: "both", frames: { vertical: F2 } }); assert.deepEqual(ok({ view: "speaker", frames: { vertical: F1, square: F1 } }, old), { view: "speaker", frames: { vertical: F1, square: F1 } });
  assert.deepEqual(no({ view: "both", frames: { vertical: F1 } }, old), ["frames", "vertical"]); assert.deepEqual(no({ view: "speaker", frames: { square: F2 } }, old), ["frames", "square"]);
  assert.deepEqual(no({ frames: { vertical: F2 } }, old), ["frames", "vertical"], "two frames need the choice with them");
  // Looked at, and one person found: as before.
  assert.deepEqual(no({ view: "both" }, { ...old, unknown: false }), ["view", undefined]); assert.deepEqual(ok({ view: "speaker" }, { ...old, unknown: false }), {}); assert.deepEqual(no({ view: "both" }, { ...old, cuts: true }), ["view", undefined]);
});

test("three people: everyone, any two, or one", () => {
  const F3 = [...F2, F2[0]], three = { view: "all" as const, people: 3 };
  assert.deepEqual(ok({ view: "all" }, three), {}); assert.deepEqual(ok({ view: "both", pair: [0, 2] }, three), { view: "both", pair: [0, 2] }); assert.deepEqual(ok({ view: "speaker" }, three), { view: "speaker" });
  // Another two is a change, the same two isn't.
  const two = { view: "both" as const, pair: [0, 2] as [number, number], people: 3 };
  assert.deepEqual(ok({ view: "both", pair: [0, 2] }, two), {}); assert.deepEqual(ok({ view: "both", pair: [1, 2] }, two), { view: "both", pair: [1, 2] }); assert.deepEqual(ok({ view: "all" }, two), { view: "all" });
  assert.equal(changesAll(ok({ view: "both", pair: [1, 2] }, two)), true);
  // Which two has to be said, and make sense. Two-person clips have no such choice.
  for (const pair of [undefined, null, [2, 0], [0, 0], [0, 3], [0], "02"]) assert.deepEqual(no({ view: "both", ...(pair === undefined ? {} : { pair }) }, three), ["view", undefined], JSON.stringify(pair));
  assert.deepEqual(no({ pair: [0, 1] }, three), ["view", undefined]); assert.deepEqual(no({ view: "all", pair: [0, 1] }, three), ["view", undefined]); assert.deepEqual(no({ view: "both", pair: [0, 1] }), ["view", undefined]); assert.deepEqual(no({ view: "all" }, { view: null, people: 1 }), ["view", undefined]);
  // Frames: one list for each person who will show.
  assert.ok(ok({ frames: { square: F3 } }, three).frames); assert.deepEqual(no({ frames: { square: F2 } }, three), ["frames", "square"]); assert.ok(ok({ view: "both", pair: [0, 1], frames: { square: F2 } }, three).frames); assert.deepEqual(no({ view: "both", pair: [0, 1], frames: { square: F3 } }, three), ["frames", "square"]); assert.deepEqual(no({ frames: { square: F3 } }), ["frames", "square"]);
  // A clip from before we looked for three: the page found them itself.
  assert.deepEqual(ok({ view: "all" }, { view: null, people: 0 }), { view: "all" }); assert.deepEqual(ok({ view: "both", pair: [0, 1], frames: { vertical: F2 } }, { view: null, people: 0 }), { view: "both", pair: [0, 1], frames: { vertical: F2 } }); assert.deepEqual(no({ view: "both" }, { view: null, people: 0 }), ["view", undefined]);
});
