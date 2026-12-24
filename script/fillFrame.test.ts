// Fill the frame: what's drawn, the same by the clip maker and by the page (24 Dec 2026). Every picture here is drawn by the test.
// Run: npx tsx --test script/fillFrame.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { blurSmall, featherAt, fillFilter, fitCrop, footOf, labelIn, layersFor, stripsOf, type Fill } from "../agent/fillFrame.js";
import { PAST, setCrop, type Box } from "../agent/pairFrame.js";
import { framesOf } from "../shared/clipFraming.js";

const SRC = { w: 1280, h: 720 }, PHONE: Box = { x: 438, y: 0, w: 404, h: 720 }, WIDE: Box = { x: 0, y: 0, w: 1280, h: 720 };
const PARTS = [{ w: 1080, h: 848 }, { w: 1080, h: 564 }, { w: 536, h: 860 }, { w: 538, h: 344 }, { w: 1080, h: 1700 }];
const dir = mkdtempSync(path.join(os.tmpdir(), "fill-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("inside the picture: only the picture, edge to edge", () => {
  for (const to of PARTS) { const h = 300, w = (h * to.w) / to.h, f = layersFor({ x: 400, y: 200, w: Math.min(w, 700), h: Math.min(w, 700) * (to.h / to.w) }, WIDE, to); assert.equal(f.back, null); assert.deepEqual(f.sharp.to, { x: 0, y: 0, w: to.w, h: to.h }); assert.deepEqual(f.feather, { left: 0, top: 0, right: 0, bottom: 0 }); }
});
test("anything they could set: the part is full, one way filled at most, nobody stretched, never past their own picture", () => {
  let filled = 0;
  for (const to of PARTS) for (const pic of [PHONE, WIDE, { x: 0, y: 91, w: 640, h: 360 }]) for (const w of [60, 200, 404, 700, 1280, 3000]) for (const x of [-500, 300, 600, 1400]) for (const y of [-300, 200, 900]) {
    const f = layersFor({ x, y, w, h: (w * to.h) / to.w }, pic, to), { from, to: t } = f.sharp, what = JSON.stringify([to, pic, w, x, y, f]);
    assert.ok(from.x >= pic.x && from.y >= pic.y && from.x + from.w <= pic.x + pic.w && from.y + from.h <= pic.y + pic.h, what);
    assert.ok(Math.abs(t.w / from.w / (t.h / from.h) - 1) < 0.045, `stretched ${what}`);
    if (!f.back) { assert.deepEqual([t.x, t.y, t.w, t.h], [0, 0, to.w, to.h], what); continue; }
    filled++;
    const { x: bx, y: by } = f.back, gx = to.w - t.w, gy = to.h - t.h;
    assert.ok((gx === 0 || gy === 0) && gx + gy > 0 && t.w > to.w * 0.2 && t.h > to.h * 0.2, what);
    assert.deepEqual([bx.before + bx.mid + bx.after, by.before + by.mid + by.after], [f.back.w, f.back.h]);
  }
  assert.ok(filled > 50, String(filled));
});
test("as far out as it goes: all of the picture one way", () => {
  const c = fitCrop({ x: 640 - 5000, y: 0, w: 10000, h: 10000 }, PHONE, { w: 1080, h: 848 }); assert.equal(Math.round(c.h), 720); assert.ok(c.x < PHONE.x && c.x + c.w > PHONE.x + PHONE.w);
});

