// Reframing a clip by hand: the format (shared/clipFraming.ts), the cut (agent/pairFrame.ts), and the finished picture.
import test, { after } from "node:test"; import assert from "node:assert/strict"; import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"; import os from "node:os"; import path from "node:path"; import sharp from "sharp";
import { framesOf, seenOf, viewFor } from "../shared/clipFraming.js"; import { asFrame, setCrop, setHalves, type Box } from "../agent/pairFrame.js";
import { framingSeen, render } from "../agent/clipper.js"; import { titleBand } from "../agent/clipBand.js";
const dir = mkdtempSync(path.join(os.tmpdir(), "framing-")); after(() => rmSync(dir, { recursive: true, force: true }));

test("frames: one, two or three people, in range, nothing else", () => {
  const f = { x: 0.25, y: 0.5, h: 0.6 };
  assert.deepEqual(framesOf([[f], [{ ...f, from: 0, x: 0.123456 }]]), [[f], [{ ...f, x: 0.1235 }]]);
  assert.equal(viewFor(framesOf([[f]])!), "speaker"); assert.equal(viewFor(framesOf([[f], [f]])!), "both"); assert.equal(viewFor(framesOf([[f], [f], [f]])!), "all");
  for (const bad of [null, {}, [], [f], [[f], [f], [f], [f]], [[f, f]], [[]], [[null]], [[{ ...f, x: 1.1 }]], [[{ ...f, y: -0.1 }]], [[{ ...f, h: 0 }]], [[{ ...f, h: "1" }]], [[{ ...f, h: NaN }]]]) assert.equal(framesOf(bad), null, JSON.stringify(bad));
  assert.equal(framesOf([[f]], 2), null); assert.equal(framesOf([[f], [f]], 1), null); assert.equal(framesOf([[f], [f], [f]], 2), null); assert.equal(framesOf([[f], [f]], 3), null);
});
test("what the worker saw", () => {
  const p = { x: 0, y: 0, w: 0.5, h: 1 };
  assert.deepEqual(seenOf({ width: 1920, height: 1080, cuts: false, people: [p, { ...p, x: 0.5 }] })?.people?.length, 2); assert.equal(seenOf({ width: 1920, height: 1080, cuts: false, people: [p, p, p] })?.people?.length, 3); assert.equal(seenOf({ width: 1920, height: 1080, cuts: false, people: [p, p, p, p] })?.people, null);
  assert.equal(seenOf({ width: 1920, height: 1080, cuts: true, people: null })?.people, null);
  for (const bad of [null, {}, { width: 1920, height: 1080 }, { width: 0, height: 1080, cuts: false }, { width: 1.5, height: 1080, cuts: false }]) assert.equal(seenOf(bad), null);
});
test("a cut: the shape's proportions, inside that person's picture, and the same place back again", () => {
  const src = { w: 1920, h: 1080 }, pic: Box = { x: 40, y: 200, w: 900, h: 506 };
  for (let i = 0; i < 400; i++) {
    const aspect = i % 2 ? 538 / 860 : 1080 / 848, c = setCrop({ x: Math.random(), y: Math.random(), h: 0.02 + Math.random() * 0.98 }, pic, aspect, src);
    assert.ok(Math.abs(c.w / c.h - aspect) < 1e-6 && c.x >= pic.x - 1e-6 && c.y >= pic.y - 1e-6 && c.x + c.w <= pic.x + pic.w + 1e-6 && c.y + c.h <= pic.y + pic.h + 1e-6, JSON.stringify(c));
    const again = setCrop(asFrame(c, src), pic, aspect, src);
    for (const k of ["x", "y", "w", "h"] as const) assert.ok(Math.abs(again[k] - c[k]) < 1e-6);
  }
});

