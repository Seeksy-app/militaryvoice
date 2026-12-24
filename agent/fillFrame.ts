// Fill the frame (Andrew via PM, 24 Dec 2026): a person's picture always fills its part of a clip, no bars, and nobody is ever
// stretched. Moved past the picture's edge on any side ("adjust the image in all four directions, without it zooming"), or zoomed out
// past its sides (a guest on an upright phone), what's behind them goes on: the thin strip at the picture's own edge, turned round and
// blurred together with the picture, so a wall or a shelf carries on where it meets it. A blurred copy of the whole picture put a dark
// piece of the person beside a plain wall. Every frame of the video is filled from itself, so nothing jumps. Pure sums: the clip maker
// and the Edit clip page both draw from these, so they match.
import { PAST, type Box } from "./pairFrame.js";

/** The strip carried outward, as a share of the picture that shows. Thin, so it's wall and not a shoulder. */
const STRIP = 0.06;
/** How much smaller the blurred part is made, and the blur on that small copy: a box this far each way, twice. */
export const SMALL = 16, RADIUS = 2, PASSES = 2;
const even = (n: number) => Math.round(n / 2) * 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));

/** One way across the small copy: what's filled before the picture, the picture, what's filled after, and how thick the strip is. */
export type Way = { before: number; mid: number; after: number; strip: number };
/** Everything is in the part's own pixels (0,0 is its top left), except `from`, which is in the source's. */
export type Fill = {
  /** The real picture, one scale both ways. */
  sharp: { from: Box; to: Box };
  /** Only when the picture doesn't reach: the small copy, x across and y down. Filled across first, then down from that, so a corner has both. */
  back: { w: number; h: number; x: Way; y: Way } | null;
  /** How far in from each of the picture's edges it fades into what's behind. 0 where it reaches the part's own edge. */
  feather: { left: number; top: number; right: number; bottom: number };
};

/**
 * What a podcaster may set: the part's shape, never so far out that both ways would need filling just from zoom, and at most PAST of it
 * beyond the picture. past false: inside the picture, as before. The page uses it while they drag; the clip maker again, so an odd one is safe.
 */
export function fitCrop(crop: Box, picture: Box, to: { w: number; h: number }, past = false): Box {
  const shape = to.w / to.h, most = Math.max(picture.w, picture.h * shape), w = Math.min(Math.max(crop.w, 2), most), h = w / shape;
  const cx = crop.x + crop.w / 2, cy = crop.y + crop.h / 2;
  const at = (c: number, size: number, a: number, whole: number) => { const more = past ? size * PAST : 0; return size <= whole ? clamp(c - size / 2, a - more, a + whole - size + more) : clamp(c - size / 2, a + whole - size, a); };
  return { x: at(cx, w, picture.x, picture.w), y: at(cy, h, picture.y, picture.h), w, h };
}

/**
 * What to draw for one person: crop is what shows, picture is theirs without any black round it, to is the part's size. foot: a name
 * label along the picture's bottom (source pixels). Moved up past the bottom, the picture stops above it: half a label looks like a mistake.
 */
export function layersFor(set: Box, picture: Box, to: { w: number; h: number }, past = false, foot = 0): Fill {
  const crop = fitCrop(set, picture, to, past), k = to.w / crop.w, W = even(to.w), H = even(to.h);
  const x0 = Math.max(crop.x, picture.x), y0 = Math.max(crop.y, picture.y), x1 = Math.min(crop.x + crop.w, picture.x + picture.w), end = picture.y + picture.h, y1 = Math.min(crop.y + crop.h, end - ((crop.y + crop.h - end) * k >= 4 ? foot : 0));
  const fw = even(x1 - x0), fh = even(y1 - y0);
  // Rounded, but never a pixel past the picture: there may be nothing there.
  const from = { x: Math.max(Math.ceil(picture.x), Math.min(Math.round(x0), Math.floor(picture.x + picture.w - fw))), y: Math.max(Math.ceil(picture.y), Math.min(Math.round(y0), Math.floor(picture.y + picture.h - fh))), w: fw, h: fh };
  // Less than a few pixels short isn't a gap: the picture goes to the edge.
  const gap = (n: number) => (n * k < 4 ? 0 : even(n * k));
  const left = gap(x0 - crop.x), right = gap(crop.x + crop.w - x1), top = gap(y0 - crop.y), bottom = gap(crop.y + crop.h - y1), w = W - left - right, h = H - top - bottom;
  const sharp = { from, to: { x: left, y: top, w, h } };
  if (!left && !right && !top && !bottom) return { sharp, back: null, feather: { left: 0, top: 0, right: 0, bottom: 0 } };
  const sm = (n: number) => (n ? Math.max(2, Math.round(n / SMALL)) : 0), way = (before: number, mid: number, after: number): Way => ({ before: sm(before), mid: sm(mid), after: sm(after), strip: Math.max(1, Math.round(sm(mid) * STRIP)) });
  const x = way(left, w, right), y = way(top, h, bottom), soft = (gapped: number, mid: number) => (gapped ? Math.round(Math.min(Math.max(24, gapped), 260, mid * 0.2)) : 0);
  return { sharp, back: { w: x.before + x.mid + x.after, h: y.before + y.mid + y.after, x, y }, feather: { left: soft(left, w), top: soft(top, h), right: soft(right, w), bottom: soft(bottom, h) } };
}

