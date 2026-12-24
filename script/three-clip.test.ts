// Clips with three people, as the clip maker makes them (Andrew, 24 Dec 2026): who it finds, who it shows, and where they land in the
// finished picture. Made-up people and flat colors, nobody real. Run: npx tsx --test script/three-clip.test.ts
import { after, test } from "node:test"; import assert from "node:assert/strict"; import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"; import os from "node:os"; import path from "node:path"; import sharp from "sharp";
import { framingFor, framingSeen, NotThree, NotTwo, render, threeSwitch, threeTiles, wordsAgain } from "../agent/clipper.js"; import { titleBand } from "../agent/clipBand.js";
import { panelsFor, threeFor, type Box } from "../agent/pairFrame.js"; import { framesOf, seenOf } from "../shared/clipFraming.js"; import { person } from "./threePeople.js";
const reallyAsk = threeSwitch.on; threeSwitch.on = async () => true;
delete process.env.ANTHROPIC_API_KEY; // nobody is looked for with a paid check here
const dir = mkdtempSync(path.join(os.tmpdir(), "three-")); after(() => rmSync(dir, { recursive: true, force: true }));
const T: Box[] = [{ x: 0, y: 0, w: 640, h: 360 }, { x: 640, y: 0, w: 640, h: 360 }, { x: 320, y: 360, w: 640, h: 360 }];
const m = { title: "t", caption: "", reason: "", startSec: 0, endSec: 8 };

/** Eight seconds of a call. still: which of them never move. until: seconds the three are there; after that, the first alone. */
async function call(name: string, tiles: Box[], still: number[] = [], until = 99) {
  const big = await Promise.all(tiles.map((t, i) => person((i % 3) as 0 | 1 | 2, t.w + 24, t.h + 14)));
  await Promise.all(Array.from({ length: 16 }, async (_, i) => {
    const at = async (t: Box, k: number) => ({ input: await sharp(big[k].png).extract({ left: still.includes(k) ? 8 : (i % 4) * 7, top: 6, width: t.w, height: t.h }).png().toBuffer(), left: t.x, top: t.y });
    const some = i / 2 < until ? await Promise.all(tiles.map(at)) : [{ input: await sharp(big[0].png).resize(1280, 720, { fit: "fill" }).png().toBuffer(), left: 0, top: 0 }];
    writeFileSync(path.join(dir, `${name}-${String(i).padStart(2, "0")}.jpg`), await sharp({ create: { width: 1280, height: 720, channels: 3, background: "#000000" } }).composite(some).jpeg({ quality: 80 }).toBuffer());
  }));
  const out = path.join(dir, `${name}.mp4`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "2", "-i", path.join(dir, `${name}-%02d.jpg`), "-r", "15", "-c:v", "libx264", "-preset", "veryfast", "-b:v", "1500k", "-pix_fmt", "yuv420p", out]);
  return out;
}
const videos = Promise.all([call("three", T), call("off", T, [1]), call("leaves", T, [], 5), call("two", [{ x: 0, y: 180, w: 640, h: 360 }, { x: 640, y: 180, w: 640, h: 360 }])]);
const job = (o: object = {}) => ({ recordingId: 1, downloadUrl: "", durationSec: 60, options: { formats: ["vertical", "square", "wide"], captions: "animated" }, ...o }) as never;
const pick = (framing: object, layout?: string) => job({ options: { formats: ["vertical", "square"], captions: "animated", ...(layout ? { layout } : {}) }, clipEdit: { clipId: 1, title: "t", subtitle: "", startSec: 0, endSec: 8, framing } });
type Geo = { all?: { who: number[]; pics: Box[] } | null; two?: { pics: Box[] } | null; solo?: Box[] | null; stack: boolean };
const frame = async (f: string, j = job()) => (await framingFor(j, f, m, [], dir, "shots")) as unknown as Geo;

