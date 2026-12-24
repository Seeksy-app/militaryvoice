// Clips with three people (Andrew, 24 Dec 2026): finding each person's own picture, and where each goes in a vertical or a square.
// A video call's gallery of three (two on top, one below, plain black either side of that one) used to be cut into a top half and a
// bottom half. Pure sums, like pairFrame.ts, so the page can use them too. Not sure of three: null, and the clip is made as before.
import type { Tile } from "./layoutDetect.js";
import { panFor, setCrop, setHalves, MATCH_UP, type Box, type FrameSet, type Half, type Head } from "./pairFrame.js";

/** rows: two on top and one below (first, second, then the one below). row: beside each other, left to right. */
export type Three = { from: "rows" | "row"; people: [Tile, Tile, Tile] };

const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];

/**
 * Three framed pictures of one size, from one RGB frame (3 bytes a pixel). What says it's three people is the arithmetic: one
 * plain colour round them, the picture below exactly as wide and as tall as each of the two on top, in the middle under them, and
 * a line between the top two. A shared screen, a web page or a room of people doesn't come out like that.
 */
export function findThree(rgb: Uint8Array, w: number, h: number): Three | null {
  return onRows(rgb, w, h) ?? inRow(rgb, w, h);
}

/** The colour behind: the same in these patches, and plain. Null when it isn't. */
function behind(rgb: Uint8Array, w: number, patches: Box[]): ((x: number, y: number) => boolean) | null {
  const of = (b: Box) => {
    const c: number[][] = [[], [], []];
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) for (let k = 0; k < 3; k++) c[k].push(rgb[(y * w + x) * 3 + k]);
    const m = c.map(median);
    let off = 0;
    for (let i = 0; i < c[0].length; i++) if (c.some((v, k) => Math.abs(rgbAt(b, i, k) - m[k]) > 14)) off++;
    return { m, plain: off / c[0].length <= 0.03 };
    function rgbAt(p: Box, i: number, k: number) { return rgb[((p.y + Math.floor(i / p.w)) * w + p.x + (i % p.w)) * 3 + k]; }
  };
  const all = patches.map(of);
  if (all.some((p) => !p.plain || p.m.some((v, k) => Math.abs(v - all[0].m[k]) > 12))) return null;
  const bg = all[0].m;
  return (x, y) => { const i = (y * w + x) * 3; return bg.some((v, k) => Math.abs(rgb[i + k] - v) > 20); };
}
/** First and last place along a line that has picture in it (more than a speck), and how much there is in between. */
function extent(n: number, share: (i: number) => number): [number, number] | null {
  let a = 0, b = n - 1;
  while (a < n && share(a) < 0.12) a++;
  while (b > a && share(b) < 0.12) b--;
  return b > a ? [a, b] : null;
}
/** How much of an upright line between y0 and y1 has the picture change across it: the best of the few columns there. */
function seam(rgb: Uint8Array, w: number, x: number, y0: number, y1: number): number {
  let best = 0;
  for (let k = Math.max(2, x - 3); k <= Math.min(w - 3, x + 3); k++) {
    let n = 0;
    for (let y = y0; y <= y1; y++) { const i = (y * w + k - 1) * 3, j = (y * w + k + 1) * 3; if (Math.max(Math.abs(rgb[i] - rgb[j]), Math.abs(rgb[i + 1] - rgb[j + 1]), Math.abs(rgb[i + 2] - rgb[j + 2])) > 12) n++; }
    best = Math.max(best, n / (y1 - y0 + 1));
  }
  return best;
}
/** A live picture, not a flat card. */
function live(rgb: Uint8Array, w: number, t: Tile): boolean {
  let n = 0, s = 0, q = 0;
  for (let y = t.y + 2; y < t.y + t.h - 2; y += 2) for (let x = t.x + 2; x < t.x + t.w - 2; x += 2) { const i = (y * w + x) * 3, v = 0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]; n++; s += v; q += v * v; }
  return n > 0 && Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) > 14;
}
const shaped = (t: Tile) => t.w / t.h >= 1.2 && t.w / t.h <= 2;

