// Captions on a wide clip of one or two people keep off their faces (Andrew's yes, 24 Dec 2026). Flat colors, nobody's picture.
// Run: npx tsx --test script/wideCaptions.test.ts
import { after, test } from "node:test"; import assert from "node:assert/strict"; import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import os from "node:os"; import path from "node:path"; import sharp from "sharp";
import { nearHeads, render } from "../agent/clipper.js"; import { wideClear, type Box } from "../agent/pairFrame.js"; import { captionLayout } from "../agent/wordCaptions.js";
delete process.env.ANTHROPIC_API_KEY; // no paid looks here
const dir = mkdtempSync(path.join(os.tmpdir(), "widecap-")); after(() => rmSync(dir, { recursive: true, force: true }));
const H = 1080, at = (line: boolean, scale = 1) => captionLayout("wide", 1920, H, { scale, pos: null, line }), TWO = at(false), ONE = at(true), WANT = TWO.y + TWO.h / 2;
const chin = (b: Box) => b.y + b.h;

// The third is long hair: as wide as it is tall, and the chin is where it was measured.
test("clear of every chin: they stay exactly where they are", () => {
  for (const heads of [[], [{ x: 800, y: 150, w: 260, h: 380 }], [{ x: 300, y: 250, w: 200, h: 280 }, { x: 1400, y: 300, w: 220, h: 300 }], [{ x: 660, y: 180, w: 600, h: 610 }]]) assert.equal(wideClear(heads, H, TWO.h, ONE.h, WANT), null);
});
test("over a chin: lower, two lines where they fit, else one, and never up", () => {
  const mild = wideClear([{ x: 700, y: 400, w: 330, h: 470 }], H, TWO.h, ONE.h, WANT)!; assert.equal(mild.line, false); assert.ok(mild.centre > WANT && mild.centre - TWO.h * 0.425 >= 870 - TWO.h * 0.11);
  const close = wideClear([{ x: 700, y: 250, w: 480, h: 700 }], H, TWO.h, ONE.h, WANT)!; assert.equal(close.line, true); assert.ok(close.centre - ONE.h * 0.425 >= 950 - ONE.h * 0.11);
  assert.equal(wideClear([{ x: 300, y: -100, w: 1200, h: 1800 }], H, TWO.h, ONE.h, WANT), null, "all face: as today");
  let moved = 0;
  for (const scale of [0.8, 1, 1.3]) { const two = at(false, scale), one = at(true, scale), want = two.y + two.h / 2; for (let y = -50; y < 1000; y += 23) for (const h of [120, 250, 420, 650, 900]) for (const other of [null, { x: 1400, y: 300, w: 200, h: 280 }]) {
    const a = { x: 700, y, w: h * 0.7, h }, heads = [a, ...(other ? [other] : [])], s = wideClear(heads, H, two.h, one.h, want); if (!s) continue; moved++;
    const tall = (s.line ? one : two).h, top = s.centre - tall * 0.425; assert.ok(s.centre >= want && s.centre + tall / 2 <= H * 0.98 + 1, JSON.stringify([a, s]));
    for (const b of heads) { const now = Math.min(want + two.h * 0.425, chin(b)) - Math.max(want - two.h * 0.425, b.y), then = Math.min(s.centre + tall * 0.425, chin(b)) - Math.max(top, b.y); assert.ok(then <= Math.max(0, now) + 1, `more face covered: ${JSON.stringify([b, s, now, then])}`); assert.ok(then <= tall * 0.1 + 1 || top >= b.y + b.h * 0.8, "never on a mouth"); }
    assert.ok(Math.min(want + two.h * 0.425, a.y + a.h * 1.05) - Math.max(want - two.h * 0.425, a.y) > 0, `nothing was in the way: ${JSON.stringify(a)}`);
  } }
  assert.ok(moved > 60, String(moved));
});

const WALL = [90, 120, 150], src = path.join(dir, "src.mp4"), m = { title: "t", caption: "", reason: "", startSec: 0, endSec: 2 }, words = "Hold the line and look after each other out there".split(" ").map((text, i) => ({ text, start: i * 0.18, end: i * 0.18 + 0.17 }));
const ready = (async () => { const png = path.join(dir, "s.png"); writeFileSync(png, await sharp({ create: { width: 1280, height: 720, channels: 3, background: { r: WALL[0], g: WALL[1], b: WALL[2] } } }).png().toBuffer()); execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "2", "-r", "10", "-i", png, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", src]); })();
/** The rows of the finished clip that have words on them. */
async function rows(name: string, near: Box[] | null, style: object | null, how: "words" | "lines" = "words") {
  await ready; const out = path.join(dir, `${name}.mp4`), png = `${out}.png`, own = path.join(dir, name); execFileSync("mkdir", ["-p", own]);
  await render(src, out, m, "wide", undefined, { whole: { x: 0, y: 0, w: 1280, h: 720 }, left: null, right: null, stack: false, focus: null, focusShots: null, ...(near ? { near } : {}) } as never, how === "lines" ? [{ startSec: 0, endSec: 2, speaker: "A", text: "Hold the line" }] as never : [], own, how === "words" ? words : undefined, style as never);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.9", "-i", out, "-frames:v", "1", png]);
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true }), hit: number[] = [];
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x += 3) { const i = (y * info.width + x) * 3; if (data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225) { hit.push(y); break; } }
  assert.ok(hit.length, `${name}: words on it`); return { top: hit[0], bottom: hit[hit.length - 1], file: readFileSync(out).toString("base64") };
}
test("in the finished clip: under a chin, off a close-up, and to the byte as before when nothing was in the way", async () => {
  const face = { x: 400, y: 170, w: 300, h: 450 }, clear = { x: 500, y: 100, w: 180, h: 250 }; // 720 tall: the chin is at 620, 930 in the clip
  const [was, now, same, theirs, mine] = await Promise.all([rows("was", null, null), rows("now", [face], null), rows("same", [clear], null), rows("theirs", [face], { scale: 1, pos: 0.5 }), rows("mine", null, { scale: 1, pos: 0.5 })]);
  assert.ok(was.top < 925, `it was on the chin (${was.top})`); assert.ok(now.top >= 915 && now.bottom < 1075 && now.top > was.top + 40, `${now.top}-${now.bottom}`); assert.equal(same.file, was.file); assert.equal(theirs.file, mine.file, "a place they chose is theirs");
  const [lw, ln] = await Promise.all([rows("lw", null, null, "lines"), rows("ln", [clear], null, "lines")]); assert.equal(lw.file, ln.file);
});
test("looks: two heads we've already found cost nothing; a picture kept whole, or nobody to ask, and nothing moves", async () => {
  const a = { x: 100, y: 100, w: 90, h: 120 }, pics = [{ x: 0, y: 0, w: 640, h: 720 }, { x: 640, y: 0, w: 640, h: 720 }], whole = { x: 0, y: 0, w: 1280, h: 720 };
  assert.deepEqual(await nearHeads({ whole, two: { pics, heads: [a, null] } }, src, m, dir, true), [a]); assert.deepEqual(await nearHeads({ whole, keepWhole: true }, src, m, dir, true), []); assert.deepEqual(await nearHeads({ whole: null }, src, m, dir, true), []); assert.deepEqual(await nearHeads({ whole }, src, m, dir, true), []);
});
