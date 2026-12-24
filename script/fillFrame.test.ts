// Fill the frame: what's drawn, the same by the clip maker and by the page (24 Dec 2026). Every picture here is drawn by the test.
// Run: npx tsx --test script/fillFrame.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { blurSmall, featherAt, fillFilter, fitCrop, layersFor, type Fill } from "../agent/fillFrame.js";
import type { Box } from "../agent/pairFrame.js";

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
    assert.ok(from.x >= pic.x - 1 && from.y >= pic.y - 1 && from.x + from.w <= pic.x + pic.w + 1 && from.y + from.h <= pic.y + pic.h + 1, what);
    assert.ok(Math.abs(t.w / from.w / (t.h / from.h) - 1) < 0.045, `stretched ${what}`);
    if (!f.back) { assert.deepEqual([t.x, t.y, t.w, t.h], [0, 0, to.w, to.h], what); continue; }
    filled++;
    const all = f.back.side === "x" ? to.w : to.h, mid = f.back.side === "x" ? t.w : t.h, other = f.back.side === "x" ? t.h === to.h : t.w === to.w;
    assert.ok(other && f.back.before + mid + f.back.after === all && mid > all * 0.2, what);
    assert.equal(f.back.small.before + f.back.small.mid + f.back.small.after, f.back.side === "x" ? f.back.small.w : f.back.small.h);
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
  const { from, to: t } = f.sharp, cut = await sharp(src).extract({ left: from.x, top: from.y, width: from.w, height: from.h }).png().toBuffer(), s = f.back!.small, x = f.back!.side === "x";
  const mid = await sharp(cut).resize(x ? s.mid : s.w, x ? s.h : s.mid, { fit: "fill", kernel: "linear" }).removeAlpha().png().toBuffer();
  const strip = async (size: number, at: number) => { const one = sharp(await sharp(mid).extract(x ? { left: at, top: 0, width: s.strip, height: s.h } : { left: 0, top: at, width: s.w, height: s.strip }).png().toBuffer()); return sharp(await (x ? one.flop() : one.flip()).png().toBuffer()).resize(x ? size : s.w, x ? s.h : size, { fit: "fill", kernel: "linear" }).png().toBuffer(); };
  const put = [{ input: mid, left: x ? s.before : 0, top: x ? 0 : s.before }, ...(s.before ? [{ input: await strip(s.before, 0), left: 0, top: 0 }] : []), ...(s.after ? [{ input: await strip(s.after, s.mid - s.strip), left: x ? s.before + s.mid : 0, top: x ? 0 : s.before + s.mid }] : [])];
  const raw = await sharp({ create: { width: s.w, height: s.h, channels: 4, background: "#000" } }).composite(put).raw().toBuffer(), px = new Uint8ClampedArray(raw); blurSmall(px, s.w, s.h);
  const back = await sharp(Buffer.from(px), { raw: { width: s.w, height: s.h, channels: 4 } }).resize(to.w, to.h, { fit: "fill", kernel: "linear" }).removeAlpha().raw().toBuffer(), top = await sharp(cut).resize(t.w, t.h, { fit: "fill" }).removeAlpha().raw().toBuffer(), out = Buffer.from(back);
  for (let y = 0; y < t.h; y++) for (let i = 0; i < t.w; i++) { const a = featherAt(f, i, y), p = ((y + t.y) * to.w + i + t.x) * 3, q = (y * t.w + i) * 3; for (let c = 0; c < 3; c++) out[p + c] = top[q + c] * a + back[p + c] * (1 - a); }
  return out;
}
for (const busy of [false, true]) test(`a guest on an upright phone, ${busy ? "a busy" : "a plain"} wall: no bars, the wall carries on, and the page matches the clip`, async () => {
  const src = await source(busy);
  await Promise.all([{ w: 1080, h: 848 }, { w: 1080, h: 564 }].map(async (to) => {
    const f = layersFor({ x: 0, y: 0, w: 1280, h: (1280 * to.h) / to.w }, PHONE, to), name = `${busy}-${to.h}`; assert.ok(f.back && f.back.before > 100 && f.back.after > 100);
    const [a, b] = await Promise.all([byClipMaker(src, f, to, name), byPage(src, f, to)]); assert.equal(a.length, b.length);
    let far = 0, sum = 0, dark = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > 40) far++; }
    const row = Math.round(to.h * 0.12), at = (x: number) => [0, 1, 2].map((c) => a[(row * to.w + x) * 3 + c]);
    for (let y = 0; y < to.h * 0.6; y += 4) for (const x of [2, 20, to.w - 21, to.w - 3]) if ([0, 1, 2].every((c) => a[(y * to.w + x) * 3 + c] < 24)) dark++;
    assert.equal(dark, 0, "a bar"); assert.ok(sum / a.length < 5, `average difference ${sum / a.length}`); assert.ok(far / a.length < 0.02, `far apart ${far / a.length}`);
    if (!busy) for (const x of [4, f.sharp.to.x - 10, f.sharp.to.x + 5, to.w - 5]) assert.ok(at(x).every((v, c) => Math.abs(v - [230, 225, 216][c]) < 8), `plain wall at ${x}: ${at(x)}`);
  }));
});
