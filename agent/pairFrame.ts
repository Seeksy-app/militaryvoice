// Two people in a clip, both whole (Andrew, 23 Dec 2026: a square clip cut off the top person's head). The two sat one above the
// other in the recording, which only side by side was looked for, so the crop followed one of them and started halfway down the
// other. Pure sums, so they can be tested without a video. The rule: a head that is in the recording is in the clip, clear of the band.
import { findTiles, type Tile } from "./layoutDetect.js";

export type Box = { x: number; y: number; w: number; h: number };
export type Pair = { from: "side" | "stacked"; first: Tile; second: Tile };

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

/** The same two tiles in the same places (a scene that didn't change between two frames). */
export function samePair(a: Pair | null, b: Pair | null, w: number): boolean {
  if (!a || !b || a.from !== b.from) return false;
  return (["first", "second"] as const).every((k) => (["x", "y", "w", "h"] as const).every((d) => Math.abs(a[k][d] - b[k][d]) <= w * 0.03));
}

/**
 * The person's picture inside their tile: without the thin line round whoever is talking, and without the plain bars either side
 * of a phone held upright. Bars are looked for above the name card, and only taken off when both sides have about the same.
 */
export function pictureIn(rgb: Uint8Array, w: number, tile: Tile): Box {
  const edge = Math.max(1, Math.ceil(tile.w * 0.012));
  const t = { x: tile.x + edge, y: tile.y + edge, w: tile.w - 2 * edge, h: tile.h - 2 * edge };
  const y1 = t.y + Math.round(t.h * 0.7);
  const plain = (x: number) => {
    for (let c = 0; c < 3; c++) {
      let lo = 255, hi = 0;
      for (let y = t.y; y < y1; y++) { const v = rgb[(y * w + x) * 3 + c]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo > 16 || hi > 70) return false;
    }
    return true;
  };
  let l = 0, r = 0;
  while (l < t.w / 2 && plain(t.x + l)) l++;
  while (r < t.w / 2 && plain(t.x + t.w - 1 - r)) r++;
  const bars = l >= t.w * 0.06 && r >= t.w * 0.06 && Math.abs(l - r) <= t.w * 0.06 && t.w - l - r >= t.w * 0.2;
  return bars ? { x: t.x + l + 1, y: t.y, w: t.w - l - r - 2, h: t.h } : t;
}

/** Which of the two a spot is in: the one it's inside, else the nearer. */
export function whichOf(tiles: [Box, Box], spot: Box): 0 | 1 {
  const cx = spot.x + spot.w / 2, cy = spot.y + spot.h / 2;
  const off = (b: Box) => Math.max(b.x - cx, 0, cx - b.x - b.w) + Math.max(b.y - cy, 0, cy - b.y - b.h);
  return off(tiles[1]) < off(tiles[0]) ? 1 : 0;
}

/**
 * Each person in their own tall half of a square, under a title band `band` tall. The half is cut from their picture at its full
 * height, centred on their head. An upright phone picture is narrower than its half: it keeps its width, and the height that has
 * to go comes off below their head. Null when we can't tell where somebody's head is and the cut could take it: the caller then
 * shows both tiles whole. Never past the picture's own edge, so nothing else can show.
 */
export function squareHalves(pics: [Box, Box], size: number, band: number, heads: [Box | null, Box | null] = [null, null], gap = 8): { crop: Box; to: Box }[] | null {
  const h = size - band, w = (size - gap) / 2;
  const out = pics.map((p, i) => {
    const head = heads[i];
    let cw = (p.h * w) / h, ch = p.h, cy = p.y;
    if (cw > p.w) {
      cw = p.w; ch = (p.w * h) / w;
      if (head) cy = Math.min(p.y + p.h - ch, Math.max(p.y, head.y - ch * 0.12));
    } else if (!head && cw < p.w * 0.6) return null;
    const mid = head ? head.x + head.w / 2 : p.x + p.w / 2;
    return { crop: { x: Math.min(p.x + p.w - cw, Math.max(p.x, mid - cw / 2)), y: cy, w: cw, h: ch }, to: { x: i * (w + gap), y: band, w, h } };
  });
  return out.every(Boolean) ? (out as { crop: Box; to: Box }[]) : null;
}

/** Where a box in the recording (a face) lands in the clip. */
export function lands(face: Box, r: { crop: Box; to: Box }): Box {
  const sx = r.to.w / r.crop.w, sy = r.to.h / r.crop.h;
  return { x: r.to.x + (face.x - r.crop.x) * sx, y: r.to.y + (face.y - r.crop.y) * sy, w: face.w * sx, h: face.h * sy };
}
