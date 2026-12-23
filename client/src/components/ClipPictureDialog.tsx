import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Loader2, Minus, Move, Plus, RotateCcw, Upload } from "lucide-react";
import type { ClipRow } from "@shared/schema";
import type { Frame, Part } from "@shared/clipFraming";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";
import { uploadToStorage } from "@/lib/upload";
import { useToast } from "@/hooks/use-toast";
import { CLIP_SHAPES, captionBand, captionLook, personBox, readPoster, shapeFile, splitFor, type ClipShape, type PosterSplit } from "@/lib/clipPoster";
import { drawPlaced, findPeople, follow, oneView, limits, ours, panels, placedThumb, placedVideo, roomsFor, roomsOf, cutOf, same, settle as keepIn, toSend, type Source } from "@/lib/clipAdjust";

const SIZE: Record<ClipShape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
const NAME: Record<ClipShape, string> = { vertical: "Vertical", square: "Square", wide: "Wide" };
const STRIP = 9;
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

type Loaded = { shape: ClipShape; el: HTMLVideoElement; d: number };
/** The recording the clip is cut from, for Adjust: its video, the title as the clip has it, and each person's part of the picture. */
type Original = { src: Source; el: Loaded; band: HTMLImageElement | null; rooms: Part[]; /** Somebody in the picture, to start on when we don't know our own framing. */ start: Part | null };
const wait = (v: HTMLVideoElement, ev: string, ms: number) =>
  new Promise<void>((yes, no) => {
    const end = (f: () => void) => () => { clearTimeout(t); v.removeEventListener(ev, ok); v.removeEventListener("error", bad); f(); };
    const ok = end(yes), bad = end(() => no(new Error("video")));
    const t = setTimeout(bad, ms);
    v.addEventListener(ev, ok, { once: true });
    v.addEventListener("error", bad, { once: true });
  });
