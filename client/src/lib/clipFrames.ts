import type { Part } from "@shared/clipFraming";
import { apiRequest } from "@/lib/queryClient";
import type { ClipShape, PosterSplit } from "@/lib/clipPoster";
import { findPeople, oneView, roomsFor, type Source } from "@/lib/clipAdjust";

// Frames of a clip and of the recording it was cut from, for Edit clip: opened, moved to a moment, and drawn.
export const SIZE: Record<ClipShape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };

export type Loaded = { shape: ClipShape; el: HTMLVideoElement; d: number };
/**
 * The recording the clip is cut from: its video, the title as the clip has it, and who is where. pair: two people's own parts of the
 * picture, first (left or top) one first. one: the part we show when it's one person, or when we can't tell them apart.
 */
export type Original = { el: Loaded; band: CanvasImageSource | null; pair: [Part, Part] | null; one: Part; /** Somebody in the picture, to start on when we don't know our own framing. */ start: Part | null };
const wait = (v: HTMLVideoElement, ev: string, ms: number) =>
  new Promise<void>((yes, no) => {
    const end = (f: () => void) => () => { clearTimeout(t); v.removeEventListener(ev, ok); v.removeEventListener("error", bad); f(); };
    const ok = end(yes), bad = end(() => no(new Error("video")));
    const t = setTimeout(bad, ms);
    v.addEventListener(ev, ok, { once: true });
    v.addEventListener("error", bad, { once: true });
  });
export async function load(id: number, shape: ClipShape): Promise<Loaded> {
  const { url } = (await (await apiRequest("GET", `/api/host/clips/${id}/video?shape=${shape}`)).json()) as { url: string };
  return loadUrl(url, shape);
}
export async function loadUrl(url: string, shape: ClipShape): Promise<Loaded> {
  const el = document.createElement("video");
  el.crossOrigin = "anonymous"; el.muted = true; el.playsInline = true; el.preload = "auto"; el.src = url;
  await wait(el, "loadedmetadata", 20_000);
  return { shape, el, d: Number.isFinite(el.duration) ? el.duration : 0 };
}
export const drop = (l: Loaded | null | undefined) => { if (l) { l.el.removeAttribute("src"); l.el.load(); } };
export async function seek(l: Loaded, t: number) {
  const to = Math.max(0, Math.min(t, l.d - 0.05));
  if (Math.abs(l.el.currentTime - to) < 0.01 && l.el.readyState >= 2) return;
  const there = wait(l.el, "seeked", 10_000);
  l.el.currentTime = to;
  await there;
}
/** One moment of the video, at the shape's full size. */
export async function frameAt(l: Loaded, t: number): Promise<HTMLCanvasElement> {
  await seek(l, t);
  const [w, h] = SIZE[l.shape];
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(l.el, 0, 0, w, h);
  return c;
}
/** One moment of the recording, whole, at its own size. t: seconds into the recording. */
export async function shotAt(o: Pick<Original, "el">, t: number): Promise<HTMLCanvasElement> {
  await seek(o.el, t);
  const v = o.el.el, c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c;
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
  if (src.view && !o.pair && !src.cuts) o.pair = findPeople(await shot(Math.min(1, long / 3)), await shot(long * 0.7), true);
  // Between cameras, or nobody we could follow: on the first person in this moment, not on the middle, where there may be nobody.
  if (!(src.view === "both" && o.pair) && !src.auto) o.start = findPeople(await shot(at), await shot(at >= 1.5 ? at - 1.5 : at + 1.5), false)?.[0] ?? null;
  return o;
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
