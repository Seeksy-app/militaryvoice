import type { ByShape, Frame, Frames, FramedShape, Part } from "@shared/clipFraming";
import type { ClipView } from "@shared/clipView";
// The clip maker's own sums (no imports of its own), so what they place here is what a remake cuts.
import { findPair, movesIn, pictureIn, samePair, setCrop, setHalves, type Box } from "../../../agent/pairFrame";
import type { ClipShape } from "./clipPoster";

/**
 * The Picture tab in Edit clip (Andrew, 23 Dec: "a reframer to allow podcaster to adjust how the image appears"): the picture is
 * drawn again from the recording, with the title on top, so a head the finished clip cut off can come back.
 */
export type Source = {
  url: string; start: number; end: number;
  /** The recording's, in seconds. null: we don't know. */
  length?: number | null;
  /** Each person's own picture, whether it cuts between cameras, and our framing: null on a clip made before we kept them. */
  people: Part[] | null; cuts: boolean | null; view: ClipView | null; /** What each shape's video shows: they can differ. */ views?: Partial<Record<FramedShape, ClipView>>;
  /** Nobody told us: found in the page, on a clip the clip maker has never looked at. first: who shows, where it's one person. */
  guess?: { first: 0 | 1 };
  auto: ByShape | null; framing: ByShape;
  thumbs: Partial<Record<ClipShape, { frames?: Frames; upload?: boolean }>>;
};
export type Size = { w: number; h: number };
export const BAND = 220;
const CANVAS: Record<ClipShape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
const WHOLE: Part = { x: 0, y: 0, w: 1, h: 1 };
const isFramed = (s: ClipShape): s is FramedShape => s !== "wide";

/** Where each person goes in the finished picture, under the title (wide has none). */
export function panels(s: ClipShape, count: number): Box[] {
  const [W, H] = CANVAS[s], band = isFramed(s) ? BAND : 0;
  if (count < 2) return [{ x: 0, y: band, w: W, h: H - band }];
  const any: Box = { x: 0, y: 0, w: 1, h: 1 }, mid = [[{ x: 0.5, y: 0.5, h: 1 }], [{ x: 0.5, y: 0.5, h: 1 }]];
  return setHalves(mid, [any, any], { w: 1, h: 1 }, W, H, band).map((p) => p.to);
}
const px = (p: Part, src: Size): Box => ({ x: p.x * src.w, y: p.y * src.h, w: p.w * src.w, h: p.h * src.h });
/** The part of the recording this frame shows, kept inside that person's own picture. */
export const cutOf = (f: Frame, room: Part, panel: Box, src: Size): Box => setCrop(f, px(room, src), panel.w / panel.h, src);
/** How far they can zoom: out to all of that person's picture, in until it would look soft (about two and a half times its real size). */
export function limits(room: Part, panel: Box, src: Size): [number, number] {
  const pic = px(room, src), most = Math.min(pic.h, pic.w / (panel.w / panel.h));
  return [Math.min(most * 0.85, Math.max(pic.h * 0.12, panel.h / 2.5)) / src.h, most / src.h];
}
/** The same frame, as it will really be cut: a drag past the edge stops at the edge. */
export function settle(f: Frame, room: Part, panel: Box, src: Size): Frame {
  const c = cutOf(f, room, panel, src);
  return { x: (c.x + c.w / 2) / src.w, y: (c.y + c.h / 2) / src.h, h: c.h / src.h };
}
export const middle = (r: Part): Frame => ({ x: r.x + r.w / 2, y: r.y + r.h / 2, h: r.h });
/** A wide of one person starts from all of the recording, the way the clip shows it. */
export const roomsOf = (s: ClipShape, rooms: Part[]) => (s === "wide" && rooms.length === 1 ? [WHOLE] : rooms);
export const holds = (r: Part, f: Frame) => f.x >= r.x && f.x <= r.x + r.w && f.y >= r.y && f.y <= r.y + r.h;

/**
 * The recording without its black borders, found the way the clip maker finds it (agent/clipper.ts contentRect): from each edge in, the
 * first line that isn't black, in any of the frames. rgb frames of one size. null: no borders, or too close to call.
 */
