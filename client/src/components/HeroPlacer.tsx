// Move, Zoom, Fit and Fill for a website's main picture, in a window the shape of the picture's place on the look they're on.
// The site draws it from the same numbers (shared/pictureFit.ts), so what's here is what visitors get.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Minus, Plus, RotateCcw } from "lucide-react";
import { HERO_ZOOM, placePicture, type HeroFit } from "@shared/pictureFit";
import { autoFit, moved, sameFit, zoomed, type Size } from "@/lib/heroPlace";

const ARROWS = [{ key: "ArrowLeft", dx: -1, dy: 0, name: "left", Icon: ArrowLeft }, { key: "ArrowRight", dx: 1, dy: 0, name: "right", Icon: ArrowRight }, { key: "ArrowUp", dx: 0, dy: -1, name: "up", Icon: ArrowUp }, { key: "ArrowDown", dx: 0, dy: 1, name: "down", Icon: ArrowDown }];
const ROUND = "flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border hover:bg-muted disabled:opacity-40 aria-disabled:opacity-40";
const STEP = 0.04;
/** The window's tallest, so the tools under it stay in view. */
const TALL = 260;

function Row({ label, reset, children }: { label: string; reset?: { on: boolean; go: () => void; id: string }; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex min-h-[20px] items-center justify-between gap-2 text-[13px]">
        <span className="font-semibold">{label}</span>
        {reset?.on && <button type="button" onClick={reset.go} className="flex items-center gap-1 font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid={reset.id}><RotateCcw className="h-3.5 w-3.5" aria-hidden />Reset</button>}
      </div>
      {children}
    </div>
  );
}

/** value null = our own framing. onChange gives null when they're back to it, unless `keep` (Spotlight blurs a plain cover when there's no placement). */
export function HeroPlacer({ src, template, box, value, onChange, keep = false }: { src: string; template: number; box: Size; value: HeroFit | null; onChange: (fit: HeroFit | null) => void; keep?: boolean }) {
  const [pic, setPic] = useState<Size & { src: string }>({ w: 0, h: 0, src: "" });
  const [bad, setBad] = useState("");
  const [hit, setHit] = useState(false);
  const frame = useRef<HTMLDivElement>(null), held = useRef<{ x: number; y: number; from: HeroFit } | null>(null);
  const ready = pic.src === src && pic.w > 0;
  const auto = autoFit(template, pic, box), fit = value ?? auto;
  useEffect(() => { setHit(false); }, [src, template, box.w, box.h]);
  const put = (next: HeroFit) => { if (ready && !sameFit(next, fit)) onChange(!keep && sameFit(next, auto) ? null : next); };
  const move = (from: HeroFit, x: number, y: number) => {
    const next = moved(from, pic, box, x, y), a = placePicture(from, pic.w, pic.h, box.w, box.h), b = placePicture(next, pic.w, pic.h, box.w, box.h);
    setHit(!!a && !!b && (Math.abs(b.left - a.left - x * box.w) > box.w * 0.01 || Math.abs(b.top - a.top - y * box.h) > box.h * 0.01));
    put(next);
  };
  const zoom = (z: number) => { setHit(false); put(zoomed(fit, pic, box, z)); };
  const down = (e: PointerEvent<HTMLDivElement>) => { if (!ready || e.button) return; e.currentTarget.setPointerCapture(e.pointerId); held.current = { x: e.clientX, y: e.clientY, from: fit }; };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const h = held.current, el = frame.current;
    if (h && el) move(h.from, (e.clientX - h.x) / el.clientWidth, (e.clientY - h.y) / el.clientHeight);
  };
  const up = () => { held.current = null; };
  const keys = (e: KeyboardEvent) => {
    const a = ARROWS.find((x) => x.key === e.key);
    if (!a || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    move(fit, a.dx * STEP, a.dy * STEP);
  };
  const stuck = (dx: number, dy: number) => ready && sameFit(moved(fit, pic, box, dx * STEP, dy * STEP), fit);
  /** Move's way back: the middle (Spotlight: the top), at the zoom they have. */
  const home: HeroFit = { ...fit, x: 0.5, y: template === 8 && fit.mode === "fill" ? 0 : 0.5, dx: 0, dy: 0 };
  // Percentages of the window, so it draws the same at any size.
  const p = ready ? placePicture(fit, pic.w, pic.h, box.w, box.h) : null;
  const pct = p ? { left: `${(p.left / box.w) * 100}%`, top: `${(p.top / box.h) * 100}%`, width: `${(p.width / box.w) * 100}%`, height: `${(p.height / box.h) * 100}%` } : { opacity: 0 };
  if (bad === src) return <p className="mt-3 text-pretty text-[13px] text-muted-foreground" data-testid="hero-place-bad">We couldn't open this picture. Try uploading it again.</p>;
  return (
    <div className="mt-3 space-y-3.5" data-testid="hero-place">
      <div ref={frame} tabIndex={0} role="group" aria-label="Your main picture. Drag it, or use the arrow keys, to move it." onKeyDown={keys}
        onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up}
        className="relative mx-auto cursor-grab touch-none select-none overflow-hidden rounded-[6px] bg-muted outline-none ring-1 ring-border focus-visible:ring-2 focus-visible:ring-[#053877] active:cursor-grabbing dark:focus-visible:ring-white"
        style={{ aspectRatio: `${box.w} / ${box.h}`, width: `min(100%, ${Math.round((TALL * box.w) / box.h)}px)` }} data-testid="hero-place-window">
        <img src={src} alt="" aria-hidden="true" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl" />
        <img src={src} alt="" draggable={false} onLoad={(e) => setPic({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight, src })} onError={() => setBad(src)} className="pointer-events-none absolute block max-w-none" style={pct} data-testid="hero-place-picture" />
      </div>
      <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label="How it sits">
        {([["fit", "Fit"], ["fill", "Fill"]] as const).map(([k, n]) => (
          <button key={k} type="button" aria-pressed={fit.mode === k} disabled={!ready} onClick={() => { setHit(false); put({ ...home, mode: k, zoom: 1, y: template === 8 && k === "fill" ? 0 : 0.5 }); }} title={k === "fit" ? "Show the whole picture" : "Fill the space"}
            className={`min-h-[36px] flex-1 rounded-sm px-2 text-[13px] font-semibold ${fit.mode === k ? "bg-[#053877] text-white dark:bg-white dark:text-[#04102b]" : "text-foreground hover:bg-background"}`} data-testid={`hero-place-${k}`}>{n}</button>
        ))}
      </div>
      <Row label="Move" reset={{ on: ready && !sameFit(fit, home), go: () => { setHit(false); put(home); }, id: "hero-move-reset" }}>
        <div className="flex items-center gap-2" role="group" aria-label="Move the picture">
          {ARROWS.map(({ key, dx, dy, name, Icon }) => <button key={key} type="button" onClick={() => move(fit, dx * STEP, dy * STEP)} disabled={!ready} aria-disabled={stuck(dx, dy)} aria-label={`Move ${name}`} title={`Move ${name}`} className={ROUND} data-testid={`hero-move-${name}`}><Icon className="h-4 w-4" /></button>)}
          <span className="ml-1 text-[13px] text-muted-foreground">Or drag it.</span>
        </div>
        {hit && <p className="mt-1.5 text-[13px] text-muted-foreground" role="status" data-testid="hero-move-edge">That's as far as it goes.</p>}
      </Row>
      <Row label="Zoom" reset={{ on: ready && fit.zoom > HERO_ZOOM.min + 0.004, go: () => zoom(HERO_ZOOM.min), id: "hero-zoom-reset" }}>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => zoom(fit.zoom / 1.08)} disabled={!ready || fit.zoom <= HERO_ZOOM.min} aria-label="Zoom out" className={ROUND} data-testid="hero-zoom-out"><Minus className="h-4 w-4" /></button>
          <input type="range" min={HERO_ZOOM.min * 100} max={HERO_ZOOM.max * 100} value={Math.round(fit.zoom * 100)} onChange={(e) => zoom(Number(e.target.value) / 100)} disabled={!ready} aria-label="Zoom" aria-valuetext={`${Math.round(fit.zoom * 100)} percent`} className="mv-range min-w-0 flex-1 bg-muted" data-testid="hero-zoom" />
          <button type="button" onClick={() => zoom(fit.zoom * 1.08)} disabled={!ready || fit.zoom >= HERO_ZOOM.max} aria-label="Zoom in" className={ROUND} data-testid="hero-zoom-in"><Plus className="h-4 w-4" /></button>
        </div>
      </Row>
    </div>
  );
}
