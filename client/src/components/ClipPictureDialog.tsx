import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Loader2, Upload } from "lucide-react";
import type { ClipRow } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";
import { uploadToStorage } from "@/lib/upload";
import { useToast } from "@/hooks/use-toast";
import { CLIP_SHAPES, captionBand, captionLook, personBox, readPoster, shapeFile, splitFor, type ClipShape, type PosterSplit } from "@/lib/clipPoster";

const SIZE: Record<ClipShape, [number, number]> = { vertical: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
const NAME: Record<ClipShape, string> = { vertical: "Vertical", square: "Square", wide: "Wide" };
const STRIP = 9;
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

type Loaded = { shape: ClipShape; el: HTMLVideoElement; d: number };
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

/** "Create thumbnail" until the host has picked one, then "Change thumbnail" (Andrew via PM, 23 Dec: one name, wherever it opens from). */
export const thumbnailLabel = (c: ClipRow) => (readPoster(c)?.by === "host" ? "Change thumbnail" : "Create thumbnail");

/**
 * "Create thumbnail": slide through the clip and pick what people see before it plays. With two people, each has their own
 * moment, because they're rarely both looking up at once. The same moments go on every shape the clip has.
 */
export function ClipPictureDialog({ c, open, onOpenChange, from }: { c: ClipRow; open: boolean; onOpenChange: (v: boolean) => void; /** Open on this moment (seconds in): where they paused in Trim this clip. */ from?: number }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94vh] gap-3 overflow-y-auto sm:max-w-3xl" data-testid="clip-picture">
        <DialogHeader>
          <DialogTitle>{thumbnailLabel(c)}</DialogTitle>
          <DialogDescription>What people see before the clip plays. It saves on its own, and the video doesn't change.</DialogDescription>
        </DialogHeader>
        {open && <Picker key={c.id} c={c} from={from} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Picker({ c, onDone, from }: { c: ClipRow; onDone: () => void; from?: number }) {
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
  const [touched, setTouched] = useState(from !== undefined || !!poster?.changed?.some((s) => !poster.cut?.includes(s)));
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
  want.current = split ? pair : [one, one];
  useEffect(() => { frames.current.clear(); }, [clip]);
  useEffect(() => { if (mine && canvas.current) cover(canvas.current, mine); }, [mine, shape, clip]);
  useEffect(() => {
    if (mine || !clip || clip.shape !== shape || drawing.current) return;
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
          if (canvas.current && !mineNow.current) join(canvas.current, fa, fb, split, captionBand(shape, look));
          if (want.current[0] === a && want.current[1] === b) break;
        }
      } catch { /* a slow seek: the next move draws it */ }
      drawing.current = false;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip, shape, pair, one, split?.at, mine]);

  const d = clip?.d || Math.max(1, c.endSec - c.startSec);
  const move = (t: number) => {
    const v = Math.max(0, Math.min(Math.round(t * 10) / 10, Math.floor((d - 0.1) * 10) / 10));
    setTouched(true);
    if (!split) return setOwn(v);
    setPair(([a, b]) => (who === "both" ? [v, v] : who === 0 ? [v, b] : [a, v]));
  };

  const [step, setStep] = useState(0);
  const save = useMutation({
    mutationFn: async () => {
      for (let i = 0; i < shapes.length; i++) {
        const s = shapes[i], sp = splitOf(s);
        setStep(i + 1);
        const l = mine ? null : clip?.shape === s ? clip : await load(c.id, s);
        try {
          // A shape that shows them together takes the moment set for it, else the first person's.
          const at = sp ? pair : [own ?? (poster?.[s]?.split ? pair[0] : poster?.[s]?.at?.[0] ?? pair[0])];
          const [w, h] = SIZE[s], out = document.createElement("canvas"); out.width = w; out.height = h;
          if (mine) cover(out, mine);
          else {
            const a = await frameAt(l!, at[0]);
            join(out, a, sp && at[1] !== at[0] ? await frameAt(l!, at[1]) : a, sp, captionBand(s, look));
          }
          const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/jpeg", 0.9));
          if (!blob) throw new Error("");
          const key = await uploadToStorage(new File([blob], `clip-${s}.jpg`, { type: "image/jpeg" }), () => {});
          await apiRequest("POST", `/api/host/clips/${c.id}/poster`, { shape: s, key, at });
        } finally { if (l && l !== clip) drop(l); }
      }
    },
    onSuccess: () => { toast({ title: "Thumbnail saved", description: "It's on the clip, and it goes out when you post it." }); onDone(); },
    onError: () => toast({ title: "Couldn't save that thumbnail", description: "Your picks are still here. Try again in a minute.", variant: "destructive" }),
    onSettled: () => { setStep(0); void qc.invalidateQueries({ queryKey: ["/api/host/clips"] }); },
  });
  const back = useMutation({
    mutationFn: async () => { for (const s of shapes) await apiRequest("DELETE", `/api/host/clips/${c.id}/poster?shape=${s}`); },
    onSuccess: () => { toast({ title: "Back to our pick" }); onDone(); },
    onError: () => toast({ title: "Couldn't change that", description: "Try again in a minute.", variant: "destructive" }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["/api/host/clips"] }),
  });
  const busy = save.isPending || back.isPending;

  const note = poster?.cut?.length ? "Your moment was trimmed off, so we went back to our pick."
    : poster?.changed?.length ? "The clip was updated after you made this thumbnail. Save it again to put it back on." : "";
  const [w, h] = SIZE[shape];
  const box = personBox(split, who === 1 ? 1 : 0, top);
  const twoPeople = shapes.some((s) => splitOf(s));
  const people = (split ? split.axis === "x" : shape === "wide") ? (["Left", "Right"] as const) : (["Top", "Bottom"] as const);
  const seg = (on: boolean) => `min-h-[36px] flex-1 rounded-sm px-2 text-[13px] font-semibold ${on ? "bg-[#053877] text-white dark:bg-white dark:text-[#04102b]" : "text-foreground hover:bg-background"}`;
  if (failed) return (
    <div className="rounded-md border border-border p-4 text-sm" data-testid="clip-picture-failed">
      <p>We couldn't open this clip's video.</p>
      <Button type="button" variant="outline" className="mt-3 rounded-md" onClick={() => setAgain((n) => n + 1)}>Try again</Button>
    </div>
  );
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-[minmax(0,11fr)_minmax(0,10fr)] sm:gap-6">
      {/* One area for every shape: the picture fits inside it, whole, so nothing else moves when they switch (Andrew, 23 Dec). */}
      <div className="flex h-[min(38vh,20rem)] items-center justify-center rounded-md bg-muted [container-type:size] sm:h-[min(60vh,28rem)]" data-testid="clip-picture-stage">
      <div className="relative shrink-0 overflow-hidden rounded-md bg-black" style={{ width: `min(100cqw, calc(100cqh * ${w / h}))`, aspectRatio: `${w} / ${h}` }}>
        <canvas ref={canvas} width={w} height={h} role="img" aria-label="The clip's picture" className="block h-full w-full" data-testid="clip-picture-canvas" />
        {/* Whose moment they're choosing: a line round that person. */}
        {split && !mine && who !== "both" && <span className="pointer-events-none absolute border-2 border-[#F0A71F]" style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${box[2] * 100}%`, height: `${box[3] * 100}%` }} aria-hidden />}
        {split && !mine && ([0, 1] as const).map((p) => { const b = personBox(split, p, top); return <button key={p} type="button" onClick={() => setWho(p)} aria-label={`Choose the ${people[p].toLowerCase()} person's moment`} className="absolute" style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` }} data-testid={`clip-picture-person-${p}`} />; })}
        {!clip && !mine && <span className="absolute inset-0 flex items-center justify-center text-white"><Loader2 className="h-6 w-6 animate-spin" /></span>}
      </div>
      </div>
      <div className="flex min-w-0 flex-col gap-4 sm:h-full">
        {shapes.length > 1 && (
          <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="Which shape">
            {shapes.map((s) => <button key={s} type="button" onClick={() => setShape(s)} disabled={busy} aria-pressed={shape === s} className={seg(shape === s)} data-testid={`clip-picture-shape-${s}`}>{NAME[s]}</button>)}
          </div>
        )}
        {note && !mine && <p className="text-pretty text-[13px]" data-testid="clip-picture-note">{note}</p>}
        {mine && (
          <div data-testid="clip-picture-mine">
            <p className="text-[13px] font-semibold">Your picture</p>
            <p className="mt-0.5 text-pretty text-[13px] text-muted-foreground">It fills the frame, so the edges may be cut off{shapes.length > 1 ? ". Check each shape above." : "."}</p>
          </div>
        )}
        {/* Kept in place on a shape that shows both together: one moment there is both people's. */}
        {twoPeople && !mine && (
          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Whose picture?</p>
            <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="Whose picture">
              {people.map((n, i) => <button key={n} type="button" onClick={() => setWho(i as 0 | 1)} disabled={busy || !split} aria-pressed={!!split && who === i} className={`${seg(!!split && who === i)} ${split ? "" : "opacity-40"}`} data-testid={`clip-picture-who-${i}`}>{n}</button>)}
              <button type="button" onClick={() => setWho("both")} disabled={busy} aria-pressed={!split || who === "both"} className={seg(!split || who === "both")} data-testid="clip-picture-who-both">Both</button>
            </div>
          </div>
        )}
        {!mine && <div className="min-w-0">
          <p className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]"><span className="font-semibold">Pick a moment</span><span className="tabular-nums text-muted-foreground" data-testid="clip-picture-time">{clock(now)}</span></p>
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
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] font-semibold text-[#053877] dark:text-[#8fb5e8]">
          <label className={`relative flex min-h-[32px] cursor-pointer items-center gap-1.5 hover:underline focus-within:underline ${busy ? "pointer-events-none opacity-50" : ""}`} data-testid="clip-picture-upload">
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
            <Upload className="h-4 w-4" /> {mine ? "Upload another" : "Upload your own"}
          </label>
          {mine && <button type="button" onClick={() => setMine(null)} disabled={busy} className="min-h-[32px] hover:underline disabled:opacity-50" data-testid="clip-picture-moment">Pick a moment instead</button>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 sm:mt-auto">
          {poster?.by === "host" && <button type="button" onClick={() => back.mutate()} disabled={busy} className="mr-auto text-[13px] font-semibold text-[#053877] hover:underline disabled:opacity-50 dark:text-[#8fb5e8]" data-testid="clip-picture-back">Go back to our pick</button>}
          <Button type="button" onClick={() => save.mutate()} disabled={busy || (!mine && (!clip || !touched))} className="gap-2 rounded-md bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="clip-picture-save">
            {save.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving {step || 1} of {shapes.length}…</> : "Use this thumbnail"}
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