export function insideBorders(frames: Uint8Array[], w: number, h: number): Part | null {
  const find = (over: number) => {
    let [x0, y0, x1, y1] = [w, h, -1, -1];
    for (const f of frames) {
      const light = (i: number) => 0.2126 * f[i * 3] + 0.7152 * f[i * 3 + 1] + 0.0722 * f[i * 3 + 2];
      const row = (y: number) => { let n = 0; for (let x = 0; x < w; x++) n += light(y * w + x); return n / w > over; }, col = (x: number) => { let n = 0; for (let y = 0; y < h; y++) n += light(y * w + x); return n / h > over; };
      for (let y = 0; y < y0; y++) if (row(y)) y0 = y;
      for (let y = h - 1; y > y1; y--) if (row(y)) y1 = y;
      for (let x = 0; x < x0; x++) if (col(x)) x0 = x;
      for (let x = w - 1; x > x1; x--) if (col(x)) x1 = x;
    }
    return [x0, y0, x1 + 1, y1 + 1];
  };
  // Its line is at 9 out of 255. Looked for on both sides of it: a border that's nearly black isn't one we can be sure of.
  const a = find(5), b = find(14), near = a.every((v, i) => Math.abs(v - b[i]) <= Math.max(2, w * 0.006));
  if (!near || b[2] - b[0] < w * 0.2 || b[3] - b[1] < h * 0.2 || (b[2] - b[0] >= w * 0.985 && b[3] - b[1] >= h * 0.985)) return null;
  // The line it stops on may be half border.
  const x = b[0] ? b[0] + 1 : 0, y = b[1] ? b[1] + 1 : 0;
  return { x: x / w, y: y / h, w: ((b[2] < w ? b[2] - 1 : w) - x) / w, h: ((b[3] < h ? b[3] - 1 : h) - y) / h };
}

/** How many people the picture is made of, and the part of the recording each may show. */
export function roomsFor(src: Source, found: [Part, Part] | null): Part[] {
  const two = src.people?.length === 2 ? src.people : found;
  if (src.view === "both" && two) return two;
  const one = src.auto?.vertical?.speaker?.[0]?.[0] ?? src.auto?.square?.speaker?.[0]?.[0];
  return [(one && src.people?.find((p) => holds(p, one))) || (src.people?.length === 1 ? src.people[0] : WHOLE)];
}
/**
 * Two people we can tell apart. Known from the clip maker even where the clip offers no choice of who's in it (view null): an older clip
 * is like that once it has been made again (PM, 24 Dec: the next zoom jumped back to the whole recording). Not when it switches cameras.
 */
export const twoIn = (src: Source, pair: [Part, Part] | null) => (pair && (src.view || !src.cuts) ? pair : null);
/**
 * Whose picture a shape's video shows, when it shows one of two people: where their saved frame is, else ours, else the first person's.
 * The shapes can differ until both are made again. null: a frame saved between the two, which the clip maker cuts from all of the recording.
 */