test("three are found when all of them are there, and move, from start to end", async () => {
  const [three, off, leaves, two] = await videos, t = await threeTiles(three, m);
  assert.ok(t); t!.tiles.forEach((b, i) => (["x", "y", "w", "h"] as const).forEach((d) => assert.ok(Math.abs(b[d] - T[i][d]) <= 8, `${i} ${d} ${b[d]}`)));
  for (const f of [off, leaves, two]) assert.equal(await threeTiles(f, m), null, f);
});
test("everyone by default; two of them or one when that's picked or their usual", async () => {
  const [f] = await videos, all = await frame(f);
  assert.deepEqual(all.all?.who, [0, 1, 2]); assert.equal(all.two, null); assert.equal(all.stack, false);
  const two = await frame(f, pick({ who: [0, 2], asked: true }, "stacked"));
  assert.deepEqual(two.all?.who, [0, 2]); assert.deepEqual(two.two?.pics, [all.all!.pics[0], all.all!.pics[2]]); assert.equal(two.stack, true);
  for (const one of [await frame(f, job({ options: { formats: ["vertical"], captions: "animated", layout: "single" } })), await frame(f, job({ layoutDefault: "single" }))]) { assert.ok(!one.all && !one.two); assert.equal(one.solo?.length, 3); }
  // Chosen on this clip: that, whatever they usually have.
  assert.deepEqual((await frame(f, job({ layoutDefault: "single", clipEdit: { clipId: 1, title: "t", subtitle: "", startSec: 0, endSec: 8, framing: { who: [0, 1, 2], asked: true } } }))).all?.who, [0, 1, 2]);
  assert.ok(!(await frame(f, job({ options: { formats: ["vertical"], captions: "animated", layout: "side" } }))).all, "the whole picture, when they picked that");
});
test("asked for three and not sure: refused with words for the page. Not asked: made as before", async () => {
  const [, off, , two] = await videos;
  for (const f of [off, two]) await assert.rejects(frame(f, pick({ who: [0, 1, 2], asked: true })), (e) => e instanceof NotThree && e.message === "We couldn't find all three people in this clip, so it stays as it was.");
  for (const f of [off, two]) assert.ok(!(await frame(f, pick({ who: [0, 1, 2] }))).all);
  const g = await frame(two); assert.ok(g.two && g.stack && !g.all, "two people are two people");
});

test("switched off: a new clip is made as before, and one that shows three is left alone", async () => {
  const [f, off, , two] = await videos; let asked = 0;
  threeSwitch.on = async () => { asked++; return false; };
  try {
    const g = await frame(f); assert.ok(!g.all && !g.solo, "no three"); assert.equal(asked, 1);
    for (const x of [pick({ who: [0, 1, 2], asked: true }), pick({ who: [0, 1, 2] }), pick({ who: [1, 2] }, "stacked")]) await assert.rejects(frame(f, x), (e) => e instanceof NotThree && e.off && /paused right now/.test(e.message));
    await assert.rejects(frame(off, pick({ who: [0, 1, 2], asked: true })), (e) => e instanceof NotThree && !e.off, "not there is still not there");
    const n = asked; assert.ok((await frame(two)).two); assert.equal(asked, n, "two people: never asked");
    // The site can't be reached: the same as off.
    const real = globalThis.fetch; globalThis.fetch = (async () => { throw new Error("no line"); }) as never;
    try { threeSwitch.on = reallyAsk; assert.ok(!(await frame(f)).all); } finally { globalThis.fetch = real; }
  } finally { threeSwitch.on = async () => true; }
});