const person = `<ellipse cx="640" cy="640" rx="150" ry="210" fill="#27324a"/><ellipse cx="640" cy="300" rx="75" ry="98" fill="#a06a46"/>`;
const wall = (busy: boolean) => (busy ? `<rect width="1280" height="720" fill="#b9a58a"/>${[0, 1, 2, 3].map((r) => `<rect y="${120 + r * 150}" width="1280" height="14" fill="#5a3f28"/>${Array.from({ length: 40 }, (_, i) => `<rect x="${i * 32}" y="${20 + r * 150}" width="24" height="100" fill="hsl(${(i * 67 + r * 90) % 360},45%,${35 + (i % 4) * 10}%)"/>`).join("")}`).join("")}` : `<rect width="1280" height="720" fill="#e6e1d8"/>`);
const source = async (busy: boolean) => { const f = path.join(dir, `src-${busy}.png`); writeFileSync(f, await sharp(Buffer.from(`<svg width="1280" height="720">${wall(busy)}${person}<rect width="438" height="720" fill="#000"/><rect x="842" width="438" height="720" fill="#000"/></svg>`)).removeAlpha().png().toBuffer()); return f; };
async function byClipMaker(src: string, f: Fill, to: { w: number; h: number }, name: string) {
  const { w, h } = f.sharp.to, m = Buffer.alloc(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = Math.round(featherAt(f, x, y) * 255);
  const mask = path.join(dir, `${name}-m.png`), out = path.join(dir, `${name}.png`); writeFileSync(mask, await sharp(m, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer());
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-i", mask, "-filter_complex", fillFilter("[0:v]", f, to, "[1:v]", "[v]", 0).join(";"), "-map", "[v]", "-frames:v", "1", out]);
  return sharp(out).removeAlpha().raw().toBuffer();
}
/** What the page does with a canvas: the small copy with its edges carried on, blurred, drawn large, and the picture over it. */
async function byPage(src: string, f: Fill, to: { w: number; h: number }) {
  const { from, to: t } = f.sharp, cut = await sharp(src).extract({ left: from.x, top: from.y, width: from.w, height: from.h }).png().toBuffer(), s = f.back!;
  let copy = await sharp({ create: { width: s.w, height: s.h, channels: 4, background: "#000" } }).composite([{ input: await sharp(cut).resize(s.x.mid, s.y.mid, { fit: "fill", kernel: "linear" }).png().toBuffer(), left: s.x.before, top: s.y.before }]).png().toBuffer();
  for (const p of stripsOf(s)) {
    const one = sharp(await sharp(copy).extract({ left: p.from.x, top: p.from.y, width: p.from.w, height: p.from.h }).png().toBuffer()), turned = await (p.flip === "x" ? one.flop() : one.flip()).png().toBuffer();
    copy = await sharp(copy).composite([{ input: await sharp(turned).resize(p.to.w, p.to.h, { fit: "fill", kernel: "linear" }).png().toBuffer(), left: p.to.x, top: p.to.y }]).png().toBuffer();
  }
  const px = new Uint8ClampedArray(await sharp(copy).ensureAlpha().raw().toBuffer()); blurSmall(px, s.w, s.h);
  const back = await sharp(Buffer.from(px), { raw: { width: s.w, height: s.h, channels: 4 } }).resize(to.w, to.h, { fit: "fill", kernel: "linear" }).removeAlpha().raw().toBuffer(), top = await sharp(cut).resize(t.w, t.h, { fit: "fill" }).removeAlpha().raw().toBuffer(), out = Buffer.from(back);
  for (let y = 0; y < t.h; y++) for (let i = 0; i < t.w; i++) { const a = featherAt(f, i, y), p = ((y + t.y) * to.w + i + t.x) * 3, q = (y * t.w + i) * 3; for (let c = 0; c < 3; c++) out[p + c] = top[q + c] * a + back[p + c] * (1 - a); }
  return out;
}
for (const busy of [false, true]) test(`a guest on an upright phone, ${busy ? "a busy" : "a plain"} wall: no bars, the wall carries on, and the page matches the clip`, async () => {
  const src = await source(busy);
  await Promise.all([{ w: 1080, h: 848 }, { w: 1080, h: 564 }].map(async (to) => {
    const f = layersFor({ x: 0, y: 0, w: 1280, h: (1280 * to.h) / to.w }, PHONE, to), name = `${busy}-${to.h}`; assert.ok(f.back && f.sharp.to.x > 100 && to.w - f.sharp.to.w - f.sharp.to.x > 100);
    const [a, b] = await Promise.all([byClipMaker(src, f, to, name), byPage(src, f, to)]); assert.equal(a.length, b.length);
    let far = 0, sum = 0, dark = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > 40) far++; }
    const row = Math.round(to.h * 0.12), at = (x: number) => [0, 1, 2].map((c) => a[(row * to.w + x) * 3 + c]);
    for (let y = 0; y < to.h * 0.6; y += 4) for (const x of [2, 20, to.w - 21, to.w - 3]) if ([0, 1, 2].every((c) => a[(y * to.w + x) * 3 + c] < 24)) dark++;
    assert.equal(dark, 0, "a bar"); assert.ok(sum / a.length < 5, `average difference ${sum / a.length}`); assert.ok(far / a.length < 0.02, `far apart ${far / a.length}`);
    if (!busy) for (const x of [4, f.sharp.to.x - 10, f.sharp.to.x + 5, to.w - 5]) assert.ok(at(x).every((v, c) => Math.abs(v - [230, 225, 216][c]) < 8), `plain wall at ${x}: ${at(x)}`);
  }));
});

