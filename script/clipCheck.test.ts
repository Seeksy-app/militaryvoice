// The finished-clip check (agent/clipCheck.ts): what counts as wrong, what is only small, and that the better of the two stays.
import test, { after } from "node:test"; import assert from "node:assert/strict"; import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"; import os from "node:os"; import path from "node:path";
import { oddOnes, barsIn, betterWay, checkClip, lookAt, checkKit, clearPlace, hasBars, isBetter, keptFor, keptOf, missing, needsFix, useKept, partsIn, scoreOf, shownIn, stillTimes, stillsOf, withLooks, type Ask, type Geo, type Kit, type Person, type Score, type Shape, type Still } from "../agent/clipCheck.js";
import { headOver } from "../agent/pairFrame.js"; import { captionLayout } from "../agent/wordCaptions.js"; import { cardOf, scoresOf } from "../server/clipChecks.js";
const dir = mkdtempSync(path.join(os.tmpdir(), "check-test-")); after(() => rmSync(dir, { recursive: true, force: true }));
const run = async (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const P: Person = { x: 0.4, y: 0.3, w: 0.2, h: 0.2, cut: "none", side: "none", words: "clear" };
const S = (p: Partial<Person>[] = [{}], shown: Still["shown"] = "talking", n = 1): Still => ({ n, people: p.map((x) => ({ ...P, ...x })), shown });
const good: Score = { head: 0, words: 0, small: 0, bars: false, person: false, at: [], seen: 8 };

test("stills: spread over the clip, ends included, never past them", () => {
  for (const len of [3, 20, 70.4]) { const t = stillTimes(len); assert.equal(t.length, 8); assert.ok(t[0] > 0 && t[0] <= 0.5 && t[7] < len && t[7] >= len - 0.5); assert.ok(t.every((v, i) => !i || v > t[i - 1])); }
});
test("which stills: a lean is found wherever it is, and captions changing all the time don't hide it", () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let at = 0; at < 240; at += 13) {
    const frames = Array.from({ length: 240 }, (_, k) => { const f = new Uint8Array(400); for (let i = 0; i < 400; i++) f[i] = i >= 340 ? rnd() * 255 : (i % 20 >= 8 && i % 20 < 12) ? 180 + rnd() * 6 : 40 + rnd() * 6; if (k === at || k === at + 1) for (let i = 0; i < 340; i++) if (i % 20 >= 12 && i % 20 < 15) f[i] = 180; return f; });
    const got = oddOnes(frames); assert.equal(got.length, 8); assert.ok(got.every((g, k) => g >= k * 30 && g < (k + 1) * 30)); assert.ok(got.includes(at) || got.includes(at + 1), `the lean at ${at}`);
  }
  assert.deepEqual(oddOnes([new Uint8Array(4), new Uint8Array(4)]), [0, 1]);
});
test("what the judge says: only stills we sent, once each, and only boxes that are boxes", () => {
  const got = stillsOf({ stills: [{ n: 1, people: [{ ...P, cut: "face", side: "left" }, { ...P, x: 7 }, null, { ...P, cut: "maybe", words: "?" }], shown: "talking" }, { n: 1, people: [] }, { n: 9, people: [] }, { n: 2, people: "no" }, null] }, 8);
  assert.equal(got.length, 2); assert.equal(got[0].people.length, 2); assert.equal(got[0].people[0].cut, "face"); assert.equal(got[0].people[1].cut, "none"); assert.equal(got[0].people[1].words, "clear"); assert.equal(got[1].shown, "cant_tell");
  assert.deepEqual(stillsOf(null, 8), []); assert.deepEqual(stillsOf({ stills: "x" }, 8), []);
});
test("a lean that clips hair or an ear for under a second is small; a cut face is a cut, however short", () => {
  const ear = S([{ cut: "hair_or_ear", side: "left" }]), face = S([{ cut: "face", side: "left" }]), fine = S(), all = (now: Still, before: Still | null, after: Still | null) => scoreOf([{ t: 5, still: now }, { t: 9, still: fine }], new Map([[5, { before, now, after }]]), false);
  assert.deepEqual([all(ear, fine, fine).small, all(ear, fine, fine).head], [1, 0]); assert.equal(needsFix(all(ear, fine, fine)), false);
  assert.deepEqual([all(ear, ear, fine).small, all(ear, ear, fine).head], [0, 1], "a second or longer: a real cut");
  assert.equal(all(ear, null, fine).head, 1, "couldn't look either side: not called small");
  assert.deepEqual([all(face, fine, fine).small, all(face, fine, fine).head], [0, 1]);
});
test("whole at that second but cut right beside it still counts: a picture that follows a lean too late", () => {
  const s = scoreOf([{ t: 5, still: S() }], new Map([[5, { before: S([{ cut: "face" }]), now: S(), after: S() }]]), false); assert.deepEqual([s.head, s.at], [1, [5]]);
});
test("a closer look that sees nothing wrong was a false alarm; hair under the words isn't a problem", () => {
  const s = scoreOf([{ t: 5, still: S([{ cut: "face" }]) }], new Map([[5, { before: S(), now: S(), after: S() }]]), false); assert.deepEqual([s.head, s.at.length, needsFix(s)], [0, 0, false]);
  assert.equal(needsFix(scoreOf([{ t: 1, still: S([{ words: "hair" }]) }], new Map(), false)), false); assert.equal(scoreOf([{ t: 1, still: S([{ words: "face" }]) }], new Map(), false).words, 1);
});
test("the wrong person is written down, never fixed; two people on screen say nothing about it", () => {
  const of = (...shown: Still["shown"][]) => scoreOf(shown.map((x, i) => ({ t: i, still: S([{}], x) })), new Map(), false);
  assert.equal(of("listening", "listening", "listening", "talking").person, true); assert.equal(needsFix(of("listening", "listening", "listening", "talking")), false);
  assert.equal(of("listening", "talking", "talking", "talking").person, false); assert.equal(of("cant_tell", "cant_tell", "cant_tell").person, false); assert.equal(of("listening", "listening").person, false, "too few to say");
  assert.equal(scoreOf([1, 2, 3, 4].map((t) => ({ t, still: S([{}, {}], "listening") })), new Map(), false).person, false);
});
// 24 Dec 2026: two clips with nobody in them were called the wrong person, in every shape.
test("nobody in any still isn't the wrong person, unless another shape of the clip does show somebody", () => {
  const none = (n: number, some = 0) => scoreOf(Array.from({ length: n }, (_, i) => ({ t: i, still: i < some ? S() : S([], "nobody") })), new Map(), false), empty = none(8);
  assert.deepEqual([empty.person, empty.empty, needsFix(empty)], [false, true, false]); assert.deepEqual([none(8, 1).person, none(8, 1).empty], [true, undefined], "somebody who's hardly in it");
  assert.deepEqual(missing({ vertical: empty, square: empty, wide: empty }), []); assert.deepEqual(missing({ vertical: empty, square: good, wide: good }), ["vertical"]); assert.deepEqual(missing({ vertical: empty }), []); assert.deepEqual(missing({}), []);
  assert.equal(isBetter(empty, { ...good, head: 3 }), false, "losing the person is no way to stop cutting their head");
});
test("the second one stays only when it's better and nothing is worse", () => {
  const was = { ...good, head: 3 };
  assert.ok(isBetter(good, was)); assert.ok(isBetter({ ...good, head: 1 }, was)); assert.ok(!isBetter(was, was), "the same: the first stays");
  assert.ok(!isBetter({ ...good, words: 1 }, was), "a face covered instead"); assert.ok(!isBetter({ ...good, bars: true }, was)); assert.ok(!isBetter({ ...good, person: true }, was)); assert.ok(!isBetter({ ...good, seen: 6 }, was), "fewer stills could be read");
  assert.ok(isBetter({ ...good, small: 2 }, was)); assert.ok(isBetter(good, { ...good, bars: true }));
});
test("bars: true black at an edge, all the way and all the time; never a dark room or a black shirt", () => {
  const pic = (fill: (x: number, y: number) => number) => { const w = 90, h = 160, rgb = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.fill(fill(x, y), (y * w + x) * 3, (y * w + x) * 3 + 3); return { rgb, w, h }; };
  const bar = pic((x, y) => (y < 18 ? 60 : y < 45 ? 0 : 120)), dark = pic((x, y) => 9 + ((x + y) % 7)), once = pic(() => 120);
  assert.ok(hasBars([bar, bar], "vertical", 1)); assert.ok(!hasBars([bar, once], "vertical", 1), "not in every still"); assert.ok(!hasBars([dark, dark], "vertical", 1)); assert.ok(!hasBars([pic(() => 0)], "vertical", 1), "a camera that's off"); assert.ok(!hasBars([], "vertical", 1));
  // Only in the lower person's half of the picture.
  const half = pic((x, y) => (y > 88 && x < 12 ? 0 : 120)); assert.ok(hasBars([half], "vertical", 2)); assert.ok(!hasBars([half], "vertical", 1));
  assert.deepEqual(barsIn([bar], { x: 0, y: 10, w: 90, h: 150 }), { left: 0, right: 0, top: 0, bottom: 0 }); assert.equal(barsIn([bar], { x: 0, y: 25, w: 90, h: 135 }).top, 20);
  // A black backdrop with something round on it, or a bright shirt in front of it, isn't a bar. Bars on all four sides are.
  const round = pic((x, y) => (Math.hypot(x - 45, y - 90) < 34 ? 160 : 0)), shoulder = pic((x, y) => (Math.hypot((x - 45) / 30, (y - 160) / 42) < 1 ? 160 : Math.hypot(x - 45, y - 90) < 12 ? 120 : 0)); for (const b of [round, shoulder]) for (const n of [1, 2, 3]) assert.ok(!hasBars([b], "vertical", n));
  assert.deepEqual(barsIn([pic((x, y) => (x < 10 || x >= 78 || y < 20 || y >= 130 ? 0 : 90))], { x: 0, y: 0, w: 90, h: 160 }), { left: 10, right: 12, top: 20, bottom: 30 });
  for (const s of ["vertical", "square", "wide"] as Shape[]) for (const n of [1, 2, 3]) assert.equal(partsIn(s, n).length, s === "wide" ? 1 : n);
});
test("words over a face go to a clear place; already clear, or no face seen: left alone", () => {
  for (const shape of ["vertical", "square"] as Shape[]) {
    const H = shape === "vertical" ? 1920 : 1080, seen = [1, 2, 3].map((t) => ({ t, still: S([{ x: 0.3, y: 0.55, w: 0.4, h: 0.33, words: "face" }]) })), p = clearPlace(shape, seen, null)!; assert.ok(p?.pos);
    const L = captionLayout(shape, 1080, H, p, 220); assert.ok(L.y >= H * 0.55 + H * 0.33 * 0.85 || L.y + L.h <= H * 0.55 + H * 0.33 * 0.3, `${shape}: ${L.y} ${L.h}`);
  }
  assert.equal(clearPlace("vertical", [{ t: 1, still: S([{ y: 0.2 }]) }], null), null); assert.equal(clearPlace("vertical", [{ t: 1, still: S([]) }], null), null);
  const w = clearPlace("wide", [{ t: 1, still: S([{ x: 0.4, y: 0.55, w: 0.12, h: 0.33 }]) }], null); assert.ok(w?.line && w.pos! > 0.88, "one line, under the chin");
});

