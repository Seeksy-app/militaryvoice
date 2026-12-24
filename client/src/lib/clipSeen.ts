import type { Frame, FramedShape, Part } from "@shared/clipFraming";
import type { ClipView } from "@shared/clipView";
import type { Box } from "../../../agent/pairFrame";
import { BAND, SIZES, holds, panels } from "./clipAdjust";

/**
 * What a finished clip really shows (PM, 24 Dec: clip 757 opened on "Both people" while its video showed one at a time, so it couldn't
 * be fixed). Each part of the finished picture is looked for in the recording at the same moment. Only a part found at every look
 * counts. Anything else is null: we can't tell, and nobody is chosen for them.
 */
export type Shown = { view: ClipView; /** Which of the two, where it's one person. */ who?: 0 | 1; frames: Frame[] };

/** A picture as brightness, summed up so the average of any part of it takes four reads. */
export type Gray = { w: number; h: number; sum: Float64Array };
export function grayOf(rgba: ArrayLike<number>, w: number, h: number): Gray {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    row += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
  }
  return { w, h, sum };
}
function sumTo(g: Gray, x: number, y: number): number {
  const u = x < 0 ? 0 : x > g.w ? g.w : x, v = y < 0 ? 0 : y > g.h ? g.h : y, x0 = u >= g.w ? g.w - 1 : u | 0, y0 = v >= g.h ? g.h - 1 : v | 0, a = u - x0, b = v - y0, n = g.w + 1, i = y0 * n + x0;
  return (g.sum[i] * (1 - a) + g.sum[i + 1] * a) * (1 - b) + (g.sum[i + n] * (1 - a) + g.sum[i + n + 1] * a) * b;
}
/** A part of a picture as cols x rows averages. */
function cells(g: Gray, b: Box, cols: number, rows: number): Float64Array {
  const out = new Float64Array(cols * rows), n = cols + 1, at = new Float64Array(n * (rows + 1)), cw = b.w / cols, ch = b.h / rows, area = cw * ch;
  for (let r = 0; r <= rows; r++) for (let c = 0; c < n; c++) at[r * n + c] = sumTo(g, b.x + c * cw, b.y + r * ch);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const i = r * n + c; out[r * cols + c] = (at[i + n + 1] - at[i + n] - at[i + 1] + at[i]) / area; }
  return out;
}
const COLS = 12, rowsFor = (b: Box, cols: number) => Math.max(4, Math.min(24, Math.round((cols * b.h) / b.w)));
/** How far apart, on average. One cell can't count for much: the captions are only in the finished one. */
const gap = (a: Float64Array, b: Float64Array) => { let t = 0; for (let i = 0; i < a.length; i++) { const d = a[i] > b[i] ? a[i] - b[i] : b[i] - a[i]; t += d < 40 ? d : 40; } return t / a.length; };
/** The same picture: most of it as bright, and light where the other is light. The worst sixth is left out, for the captions. */
function alike(a: Float64Array, b: Float64Array, least: number): boolean {
  const near = Array.from(a, (v, i) => ({ d: Math.abs(v - b[i]), v, u: b[i] })).sort((p, q) => p.d - q.d), n = Math.ceil(near.length * 0.84), some = near.slice(0, n);
  if (near.filter((c) => c.d <= 14).length < near.length * least) return false;
  const ma = some.reduce((t, c) => t + c.v, 0) / n, mb = some.reduce((t, c) => t + c.u, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (const c of some) { ab += (c.v - ma) * (c.u - mb); aa += (c.v - ma) ** 2; bb += (c.u - mb) ** 2; }
  return ab / Math.sqrt(aa * bb || 1) >= 0.93;
}
/** Too plain to look for: it would be found anywhere. */
const plain = (a: Float64Array) => { const m = a.reduce((t, v) => t + v, 0) / a.length; return Math.sqrt(a.reduce((t, v) => t + (v - m) ** 2, 0) / a.length) < 8; };

/** Where a part of the finished picture comes from, inside one person's own picture, and how far off it is. near: where it was a moment ago. */
export function findIn(made: Gray, part: Box, rec: Gray, room: Box, near?: Box): { b: Box; d: number } | null {
  const shape = part.w / part.h, rows = rowsFor(part, COLS), want = cells(made, part, COLS, rows);
  if (plain(want)) return null;
  // A little past the edge: the edge we found and the one the clip maker found can be a pixel or two apart.
  const px = room.w * 0.02, py = room.h * 0.02, x0 = Math.max(0, room.x - px), y0 = Math.max(0, room.y - py), x1 = Math.min(rec.w, room.x + room.w + px), y1 = Math.min(rec.h, room.y + room.h + py);
  const most = Math.min(y1 - y0, (x1 - x0) / shape), inside = (b: Box) => b.h <= most + 0.01 && b.x >= x0 - 0.01 && b.y >= y0 - 0.01 && b.x + b.w <= x1 + 0.01 && b.y + b.h <= y1 + 0.01;
  const far = (b: Box) => gap(want, cells(rec, b, COLS, rows));
  const closer = (b: Box): { b: Box; d: number } => {
    let best = { b, d: far(b) };
    for (let by = 0.06; by > 0.004; by /= 2) for (let on = true, k = 0; on && k < 12; k++) {
      on = false;
      const { x, y, w, h } = best.b;
      for (const [dx, dy, z] of [[by, 0, 1], [-by, 0, 1], [0, by, 1], [0, -by, 1], [0, 0, 1 + by], [0, 0, 1 / (1 + by)]]) {
        const n = { w: w * z, h: h * z, x: x + dx * w + (w - w * z) / 2, y: y + dy * h + (h - h * z) / 2 };
        n.x = Math.min(x1 - n.w, Math.max(x0, n.x)); n.y = Math.min(y1 - n.h, Math.max(y0, n.y));
        if (!inside(n)) continue;
        const d = far(n);
        if (d < best.d - 0.01) { best = { b: n, d }; on = true; }
      }
    }
    return best;
  };
  const right = (t: { b: Box; d: number }) => (alike(want, cells(rec, t.b, COLS, rows), 0.8) ? t : null);
  if (near && inside(near)) { const t = right(closer(near)); if (t) return t; }
  const few = 5, fewRows = rowsFor(part, few), rough = cells(made, part, few, fewRows), top: { b: Box; d: number }[] = [];
  for (let h = most; h >= rec.h * 0.12; h *= 0.9) {
    const w = h * shape, sx = Math.max(1, w / 10), sy = Math.max(1, h / 10);
    for (let y = y0; y <= y1 - h + 0.01; y += sy) for (let x = x0; x <= x1 - w + 0.01; x += sx) {
      const b = { x, y, w, h }, d = gap(rough, cells(rec, b, few, fewRows));
      if (top.length < 10 || d < top[top.length - 1].d) { top.push({ b, d }); top.sort((p, q) => p.d - q.d); if (top.length > 10) top.pop(); }
    }
  }
  const best = top.map((t) => closer(t.b)).sort((p, q) => p.d - q.d)[0];
  return best ? right(best) : null;
}

export type Look = { made: Gray; rec: Gray };
const scaled = (b: Box, w: number, h: number): Box => ({ x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h });
const partsOf = (s: FramedShape, count: number, g: Gray) => { const [W, H] = SIZES[s]; return panels(s, count).map((p) => scaled(p, g.w / W, g.h / H)); };
/** What one shape's finished video shows, from looks spread over it. null: we can't tell. */
export function shownBy(looks: Look[], s: FramedShape, two: [Part, Part]): Shown | null {
  if (!looks.length) return null;
  const all = (count: number, rooms: Part[]): { frames: Frame[]; d: number } | null => {
    let was: Box[] = [], first: Box[] = [], d = 0;
    for (const { made, rec } of looks) {
      const now = partsOf(s, count, made).map((p, i) => findIn(made, p, rec, scaled(rooms[i], rec.w, rec.h), was[i]));
      if (now.some((t) => !t)) return null;
      was = now.map((t) => t!.b); d += now.reduce((t, x) => t + x!.d, 0) / count; if (!first.length) first = was;
    }
    return { d, frames: first.map((b) => ({ x: (b.x + b.w / 2) / looks[0].rec.w, y: (b.y + b.h / 2) / looks[0].rec.h, h: b.h / looks[0].rec.h })) };
  };
  const ways = [{ view: "both" as const, got: all(2, two) }, ...([0, 1] as const).map((who) => ({ view: "speaker" as const, who, got: all(1, [two[who]]) }))].filter((w) => w.got && (w.view === "both" || holds(two[w.who], w.got.frames[0]))).sort((a, b) => a.got!.d - b.got!.d);
  // Half a face on a dark wall can pass for the edge of somebody else's: what fits must fit clearly better than anything else does.
  if (!ways.length || (ways[1] && ways[0].got!.d > ways[1].got!.d * 0.6)) return null;
  const { got, ...said } = ways[0];
  return { ...said, frames: got!.frames };
}
/** Two pictures of a shape that look the same under the title. */
export function sameMade(a: Gray, b: Gray, s: FramedShape): boolean {
  const p = partsOf(s, 1, a)[0], q = partsOf(s, 1, b)[0], rows = rowsFor(p, COLS);
  return alike(cells(a, p, COLS, rows), cells(b, q, COLS, rows), 0.6);
}
