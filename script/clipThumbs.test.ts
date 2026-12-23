// The thumbnail we pick: which moments are looked at, which is chosen, and that no head is cut off (agent/clipThumbs.ts).
import test, { after } from "node:test"; import assert from "node:assert/strict"; import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs"; import os from "node:os"; import path from "node:path"; import sharp from "sharp";
import { allOfHead, bestMoments, bestOf, frameHead, isBad, isGood, keepHead, makeThumbs, patchScore, pickMoments, rankFaces, verdictsOf, withAir, type Ask, type ThumbJob, type Verdict } from "../agent/clipThumbs.js";
import type { Box } from "../agent/pairFrame.js";
const dir = mkdtempSync(path.join(os.tmpdir(), "thumb-test-")); after(() => rmSync(dir, { recursive: true, force: true }));
const V: Verdict = { n: 1, eyes: "open", looking: "camera", mouth: "relaxed", covered: false, whole_head: true, sharp: true, x: 0.3, y: 0.2, w: 0.4, h: 0.5 };

test("moments: spread over the clip, the sharp and still ones, never one seen before", () => {
  const s = Array.from({ length: 160 }, (_, i) => ({ sharp: i % 10 === 3 ? 100 : 20, moved: i % 10 === 3 ? 1 : 10, light: 90 }));
  const a = pickMoments(s, 16); assert.equal(a.length, 16); assert.ok(a.every((i) => i % 10 === 3)); assert.ok(a.every((i, k) => i >= k * 10 && i < k * 10 + 10));
  const b = pickMoments(s, 16, new Set(a)); assert.equal(new Set(b).size, 16); assert.ok(b.every((i) => !a.includes(i)));
  // Eyes open for two seconds of a minute, and those not the sharpest: found within three looks, all but one time in twenty.
  let missed = 0; for (let from = 0; from < 116; from++) { const t = Array.from({ length: 120 }, (_, i) => ({ sharp: i >= from && i < from + 4 ? 80 : 100 + (i % 7), moved: 2, light: 90 })), had = new Set<number>(); for (let k = 0; k < 3; k++) pickMoments(t, 16, had).forEach((i) => had.add(i)); if (![0, 1, 2, 3].some((k) => had.has(from + k))) missed++; }
  assert.ok(missed <= 5, `${missed} of 116`);
  assert.deepEqual(pickMoments([{ sharp: 9, moved: 0, light: 2 }, { sharp: 1, moved: 0, light: 60 }]), [1], "a black frame is no thumbnail");
  assert.deepEqual(pickMoments([], 16), []);
  const flat = new Uint8Array(100).fill(80), edge = flat.map((v, i) => (i % 2 ? 160 : v)); assert.ok(patchScore(edge, null, 10, 10).sharp > patchScore(flat, null, 10, 10).sharp); assert.ok(patchScore(edge, flat, 10, 10).moved > 30);
});
test("the pick: open eyes before everything, never shut eyes or a hand over the face", () => {
  const of = (...v: Partial<Verdict>[]) => bestOf(v.map((x, order) => ({ v: { ...V, ...x }, order })))?.v;
  assert.equal(of({ eyes: "closed" }, { covered: true }), undefined);
  assert.equal(of({ n: 1, eyes: "half" }, { n: 2, mouth: "talking" }, { n: 3, looking: "down" })?.n, 2, "the judge's order is not the last word");
  assert.equal(of({ n: 1, whole_head: false }, { n: 2, looking: "away", mouth: "talking" })?.n, 2);
  assert.equal(of({ n: 5 }, { n: 6 })?.n, 5);
  assert.ok(isGood(V) && !isGood({ ...V, mouth: "talking" }) && isBad({ ...V, covered: true }));
  assert.equal(verdictsOf({ picks: [V, { ...V }, { ...V, n: 40 }, { ...V, n: 2, x: 7 }, null, { ...V, n: 3 }] }, 16).length, 2);
  for (const bad of [null, {}, { picks: "3" }]) assert.deepEqual(verdictsOf(bad, 16), []);
});
const holds = (c: Box, b: Box) => b.x >= c.x - 0.01 && b.y >= c.y - 0.01 && b.x + b.w <= c.x + c.w + 0.01 && b.y + b.h <= c.y + c.h + 0.01;
test("no head is cut: moved over, then further out, then the whole picture", () => {
  const room: Box = { x: 100, y: 50, w: 900, h: 900 }, src = { w: 1920, h: 1080 };
  let moved = 0, out = 0, whole = 0;
  for (let i = 0; i < 3000; i++) {
    const r = Math.random, aspect = [1080 / 846, 538 / 860, 1080 / 1700][i % 3], w = 60 + r() * 600, h = w * (1.1 + r() * 0.4), head = { x: room.x + r() * Math.max(0, room.w - w), y: room.y + r() * Math.max(0, room.h - h), w: Math.min(w, room.w), h: Math.min(h, room.h) };
    const ch = 120 + r() * 700, cw = Math.min(ch * aspect, room.w), cut = { w: cw, h: cw / aspect, x: room.x + r() * (room.w - cw), y: room.y + r() * Math.max(0, room.h - cw / aspect) };
    const got = keepHead(cut, head, room, aspect);
    if (!got) { const n = withAir(head, room, 0.25, -1.2), all = allOfHead(head, room, aspect); assert.ok(Math.max(n.h, n.w / aspect) * 1.01 * aspect > room.w || Math.max(n.h, n.w / aspect) * 1.01 > room.h); assert.ok(holds(all, withAir(head, room, 0.6)) && holds(room, all)); whole++; continue; }
    assert.ok(holds(got, withAir(head, room, 0.25, -1.2)), JSON.stringify({ cut, head, got })); assert.ok(holds(room, got)); assert.ok(Math.abs(got.w / got.h - aspect) < 0.02);
    if (holds(cut, withAir(head, room))) { for (const k of ["x", "y", "w", "h"] as const) assert.ok(Math.abs(got[k] - cut[k]) < 0.01, "their framing holds the head already: left alone"); } else if (got.h > cut.h + 1) out++; else moved++;
    assert.ok(holds(frameHead(head, room, aspect, src), { ...head, h: 1, w: 1, x: head.x + head.w / 2, y: head.y + head.h / 2 }));
  }
  assert.ok(moved > 100 && out > 100 && whole > 20, `${moved} ${out} ${whole}`);
});