// Flat colors, a white square on each: where it lands is known exactly.
const SRC = { w: 1280, h: 720 }, FILL = [[180, 60, 60], [60, 150, 60], [170, 120, 30]], DOTS = [{ x: 330, y: 150 }, { x: 940, y: 170 }, { x: 650, y: 530 }], heads: Box[] = DOTS.map((d) => ({ x: d.x - 60, y: d.y - 75, w: 120, h: 150 }));
const flat = (w: number, h: number, c: number[]) => sharp({ create: { width: w, height: h, channels: 3, background: { r: c[0], g: c[1], b: c[2] } } }).png().toBuffer(), src = path.join(dir, "src.mp4"), band = path.join(dir, "band.png");
const ready = (async () => {
  const png = path.join(dir, "src.png");
  writeFileSync(png, await sharp(await flat(1280, 720, [0, 0, 0])).composite([...await Promise.all(T.map(async (p, i) => ({ input: await flat(p.w, p.h, FILL[i]), left: p.x, top: p.y }))), ...await Promise.all(DOTS.map(async (d) => ({ input: await flat(30, 30, [255, 255, 255]), left: d.x - 15, top: d.y - 15 })))]).png().toBuffer());
  execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "2", "-r", "10", "-i", png, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "8", "-pix_fmt", "yuv420p", src]);
  writeFileSync(band, await titleBand("Hold the line", 1080, 220, "MORNING MUSTER"));
})();
const geo = (o: object = {}, who = [0, 1, 2]) => ({ whole: { x: 0, y: 0, ...SRC }, left: null, right: null, stack: false, keepWhole: true, focus: null, focusShots: null, two: null, all: { pics: T, heads, who }, ...o }) as never;
async function shot(g: never, shape: "vertical" | "square", name: string) {
  await ready; const out = path.join(dir, `${name}-${shape}.mp4`);
  await render(src, out, { ...m, endSec: 1 }, shape, { file: band, height: 220 }, g, [], dir, [], null);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", out, "-frames:v", "1", `${out}.png`]);
  const { data, info } = await sharp(`${out}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true }), like = (x: number, y: number, c: number[]) => c.every((v, k) => Math.abs(data[(y * info.width + x) * 3 + k] - v) < 26);
  const share = (b: Box, c: number[]) => { let n = 0, all = 0; for (let y = Math.ceil(b.y + 4); y < b.y + b.h - 4; y += 3) for (let x = Math.ceil(b.x + 4); x < b.x + b.w - 4; x += 3) { all++; if (like(x, y, c)) n++; } return n / all; };
  const dot = (b: Box) => { let n = 0, sx = 0, sy = 0; for (let y = Math.ceil(b.y); y < b.y + b.h - 1; y++) for (let x = Math.ceil(b.x); x < b.x + b.w - 1; x++) if (like(x, y, [255, 255, 255])) { n++; sx += x; sy += y; } return n ? { x: sx / n, y: sy / n } : null; };
  return { info, share, dot };
}
for (const [shape, H] of [["vertical", 1920], ["square", 1080]] as const) test(`${shape}: everyone in their own part, nobody else's picture in it, no black`, async () => {
  const to = panelsFor(3, 1080, H, 220), parts = threeFor(T, 1080, H, 220, heads)!, s = await shot(geo(), shape, "all");
  assert.equal(s.info.width, 1080); assert.equal(s.info.height, H);
  to.forEach((b, i) => {
    FILL.forEach((c, k) => assert.ok(k === i ? s.share(b, c) > 0.85 : s.share(b, c) === 0, `part ${i} color ${k}: ${s.share(b, c)}`)); assert.equal(s.share(b, [0, 0, 0]), 0);
    const p = parts[i], k = p.to.h / p.crop.h, d = s.dot(b)!, x = p.to.x + (DOTS[i].x - p.crop.x) * k, y = p.to.y + (DOTS[i].y - p.crop.y) * k;
    assert.ok(Math.abs(d.x - x) < 14 && Math.abs(d.y - y) < 14, `person ${i}: ${JSON.stringify(d)} not ${x},${y}`);
  });
});
test("as the podcaster placed them, and only in the shape they placed", async () => {
  const f = DOTS.map((d) => [{ x: (d.x + 40) / 1280, y: d.y / 720, h: 0.3 }]), set = { set: { framing: { square: f }, src: SRC } }, to = panelsFor(3, 1080, 1080, 220);
  const mine = await shot(geo(set), "square", "mine"), ours = await shot(geo(set), "vertical", "kept"), plain = await shot(geo(), "vertical", "plain");
  to.forEach((b) => { const d = mine.dot(b)!; assert.ok(d && d.x < b.x + b.w / 2 - 40, `left of the middle: ${JSON.stringify(d)}`); });
  panelsFor(3, 1080, 1920, 220).forEach((b) => assert.deepEqual(ours.dot(b), plain.dot(b)));
});
test("a head that can't be whole: every picture whole over a blur of itself", async () => {
  const huge = heads.map((h, i) => ({ x: T[i].x + 60, y: T[i].y + 5, w: 520, h: 350 })), s = await shot(geo({ all: { pics: T, heads: huge, who: [0, 1, 2] } }), "square", "whole");
  panelsFor(3, 1080, 1080, 220).forEach((b, i) => { assert.ok(s.share(b, FILL[i]) > 0.7); assert.ok(s.dot(b)); });
});
test("what the page is told: three people, everyone's places whoever shows, and which two", () => {
  const all = framingSeen(geo(), SRC), g = { left: T[0], right: T[2], stack: true, two: { pics: [T[0], T[2]], heads: [heads[0], heads[2]] }, all: { pics: T, heads: [heads[0], null, heads[2]], who: [0, 2] } }, two = framingSeen(geo(g), SRC), one = framingSeen({ whole: { x: 0, y: 0, ...SRC }, solo: T, focus: heads[1], focusShots: null }, SRC);
  for (const x of [all, two, one]) { assert.equal(seenOf(x.seen)?.people?.length, 3); }
  for (const s of ["vertical", "square"] as const) { assert.equal(framesOf(all.auto[s])?.length, 3); assert.equal(framesOf(two.auto[s])?.length, 2); assert.equal(framesOf(one.auto[s])?.length, 1); }
  assert.deepEqual((two as { pair?: number[] }).pair, [0, 2]); assert.equal((all as { pair?: number[] }).pair, undefined);
  // Two people and one person: word for word what was sent before.
  const old = framingSeen({ whole: { x: 0, y: 0, ...SRC }, two: { pics: [T[0], T[1]], heads: [heads[0], heads[1]] } }, SRC); assert.deepEqual(Object.keys(old), ["seen", "auto"]); assert.equal(old.seen.people?.length, 2);
});