// Somebody in a dark room fades into the black behind them, so a side of their picture can't always be seen. The places come from the
// sides that can, and everything else has to agree with them: the sizes, the lines between, and nothing at all outside the three.
function onRows(rgb: Uint8Array, w: number, h: number): Three | null {
  const pw = Math.max(3, Math.round(w * 0.05)), ph = Math.max(3, Math.round(h * 0.2)), py = Math.round(h * 0.7);
  const pic = behind(rgb, w, [{ x: 1, y: py, w: pw, h: ph }, { x: w - 1 - pw, y: py, w: pw, h: ph }]);
  if (!pic) return null;
  const { down, along } = shares(pic), c = (w - 1) / 2, near = w * 0.02, strip = Math.round(w * 0.2);
  const all = extent(h, (y) => along(y, 0, w - 1));
  if (!all || Math.abs((all[0] + all[1]) / 2 - (h - 1) / 2) > h * 0.05) return null;
  // The top row: it ends where there's nothing left at the far left and the far right, where the one below doesn't reach.
  const ends = [extent(h, (y) => along(y, 0, strip)), extent(h, (y) => along(y, w - 1 - strip, w - 1))].filter((e): e is [number, number] => !!e && e[1] - e[0] > h * 0.15);
  if (!ends.length) return null;
  const top = all[0], foot = Math.max(...ends.map((e) => e[1])), th = foot - top + 1;
  if (th < h * 0.2 || foot > h * 0.6) return null;
  const wide = extent(w, (x) => down(x, top + Math.round(th * 0.1), foot - Math.round(th * 0.1)));
  if (!wide) return null;
  // Any gap between the top two is the same as the one under them; none on an older Zoom.
  const side = Math.max(c - wide[0], wide[1] - c), l = Math.round(c - side / 2), r = Math.round(c + side / 2);
  // The first row of it can be half one and half the other.
  const start = [1, 2].find((d) => foot + d < h && along(foot + d, l, r) < 0.06) ?? 0;
  let gap = 0;
  while (start && foot + gap + 1 < h && (gap + 1 < start || along(foot + gap + 1, l, r) < 0.06)) gap++;
  if (Math.min(c - wide[0], wide[1] - c) < side * 0.6) return null;
  // A dark room below looks like a gap too, so first what the heights leave over: two of one height, and the gap.
  const over = all[1] - top + 1 - 2 * th;
  for (const g of Array.from(new Set([over < 2 ? 0 : over, gap, 0]))) {
    const tw = Math.floor(side + 0.5 - g / 2), x0 = Math.max(0, Math.round(c - side)), bt = foot + 1 + g, bl = Math.round(c - (tw - 1) / 2);
    const people: Three["people"] = [{ x: x0, y: top, w: tw, h: th }, { x: Math.min(w, Math.round(c + side) + 1) - tw, y: top, w: tw, h: th }, { x: bl, y: bt, w: tw, h: Math.min(th, h - bt) }];
    if (g > w * 0.04 || Math.abs(all[1] - bt + 1 - th) > Math.max(near, th * 0.08)) continue;
    // The one below: nothing past the sides it should have, and seen at one of them, or shaped like a camera's picture.
    const low = extent(w, (x) => down(x, bt + Math.round(th * 0.2), bt + Math.round(th * 0.8)));
    if (!low || low[0] < bl - near || low[1] > bl + tw - 1 + near || low[0] > c || low[1] < c) continue;
    const seen = Math.min(Math.abs(low[0] - bl), Math.abs(low[1] - bl - tw + 1)) <= near;
    if (!seen && !(camera(people[2]) && low[1] - low[0] + 1 >= tw * 0.3)) continue;
    if (between(rgb, w, down, Math.round(w / 2), g, top + 2, foot - 2, 0.4) && people.every((t) => shaped(t) && live(rgb, w, t))) return { from: "rows", people };
  }
  return null;
}