// Two people side by side. One flat face each (a yellow box), lit up green while their "eyes are open": at different times.
const W = 1280, H = 720, A: Box = { x: 40, y: 60, w: 580, h: 600 }, B: Box = { x: 660, y: 60, w: 580, h: 600 }, FACE = { A: { x: 230, y: 66, w: 200, h: 260 }, B: { x: 850, y: 300, w: 200, h: 260 } };
const src = path.join(dir, "two.mp4"), box = (b: Box, c: string, when = "1") => `drawbox=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}:color=${c}:t=fill:enable='${when}'`;
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=0x0a398f:s=${W}x${H}:r=10:d=20`, "-vf", [box(A, "0xb43c3c"), box(B, "0x3c7896"), box(FACE.A, "yellow"), box(FACE.B, "yellow"), box(FACE.A, "0x00ff00", "between(t,3,7)"), box(FACE.B, "0x00ff00", "between(t,12,16)")].join(","), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "6", "-pix_fmt", "yuv420p", src]);
const run = (cmd: string, args: string[]) => new Promise<string>((ok, no) => { const p = spawn(cmd, args); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("close", (c) => (c ? no(new Error(e.slice(-400))) : ok(e))); });
/** Stands in for Claude: reads each numbered square the way the prompt asks, by colour. */
const judge = (o: { calls: string[]; none?: boolean }): Ask => async (sheet, _p, tool) => {
  o.calls.push(tool.name);
  const { data, info } = await sharp(sheet).removeAlpha().raw().toBuffer({ resolveWithObject: true }), out: Verdict[] = [];
  for (let n = 1; n <= (info.width / 336) * (info.height / 336); n++) {
    let x0 = 336, y0 = 336, x1 = -1, y1 = -1, open = 0, all = 0;
    for (let y = 2; y < 334; y += 2) for (let x = 2; x < 334; x += 2) { if (x < 48 && y < 38) continue; const i = ((Math.floor((n - 1) / 4) * 336 + y) * info.width + ((n - 1) % 4) * 336 + x) * 3, [r, g, b] = [data[i], data[i + 1], data[i + 2]]; if (g > 180 && b < 90) { all++; if (r < 110) open++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
    if (all > 40) out.push({ ...V, n, eyes: !o.none && open > all / 2 ? "open" : "closed", x: x0 / 336, y: y0 / 336, w: (x1 - x0) / 336, h: (y1 - y0) / 336 });
  }
  return { input: tool.name === "heads" ? { heads: out } : { picks: out.sort((a, b) => Number(b.eyes === "open") - Number(a.eyes === "open")).slice(0, 3) }, costUsd: 0.005 };
};
const part = (b: Box) => ({ x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H });
const JOB: ThumbJob = { clipId: 1, claim: "c", look: "l", url: src, startSec: 0, endSec: 20, shapes: ["vertical", "square", "wide"], title: "Hold the line", subtitle: "Morning Muster", view: "both", people: [part(A), part(B)], cuts: false, auto: {}, set: {} };
/** How much of each colour is in one part of a drawn thumbnail. */
const seen = async (jpg: Buffer, b: { left: number; top: number; width: number; height: number }) => { const { data, info } = await sharp(jpg).extract(b).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let open = 0, shut = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) { const i = (y * info.width + x) * 3; if (data[i + 1] > 180 && data[i + 2] < 90) { if (data[i] < 110) open++; else shut++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } } return { open, shut, ratio: (x1 - x0) / (y1 - y0), top: y0 }; };
const HALF = { vertical: [{ left: 0, top: 224, width: 1080, height: 840 }, { left: 0, top: 1080, width: 1080, height: 836 }], square: [{ left: 0, top: 224, width: 534, height: 850 }, { left: 546, top: 224, width: 534, height: 850 }], wide: [{ left: 0, top: 0, width: 950, height: 1080 }, { left: 970, top: 0, width: 950, height: 1080 }] };

test("two people: each from their own moment, whole heads, in all three shapes", async () => {
  // Their own framing for the tall one takes the top off the first person's head; the square goes by ours.
  const o = { calls: [] as string[] }, tight = [{ x: 0.26, y: 0.6, h: 0.4 }];
  const r = await makeThumbs({ ...JOB, set: { vertical: [tight, [{ x: 0.74, y: 0.6, h: 0.7 }]] }, auto: { square: [[{ x: 0.26, y: 0.5, h: 0.8 }], [{ x: 0.74, y: 0.5, h: 0.8 }]] } }, run, judge(o));
  assert.deepEqual(r.pictures.map((p) => p.shape), ["vertical", "square", "wide"]); assert.ok(o.calls.length <= 4); assert.ok(r.costUsd > 0);
  for (const p of r.pictures) {
    assert.ok(p.at[0] >= 3 && p.at[0] <= 7.1 && p.at[1] >= 12 && p.at[1] <= 16.1, JSON.stringify(p.at));
    const { width, height } = await sharp(p.jpg).metadata(); assert.deepEqual([width, height], p.shape === "vertical" ? [1080, 1920] : p.shape === "square" ? [1080, 1080] : [1920, 1080]);
    for (const h of HALF[p.shape]) { const s = await seen(p.jpg, h); assert.ok(s.open > 2000 && s.shut < s.open * 0.03, `${p.shape} ${JSON.stringify(s)}`); assert.ok(Math.abs(s.ratio - 200 / 260) < 0.05, `${p.shape}: all of the head, not stretched ${JSON.stringify(s)}`); }
    assert.equal(p.split?.axis, p.shape === "vertical" ? "y" : p.shape === "square" ? "x" : undefined); assert.equal(p.top > 0, p.shape !== "wide");
  }
});
test("a head against the edge of what we looked at: looked at again in all of their picture", async () => {
  const o = { calls: [] as string[] }, low = [{ x: 0.26, y: 0.75, h: 0.4 }];
  const r = await makeThumbs({ ...JOB, view: "speaker", shapes: ["square"], auto: { square: [low] } }, run, judge(o)), s = await seen(r.pictures[0].jpg, { left: 0, top: 224, width: 1080, height: 850 });
  assert.ok(o.calls.length >= 2); assert.ok(s.open > 2000 && Math.abs(s.ratio - 200 / 260) < 0.05, JSON.stringify(s));
});
test("an older clip we know nothing about, one person, and one that switches cameras", async () => {
  for (const [what, job] of [["old", { people: null, cuts: null, view: null }], ["cuts", { people: null, cuts: true, view: null, shapes: ["vertical"] }], ["one", { view: "speaker", shapes: ["square"], auto: { square: [[{ x: 0.74, y: 0.5, h: 0.6 }]] } }]] as [string, Partial<ThumbJob>][]) {
    const o = { calls: [] as string[] }, r = await makeThumbs({ ...JOB, ...job }, run, judge(o)), p = r.pictures[0];
    if (what === "one") { assert.equal(p.at.length, 1); assert.ok(p.at[0] >= 12 && p.at[0] <= 16.1, String(p.at)); } else assert.equal(o.calls[0], "heads");
    const s = await seen(p.jpg, { left: 0, top: 224, width: 1080, height: p.shape === "vertical" ? 1690 : 850 }); assert.ok(s.open > 2000, `${what} ${JSON.stringify(s)}`);
  }
});
test("nobody with their eyes open: no thumbnail, and it says what was spent", async () => {
  await assert.rejects(makeThumbs(JOB, run, judge({ calls: [], none: true })), (e: Error & { costUsd?: number }) => /eyes open/.test(e.message) && (e.costUsd ?? 0) > 0);
  await assert.rejects(makeThumbs({ ...JOB, url: path.join(dir, "gone.mp4") }, run, judge({ calls: [] })), (e: Error) => !/eyes open/.test(e.message));
});
const face = (blink: number, more: object = {}) => ({ blink, lips: 0.01, yaw: 0, ...more }), flat = (n: number) => Array.from({ length: n }, () => ({ sharp: 10, moved: 1 }));
test("measured faces: a blink is judged against that person's own eyes, and the best moments are spread out", () => {
  // Wide open 0.1, a blink 0.7. Someone with narrow eyes, or reading, sits at 0.5 all along: that's them, not a blink. 0.8 is.
  assert.deepEqual(rankFaces([face(0.1), face(0.12), face(0.7), face(0.11), null], flat(5)).map((x) => x && x.shut), [false, false, true, false, null]);
  assert.deepEqual(rankFaces([0.5, 0.55, 0.52, 0.8, 0.51].map((b) => face(b)), flat(5)).map((x) => x!.shut), [false, false, false, true, false]);
  assert.deepEqual(rankFaces([null, null], flat(2)), [null, null]);
  const w = rankFaces([face(0.1), face(0.1, { yaw: 40 }), face(0.1, { lips: 0.09 }), face(0.1, { smile: 0.8 }), face(0.1, { frown: 0.6 })], flat(5)).map((x) => x!.worth);
  assert.ok(w[3] > w[0] && w[0] > w[1] && w[0] > w[2] && w[0] > w[4]);
  const many = rankFaces(Array.from({ length: 48 }, (_, i) => face(i >= 20 && i < 28 ? 0.05 : i === 40 ? 0.8 : 0.1)), flat(48)), best = bestMoments(many, 8);
  assert.equal(best.length, 8); assert.ok(!best.includes(40)); assert.ok(best.every((v, i) => !i || v - best[i - 1] >= 2));
  assert.ok(bestMoments(many, 8, new Set(best)).every((v) => !best.includes(v)));
  assert.deepEqual(bestMoments([null, { worth: 1, shut: true }]), []);
});
/** Our painted people have no real face: a finder that sees them, eyes and all, by their colours. */
const finder = (blinkAt: (t: number, i: number) => number, seen: number[] = []) => async () => ({ faces: async (_img: unknown, room?: Box) => { const i = room && room.x > W * 0.4 ? 1 : 0, own = i ? B : A, k = (seen[i] = (seen[i] ?? 0) + 1) - 1; return [{ mesh: { x: own.x + own.w / 2 - 90, y: own.y + own.h * 0.3, w: 180, h: 200 }, score: 0.9, sure: 5, blink: blinkAt(k, i), lips: 0, smile: 0, frown: 0, yaw: 0 }]; } });
test("measured shut is shut, whatever Claude says", async () => {
  const o = { calls: [] as string[] };
  await assert.rejects(makeThumbs({ ...JOB, view: "speaker", shapes: ["square"], auto: { square: [[{ x: 0.26, y: 0.5, h: 0.8 }]] } }, run, judge(o), undefined, finder(() => 0.9)), /eyes open/);
  assert.deepEqual(o.calls, [], "and Claude isn't asked");
});
test("their own thumbnails after an edit: the same moment, drawn again, without asking Claude", async () => {
  const o = { calls: [] as string[] }, fr = [[{ x: 0.26, y: 0.5, h: 0.8 }], [{ x: 0.74, y: 0.5, h: 0.8 }]];
  const r = await makeThumbs({ ...JOB, shapes: [], redo: [{ shape: "square", at: [5, 14], frames: fr, key: "k1" }, { shape: "vertical", at: [5], frames: null, key: "k2" }, { shape: "wide", at: [5, 14], frames: null, key: "k3" }], auto: { vertical: fr } }, run, judge(o), undefined, async () => null);
  assert.deepEqual(o.calls, []); assert.equal(r.costUsd, 0); assert.deepEqual(r.pictures, []); assert.deepEqual(r.redone.map((p) => [p.shape, p.at]), [["square", [5, 14]], ["vertical", [5]], ["wide", [5, 14]]]);
  for (const h of HALF.square) { const s = await seen(r.redone[0].jpg, h); assert.ok(s.open > 2000 && s.shut < s.open * 0.03, JSON.stringify(s)); }
  // Nobody with their eyes open: ours isn't made, theirs still is.
  const x = await makeThumbs({ ...JOB, redo: [{ shape: "square", at: [5, 14], frames: fr, key: "k1" }] }, run, judge({ calls: [], none: true }), undefined, async () => null);
  assert.equal(x.pictures.length, 0); assert.equal(x.redone.length, 1);
});
test("the worker's box can build it: only files it fetches", () => {
  const s = readFileSync(new URL("../agent/clipThumbs.ts", import.meta.url), "utf8");
  for (const m of s.matchAll(/from "(\.[^"]+)"/g)) assert.match(m[1], /^\.\/|^\.\.\/server\/textPath\.js$/);
});
