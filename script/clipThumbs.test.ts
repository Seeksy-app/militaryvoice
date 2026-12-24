// The thumbnail we pick: which moments are looked at, which is chosen, and that no head is cut off (agent/clipThumbs.ts).
import test, { after } from "node:test"; import assert from "node:assert/strict"; import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs"; import os from "node:os"; import path from "node:path"; import sharp from "sharp";
import { allOfHead, bestMoments, bestOf, detailOf, frameHead, isBad, isGood, keepHead, makeThumbs, patchScore, pickMoments, rankFaces, verdictsOf, withAir, type Ask, type ThumbJob, type Verdict } from "../agent/clipThumbs.js";
import type { Box } from "../agent/pairFrame.js"; import { clearOfTag, cutsTag, tightTag } from "../agent/nameTag.js";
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
  // Two as good as each other: a frown or raised brows comes second. Never before open eyes, or a mouth caught mid-word.
  assert.equal(of({ n: 1, look: "tense" }, { n: 2, look: "warm" })?.n, 2); assert.equal(of({ n: 1, look: "tense" }, { n: 2 })?.n, 2);
  assert.equal(of({ n: 1, look: "tense" }, { n: 2, look: "warm", mouth: "talking" })?.n, 1); assert.equal(of({ n: 1, look: "warm", eyes: "half" }, { n: 2, look: "tense" })?.n, 2);
  assert.ok(isGood(V) && !isGood({ ...V, mouth: "talking" }) && isBad({ ...V, covered: true }));
  assert.equal(verdictsOf({ picks: [V, { ...V }, { ...V, n: 40 }, { ...V, n: 2, x: 7 }, null, { ...V, n: 3 }] }, 16).length, 2);
  for (const bad of [null, {}, { picks: "3" }]) assert.deepEqual(verdictsOf(bad, 16), []);
});
test("equally good: the clearly sharper one, and only then", () => {
  const of = (...v: (Partial<Verdict> & { d?: number })[]) => bestOf(v.map(({ d, ...x }, order) => ({ v: { ...V, ...x }, order, detail: d })))?.v.n;
  assert.equal(of({ n: 1, d: 100 }, { n: 2, d: 145 }), 1, "a little sharper is nothing"); assert.equal(of({ n: 1, d: 100 }, { n: 2, d: 160 }, { n: 3, d: 200 }), 3);
  for (const worse of [{ eyes: "half" }, { mouth: "talking" }, { look: "tense" }, { looking: "away" }, { whole_head: false }, { eyes: "closed" }] as Partial<Verdict>[]) assert.equal(of({ n: 1, d: 100 }, { ...worse, n: 2, d: 900 }), 1, JSON.stringify(worse));
  assert.equal(of({ n: 1 }, { n: 2, d: 900 }), 1, "not measured: the judge's order"); assert.equal(of({ n: 1, d: 100 }, { n: 2 }), 1);
  const w = 40, h = 50, lines = Uint8Array.from({ length: w * h }, (_, i) => (i % w % 8 < 4 ? 60 : 180)), soft = Uint8Array.from({ length: w * h }, (_, i) => 120 + 60 * Math.sin(((i % w) / 8) * 2 * Math.PI)); assert.ok(detailOf(lines, w, h) > detailOf(soft, w, h) * 2); assert.equal(detailOf(new Uint8Array(4), 2, 2), 0);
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
  assert.deepEqual(r.pictures.map((p) => p.shape), ["vertical", "square", "wide"]); assert.deepEqual([...o.calls].sort(), ["heads", "heads", "name_tags", "thumbnail_picks", "thumbnail_picks"]); assert.ok(r.costUsd > 0);
  for (const p of r.pictures) {
    assert.ok(p.at[0] >= 3 && p.at[0] <= 7.1 && p.at[1] >= 12 && p.at[1] <= 16.1, JSON.stringify(p.at));
    const { width, height } = await sharp(p.jpg).metadata(); assert.deepEqual([width, height], p.shape === "vertical" ? [1080, 1920] : p.shape === "square" ? [1080, 1080] : [1920, 1080]);
    for (const h of HALF[p.shape]) { const s = await seen(p.jpg, h); assert.ok(s.open > 2000 && s.shut < s.open * 0.03, `${p.shape} ${JSON.stringify(s)}`); assert.ok(Math.abs(s.ratio - 200 / 260) < 0.05, `${p.shape}: all of the head, not stretched ${JSON.stringify(s)}`); }
    assert.equal(p.split?.axis, p.shape === "vertical" ? "y" : p.shape === "square" ? "x" : undefined); assert.equal(p.top > 0, p.shape !== "wide");
  }
});
test("a short recording: the clip is kept a little longer than the video is, and still gets its thumbnail", async () => {
  const r = await makeThumbs({ ...JOB, endSec: 21 }, run, judge({ calls: [] })); assert.equal(r.pictures.length, 3); assert.ok(r.pictures.every((p) => p.at.every((t) => t < 20)));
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
test("one person in the vertical and both in the square: each thumbnail as its own video has it", async () => {
  const o = { calls: [] as string[] }, r = await makeThumbs({ ...JOB, views: { vertical: "speaker", square: "both" }, set: { vertical: [[{ x: 0.74, y: 0.6, h: 0.7 }]] }, auto: { square: [[{ x: 0.26, y: 0.5, h: 0.8 }], [{ x: 0.74, y: 0.5, h: 0.8 }]] } }, run, judge(o)), of = (s: string) => r.pictures.find((p) => p.shape === s)!;
  assert.equal(r.pictures.length, 3); assert.equal(of("vertical").at.length, 1); assert.ok(of("vertical").at[0] >= 12 && of("vertical").at[0] <= 16.1, "the one they framed it on"); assert.equal(of("vertical").split, null); assert.equal(of("square").at.length, 2); assert.equal(of("square").split?.axis, "x"); assert.equal(of("wide").at.length, 2);
  assert.ok((await seen(of("vertical").jpg, { left: 0, top: 224, width: 1080, height: 1690 })).open > 2000);
});
// Three people, two on top and one below (24 Dec 2026), each with their eyes open at another time.
const C3: Box[] = [{ x: 0, y: 0, w: 640, h: 360 }, { x: 640, y: 0, w: 640, h: 360 }, { x: 320, y: 360, w: 640, h: 360 }], F3 = C3.map((b, i) => ({ x: b.x + [250, 200, 300][i], y: b.y + 60, w: 130, h: 170 })), OPEN = [[2, 5], [8, 11], [14, 17]], src3 = path.join(dir, "three.mp4");
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=black:s=${W}x${H}:r=10:d=20`, "-vf", [...C3.map((b, i) => box(b, ["0xb43c3c", "0x3c7896", "0x7850a0"][i])), ...F3.map((b) => box(b, "yellow")), ...F3.map((b, i) => box(b, "0x00ff00", `between(t,${OPEN[i]})`))].join(","), "-pix_fmt", "yuv420p", src3]);
test("three people: everyone, two of them, or one, the same as the video", async () => {
  const job: ThumbJob = { ...JOB, url: src3, people: C3.map(part) }, at = (i: number, t: number) => t >= OPEN[i][0] && t <= OPEN[i][1] + 0.1, inPart = (p: { shape: string }, b: number[]) => { const [w, h] = p.shape === "vertical" ? [1080, 1920] : [1080, 1080]; return { left: Math.ceil(b[0] * w), top: Math.ceil(b[1] * h), width: Math.floor(b[2] * w) - 2, height: Math.floor(b[3] * h) - 2 }; };
  const all = await makeThumbs({ ...job, view: "all" }, run, judge({ calls: [] })); assert.equal(all.pictures.length, 3);
  for (const p of all.pictures) {
    assert.equal(p.at.length, 3); p.at.forEach((t, i) => assert.ok(at(i, t), `${p.shape} ${p.at}`));
    if (p.shape === "wide") { assert.equal(p.parts, undefined); continue; }
    assert.equal(p.split, null); assert.equal(p.parts?.length, 3);
    for (const b of p.parts!) { const s = await seen(p.jpg, inPart(p, b)); assert.ok(s.open > 2000 && s.shut < s.open * 0.03 && Math.abs(s.ratio - 130 / 170) < 0.05, `${p.shape}: a whole head, eyes open ${JSON.stringify(s)}`); }
  }
  const two = await makeThumbs({ ...job, view: "both", pair: [0, 2] }, run, judge({ calls: [] }));
  for (const p of two.pictures) { if (p.shape === "wide") { assert.equal(p.at.length, 3); continue; } assert.equal(p.at.length, 2); assert.ok(at(0, p.at[0]) && at(2, p.at[1]), String(p.at)); assert.ok(p.split); for (const h of HALF[p.shape]) assert.ok((await seen(p.jpg, h)).open > 2000); }
  const one = await makeThumbs({ ...job, view: "speaker", auto: { square: [[{ x: 0.75, y: 0.2, h: 0.4 }]], vertical: [[{ x: 0.75, y: 0.2, h: 0.4 }]] } }, run, judge({ calls: [] }));
  for (const p of one.pictures) if (p.shape !== "wide") { assert.equal(p.at.length, 1); assert.ok(at(1, p.at[0]), String(p.at)); }
});
test("nobody with their eyes open: no thumbnail, and it says what was spent", async () => {
  await assert.rejects(makeThumbs(JOB, run, judge({ calls: [], none: true })), (e: Error & { costUsd?: number }) => /good enough/.test(e.message) && (e.costUsd ?? 0) > 0);
  await assert.rejects(makeThumbs({ ...JOB, url: path.join(dir, "gone.mp4") }, run, judge({ calls: [] })), (e: Error) => !/good enough/.test(e.message));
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
  await assert.rejects(makeThumbs({ ...JOB, faces: true, view: "speaker", shapes: ["square"], auto: { square: [[{ x: 0.26, y: 0.5, h: 0.8 }]] } }, run, judge(o), undefined, finder(() => 0.9)), /good enough/);
  assert.deepEqual(o.calls, [], "and Claude isn't asked");
});
test("no face is measured unless the server says so, and then nothing about one is told", async () => {
  let opened = 0; const never = async () => { opened++; return null; }, one = { ...JOB, view: "speaker" as const, shapes: ["square" as const], auto: { square: [[{ x: 0.26, y: 0.5, h: 0.8 }]] } };
  const off = await makeThumbs({ ...one, redo: [{ shape: "vertical", at: [5], frames: null, key: "k" }] }, run, judge({ calls: [] }), undefined, never);
  assert.equal(opened, 0, "not even loaded"); assert.match(off.note, /^person 1: [\d.]+s, 16 moments looked at/); assert.doesNotMatch(off.note, /eyes|camera|mouth|relaxed|measured|head/);
  await makeThumbs({ ...one, faces: true }, run, judge({ calls: [] }), undefined, never); assert.equal(opened, 1);
});
test("a name tag is all in or all out, with the head in it and the same proportions", () => {
  const room: Box = { x: 100, y: 50, w: 860, h: 900 }, tag: Box = { x: 124, y: 852, w: 400, h: 74 }, head: Box = { x: 400, y: 200, w: 260, h: 340 };
  const at = (cut: Box, need = head, t = tag) => { const c = clearOfTag(cut, need, t, room); if (c) { assert.ok(!cutsTag(c, t), JSON.stringify(c)); assert.ok(holds(c, need) && holds({ ...room, w: room.w + 1, h: room.h + 1 }, c)); assert.ok(Math.abs(c.w / c.h - cut.w / cut.h) < 0.001); } return c; };
  const clean = { x: 200, y: 100, w: 700, h: 600 }; assert.equal(at(clean), clean, "clear of it already: left alone");
  const up = at({ x: 200, y: 280, w: 700, h: 600 }, { ...head, y: 285 })!; assert.ok(up.y + up.h <= tag.y && Math.abs(up.h - 600) < 13, "moved up, above it");
  const side = at({ x: 380, y: 60, w: 400, h: 880 }, { ...head, x: 560, y: 100, w: 200, h: 780 })!; assert.ok(side.x >= tag.x + tag.w, "no room above: past its side");
  const wide = at({ x: 300, y: 60, w: 640, h: 880 }, { ...head, x: 380, y: 100, h: 780 })!; assert.ok(wide.x <= tag.x && wide.y + wide.h >= tag.y + tag.h, "no room there either: all of it shows");
  assert.equal(at({ x: 300, y: 60, w: 640, h: 880 }, { x: 310, y: 70, w: 620, h: 860 }), null, "a head that fills it comes first");
});
test("a name tag in the recording: found from a rough guess, and no scrap of it in any thumbnail", async () => {
  // A magenta card with dark lines for words, at the bottom left of each picture.
  const tags = [A, B].map((b) => ({ x: b.x + 16, y: b.y + b.h - 66, w: 330, h: 50 })), file = path.join(dir, "tags.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", tags.flatMap((t) => [box(t, "0xff00ff"), ...[0, 1, 2, 3, 4, 5].map((k) => box({ x: t.x + 14 + k * 52, y: t.y + 12, w: 36, h: 26 }, "0x101010"))]).join(","), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "6", "-pix_fmt", "yuv420p", file]);
  const o = { calls: [] as string[] }, look = judge(o), z = 640 / 600, dx = (640 - 580 * z) / 2, rough = { x: (30 * z + dx) / 640, y: (540 * z) / 640, w: (270 * z) / 640, h: (40 * z) / 640 };
  const ask: Ask = async (sheet, p, tool) => (tool.name === "name_tags" ? { input: { tags: [{ n: 1, ...rough }, { n: 2, ...rough }, { n: 9, ...rough }, null] }, costUsd: 0.001 } : look(sheet, p, tool));
  // The framing goes through the tag in both shapes.
  const fr = (h: number) => [[{ x: 0.3, y: 0.62, h }], [{ x: 0.78, y: 0.62, h }]], r = await makeThumbs({ ...JOB, url: file, auto: { vertical: fr(0.55), square: fr(0.72) } }, run, ask);
  for (const p of r.pictures) {
    const { data, info } = await sharp(p.jpg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const [k, h] of HALF[p.shape].entries()) {
      let n = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
      for (let y = h.top; y < h.top + h.height; y++) for (let x = h.left; x < h.left + h.width; x++) { const i = (y * info.width + x) * 3; if (data[i] > 170 && data[i + 1] < 90 && data[i + 2] > 170) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
      assert.ok(n < 60 || Math.abs((x1 - x0) / (y1 - y0) - 330 / 50) < 0.5, `${p.shape} ${k}: a scrap ${JSON.stringify({ n, x0, x1, y0, y1 })}`);
      const s = await seen(p.jpg, h); assert.ok(s.open > 2000 && Math.abs(s.ratio - 200 / 260) < 0.05, `${p.shape} ${k}: the head is whole`);
    }
  }
  // The question failing changes nothing else.
  const r2 = await makeThumbs({ ...JOB, url: file, shapes: ["square"], auto: { square: fr(0.72) } }, run, async (a, b, t) => { if (t.name === "name_tags") throw new Error("busy"); return look(a, b, t); }); assert.equal(r2.pictures.length, 1);
  const g = await sharp({ create: { width: 200, height: 100, channels: 3, background: "#555" } }).greyscale().raw().toBuffer(), blank = { data: new Uint8Array(g), w: 200, h: 100 }; assert.deepEqual(tightTag({ x: 20, y: 60, w: 80, h: 20 }, [blank], { x: 0, y: 0, w: 200, h: 100 }).w >= 80, true);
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
test("zoomed out on an upright phone: the thumbnail shows all of them over a soft copy, as the video does, and the other person is as they were", async () => {
  const P: Box = { x: 140, y: 0, w: 404, h: 720 }, F: Box = { x: 242, y: 200, w: 200, h: 260 }, file = path.join(dir, "phone.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=0x000000:s=${W}x${H}:r=10:d=20`, "-vf", [box(P, "0xc8c4b8"), box({ x: P.x, y: 500, w: P.w, h: 220 }, "0xb4141e"), box(B, "0x3c7896"), box(F, "yellow"), box(FACE.B, "yellow"), box(F, "0x00ff00", "between(t,3,7)"), box(FACE.B, "0x00ff00", "between(t,12,16)")].join(","), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "6", "-pix_fmt", "yuv420p", file]);
  const mine = (out: boolean) => [[{ x: (P.x + P.w / 2) / W, y: 0.5, h: 1, ...(out ? { out: true as const } : {}) }], [{ x: 0.74, y: 0.5, h: 0.8 }]], job: ThumbJob = { ...JOB, url: file, people: [part(P), part(B)], shapes: ["vertical", "square"] };
  // Picked by us, and drawn again after an edit.
  const [out, inside, again] = await Promise.all([makeThumbs({ ...job, set: { vertical: mine(true), square: mine(true) } }, run, judge({ calls: [] })), makeThumbs({ ...job, set: { vertical: mine(false), square: mine(false) } }, run, judge({ calls: [] })), makeThumbs({ ...job, shapes: [], redo: [{ shape: "vertical", at: [5, 14], frames: mine(true), key: "k" }] }, run, judge({ calls: [] }), undefined, async () => null)]);
  for (const p of [...out.pictures, again.redone[0]]) {
    const half = HALF[p.shape][0], s = await seen(p.jpg, half); assert.ok(s.open > 2000 && Math.abs(s.ratio - 200 / 260) < 0.05, `${p.shape}: the head whole, not stretched ${JSON.stringify(s)}`);
    const { data, info } = await sharp(p.jpg).extract(half).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let dark = 0, band = 0; const side = p.shape === "vertical" ? 260 : 6;
    for (let y = 0; y < info.height - 8; y++) for (const x0 of [0, info.width - side]) for (let x = x0; x < x0 + side; x++) { const i = (y * info.width + x) * 3; if (data[i] + data[i + 1] + data[i + 2] < 90) dark++; if (data[i] > 150 && data[i + 1] < 45) band++; }
    assert.equal(dark, 0, `${p.shape}: no bar`); assert.equal(band, 0, `${p.shape}: the jacket isn't carried on`);
  }
  // The other one: the same place and size. The count may differ by a hair where the JPEG rounds.
  for (const [k, p] of out.pictures.entries()) { const [a, b] = await Promise.all([p, inside.pictures[k]].map((x) => seen(x.jpg, HALF[p.shape][1]))); assert.deepEqual([a.top, a.ratio, a.shut], [b.top, b.ratio, b.shut]); assert.ok(Math.abs(a.open - b.open) < b.open * 0.001, `${a.open} ${b.open}`); }
});
test("moved past the edge by its podcaster: the thumbnail is where the video is, filled below, never black", async () => {
  const place = (past: boolean) => [[{ x: 905 / W, y: 230 / H, h: 0.5, ...(past ? { past: true as const } : {}) }]], job: ThumbJob = { ...JOB, url: src3, people: C3.map(part), view: "speaker", shapes: ["square"] };
  const [up, inside] = await Promise.all([true, false].map(async (p) => (await makeThumbs({ ...job, set: { square: place(p) } }, run, judge({ calls: [] }))).pictures[0]));
  const look = async (jpg: Buffer) => { const { data, info } = await sharp(jpg).extract({ left: 0, top: 220, width: 1080, height: 860 }).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let top = -1, dark = 0; for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) { const i = (y * info.width + x) * 3; if (top < 0 && data[i + 1] > 180 && data[i + 2] < 90) top = y; if (data[i] + data[i + 1] + data[i + 2] < 90) dark++; } return { top, dark }; };
  const a = await look(up.jpg), b = await look(inside.jpg);
  assert.ok(b.top - a.top > 90, `the head is higher: ${a.top}, ${b.top}`); assert.ok(a.top > 2, "and whole"); assert.equal(a.dark, 0, "nothing black below");
});
