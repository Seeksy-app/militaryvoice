// Drawn people for the tests of who's on screen: a range of hair, skin, clothes and rooms, on the studio's own backgrounds.
// Nobody real, and no photo: this repository is public.
import sharp from "sharp";
import type { Box } from "../agent/pairFrame.js";

export type Drawn = { skin: string; hair: string; clothes: string; room: string; long?: boolean; covered?: boolean };
export const SKIN = { deep: "#3b2219", brown: "#6b4330", tan: "#a8744f", light: "#d9a583", pale: "#f0cdb8" };
export const HAIR = { black: "#0b0a0c", teal: "#0f3338", darkBrown: "#2a1b14", brown: "#6a4428", red: "#93401f", blond: "#c9a25e", grey: "#a5a5a8", white: "#e6e4e0" };
export const ROOM = { plain: "#8b8578", wall: "#cfc9bd", light: "#d8d3c8", blue: "#3c5a78", dim: "#2b2a30", veryDark: "#0c0c11" };
export const CLOTHES = { black: "#0a0a0c", navy: "#141a30", red: "#9c2029", white: "#eeeeea", green: "#3e5a3a" };

/** One person's picture, w by h. sway: how far they've moved. */
export function person(p: Drawn, w: number, h: number, sway = 0): Buffer {
  const cx = w / 2 + sway, r = h * 0.17, cy = h * 0.42;
  const hair = p.covered
    // A head covering: round the face and down over the shoulders.
    ? `<path d="M${cx - r * 1.7} ${h} L${cx - r * 1.45} ${cy} A${r * 1.45} ${r * 1.6} 0 0 1 ${cx + r * 1.45} ${cy} L${cx + r * 1.7} ${h} Z" fill="${p.hair}"/>`
    : p.long ? `<path d="M${cx - r * 1.7} ${cy + r * 2.1} L${cx - r * 1.35} ${cy} A${r * 1.35} ${r * 1.5} 0 0 1 ${cx + r * 1.35} ${cy} L${cx + r * 1.7} ${cy + r * 2.1} Z" fill="${p.hair}"/>`
      : `<ellipse cx="${cx}" cy="${cy - r * 0.25}" rx="${r * 1.12}" ry="${r * 1.35}" fill="${p.hair}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".10"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient></defs>
<rect width="100%" height="100%" fill="${p.room}"/><rect width="100%" height="100%" fill="url(#g)"/>
<rect x="${w * 0.07}" y="${h * 0.2}" width="${w * 0.16}" height="${h * 0.02}" fill="#7a5a35"/><rect x="${w * 0.1}" y="${h * 0.1}" width="${w * 0.03}" height="${h * 0.1}" fill="#b9a36a"/><rect x="${w * 0.78}" y="${h * 0.3}" width="${w * 0.14}" height="${h * 0.02}" fill="#7a5a35"/>
<path d="M${cx - w * 0.3} ${h} Q${cx - w * 0.26} ${h * 0.72} ${cx} ${h * 0.68} Q${cx + w * 0.26} ${h * 0.72} ${cx + w * 0.3} ${h} Z" fill="${p.clothes}"/>
${hair}<rect x="${cx - r * 0.4}" y="${cy + r * 0.8}" width="${r * 0.8}" height="${r * 0.9}" fill="${p.skin}"/><ellipse cx="${cx}" cy="${cy + r * 0.1}" rx="${r * 0.82}" ry="${r * 1.08}" fill="${p.skin}"/>
<ellipse cx="${cx - r * 0.32}" cy="${cy}" rx="${r * 0.13}" ry="${r * 0.07}" fill="#fff"/><ellipse cx="${cx + r * 0.32}" cy="${cy}" rx="${r * 0.13}" ry="${r * 0.07}" fill="#fff"/><circle cx="${cx - r * 0.32}" cy="${cy}" r="${r * 0.06}" fill="#1a1210"/><circle cx="${cx + r * 0.32}" cy="${cy}" r="${r * 0.06}" fill="#1a1210"/><ellipse cx="${cx}" cy="${cy + r * 0.62}" rx="${r * 0.3}" ry="${r * 0.08}" fill="#8c3b3b"/></svg>`;
  return Buffer.from(svg);
}
/** Two boxes side by side as our studio draws them, W by H with this gap. */
export function sideBySide(gap = 12, W = 1920, H = 1080, margin = 24): [Box, Box] {
  const w = Math.floor((W - 2 * margin - gap) / 2), h = Math.round((w * 9) / 16), y = Math.round((H - h) / 2);
  return [{ x: margin, y, w, h }, { x: margin + w + gap, y, w, h }];
}
/** The studio's picture: each person in their box on one flat colour, rough from being squeezed as a recording is. */
export async function studio(people: { p: Drawn; box: Box; sway?: number }[], back: string, W = 1920, H = 1080, quality = 75): Promise<Buffer> {
  return sharp({ create: { width: W, height: H, channels: 3, background: back } }).composite(people.map(({ p, box, sway }) => ({ input: person(p, box.w, box.h, sway), left: box.x, top: box.y }))).jpeg({ quality }).toBuffer();
}
/** As the finder is given it: 480 across, three bytes a pixel. */
export async function small(img: Buffer) {
  const { data, info } = await sharp(img).resize(480).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgb: new Uint8Array(data), w: info.width, h: info.height };
}