async function load(id: number, shape: ClipShape): Promise<Loaded> {
  const { url } = (await (await apiRequest("GET", `/api/host/clips/${id}/video?shape=${shape}`)).json()) as { url: string };
  return loadUrl(url, shape);
}
async function loadUrl(url: string, shape: ClipShape): Promise<Loaded> {
  const el = document.createElement("video");
  el.crossOrigin = "anonymous"; el.muted = true; el.playsInline = true; el.preload = "auto"; el.src = url;
  await wait(el, "loadedmetadata", 20_000);
  return { shape, el, d: Number.isFinite(el.duration) ? el.duration : 0 };
}
const drop = (l: Loaded | null | undefined) => { if (l) { l.el.removeAttribute("src"); l.el.load(); } };
async function seek(l: Loaded, t: number) {
  const to = Math.max(0, Math.min(t, l.d - 0.05));
  if (Math.abs(l.el.currentTime - to) < 0.01 && l.el.readyState >= 2) return;
  const there = wait(l.el, "seeked", 10_000);
  l.el.currentTime = to;
  await there;
}
/** One moment of the video, at the shape's full size. */
async function frameAt(l: Loaded, t: number): Promise<HTMLCanvasElement> {
  await seek(l, t);
  const [w, h] = SIZE[l.shape];
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(l.el, 0, 0, w, h);
  return c;
}
/** One moment of the recording, whole, at its own size. t: seconds into the clip. */
async function shotAt(o: Original, t: number): Promise<HTMLCanvasElement> {
  await seek(o.el, o.src.start + t);
  const v = o.el.el, c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c;
}
async function openOriginal(id: number, src: Source, tall: boolean, at: number): Promise<Original> {
  const band = async () => {
    const url = URL.createObjectURL(await (await apiRequest("GET", `/api/host/clips/${id}/band`)).blob()), img = new Image();
    try { img.src = url; await img.decode(); return img; } finally { URL.revokeObjectURL(url); }
  };
  const [el, title] = await Promise.all([loadUrl(src.url, "wide"), tall ? band() : null]);
  const o: Original = { src, el, band: title, rooms: roomsFor(src, null), start: null };
  // A clip made before we kept where each person is: found here, in a frame of it.
  if (src.view === "both" && o.rooms.length < 2 && !src.cuts) {
    const long = src.end - src.start;
    o.rooms = roomsFor(src, findPeople(await shotAt(o, Math.min(1, long / 3)), await shotAt(o, long * 0.7), true));
  }
  // Between cameras, or nobody we could follow: on the first person in this moment, not on the middle, where there may be nobody.
  if (o.rooms.length < 2 && !src.auto) o.start = findPeople(await shotAt(o, at), await shotAt(o, at >= 1.5 ? at - 1.5 : at + 1.5), false)?.[0] ?? null;
  return o;
}
/** Whether an older clip stays on one view: five looks across it, in a copy of its own so it never holds up a drag. */
async function lookOver(src: Source, two: boolean): Promise<boolean> {
  const el = await loadUrl(src.url, "wide"), o: Original = { src, el, band: null, rooms: [], start: null }, frames: HTMLCanvasElement[] = [];
  try { for (const k of [0.06, 0.28, 0.5, 0.72, 0.94]) frames.push(await shotAt(o, (src.end - src.start) * k)); return oneView(frames, two); } finally { drop(el); }
}
/** Their own picture, filling the shape: scaled up to cover it, and centered. */
function cover(onto: HTMLCanvasElement, img: HTMLImageElement) {
  const k = Math.max(onto.width / img.naturalWidth, onto.height / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
  const g = onto.getContext("2d")!;
  g.fillStyle = "#000"; g.fillRect(0, 0, onto.width, onto.height); // a see-through PNG
  g.drawImage(img, (onto.width - w) / 2, (onto.height - h) / 2, w, h);
}
/** The two people, each from their own moment, joined where they meet. Side by side, the captions (band) stay whole: the first person's. */
function join(onto: HTMLCanvasElement, a: HTMLCanvasElement, b: HTMLCanvasElement, split: PosterSplit, band: [number, number]) {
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

/** The captions as they are, for a remake that leaves them alone. */
const styleOf = (c: ClipRow): { scale: number; pos: number | null } => { try { const j = JSON.parse(c.captionStyle || "null"); return { scale: Number(j?.scale) || 1, pos: j?.pos ?? null }; } catch { return { scale: 1, pos: null }; } };
class NotRemade extends Error {}
/** The server's own sentence when it says no; nothing for a crash or a lost connection. */
const saysWhy = (e: unknown) => { const { status, message } = e as Error & { status?: number }; return status === 409 || status === 400 ? message : null; };

/** "Create thumbnail" until the host has picked one, then "Change thumbnail" (Andrew via PM, 23 Dec: one name, wherever it opens from). */
export const thumbnailLabel = (c: ClipRow) => (readPoster(c)?.by === "host" ? "Change thumbnail" : "Create thumbnail");

/**
 * "Create thumbnail": slide through the clip and pick what people see before it plays. With two people, each has their own
 * moment, because they're rarely both looking up at once. The same moments go on every shape the clip has.
 */
export function ClipPictureDialog({ c, open, onOpenChange, from }: { c: ClipRow; open: boolean; onOpenChange: (v: boolean) => void; /** Open on this moment (seconds in): where they paused in Trim this clip. */ from?: number }) {
  const [adjusting, setAdjusting] = useState(false);
  /** The video is made again too: the line about it staying as it is comes off. */
  const [remaking, setRemaking] = useState(false);
  useEffect(() => { if (!open) { setAdjusting(false); setRemaking(false); } }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94vh] gap-3 overflow-y-auto outline-none sm:max-w-3xl" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus(); }} data-testid="clip-picture">
        <DialogHeader>
          <DialogTitle>{adjusting ? "Adjust the picture" : thumbnailLabel(c)}</DialogTitle>
          {/* On a phone the picture and the video choice need the room. */}
          <DialogDescription className={adjusting ? "max-sm:sr-only" : ""}>{adjusting ? "Drag to move it. Zoom to get closer." : `What people see before the clip plays.${remaking ? "" : " It saves on its own, and the video doesn't change."}`}</DialogDescription>
        </DialogHeader>
        {/* Two tabs that are always there: as a link, Adjust went away when it was pressed (Andrew, 23 Dec: "it disappears"). */}
        <div className="-mt-1 flex gap-6 border-b border-border" role="group" aria-label="What to change">
          {([[false, "Pick a moment", "clip-picture-moments"], [true, "Adjust", "clip-picture-adjust"]] as const).map(([v, n, id]) => <button key={n} type="button" aria-pressed={adjusting === v} onClick={() => setAdjusting(v)} className={`-mb-px min-h-[40px] border-b-2 text-sm font-semibold ${adjusting === v ? "border-[#053877] text-foreground dark:border-white" : "border-transparent text-muted-foreground hover:text-foreground"}`} data-testid={id}>{n}</button>)}
        </div>
        {open && <Picker key={c.id} c={c} from={from} adjusting={adjusting} tellRemaking={setRemaking} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Picker({ c, onDone, from, adjusting: onAdjust, tellRemaking }: { c: ClipRow; onDone: () => void; from?: number; adjusting: boolean; tellRemaking: (v: boolean) => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const poster = readPoster(c);
  const shapes = CLIP_SHAPES.filter((s) => shapeFile(c, s));
  const look = captionLook(c);
  const splitOf = (s: ClipShape) => splitFor(poster?.[s], look);
  const [shape, setShape] = useState<ClipShape>(shapes[0]);
  const split = splitOf(shape);
  const top = poster?.[shape]?.top ?? 0;

  // The moments: one for each person where they can be told apart, and one for a shape that shows them together.
  const start = from !== undefined ? [Math.round(from * 10) / 10] : shapes.map((s) => poster?.[s]?.at).find((a) => a && a.length > 1) ?? shapes.map((s) => poster?.[s]?.at).find((a) => a?.length) ?? [1];
  const [pair, setPair] = useState<[number, number]>([start[0], start[1] ?? start[0]]);
  const [own, setOwn] = useState<number | null>(from !== undefined ? start[0] : null);
  const one = own ?? poster?.[shape]?.at?.[0] ?? pair[0];
  const [who, setWho] = useState<0 | 1 | "both">(0);
  // The clip was updated since they picked: their moment is still here, one press from going back on.
  const [momentSet, setMomentSet] = useState(from !== undefined || !!poster?.changed?.some((s) => !poster.cut?.includes(s)));
  // Their own picture, in place of a moment.
  const [mine, setMine] = useState<HTMLImageElement | null>(null);
  const mineNow = useRef<HTMLImageElement | null>(null);
  mineNow.current = mine;
  const upload = (f: File) => {
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); setMine(img); };
    img.onerror = () => { URL.revokeObjectURL(url); toast({ title: "We couldn't open that picture", description: "Try a JPG or PNG.", variant: "destructive" }); };
    img.src = url;
  };
  const now = split ? pair[who === 1 ? 1 : 0] : one;
  /** Their own uploaded picture is as it is: the tab says so. */
  const adjusting = onAdjust && !mine;
  useEffect(() => { if (onAdjust) setWho((w) => (w === "both" ? 0 : w)); }, [onAdjust]);

  // Adjust: the picture as they place it themselves, from the recording. Only shapes they moved are drawn that way (placed).
  const [src, setSrc] = useState<Source | null>(null);
  const [orig, setOrig] = useState<Original | null>(null);
  const origNow = useRef<Original | null>(null);
  origNow.current = orig;
  const [noOrig, setNoOrig] = useState(false);
  const [tries, setTries] = useState(0);
  /** Whether the clip switches cameras. null: made before we kept that, so we look (undefined: we couldn't). */
  const [switches, setSwitches] = useState<boolean | null | undefined>(null);
  const [placed, setPlaced] = useState<Partial<Record<ClipShape, Frame[]>>>({});
  const [moved, setMoved] = useState<ClipShape[]>([]);
  useEffect(() => {
    let off = false;
    // It can't be opened: Adjust says so, with another try, and the rest works as before.
    apiRequest("GET", `/api/host/clips/${c.id}/source`).then((r) => r.json()).then((s: Source) => { if (off) return; if (s?.url && typeof s.start === "number") setSrc(s); else setNoOrig(true); }).catch(() => { if (!off) setNoOrig(true); });
    return () => { off = true; };
  }, [c.id, tries]);
  useEffect(() => () => drop(origNow.current?.el), []);
  // The recording is big, so it's opened when it's needed: on Adjust, or for a thumbnail they placed before.
  const needOrig = !!src && (adjusting || Object.keys(src.thumbs ?? {}).some((s) => src.thumbs[s as ClipShape]?.frames));
  const opening = useRef(false);
  useEffect(() => {
    if (!needOrig || !src || orig || opening.current || noOrig) return;
    opening.current = true;
    openOriginal(c.id, src, shapes.some((s) => s !== "wide"), now).then((o) => {
      setPlaced((was) => { const next = { ...was }; for (const s of shapes) { const f = placedThumb(src, s, o.rooms.length); if (f && !next[s]) next[s] = f; } return next; });
      setOrig(o);
    }).catch(() => setNoOrig(true)).finally(() => { opening.current = false; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needOrig, src, orig, noOrig]);
  const count = orig?.rooms.length ?? 1;
  const looking = useRef(false);
  useEffect(() => {
    if (!orig || !onAdjust || orig.src.cuts !== null || looking.current) return;
    looking.current = true;
    lookOver(orig.src, orig.rooms.length === 2).then((one) => setSwitches(!one)).catch(() => setSwitches(undefined));
  }, [orig, onAdjust]);
  const size = orig ? { w: orig.el.el.videoWidth, h: orig.el.el.videoHeight } : { w: 1920, h: 1080 };
  const rooms = (s: ClipShape) => roomsOf(s, orig?.rooms ?? []);
  const fit = (s: ClipShape, f: Frame[]) => (orig ? f.map((x, i) => keepIn(x, rooms(s)[i], panels(s, count)[i], size)) : f);
  const oursOf = (s: ClipShape) => (orig ? fit(s, ours(orig.src, s, rooms(s), orig.start)) : []);
  const videoOf = (s: ClipShape) => { const f = orig && placedVideo(orig.src, s, count); return f ? fit(s, f) : null; };
  /** The frames on screen: theirs, else the video's, else ours. */
  const framesNow = (s: ClipShape) => { const f = placed[s]; return f ? fit(s, f) : videoOf(s) ?? oursOf(s); };
  const showPlaced = !mine && !!orig && (adjusting || !!placed[shape]);
  const p = (who === 1 && count === 2 ? 1 : 0) as 0 | 1;
  /** [closest, furthest] for one person. Ours may already be closer than we let them go: then that's the closest. */
  const range = (i: 0 | 1): [number, number] => {
    const [lo, hi] = limits(rooms(shape)[i], panels(shape, count)[i], size);
    return [Math.min(lo, oursOf(shape)[i].h), hi];
  };
  const place = (i: 0 | 1, f: Frame) => {
    if (!orig || busyNow.current) return;
    const [lo, hi] = range(i);
    const next = framesNow(shape).map((x, k) => (k === i ? keepIn({ ...f, h: Math.min(hi, Math.max(lo, f.h)) }, rooms(shape)[k], panels(shape, count)[k], size) : x));
    setPlaced((was) => ({ ...was, [shape]: next }));
    setMoved((l) => (l.includes(shape) ? l : [...l, shape]));
  };
  /** Moved by hand or by keys, not zoomed: past the edge it comes a little closer, so it goes on moving. */
  const shift = (i: 0 | 1, f: Frame) => place(i, follow(f, rooms(shape)[i], panels(shape, count)[i], size));
  const reset = () => {
    // Back to our framing. The finished clip has it, unless they placed that one themselves too: then ours is drawn afresh.
    setPlaced((was) => { const next = { ...was }; if (videoOf(shape)) next[shape] = oursOf(shape); else delete next[shape]; return next; });
    // Nothing of theirs was saved for this shape: there's nothing to change back.
    const had = !!videoOf(shape) || !!src?.thumbs?.[shape]?.frames;
    setMoved((l) => [...l.filter((s) => s !== shape), ...(had ? [shape] : [])]);
  };
  /** The clip's own video takes this framing too, unless they say not to (Andrew, 23 Dec: "the adjustment didn't stick with the recording"). Never on a clip that switches cameras. */
  const cuts = src?.cuts ?? switches;
  const sameCount = (src?.view ?? "speaker") === (count === 2 ? "both" : "speaker");
  const canRemake = (s: ClipShape) => s !== "wide" && !!orig && cuts === false && sameCount;
  const [skip, setSkip] = useState<ClipShape[]>([]);
  /** Shapes they've had open in Adjust: one placed before, but only on its thumbnail, goes on the video now. */
  const [been, setBeen] = useState<ClipShape[]>([]);
  useEffect(() => { if (adjusting && orig) setBeen((l) => (l.includes(shape) ? l : [...l, shape])); }, [adjusting, orig, shape]);
  const newForVideo = (s: ClipShape) => !!orig && !same(framesNow(s), videoOf(s) ?? oursOf(s));
  const remaking = mine ? [] : shapes.filter((s) => (been.includes(s) || moved.includes(s)) && !skip.includes(s) && canRemake(s) && newForVideo(s));
  const many = remaking.length > 1;
  useEffect(() => { tellRemaking(remaking.length > 0); }, [remaking.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const busyNow = useRef(false);

  const [clip, setClip] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [strip, setStrip] = useState<{ t: number; src: string }[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let off = false; let main: Loaded | null = null, side: Loaded | null = null;
    setClip(null); setStrip([]); setFailed(false);
    void (async () => {
      try {
        main = await load(c.id, shape);
        if (off) return drop(main);
        setClip(main);
        // The strip reads from a second copy, so it never holds up the slider.
        side = await load(c.id, shape);
        const [w, h] = SIZE[shape], small = document.createElement("canvas");
        small.width = Math.round(w / 4); small.height = Math.round(h / 4);
        for (let i = 0; i < STRIP && !off; i++) {
          const t = Math.round(((i + 0.5) / STRIP) * side.d * 10) / 10;
          await seek(side, t);
          small.getContext("2d")!.drawImage(side.el, 0, 0, small.width, small.height);
          const src = small.toDataURL("image/jpeg", 0.8);
          if (!off) setStrip((l) => [...l, { t, src }]);
        }
      } catch { if (!off && !main) setFailed(true); }
      drop(side); side = null;
    })();
    return () => { off = true; drop(main); drop(side); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id, shape, again]);

  // The picture as it will be. While they slide, only the newest moment is drawn.
  const want = useRef<[number, number]>([0, 0]);
  const drawing = useRef(false);
  const frames = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const placedNow = useRef(false);
  placedNow.current = showPlaced;
  want.current = split ? pair : [one, one];
  useEffect(() => { frames.current.clear(); }, [clip]);
  useEffect(() => { if (mine && canvas.current) cover(canvas.current, mine); }, [mine, shape, clip]);
  // The recording's own frames at the moments on screen, so a drag only has to cut them again.
  const shots = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const shotOf = async (o: Original, t: number) => {
    const k = t.toFixed(1), had = shots.current.get(k);
    if (had) return had;
    const f = await shotAt(o, t);
    if (shots.current.size > 3) shots.current.delete(shots.current.keys().next().value!);
    shots.current.set(k, f);
    return f;
  };
  const momentsOf = (s: ClipShape): number[] => (count === 2 && splitOf(s) ? pair : [own ?? (poster?.[s]?.split ? pair[0] : poster?.[s]?.at?.[0] ?? pair[0])]);
  const latest = useRef<() => void>(() => {});
  latest.current = () => {
    if (!orig || !showPlaced || !canvas.current) return;
    const at = momentsOf(shape), got = at.map((t) => shots.current.get(t.toFixed(1)));
    if (got.every(Boolean)) drawPlaced(canvas.current, shape, framesNow(shape), rooms(shape), orig.rooms.map((_, i) => got[i] ?? got[0]) as HTMLCanvasElement[], orig.band);
  };
  const seeking = useRef(false);
  const [ready, setReady] = useState(false);
  const placedAt = showPlaced ? momentsOf(shape).join() : "";
  const wantPlaced = useRef("");
  wantPlaced.current = placedAt;
  useEffect(() => {
    latest.current();
    if (!orig || !placedAt || seeking.current) return;
    seeking.current = true;
    void (async () => {
      // While they slide, only the newest moment is fetched.
      try {
        for (;;) {
          const at = wantPlaced.current;
          if (at) for (const t of at.split(",").map(Number)) await shotOf(orig, t);
          if (at) setReady(true);
          if (wantPlaced.current === at) break;
        }
      } catch { /* a slow seek: the next move draws it */ }
      seeking.current = false;
      latest.current();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orig, placedAt, placed, shape, clip]);
  useEffect(() => {
    if (mine || showPlaced || !clip || clip.shape !== shape || drawing.current) return;
    drawing.current = true;
    void (async () => {
      const get = async (t: number) => {
        const k = t.toFixed(1), had = frames.current.get(k);
        if (had) return had;
        const f = await frameAt(clip, t);
        if (frames.current.size > 5) frames.current.delete(frames.current.keys().next().value!);
        frames.current.set(k, f);
        return f;
      };
      try {
        for (;;) {
          const [a, b] = want.current;
          const fa = await get(a), fb = await get(b);
          if (canvas.current && !mineNow.current && !placedNow.current) join(canvas.current, fa, fb, split, captionBand(shape, look));
          if (want.current[0] === a && want.current[1] === b) break;
        }
      } catch { /* a slow seek: the next move draws it */ }
      drawing.current = false;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip, shape, pair, one, split?.at, mine, showPlaced]);

  const d = clip?.d || Math.max(1, c.endSec - c.startSec);
  const move = (t: number) => {
    const v = Math.max(0, Math.min(Math.round(t * 10) / 10, Math.floor((d - 0.1) * 10) / 10));
    setMomentSet(true);
    if (!split) return setOwn(v);
    setPair(([a, b]) => (who === "both" ? [v, v] : who === 0 ? [v, b] : [a, v]));
  };

  /** Every shape takes a new moment or a picture of theirs. Placing one shape saves only that one. */
  const saving = mine || momentSet ? shapes : shapes.filter((s) => moved.includes(s));
  const [step, setStep] = useState(0);
  const save = useMutation({
    mutationFn: async () => {
      for (let i = 0; i < saving.length; i++) {
        const s = saving[i], sp = splitOf(s), theirs = !mine && !!orig && !!placed[s];
        setStep(i + 1);
        const l = mine || theirs ? null : clip?.shape === s ? clip : await load(c.id, s);
        try {
          // A shape that shows them together takes the moment set for it, else the first person's.
          const at = theirs ? momentsOf(s) : sp ? pair : [own ?? (poster?.[s]?.split ? pair[0] : poster?.[s]?.at?.[0] ?? pair[0])];
          const [w, h] = SIZE[s], out = document.createElement("canvas"); out.width = w; out.height = h;
          if (mine) cover(out, mine);
          else if (theirs) {
            const got: HTMLCanvasElement[] = [];
            for (const t of at) got.push(await shotOf(orig!, t));
            drawPlaced(out, s, framesNow(s), rooms(s), orig!.rooms.map((_, k) => got[k] ?? got[0]), orig!.band);
          } else {
            const a = await frameAt(l!, at[0]);
            join(out, a, sp && at[1] !== at[0] ? await frameAt(l!, at[1]) : a, sp, captionBand(s, look));
          }
          const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/jpeg", 0.9));
          if (!blob) throw new Error("");
          const key = await uploadToStorage(new File([blob], `clip-${s}.jpg`, { type: "image/jpeg" }), () => {});
          await apiRequest("POST", `/api/host/clips/${c.id}/poster`, { shape: s, key, at, ...(mine ? { upload: true } : theirs ? { frames: toSend(framesNow(s)) } : {}) });
        } finally { if (l && l !== clip) drop(l); }
      }
      if (!remaking.length) return;
      // Last: a clip that's being remade doesn't take a new thumbnail.
      setStep(saving.length + 1);
      try {
        for (const s of remaking) {
          const frames = framesNow(s);
          await apiRequest("PUT", `/api/host/clips/${c.id}/framing`, { shape: s, view: count === 2 ? "both" : "speaker", frames: same(frames, oursOf(s)) ? null : toSend(frames), remake: !many });
        }
        // Two shapes: both framings are kept first, then the clip is made once with them, the way "Update clip" makes it.
        if (many) await apiRequest("POST", `/api/host/clips/${c.id}/text`, { title: c.title, subtitle: c.subtitle, captionStyle: styleOf(c) });
      } catch (e) { throw new NotRemade(saysWhy(e) ?? "Try again in a minute."); }
    },
    onSuccess: () => {
      toast(remaking.length ? { title: many ? "Remaking your videos" : "Remaking your clip", description: many ? "The new vertical and square videos take a few minutes. The old ones stay until they're ready." : `The new ${remaking[0]} video takes a few minutes. The old one stays until it's ready.` }
        : { title: "Thumbnail saved", description: "It's on the clip, and it goes out when you post it." });
      onDone();
    },
    onError: (e) => toast(e instanceof NotRemade
      ? { title: saving.length ? "Thumbnail saved, but the clip wasn't remade" : "The clip wasn't remade", description: e.message, variant: "destructive" }
      : { title: "Couldn't save that thumbnail", description: saysWhy(e) ?? "Your picks are still here. Try again in a minute.", variant: "destructive" }),
    onSettled: () => { setStep(0); void qc.invalidateQueries({ queryKey: ["/api/host/clips"] }); },
  });
  const back = useMutation({
    mutationFn: async () => { for (const s of shapes) await apiRequest("DELETE", `/api/host/clips/${c.id}/poster?shape=${s}`); },
    onSuccess: () => { toast({ title: "Back to our pick" }); onDone(); },
    onError: () => toast({ title: "Couldn't change that", description: "Try again in a minute.", variant: "destructive" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["/api/host/clips"] }),
  });
  const busy = save.isPending || back.isPending;
  busyNow.current = busy;

  const note = poster?.cut?.length ? "Your moment was trimmed off, so we went back to our pick."
    : poster?.changed?.length ? "The clip was updated after you made this thumbnail. Save it again to put it back on." : "";
  const [w, h] = SIZE[shape];
  const box = personBox(split, who === 1 ? 1 : 0, top);
  const twoPeople = shapes.some((s) => splitOf(s));
  const people = adjusting ? (shape === "vertical" ? (["Top", "Bottom"] as const) : (["Left", "Right"] as const)) : (split ? split.axis === "x" : shape === "wide") ? (["Left", "Right"] as const) : (["Top", "Bottom"] as const);
  const seg = (on: boolean) => `min-h-[36px] flex-1 rounded-sm px-2 text-[13px] font-semibold ${on ? "bg-[#053877] text-white dark:bg-white dark:text-[#04102b]" : "text-foreground hover:bg-background"}`;
  const drag = useRef<{ id: number; x: number; y: number; f: Frame; on: boolean } | null>(null);
  const round = "flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border hover:bg-muted disabled:opacity-40";
  const canAdjust = adjusting && !!orig && ready;
  const cur = canAdjust ? framesNow(shape)[p] : null;
  const [near, far] = canAdjust ? range(p) : [0.5, 1];
  /** The slider goes by how much closer it looks, so every step is the same size: 0 is all the way out. */
  const zoomed = cur ? Math.round((Math.log(far / cur.h) / Math.log(far / near)) * 100) : 0;
  const zoom = (by: number) => { if (cur) place(p, { ...cur, h: cur.h * by }); };
  const keys = (i: 0 | 1, e: React.KeyboardEvent) => {
    const f = framesNow(shape)[i], k = cutOf(f, rooms(shape)[i], panels(shape, count)[i], size), dx = (k.w / size.w) * 0.03, dy = (k.h / size.h) * 0.03;
    // The picture goes the way the arrow points, like a drag.
    const to: Record<string, Frame> = {
      ArrowLeft: { ...f, x: f.x + dx }, ArrowRight: { ...f, x: f.x - dx }, ArrowUp: { ...f, y: f.y + dy }, ArrowDown: { ...f, y: f.y - dy },
      "+": { ...f, h: f.h / 1.06 }, "=": { ...f, h: f.h / 1.06 }, "-": { ...f, h: f.h * 1.06 }, _: { ...f, h: f.h * 1.06 },
    };
    if (!to[e.key] || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault(); setWho(i); (e.key.startsWith("Arrow") ? shift : place)(i, to[e.key]);
  };
  if (failed) return (
    <div className="rounded-md border border-border p-4 text-sm" data-testid="clip-picture-failed">
      <p>We couldn't open this clip's video.</p>
      <Button type="button" variant="outline" className="mt-3 rounded-md" onClick={() => setAgain((n) => n + 1)}>Try again</Button>
    </div>
  );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,11fr)_minmax(0,10fr)] sm:gap-6">
      {/* One area for every shape: the picture fits inside it, whole, so nothing else moves when they switch (Andrew, 23 Dec). */}
      <div className="flex h-[min(33vh,20rem)] items-center justify-center rounded-md bg-muted [container-type:size] sm:h-[min(60vh,28rem)]" data-testid="clip-picture-stage">
      <div className="relative shrink-0 overflow-hidden rounded-md bg-black" style={{ width: `min(100cqw, calc(100cqh * ${w / h}))`, aspectRatio: `${w} / ${h}` }}>
        <canvas ref={canvas} width={w} height={h} role="img" aria-label="The clip's picture" className="block h-full w-full" data-testid="clip-picture-canvas" />
        {/* Whose moment they're choosing: a line round that person. */}
        {split && !mine && !adjusting && who !== "both" && <span className="pointer-events-none absolute border-2 border-[#F0A71F]" style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${box[2] * 100}%`, height: `${box[3] * 100}%` }} aria-hidden />}
        {split && !mine && !adjusting && ([0, 1] as const).map((p) => { const b = personBox(split, p, top); return <button key={p} type="button" onClick={() => setWho(p)} aria-label={`Choose the ${people[p].toLowerCase()} person's moment`} className="absolute" style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` }} data-testid={`clip-picture-person-${p}`} />; })}
        {canAdjust && panels(shape, count).map((b, k) => {
          const i = k as 0 | 1, on = p === i;
          return (
            <div key={i} role="group" tabIndex={0} aria-label={`${count === 2 ? `${people[i]} person's picture` : "The picture"}. Arrow keys move it, plus and minus zoom.`}
              onPointerDown={(e) => { if (busy || drag.current) return; setWho(i); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, f: framesNow(shape)[i], on: false }; }}
              onPointerMove={(e) => {
                const g = drag.current;
                if (!g || g.id !== e.pointerId) return;
                const x = e.clientX - g.x, y = e.clientY - g.y;
                // A tap picks the person, and a finger is never quite still.
                if (!g.on && Math.hypot(x, y) < 4) return;
                g.on = true;
                const cut = cutOf(g.f, rooms(shape)[i], b, size), r = e.currentTarget.getBoundingClientRect();
                shift(i, { ...g.f, x: g.f.x - (x / r.width) * (cut.w / size.w), y: g.f.y - (y / r.height) * (cut.h / size.h) });
              }}
              onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
              onKeyDown={(e) => keys(i, e)}
              className={`absolute cursor-grab touch-none select-none outline-none active:cursor-grabbing ${on ? "border-2 border-[#F0A71F] focus-visible:border-4" : "bg-black/45 focus-visible:border-2 focus-visible:border-white"}`}
              style={{ left: `${(b.x / w) * 100}%`, top: `${(b.y / h) * 100}%`, width: `${(b.w / w) * 100}%`, height: `${(b.h / h) * 100}%` }} data-testid={`clip-adjust-person-${i}`}>
              {on && <span className="pointer-events-none absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white" aria-hidden><Move className="h-4 w-4" /></span>}
            </div>
          );
        })}
        {(showPlaced || adjusting ? !ready && !noOrig : !clip) && !mine && <span className="absolute inset-0 flex items-center justify-center text-white"><Loader2 className="h-6 w-6 animate-spin" /></span>}
      </div>
      </div>
      <div className="flex min-w-0 flex-col gap-4 sm:h-full">
        {shapes.length > 1 && (
          <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="Which shape">
            {shapes.map((s) => <button key={s} type="button" onClick={() => setShape(s)} disabled={busy} aria-pressed={shape === s} className={seg(shape === s)} data-testid={`clip-picture-shape-${s}`}>{NAME[s]}</button>)}
          </div>
        )}
        {onAdjust && mine && <p className="text-pretty text-[13px]" data-testid="clip-adjust-mine">Adjust works on the clip's own picture. <button type="button" onClick={() => setMine(null)} disabled={busy} className="font-semibold text-[#053877] hover:underline disabled:opacity-50 dark:text-[#8fb5e8]">Use that instead</button></p>}
        {adjusting && noOrig && (
          <div className="rounded-md border border-border p-3 text-[13px]" data-testid="clip-adjust-failed">
            <p className="text-pretty">We couldn't open the recording this clip came from.</p>
            <button type="button" onClick={() => { setNoOrig(false); if (!src) setTries((n) => n + 1); }} className="mt-1.5 min-h-[32px] font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]">Try again</button>
          </div>
        )}
        {adjusting && !noOrig && (
          <>
            {count === 2 && (
              <div>
                <p className="mb-1.5 text-[13px] font-semibold">Whose picture?</p>
                <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="Whose picture">
                  {people.map((n, i) => <button key={n} type="button" onClick={() => setWho(i as 0 | 1)} disabled={busy} aria-pressed={p === i} className={seg(p === i)} data-testid={`clip-adjust-who-${i}`}>{n}</button>)}
                </div>
              </div>
            )}
            <div className="min-w-0">
              <p className="mb-1.5 flex min-h-[20px] items-baseline justify-between gap-2 text-[13px]">
                <span className="font-semibold">Zoom</span>
                {canAdjust && !same(framesNow(shape), oursOf(shape)) && <button type="button" onClick={reset} disabled={busy} className="flex items-center gap-1 font-semibold text-[#053877] hover:underline disabled:opacity-50 dark:text-[#8fb5e8]" data-testid="clip-adjust-reset"><RotateCcw className="h-3.5 w-3.5" /> Reset</button>}
              </p>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => zoom(1.06)} disabled={busy || !cur || zoomed <= 0} aria-label="Zoom out" className={round} data-testid="clip-adjust-out"><Minus className="h-4 w-4" /></button>
                <input type="range" min={0} max={100} value={zoomed} onChange={(e) => { if (cur) place(p, { ...cur, h: far * Math.pow(near / far, Number(e.target.value) / 100) }); }} disabled={busy || !cur} aria-label="Zoom" aria-valuetext={`${zoomed} percent`} className="mv-range min-w-0 flex-1 bg-muted" data-testid="clip-adjust-zoom" />
                <button type="button" onClick={() => zoom(1 / 1.06)} disabled={busy || !cur || zoomed >= 100} aria-label="Zoom in" className={round} data-testid="clip-adjust-in"><Plus className="h-4 w-4" /></button>
              </div>
            </div>
            {canAdjust && canRemake(shape) && (
              <label className="flex cursor-pointer items-start gap-2.5 text-[13px]" data-testid="clip-adjust-remake">
                <Checkbox checked={!skip.includes(shape)} onCheckedChange={(v) => setSkip((l) => (v === true ? l.filter((s) => s !== shape) : [...l, shape]))} disabled={busy} className="mt-0.5" />
                <span><span className="font-semibold">Use this for the {shape} clip too</span>
                  <span className="block text-pretty text-muted-foreground">{skip.includes(shape) ? "Only the thumbnail changes." : "We remake that video, which takes a few minutes. The old one stays until the new one is ready."}</span></span>
              </label>
            )}
            {/* Never nothing there: why the video can't take it. */}
            {canAdjust && !canRemake(shape) && <p className="text-pretty text-[13px] text-muted-foreground" data-testid="clip-adjust-cuts">{shape === "wide" ? "The wide video always shows the whole recording, so this changes its thumbnail only."
              : src?.cuts ? "This clip switches between cameras, so this changes the thumbnail and not the video."
              : cuts === null ? "Checking if the video can change too…"
              : "This clip may switch between cameras, so this changes the thumbnail and not the video."}</p>}
          </>
        )}
        {note && !mine && !onAdjust && <p className="text-pretty text-[13px]" data-testid="clip-picture-note">{note}</p>}
        {mine && !onAdjust && (
          <div data-testid="clip-picture-mine">
            <p className="text-[13px] font-semibold">Your picture</p>
            <p className="mt-0.5 text-pretty text-[13px] text-muted-foreground">It fills the frame, so the edges may be cut off{shapes.length > 1 ? ". Check each shape above." : "."}</p>
          </div>
        )}
        {/* Kept in place on a shape that shows both together: one moment there is both people's. */}
        {twoPeople && !mine && !adjusting && (
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Whose picture?</p>
            <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="Whose picture">
              {people.map((n, i) => <button key={n} type="button" onClick={() => setWho(i as 0 | 1)} disabled={busy || !split} aria-pressed={!!split && who === i} className={`${seg(!!split && who === i)} ${split ? "" : "opacity-40"}`} data-testid={`clip-picture-who-${i}`}>{n}</button>)}
              <button type="button" onClick={() => setWho("both")} disabled={busy} aria-pressed={!split || who === "both"} className={seg(!split || who === "both")} data-testid="clip-picture-who-both">Both</button>
            </div>
          </div>
        )}
        {!mine && !adjusting && <div className="min-w-0">
          <p className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]"><span className="font-semibold">Moment</span><span className="tabular-nums text-muted-foreground" data-testid="clip-picture-time">{clock(now)}</span></p>
          <div className="flex h-14 gap-0.5 overflow-hidden rounded-sm bg-muted" data-testid="clip-picture-strip">
            {Array.from({ length: STRIP }, (_, i) => strip[i]).map((f, i) => !f ? <span key={i} className="min-w-0 flex-1" /> : (
              <button key={f.t} type="button" onClick={() => move(f.t)} disabled={busy} aria-label={`Go to ${clock(f.t)}`} className="relative min-w-0 flex-1 overflow-hidden bg-black">
                <Crop src={f.src} box={split && who !== "both" ? box : [0, top, 1, 1 - top]} ratio={w / h} />
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button type="button" onClick={() => move(now - 0.2)} disabled={busy || !clip} aria-label="A little earlier" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border hover:bg-muted" data-testid="clip-picture-earlier"><ChevronLeft className="h-4 w-4" /></button>
            <input type="range" min={0} max={Math.max(0.1, d - 0.1)} step={0.1} value={now} onChange={(e) => move(Number(e.target.value))} disabled={busy || !clip} aria-label="Moment in the clip" aria-valuetext={clock(now)} className="mv-range min-w-0 flex-1 bg-muted" data-testid="clip-picture-slider" />
            <button type="button" onClick={() => move(now + 0.2)} disabled={busy || !clip} aria-label="A little later" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border hover:bg-muted" data-testid="clip-picture-later"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <p className="mt-2 text-pretty text-[13px] text-muted-foreground">Eyes shut? Press an arrow to move a blink's length.</p>
        </div>}
        {!onAdjust && <div className="flex flex-wrap gap-x-5 gap-y-1 max-sm:order-first max-sm:-my-1.5 max-sm:justify-center text-[13px] font-semibold text-[#053877] dark:text-[#8fb5e8]">
          <label className={`relative flex min-h-[32px] cursor-pointer items-center gap-1.5 hover:underline focus-within:underline ${busy ? "pointer-events-none opacity-50" : ""}`} data-testid="clip-picture-upload">
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
            <Upload className="h-4 w-4" /> {mine ? "Upload another" : "Upload your own"}
          </label>
          {mine && <button type="button" onClick={() => setMine(null)} disabled={busy} className="min-h-[32px] hover:underline disabled:opacity-50" data-testid="clip-picture-moment">Pick a moment instead</button>}
        </div>}
        {/* On a phone the button stays in view, at the bottom of the window. */}
        <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t border-border bg-background px-6 pb-4 pt-3 sm:static sm:m-0 sm:mt-auto sm:border-0 sm:p-0" data-testid="clip-picture-actions">
          {poster?.by === "host" && !onAdjust && <button type="button" onClick={() => back.mutate()} disabled={busy} className="mr-auto text-[13px] font-semibold text-[#053877] hover:underline disabled:opacity-50 dark:text-[#8fb5e8]" data-testid="clip-picture-back">Go back to our pick</button>}
          <Button type="button" onClick={() => save.mutate()} disabled={busy || (!mine && ((!saving.length && !remaking.length) || (needOrig && !orig && !noOrig) || (saving.length > 0 && !clip)))} className="gap-2 rounded-md bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="clip-picture-save">
            {save.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> {step > saving.length ? many ? "Starting the new videos…" : "Starting the new video…" : `Saving ${step || 1} of ${saving.length || 1}…`}</> : remaking.length ? "Save and remake clip" : "Use this thumbnail"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** One part of a still, filling its tile: whoever they're choosing for, big enough to see their eyes. */
function Crop({ src, box: [x, y, w, h], ratio }: { src: string; box: [number, number, number, number]; ratio: number }) {
  const tile = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState<[number, number]>([40, 56]);
  useEffect(() => { const e = tile.current; if (e) setSize([e.clientWidth, e.clientHeight]); }, [w, h]);
  const scale = Math.max(size[0] / (w * ratio), size[1] / h); // height of the whole still, so the part covers the tile
  const H = scale, W = scale * ratio;
  return (
    <span ref={tile} className="absolute inset-0 block overflow-hidden">
      <img src={src} alt="" className="absolute max-w-none" style={{ height: H, width: W, left: size[0] / 2 - (x + w / 2) * W, top: size[1] / 2 - (y + h / 2) * H }} />
    </span>
  );
}
