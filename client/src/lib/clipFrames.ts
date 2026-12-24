import type { Part } from "@shared/clipFraming";
import { apiRequest } from "@/lib/queryClient";
import type { ClipShape, PosterSplit } from "@/lib/clipPoster";
import { findAll, findPeople, insideBorders, oneView, roomsFor, SIZES, type Source } from "@/lib/clipAdjust";
import { grayOf, shownBy, type Gray, type Look } from "@/lib/clipSeen";
import { NoPicture, drop, openVideo, pictureAt, seek, type Video } from "@/lib/frames";
export { NoPicture, drop, seek };

// Frames of a clip and of the recording it was cut from, for Edit clip: opened, moved to a moment, and drawn.
export const SIZE = SIZES;

export type Loaded = Video & { shape: ClipShape };
/**
 * The recording the clip is cut from: its video, the title as the clip has it, and who is where. people: two or three people's own parts
 * of the picture, the first (left or top) one first. faces: a small picture of each of three, to pick from. one: the part we show when it's one person, or when we can't tell them apart.
 */
export type Original = { el: Loaded; band: CanvasImageSource | null; people: Part[] | null; faces: string[]; one: Part; /** Somebody in the picture, to start on when we don't know our own framing. */ start: Part | null };
export async function load(id: number, shape: ClipShape): Promise<Loaded> {
  const { url } = (await (await apiRequest("GET", `/api/host/clips/${id}/video?shape=${shape}`)).json()) as { url: string };
  return loadUrl(url, shape);
}
export async function loadUrl(url: string, shape: ClipShape): Promise<Loaded> {
  return { shape, ...(await openVideo(url)) };
}
/** One moment of the video, at the shape's full size. */
export const frameAt = (l: Loaded, t: number): Promise<HTMLCanvasElement> => pictureAt(l, t, ...SIZE[l.shape]);
/** One moment of the recording, whole, at its own size. t: seconds into the recording. */
export const shotAt = (o: Pick<Original, "el">, t: number): Promise<HTMLCanvasElement> => pictureAt(o.el, t, o.el.el.videoWidth, o.el.el.videoHeight);
/** The color of a picture that's all one color, from `top` (a fraction of the height) down. null: there's something in it. */
export function flatColor(c: HTMLCanvasElement, top = 0): number[] | null {
  const n = 32, g = Object.assign(document.createElement("canvas"), { width: n, height: n }).getContext("2d", { willReadFrequently: true })!, y = Math.ceil(top * c.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(c, 0, y, c.width, c.height - y, 0, 0, n, n);
  const d = g.getImageData(0, 0, n, n).data, lo = [255, 255, 255, 255], hi = [0, 0, 0, 0];
  d.forEach((x, i) => { const k = i % 4; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; });
  return hi.every((x, k) => x - lo[k] <= 6) ? hi : null;
}
/**
 * A picture that's about to be saved. All one color under the title (top) is looked at again, in the video opened afresh: a moment that
 * really is black comes out the same twice, and is theirs to keep. One that doesn't, or that has no title either, isn't a picture.
 */
export async function sureOf(c: HTMLCanvasElement, top: number, again: () => Promise<HTMLCanvasElement>): Promise<HTMLCanvasElement> {
  const a = flatColor(c, top);
  if (!a) return c;
  const two = await again(), b = flatColor(two, top);
  if (b && (b[3] < 250 || b.some((x, k) => Math.abs(x - a[k]) > 12) || (top > 0 && flatColor(two)))) throw new NoPicture();
  return two;
}
export async function openOriginal(id: number, src: Source, tall: boolean, at: number): Promise<Original> {
  const title = async () => {
    const url = URL.createObjectURL(await (await apiRequest("GET", `/api/host/clips/${id}/band`)).blob()), img = new Image();
    try { img.src = url; await img.decode(); return img; } finally { URL.revokeObjectURL(url); }
  };
  const [el, band] = await Promise.all([loadUrl(src.url, "wide"), tall ? title() : null]);
  const o: Original = { el, band, people: (src.people?.length ?? 0) > 1 ? src.people : null, faces: [], one: roomsFor({ ...src, view: "speaker" }, null)[0], start: null };
  const shot = (t: number) => shotAt(o, src.start + t), long = src.end - src.start;
  // A clip made before we kept where each person is: found here, in a frame of it.
  if (!o.people && !src.cuts && (src.view || neverSeen(src))) {
    const early = await shot(Math.min(1, long / 3)), late = await shot(long * 0.7);
    // The clip maker looked and wasn't sure of three: it would say so again.
    o.people = (src.auto || src.why ? null : findAll(early, late)) ?? findPeople(early, late, true);
  }
  if (o.people?.length === 3) {
    const all = await shot(at);
    o.faces = o.people.map((p) => {
      const c = document.createElement("canvas"); c.width = 240; c.height = 135;
      const w = p.w * all.width, h = p.h * all.height, k = Math.min(w / 16, h / 9);
      c.getContext("2d")!.drawImage(all, p.x * all.width + (w - k * 16) / 2, p.y * all.height + (h - k * 9) / 2, k * 16, k * 9, 0, 0, 240, 135);
      return c.toDataURL("image/jpeg", 0.85);
    });
  }
  // One person, and nobody told us where: their picture is the recording without its black borders, where the clip maker looks too.
  if (neverSeen(src) && !o.people) {
    const w = 640, h = Math.round((w * el.el.videoHeight) / el.el.videoWidth), c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d", { willReadFrequently: true })!;
    const frames: Uint8Array[] = [];
    for (const t of [2.2, 3.5, 4.8]) { g.drawImage(await shot(t), 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; frames.push(new Uint8Array(w * h * 3).map((_, i) => d[Math.floor(i / 3) * 4 + (i % 3)])); }
    o.one = insideBorders(frames, w, h) ?? o.one;
  }
  // Between cameras, or nobody we could follow: on the first person in this moment, not on the middle, where there may be nobody.
  if (!(o.people && (src.view === "both" || neverSeen(src))) && o.people?.length !== 3 && !src.auto) o.start = findPeople(await shot(at), await shot(at >= 1.5 ? at - 1.5 : at + 1.5), false)?.[0] ?? null;
  return o;
}
/** A clip the clip maker never told us about: made before it kept where people are, and not made again since. */
export const neverSeen = (src: Source) => !src.view && !Object.keys(src.views ?? {}).length && !src.people && !src.auto && src.cuts === null;
type Tall = "vertical" | "square";
const tallOf = (shapes: ClipShape[]) => shapes.filter((s): s is Tall => s !== "wide");
/** A frame, small, to compare. */
export function grayFrom(c: HTMLCanvasElement): Gray {
  const k = 480 / Math.max(c.width, c.height), s = Object.assign(document.createElement("canvas"), { width: Math.round(c.width * k), height: Math.round(c.height * k) }), g = s.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, s.width, s.height);
  return grayOf(g.getImageData(0, 0, s.width, s.height).data, s.width, s.height);
}
/** The finished videos beside the recording, at the same moments, in copies of their own so they never hold up a drag. A shape that won't load is left out. */
async function sideBySide(id: number, src: Source, tall: Tall[], at: number[]): Promise<{ frames: HTMLCanvasElement[]; looks: Partial<Record<Tall, Look[]>> }> {
  const long = src.end - src.start, el = await loadUrl(src.url, "wide");
  const recording = async () => { const out: HTMLCanvasElement[] = []; try { for (const k of at) out.push(await shotAt({ el }, src.start + long * k)); } finally { drop(el); } return out; };
  const finished = async (s: Tall) => { const l = await load(id, s), out: Gray[] = []; try { for (const k of at) out.push(grayFrom(await frameAt(l, long * k))); } finally { drop(l); } return out; };
  const [frames, ...made] = await Promise.all([recording(), ...tall.map((s) => finished(s).catch(() => null))]), rec = frames.map(grayFrom);
  return { frames, looks: Object.fromEntries(tall.flatMap((s, i) => (made[i] ? [[s, made[i]!.map((m, k) => ({ made: m, rec: rec[k] }))]] : []))) };
}
/**
 * Two people found in a clip nobody told us about (PM, 24 Dec: "Who's in it?" was missing, and any change made it one person). What
 * each shape shows is read from its finished video, each on its own. Not sure, or it won't load: nothing is chosen for that shape.
 */
export async function guess(id: number, src: Source, o: Original, shapes: ClipShape[]): Promise<{ src: Source; people: Original["people"]; still?: boolean }> {
  const tall = tallOf(shapes);
  if (!neverSeen(src) || o.people?.length !== 2 || !tall.length) return { src, people: o.people };
  const two = o.people as [Part, Part], seen = await sideBySide(id, src, tall, [0.06, 0.28, 0.5, 0.72, 0.94]).catch(() => null), still = seen ? oneView(seen.frames, 2) : undefined;
  if (!still) return { src, people: null, still };
  return { src: { ...src, guess: true, shown: Object.fromEntries(tall.map((s) => [s, seen!.looks[s] ? shownBy(seen!.looks[s]!, s, two) : null])) }, people: two, still };
}
/** A clip we were told about: three looks at whether its finished videos show that. */
export const looksOf = (id: number, src: Source, shapes: ClipShape[]) => sideBySide(id, src, tallOf(shapes), [0.15, 0.5, 0.85]).then((x) => x.looks);
/** Whether an older clip stays on one view: five looks across it, in a copy of its own so it never holds up a drag. */
export async function lookOver(src: Source, people: number): Promise<boolean> {
  const el = await loadUrl(src.url, "wide"), frames: HTMLCanvasElement[] = [];
  try { for (const k of [0.06, 0.28, 0.5, 0.72, 0.94]) frames.push(await shotAt({ el }, src.start + (src.end - src.start) * k)); return oneView(frames, people); } finally { drop(el); }
}
/** Their own picture, filling the shape: scaled up to cover it, and centered. */
export function cover(onto: HTMLCanvasElement, img: HTMLImageElement) {
  const k = Math.max(onto.width / img.naturalWidth, onto.height / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
  const g = onto.getContext("2d")!;
  g.fillStyle = "#000"; g.fillRect(0, 0, onto.width, onto.height); // a see-through PNG
  g.drawImage(img, (onto.width - w) / 2, (onto.height - h) / 2, w, h);
}
/** The two people, each from their own moment, joined where they meet. Side by side, the captions (band) stay whole: the first person's. */
export function join(onto: HTMLCanvasElement, a: HTMLCanvasElement, b: HTMLCanvasElement, split: PosterSplit, band: [number, number]) {
  const g = onto.getContext("2d")!, w = onto.width, h = onto.height;
  g.drawImage(a, 0, 0, w, h);
  if (!split) return;
  const x = split.axis === "x" ? split.at : 0, y = split.axis === "y" ? split.at : 0;
  g.drawImage(b, x * b.width, y * b.height, (1 - x) * b.width, (1 - y) * b.height, x * w, y * h, (1 - x) * w, (1 - y) * h);
  if (split.axis !== "x" || a === b) return;
  // Faded in and out over a little of the height, so the second person's shoulders have no hard line across them.
  const fade = 0.035, y0 = Math.max(0, band[0] - fade) * h, y1 = Math.min(1, band[1] + fade) * h, x0 = x * w;
  const strip = document.createElement("canvas"); strip.width = Math.ceil(w - x0); strip.height = Math.ceil(y1 - y0);
  const s = strip.getContext("2d")!, edge = (fade * h) / strip.height;
  s.drawImage(a, x0, y0, strip.width, strip.height, 0, 0, strip.width, strip.height);
  const mask = s.createLinearGradient(0, 0, 0, strip.height);
  mask.addColorStop(0, "transparent"); mask.addColorStop(edge, "#000"); mask.addColorStop(1 - edge, "#000"); mask.addColorStop(1, "transparent");
  s.globalCompositeOperation = "destination-in"; s.fillStyle = mask; s.fillRect(0, 0, strip.width, strip.height);
  g.drawImage(strip, x0, y0);
}

/** A new title on the clip before it's made: the clip maker's own layout (agent/clipBand.ts), in the page's type. */
export function drawBand(title: string, sub: string): HTMLCanvasElement {
  const W = 1080, H = 220, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!, font = (n: number) => { g.font = `800 ${n}px Montserrat, "Arial Black", Arial, sans-serif`; };
  const wide = (t: string, n: number) => { font(n); return g.measureText(t).width; };
  const fit = (t: string, most: number, least: number, room: number) => { let n = most; while (n > least && wide(t, n) > room) n--; return n; };
  const room = W * 0.92, words = title.split(/\s+/).filter(Boolean);
  let rows = [words.join(" ")], size = fit(rows[0], 67, 37, room);
  if (words.length > 1 && wide(rows[0], size) > room) {
    const cut = (i: number) => [words.slice(0, i).join(" "), words.slice(i).join(" ")], longest = (r: string[]) => Math.max(...r.map((t) => wide(t, 47)));
    for (let i = 1; i < words.length; i++) if (i === 1 || longest(cut(i)) < longest(rows)) rows = cut(i);
    size = Math.min(...rows.map((r) => fit(r, 47, 28, room)));
  }
  g.fillStyle = "#000741"; g.fillRect(0, 0, W, H);
  g.textAlign = "center"; g.fillStyle = "#ffffff"; font(size);
  rows.forEach((r, i) => g.fillText(r, W / 2, H * 0.4 + size * 0.36 + (i - (rows.length - 1) / 2) * size * 1.12, room));
  const line = (sub.length > 52 ? `${sub.slice(0, 50).trimEnd()}…` : sub).toUpperCase();
  if (line) { const n = fit(line, 32, 22, room / 1.1); font(n); g.fillStyle = "#F0A71F"; g.fillText(line, W / 2, H * 0.8 + n * 0.36, room); }
  return c;
}
