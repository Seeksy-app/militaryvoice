// Two people in a square clip, both whole (Andrew, 23 Dec 2026: a square clip's title band covered the top person's head).
// Pure sums, so they can be tested without a video. The rule: the band has its own strip at the top and the people start
// under it, with the full height of each person's picture kept. So a head that is in the recording is in the clip.
import { findTiles, type Tile } from "./layoutDetect.js";

export type Pair = { from: "side" | "stacked"; first: Tile; second: Tile };
type Box = { x: number; y: number; w: number; h: number };

/** Two framed tiles on a flat background, beside each other or one above the other. first: the left or top one. */
export function findPair(rgb: Uint8Array, w: number, h: number): Pair | null {
  const side = findTiles(rgb, w, h);
  if (side.ok) return { from: "side", first: side.left, second: side.right };
  // Turned on its side, a stack is two tiles beside each other.
  const t = new Uint8Array(rgb.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) t[(x * h + y) * 3 + c] = rgb[(y * w + x) * 3 + c];
  const up = findTiles(t, h, w);
  if (!up.ok) return null;
  const back = (b: Tile): Tile => ({ x: b.y, y: b.x, w: b.h, h: b.w });
  return { from: "stacked", first: back(up.left), second: back(up.right) };
}

/**
 * Where each person goes in a square `size` across, under a title band `band` tall. Each half is cut from the person's own
 * tile at its full height; `at` is where they sit across their tile (0 to 1, the middle when it isn't known). Never past
 * the tile's edge, so the other person or the background can't show.
 */
export function squareHalves(p: Pair, size: number, band: number, at: [number, number] = [0.5, 0.5], gap = Math.round(size * 0.008)): { crop: Box; to: Box }[] {
  const h = size - band, w = (size - gap) / 2;
  return [p.first, p.second].map((t, i) => {
    let cw = (t.h * w) / h, ch = t.h, cy = t.y;
    // A tile narrower than its half: its full width, and the height comes off the bottom, never off the head.
    if (cw > t.w) { cw = t.w; ch = (t.w * h) / w; cy = t.y; }
    const cx = Math.min(t.x + t.w - cw, Math.max(t.x, t.x + at[i] * t.w - cw / 2));
    return { crop: { x: cx, y: cy, w: cw, h: ch }, to: { x: i * (w + gap), y: band, w, h } };
  });
}

/** Where a box in the recording (a face) lands in the clip. */
export function lands(face: Box, r: { crop: Box; to: Box }): Box {
  const sx = r.to.w / r.crop.w, sy = r.to.h / r.crop.h;
  return { x: r.to.x + (face.x - r.crop.x) * sx, y: r.to.y + (face.y - r.crop.y) * sy, w: face.w * sx, h: face.h * sy };
}