function inRow(rgb: Uint8Array, w: number, h: number): Three | null {
  const ph = Math.max(3, Math.round(h * 0.06));
  const pic = behind(rgb, w, [{ x: 1, y: 1, w: w - 2, h: ph }, { x: 1, y: h - 1 - ph, w: w - 2, h: ph }]);
  if (!pic) return null;
  const { down, along } = shares(pic), c = (w - 1) / 2, near = w * 0.02, tall = extent(h, (y) => along(y, 0, w - 1));
  if (!tall) return null;
  const [top, foot] = tall, th = foot - top + 1;
  if (th < h * 0.2 || Math.abs((top + foot) / 2 - (h - 1) / 2) > h * 0.04) return null;
  const wide = extent(w, (x) => down(x, top, foot));
  if (!wide) return null;
  // Three pictures as a camera makes them, that tall: what's left over is the gaps.
  const side = Math.max(c - wide[0], wide[1] - c), full = 2 * side + 1, x0 = Math.max(0, Math.round(c - side)), left = (full - 3 * th * (16 / 9)) / 2;
  if (full < w * 0.75 || Math.min(c - wide[0], wide[1] - c) < side * 0.6 || left < -w * 0.012 || left > w * 0.04) return null;
  const plain = (x: number) => { let a = x, b = x; if (down(x, top + 2, foot - 2) >= 0.1) return 0; while (a > x - near && down(a - 1, top + 2, foot - 2) < 0.1) a--; while (b < x + near && down(b + 1, top + 2, foot - 2) < 0.1) b++; return b - a + 1; };
  // Seen between two bright rooms. Beside a dark one it can't be measured, and the shape of the pictures says it.
  const seen = Math.min(...[1, 2].map((k) => plain(Math.round(x0 + (k * full) / 3)))), fits = Math.max(0, Math.round(left)), gap = Math.abs(seen - fits) <= Math.max(2, w * 0.008) ? seen : fits < w * 0.006 ? 0 : fits, tw = Math.floor((full - 2 * gap) / 3);
  const people = [0, 1, 2].map((k) => ({ x: Math.round(x0 + (k * (full + gap)) / 3), y: top, w: tw, h: th })) as Three["people"];
  if (![1, 2].every((k) => between(rgb, w, down, Math.round(x0 + (k * (full + gap)) / 3 - gap / 2), gap, top + 2, foot - 2, 0.55))) return null;
  // A line down the middle of one of them: four or six, not three.
  if (people.some((t) => seam(rgb, w, Math.round(t.x + t.w / 2), top + 2, foot - 2) >= 0.92)) return null;
  return people.every((t) => live(rgb, w, t)) ? { from: "row", people } : null;
}
const camera = (t: Tile) => Math.abs(t.w / t.h - 16 / 9) <= 0.09;
/** Two pictures meet at x: a plain gap from top to bottom, or a line where one ends and the next begins. */
function between(rgb: Uint8Array, w: number, down: (x: number, a: number, b: number) => number, x: number, gap: number, y0: number, y1: number, least: number): boolean {
  if (gap < 3) return seam(rgb, w, x, y0, y1) >= least;
  const inner = Math.max(0, Math.floor(gap / 2) - 2); // the two edges are soft
  for (let k = x - inner; k <= x + inner; k++) if (down(k, y0, y1) >= 0.1) return false;
  return true;
}
/** How much of a line is picture and not what's behind. */
const shares = (pic: (x: number, y: number) => boolean) => ({
  down: (x: number, a: number, b: number) => { let n = 0; for (let y = a; y <= b; y++) if (pic(x, y)) n++; return n / (b - a + 1); },
  along: (y: number, a: number, b: number) => { let n = 0; for (let x = a; x <= b; x++) if (pic(x, y)) n++; return n / (b - a + 1); },
});

/** The same three in the same places. */
export function sameThree(a: Three | null, b: Three | null, w: number): boolean {
  return !!a && !!b && a.from === b.from && a.people.every((p, i) => (["x", "y", "w", "h"] as const).every((d) => Math.abs(p[d] - b.people[i][d]) <= w * 0.03));
}

/** Where the chin of a measured head really is, at the least: looks come out short, by as much as a third (clip 761), but not narrow. */
const chinOf = (b: Box) => b.y + Math.max(b.h, b.w * 1.4);
/** The height two lines of captions need between the seam and the hair, in a square of three (wallSpot). */
const WALL = 156;

/** The thin line between two pictures. */
const GAP = 4;
/**
 * Where each person goes, under a title band `band` tall. One: all of it. Two: as in setHalves. Three in a vertical: one over
 * the other. Three in a square: two on top, and the third across the bottom, a little taller, because it's so much wider.
 */
export function panelsFor(count: number, W: number, H: number, band: number): Box[] {
  if (count < 2) return [{ x: 0, y: band, w: W, h: H - band }];
  if (count === 2) { const any: Box = { x: 0, y: 0, w: 1, h: 1 }, f = [{ x: 0.5, y: 0.5, h: 1 }]; return setHalves([f, f], [any, any], { w: 1, h: 1 }, W, H, band).map((p) => p.to); }
  const room = H - band, even = (n: number) => Math.round(n / 2) * 2;
  if (H > W) { const h = even((room - 2 * GAP) / 3); return [0, 1, 2].map((i) => ({ x: 0, y: band + i * (h + GAP), w: W, h: i < 2 ? h : room - 2 * (h + GAP) })); }
  const top = even((room - GAP) * 0.43), half = (W - GAP) / 2;
  return [{ x: 0, y: band, w: half, h: top }, { x: half + GAP, y: band, w: half, h: top }, { x: 0, y: band + top + GAP, w: W, h: room - top - GAP }];
}

