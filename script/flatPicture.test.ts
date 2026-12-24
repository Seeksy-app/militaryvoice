// Finding a thumbnail that was saved black (server/flatPicture.ts). Made-up shapes, no photos.
import test from "node:test"; import assert from "node:assert/strict"; import sharp from "sharp";
import { flatPicture } from "../server/flatPicture.js"; import type { PictureShape } from "../shared/clipPicture.js";
const SIZE: Record<PictureShape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
/** Each half: "" black, else a background and a round head. */
const draw = (s: PictureShape, halves: string[], o: { title?: boolean; captions?: boolean; back?: string } = {}) => {
  const [w, h] = SIZE[s], top = s === "wide" ? 0 : 220, down = s === "vertical", at = halves.map((_, i) => (halves.length < 2 ? [0, top, w, h - top] : down ? [0, top + (i * (h - top)) / 2, w, (h - top) / 2] : [(i * w) / 2, top, w / 2, h - top]));
  const body = halves.map((c, i) => { const [x, y, ww, hh] = at[i]; return c ? `<rect x="${x}" y="${y}" width="${ww}" height="${hh}" fill="${c}"/><circle cx="${x + ww / 2}" cy="${y + hh * 0.4}" r="${Math.min(ww, hh) * 0.25}" fill="#c98"/>` : ""; }).join("");
  const title = o.title !== false && top ? `<rect width="${w}" height="220" fill="#000741"/><text x="${w / 2}" y="120" font-size="60" fill="#fff" text-anchor="middle">Hold the line</text>` : "";
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${o.back ?? "#000"}"/>${body}${title}${o.captions ? `<rect x="${w * 0.2}" y="${h * 0.8}" width="${w * 0.6}" height="${h * 0.08}" fill="#fff"/>` : ""}</svg>`)).jpeg({ quality: 90 }).toBuffer();
};
test("all black under the title, with the title or without it", async () => {
  for (const s of Object.keys(SIZE) as PictureShape[]) for (const title of [true, false]) assert.equal(await flatPicture(await draw(s, [""], { title }), s, false), "all", s);
  assert.equal(await flatPicture(await draw("square", [""], { back: "#fff" }), "square", true), "all", "any color, not only black");
});
test("one of two people black, whichever, and with captions across both", async () => {
  for (const s of Object.keys(SIZE) as PictureShape[]) for (const captions of [false, true]) {
    if (captions && s === "vertical") continue; // one over the other, the captions sit in one person's own half
    for (const h of [["", "#357"], ["#357", ""]]) assert.equal(await flatPicture(await draw(s, h, { captions }), s, true), "half", `${s} ${h}`);
  }
});
test("a real picture is left out: a dark room, a plain wall, one person or two", async () => {
  for (const s of Object.keys(SIZE) as PictureShape[]) for (const c of ["#010101", "#357", "#eee"]) { assert.equal(await flatPicture(await draw(s, [c]), s, false), null); assert.equal(await flatPicture(await draw(s, [c, "#222"]), s, true), null); }
  await assert.rejects(flatPicture(Buffer.from("not a picture"), "square", false));
});
