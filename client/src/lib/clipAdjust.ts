import { countOf, keyFor, type ByShape, type Frame, type Frames, type FramedShape, type Part, type ViewKey } from "@shared/clipFraming";
import type { ClipView, Pair } from "@shared/clipView";
// The clip maker's own sums (no imports of its own), so what they place here is what a remake cuts.
import { findPair, findThree, movesIn, panelsFor, pictureIn, samePair, sameThree, setCrop, type Box } from "../../../agent/pairFrame";
import { backOf, featherAt, footOf, labelIn, layersFor, outside, smallFrom, stripsOf, type Fill } from "../../../agent/fillFrame";
import type { ClipShape } from "./clipPoster";
import type { Shown } from "./clipSeen";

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
  /** Which two show, of three people. */
  pair?: Pair | null;
  /** Whether a picture may be moved past its own edge yet (Engineering's switch). Only when it says so. */
  past?: boolean;
  /** Whether the zoom may go out past the sides of an upright phone's picture yet (Engineering's switch). Only when it says so. */
  out?: boolean;
  /** Whether a clip may show three people yet (Engineering's switch). Only when it says so. */
  three?: boolean;
  /** Why the last change to who's in it couldn't be made. */
  why?: string | null;
  /** The clip maker never looked at this clip: the two people were found in the page. */
  guess?: true;
  /** What the finished video really shows, read from the video itself (clipSeen.ts), where that's all we know or it isn't what we were told. null: we can't tell. */
  shown?: Partial<Record<FramedShape, Shown | null>>;
  auto: ByShape | null; framing: ByShape;
  thumbs: Partial<Record<ClipShape, { frames?: Frames; upload?: boolean }>>;
};
export type Size = { w: number; h: number };
export const BAND = 220;
export const SIZES: Record<ClipShape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
const WHOLE: Part = { x: 0, y: 0, w: 1, h: 1 };
const isFramed = (s: ClipShape): s is FramedShape => s !== "wide";

