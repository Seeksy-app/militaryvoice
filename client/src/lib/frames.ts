/**
 * One way to read a frame out of a video, for every picture made in the browser: Edit clip's thumbnails, a post's thumbnail and the
 * Studio's media cards. Opened, moved to a moment, and drawn once there's really something to draw.
 */
export type Video = { el: HTMLVideoElement; /** Seconds long; 0 when it doesn't say. */ d: number };
/** The video wouldn't give a picture of that moment. */
export class NoPicture extends Error { constructor() { super("no picture"); } }

const wait = (v: HTMLVideoElement, ev: string, ms: number) =>
  new Promise<void>((yes, no) => {
    const end = (f: () => void) => () => { clearTimeout(t); v.removeEventListener(ev, ok); v.removeEventListener("error", bad); f(); };
    const ok = end(yes), bad = end(() => no(new Error("video")));
    const t = setTimeout(bad, ms);
    v.addEventListener(ev, ok, { once: true });
    v.addEventListener("error", bad, { once: true });
  });
export async function openVideo(url: string, ms = 20_000): Promise<Video> {
  const el = document.createElement("video");
  el.crossOrigin = "anonymous"; el.muted = true; el.playsInline = true; el.preload = "auto"; el.src = url;
  try { await wait(el, "loadedmetadata", ms); } catch (e) { drop({ el }); throw e; }
  return { el, d: Number.isFinite(el.duration) ? el.duration : 0 };
}
export const drop = (l: Pick<Video, "el"> | null | undefined) => { if (l) { l.el.removeAttribute("src"); l.el.load(); } };

/** Something is drawn from it. A video with no frame to give leaves the canvas see-through; a black moment in it doesn't. */
function drawn(v: HTMLVideoElement): boolean {
  const g = Object.assign(document.createElement("canvas"), { width: 4, height: 4 }).getContext("2d", { willReadFrequently: true })!;
  g.drawImage(v, 0, 0, 4, 4);
  return g.getImageData(0, 0, 4, 4).data.every((x, i) => i % 4 < 3 || x > 250);
}
/** The new frame is on, where the browser can tell. A page in the background isn't told, so not for long. */
const shown = (v: HTMLVideoElement) => {
  if (!v.requestVideoFrameCallback) return () => Promise.resolve();
  let on = () => {};
  const yes = new Promise<void>((r) => { on = r; }), id = v.requestVideoFrameCallback(() => on());
  return () => { const t = setTimeout(() => { v.cancelVideoFrameCallback(id); on(); }, 300); return yes.then(() => clearTimeout(t)); };
};
async function jump(v: HTMLVideoElement, to: number, ms: number) {
  const there = wait(v, "seeked", ms), frame = shown(v);
  v.currentTime = to;
  await there; await frame();
}
/** ms: how long to try. still: never play it, not even muted. The picture takes about twice as long, and nothing touches the sound. */
export type Reading = { ms?: number; still?: boolean };
/**
 * Safari says it's at a moment before it has the picture of it, when the video was only just opened: a square and a wide thumbnail saved
 * all black that way (PM, 23 Dec). The picture comes by itself in a while, and in half the time once the video plays, muted. A browser
 * that won't play it here still gets the wait.
 */
async function bring(v: HTMLVideoElement, { ms = 20_000, still = false }: Reading) {
  const until = performance.now() + ms;
  if (!still) { v.muted = true; void v.play().catch(() => {}); }
  // Not muted anymore: they pressed Play on it, and it's theirs.
  while (!drawn(v)) { if (!v.muted || v.error || performance.now() > until) { if (v.muted) v.pause(); throw new NoPicture(); } await new Promise((r) => setTimeout(r, 40)); }
  if (!still) v.pause();
}
export async function seek(l: Video, t: number, how: Reading = {}) {
  const v = l.el, to = Math.max(0, l.d ? Math.min(t, l.d - 0.05) : t), away = () => Math.abs(v.currentTime - to) >= 0.01;
  if (away() || v.readyState < 2) await jump(v, to, how.ms ?? 20_000);
  for (let i = 0; !drawn(v); i++) {
    if (i === 2) throw new NoPicture();
    await bring(v, how);
    if (away()) await jump(v, to, how.ms ?? 20_000);
  }
}
/** One at a time on a video: two asking at once would get each other's moment. */
const line = new WeakMap<HTMLVideoElement, Promise<unknown>>();
function inLine<T>(v: HTMLVideoElement, go: () => Promise<T>): Promise<T> {
  const next = (line.get(v) ?? Promise.resolve()).then(go, go);
  line.set(v, next.catch(() => {}));
  return next;
}
/** One moment of the video, drawn w by h. */
export const pictureAt = (l: Video, t: number, w: number, h: number, how?: Reading): Promise<HTMLCanvasElement> => inLine(l.el, async () => {
  await seek(l, t, how);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(l.el, 0, 0, w, h);
  return c;
});
