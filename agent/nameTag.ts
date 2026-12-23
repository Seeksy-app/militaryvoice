// A name tag drawn on the recording (the studio's own, or another recorder's) is all in a thumbnail or not in it at all: a cut
// through one leaves half a word in the corner (PM, 23 Dec 2026). Pure sums, so they can be tested without a video.
type Box = { x: number; y: number; w: number; h: number };
export type Grey = { data: Uint8Array; w: number; h: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
const right = (b: Box) => b.x + b.w, low = (b: Box) => b.y + b.h;

/**
 * The tag's own edges, from a rough box round it: lettering and a card's outline are sharp, and stay on the same spot while the
 * person behind them moves. frames: the picture that's drawn, then others of the same view. Never less than the rough box: white
 * words on a white shirt have no edges, and a bit too much only costs a few pixels of the picture, where too little leaves a scrap.
 */
export function tightTag(rough: Box, frames: Grey[], room: Box): Box {
  const [f, ...others] = frames, most = Math.max(rough.h * 0.7, 8), side = most * 2;
  // Not the edge of their own picture: that's sharp and still too.
  const own = Math.max(4, Math.round(room.w * 0.008)); room = { x: room.x + own, y: room.y + own, w: room.w - 2 * own, h: room.h - 2 * own };
  const x0 = Math.floor(clamp(rough.x - side, Math.max(1, room.x), right(room))), y0 = Math.floor(clamp(rough.y - most, Math.max(1, room.y), low(room)));
  const x1 = Math.ceil(clamp(right(rough) + side, x0, Math.min(f.w - 1, right(room)))), y1 = Math.ceil(clamp(low(rough) + most, y0, Math.min(f.h - 1, low(room)))), w = x1 - x0, h = y1 - y0;
  if (w < 6 || h < 6) return rough;
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y + y0) * f.w + x + x0, v = f.data[i];
    if (Math.max(Math.abs(v - f.data[i - 1]), Math.abs(v - f.data[i + 1]), Math.abs(v - f.data[i - f.w])) < 26) continue;
    if (others.filter((o) => Math.abs(o.data[i] - v) < 26).length >= others.length * 0.75) ink[y * w + x] = 1;
  }
  const any = (ax: number, ay: number, bx: number, by: number) => {
    let n = 0;
    for (let y = Math.max(0, ay); y < Math.min(h, by); y++) for (let x = Math.max(0, ax); x < Math.min(w, bx); x++) n += ink[y * w + x];
    return n;
  };
  // Out from the middle of it, over the gap between two words or two lines, until there's nothing more.
  const c = { l: Math.round(rough.x - x0 + rough.w * 0.25), t: Math.round(rough.y - y0 + rough.h * 0.25), r: Math.round(rough.x - x0 + rough.w * 0.75), b: Math.round(rough.y - y0 + rough.h * 0.75) };
  const gap = Math.max(3, Math.round(rough.h * 0.35));
  for (let more = true; more; ) {
    more = false;
    for (let g = 1; g <= gap; g++) {
      if (c.l - g >= 0 && any(c.l - g, c.t, c.l - g + 1, c.b) >= 2) { c.l -= g; more = true; }
      if (c.r + g <= w && any(c.r + g - 1, c.t, c.r + g, c.b) >= 2) { c.r += g; more = true; }
      if (c.t - g >= 0 && any(c.l, c.t - g, c.r, c.t - g + 1) >= 3) { c.t -= g; more = true; }
      if (c.b + g <= h && any(c.l, c.b + g - 1, c.r, c.b + g) >= 3) { c.b += g; more = true; }
    }
  }
  const l = Math.min(x0 + c.l, rough.x), t = Math.min(y0 + c.t, rough.y);
  return { x: l, y: t, w: Math.max(x0 + c.r, right(rough)) - l, h: Math.max(y0 + c.b, low(rough)) - t };
}

/** Whether a cut goes through the tag: some of it in, some of it out. */
export const cutsTag = (cut: Box, tag: Box) => cut.x < right(tag) && right(cut) > tag.x && cut.y < low(tag) && low(cut) > tag.y && !(cut.x <= tag.x && right(cut) >= right(tag) && cut.y <= tag.y && low(cut) >= low(tag));

/**
 * The nearest cut of the same proportion with the whole head in it (need) and the tag all out or all in: above it for choice, else
 * past its side, else with all of it showing. A little closer or further out when moving isn't enough. null: no such cut.
 */
export function clearOfTag(cut: Box, need: Box, tag: Box, room: Box): Box | null {
  if (!cutsTag(cut, tag)) return cut;
  const pad = Math.max(2, room.h * 0.008), ways: ((w: number, h: number) => [number, number, number, number, number])[] = [
    // The least and most x and y may be, and what this way costs next to a move of that share of the cut.
    (_w, h) => [-1e9, 1e9, -1e9, tag.y - pad - h, 0],
    (_w, _h) => [-1e9, 1e9, low(tag) + pad, 1e9, 0],
    (_w, _h) => [right(tag) + pad, 1e9, -1e9, 1e9, 0.06],
    (w, _h) => [-1e9, tag.x - pad - w, -1e9, 1e9, 0.06],
    (w, h) => [right(tag) + pad - w, tag.x - Math.min(pad, tag.x - room.x), Math.min(low(tag) + pad, low(room)) - h, tag.y - pad, 0.1],
  ];
  let best: Box | null = null, least = Infinity;
  for (let k = 0.6; k <= 1.8; k += 0.02) {
    const w = cut.w * k, h = cut.h * k;
    if (w > room.w + 0.5 || h > room.h + 0.5 || w < need.w - 0.5 || h < need.h - 0.5) continue;
    // Its head stays where it was in the picture, as far as it can.
    const nx = need.x + need.w / 2, ny = need.y + need.h / 2, wantX = nx - (nx - cut.x) * k, wantY = ny - (ny - cut.y) * k;
    for (const way of ways) {
      const [a, b, c, d, cost] = way(w, h), xl = Math.max(a, room.x, right(need) - w), xh = Math.min(b, room.x + room.w - w, need.x), yl = Math.max(c, room.y, low(need) - h), yh = Math.min(d, room.y + room.h - h, need.y);
      if (xl > xh + 0.5 || yl > yh + 0.5) continue;
      const x = clamp(wantX, xl, xh), y = clamp(wantY, yl, yh), total = cost + Math.hypot((x - wantX) / w, (y - wantY) / h) + Math.abs(Math.log(k)) * 0.9;
      if (total < least) { least = total; best = { x, y, w, h }; }
    }
  }
  return best;
}