// Moved past its own edge (Andrew, 24 Dec 2026): the rest is filled with the picture's own edge, for one, two and three people. Never black, never somebody else.
for (const [shape, H] of [["vertical", 1920], ["square", 1080]] as const) test(`${shape}: moved past the edge, nothing black and nobody else in it; inside the edge, as it always was`, async () => {
  const low = (i: number, past = true) => [{ x: (T[i].x + T[i].w / 2) / 1280, y: (T[i].y + T[i].h) / 720, h: 0.3, ...(past ? { past: true as const } : {}) }], in3 = panelsFor(3, 1080, H, 220), with3 = (f: object[][]) => geo({ set: { framing: { [shape]: f }, src: SRC } });
  const past = await shot(with3([0, 1, 2].map((i) => low(i))), shape, "past3");
  in3.forEach((b, i) => FILL.forEach((c, k) => assert.ok(k === i ? past.share(b, c) > 0.9 : past.share(b, c) === 0, `three, part ${i} color ${k}: ${past.share(b, c)}`)));
  // Marked, but kept inside: the very same picture as without the mark.
  const at = DOTS.map((d) => [{ x: d.x / 1280, y: d.y / 720, h: 0.3 }]), marked = await shot(with3(at.map(([f]) => [{ ...f, past: true }])), shape, "marked"), plain = await shot(with3(at), shape, "unmarked"); in3.forEach((b) => assert.deepEqual(marked.dot(b), plain.dot(b)));
  const down = shape === "vertical", halves = down ? [{ x: 0, y: 220, w: 1080, h: 848 }, { x: 0, y: 1072, w: 1080, h: 848 }] : [{ x: 0, y: 220, w: 538, h: 860 }, { x: 542, y: 220, w: 538, h: 860 }];
  const two = await shot(geo({ all: null, keepWhole: false, stack: true, left: T[0], right: T[2], two: { pics: [T[0], T[2]], heads: [null, null] }, set: { framing: { [shape]: [low(0), at[2]] }, src: SRC } }), shape, "past2");
  assert.ok(two.share(halves[0], FILL[0]) > 0.9 && two.share(halves[1], FILL[2]) > 0.8, "two, the first moved"); assert.equal(two.share(halves[0], FILL[2]), 0);
  const one = await shot(geo({ all: null, keepWhole: false, solo: T, set: { framing: { [shape]: [low(1)] }, src: SRC } }), shape, "past1"), whole = { x: 0, y: 220, w: 1080, h: H - 220 };
  assert.ok(one.share(whole, FILL[1]) > 0.9, "one"); assert.equal(one.share(whole, FILL[2]), 0); assert.equal(one.share(whole, [0, 0, 0]), 0);
});

