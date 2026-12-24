import type { Part } from "@shared/clipFraming";
import { apiRequest } from "@/lib/queryClient";
import type { ClipShape, PosterSplit } from "@/lib/clipPoster";
import { findPeople, insideBorders, oneView, roomsFor, showsBoth, whoShows, type Source } from "@/lib/clipAdjust";
import { NoPicture, drop, openVideo, pictureAt, seek, type Video } from "@/lib/frames";
export { NoPicture, drop, seek };

// Frames of a clip and of the recording it was cut from, for Edit clip: opened, moved to a moment, and drawn.
export const SIZE: Record<ClipShape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };

export type Loaded = Video & { shape: ClipShape };
/**
 * The recording the clip is cut from: its video, the title as the clip has it, and who is where. pair: two people's own parts of the
 * picture, first (left or top) one first. one: the part we show when it's one person, or when we can't tell them apart.
 */
export type Original = { el: Loaded; band: CanvasImageSource | null; pair: [Part, Part] | null; one: Part; /** Somebody in the picture, to start on when we don't know our own framing. */ start: Part | null };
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
  const o: Original = { el, band, pair: src.people?.length === 2 ? [src.people[0], src.people[1]] : null, one: roomsFor({ ...src, view: "speaker" }, null)[0], start: null };
  const shot = (t: number) => shotAt(o, src.start + t), long = src.end - src.start;
  // A clip made before we kept where each person is: found here, in a frame of it.
  if ((src.view || neverSeen(src)) && !o.pair && !src.cuts) o.pair = findPeople(await shot(Math.min(1, long / 3)), await shot(long * 0.7), true);
  // One person, and nobody told us where: their picture is the recording without its black borders, where the clip maker looks too.
  if (neverSeen(src) && !o.pair) {
    const w = 640, h = Math.round((w * el.el.videoHeight) / el.el.videoWidth), c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d", { willReadFrequently: true })!;
    const frames: Uint8Array[] = [];
    for (const t of [2.2, 3.5, 4.8]) { g.drawImage(await shot(t), 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; frames.push(new Uint8Array(w * h * 3).map((_, i) => d[Math.floor(i / 3) * 4 + (i % 3)])); }
    o.one = insideBorders(frames, w, h) ?? o.one;
  }
  // Between cameras, or nobody we could follow: on the first person in this moment, not on the middle, where there may be nobody.
  if (!(o.pair && (src.view === "both" || neverSeen(src))) && !src.auto) o.start = findPeople(await shot(at), await shot(at >= 1.5 ? at - 1.5 : at + 1.5), false)?.[0] ?? null;
  return o;
}
/** A clip the clip maker never told us about: made before it kept where people are, and not made again since. */
export const neverSeen = (src: Source) => !src.view && !Object.keys(src.views ?? {}).length && !src.people && !src.auto && src.cuts === null;
/**
 * Two people found in a clip nobody told us about (PM, 24 Dec: "Who's in it?" was missing, and any change made it one person). What it
 * shows is read from the finished video, so the window opens on what was really made. Not sure it stays on one view: as before, one
 * picture. The shapes are made alike; if they ever aren't, both.
 */
export async function guess(id: number, src: Source, o: Original, shapes: ClipShape[]): Promise<{ src: Source; pair: Original["pair"]; still?: boolean }> {
  const tall = shapes.filter((s): s is "vertical" | "square" => s !== "wide"), long = src.end - src.start;
  if (!neverSeen(src) || !o.pair || !tall.length) return { src, pair: o.pair };
  const look = async (s: "vertical" | "square") => {
    const l = await load(id, s);
    try { const a = await frameAt(l, long * 0.3); return { both: showsBoth(a, s) || showsBoth(await frameAt(l, long * 0.7), s), a }; } finally { drop(l); }
  };
  const [still, ...made] = await Promise.all([lookOver(src, true).catch(() => undefined), ...tall.map((s) => look(s).catch(() => null))]);
  if (!still) return { src, pair: null, still };
  const one = made.length > 0 && made.every((m) => m && !m.both), view = one ? "speaker" : "both";
  const first = one ? whoShows(made[0]!.a, await shotAt(o, src.start + long * 0.3), o.pair) : 0;
  return { src: { ...src, views: Object.fromEntries(tall.map((s) => [s, view])), guess: { first } }, pair: o.pair, still };
}
/** Whether an older clip stays on one view: five looks across it, in a copy of its own so it never holds up a drag. */
export async function lookOver(src: Source, two: boolean): Promise<boolean> {
  const el = await loadUrl(src.url, "wide"), frames: HTMLCanvasElement[] = [];
  try { for (const k of [0.06, 0.28, 0.5, 0.72, 0.94]) frames.push(await shotAt({ el }, src.start + (src.end - src.start) * k)); return oneView(frames, two); } finally { drop(el); }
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
