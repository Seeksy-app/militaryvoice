// A clip that switches between cameras, as the clip maker makes it (agent/cameraCut.ts, agent/clipper.ts; Andrew's yes, 24 Dec 2026): each
// camera framed once, on its own frames exactly, and today's way whenever anything is uncertain. Made-up rooms, nobody's picture.
// Run: npx tsx --test script/cameraCut.test.ts
import { after, test } from "node:test"; import assert from "node:assert/strict"; import { execFile, execFileSync } from "node:child_process"; import { promisify } from "node:util";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"; import os from "node:os"; import path from "node:path"; import sharp from "sharp";
import { cameras, frameAround, headroomFor, render } from "../agent/clipper.js"; import { camerasIn, framedOn, moments, whenOn, type Ask, type Cam } from "../agent/cameraCut.js"; import { betterWay, useKept, type Geo } from "../agent/clipCheck.js";
delete process.env.ANTHROPIC_API_KEY; // nobody is looked for with a paid check here
const dir = mkdtempSync(path.join(os.tmpdir(), "cams-")); after(() => rmSync(dir, { recursive: true, force: true }));
const run = async (c: string, a: string[]) => { const r = await promisify(execFile)(c, a, { maxBuffer: 1e9 }); return r.stdout + r.stderr; };
type Box = { x: number; y: number; w: number; h: number };
const whole = { x: 0, y: 0, w: 1280, h: 720 }, src = { w: 1280, h: 720 }, CUTS = [93, 162], N = 222, LEN = N / 30;
// Low in the picture with a lot of wall above (A), and at the very top of it (B).
const HEAD: Record<"A" | "B", Box> = { A: { x: 540, y: 260, w: 200, h: 260 }, B: { x: 700, y: 0, w: 240, h: 320 } }, isB = (t: number) => t * 30 >= CUTS[0] && t * 30 < CUTS[1];
const body = (b: Box): Box => ({ x: b.x - b.w * 0.6, y: b.y, w: b.w * 2.2, h: Math.min(720 - b.y, b.h * 1.7) });
/** Three shots, A B A: a room with things on its wall, and a head of one flat color nobody else has. */
const film = (async () => {
  const room = async (k: "A" | "B") => { const h = HEAD[k], things = Array.from({ length: 24 }, (_, i) => { const v = (i * 7919 + (k === "A" ? 11 : 577)) % 997; return `<rect x="${(v * 13) % 1240}" y="${(v * 29) % 660}" width="${40 + (v % 90)}" height="${30 + (v % 70)}" fill="rgb(${v % 90},${(v * 3) % 90},${40 + ((v * 7) % 60)})"/>`; }).join(""), f = path.join(dir, `${k}.png`);
    writeFileSync(f, await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="${k === "A" ? "#707880" : "#20242c"}"/>${things}<ellipse cx="${h.x + h.w / 2}" cy="${h.y + h.h / 2}" rx="${h.w / 2}" ry="${h.h / 2}" fill="${k === "A" ? "#00ff00" : "#ff00ff"}"/></svg>`)).png().toBuffer()); return f; };
  const [A, B] = await Promise.all([room("A"), room("B")]), out = path.join(dir, "film.mp4"), part = (f: string, n: number) => ["-loop", "1", "-framerate", "30", "-t", String(n / 30), "-i", f];
  execFileSync("ffmpeg", ["-v", "error", "-y", ...part(A, 93), ...part(B, 69), ...part(A, 60), "-filter_complex", "[0][1][2]concat=n=3:v=1[v]", "-map", "[v]", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "10", "-pix_fmt", "yuv420p", out]); return out;
})();
const usual = (f: Box | null, aspect: number) => { const crop = f ? frameAround(f, whole, aspect) : { x: Math.round((1280 - 720 * aspect) / 2), y: 0, w: Math.round(720 * aspect), h: 720 }; return { crop, room: !!f && !!headroomFor(crop, f, whole) }; };
const ask = async (over: Partial<Ask> = {}): Promise<Ask> => ({ run, source: await film, from: 0, len: LEN, whole, src, dir: mkdtempSync(path.join(dir, "a-")), framed: [{ from: 0, to: 3.1, focus: body(HEAD.A) }, { from: 3.1, to: 5.4, focus: body(HEAD.B) }, { from: 5.4, to: LEN, focus: body(HEAD.A) }],
  speaker: async (t) => body(HEAD[isB(t) ? "B" : "A"]), headAt: async (t) => HEAD[isB(t) ? "B" : "A"], usual, aspects: { vertical: 1080 / 1700, square: 1080 / 860 }, site: { on: true }, offset: 0, closer: true, ...over });
const m = { title: "t", caption: "", reason: "", startSec: 0, endSec: LEN };

test("both cameras found to the frame; the low one comes closer, the one at the top edge stays as it is today", async () => {
  const got = await camerasIn(await ask({ offset: 40 })); assert.equal(got.why, undefined); const [a, b] = got.draw!;
  assert.deepEqual([a.on, b.on], [[[0, 93], [162, 222]], [[93, 162]]]);
  for (const s of ["vertical", "square"] as const) { const t = usual(body(HEAD.A), s === "vertical" ? 1080 / 1700 : 1080 / 860).crop; assert.ok(!a[s].usual && a[s].crop.h < t.h * 0.97 && a[s].crop.h >= t.h / 1.51, `${s} closer`); assert.ok(a[s].crop.y < HEAD.A.y && a[s].crop.x < HEAD.A.x && a[s].crop.x + a[s].crop.w > HEAD.A.x + HEAD.A.w, "whole head"); assert.ok(Math.abs(a[s].crop.w / a[s].crop.h - (s === "vertical" ? 1080 / 1700 : 1080 / 860)) < 0.01); assert.equal(b[s].usual, true); }
  const saved = got.save as { at: number; on: number[][]; auto: object; print: string }[]; assert.deepEqual(saved.map((v) => v.on.map((r) => r.map((x) => +x.toFixed(2)))), [[[40, 43.1], [45.4, 47.4]], [[43.1, 45.4]]]); assert.ok(saved[0].at > 41 && saved[0].at < 42); assert.equal(Buffer.from(saved[0].print, "base64").length, 1728);
});
test("in the finished clip: every frame has the right person, whole, in one place, up to the frame of the cut and from it", async () => {
  const { draw } = await camerasIn(await ask());
  await Promise.all((["vertical", "square"] as const).map(async (s) => {
    const own = path.join(dir, s), out = `${own}.mp4`, W = 90, H = s === "vertical" ? 160 : 90; mkdirSync(own); await render(await film, out, m, s, undefined, { whole, left: null, right: null, stack: false, focus: null, focusShots: null, cams: draw } as never, [], own, []);
    const raw = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-vf", `scale=${W}:${H}:flags=area,format=rgb24`, "-f", "rawvideo", "-"], { maxBuffer: 1e9 }), n = raw.length / (W * H * 3); assert.equal(n, N, "as many frames as it had");
    const seen = Array.from({ length: n }, (_, f) => { const c = { A: { n: 0, x: 0, y: 0, top: 999 }, B: { n: 0, x: 0, y: 0, top: 999 } }; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (f * W * H + y * W + x) * 3, [r, g, b] = [raw[p], raw[p + 1], raw[p + 2]], k = g > 170 && r < 110 && b < 110 ? c.A : r > 170 && b > 170 && g < 110 ? c.B : null; if (k) { k.n++; k.x += x; k.y += y; k.top = Math.min(k.top, y); } } return c; });
    const at = { A: seen[10].A, B: seen[120].B }; assert.ok(at.A.top > 1, "air over the hair");
    seen.forEach((c, f) => { const k = f >= 93 && f < 162 ? "B" : "A", o = k === "A" ? "B" : "A"; assert.equal(c[o].n, 0, `${s} ${f}: somebody else`); assert.ok(Math.abs(c[k].n - at[k].n) < at[k].n * 0.08, `${s} ${f}: size`); assert.ok(Math.hypot(c[k].x / c[k].n - at[k].x / at[k].n, c[k].y / c[k].n - at[k].y / at[k].n) < 0.8, `${s} ${f}: moved`); });
  }));
});
test("made again: the same camera is known whatever the order, and a place somebody chose is drawn for that camera only", async () => {
  const first = await camerasIn(await ask()), prints = (first.save as { print: string }[]).map((v) => v.print), known = [{ id: "c7", print: prints[1] }, { id: "c2", print: prints[0] }], place = { x: 0.6, y: 0.4, h: 0.5 };
  const got = await camerasIn(await ask({ closer: false, site: { on: true, known, places: { square: { c7: place } } } })), [a, b] = got.draw!; assert.ok(b.square.theirs); assert.ok(Math.abs(b.square.crop.h - 360) < 1 && Math.abs(b.square.crop.x + b.square.crop.w / 2 - 768) < 1); assert.equal(b.vertical.usual, true); assert.ok(a.square.usual && a.vertical.usual, "an older clip isn't framed closer");
  const none = await camerasIn(await ask({ closer: false, site: { on: true, known } })); assert.equal(none.draw, null, "nothing placed on an older clip: made as today"); assert.equal(none.save!.length, 2);
});
test("not sure: today's way", async () => {
  let looks = 0; const one = await camerasIn(await ask({ len: 3, headAt: async () => { looks++; return null; } })); assert.deepEqual([one.draw, one.save, one.why, looks], [null, [], "one", 0]);
  assert.deepEqual(await camerasIn(await ask({ len: 9999 })), { draw: null, save: null, why: "long" });
  const p = ((await camerasIn(await ask())).save as { print: string }[])[0].print, same = await camerasIn(await ask({ site: { on: true, known: [{ id: "c1", print: p }, { id: "c2", print: p }] } })); assert.deepEqual([same.draw, same.save, same.why], [null, null, "unmatched"]);
  // No heads found, or somebody else's: each camera as it is today.
  for (const headAt of [async () => null, async () => ({ x: 20, y: 300, w: 150, h: 200 })]) { const g = await camerasIn(await ask({ headAt })); assert.ok(g.draw!.every((c) => c.vertical.usual && c.square.usual)); }
  const nobody = await camerasIn(await ask({ framed: [], speaker: async () => null })); assert.ok(nobody.draw!.every((c) => c.focus === null && c.square.usual));
  assert.equal(framedOn([[0, 3]], [{ from: 0, to: 6, focus: HEAD.A }]), null, "a look that ran over a cut"); assert.deepEqual(moments([[0, 1], [9, 10]], [0.25, 0.75]), [0.5, 9.5]); assert.equal(whenOn([[0, 93], [162, 222]]), "between(n,0,92)+between(n,162,221)");
});
test("the switch: off, unreachable, or not that kind of clip, and nothing about the clip changes", async () => {
  const real = globalThis.fetch, warn = console.warn; let asked = 0, reply: unknown = { on: false }, ok = true; console.warn = () => {}; globalThis.fetch = (async () => { asked++; return { ok, status: ok ? 200 : 502, json: async () => reply, text: async () => "" }; }) as never;
  try {
    const geo = { whole, left: null, right: null, stack: false, focus: null, solo: null, cuts: true, focusShots: [{ from: 0, to: 3.1, focus: body(HEAD.A) }] }, was = JSON.stringify(geo), go = async (g: object) => cameras(g, await film, m, dir, { clipId: 5 }, 0, "");
    assert.equal(await go(geo), null); assert.equal(asked, 1); ok = false; assert.equal(await go(geo), null); ok = true; assert.equal(JSON.stringify(geo), was);
    asked = 0; for (const g of [{ cuts: false }, { stack: true }, { keepWhole: true }, { solo: [whole] }, { two: { pics: [whole, whole], heads: [null, null] } }, { whole: null }]) assert.equal(await go({ ...geo, ...g }), null); assert.equal(asked, 0, "one camera, two or three people: never even asked");
    reply = { on: true, known: [], places: {} }; const older = { ...geo }; const kept = await go(older); assert.equal(kept!.cameras.length, 2); assert.equal(kept!.closer, false); assert.equal((older as { cams?: Cam[] }).cams, undefined, "an older clip: found and kept, made as today");
    const fresh = { ...geo } as typeof geo & { cams?: Cam[] }; const f = await cameras(fresh, await film, m, dir, { recordingId: 9 }, 0, ""); assert.equal(f!.closer, true); assert.equal(fresh.cams!.length, 2);
    assert.equal(await cameras({ ...geo }, path.join(dir, "gone.mp4"), m, dir, { recordingId: 9 }, 0, ""), null, "can't be read");
  } finally { globalThis.fetch = real; console.warn = warn; }
});
test("the finished-clip check: a head cut goes back to the usual framing, and a chosen place is never touched", async () => {
  const { draw } = await camerasIn(await ask()), geo = { whole, focus: body(HEAD.A), focusShots: null, cams: draw } as unknown as Geo, bad = { score: { head: 1, words: 0, bars: false, at: [1] }, seen: [] } as never, kit = { geo, len: 7, headAt: async () => null, sourceAt: async () => null } as never;
  const way = await betterWay(kit, "square", bad); assert.ok(typeof way === "object" && way.geo.cams === null); const theirs = { ...geo, cams: draw!.map((c) => ({ ...c, square: { ...c.square, theirs: { foot: 0 } } })) } as unknown as Geo;
  assert.equal(await betterWay({ ...(kit as object), geo: theirs } as never, "square", bad), "they placed the picture themselves"); const kept = { kind: "one", src, geo: { whole, focus: body(HEAD.B), cams: null } };
  assert.equal(useKept(kept, "square", geo, null, src)!.geo.cams, null); assert.equal(useKept(kept, "square", theirs, null, src), null); assert.ok(useKept(kept, "vertical", theirs, null, src));
});