// Two flat pictures side by side, a small bright square on each: where it lands in the finished clip is known exactly.
const SRC = { w: 1920, h: 1080 }, PICS: [Box, Box] = [{ x: 40, y: 280, w: 900, h: 506 }, { x: 980, y: 280, w: 900, h: 506 }];
const DOTS = [{ x: 400, y: 480 }, { x: 1500, y: 560 }], BLUE = [10, 57, 143], FILL = [[180, 60, 60], [60, 150, 60]];
const src = path.join(dir, "src.mp4"), band = path.join(dir, "band.png"), m = { title: "t", caption: "", reason: "", startSec: 0, endSec: 1 };
const HEADS = DOTS.map((d) => ({ x: d.x - 70, y: d.y - 90, w: 140, h: 180 }));
const flat = (w: number, h: number, c: number[]) => sharp({ create: { width: w, height: h, channels: 3, background: { r: c[0], g: c[1], b: c[2] } } }).png().toBuffer();
async function made() {
  const png = path.join(dir, "src.png");
  writeFileSync(png, await sharp(await flat(SRC.w, SRC.h, BLUE)).composite([...await Promise.all(PICS.map(async (p, i) => ({ input: await flat(p.w, p.h, FILL[i]), left: p.x, top: p.y }))), ...await Promise.all(DOTS.map(async (d) => ({ input: await flat(40, 40, [255, 255, 255]), left: d.x - 20, top: d.y - 20 })))]).png().toBuffer());
  execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "2", "-r", "10", "-i", png, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "8", "-pix_fmt", "yuv420p", src]);
  writeFileSync(band, await titleBand("Hold the line", 1080, 220, "MORNING MUSTER"));
}
const ready = made();
async function shot(geo: unknown, shape: "square" | "vertical", name: string, from = src) {
  await ready; const out = path.join(dir, `${name}-${shape}.mp4`), png = `${out}.png`;
  await render(from, out, m, shape, { file: band, height: 220 }, geo as never, [], dir, [], null);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", out, "-frames:v", "1", png]);
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const like = (x: number, y: number, c: number[]) => { const i = (y * info.width + x) * 3; return c.every((v, k) => Math.abs(data[i + k] - v) < 24); };
  /** The middle and size of the white square inside this part of the picture. */
  const dot = (b: Box) => { let n = 0, sx = 0, sy = 0; for (let y = Math.ceil(b.y); y < b.y + b.h - 1; y++) for (let x = Math.ceil(b.x); x < b.x + b.w - 1; x++) if (like(x, y, [255, 255, 255])) { n++; sx += x; sy += y; } return n ? { x: sx / n, y: sy / n, size: Math.sqrt(n) } : null; };
  const has = (c: number[]) => { let n = 0; for (let y = 230; y < info.height; y += 4) for (let x = 0; x < info.width; x += 4) if (like(x, y, c)) n++; return n; };
  return { dot, has };
}
const geoFor = (framing: unknown, extra: object = {}) => ({ whole: { x: 0, y: 0, ...SRC }, left: PICS[0], right: PICS[1], stack: true, focus: null, focusShots: null, two: { pics: PICS, heads: HEADS }, set: { framing, src: SRC }, ...extra });
// ffmpeg cuts on even pixels, so up to three pixels of the recording either way, blown up with the picture.
const near = (a: { x: number; y: number; size: number } | null, x: number, y: number, size: number, what: string) => assert.ok(a && Math.abs(a.x - x) < Math.max(4, size * 0.075) && Math.abs(a.y - y) < Math.max(4, size * 0.075) && Math.abs(a.size - size) < size * 0.08, `${what}: ${JSON.stringify(a)} should be ${Math.round(x)},${Math.round(y)} size ${Math.round(size)}`);