/**
 * Three people, each cut from their own picture and never past its edge. A head is whole everywhere it goes, or, for somebody who
 * moves more than their part can hold, where it usually is, and the cut follows them. The strip along the bottom of a picture, where
 * a video call puts the name, goes when the head doesn't need it. Heads come out about one size, as far as each picture allows.
 * The two on top of a square have room under the chin: their pictures end there, and a lean we didn't see took it off (Podcasting's
 * test of 24 Dec 2026, clip 761).
 * Null when a head can't be whole, or we don't know where one is and the cut could take it: then each picture is shown whole.
 */
export function threeFor(pics: Box[], W: number, H: number, band: number, heads: (Head | null)[]): Half[] | null {
  const to = panelsFor(3, W, H, band), upper = (i: number) => H <= W && i < 2, clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
  const all = pics.map((whole, i) => {
    const { w, h } = to[i], head = heads[i] ?? null, short = { ...whole, h: whole.h * (upper(i) ? 0.94 : 0.88) };
    let go: Box | null = head ? head.reach ?? { x: head.x, y: head.y, w: head.w, h: head.h } : null;
    const tall = (p: Box) => Math.min(p.h, (p.w * h) / w);
    const p = go && go.y + go.h <= short.y + short.h && go.h <= tall(short) * 0.8 ? short : whole, full = Math.min(p.w, (p.h * w) / h);
    if (!head || !go) return full >= whole.w * 0.75 && (full * h) / w >= whole.h * 0.88 ? { w, h, head, go, p, cw: full, part: 0.78 } : null;
    const most = ((full * h) / w) * 0.94;
    if (head.h > most || head.w > full) return null;
    if (go.h > most) go = { ...go, y: clamp(go.y + (go.h - most) / 2, head.y + head.h - most, head.y), h: most };
    return { w, h, head, go, p, cw: full, part: upper(i) ? 0.68 : 0.78 };
  });
  if (!all.every(Boolean)) return null;
  const three = all as NonNullable<(typeof all)[number]>[];
  // One size of head: the biggest on screen, as far as the others can come closer and keep air round theirs.
  const size = (s: (typeof three)[number]) => (s.head!.h * s.w) / s.cw, known = three.filter((s) => s.head);
  const big = Math.max(0, ...known.map(size));
  // Room for the words over the third head in a square, and air under the chin: never closer than leaves both.
  const roomy = (s: (typeof three)[number]) => (H <= W && s === three[2] ? ((chinOf(s.head!) - s.head!.y) / (0.92 - WALL / s.h)) * (s.w / s.h) : 0);
  for (const s of known) s.cw = Math.min(s.cw, Math.max(roomy(s), (s.cw * size(s)) / big, s.w / MATCH_UP, Math.min(s.cw, s.go!.w / 0.9), (s.go!.h / s.part) * (s.w / s.h)));
  return three.map((s, i) => {
    const { head, go, p, cw } = s, ch = (cw * s.h) / s.w;
    const mid = head ? head.x + head.w / 2 : p.x + p.w / 2;
    const x = !go ? mid - cw / 2 : go.w <= cw ? clamp(mid - cw / 2, go.x + go.w - cw, go.x) : head!.seen ? mid - cw / 2 : clamp(go.x + go.w / 2 - cw / 2, head!.x + head!.w - cw, head!.x);
    // The words go over the third head in a vertical, so it sits as low as it can with air under the chin (PM, 24 Dec 2026: they were
    // on the forehead).
    const air = !go ? 0 : Math.min(ch * (upper(i) ? 0.07 : 0.12), (ch - go.h) / 2), y = !go ? p.y : go.y - (H > W && i === 2 ? Math.max(air, Math.min(ch * 0.36, ch * 0.92 - go.h)) : air);
    // In a square they go on the wall over the third head: as much of it as they need, while the chin keeps some air.
    const wall = head && go && H <= W && i === 2 ? Math.max(head.y - (WALL * ch) / s.h, Math.max(chinOf(head), go.y + go.h) - ch * 0.92) : y;
    const crop = { x: clamp(x, p.x, p.x + p.w - cw), y: clamp(Math.min(y, wall), p.y, p.y + p.h - ch), w: cw, h: ch }, pan = panFor(crop, head, pics[i]);
    // Reserved, or as high as their picture goes: the captions can count on it (wallSpot).
    const kept = !!head && !!go && H <= W && i === 2 && (crop.y <= head.y - (WALL * ch) / s.h + 1 || crop.y <= p.y + ch * 0.04);
    return { crop, to: to[i], ...(pan ? { pan } : {}), ...(kept ? { wall: true as const } : {}) };
  });
}