export function shownOf(src: Source, s: ClipShape, two: [Part, Part] | null): 0 | 1 | null {
  if (!two) return 0;
  const one = (by: ByShape | null, k: FramedShape) => flat(by?.[k]?.speaker, 1)?.[0], set = isFramed(s) ? one(src.framing, s) : undefined;
  const f = set ?? (isFramed(s) ? one(src.auto, s) : undefined) ?? one(src.framing, "vertical") ?? one(src.framing, "square") ?? one(src.auto, "vertical") ?? one(src.auto, "square");
  if (!src.view && set && !two.some((r) => holds(r, set))) return null;
  if (!f && src.guess) return src.guess.first;
  return f && holds(two[1], f) && !holds(two[0], f) ? 1 : 0;
}
/** One of two people: as we framed them alone, else from where their head is when both show, as far out as their picture goes. */
export function oursAlone(src: Source, s: FramedShape, room: Part, i: 0 | 1): Frame[] {
  const alone = flat(src.auto?.[s]?.speaker, 1), both = flat(src.auto?.[s]?.both, 2);
  return alone && holds(room, alone[0]) ? alone : both ? [{ ...both[i], h: 1 }] : [middle(room)];
}
export const flat = (f: Frames | undefined, count: number): Frame[] | null => (f?.length === count ? f.map((own) => own[0]) : null);
/** Our own framing for a shape. A wide has none of its own: each head where the square has it, with as much round it as fits. */
export function ours(src: Source, s: ClipShape, rooms: Part[], start: Part | null): Frame[] {
  const view: ClipView = rooms.length === 2 ? "both" : "speaker";
  if (isFramed(s)) return flat(src.auto?.[s]?.[view], rooms.length) ?? (rooms.length === 1 && start ? [middle(start)] : rooms.map(middle));
  const sq = rooms.length === 2 ? flat(src.auto?.square?.both, 2) : null;
  return rooms.map((r, i) => (sq ? { ...sq[i], h: 1 } : middle(r)));
}
/** Our own framing had both people in it, and the one who shows is a picture they saved: ours again is both (PM, 24 Dec: Reset kept one). */
export const oursIsBoth = (src: Source, s: ClipShape) => isFramed(s) && !!src.auto?.[s]?.both && !src.auto[s]!.speaker;
/** What they already placed: on the thumbnail, else on the clip's video. */
export const placedThumb = (src: Source, s: ClipShape, count: number) => flat(src.thumbs?.[s]?.frames, count);
export const placedVideo = (src: Source, s: ClipShape, count: number) => (isFramed(s) ? flat(src.framing?.[s]?.[count === 2 ? "both" : "speaker"], count) : null);
export const same = (a: Frame[] | null, b: Frame[] | null) => !!a && !!b && a.length === b.length && a.every((f, i) => (["x", "y", "h"] as const).every((k) => Math.abs(f[k] - b[i][k]) < 0.003));
export const toSend = (f: Frame[]): Frames => f.map((one) => [one]);

/** A frame, small, as the clip maker's sums read it. */
function pixels(frame: HTMLCanvasElement) {
  const w = 480, h = Math.round((w * frame.height) / frame.width / 2) * 2, c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!; g.drawImage(frame, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = d[i * 4]; rgb[i * 3 + 1] = d[i * 4 + 1]; rgb[i * 3 + 2] = d[i * 4 + 2]; }
  return { w, h, rgb };
}
const round = (a: Box, b: Box): Box => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
/**
 * The two people in a frame of the recording, for a clip made before the clip maker told us. steady: they must be in the same places
 * in the other frame, since between cameras one frame can't say where anybody is. Boxes found by their outlines alone may be a slide or
 * two photos: those must be in both frames, and both of them moved (the clip maker's own rule).
 */
export function findPeople(frame: HTMLCanvasElement, other: HTMLCanvasElement, steady: boolean): [Part, Part] | null {
  const { w, h, rgb } = pixels(frame), pair = findPair(rgb, w, h);
  if (!pair) return null;
  const o = pixels(other).rgb, then = findPair(o, w, h), stayed = samePair(pair, then, w);
  if ((steady || pair.edges) && !stayed) return null;
  if ((pair.edges || (steady && then!.edges)) && ![pair.first, pair.second].every((t) => movesIn(rgb, o, w, t))) return null;
  // A dark wall can pass for the plain bars beside an upright phone in one frame and not the next: the wider of the two is their picture.
  const part = (k: "first" | "second"): Part => {
    const now = pictureIn(rgb, w, pair[k]), b = stayed ? round(now, pictureIn(o, w, then![k])) : now;
    return { x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h };
  };
  return [part("first"), part("second")];
}

