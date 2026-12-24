// Two people in our studio on a dark background, whatever their hair, skin, clothes and room (24 Dec 2026: with the studio's thin
// gap, anybody with near-black hair was missed, and the clip followed one person). Drawn people, nobody real.
// Run: npx tsx --test script/two-on-dark.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { findPair, type Box } from "../agent/pairFrame.js";
import { studioTiles } from "../agent/clipper.js";
import { CLOTHES, HAIR, ROOM, SKIN, sideBySide, small, studio, type Drawn } from "./madeUpPeople.js";

const DARK = "#0a0f1e", LIGHT = "#e9e6df", W = 1920, H = 1080, K = W / 480;
const some: Drawn = { skin: SKIN.light, hair: HAIR.brown, clothes: CLOTHES.red, room: ROOM.plain, long: true };
const see = async (people: { p: Drawn; box: Box }[], back: string) => { const f = await small(await studio(people, back)); return findPair(f.rgb, f.w, f.h); };
/** Both boxes, whole. Nothing lost at the bottom where dark clothes meet a dark background. */
async function both(l: Drawn, r: Drawn, back: string, gap: number, what: string) {
  const b = sideBySide(gap), p = await see([{ p: l, box: b[0] }, { p: r, box: b[1] }], back);
  assert.equal(p?.from, "side", `${what}: not found`);
  [p!.first, p!.second].forEach((t, i) => (["x", "y", "w", "h"] as const).forEach((d) => assert.ok(Math.abs(t[d] - b[i][d] / K) <= 5, `${what}: ${d} ${t[d]} vs ${b[i][d] / K}`)));
}

for (const [back, name] of [[DARK, "a dark"], ["#05060a", "a nearly black"], ["#1d3f73", "a blue"], [LIGHT, "a light"]] as const) test(`every hair and skin on ${name} background, left, right and both`, async () => {
  for (const [s, skin] of Object.entries(SKIN)) for (const [h, hair] of Object.entries(HAIR)) {
    const p = { ...some, skin, hair, long: s !== "brown" };
    await Promise.all([both(p, some, back, 12, `${s} skin, ${h} hair, left`), both(some, p, back, 12, `${s} skin, ${h} hair, right`), both(p, p, back, 12, `${s} skin, ${h} hair, both`)]);
  }
});
test("near-black clothes, a head covering, a very dark room, and all of it at once: every skin", async () => {
  const kinds: Record<string, Partial<Drawn>> = { "black clothes": { clothes: CLOTHES.black }, "a black head covering": { covered: true, hair: HAIR.black }, "a very dark room": { room: ROOM.veryDark }, "a dim room": { room: ROOM.dim }, "all of it": { hair: HAIR.black, clothes: CLOTHES.black, room: ROOM.veryDark } };
  for (const [s, skin] of Object.entries(SKIN)) for (const [k, v] of Object.entries(kinds)) for (const gap of [12, 40]) {
    const p = { ...some, skin, ...v }, what = `${k}, ${s} skin, gap ${gap}`;
    await Promise.all([both(p, some, DARK, gap, `${what}, left`), both(some, p, DARK, gap, `${what}, right`), both(p, p, DARK, gap, `${what}, both`)]);
  }
});
test("dark hair in front of a plain wall, on a dark, blue and gray background", async () => {
  for (const back of [DARK, "#0b1f3f", "#1d3f73", "#3a3d44"]) for (const room of [ROOM.wall, ROOM.plain, ROOM.dim]) for (const hair of [HAIR.black, HAIR.teal]) for (const skin of Object.values(SKIN)) {
    const p = { ...some, skin, hair, room }, what = `${hair} hair, ${skin} skin, ${room} wall, ${back} behind`;
    await Promise.all([both(p, some, back, 12, `${what}, left`), both(some, p, back, 12, `${what}, right`), both(p, p, back, 12, `${what}, both`)]);
  }
});
const alone: Box[] = [{ x: 180, y: 101, w: 1560, h: 878 }, { x: 495, y: 279, w: 930, h: 523 }, { x: 24, y: 14, w: 1872, h: 1052 }, { x: 0, y: 0, w: 1920, h: 1080 }];
test("one person alone on a dark background is one person", async () => {
  for (const skin of Object.values(SKIN)) for (const hair of [HAIR.black, HAIR.teal, HAIR.brown, HAIR.white]) for (const room of Object.values(ROOM)) await Promise.all(alone.flatMap((box) => [DARK, "#1d3f73"].map(async (back) =>
    assert.equal(await see([{ p: { ...some, skin, hair, room, clothes: hair === HAIR.black ? CLOTHES.black : CLOTHES.white }, box }], back), null, JSON.stringify({ skin, hair, room, box })))));
});
test("three or four people are not two", async () => {
  const black = { ...some, hair: HAIR.black, skin: SKIN.deep }, dark = { ...black, clothes: CLOTHES.black, room: ROOM.veryDark };
  const w = 616, h = 346, row = [0, 1, 2].map((i) => ({ x: 24 + i * (w + 12), y: 367, w, h })), t = 700, u = 394, four = [0, 1, 2, 3].map((i) => ({ x: 254 + (i % 2) * (t + 12), y: 140 + (i >> 1) * (u + 12), w: t, h: u }));
  for (const boxes of [row, four]) for (const who of [some, black, dark]) for (const back of [DARK, LIGHT]) assert.equal(await see(boxes.map((box, i) => ({ p: i === 1 ? some : who, box })), back), null, `${boxes.length} people`);
});