/** Where each person goes in the finished picture, under the title (wide has none). */
export function panels(s: ClipShape, count: number): Box[] {
  const [W, H] = SIZES[s];
  return panelsFor(count, W, H, isFramed(s) ? BAND : 0);
}
const px = (p: Part, src: Size): Box => ({ x: p.x * src.w, y: p.y * src.h, w: p.w * src.w, h: p.h * src.h });
/** The part of the recording this frame shows, kept inside that person's own picture. */
export const cutOf = (f: Frame, room: Part, panel: Box, src: Size): Box => setCrop(f, px(room, src), panel.w / panel.h, src);
/** How far they can zoom: out to all of that person's picture, in to under half of it on any recording (Andrew, 24 Dec: on a 720p one it stopped at 85%, with space still above the head). Then the frame past which it starts to look soft: about two and a half times its real size. out: an upright picture, narrower than its place, zooms out until all of its height shows (24 Dec); how close it comes stays the same. */
export function limits(room: Part, panel: Box, src: Size, out = false): [closest: number, furthest: number, soft: number] {
  const pic = px(room, src), most = Math.min(pic.h, pic.w / (panel.w / panel.h)), least = pic.h * 0.12, soft = Math.min(most * 0.85, Math.max(least, panel.h / 2.5));
  const far = out && pic.w < pic.h && most < pic.h * NARROWER ? pic.h : most;
  return [Math.min(soft, Math.max(least, most * CLOSEST)) / src.h, far / src.h, soft / src.h];
}
const CLOSEST = 0.45;
/** Narrower than its place by a hair is only how we measured it: then the zoom stops at the sides, as ever. */
const NARROWER = 0.97;
/** The same frame, as it will really be cut: a drag past the edge stops at the edge, or where the clip maker stops when it may go past. */
export function settle(f: Frame, room: Part, panel: Box, src: Size): Frame {
  const c = cutOf(f, room, panel, src), at: Frame = { x: (c.x + c.w / 2) / src.w, y: (c.y + c.h / 2) / src.h, h: c.h / src.h };
  const pic = px(room, src), wide = f.out && c.w > pic.w + 0.5 ? { out: true as const } : {};
  return f.past && outside(c, pic) ? { ...at, past: true, ...(f.foot ? { foot: f.foot } : {}), ...wide } : { ...at, ...wide };
}
/** Moved up past the bottom, a name label there is left out: how much of the recording it takes. shot: the recording's own picture, whole. */
export function withFoot(f: Frame, room: Part, panel: Box, shot: ImageData, seen: Map<string, Box | null>): Frame {
  const src = { w: shot.width, h: shot.height }, pic = px(room, src), c = cutOf(f, room, panel, src), id = JSON.stringify(room), out = f.out ? { out: true as const } : {};
  if (!f.past || c.y + c.h <= pic.y + pic.h + 0.5) return { x: f.x, y: f.y, h: f.h, ...(f.past ? { past: true as const } : {}), ...out };
  if (!seen.has(id)) seen.set(id, labelIn(shot.data, src.w, pic, 4));
  const foot = footOf(seen.get(id)!, c, pic, src.h);
  return { x: f.x, y: f.y, h: f.h, past: true, ...(foot ? { foot } : {}), ...out };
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
 * Two or three people we can tell apart. Known from the clip maker even where the clip offers no choice of who's in it (view null): an
 * older clip is like that once it has been made again (PM, 24 Dec: the next zoom jumped back to the whole recording). Not when it
 * switches cameras.
 */
export const apartIn = (src: Source, people: Part[] | null) => (people && people.length > 1 && (src.view || !src.cuts) ? people : null);
/**
 * Whose picture a shape's video shows, when it shows one of them: where their saved frame is, else ours, else the first person's.
 * The shapes can differ until both are made again. null: a frame saved between them, which the clip maker cuts from all of the recording.
 */
export function shownOf(src: Source, s: ClipShape, people: Part[] | null): number | null {
  if (!people) return 0;
  const seen = (isFramed(s) ? src.shown?.[s] : null) ?? (src.guess ? src.shown?.vertical ?? src.shown?.square : null);
  if (seen) return seen.who ?? 0;
  const one = (by: ByShape | null, k: FramedShape) => flat(by?.[k]?.speaker, 1)?.[0], set = isFramed(s) ? one(src.framing, s) : undefined;
  const f = set ?? (isFramed(s) ? one(src.auto, s) : undefined) ?? one(src.framing, "vertical") ?? one(src.framing, "square") ?? one(src.auto, "vertical") ?? one(src.auto, "square");
  if (!src.view && set && !people.some((r) => holds(r, set))) return null;
  return f ? Math.max(0, people.findIndex((r) => holds(r, f))) : 0;
}
/**
 * Some of the people: as we framed just them the last time, else each from where their head is, as far out as their picture goes.
 */
export function oursOf(src: Source, s: FramedShape, rooms: Part[], who: number[]): Frame[] {
  const alone = flat(src.auto?.[s]?.[keyOf(who, 3)], who.length), both = flat(src.auto?.[s]?.both, 2);
  return alone?.every((f, i) => holds(rooms[i], f)) ? alone : who.map((i, k) => { const at = headOf(src, i) ?? both?.[i]; return at ? { ...at, h: 1 } : middle(rooms[k]); });
}
/**
 * Where the head of one of three people is, from every shape we framed when all of them show. A frame as wide as their picture sits on
 * its middle, not on them, so across goes by the narrowest one, and up and down by the shortest (Engineering, 24 Dec: a head was cut in half).
 */
function headOf(src: Source, i: number): Frame | null {
  const seen = (["vertical", "square"] as const).flatMap((s) => { const f = flat(src.auto?.[s]?.all, 3)?.[i], p = panels(s, 3)[i]; return f ? [{ f, wide: (f.h * p.w) / p.h }] : []; });
  if (!seen.length) return null;
  const narrow = seen.reduce((a, b) => (b.wide < a.wide ? b : a)).f, short = seen.reduce((a, b) => (b.f.h < a.f.h ? b : a)).f;
  return { x: narrow.x, y: short.y, h: narrow.h };
}
export const flat = (f: Frames | undefined, count: number): Frame[] | null => (f?.length === count ? f.map((own) => own[0]) : null);
/** Our own framing for a shape. A wide has none of its own: each head where the square has it, with as much round it as fits. */
export function ours(src: Source, s: ClipShape, rooms: Part[], start: Part | null): Frame[] {
  const view: ClipView = rooms.length === 3 ? "all" : rooms.length === 2 ? "both" : "speaker";
  if (isFramed(s)) return flat(src.auto?.[s]?.[view], rooms.length) ?? (rooms.length === 1 && start ? [middle(start)] : rooms.map(middle));
  const sq = rooms.length === 2 ? flat(src.auto?.square?.both, 2) : null;
  return rooms.map((r, i) => (sq ? { ...sq[i], h: 1 } : middle(r)));
}
/** What these people's frames are kept under. of: how many people there are. */
export const keyOf = (who: number[] | null, of: number): ViewKey => (!who || who.length < 2 ? "speaker" : who.length === 3 ? "all" : keyFor("both", of === 3 ? (who as Pair) : null));
/** What they already placed: on the thumbnail, else on the clip's video. */
export const placedThumb = (src: Source, s: ClipShape, count: number) => flat(src.thumbs?.[s]?.frames, count);
export const placedVideo = (src: Source, s: ClipShape, key: ViewKey) => (isFramed(s) ? flat(src.framing?.[s]?.[key], countOf(key)) : null);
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
/** The same for three people, in the clip maker's own way: the same three places in both frames, and all three moved. */
export function findAll(frame: HTMLCanvasElement, other: HTMLCanvasElement): Part[] | null {
  const { w, h, rgb } = pixels(frame), o = pixels(other).rgb, now = findThree(rgb, w, h), then = now && findThree(o, w, h);
  if (!now || !then || !sameThree(now, then, w) || !now.people.every((t) => movesIn(rgb, o, w, t))) return null;
  return now.people.map((t, i) => { const b = round(pictureIn(rgb, w, t), pictureIn(o, w, then.people[i])); return { x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h }; });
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
 * Every frame has the people (two or three; 0: we know of none) in the same places as the first one that shows them, or looks the same. Not sure is no.
 */
export function oneView(frames: HTMLCanvasElement[], people: number): boolean {
  const all = frames.map(pixels), pairs = all.map((f) => (people === 2 ? findPair(f.rgb, f.w, f.h) : null)), threes = all.map((f) => (people === 3 ? findThree(f.rgb, f.w, f.h) : null));
  const at = people ? all.findIndex((_, i) => pairs[i] || threes[i]) : 0;
  return at >= 0 && all.every((f, i) => i === at || samePair(pairs[at], pairs[i], f.w) || sameThree(threes[at], threes[i], f.w) || sameView(all[at].rgb, f.rgb));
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

const sheet = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d", { willReadFrequently: true })!] as const; };
/** Their picture moved past its edge: its own edge carried on behind it, soft, then the picture faded in over that. Zoomed out past its sides: a soft, darker copy of it behind. The clip maker's steps (agent/fillFrame.ts). */
function drawFilled(g: CanvasRenderingContext2D, shot: HTMLCanvasElement, f: Fill, p: Box) {
  const { from, to } = f.sharp, b = f.back!, a = smallFrom(f), [small, s] = sheet(b.w, b.h);
  s.imageSmoothingQuality = "high"; s.drawImage(shot, a.x, a.y, a.w, a.h, b.x.before, b.y.before, b.x.mid, b.y.mid);
  for (const k of stripsOf(b)) {
    const [piece, q] = sheet(k.from.w, k.from.h), x = k.flip === "x", y = k.flip === "y"; q.drawImage(small, k.from.x, k.from.y, k.from.w, k.from.h, 0, 0, k.from.w, k.from.h);
    s.save(); s.translate(k.to.x + (x ? k.to.w : 0), k.to.y + (y ? k.to.h : 0)); s.scale(x ? -1 : 1, y ? -1 : 1); s.drawImage(piece, 0, 0, k.to.w, k.to.h); s.restore();
  }
  const d = s.getImageData(0, 0, b.w, b.h); backOf(d.data, b); s.putImageData(d, 0, 0);
  g.save(); g.beginPath(); g.rect(p.x, p.y, p.w, p.h); g.clip();
  g.imageSmoothingQuality = "low"; g.drawImage(small, p.x, p.y, p.w, p.h); g.imageSmoothingQuality = "high";
  const [top, t] = sheet(to.w, to.h); t.imageSmoothingQuality = "high"; t.drawImage(shot, from.x, from.y, from.w, from.h, 0, 0, to.w, to.h); t.globalCompositeOperation = "destination-in";
  // Each side's fade as a gradient, read off the clip maker's own curve.
  const mid = { x: to.w / 2, y: to.h / 2 };
  for (const [n, x0, y0, x1, y1] of [[f.feather.left, 0, 0, 1, 0], [f.feather.right, to.w, 0, -1, 0], [f.feather.top, 0, 0, 0, 1], [f.feather.bottom, 0, to.h, 0, -1]] as const) {
    if (!n) continue;
    const fade = t.createLinearGradient(x0, y0, x0 + x1 * n, y0 + y1 * n), one = { ...f, feather: { left: 0, right: 0, top: 0, bottom: 0 } };
    for (let i = 0; i <= 24; i++) { const at = (i / 24) * n - 0.5, a = x1 ? featherAt({ ...one, feather: { ...one.feather, left: n } }, at, mid.y) : featherAt({ ...one, feather: { ...one.feather, top: n } }, mid.x, at); fade.addColorStop(i / 24, `rgba(0,0,0,${a})`); }
    t.fillStyle = fade; t.fillRect(0, 0, to.w, to.h);
  }
  g.drawImage(top, p.x + to.x, p.y + to.y); g.restore();
}

/** The picture as placed: each person cut from the recording at their own moment, under the title. */
export function drawPlaced(onto: HTMLCanvasElement, s: ClipShape, frames: Frame[], rooms: Part[], shots: HTMLCanvasElement[], band: CanvasImageSource | null) {
  const g = onto.getContext("2d")!, src = { w: shots[0].width, h: shots[0].height };
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#000741"; g.fillRect(0, 0, onto.width, onto.height);
  panels(s, frames.length).forEach((p, i) => {
    const f = frames[i], shot = shots[i] ?? shots[0], c = cutOf(f, rooms[i], p, src), fill = f.past || f.out ? layersFor(c, px(rooms[i], src), p, true, (f.foot ?? 0) * src.h) : null;
    if (fill?.back) drawFilled(g, shot, fill, p); else g.drawImage(shot, c.x, c.y, c.w, c.h, p.x, p.y, p.w, p.h);
  });
  if (band && isFramed(s)) g.drawImage(band, 0, 0, onto.width, BAND);
}