/** The clip maker leaves a thin navy line where two people meet: what a finished frame shows, by that line. Captions may cross it. */
export function showsBoth(frame: HTMLCanvasElement, s: FramedShape): boolean {
  const [W, H] = CANVAS[s], down = H > W, w = frame.width, h = frame.height, at = down ? BAND + (H - BAND) / 2 : W / 2;
  const c = document.createElement("canvas"); c.width = down ? 200 : 1; c.height = down ? 1 : 200;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  if (down) g.drawImage(frame, 0, ((at - 0.5) / H) * h, w, h / H, 0, 0, 200, 1); else g.drawImage(frame, ((at - 0.5) / W) * w, (BAND / H) * h, w / W, (1 - BAND / H) * h, 0, 0, 1, 200);
  const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0, ends = 0;
  for (let i = 0; i < 200; i++) if (Math.abs(d[i * 4]) + Math.abs(d[i * 4 + 1] - 7) + Math.abs(d[i * 4 + 2] - 65) < 60) { n++; if (i < 6 || i >= 194) ends++; }
  return n >= 70 && ends >= 9;
}
/** Which of the two a finished frame of one person is, by its colors. Can't tell: the first. */
export function whoShows(frame: HTMLCanvasElement, recording: HTMLCanvasElement, two: [Part, Part]): 0 | 1 {
  const bins = (img: HTMLCanvasElement, r: Part) => {
    const c = document.createElement("canvas"); c.width = c.height = 48;
    const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(img, r.x * img.width, r.y * img.height, r.w * img.width, r.h * img.height, 0, 0, 48, 48);
    const d = g.getImageData(0, 0, 48, 48).data, n = new Array<number>(216).fill(0);
    for (let i = 0; i < d.length; i += 4) n[Math.floor(d[i] / 43) * 36 + Math.floor(d[i + 1] / 43) * 6 + Math.floor(d[i + 2] / 43)]++;
    return n;
  };
  const now = bins(frame, { x: 0, y: BAND / frame.height, w: 1, h: 1 - BAND / frame.height }), like = (r: Part) => bins(recording, r).reduce((t, v, i) => t + Math.min(v, now[i]), 0);
  return like(two[1]) > like(two[0]) ? 1 : 0;
}

/** The same view in two frames: a person moves a little of the picture, another camera changes most of it. */
export function sameView(a: Uint8Array, b: Uint8Array): boolean {
  let n = 0, moved = 0;
  for (let i = 0; i < a.length; i += 12) { n++; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) moved++; }
  return moved / n < SAME_VIEW;
}
const SAME_VIEW = 0.2;
/**
 * Whether the clip stays on one view, from frames spread over it: for a clip made before the clip maker told us if it switches cameras.
 * Every frame has the two people in the same places as the first one that shows them, or looks the same as it. Not sure is no.
 */
export function oneView(frames: HTMLCanvasElement[], two: boolean): boolean {
  const all = frames.map(pixels), pairs = all.map((f) => (two ? findPair(f.rgb, f.w, f.h) : null));
  const at = two ? pairs.findIndex(Boolean) : 0;
  return at >= 0 && all.every((f, i) => i === at || samePair(pairs[at], pairs[i], f.w) || sameView(all[at].rgb, f.rgb));
}
/** How far past the edge a drag goes on, by coming closer: down to this much of the widest they can have. */
const FOLLOW = 0.7;
/**
 * A drag past the edge of the picture comes a little closer, so it goes on moving. All the way out there's no room to move at all, and
 * that's where Adjust opens (Andrew, 23 Dec: it did nothing).
 */
export function follow(f: Frame, room: Part, panel: Box, src: Size): Frame {
  const c = cutOf({ x: room.x + room.w / 2, y: room.y + room.h / 2, h: f.h }, room, panel, src), w = c.w / src.w, h = c.h / src.h, most = limits(room, panel, src)[1];
  if (h <= most * FOLLOW) return f;
  const near = (v: number, from: number, size: number) => 2 * Math.min(v - from, from + size - v);
  const k = Math.min(1, near(f.x, room.x, room.w) / w, near(f.y, room.y, room.h) / h);
  return { ...f, h: Math.max(most * FOLLOW, h * k) };
}

/** The picture as placed: each person cut from the recording at their own moment, under the title. */
export function drawPlaced(onto: HTMLCanvasElement, s: ClipShape, frames: Frame[], rooms: Part[], shots: HTMLCanvasElement[], band: CanvasImageSource | null) {
  const g = onto.getContext("2d")!, src = { w: shots[0].width, h: shots[0].height };
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#000741"; g.fillRect(0, 0, onto.width, onto.height);
  panels(s, frames.length).forEach((p, i) => { const c = cutOf(frames[i], rooms[i], p, src); g.drawImage(shots[i] ?? shots[0], c.x, c.y, c.w, c.h, p.x, p.y, p.w, p.h); });
  if (band && isFramed(s)) g.drawImage(band, 0, 0, onto.width, BAND);
}
