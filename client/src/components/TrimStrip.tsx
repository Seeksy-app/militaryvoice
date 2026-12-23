import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ArrowLeftToLine, ArrowRightToLine, ChevronsLeft, ChevronsRight, Scissors, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";

// Whole seconds down, as the player shows them (21:59, not 22:00).
const hms = (sec: number) => {
  const s = Math.max(0, Math.floor(sec + 0.001));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};
/** Ruler labels: "10s" under a minute, "1:30" after, like Canva's. */
const tick = (sec: number) => (sec < 60 ? `${sec}s` : hms(sec));
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800];

type Drag = { kind: "start" | "end" | "move" | "head" | "cs" | "ce" | "cm"; x0: number; s0: number; e0: number; t0?: number; knob?: boolean; i?: number; pick?: boolean };
export type Cut = [number, number];
export type Suggestion = { from: number; to: number; reason: string };

/**
 * The episode's timeline, under the player, like Canva's: a ruler, a strip of
 * frames, gold handles on what's kept, and a playhead. Drag a handle and the
 * player shows that frame; drag the playhead (or anywhere on the ruler) and it
 * scrubs; drag the middle to slide the selection. Zoom in to cut to the
 * second; the view follows the playhead while it plays. A focused handle
 * nudges with the arrow keys (a second, or five with Shift).
 */