/** Three people as the podcaster placed them, in the same places as ours. */
export function setThree(set: FrameSet, pics: Box[], src: { w: number; h: number }, W: number, H: number, band: number): Half[] {
  return panelsFor(3, W, H, band).map((to, i) => ({ crop: setCrop(set[i][0], pics[i], to.w / to.h, src), to }));
}

/**
 * Captions on the whole picture of a call with three people, a block `h` tall. Somebody sits below the others: as low as captions go, on
 * their shirt (PM's look at clip 761, 24 Dec 2026: the usual line ran along the chin). No room there: between the chins on top and the
 * hair below. Nobody down there: the usual place. faces: where each head is.
 */
export function wideSpot(faces: { usual: Box; looks: Box[] }[], H: number, h: number, want: number): { centre: number; scale: number } {
  const over = (c: number, b: Box) => Math.max(0, Math.min(c + h * 0.425, b.y + b.h) - Math.max(c - h * 0.425, b.y)), on = (c: number) => Math.max(0, ...faces.map((f) => over(c, { ...f.usual, h: chinOf(f.usual) - f.usual.y })));
  const low = Math.floor(H * 0.98 - h / 2), centre = faces.some((f) => chinOf(f.usual) > H * 0.72) ? Math.max(want, low) : want;
  if (on(centre) <= h * 0.1) return { centre, scale: 1 };
  let best = centre, least = on(centre) * 20;
  for (let c = H * 0.4; c <= low; c += 2) {
    const cost = on(c) * 20 + Math.max(0, ...faces.flatMap((f) => f.looks.map((b) => over(c, b)))) * 2 + Math.abs(c - H * 0.55) * 0.05;
    if (cost < least) { least = cost; best = c; }
  }
  return { centre: best, scale: 1 };
}

/**
 * Captions on a wide clip of one or two people (Andrew's yes, 24 Dec 2026). Null: the usual place is clear of every chin, or we can't do
 * better, so they stay exactly as they are. Otherwise only ever lower, on somebody's shirt, never up over a face we may not have seen:
 * two lines there if they fit, or one. heads: each head as it lands in the clip. two, one: how tall a caption of two lines and of one is.
 * In the way or not goes by the chin as it was measured: long hair makes a head look wide, and a chin guessed from that is far too low.
 * Once they move, they clear that lower guess too when there's room, in case the head was measured short.
 */
export function wideClear(heads: Box[], H: number, two: number, one: number, want: number): { centre: number; line: boolean } | null {
  const seen = heads.map((b) => ({ top: b.y, chin: b.y + b.h * 1.04 })), safe = heads.map((b) => ({ top: b.y, chin: chinOf(b) }));
  const clear = (at: typeof seen, c: number, h: number) => at.every((b) => Math.min(c + h * 0.425, b.chin) - Math.max(c - h * 0.425, b.top) <= h * 0.1);
  if (clear(seen, want, two)) return null;
  const lowest = (h: number) => Math.floor(H * 0.98 - h / 2);
  for (const at of [safe, seen]) for (const [h, line] of [[two, false], [one, true]] as const) for (let c = Math.ceil(want); c <= lowest(h); c += 2) if (clear(at, c, h)) return { centre: c, line };
  // A face that fills the picture: at the very bottom when that's off every mouth. A mouth is a fifth of the way up from the chin.
  const c = lowest(one);
  return c > want && heads.every((b) => c - one * 0.425 >= b.y + b.h * 0.82 || c + one * 0.425 <= b.y) ? { centre: c, line: true } : null;
}

/**
 * Captions in a square of three: all of them on the wall between the seam and the hair of the person below, where nobody's chin is, however
 * far they lean (PM's look at clip 761, 24 Dec 2026). One size, so a podcaster's clips look alike: the wide clip's. Null: no room there.
 * kept: we framed that picture ourselves and left room for them, so they go there whatever the head was measured as. On 761 it was
 * measured 60 to 160 px too high, which read as no room, and the words went back over the seam.
 */
export function wallSpot(last: Box, seam: number, h: number, kept = false): { centre: number; scale: number } | null {
  const scale = 0.8, top = seam + GAP / 2, tall = h * scale * 0.78, centre = Math.max((top + last.y) / 2, top + 7 + tall / 2);
  // A head is often measured from too high up, so a wall that looks a little short is still the place. Never as far down as the eyes.
  return kept || centre + tall / 2 <= last.y + last.h * 0.2 ? { centre, scale } : null;
}
