// Fill the frame (Andrew via PM, 24 Dec 2026): a person's picture always fills its part of a clip, no bars, and nobody is ever
// stretched. Zoomed out past the picture's sides (a guest on an upright phone), what's behind them goes on: the thin strip at the
// picture's own edge, turned round and blurred together with the picture, so a wall or a shelf carries on where it meets it. A
// blurred copy of the whole picture put a dark piece of the person beside a plain wall. Pure sums: the clip maker and the Edit clip
// page both draw from these, so they match.
import type { Box } from "./pairFrame.js";

/** The strip carried outward, as a share of the picture that shows. Thin, so it's wall and not a shoulder. */
const STRIP = 0.06;
/** How much smaller the blurred part is made, and the blur on that small copy: a box this far each way, twice. */
export const SMALL = 16, RADIUS = 2, PASSES = 2;
const even = (n: number) => Math.round(n / 2) * 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));

/** Everything is in the part's own pixels (0,0 is its top left), except `from`, which is in the source's. */
export type Fill = {
  /** The real picture, one scale both ways. */
  sharp: { from: Box; to: Box };
  /** Only when the picture doesn't reach. side: across (left and right are filled) or down (top and bottom). before and after: how far. */
  back: { side: "x" | "y"; before: number; after: number; small: { w: number; h: number; before: number; mid: number; after: number; strip: number } } | null;
  /** How far in from each of the picture's edges it fades into what's behind. 0 where it reaches the part's own edge. */
  feather: { left: number; top: number; right: number; bottom: number };
};

/**
 * What a podcaster may set: the part's shape, never so far out that both ways would need filling, all of the picture showing the way
 * that does, and inside the picture the other way. The page uses it while they drag; the clip maker again, so an odd one is safe.
 */
export function fitCrop(crop: Box, picture: Box, to: { w: number; h: number }): Box {
  const shape = to.w / to.h, most = Math.max(picture.w, picture.h * shape), w = Math.min(Math.max(crop.w, 2), most), h = w / shape;
  const cx = crop.x + crop.w / 2, cy = crop.y + crop.h / 2;
  const at = (c: number, size: number, a: number, whole: number) => (size <= whole ? clamp(c - size / 2, a, a + whole - size) : clamp(c - size / 2, a + whole - size, a));
  return { x: at(cx, w, picture.x, picture.w), y: at(cy, h, picture.y, picture.h), w, h };
}

/** What to draw for one person: crop is what shows, picture is theirs without any black round it, to is the part's size. */
export function layersFor(set: Box, picture: Box, to: { w: number; h: number }): Fill {
  const crop = fitCrop(set, picture, to), k = to.w / crop.w, W = even(to.w), H = even(to.h), none = { left: 0, top: 0, right: 0, bottom: 0 };
  const x0 = Math.max(crop.x, picture.x), y0 = Math.max(crop.y, picture.y), x1 = Math.min(crop.x + crop.w, picture.x + picture.w), y1 = Math.min(crop.y + crop.h, picture.y + picture.h);
  const from = { x: Math.round(x0), y: Math.round(y0), w: even(x1 - x0), h: even(y1 - y0) };
  // Less than a few pixels short isn't a gap: the picture goes to the edge.
  const gap = (n: number) => (n * k < 4 ? 0 : even(n * k));
  const side = crop.w > picture.w ? "x" : "y", before = side === "x" ? gap(x0 - crop.x) : gap(y0 - crop.y), after = side === "x" ? gap(crop.x + crop.w - x1) : gap(crop.y + crop.h - y1);
  if (!before && !after) return { sharp: { from, to: { x: 0, y: 0, w: W, h: H } }, back: null, feather: none };
  const mid = (side === "x" ? W : H) - before - after, sm = (n: number) => (n ? Math.max(2, Math.round(n / SMALL)) : 0), b = sm(before), m = sm(mid), a = sm(after);
  const soft = Math.min(48, Math.round(mid * 0.06)), f = (n: number) => (n ? soft : 0);
  return {
    sharp: { from, to: side === "x" ? { x: before, y: 0, w: mid, h: H } : { x: 0, y: before, w: W, h: mid } },
    back: { side, before, after, small: { w: side === "x" ? b + m + a : sm(W), h: side === "x" ? sm(H) : b + m + a, before: b, mid: m, after: a, strip: Math.max(1, Math.round(m * STRIP)) } },
    feather: side === "x" ? { left: f(before), top: 0, right: f(after), bottom: 0 } : { left: 0, top: f(before), right: 0, bottom: f(after) },
  };
}

/** How much of the real picture shows at a pixel of it, 0 to 1. */
export function featherAt(f: Fill, x: number, y: number): number {
  const { w, h } = f.sharp.to, one = (d: number, n: number) => (n ? Math.min(1, (d + 0.5) / n) : 1);
  return Math.min(one(x, f.feather.left), one(w - 1 - x, f.feather.right), one(y, f.feather.top), one(h - 1 - y, f.feather.bottom));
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

/**
 * The same for ffmpeg: from one stream to one of the part's size. mask is the label of a gray picture the size of sharp.to
 * (featherAt times 255), needed only when there is something behind. n keeps the labels of several parts apart.
 */
export function fillFilter(input: string, f: Fill, to: { w: number; h: number }, mask: string, out: string, n: number | string, fine = ""): string[] {
  const { from, to: t } = f.sharp, W = even(to.w), H = even(to.h), crop = `${input}crop=${from.w}:${from.h}:${from.x}:${from.y}`;
  if (!f.back) return [`${crop},scale=${W}:${H}${fine},setsar=1${out}`];
  const { side, small: s } = f.back, x = side === "x", L = (k: string) => `[f${k}${n}]`, parts = [["b", s.before], ["m", s.mid], ["a", s.after]].filter(([, v]) => v) as [string, number][];
  const strip = (k: string, size: number) => {
    if (k === "m") return `${L("m")}null${L("m1")}`;
    const at = k === "b" ? 0 : s.mid - s.strip;
    return `${L(k)}crop=${x ? `${s.strip}:${s.h}:${at}:0,hflip` : `${s.w}:${s.strip}:0:${at},vflip`},scale=${x ? `${size}:${s.h}` : `${s.w}:${size}`}:flags=bilinear${L(`${k}1`)}`;
  };
  return [
    `${crop},split=2${L("s")}${L("t")}`,
    `${L("t")}scale=${x ? `${s.mid}:${s.h}` : `${s.w}:${s.mid}`}:flags=area,format=gbrp,setsar=1,split=${parts.length}${parts.map(([k]) => L(k)).join("")}`,
    ...parts.map(([k, v]) => strip(k, v)),
    `${parts.map(([k]) => L(`${k}1`)).join("")}${x ? "hstack" : "vstack"}=inputs=${parts.length},boxblur=${RADIUS}:${PASSES},scale=${W}:${H}:flags=bilinear,format=yuv420p,setsar=1${L("k")}`,
    `${L("s")}scale=${t.w}:${t.h}${fine},setsar=1,format=yuva420p${L("p")}`, `${mask}format=gray${L("g")}`, `${L("p")}${L("g")}alphamerge${L("q")}`,
    `${L("k")}${L("q")}overlay=${t.x}:${t.y}${out}`,
  ];
}
