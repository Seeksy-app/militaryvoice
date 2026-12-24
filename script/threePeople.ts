// Made-up pictures of three people for the tests: our own Alex and Lori again (this repository is public, so no customer's picture goes in it).
import sharp from "sharp";
import type { Box } from "../agent/pairFrame.js";
const FILE = "script/fixtures/studio-two-tiles.jpg";
const T = [{ left: 12, top: 141, width: 463, height: 258 }, { left: 485, top: 141, width: 463, height: 258 }];
const HEAD = [{ x: 204, y: 156, w: 128, h: 134 }, { x: 650, y: 168, w: 127, h: 140 }];

/** One person's picture w by h, and where the head is in it. who: 0 bright room, 1 dark room, 2 the first one turned round. */
export async function person(who: 0 | 1 | 2, w: number, h: number): Promise<{ png: Buffer; head: Box }> {
  const k = who === 1 ? 1 : 0, t = T[k], b = HEAD[k], s = sharp(FILE).extract(t).resize(w, h, { fit: "fill" }), sx = w / t.width, sy = h / t.height;
  const head = { x: (b.x - t.left) * sx, y: (b.y - t.top) * sy, w: b.w * sx, h: b.h * sy };
  return { png: await (who === 2 ? sharp(await s.png().toBuffer()).flop() : s).png().toBuffer(), head: who === 2 ? { ...head, x: w - head.x - head.w } : head };
}
/** A video call: each person at a place on a plain background. As it is in a recording, a little rough from being squeezed. */
export async function gallery(at: { who: 0 | 1 | 2; x: number; y: number; w: number; h: number }[], back = "#000000", W = 1280, H = 720, quality = 70) {
  const all = await Promise.all(at.map(async (p) => ({ p, ...(await person(p.who, p.w, p.h)) })));
  const jpg = await sharp({ create: { width: W, height: H, channels: 3, background: back } }).composite(all.map(({ p, png }) => ({ input: png, left: p.x, top: p.y }))).jpeg({ quality }).toBuffer();
  return { jpg, pics: at.map(({ x, y, w, h }) => ({ x, y, w, h })) as Box[], heads: all.map(({ p, head }) => ({ ...head, x: head.x + p.x, y: head.y + p.y })) };
}
/** Two on top and one below, touching, as an older Zoom has them. order: who sits where. */
export const zoom = (order: (0 | 1 | 2)[] = [0, 1, 2]) => gallery([[0, 0], [640, 0], [320, 360]].map(([x, y], i) => ({ who: order[i], x, y, w: 640, h: 360 })));
/** With a gap between them. */
export const spaced = (back = "#1f1f1f") => gallery([[92, 48], [646, 48], [369, 366]].map(([x, y], i) => ({ who: [0, 1, 2][i] as 0 | 1 | 2, x, y, w: 542, h: 306 })), back);
/** Beside each other. */
export const inARow = (gap = 0) => { const w = Math.floor((1280 - 2 * gap) / 3), h = Math.round((w * 9) / 16); return gallery([0, 1, 2].map((i) => ({ who: [2, 1, 0][i] as 0 | 1 | 2, x: i * (w + gap), y: Math.round((720 - h) / 2), w, h }))); };
export async function raw(img: Buffer, width: number) {
  const { data, info } = await sharp(img).resize(width).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgb: new Uint8Array(data), w: info.width, h: info.height };
}