export function TrimStrip({ videoRef, duration, time, start, end, onChange, minLen = 1, maxLen, ghost = false, tone = "gold", cut, extra, flags = true, cuts = [], onCuts, suggestions = [], actions, pendingCut, trimming = true, onTrimming, splits = [], selected = null, onPick, onDelete, onSplit, canSplit = false, marked = null, segs, lead, tail }: {
  videoRef: React.RefObject<HTMLVideoElement>;
  duration: number;
  /** Where the player is. */
  time: number;
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  minLen?: number;
  maxLen?: number;
  /** A suggested selection, drawn faintly until it's touched. */
  ghost?: boolean;
  /** Gold for trimming the episode, violet for a clip: two jobs that never look alike. */
  tone?: "gold" | "violet";
  /** The ✂ on the playhead, Canva's Split: click it to cut at the playhead. */
  cut?: { before: string; after: string; onBefore: (t: number) => void; onAfter: (t: number) => void };
  /** More controls for the zoom row (Focus). */
  extra?: React.ReactNode;
  /** "Start 0:10" / "End 21:59" flags riding the edges, to grab. */
  flags?: boolean;
  /** Sections taken out of the middle: red, each with edges to drag and a ✕. */
  cuts?: Cut[];
  onCuts?: (cuts: Cut[]) => void;
  /** Cuts the AI recommends: dotted red until accepted or dismissed. */
  suggestions?: Suggestion[];
  /** The job's own buttons, on the left of the timeline's toolbar (Cut before here…). */
  actions?: ReactNode;
  /** A cut being chosen: from where it was started to the playhead, drawn as it grows. */
  pendingCut?: [number, number] | null;
  /** Canva's Trim: the ends' handles show only while trimming (always, for a clip). */
  trimming?: boolean;
  /** Asked to trim (the zoom-to-an-end buttons): turn trimming on. */
  onTrimming?: () => void;
  /** Canva's Split: where the episode has been split into pieces. */
  splits?: number[];
  /** The piece that's picked, outlined, with Delete over it. */
  selected?: [number, number] | null;
  /** A click (not a drag) on the frames, at this time. */
  onPick?: (t: number) => void;
  onDelete?: () => void;
  /** Canva's pop-up Split: once the playhead has been moved, a Split beside its knob. */
  onSplit?: () => void;
  canSplit?: boolean;
  /** A clip marked with the buttons, not dragged: its start, and its end once it's set. Drawn, not grabbable. */
  marked?: { from: number; to: number | null } | null;
  /** The edit as it stands: only these parts of the source, end to end. What's cut is gone from the strip, as in Canva. */
  segs?: [number, number][];
  /** Tiles at either end of the strip (the intro and the outro), outside the zoomed timeline. */
  lead?: ReactNode;
  tail?: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const cells = useRef(new Map<number, HTMLCanvasElement>());
  const cache = useRef(new Map<number, HTMLCanvasElement>());
  const grabber = useRef<HTMLVideoElement | null>(null);
  const [scrollX, setScrollX] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(800);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [playing, setPlaying] = useState(false);
  const [hint, setHint] = useState<"" | "start" | "end">("");
  // Where the playhead is being dragged to. The line follows the hand at once;
  // the player catches up (on a long episode each seek takes a moment, and a
  // line drawn at the player's time trailed the mouse and snapped back).
  const [scrub, setScrub] = useState<number | null>(null);
  // The pop-up Split shows after the playhead is moved, until it plays or splits.
  const [moved, setMoved] = useState(false);
  useEffect(() => { if (playing) setMoved(false); }, [playing]);
  const seeking = useRef(false);
  const wanted = useRef<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement)?.closest?.("[data-cut-menu]")) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); window.removeEventListener("scroll", close, true); window.removeEventListener("keydown", esc); };
  }, [menu]);
  const color = tone === "violet" ? "#7c3aed" : "#F0A71F";
  const frame = useRef(0);
  // Source time (what the player plays) and timeline time (what's kept, end to
  // end). With nothing cut they're the same; everything below positions by
  // source time through x(), and reads back source time through toS().
  const kept = segs && segs.length ? segs : null;
  const keptKey = kept ? kept.map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`).join(",") : "";
  const toE = (t: number) => {
    if (!kept) return t;
    let acc = 0;
    for (const [a, b] of kept) { if (t < a) return acc; if (t <= b) return acc + (t - a); acc += b - a; }
    return acc;
  };
  const toS = (u: number) => {
    if (!kept) return u;
    let acc = 0;
    for (const [a, b] of kept) { if (u <= acc + (b - a)) return a + Math.max(0, u - acc); acc += b - a; }
    return kept[kept.length - 1][1];
  };
  const d = kept ? kept.reduce((n, [a, b]) => n + (b - a), 0) : duration || 0;
  const inner = width * zoom;
  const x = (t: number) => (d ? Math.min(inner, Math.max(0, (toE(t) / d) * inner)) : 0);
  // Frames are 96px slots along the (zoomed) timeline; only those on screen are drawn.
  const CELL = 96;
  const slots = Math.max(1, Math.ceil(inner / CELL));
  const first = Math.max(0, Math.floor((scrollX - 8) / CELL) - 2);
  const last = Math.min(slots - 1, Math.ceil((scrollX + width) / CELL) + 2);
  const slotTime = (j: number) => toS(Math.min(d, ((j + 0.5) * CELL * d) / inner));

  // The visible width, for the ruler and how many frames fit.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const size = () => setWidth((el.clientWidth || 816) - 16);
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const on = () => setPlaying(!v.paused);
    v.addEventListener("play", on);
    v.addEventListener("pause", on);
    on();
    return () => { v.removeEventListener("play", on); v.removeEventListener("pause", on); };
  }, [videoRef, d]);

  // Keep the playhead in view while it plays (not while you're dragging).
  useEffect(() => {
    const el = scroller.current;
    if (!el || drag || !playing || zoom === 1) return;
    const px = x(time);
    if (px < el.scrollLeft + 24 || px > el.scrollLeft + el.clientWidth - 24) el.scrollLeft = px - el.clientWidth * 0.2;
  }, [time, playing, drag, zoom]);

  // The frames: a hidden copy of the video seeks to each slot on screen and
  // draws it. Drawing another origin's video onto a canvas is allowed (it just
  // can't be read back). Every frame fetched is kept (to the half second), so
  // zooming or scrolling paints the nearest one at once, then sharpens.
  const src = videoRef.current?.currentSrc || videoRef.current?.src || "";
  useEffect(() => {
    cache.current = new Map();
    if (!src) return;
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata"; // seeks fetch only what each frame needs
    v.playsInline = true;
    v.src = src;
    grabber.current = v;
    return () => { v.removeAttribute("src"); v.load(); grabber.current = null; };
  }, [src]);
  useEffect(() => {
    const vid = grabber.current;
    if (!vid || !d) return;
    let stopped = false;
    const paint = (j: number, img: HTMLCanvasElement) => {
      const c = cells.current.get(j);
      if (!c || !img.width || !img.height) return;
      c.width = CELL * 2;
      c.height = Math.max(40, c.clientHeight * 2);
      const scale = Math.max(c.width / img.width, c.height / img.height);
      const sw = c.width / scale;
      const sh = c.height / scale;
      try { c.getContext("2d")?.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, c.width, c.height); } catch { /* stays dark */ }
    };
    const want = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const keys = Array.from(cache.current.keys());
    if (keys.length) {
      for (const j of want) {
        const t = slotTime(j);
        const k = keys.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
        paint(j, cache.current.get(k)!);
      }
    }
    const timer = setTimeout(async () => {
      const seekTo = (t: number) => new Promise<void>((resolve) => {
        const done = () => { vid.removeEventListener("seeked", done); resolve(); };
        vid.addEventListener("seeked", done);
        setTimeout(done, 5000);
        vid.currentTime = t;
      });
      if (vid.readyState < 1) await new Promise<void>((r) => { vid.addEventListener("loadedmetadata", () => r(), { once: true }); setTimeout(r, 8000); });
      // From the middle of the view outwards.
      const midJ = (first + last) / 2;
      for (const j of [...want].sort((a, b) => Math.abs(a - midJ) - Math.abs(b - midJ))) {
        if (stopped) return;
        const t = slotTime(j);
        const k = Math.round(t * 2) / 2;
        const have = cache.current.get(k);
        if (have) { paint(j, have); continue; }
        await seekTo(t);
        if (stopped) return;
        if (!vid.videoWidth) continue;
        const keep = document.createElement("canvas");
        keep.width = 192;
        keep.height = Math.round((192 * vid.videoHeight) / vid.videoWidth) || 108;
        try { keep.getContext("2d")?.drawImage(vid, 0, 0, keep.width, keep.height); } catch { continue; }
        cache.current.set(k, keep);
        paint(j, keep);
      }
    }, 200);
    return () => { stopped = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, d, first, last, inner, keptKey]);

  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return toS(Math.min(d, Math.max(0, ((clientX - r.left) / r.width) * d)));
  };
  // The player follows whatever you're dragging: one seek at a time, always to
  // the latest spot. Seeks asked for every mouse move queued up behind each
  // other and the picture fell further and further behind.
  const seekNext = () => {
    const vid = videoRef.current;
    const t = wanted.current;
    wanted.current = null;
    if (!vid || t === null) { seeking.current = false; return; }
    seeking.current = true;
    vid.currentTime = t;
    window.clearTimeout(frame.current);
    frame.current = window.setTimeout(seekNext, 1500); // a seek that never reports back
  };
  const show = (t: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    if (!vid.paused) vid.pause();
    wanted.current = t;
    if (!seeking.current) seekNext();
  };
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    const done = () => { window.clearTimeout(frame.current); seekNext(); };
    vid.addEventListener("seeked", done);
    return () => vid.removeEventListener("seeked", done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRef, d]);
  // Let go: the line hands back to the player once it has caught up.
  useEffect(() => {
    if (scrub === null || drag) return;
    if (Math.abs(time - scrub) < 0.35) { setScrub(null); return; }
    const t = setTimeout(() => setScrub(null), 2500);
    return () => clearTimeout(t);
  }, [scrub, drag, time]);
  const head = scrub ?? time;

  const apply = (kind: Drag["kind"], s: number, e: number) => {
    if (kind === "start") {
      s = Math.min(s, e - minLen);
      if (maxLen) s = Math.max(s, e - maxLen);
      s = Math.max(0, s);
      onChange(s, e);
      show(s);
    } else if (kind === "end") {
      e = Math.max(e, s + minLen);
      if (maxLen) e = Math.min(e, s + maxLen);
      e = Math.min(d, e);
      onChange(s, e);
      show(e);
    } else if (kind === "move") {
      const len = e - s;
      s = Math.min(Math.max(0, s), d - len);
      onChange(s, s + len);
      show(s);
    }
  };

  const down = (kind: Drag["kind"]) => (ev: React.PointerEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    setDrag({ kind, x0: ev.clientX, s0: start, e0: end, pick: kind === "head" && (ev.currentTarget as HTMLElement).dataset.pick === "1" });
    if (kind === "start" || kind === "end") setHint("");
    if (kind === "head") { const t = timeAt(ev.clientX); setScrub(t); show(t); }
  };
  const downCut = (kind: "cs" | "ce" | "cm", i: number) => (ev: React.PointerEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    setDrag({ kind, x0: ev.clientX, s0: cuts[i][0], e0: cuts[i][1], i });
  };
  const setCut = (i: number, a: number, b: number) => {
    if (!onCuts) return;
    onCuts(cuts.map((c, j) => (j === i ? [a, b] : c)));
  };
  // The knob: a click opens the ✂ menu; a drag moves the playhead from where it was (no jump).
  const downKnob = (ev: React.PointerEvent) => {
    ev.stopPropagation();
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    setDrag({ kind: "head", x0: ev.clientX, s0: start, e0: end, t0: head, knob: true });
    setScrub(head);
  };
  const move = (ev: React.PointerEvent) => {
    if (!drag) return;
    // Dragging into either edge of a zoomed timeline scrolls it along.
    const el = scroller.current;
    if (el && zoom > 1) {
      const r = el.getBoundingClientRect();
      if (ev.clientX > r.right - 32) el.scrollLeft += 14;
      else if (ev.clientX < r.left + 32) el.scrollLeft -= 14;
    }
    const t = drag.knob && drag.t0 != null
      ? toS(Math.min(d, Math.max(0, toE(drag.t0) + ((ev.clientX - drag.x0) / track.current!.getBoundingClientRect().width) * d)))
      : timeAt(ev.clientX);
    if (drag.kind === "head") { setScrub(t); show(t); }
    else if (drag.kind === "cs" && drag.i != null) { const a = Math.max(start, Math.min(t, drag.e0 - 0.5)); setCut(drag.i, a, drag.e0); show(a); }
    else if (drag.kind === "ce" && drag.i != null) { const b = Math.min(end, Math.max(t, drag.s0 + 0.5)); setCut(drag.i, drag.s0, b); show(b); }
    else if (drag.kind === "cm" && drag.i != null) {
      const len = drag.e0 - drag.s0;
      const dt = ((ev.clientX - drag.x0) / track.current!.getBoundingClientRect().width) * d;
      const a = Math.min(Math.max(start, drag.s0 + dt), end - len);
      setCut(drag.i, a, a + len);
      show(a);
    }
    else if (drag.kind === "start") apply("start", t, drag.e0);
    else if (drag.kind === "end") apply("end", drag.s0, t);
    else {
      const dt = ((ev.clientX - drag.x0) / track.current!.getBoundingClientRect().width) * d;
      apply("move", drag.s0 + dt, drag.e0 + dt);
    }
  };
  const up = (ev: React.PointerEvent) => {
    if (drag?.kind === "head" && onSplit) setMoved(true);
    // A click on the frames picks the piece there; a drag only scrubs.
    if (drag?.pick && onPick && Math.abs(ev.clientX - drag.x0) < 4) onPick(timeAt(ev.clientX));
    if (drag?.knob && cut && Math.abs(ev.clientX - drag.x0) < 4) {
      const r = (ev.target as HTMLElement).getBoundingClientRect();
      videoRef.current?.pause();
      setMenu({ x: r.left + r.width / 2, y: r.bottom + 6 });
    }
    setDrag(null);
  };
  // Arrow keys move the playhead: a second, or five with Shift.
  const keys = (ev: React.KeyboardEvent) => {
    const dir = ev.key === "ArrowLeft" ? -1 : ev.key === "ArrowRight" ? 1 : 0;
    if (!dir || (ev.target as HTMLElement).getAttribute("role") === "slider") return;
    ev.preventDefault();
    const t = toS(Math.min(d, Math.max(0, toE(head) + dir * (ev.shiftKey ? 5 : 1))));
    setScrub(t);
    if (onSplit) setMoved(true);
    show(t);
  };
  const nudge = (kind: "start" | "end") => (ev: React.KeyboardEvent) => {
    const step = ev.shiftKey ? 5 : 1;
    const dir = ev.key === "ArrowLeft" ? -1 : ev.key === "ArrowRight" ? 1 : 0;
    if (!dir) return;
    ev.preventDefault();
    if (kind === "start") apply("start", start + dir * step, end);
    else apply("end", start, end + dir * step);
  };

  // Zoom goes as far as ~20 seconds across the whole width, however long the episode.
  const maxZoom = Math.max(4, d / 20);
  // Zoom around a moment (the playhead by default), so what you're looking at stays put.
  const zoomTo = (z: number, around = time, align: "center" | "left" | "right" = "center") => {
    const el = scroller.current;
    const next = Math.min(maxZoom, Math.max(1, z));
    setZoom(next);
    if (el && d) requestAnimationFrame(() => {
      const px = (toE(around) / d) * width * next + 8;
      el.scrollLeft = align === "left" ? px - 24 : align === "right" ? px - el.clientWidth + 24 : px - el.clientWidth / 2;
    });
  };
  // Dead air at either end: the first or last 30 seconds across the whole width.
  const edge = (which: "start" | "end") => {
    // Trimming shows the whole recording again, so the zoom and scroll wait for that to draw.
    const full = duration || d;
    setZoom(Math.min(Math.max(4, full / 20), Math.max(1, full / 30)));
    onTrimming?.();
    show(which === "start" ? start : end);
    requestAnimationFrame(() => requestAnimationFrame(() => { const el = scroller.current; if (el) el.scrollLeft = which === "start" ? 0 : el.scrollWidth; }));
    setHint(which);
  };

  // A tick every `step` seconds, at least ~80px apart.
  const step = STEPS.find((s) => (d ? (s / d) * inner : 0) >= 80) ?? STEPS[STEPS.length - 1];
  const ticks = d ? Array.from({ length: Math.floor(d / step) + 1 }, (_, i) => i * step) : [];

  const handle = "absolute inset-y-0 z-20 flex w-4 cursor-ew-resize touch-none items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-[#053877] dark:focus-visible:ring-white";

  return (
    <div className="select-none" data-testid="trim-strip">
      {/* The job's actions on the left; how you look at the timeline, as small icons, on the right. */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {actions}
        <div className="ml-auto flex items-center gap-1">
          {(duration || 0) > 60 && tone === "gold" && (
            <>
              <Icon tip="Zoom to the first 30 seconds" onClick={() => edge("start")} testid="trim-edge-start"><ArrowLeftToLine className="h-4 w-4" /></Icon>
              <Icon tip="Zoom to the last 30 seconds" onClick={() => edge("end")} testid="trim-edge-end"><ArrowRightToLine className="h-4 w-4" /></Icon>
            </>
          )}
          <Icon tip="Zoom out" onClick={() => zoomTo(zoom / 2)} disabled={zoom <= 1} testid="trim-zoom-out"><ZoomOut className="h-4 w-4" /></Icon>
          <Icon tip="Zoom in" onClick={() => zoomTo(zoom * 2)} disabled={zoom >= maxZoom} testid="trim-zoom-in"><ZoomIn className="h-4 w-4" /></Icon>
          {extra}
        </div>
      </div>

      {/* On a phone the timeline has the whole width, and the intro and outro sit under it: between them it was 130px, and a
          thumb's width of drag was ten minutes (23 Dec). */}
      <div className="flex items-end max-sm:flex-wrap max-sm:gap-2">
      {lead}
      <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden px-2 pb-1 max-sm:order-first max-sm:basis-full" onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onKeyDown={keys} tabIndex={0} onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}>
        <div ref={track} className="relative" style={{ width: inner }}>
          {/* The ruler: press anywhere on it to grab the playhead. */}
          <div onPointerDown={down("head")} className={`relative cursor-ew-resize touch-none ${cut ? "h-8" : "h-6"}`} data-testid="trim-ruler">
            {ticks.map((t, i) => (
              <div key={t} className="absolute top-0 flex h-full flex-col" style={{ left: d ? (t / d) * inner : 0 }}>
                <span className={`whitespace-nowrap text-[10px] tabular-nums text-muted-foreground ${i === 0 ? "pl-1.5" : (d ? (t / d) * inner : 0) > inner - 24 ? "-translate-x-full" : "-translate-x-1/2"}`}>{tick(t)}</span>
                <span className="mt-auto h-1.5 w-px bg-border" />
              </div>
            ))}
          </div>

          {/* The flags: the edit's two edges, labelled and easy to grab even zoomed out.
              Start reaches right from its edge and End reaches left, unless they'd meet. */}
          {flags && d > 0 && (() => {
            const close = x(end) - x(start) < 170;
            const flag = "absolute top-0.5 z-20 inline-flex h-6 cursor-ew-resize touch-none items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-bold tabular-nums shadow-sm";
            const ink = tone === "violet" ? "text-white" : "text-[#1a1200]";
            return (
              <div className="relative h-7">
                {cuts.map((c, i) => (
                  <div key={`c${i}`} onPointerDown={downCut("cm", i)} className="absolute top-0.5 z-20 inline-flex h-6 -translate-x-1/2 cursor-grab touch-none items-center gap-1 whitespace-nowrap rounded-md bg-red-600 pl-2 text-[11px] font-bold tabular-nums text-white shadow-sm active:cursor-grabbing" style={{ left: (x(c[0]) + x(c[1])) / 2 }} data-testid={`trim-cut-${i}`}>
                    <Scissors className="h-3 w-3" /> {secs(c[1] - c[0])}
                    <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onCuts?.(cuts.filter((_, j) => j !== i))} className="rounded p-1 hover:bg-white/20" aria-label="Keep this section after all"><X className="h-3 w-3" /></button>
                  </div>
                ))}
                {selected && onDelete && (
                  <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={onDelete} className="absolute top-0.5 z-30 inline-flex h-6 -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-md bg-red-600 px-2 text-[11px] font-bold text-white shadow-sm hover:bg-red-700" style={{ left: Math.min(Math.max((x(selected[0]) + x(selected[1])) / 2, 48), inner - 48) }} data-testid="trim-delete">
                    <Trash2 className="h-3 w-3" /> Delete {secs(selected[1] - selected[0])}
                  </button>
                )}
                {marked && (
                  <div className={`${flag} ${ink} pointer-events-none cursor-default ${marked.to === null ? "rounded-bl-none" : "-translate-x-1/2"}`} style={{ left: marked.to === null ? x(marked.from) : Math.min(Math.max((x(marked.from) + x(marked.to)) / 2, 70), inner - 70), backgroundColor: color }} data-testid="clip-marked-flag">
                    {marked.to === null ? `Start ${hms(marked.from)}${head > marked.from + 1 ? ` · ${hms(head - marked.from)}` : ""}` : `${hms(marked.from)} → ${hms(marked.to)} · ${secs(marked.to - marked.from)}`}
                  </div>
                )}
                {!trimming ? null : close ? (
                  // Edges close together: one flag between them (kept inside the timeline) slides the whole thing.
                  <div onPointerDown={down("move")} className={`${flag} ${ink} -translate-x-1/2 cursor-grab ${ghost ? "opacity-70" : ""}`} style={{ left: Math.min(Math.max((x(start) + x(end)) / 2, 58), inner - 58), backgroundColor: color }} data-testid="trim-flag-both">
                    {hms(start)} → {hms(end)}
                  </div>
                ) : (
                  <>
                    <div onPointerDown={down("start")} className={`${flag} ${ink} rounded-bl-none ${ghost ? "opacity-70" : ""}`} style={{ left: x(start), backgroundColor: color }} data-testid="trim-flag-start">
                      Start {hms(start)}
                    </div>
                    <div onPointerDown={down("end")} className={`${flag} ${ink} -translate-x-full rounded-br-none ${ghost ? "opacity-70" : ""}`} style={{ left: x(end), backgroundColor: color }} data-testid="trim-flag-end">
                      End {hms(end)}
                    </div>
                  </>
                )}
              </div>
            );
          })()}

          {/* The frames. */}
          <div onPointerDown={down("head")} data-pick="1" className="relative h-14 cursor-pointer touch-none overflow-hidden rounded-lg bg-[#050d26]">
            <div className="absolute inset-0">
              {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((j) => (
                <canvas
                  key={`${Math.round(inner)}-${j}`}
                  ref={(c) => { if (c) cells.current.set(j, c); else cells.current.delete(j); }}
                  className="absolute inset-y-0 h-full border-r border-black/40"
                  style={{ left: j * CELL, width: Math.min(CELL, inner - j * CELL) }}
                />
              ))}
            </div>
            {kept && kept.slice(1).map(([a]) => (
              <div key={`j${a}`} className="pointer-events-none absolute inset-y-0 z-[12] w-0.5 -translate-x-1/2 bg-white/70" style={{ left: x(a) }} title="A cut" />
            ))}
            {/* What's cut, dimmed. */}
            <div className="pointer-events-none absolute inset-y-0 left-0 bg-black/65" style={{ width: x(start) }} />
            <div className="pointer-events-none absolute inset-y-0 right-0 bg-black/65" style={{ left: x(end) }} />
            {/* The splits, and the piece that's picked. */}
            {splits.map((t) => (
              <div key={`sp${t}`} className="pointer-events-none absolute inset-y-0 z-[17] w-[3px] -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" style={{ left: x(t) }} data-testid="trim-split" />
            ))}
            {selected && (
              <div className="pointer-events-none absolute inset-y-0 z-[18] rounded-md border-[3px] border-white bg-white/15 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]" style={{ left: x(selected[0]), width: Math.max(4, x(selected[1]) - x(selected[0])) }} data-testid="trim-selected" />
            )}
            {/* What's kept: gold edges; drag the middle to slide it. */}
            {trimming && <div
              onPointerDown={down("move")}
              className={`absolute inset-y-0 z-10 cursor-grab touch-none rounded-md border-y-[3px] active:cursor-grabbing ${ghost ? "opacity-50" : ""}`}
              style={{ left: x(start), width: Math.max(0, x(end) - x(start)), borderColor: color }}
              data-testid="trim-kept"
            />}
            {marked && (() => {
              const to = marked.to ?? head;
              return (
                <>
                  {to > marked.from && <div className={`pointer-events-none absolute inset-y-0 z-10 rounded-md border-y-[3px] ${marked.to === null ? "border-dashed bg-violet-500/10" : "bg-violet-500/20"}`} style={{ left: x(marked.from), width: x(maxLen ? Math.min(to, marked.from + maxLen) : to) - x(marked.from), borderColor: color }} data-testid="clip-marked" />}
                  {/* Past the longest a clip can be: red, so it's plain before End here is pressed. */}
                  {marked.to === null && maxLen && to > marked.from + maxLen && <div className="pointer-events-none absolute inset-y-0 z-10 rounded-md border-y-[3px] border-dashed border-red-500 bg-red-500/25" style={{ left: x(marked.from + maxLen), width: x(to) - x(marked.from + maxLen) }} data-testid="clip-marked-over" />}
                  <div className="pointer-events-none absolute inset-y-0 z-[11] w-[3px] -translate-x-1/2 rounded" style={{ left: x(marked.from), backgroundColor: color }} />
                  {marked.to !== null && <div className="pointer-events-none absolute inset-y-0 z-[11] w-[3px] -translate-x-1/2 rounded" style={{ left: x(marked.to), backgroundColor: color }} />}
                </>
              );
            })()}
            {pendingCut && pendingCut[1] > pendingCut[0] && (
              <div className="pointer-events-none absolute inset-y-0 z-[16] border-2 border-dashed border-red-500 bg-red-600/40" style={{ left: x(pendingCut[0]), width: Math.max(2, x(pendingCut[1]) - x(pendingCut[0])) }} data-testid="trim-pending-cut" />
            )}
            {suggestions.map((g, i) => (
              <div key={`sr${i}`} className="pointer-events-none absolute inset-y-0 z-[14] border-2 border-dashed border-red-500 bg-red-500/15" style={{ left: x(g.from), width: Math.max(2, x(g.to) - x(g.from)) }} />
            ))}
            {cuts.map((c, i) => (
              <div key={`cr${i}`} className="absolute inset-y-0 z-[15]" style={{ left: x(c[0]), width: Math.max(4, x(c[1]) - x(c[0])) }}>
                <div onPointerDown={downCut("cm", i)} className="absolute inset-0 cursor-grab touch-none bg-[repeating-linear-gradient(135deg,rgba(220,38,38,0.7)_0_6px,rgba(0,0,0,0.55)_6px_12px)] active:cursor-grabbing" />
                <div onPointerDown={downCut("cs", i)} className="absolute inset-y-0 left-0 w-2.5 cursor-ew-resize touch-none bg-red-600" data-testid={`trim-cut-start-${i}`} />
                <div onPointerDown={downCut("ce", i)} className="absolute inset-y-0 right-0 w-2.5 cursor-ew-resize touch-none bg-red-600" data-testid={`trim-cut-end-${i}`} />
              </div>
            ))}
            {trimming && <><div role="slider" tabIndex={0} aria-label="Start" aria-valuemin={0} aria-valuemax={Math.round(d)} aria-valuenow={Math.round(start)} aria-valuetext={hms(start)}
              onPointerDown={down("start")} onKeyDown={nudge("start")}
              className={`${handle} rounded-l-md ${ghost ? "opacity-60" : ""}`} style={{ left: x(start), backgroundColor: color }} data-testid="trim-handle-start">
              <span className="h-6 w-0.5 rounded bg-[#1a1200]/60" />
            </div>
            <div role="slider" tabIndex={0} aria-label="End" aria-valuemin={0} aria-valuemax={Math.round(d)} aria-valuenow={Math.round(end)} aria-valuetext={hms(end)}
              onPointerDown={down("end")} onKeyDown={nudge("end")}
              className={`${handle} rounded-r-md ${ghost ? "opacity-60" : ""}`} style={{ left: x(end) - 16, backgroundColor: color }} data-testid="trim-handle-end">
              <span className="h-6 w-0.5 rounded bg-[#1a1200]/60" />
            </div></>}
          </div>

          {/* The playhead, over the ruler and the frames; its knob can be dragged. */}
          <div className="pointer-events-none absolute bottom-0 top-0 z-30" style={{ left: x(head) }}>
            {/* The whole line can be grabbed, not just the knob: a wide, invisible handle along it. Not while trimming: it lay over
                the gold Start handle (the playhead opens at 0:00), so the first drag moved the playhead (first-time walk, 23 Dec). */}
            {!trimming && <div onPointerDown={downKnob} className="pointer-events-auto absolute -left-2.5 bottom-0 top-0 w-5 cursor-ew-resize touch-none" data-testid="trim-playhead-grab" />}
            {cut ? (
              <button
                type="button"
                onPointerDown={downKnob}
                title="Click to cut here · drag to move"
                className="pointer-events-auto absolute top-0 flex h-6 w-6 -translate-x-1/2 cursor-pointer touch-none items-center justify-center rounded-full border-2 border-white bg-[#053877] text-white shadow-md hover:scale-110 dark:border-[#053877] dark:bg-white dark:text-[#053877]"
                data-testid="trim-playhead"
              >
                <Scissors className="h-3 w-3" />
              </button>
            ) : (
              <>
                <div onPointerDown={downKnob} className="pointer-events-auto absolute -left-[10px] -top-0.5 h-5 w-5 cursor-grab touch-none rounded-full border-2 border-white bg-[#053877] shadow-md transition-transform hover:scale-110 active:cursor-grabbing dark:border-[#053877] dark:bg-white" data-testid="trim-playhead" />
                {moved && canSplit && onSplit && !drag && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => { onSplit(); setMoved(false); }} aria-label="Split" className={`pointer-events-auto absolute -top-1.5 ${x(head) > inner - 48 ? "right-3" : "left-3"} flex h-7 items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs font-semibold text-foreground shadow-md hover:bg-muted`} data-testid="trim-split-pop">
                        <Scissors className="h-3.5 w-3.5" /> Split
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[14rem] text-xs">Split here, to take out a section</TooltipContent>
                  </Tooltip>
                )}
              </>
            )}
            <div className={`absolute -left-px bottom-0 w-0.5 bg-[#053877] dark:bg-white ${cut ? "top-6" : "top-4"}`} />
          </div>
        </div>
      </div>
      {tail}
      </div>
      {menu && cut && (
        <div data-cut-menu className="fixed z-[70] w-56 -translate-x-1/2 rounded-xl border border-border bg-popover p-1.5 text-sm shadow-lg" style={{ left: menu.x, top: menu.y }} data-testid="trim-cut-menu">
          <p className="px-2 pb-1 pt-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">At {hms(time)}</p>
          <button type="button" onClick={() => { cut.onBefore(time); setMenu(null); setHint(""); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted" data-testid="trim-cut-before">
            <ChevronsLeft className="h-4 w-4" /> {cut.before}
          </button>
          <button type="button" onClick={() => { cut.onAfter(time); setMenu(null); setHint(""); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted" data-testid="trim-cut-after">
            <ChevronsRight className="h-4 w-4" /> {cut.after}
          </button>
        </div>
      )}
      {hint && (
        <p className="mt-1.5 text-xs font-semibold text-[#7a4b00] dark:text-[#F0A71F]" data-testid="trim-hint">
          {hint === "start" ? "Drag the gold handle on the left to where the show should begin." : "Drag the gold handle on the right to where the show should end."}
        </p>
      )}
    </div>
  );
}

/** "11s", or "1:05" past a minute: a cut's length, never mistaken for a time in the episode. */
/** A length as people say it: "45s", or "1:05" past a minute. Shared so a piece reads the same on the strip and the toolbar. */
export function secs(n: number) {
  const t = Math.max(0, Math.round(n));
  return t < 60 ? `${t}s` : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

/** A small round icon button with its name on hover. */
export function Icon({ tip, onClick, disabled, testid, active, children }: { tip: string; onClick: () => void; disabled?: boolean; testid?: string; active?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" onClick={onClick} disabled={disabled} aria-label={tip} className={`flex h-8 w-8 items-center justify-center rounded-full border transition-colors disabled:opacity-40 ${active ? "border-[#053877] bg-[#053877] text-white" : "border-border hover:bg-muted"}`} data-testid={testid}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs">{tip}</TooltipContent>
    </Tooltip>
  );
}