test("exactly where our studio puts two people they count without moving, anywhere else they don't", async () => {
  const ours = sideBySide(12, W, H, 16), black = { ...some, hair: HAIR.black, skin: SKIN.deep }, dark = { ...black, clothes: CLOTHES.black, room: ROOM.veryDark };
  const at = async (l: Drawn, r: Drawn, boxes: Box[], back: string) => see([{ p: l, box: boxes[0] }, { p: r, box: boxes[1] }], back);
  for (const back of [DARK, "#0f1925", "#1d3f73", "#3a3d44", LIGHT]) for (const [l, r] of [[some, black], [black, some], [black, black], [dark, some], [some, dark]]) {
    const p = await at(l, r, ours, back);
    assert.equal(p?.from, "side", back);
    assert.equal(p!.edges, undefined, `${back}: still asks to see them move`);
  }
  // Two cards on a shared screen: further apart, further in, higher up, or not 16:9.
  const up = ours.map((b) => ({ ...b, y: 60 })), tall = ours.map((b) => ({ ...b, y: 190, h: 700 }));
  for (const boxes of [sideBySide(40, W, H, 16), sideBySide(12, W, H, 60), up, tall]) { const p = await at(black, black, boxes, DARK); assert.ok(!p || p.edges, JSON.stringify(boxes)); }
});

const dir = mkdtempSync(path.join(os.tmpdir(), "dark-"));
after(() => rmSync(dir, { recursive: true, force: true }));
/** Six seconds as a recording has them: squeezed, and everybody moves a little, or nobody does. */
async function video(name: string, people: { p: Drawn; box: Box }[], moves = true) {
  await Promise.all(Array.from({ length: 12 }, async (_, i) => writeFileSync(path.join(dir, `${name}-${String(i).padStart(2, "0")}.jpg`), await studio(people.map((x) => ({ ...x, sway: moves ? (i % 4) * 7 : 0 })), DARK))));
  const out = path.join(dir, `${name}.mp4`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "2", "-i", path.join(dir, `${name}-%02d.jpg`), "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-b:v", "2500k", "-pix_fmt", "yuv420p", out]);
  return out;
}
test("in a recording: two are found, one alone isn't two, and two cards that never move aren't people", async () => {
  const b = sideBySide(), cardsAt = sideBySide(40, W, H, 90), black = { ...some, hair: HAIR.black, skin: SKIN.deep }, dark = { ...black, clothes: CLOTHES.black, room: ROOM.veryDark };
  const [hair, night, solo, soloDark, cards] = await Promise.all([video("hair", [{ p: some, box: b[0] }, { p: black, box: b[1] }]), video("night", [{ p: dark, box: b[0] }, { p: some, box: b[1] }]), video("solo", [{ p: black, box: alone[0] }]), video("solo-dark", [{ p: dark, box: alone[0] }]), video("cards", [{ p: some, box: cardsAt[0] }, { p: black, box: cardsAt[1] }], false)]);
  for (const [what, f] of [["black hair", hair], ["a very dark room", night]] as const) { const t = await studioTiles(f, 0, 5); assert.ok(t, what); [t!.left!, t!.right!].forEach((x, i) => (["x", "y", "w", "h"] as const).forEach((d) => assert.ok(Math.abs(x[d] - b[i][d]) <= 24, `${what} ${d} ${x[d]} vs ${b[i][d]}`))); }
  for (const f of [solo, soloDark, cards]) assert.equal(await studioTiles(f, 0, 5), null, f);
  // Two guests with their cameras off in our own studio, a photo each: two people (24 Dec 2026, Podcasting's test).
  const ours = sideBySide(12, W, H, 16), photos = await video("photos", [{ p: black, box: ours[0] }, { p: some, box: ours[1] }], false);
  assert.ok(await studioTiles(photos, 0, 5), "two photos in our studio");
});
test("one person beside a slide isn't two people, moving or still", async () => {
  const slide = await sharp(Buffer.from(`<svg width="1300" height="731"><rect width="1300" height="731" fill="#f4f4f0"/><rect x="80" y="70" width="700" height="60" fill="#1b2a4a"/>${[0, 1, 2, 3, 4].map((i) => `<rect x="80" y="${200 + i * 90}" width="${900 - i * 110}" height="28" fill="#555"/>`).join("")}</svg>`)).png().toBuffer();
  const box = { x: 1360, y: 390, w: 540, h: 304 }, black = { ...some, hair: HAIR.black, skin: SKIN.deep };
  for (const [name, moves] of [["slide-moves", true], ["slide-still", false]] as const) {
    await Promise.all(Array.from({ length: 12 }, async (_, i) => writeFileSync(path.join(dir, `${name}-${String(i).padStart(2, "0")}.jpg`), await sharp(await studio([{ p: black, box, sway: moves ? (i % 4) * 7 : 0 }], DARK)).composite([{ input: slide, left: 20, top: 175 }]).jpeg().toBuffer())));
    const f = path.join(dir, `${name}.mp4`);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "2", "-i", path.join(dir, `${name}-%02d.jpg`), "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", f]);
    assert.equal(await studioTiles(f, 0, 5), null, name);
  }
});