test("zoomed out with three people: a guest on an upright phone shows whole, softly filled, and the others stay as they were", async () => {
  const phone = [{ x: T[1].x + 230, y: 0, w: 180, h: 360 }, T[0], T[2]].map((b, i) => (i ? b : { ...b })), pics = [T[0], phone[0], T[2]], f = (out: boolean) => pics.map((b, i) => [{ x: (b.x + b.w / 2) / 1280, y: (b.y + b.h / 2) / 720, h: i === 1 ? 0.5 : 0.3, ...(out && i === 1 ? { out: true as const } : {}) }]);
  const g = (out: boolean) => geo({ all: { pics, heads: [null, null, null], who: [0, 1, 2] }, set: { framing: { vertical: f(out) }, src: SRC } }), [a, b] = await Promise.all([shot(g(true), "vertical", "out3"), shot(g(false), "vertical", "in3")]), at = panelsFor(3, 1080, 1920, 220);
  for (const i of [0, 2]) assert.deepEqual(a.dot(at[i]), b.dot(at[i]), `part ${i}`);
  const w = Math.round((at[1].h * 180) / 360), mid = { x: at[1].x + (at[1].w - w) / 2 + 14, y: at[1].y, w: w - 28, h: at[1].h }; assert.ok(a.share(mid, FILL[1]) > 0.6, "their picture in the middle"); assert.equal(a.share({ ...at[1], w: 200 }, [0, 0, 0]), 0, "no bar"); assert.equal(a.share(at[1], FILL[0]), 0); assert.equal(a.share(at[1], FILL[2]), 0);
});

test("\"Both people\" just picked and only one there: refused with words for the page. Picked before, or really two: made as it was", async () => {
  const [f, , , two] = await videos, both = (framing?: object) => pick(framing as object, "both"), one = path.join(dir, "one.mp4");
  await call("one", [{ x: 0, y: 0, w: 1280, h: 720 }]); assert.ok(f);
  await assert.rejects(frame(one, both({ people: null, bothAsked: true })), (e) => e instanceof NotTwo && e.message === "We could only find one person in this clip, so it stays as it was.");
  for (const framing of [undefined, { people: null }]) { const g = await frame(one, both(framing)); assert.ok(!g.two && !g.stack); }
  const g = await frame(two, both({ people: null, bothAsked: true })); assert.ok(g.two && g.stack);
});

test("the words of a clip made again keep the names its podcaster corrected", async () => {
  const real = globalThis.fetch, words = (s: string) => s.split(" ").map((text, i) => ({ text, start: i, end: i + 0.8 })), read = (w: { text: string }[]) => w.map((x) => x.text).join(" "), asked: string[] = [];
  const answer = (body: unknown, ok = true) => { globalThis.fetch = (async (u: string) => { asked.push(String(u)); return { ok, status: ok ? 200 : 502, json: async () => body, text: async () => "" }; }) as never; }, fix = { to: "Zavlin", from: ["Zavlynn", "Zav Lynn"] };
  try {
    answer({ said: "then I met Zavlin at the gate and", names: ["Zavlin"] });
    assert.equal(read(await wordsAgain(words("then I met Zavelyn at the gate and"), 7, null, [fix])), "then I met Zavlin at the gate and"); assert.match(asked[0], /clip-words\?clipId=7$/);
    answer({}, false); assert.equal(read(await wordsAgain(words("met Zav Lynn and Zavlynn and Zavelyn"), 7, fix, [])), "met Zavlin and Zavlin and Zavelyn", "the site can't be asked: what we know is still put right");
    const n = asked.length, w = words("nothing was corrected here"); assert.equal(await wordsAgain(w, 7, null, []), w); assert.equal(asked.length, n, "nothing corrected: never asked");
  } finally { globalThis.fetch = real; }
});