/** Does this cut reach past the picture? Less than half a pixel is only rounding. */
export const outside = (c: Box, p: Box): boolean => c.x < p.x - 0.5 || c.y < p.y - 0.5 || c.x + c.w > p.x + p.w + 0.5 || c.y + c.h > p.y + p.h + 0.5;
/** The gray picture for fillFilter's mask, one byte a pixel, the size of sharp.to. */
export function maskOf(f: Fill): Uint8Array {
  const { w, h } = f.sharp.to, m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = Math.round(featherAt(f, x, y) * 255);
  return m;
}

/** How much of the real picture shows at a pixel of it, 0 to 1. Eased at both ends, so there is no place where it starts or stops. */
export function featherAt(f: Fill, x: number, y: number): number {
  const { w, h } = f.sharp.to, one = (d: number, n: number) => { const t = n ? Math.min(1, (d + 0.5) / n) : 1; return t * t * (3 - 2 * t); };
  return Math.min(one(x, f.feather.left), one(w - 1 - x, f.feather.right)) * Math.min(one(y, f.feather.top), one(h - 1 - y, f.feather.bottom));
}

/**
 * The page's blur, on the small copy (canvas ImageData, 4 bytes a pixel, solid): the same box the clip maker's ffmpeg uses, so both
 * come out alike. Past an edge, the picture is turned round, as ffmpeg does.
 */
export function blurSmall(px: Uint8ClampedArray, w: number, h: number, radius = RADIUS, passes = PASSES): void {
  const line = (n: number, at: (i: number) => number) => {
    const r = Math.min(radius, (n - 1) >> 1);
    if (r < 1) return;
    let v = Array.from({ length: n }, (_, i) => px[at(i)]);
    for (let p = 0; p < passes; p++) { const s = v; v = s.map((_, i) => { let t = 0; for (let d = -r; d <= r; d++) { const j = i + d; t += s[j < 0 ? -j : j >= n ? 2 * n - 1 - j : j]; } return t / (2 * r + 1); }); }
    v.forEach((x, i) => { px[at(i)] = x; });
  };
  for (let c = 0; c < 3; c++) { for (let y = 0; y < h; y++) line(w, (x) => (y * w + x) * 4 + c); for (let x = 0; x < w; x++) line(h, (y) => (y * w + x) * 4 + c); }
}

/** The pieces of the small copy in the order they're drawn, for a canvas: take `from` out of what's there so far (the picture first, at x.before, y.before), turn it round, and draw it at `to`. */
export function stripsOf(b: NonNullable<Fill["back"]>): { from: Box; to: Box; flip: "x" | "y" }[] {
  const { x, y } = b, row = { y: y.before, h: y.mid }, col = { x: 0, w: b.w }, out: { from: Box; to: Box; flip: "x" | "y" }[] = [];
  if (x.before) out.push({ from: { x: x.before, w: x.strip, ...row }, to: { x: 0, w: x.before, ...row }, flip: "x" });
  if (x.after) out.push({ from: { x: x.before + x.mid - x.strip, w: x.strip, ...row }, to: { x: x.before + x.mid, w: x.after, ...row }, flip: "x" });
  if (y.before) out.push({ from: { ...col, y: y.before, h: y.strip }, to: { ...col, y: 0, h: y.before }, flip: "y" });
  if (y.after) out.push({ from: { ...col, y: y.before + y.mid - y.strip, h: y.strip }, to: { ...col, y: y.before + y.mid, h: y.after }, flip: "y" });
  return out;
}

/**
 * The same for ffmpeg: from one stream to one of the part's size. mask is the label of a gray picture the size of sharp.to
 * (featherAt times 255), needed only when there is something behind. n keeps the labels of several parts apart.
 */