// "You should be able to adjust the image in all four directions, without it zooming" (Andrew, 24 Dec).
const LEFT: Box = { x: 0, y: 91, w: 640, h: 360 };
test("moved past an edge: the zoom never changes, a fifth past at most, and an older saved one comes out as it always did", () => {
  for (const to of PARTS) for (const pic of [WIDE, LEFT]) for (const h of [0.1, 0.3, 0.5, 1]) for (const x of [0, 0.2, 0.5, 0.9, 1]) for (const y of [0, 0.3, 0.6, 1]) {
    const old = setCrop({ x, y, h }, pic, to.w / to.h, SRC), now = setCrop({ x, y, h, past: true }, pic, to.w / to.h, SRC), what = JSON.stringify([to, pic, x, y, h, old, now]);
    assert.ok(old.x >= pic.x - 1e-6 && old.y >= pic.y - 1e-6 && old.x + old.w <= pic.x + pic.w + 1e-6 && old.y + old.h <= pic.y + pic.h + 1e-6, what);
    assert.deepEqual([now.w, now.h], [old.w, old.h], what);
    assert.ok(now.x >= pic.x - now.w * PAST - 1e-6 && now.x + now.w <= pic.x + pic.w + now.w * PAST + 1e-6 && now.y >= pic.y - now.h * PAST - 1e-6 && now.y + now.h <= pic.y + pic.h + now.h * PAST + 1e-6, what);
    const mid = [now.x + now.w / 2, now.y + now.h / 2]; assert.ok(mid[0] > pic.x && mid[0] < pic.x + pic.w && mid[1] > pic.y && mid[1] < pic.y + pic.h, `its middle is still on them ${what}`);
    const f = layersFor(now, pic, to, true), t = f.sharp.to; assert.ok(t.w >= to.w * 0.79 && t.h >= to.h * 0.79 && t.x + t.w <= to.w && t.y + t.h <= to.h, what); assert.ok(Math.abs(t.w / f.sharp.from.w / (t.h / f.sharp.from.h) - 1) < 0.045, `stretched ${what}`);
    assert.equal(f.sharp.from.x >= pic.x && f.sharp.from.x + f.sharp.from.w <= pic.x + pic.w, true, `somebody else shows ${what}`);
    if (now.x === old.x && now.y === old.y) assert.equal(f.back, null, what);
  }
});
test("saved: only the exact mark counts, and one without it stays as it was", () => {
  assert.deepEqual(framesOf([[{ x: 0.5, y: 0.8, h: 1, past: true }]], 1), [[{ x: 0.5, y: 0.8, h: 1, past: true }]]);
  for (const past of [false, 1, "true", null, undefined]) assert.deepEqual(framesOf([[{ x: 0.5, y: 0.8, h: 1, past }]], 1), [[{ x: 0.5, y: 0.8, h: 1 }]]);
});
for (const [name, x, y] of [["up", 0.5, 0.75], ["down", 0.5, 0.25], ["left", 0.95, 0.5], ["right", 0.05, 0.5], ["a corner", 0.95, 0.75]] as const) test(`moved ${name}: no bar, no line where it meets, and the page matches the clip`, async () => {
  const src = path.join(dir, `open-${x}-${y}.png`); writeFileSync(src, await sharp(Buffer.from(`<svg width="1280" height="720">${wall(false)}${person}</svg>`)).removeAlpha().png().toBuffer());
  await Promise.all([{ w: 1080, h: 1700 }, { w: 1080, h: 860 }, { w: 538, h: 344 }].map(async (to) => {
    const f = layersFor(setCrop({ x, y, h: 1, past: true }, WIDE, to.w / to.h, SRC), WIDE, to, true); if (!f.back) { assert.ok(to.w / to.h > 1.7 || x !== 0.5, "nothing filled"); return; }
    const [a, b] = await Promise.all([byClipMaker(src, f, to, `m${x}${y}${to.h}`), byPage(src, f, to)]); let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); assert.ok(sum / a.length < 5, `average difference ${sum / a.length}`);
    // Down a column and along a row of wall across the seam: no step anywhere.
    const g = (px: number, py: number) => a[(py * to.w + px) * 3 + 1], t = f.sharp.to, wallX = x > 0.5 ? to.w - 6 : 6, wallY = 6;
    if (t.h < to.h) for (let py = 1; py < to.h; py++) assert.ok(Math.abs(g(wallX, py) - g(wallX, py - 1)) < 10, `a line at ${py}`);
    if (t.w < to.w) for (let px = 1; px < to.w; px++) assert.ok(Math.abs(g(px, wallY) - g(px - 1, wallY)) < 10, `a line at ${px}`);
  }));
});