const kitOf = (geo: Geo, over: Partial<Kit> = {}): Kit => ({ shapes: ["square"], files: { vertical: "", square: "", wide: "" }, len: 20, dir, geo, draw: async () => {}, headAt: async () => null, sourceAt: async () => null, upload: async () => "", ...over });
const cutAt = (...at: number[]) => ({ score: { ...good, head: at.length, at }, seen: at.map((t) => ({ t, still: S([{ cut: "face" }]) })) });
test("two people: the seconds that went wrong are looked at in the recording, and the head's reach grows", async () => {
  const pics = [{ x: 0, y: 0, w: 640, h: 720 }, { x: 640, y: 0, w: 640, h: 720 }], head = headOver([{ x: 250, y: 200, w: 120, h: 160 }, { x: 255, y: 200, w: 120, h: 160 }], [1, 19]), asked: number[] = [];
  const way = await betterWay(kitOf({ two: { pics, heads: [head, head] } }, { headAt: async (p, t) => { asked.push(t); return p.x ? null : { x: 100, y: 200, w: 120, h: 160 }; } }), "square", cutAt(7, 12));
  assert.ok(typeof way !== "string"); assert.deepEqual(Array.from(new Set(asked)).sort((a, b) => a - b), [7, 12]);
  const [a, b] = way.geo.two!.heads; assert.equal(a!.reach!.x, 100); assert.equal(a!.seen!.length, 4); assert.deepEqual(b!.reach, head!.reach, "nothing new was seen of the other one"); assert.equal(way.style, undefined);
  assert.equal(await betterWay(kitOf({ two: { pics, heads: [head, head] } }), "square", cutAt(7)), "nothing left to try");
  assert.equal(withLooks(null, [{ t: 1, b: null }]), null); assert.ok(withLooks(null, [{ t: 1, b: { x: 1, y: 1, w: 9, h: 9 } }]));
});
test("one person: the frame grows to hold the head, and never to somebody across the room", async () => {
  const focus = { x: 600, y: 200, w: 200, h: 300 }, at = (b: Geo["focus"]) => betterWay(kitOf({ whole: { x: 0, y: 0, w: 1920, h: 1080 }, focus }, { headAt: async () => b ?? null }), "vertical", cutAt(3));
  const near = await at({ x: 560, y: 160, w: 150, h: 200 }); assert.ok(typeof near !== "string"); assert.deepEqual(near.geo.focus, { x: 560, y: 160, w: 240, h: 340 });
  assert.equal(await at({ x: 1500, y: 160, w: 150, h: 200 }), "nothing left to try");
});
test("what the podcaster placed themselves is never moved", async () => {
  const geo: Geo = { whole: { x: 0, y: 0, w: 1920, h: 1080 }, focus: { x: 600, y: 200, w: 200, h: 300 } }, words = { score: { ...good, words: 2, at: [3] }, seen: [{ t: 3, still: S([{ x: 0.3, y: 0.6, w: 0.4, h: 0.3, words: "face" }]) }] };
  assert.equal(await betterWay(kitOf({ ...geo, set: { framing: { square: [[]] } } }), "square", cutAt(3)), "they placed the picture themselves");
  assert.equal(await betterWay(kitOf(geo, { style: { scale: 1, pos: 0.5 } }), "square", words), "they placed the captions themselves");
  const ours = await betterWay(kitOf(geo, { style: { scale: 1.3, pos: null } }), "square", words); assert.ok(typeof ours !== "string" && ours.style!.pos && ours.geo.focus === geo.focus); assert.equal(shownIn({ ...geo, set: { framing: { square: [[], []] } } }, "square"), 2);
});
test("bars left in: the recording's own black edge comes off", async () => {
  const w = 480, h = 270, rgb = new Uint8Array(w * h * 3).fill(120); for (let y = 0; y < h; y++) rgb.fill(0, y * w * 3, y * w * 3 + 60 * 3);
  const way = await betterWay(kitOf({ whole: { x: 0, y: 0, w: 1920, h: 1080 } }, { sourceAt: async () => ({ rgb, w, h, full: { w: 1920, h: 1080 } }) }), "wide", { score: { ...good, bars: true }, seen: [] });
  assert.ok(typeof way !== "string"); assert.deepEqual(way.geo.whole, { x: 244, y: 0, w: 1676, h: 1080 });
});