export function fillFilter(input: string, f: Fill, to: { w: number; h: number }, mask: string, out: string, n: number | string, fine = ""): string[] {
  const { from, to: t } = f.sharp, W = even(to.w), H = even(to.h), crop = `${input}crop=${from.w}:${from.h}:${from.x}:${from.y}`;
  if (!f.back) return [`${crop},scale=${W}:${H}${fine},setsar=1${out}`];
  const { back } = f, L = (k: string) => `[f${k}${n}]`;
  /** One way: the picture between its two strips. Nothing to fill that way: passed on. */
  const grow = (inn: string, o: string, across: boolean): string[] => {
    const v = across ? back.x : back.y, other = across ? back.y.mid : back.w, d = across ? "x" : "y", parts = [["b", v.before], ["m", v.mid], ["a", v.after]].filter(([, s]) => s) as [string, number][];
    if (parts.length < 2) return [`${inn}null${o}`];
    const l = (k: string) => L(d + k);
    return [
      `${inn}split=${parts.length}${parts.map(([k]) => l(k)).join("")}`,
      ...parts.map(([k, size]) => {
        if (k === "m") return `${l("m")}null${l("m1")}`;
        const at = k === "b" ? 0 : v.mid - v.strip;
        return `${l(k)}crop=${across ? `${v.strip}:${other}:${at}:0,hflip` : `${other}:${v.strip}:0:${at},vflip`},scale=${across ? `${size}:${other}` : `${other}:${size}`}:flags=bilinear,setsar=1${l(`${k}1`)}`;
      }),
      `${parts.map(([k]) => l(`${k}1`)).join("")}${across ? "hstack" : "vstack"}=inputs=${parts.length}${o}`,
    ];
  };
  return [
    `${crop},split=2${L("s")}${L("t")}`,
    `${L("t")}scale=${back.x.mid}:${back.y.mid}:flags=area,format=gbrp,setsar=1${L("c")}`,
    ...grow(L("c"), L("r"), true), ...grow(L("r"), L("w"), false),
    `${L("w")}boxblur=${RADIUS}:${PASSES},scale=${W}:${H}:flags=bilinear,format=yuv420p,setsar=1${L("k")}`,
    `${L("s")}scale=${t.w}:${t.h}${fine},setsar=1,format=yuva420p${L("p")}`, `${mask}format=gray${L("g")}`, `${L("p")}${L("g")}alphamerge${L("q")}`,
    `${L("k")}${L("q")}overlay=${t.x}:${t.y}${out}`,
  ];
}

/**
 * A name label in a bottom corner of somebody's picture (video calls put one there): a flat box with writing in it, standing out from
 * what's above. rgb: the frame, 3 bytes a pixel, w across; pic: their picture in it. Not sure: null, and nothing is left out.
 */
export function labelIn(rgb: Uint8Array | Uint8ClampedArray, w: number, pic: Box, step: 3 | 4 = 3): Box | null {
  const X = Math.round(pic.x), Y = Math.round(pic.y), W = Math.floor(pic.w), H = Math.floor(pic.h);
  if (W < 120 || H < 80) return null;
  const px = (x: number, y: number) => { const i = ((Y + y) * w + X + x) * step; return [rgb[i], rgb[i + 1], rgb[i + 2]]; };
  const apart = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
  const low = Math.floor(H * 0.8), insets = [0, 2, Math.round(W * 0.012), Math.round(W * 0.025)];
  for (const right of [false, true]) for (const inset of insets) {
    const at = (x: number, y: number) => px(right ? W - 1 - inset - x : inset + x, y);
    for (let y = low; y < H - Math.max(5, H * 0.015); y++) {
      // Its top is one straight flat line from the side, with something else just above all along it.
      const flat = at(1, y), like = (x: number, r: number) => apart(at(x, r), flat);
      if (like(1, y - 2) < 22 && like(3, y - 2) < 22) continue;
      let across = 0, above = 0; for (const r of [y, y + 1, y + 2]) { let n = 0; while (n < W * 0.7 && like(n, r) < 30) n++; across = Math.max(across, n); }
      if (across < W * 0.08 || across >= W * 0.7) continue;
      for (let x = 0; x < across; x++) if (like(x, y - 2) >= 22) above++;
      if (above < across * 0.85) continue;
      // Down from there: a flat box with writing in it, to its own bottom or the picture's.
      let h = 0, ink = 0, box = 0;
      for (; y + h < H; h++) { let i = 0, b = 0; for (let x = 0; x < across; x++) { const d = like(x, y + h); if (d > 90) i++; else if (d < 40) b++; } if (b < across * 0.3) break; ink += i; box += b; }
      if (h < Math.max(5, H * 0.015) || y + h < H * 0.93 || ink < across * h * 0.05 || ink > across * h * 0.5 || box < across * h * 0.4) continue;
      return { x: X + (right ? W - inset - across : inset), y: Y + y, w: across, h };
    }
  }
  return null;
}
/** What to save as foot, as a share of the source's height: from the label's top to the picture's bottom. 0: none, or it's not in what shows (with some room: its end is hard to see on a dark shirt). */
export const footOf = (label: Box | null, crop: Box, picture: Box, srcH: number): number => (label && label.x - picture.w * 0.08 < crop.x + crop.w && label.x + label.w + picture.w * 0.08 > crop.x ? (picture.y + picture.h - label.y + 2) / srcH : 0);