test("a name label in a corner: found where it is, left out only when the picture is moved up past it, and never guessed", async () => {
  const pic: Box = { x: 8, y: 8, w: 624, h: 344 }, draw = async (label: string, back = "#cfcfcb") => new Uint8Array(await sharp(Buffer.from(`<svg width="1280" height="720"><rect width="1280" height="720" fill="${back}"/><ellipse cx="320" cy="360" rx="150" ry="110" fill="#27324a"/>${label}</svg>`)).removeAlpha().raw().toBuffer());
  const words = (x: number, y: number) => Array.from({ length: 12 }, (_, i) => `<rect x="${x + i * 9}" y="${y}" width="4" height="9" fill="#fff"/>`).join("");
  const left = labelIn(await draw(`<rect x="8" y="332" width="124" height="16" fill="#1c1c1c"/>${words(12, 336)}`), 1280, pic), right = labelIn(await draw(`<rect x="508" y="332" width="124" height="20" fill="#0b57d0"/>${words(514, 337)}`), 1280, pic);
  assert.ok(left && Math.abs(left.y - 332) < 3 && left.x < 12 && Math.abs(left.w - 124) < 6, JSON.stringify(left)); assert.ok(right && Math.abs(right.y - 332) < 3 && right.x > 500, JSON.stringify(right));
  // No label, a plain dark box, a dark desk all along, writing with no box, a label higher up.
  for (const [label, back] of [["", undefined], [`<rect x="8" y="332" width="124" height="16" fill="#1c1c1c"/>`, undefined], [`<rect y="320" width="1280" height="40" fill="#2b1d10"/>`, undefined], [words(12, 336), "#000"], [`<rect x="8" y="200" width="124" height="16" fill="#1c1c1c"/>${words(12, 204)}`, undefined]] as const) assert.equal(labelIn(await draw(label, back), 1280, pic), null, label);
  const to = { w: 1080, h: 1700 }, at = (y: number) => setCrop({ x: 0.15, y, h: 344 / 720, past: true }, pic, to.w / to.h, SRC), up = at(1), foot = footOf(left, up, pic, 720) * 720; assert.ok(foot > 18 && foot < 26, String(foot));
  const f = layersFor(up, pic, to, true, foot), kept = f.sharp.from.y + f.sharp.from.h; assert.ok(kept <= 332 && kept > 326, String(kept)); assert.ok(f.sharp.to.h < layersFor(up, pic, to, true).sharp.to.h); assert.ok(Math.abs(f.sharp.to.w / f.sharp.from.w / (f.sharp.to.h / f.sharp.from.h) - 1) < 0.03);
  assert.equal(layersFor(at(180 / 720), pic, to, true, foot).back, null, "not moved past: all of the picture, label too");
  assert.equal(footOf(left, setCrop({ x: 0.4, y: 1, h: 344 / 720, past: true }, pic, to.w / to.h, SRC), pic, 720), 0, "the label isn't in what shows");
  assert.deepEqual(framesOf([[{ x: 0.5, y: 0.8, h: 1, past: true, foot: 0.03 }]], 1), [[{ x: 0.5, y: 0.8, h: 1, past: true, foot: 0.03 }]]); assert.deepEqual(framesOf([[{ x: 0.5, y: 0.8, h: 1, foot: 0.03 }]], 1), [[{ x: 0.5, y: 0.8, h: 1 }]]); assert.deepEqual(framesOf([[{ x: 0.5, y: 0.8, h: 1, past: true, foot: 0.9 }]], 1), [[{ x: 0.5, y: 0.8, h: 1, past: true }]]);
});