for (const shape of ["square", "vertical"] as const) {
  test(`${shape}: both people land where they were put`, async () => {
    const H = shape === "square" ? 1080 : 1920, frames = [[{ x: 410 / 1920, y: 490 / 1080, h: 0.3 }], [{ x: 1480 / 1920, y: 540 / 1080, h: 0.36 }]];
    const s = await shot(geoFor({ [shape]: frames }), shape, "both"), hv = setHalves(frames, PICS, SRC, 1080, H, 220);
    hv.forEach((h, i) => { const k = h.to.h / h.crop.h; near(s.dot(h.to), h.to.x + (DOTS[i].x - h.crop.x) * k, h.to.y + (DOTS[i].y - h.crop.y) * k, 40 * k, `person ${i + 1}`); });
    assert.equal(s.has(BLUE), 0, "nothing from outside their pictures");
  });
  test(`${shape}: one person fills it, and the other never shows`, async () => {
    const H = shape === "square" ? 1080 : 1920, f = { x: 1450 / 1920, y: 0.27, h: 0.44 };
    // Set over the top edge of the right person's picture: held inside it.
    const s = await shot(geoFor({ [shape]: [[f]] }, { stack: false, left: null, right: null, two: null, solo: PICS }), shape, "one"), c = setCrop(f, PICS[1], 1080 / (H - 220), SRC), k = 1080 / c.w;
    near(s.dot({ x: 0, y: 220, w: 1080, h: H - 220 }), (DOTS[1].x - c.x) * k, 220 + (DOTS[1].y - c.y) * k, 40 * k, "the person");
    assert.equal(s.has(FILL[0]) + s.has(BLUE), 0);
  });
}
// Somebody on an upright phone beside somebody on a laptop, in the clip maker itself.
test("an upright phone zoomed out: all of them in it, the sides filled from their own picture, no black, and the other person as before", async () => {
  await ready; const PHONE: Box = { x: 340, y: 160, w: 422, h: 750 }, LAPTOP = PICS[1], pics: [Box, Box] = [PHONE, LAPTOP], dots = [{ x: 550, y: 420 }, DOTS[1]], png = path.join(dir, "phone.png"), file = path.join(dir, "phone.mp4");
  writeFileSync(png, await sharp(await flat(SRC.w, SRC.h, [0, 0, 0])).composite([...await Promise.all(pics.map(async (p, i) => ({ input: await flat(p.w, p.h, FILL[i]), left: p.x, top: p.y }))), ...await Promise.all(dots.map(async (d) => ({ input: await flat(40, 40, [255, 255, 255]), left: d.x - 20, top: d.y - 20 })))]).png().toBuffer());
  execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "2", "-r", "10", "-i", png, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "8", "-pix_fmt", "yuv420p", file]);
  const all = (PHONE.y + PHONE.h / 2) / SRC.h, h = PHONE.h / SRC.h, phone = { x: 551 / SRC.w, y: all, h }, other = { x: 1480 / 1920, y: 540 / 1080, h: 0.36 }, heads = dots.map((d) => ({ x: d.x - 70, y: d.y - 90, w: 140, h: 180 })), extra = { left: PHONE, right: LAPTOP, two: { pics, heads } };
  for (const shape of ["square", "vertical"] as const) {
    const H = shape === "square" ? 1080 : 1920, run = async (f: object, name: string) => { const frames = [[f as typeof phone], [other]]; return { s: await shot(geoFor({ [shape]: frames }, extra), shape, name, file), at: setHalves(frames, pics, SRC, 1080, H, 220) }; };
    const now = await run({ ...phone, out: true }, "phone-out"), before = await run(phone, "phone-in"), place = now.at[0].to, k = place.h / PHONE.h;
    // Whole: every bit of the phone's height at one size, where it was put.
    near(now.s.dot(place), place.x + (dots[0].x - now.at[0].crop.x) * k, place.y + (dots[0].y - now.at[0].crop.y) * k, 40 * k, `${shape} whole`); assert.equal(now.s.has([0, 0, 0]), 0, `${shape}: a bar`); assert.equal(now.s.has(BLUE), 0);
    assert.ok(now.at[0].crop.w > PHONE.w && before.at[0].crop.w <= PHONE.w); assert.ok(now.s.dot(place)!.size < before.s.dot(place)!.size, `${shape}: further away`);
    assert.deepEqual(now.at[1], before.at[1]); near(now.s.dot(now.at[1].to), before.s.dot(now.at[1].to)!.x, before.s.dot(now.at[1].to)!.y, before.s.dot(now.at[1].to)!.size, "the other person");
    // One person, on the phone.
    const one = await shot(geoFor({ [shape]: [[{ ...phone, out: true }]] }, { stack: false, left: null, right: null, two: null, solo: pics }), shape, "phone-one", file), c = setCrop({ ...phone, out: true }, PHONE, 1080 / (H - 220), SRC), z = 1080 / c.w;
    near(one.dot({ x: 0, y: 220, w: 1080, h: H - 220 }), (dots[0].x - c.x) * z, 220 + (dots[0].y - c.y) * z, 40 * z, `${shape} one person`); assert.equal(one.has([0, 0, 0]) + one.has(FILL[1]), 0, `${shape}: nothing but their own picture`);
  }
});
test("only the shape they set: the other keeps ours", async () => {
  const f = [[{ x: 410 / 1920, y: 490 / 1080, h: 0.2 }], [{ x: 1480 / 1920, y: 540 / 1080, h: 0.2 }]];
  const mine = await shot(geoFor({ square: f }), "vertical", "other"), ours = await shot({ ...geoFor({}), set: null }, "vertical", "none");
  assert.deepEqual(mine.dot({ x: 0, y: 220, w: 1080, h: 1700 }), ours.dot({ x: 0, y: 220, w: 1080, h: 1700 }));
});
test("what we tell the page: ours, and drawn from it the clip comes out the same", async () => {
  const told = framingSeen(geoFor({ square: [[{ x: 0.1, y: 0.5, h: 0.2 }], [{ x: 0.9, y: 0.5, h: 0.2 }]] }), SRC), auto = { vertical: framesOf(told.auto.vertical)!, square: framesOf(told.auto.square)! };
  assert.equal(seenOf(told.seen)?.people?.length, 2); assert.equal(told.seen.cuts, false);
  for (const shape of ["square", "vertical"] as const) {
    const H = shape === "square" ? 1080 : 1920, a = await shot(geoFor({ [shape]: auto[shape] }), shape, "again"), b = await shot({ ...geoFor({}), set: null }, shape, "first");
    for (const h of setHalves(auto[shape], PICS, SRC, 1080, H, 220)) { const d = b.dot(h.to)!; assert.ok(d); near(a.dot(h.to), d.x, d.y, d.size, `${shape} redrawn`); }
  }
  // Nobody's head found: ours shows their whole pictures, which is no frame. The page starts from the whole picture too.
  assert.deepEqual(framingSeen(geoFor({}, { two: { pics: PICS, heads: [null, null] } }), SRC).auto, {});
  // One person who moves is framed in turns: not a cut between cameras, and Adjust starts where they are the longest.
  const at = (x: number) => ({ x, y: 300, w: 200, h: 240 }), moved = framingSeen({ whole: { x: 0, y: 0, ...SRC }, focusShots: [{ from: 0, to: 2, focus: at(200) }, { from: 2, to: 9, focus: at(1300) }] }, SRC);
  assert.equal(moved.seen.cuts, false); assert.ok(Math.abs(moved.auto.square![0][0].x - 1400 / 1920) < 0.01);
  assert.equal(framingSeen({ whole: null, cuts: true }, SRC).seen.cuts, true);
});
test("the worker's image has every server file the worker imports", () => {
  const docker = readFileSync("agent/Dockerfile", "utf8");
  // The box builds from these paths alone. The updater already on it does the build, so adding a path here comes one update too late.
  const fetched = /^PATHS=\((.*)\)$/m.exec(readFileSync("agent/vps/update.sh", "utf8"))![1].split(" ");
  for (const f of ["agent/clipper.ts", "agent/pairFrame.ts", "agent/clipBand.ts", "server/textPath.ts"]) for (const x of Array.from(readFileSync(f, "utf8").matchAll(/^import (?!type).*?from "((?:\.\.\/server|\.\.\/shared|\.)\/[^"]+)\.js"/gm))) {
    const file = path.posix.join(path.posix.dirname(f), `${x[1]}.ts`); if (!file.startsWith("agent/")) assert.ok(docker.includes(`COPY ${file} ./${file}`) || (file.startsWith("server/assets/") && docker.includes("COPY server/assets ./server/assets")), `${f} needs ${file}`); 
    assert.ok(fetched.some((p) => file === p || file.startsWith(`${p}/`)), `the box never fetches ${file}`);
  }
});