// Real files from here on, drawn by ffmpeg: a plain picture is a good clip, a red one a bad clip. The stand-in judge goes by the color.
const film = (name: string, color: string) => { const f = path.join(dir, name); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=${color}:s=1080x1080:r=10:d=6`, "-c:v", "libx264", "-preset", "ultrafast", f]); return f; };
const red = film("red.mp4", "red"), blue = film("blue.mp4", "blue");
const judge = (bad: Partial<Person>): Ask & { n: number } => Object.assign((async (sheet, _p, count) => { fake.n++; const { data } = await (await import("sharp")).default(sheet).extract({ left: 60, top: 60, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true }); return { input: { stills: Array.from({ length: count }, (_, i) => S([data[0] > 150 ? bad : {}], "talking", i + 1)) }, costUsd: 0.01 }; }) as Ask, { n: 0 }), fake = { n: 0 };
const geo: Geo = { whole: { x: 0, y: 0, w: 1080, h: 1080 }, focus: { x: 400, y: 300, w: 200, h: 300 } };
const kit = (again: string, drawn: string[] = []) => { const files = { vertical: "", square: path.join(dir, "clip.mp4"), wide: "" }; copyFileSync(red, files.square); return kitOf(geo, { files, len: 6, headAt: async () => ({ x: 380, y: 300, w: 180, h: 200 }), draw: async (s, f) => { drawn.push(s); copyFileSync(again, f); } }); };

test("once, and the better one: a fix that works is kept, one that doesn't is thrown away", async () => {
  for (const [again, better] of [[blue, ["square"]], [red, []]] as const) {
    fake.n = 0; const drawn: string[] = [], spent = { costUsd: 0, asks: 0 }, r = await checkKit(kit(again, drawn), run, spent, judge({ cut: "face", side: "left" }));
    assert.deepEqual(r.better, better); assert.deepEqual(drawn, ["square"], "drawn once, never in a loop"); assert.ok(r.before.square!.head > 0); assert.equal(r.after.square!.head > 0, again === red);
    assert.equal(spent.asks, fake.n); assert.ok(Math.abs(spent.costUsd - fake.n * 0.01) < 1e-9); assert.equal(fake.n, 4, `${fake.n} looks`);
  }
});
test("a clip with only a cover picture: one look at each shape, no alarm, nothing drawn", async () => {
  const cover = path.join(dir, "cover.mp4"), drawn: string[] = [], files = { vertical: cover, square: cover, wide: cover }, spent = { costUsd: 0, asks: 0 };
  execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "6", "-i", "client/public/apple-touch-icon.png", "-f", "lavfi", "-t", "6", "-i", "sine=440", "-filter_complex", "[0:v]scale=600:600,pad=1080:1080:240:120:color=#101830,fps=10[p];[1:a]showwaves=s=800x120:mode=cline:rate=10:colors=white[w];[p][w]overlay=140:860,format=yuv420p[v]", "-map", "[v]", "-c:v", "libx264", "-preset", "ultrafast", cover]);
  const ask = (nobody: (sheet: number) => boolean): Ask => { let n = 0; return async (_s, _p, count) => { const no = nobody(n++); return { input: { stills: Array.from({ length: count }, (_, i) => ({ ...S(no ? [] : [{}], no ? "nobody" : "talking", i + 1) })) }, costUsd: 0.01 }; }; };
  const k = { ...kit(blue, drawn), shapes: ["vertical", "square", "wide"] as Shape[], files }, r = await checkKit(k, run, spent, ask(() => true)); assert.deepEqual([r.notes, drawn, spent.asks, Object.values(r.before).map((b) => b!.person)], [[], [], 3, [false, false, false]]);
  // One of the three has nobody and the others do: that's said.
  const one = await checkKit(k, run, { costUsd: 0, asks: 0 }, ask((n) => n === 0)); assert.equal(one.notes.length, 1); assert.match(one.notes[0], /shows nobody/); assert.equal(Object.values(one.before).filter((b) => b!.person).length, 1);
});
test("nothing wrong: one look, nothing drawn", async () => {
  const drawn: string[] = [], k = kit(blue, drawn); copyFileSync(blue, k.files.square); const spent = { costUsd: 0, asks: 0 }, r = await checkKit(k, run, spent, judge({ cut: "face" })); assert.deepEqual([drawn.length, spent.asks, r.better.length, Object.keys(r.after).length], [0, 1, 0, 0]);
});
test("a judge that fails, answers nonsense, or a drawing that breaks: written down, and the clip stays", async () => {
  for (const ask of [async () => { throw new Error("529 busy"); }, async () => ({ input: null, costUsd: 0 }), async () => ({ input: { stills: [{ n: 1, people: [] }] }, costUsd: 0 })] as Ask[]) { const r = await checkKit(kit(blue), run, { costUsd: 0, asks: 0 }, ask); assert.deepEqual(r.better, []); assert.ok(r.stop); assert.deepEqual(r.before, {}); }
  const k = kit(blue); k.draw = async () => { throw new Error("no space"); }; const r = await checkKit(k, run, { costUsd: 0, asks: 0 }, judge({ cut: "face" })); assert.deepEqual(r.better, []); assert.match(r.notes.join(), /no space/); assert.ok(r.before.square);
});
test("off: one question to the site and nothing else. Watch: nothing is uploaded. Fix: only the better shape is", async () => {
  for (const mode of ["off", "watch", "fix"] as const) {
    const calls: { path: string; body: Record<string, unknown> }[] = [], up: string[] = [], k = kit(blue); k.upload = async (f) => { up.push(f); return "https://files.example/clips/new.mp4"; }; fake.n = 0;
    const api = (async (_m: string, p: string, body: Record<string, unknown>) => { calls.push({ path: p, body }); return p.endsWith("/start") ? (mode === "off" ? { mode } : { mode, clipId: 5, claim: "c", look: "l" }) : { ok: true, put: [] }; }) as Parameters<typeof checkClip>[0];
    await checkClip(api, run, { clipId: 5 }, k, { edited: mode === "watch" }, judge({ cut: "face" }));
    assert.deepEqual(calls.map((c) => c.path), mode === "off" ? ["/api/agent/clip-checks/start"] : ["/api/agent/clip-checks/start", "/api/agent/clip-checks/5/done"]); assert.equal(up.length, mode === "fix" ? 1 : 0); if (mode === "off") assert.equal(fake.n, 0);
    if (mode !== "off") { assert.deepEqual(calls[1].body.better, ["square"]); assert.deepEqual(calls[1].body.urls, mode === "fix" ? { square: "https://files.example/clips/new.mp4" } : {}); } assert.equal(calls[0].body.edited, mode === "watch" ? true : undefined);
  }
});
test("a fix that's put in is sent along to remember; a watched one isn't", async () => {
  for (const mode of ["watch", "fix"] as const) {
    let sent: Record<string, any> = {}; const k = kit(blue); k.upload = async () => "https://files.example/clips/new.mp4"; k.keep = async () => ({ src: { w: 1080, h: 1080 }, auto: [[{ x: 0.1, y: 0.1, w: 0.4, h: 0.5 }]] });
    await checkClip((async (_m: string, p: string, body: Record<string, unknown>) => { if (p.endsWith("/done")) sent = body; return p.endsWith("/start") ? { mode, clipId: 5, claim: "c", look: "l" } : { ok: true, put: [] }; }) as Parameters<typeof checkClip>[0], run, { clipId: 5 }, k, {}, judge({ cut: "face", side: "left" }));
    if (mode === "watch") { assert.deepEqual(sent.kept, {}); continue; }
    const got = JSON.parse(JSON.stringify(sent.kept.square)); assert.equal(got.kind, "one"); assert.ok(got.geo.focus.x < geo.focus!.x, "the wider look"); assert.ok(got.auto);
    // And the next time the clip is made, it's drawn that way.
    const own = await keptFor((async () => ({ kept: { square: got } })) as Parameters<typeof keptFor>[0], 5, ["square", "vertical"], geo, null, { w: 1080, h: 1080 }); assert.deepEqual(Object.keys(own), ["square"]); assert.deepEqual(own.square!.geo.focus, got.geo.focus);
  }
});
test("a remembered fix is used only for the same people in the same recording, and never over their own choice", () => {
  const src = { w: 1280, h: 720 }, size = { scale: 1.2, pos: null }, fixed: Geo = { ...geo, focus: { x: 1, y: 2, w: 300, h: 400 } }, k = JSON.parse(JSON.stringify(keptOf({ geo: fixed, style: { scale: 0.96, pos: 0.4 } }, size, src)));
  assert.deepEqual(k.words, { pos: 0.4, by: 0.8 }); const way = useKept(k, "square", geo, null, src)!; assert.deepEqual([way.geo.focus, way.style], [fixed.focus, { scale: 0.8, pos: 0.4 }]);
  assert.ok(Math.abs(useKept(k, "square", geo, size, src)!.style!.scale! - 0.96) < 1e-9, "their size, with our place"); const theirs = { scale: 1, pos: 0.7 }; assert.equal(useKept(k, "square", geo, theirs, src)!.style, theirs, "their place for the words");
  const placed: Geo = { ...geo, set: { framing: { square: [[{}]] } } }; assert.equal(useKept(k, "square", placed, null, src), null); assert.ok(useKept(k, "vertical", placed, null, src)?.geo.set, "only the shape they placed");
  const two: Geo = { ...geo, two: { pics: [geo.whole!, geo.whole!], heads: [null, null] } }; for (const [g, sz] of [[two, src], [{ ...geo, keepWhole: true }, src], [geo, { w: 640, h: 360 }], [geo, null]] as const) assert.equal(useKept(k, "square", g, null, sz), null);
  for (const junk of [null, 5, "x", {}, { geo: null }, { kind: "one", src }]) assert.equal(useKept(junk, "square", geo, null, src), null); assert.equal("words" in keptOf({ geo: fixed, style: size }, size, src), false);
});
test("the site can't say what was fixed: the clip is made as it would have been", async () => { assert.deepEqual(await keptFor((async () => { throw new Error("offline"); }) as Parameters<typeof keptFor>[0], 5, ["square"], geo, null, { w: 1, h: 1 }), {}); });
test("too slow, or the site can't be reached: it gives up, says so, and never throws", async () => {
  const calls: string[] = [], api = (async (_m: string, p: string) => { calls.push(p); return p.endsWith("/start") ? { mode: "fix", clipId: 5, claim: "c", look: "l" } : {}; }) as Parameters<typeof checkClip>[0], slow: Ask = () => new Promise((r) => setTimeout(() => r({ input: null, costUsd: 0 }), 2500));
  await checkClip(api, run, { clipId: 5 }, kit(blue), {}, slow, 700); assert.deepEqual(calls, ["/api/agent/clip-checks/start", "/api/agent/clip-checks/5/failed"]);
  await checkClip((async () => { throw new Error("offline"); }) as Parameters<typeof checkClip>[0], run, { clipId: 5 }, kit(blue)); calls.length = 0; await checkClip(api, run, { clipId: 5 }, kit(blue), { until: Date.now() - 1 }); assert.equal(calls.length, 0);
});
test("time runs out while the pictures for a look are being made: it never asks", async () => {
  let n = 0, looked = 0; const spent = { costUsd: 0, asks: 0, /* Read while the stills are picked, before the pictures are made, and after. */ get over() { return ++looked > 2; } }, k = kit(blue);
  await assert.rejects(lookAt(run, k.files.square, "square", 6, 1, dir, "late", spent, async (...a) => { n++; return judge({})(...a); }), /out of time/); assert.equal(n, 0); assert.equal(spent.asks, 0);
});
test("out of time after the first look: what it found is written down, nothing half done is put in, and nothing more is asked", async () => {
  let n = 0, sent: Record<string, any> = {}; const paths: string[] = [], up: string[] = [], fast = judge({ cut: "face" }), k = kit(blue); k.upload = async (f) => { up.push(f); return "https://files.example/x.mp4"; };
  // The first two answers come at once (the look, and the closer look). The ones after the redraw don't come in time.
  const ask: Ask = async (...a) => { n++; const got = await fast(...a); if (n > 2) await new Promise((r) => setTimeout(r, 6000)); return got; };
  const api = (async (_m: string, p: string, body: Record<string, unknown>) => { paths.push(p); if (p.endsWith("/done")) sent = body; return p.endsWith("/start") ? { mode: "fix", clipId: 5, claim: "c", look: "l" } : { ok: true, put: [] }; }) as Parameters<typeof checkClip>[0];
  await checkClip(api, run, { clipId: 5 }, k, {}, ask, 4500);
  assert.deepEqual(paths, ["/api/agent/clip-checks/start", "/api/agent/clip-checks/5/done"]); assert.ok(sent.before.square.head > 0); assert.deepEqual([sent.after, sent.better, sent.urls, up], [{}, [], {}, []]);
  assert.match(sent.error, /what was done by then is kept/); assert.match(sent.steps, /square-1 look [\d.]+s/); assert.match(sent.steps, /square draw/); assert.match(sent.steps, /square-2 look NOT DONE after/);
  const asked = n; await new Promise((r) => setTimeout(r, 4500)); assert.equal(n, asked, "nothing more is asked");
});
test("one shape is slow to draw: the other's fix still goes in, and both first looks are kept", async () => {
  let sent: Record<string, any> = {}; const up: string[] = [], k = kit(blue), quick = k.draw; k.shapes = ["square", "wide"]; k.files.wide = path.join(dir, "wide.mp4"); copyFileSync(red, k.files.wide);
  k.draw = async (shape, f, g, st) => { if (shape === "wide") await new Promise((r) => setTimeout(r, 9000)); return quick(shape, f, g, st); }; k.upload = async (f) => { up.push(path.basename(f)); return "https://files.example/x.mp4"; };
  await checkClip((async (_m: string, p: string, body: Record<string, unknown>) => { if (p.endsWith("/done")) sent = body; return p.endsWith("/start") ? { mode: "fix", clipId: 5, claim: "c", look: "l" } : { ok: true, put: [] }; }) as Parameters<typeof checkClip>[0], run, { clipId: 5 }, k, {}, judge({ cut: "face", side: "left", words: "face" }), 7000);
  assert.deepEqual([Object.keys(sent.before).sort(), Object.keys(sent.after), sent.better, Object.keys(sent.urls), up], [["square", "wide"], ["square"], ["square"], ["square"], ["square-again.mp4"]]); assert.match(sent.steps, /wide draw NOT DONE after/);
});
test("the second time, both questions go at once", async () => {
  const at: [number, number][] = [], fast = judge({ cut: "face" });
  const r = await checkKit(kit(blue), run, { costUsd: 0, asks: 0 }, async (...a) => { const mine: [number, number] = [Date.now(), Infinity]; at.push(mine); await new Promise((ok) => setTimeout(ok, 400)); const got = await fast(...a); mine[1] = Date.now(); return got; });
  assert.deepEqual(r.better, ["square"]); assert.equal(at.length, 4); assert.ok(at[1][0] >= at[0][1], "what to look at closely isn't known until the first look is back"); assert.ok(at[3][0] < at[2][1], "after that it is");
});
test("no still is left behind when the job's folder goes", async () => { const own = mkdtempSync(path.join(dir, "own-")), k = { ...kit(blue), dir: own }; await checkKit(k, run, { costUsd: 0, asks: 0 }, judge({})); assert.ok(readdirSync(own).every((f) => f.startsWith("check-"))); writeFileSync(path.join(own, "x"), ""); });

test("the scorecard: each problem before and after, false alarms, time and cents", () => {
  const card = cardOf([
    { clip: 1, marks: { wrong: ["vertical"] }, result: { ms: 10_000, costUsd: 0.02, before: { square: { ...good, head: 2 }, vertical: { ...good, words: 1 }, wide: good }, after: { square: good, vertical: { ...good, words: 1 } }, better: ["square"] } },
    { clip: 2, marks: {}, result: { ms: 20_000, costUsd: 0.04, before: { square: { ...good, small: 1 } }, after: {}, better: [] } },
  ]);
  assert.deepEqual([card.clips, card.shapes, card.shapesFlagged, card.triedAgain, card.madeBetter, card.wrongAlarms, card.missed], [2, 4, 2, 2, 1, 1, 0]);
  assert.deepEqual(card.before, { headCut: 1, wordsOnFace: 1, emptyBars: 0, wrongPerson: 0, smallLean: 1 }); assert.deepEqual(card.after, { headCut: 0, wordsOnFace: 1, emptyBars: 0, wrongPerson: 0, smallLean: 1 });
  assert.deepEqual([card.secondsPerClip, card.slowestSeconds, card.centsPerClip], [15, 20, 3]); assert.equal(cardOf([]).clips, 0);
  assert.deepEqual(scoresOf({ square: { head: "9", words: 2, at: ["x", 3], extra: 1 }, other: {} }), { square: { head: 0, words: 2, small: 0, bars: false, person: false, at: [0, 3], seen: 0 } }); assert.deepEqual(scoresOf(null), {});
});
