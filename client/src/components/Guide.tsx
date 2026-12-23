import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";

// The "click here" pointer (7 Oct 2026, from a Mercury tour screenshot):
// a pulsing ring on the exact control, a navy callout beside it saying what
// it does, and nothing in the way of clicking it. Next steps land on it, and a
// first visit to the dashboard gets a short tour of the four things on it.
//
// One layer for the whole dashboard; anything can call showGuide().

export interface GuideStep {
  /** Where to point, best first: the first selector found on the page wins, with its own words. */
  at: { sel: string; text: string }[];
  title?: string;
  /** Only when it's already on screen (e.g. "Pick your show first" when the show list is up): otherwise skipped at once, not after 6 s. */
  optional?: boolean;
}

/** Who is showing them (an account's AI guide, e.g. Lori): her face and name on the callout, with Back / Stop / Next. */
export interface GuideWho { name: string; avatarUrl?: string }
interface Run { steps: GuideStep[]; i: number; onDone?: () => void; who?: GuideWho }

const EVT = "mv-guide";
/** Point at things, one after another. A step whose control never shows up is skipped. */
export function showGuide(steps: GuideStep[], onDone?: () => void, who?: GuideWho) {
  window.dispatchEvent(new CustomEvent<Run>(EVT, { detail: { steps, i: 0, onDone, who } }));
}
export function hideGuide() {
  window.dispatchEvent(new CustomEvent<Run | null>(EVT, { detail: null }));
}

const W = 300; // callout width
const GAP = 18; // ring to callout

type Place = "right" | "left" | "bottom" | "top";
interface Spot { r: DOMRect; text: string; place: Place }

function findTarget(step: GuideStep): { el: HTMLElement; text: string } | null {
  for (const a of step.at) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(a.sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { el, text: a.text };
    }
  }
  return null;
}

/** A dialog on screen (Alex's questions, say) owns the moment: the pointer waits behind it. */
const dialogOpen = () => !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-guide-wait]');

/** The side with the most room, never on top of the control: beside it on a computer, above or below on a phone. */
const CLEAR = 40; // control edge to callout: the ring's halo plus a gap
function placeFor(r: DOMRect, h = 160): Place {
  const vw = window.innerWidth, vh = window.innerHeight;
  const below = vh - r.bottom, above = r.top;
  const vertical = (): Place => (below >= h + CLEAR + 16 || below >= above ? "bottom" : "top");
  if (vw < 640) return vertical();
  const right = vw - r.right, left = r.left, need = W + CLEAR + 16;
  if (right >= need || left >= need) return right >= left ? "right" : "left";
  return vertical();
}

/** Is another control within ~12px of the target on that side? Then the ring shrinks to stay on the target. */
function crowded(el: HTMLElement | null, r: DOMRect, place: Place): boolean {
  const x = place === "right" ? r.right + 12 : place === "left" ? r.left - 12 : r.left + r.width / 2;
  const y = place === "bottom" ? r.bottom + 12 : place === "top" ? r.top - 12 : r.top + r.height / 2;
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
  const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('button, a, input, select, textarea, [role="button"], [role="tab"]');
  return !!hit && !!el && hit !== el && !hit.contains(el) && !el.contains(hit);
}

export function GuideLayer() {
  const [run, setRun] = useState<Run | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [boxH, setBoxH] = useState(120);
  const boxRef = useRef(160); // the callout's height, for choosing a side before it's drawn

  useEffect(() => {
    const on = (e: Event) => setRun((e as CustomEvent<Run | null>).detail);
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);

  const finish = () => { const done = run?.onDone; setRun(null); setSpot(null); target.current = null; done?.(); };
  const back = () => {
    if (!run || run.i === 0) return;
    setSpot(null); target.current = null;
    setRun({ ...run, i: run.i - 1 });
  };
  const next = () => {
    if (!run) return;
    if (run.i + 1 >= run.steps.length) return finish();
    setSpot(null); target.current = null;
    setRun({ ...run, i: run.i + 1 });
  };

  // Find the control (the screen may still be rendering), bring it into view,
  // then follow it as the page scrolls or reflows.
  useEffect(() => {
    if (!run) return;
    const step = run.steps[run.i];
    let raf = 0, scrolled = false, gone = false;
    const started = Date.now();
    const tick = () => {
      if (!target.current || !target.current.isConnected) {
        target.current = null;
        const hit = findTarget(step);
        if (!hit) {
          // Never appeared: move on rather than point at nothing.
          if (Date.now() - started > (step.optional ? 700 : 6000)) { if (!gone) { gone = true; next(); } return; }
          raf = requestAnimationFrame(tick);
          return;
        }
        target.current = hit.el;
        (target.current as HTMLElement & { _guideText?: string })._guideText = hit.text;
      }
      const el = target.current as HTMLElement & { _guideText?: string };
      if (dialogOpen()) { setSpot(null); raf = requestAnimationFrame(tick); return; }
      if (!scrolled) {
        scrolled = true;
        const r0 = el.getBoundingClientRect();
        if (r0.top < 80 || r0.bottom > window.innerHeight - 40) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      const r = el.getBoundingClientRect();
      setSpot((s) => (s && s.r.x === r.x && s.r.y === r.y && s.r.width === r.width && s.r.height === r.height ? s : { r, text: el._guideText ?? "", place: placeFor(r, boxRef.current) }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // Animation frames pause in a background tab; scrolling still moves the page.
    const again = () => { cancelAnimationFrame(raf); tick(); };
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", again, true); window.removeEventListener("resize", again); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  // Clicking the control itself is doing the step: the pointer moves on.
  useEffect(() => {
    if (!run) return;
    const on = (e: PointerEvent) => {
      const t = target.current;
      if (t && e.target instanceof Node && t.contains(e.target)) next();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") finish(); };
    document.addEventListener("pointerdown", on, true);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", on, true); document.removeEventListener("keydown", key); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  useLayoutEffect(() => { if (box.current) { setBoxH(box.current.offsetHeight); boxRef.current = box.current.offsetHeight; } }, [spot?.text, run?.i]);

  if (!run || !spot) return null;
  const { r, place } = spot;
  const vw = window.innerWidth;
  // The ring sits on the control's edge facing the callout, so it never hides the label.
  // A small control (an icon) gets a hollow ring round it instead, so the dot never hides it.
  const small = r.width < 64 && r.height < 64;
  // The dot sits a little outside the edge, clear of the label; with a neighbour that close it shrinks onto the edge.
  const tight = !small && crowded(target.current, r, place);
  const OUT = tight ? -2 : 6;
  const ring = small ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : {
    x: place === "right" ? r.right + OUT : place === "left" ? r.left - OUT : r.left + Math.min(r.width / 2, Math.max(24, r.width - 40)),
    y: place === "bottom" ? r.bottom + OUT : place === "top" ? r.top - OUT : r.top + r.height / 2,
  };
  const hollow = Math.max(r.width, r.height) + 16;
  const width = Math.min(W, vw - 32);
  let left: number, top: number;
  if (place === "right") { left = r.right + CLEAR; top = ring.y - boxH / 2; }
  else if (place === "left") { left = r.left - CLEAR - width; top = ring.y - boxH / 2; }
  else if (place === "bottom") { left = ring.x - width / 2; top = r.bottom + CLEAR; }
  else { left = ring.x - width / 2; top = r.top - CLEAR - boxH; }
  left = Math.max(16, Math.min(left, vw - width - 16));
  top = Math.max(16, Math.min(top, window.innerHeight - boxH - 16));
  // The arrow on the callout's edge, lined up with the ring.
  const arrow = place === "right" || place === "left"
    ? { top: Math.max(14, Math.min(boxH - 14, ring.y - top)) - 7, [place === "right" ? "left" : "right"]: -7 }
    : { left: Math.max(14, Math.min(width - 14, ring.x - left)) - 7, [place === "bottom" ? "top" : "bottom"]: -7 };
  const many = run.steps.length > 1;
  const step = run.steps[run.i];
  const who = run.who;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" aria-live="polite" data-testid="guide">
      {/* A soft outline round the control, so it's clear what the ring is on. */}
      <div className="absolute rounded-xl ring-2 ring-[#053877]/35 transition-all duration-200" style={{ left: r.left - 4, top: r.top - 4, width: r.width + 8, height: r.height + 8 }} />
      {small ? (
        <span className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: ring.x, top: ring.y }}>
          <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-4 ring-[#053877]/25 motion-safe:animate-ping" style={{ width: hollow + 8, height: hollow + 8 }} />
          <span className="relative block rounded-full border-[4px] border-[#053877] shadow-[0_0_0_3px_rgba(255,255,255,0.7)]" style={{ width: hollow, height: hollow }} />
        </span>
      ) : (
      <span className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: ring.x, top: ring.y }}>
        <span className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#053877]/15 motion-safe:animate-ping ${tight ? "h-7 w-7" : "h-14 w-14"}`} />
        {!tight && <span className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#053877]/10 ring-1 ring-[#053877]/20" />}
        <span className={`relative block rounded-full border-[#053877] bg-white/70 ${tight ? "h-4 w-4 border-[3px] shadow-[0_0_0_2px_rgba(255,255,255,0.7)]" : "h-7 w-7 border-[5px] shadow-[0_0_0_4px_rgba(255,255,255,0.6)]"}`} />
      </span>
      )}
      <div
        ref={box}
        role="dialog"
        aria-label={step.title ?? "Here's how"}
        className="pointer-events-auto absolute rounded-2xl bg-[#053877] p-4 text-white shadow-2xl shadow-[#053877]/30"
        style={{ left, top, width }}
        data-testid={who ? "lori-callout" : "guide-callout"}
      >
        <span className="absolute h-3.5 w-3.5 rotate-45 bg-[#053877]" style={arrow} />
        {who ? (
          <>
            <div className="flex items-center gap-2">
              {who.avatarUrl ? <img src={who.avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover ring-2 ring-white/30" /> : <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#0b2a5e] to-[#053877] text-xs font-extrabold text-[#F0A71F] shadow-[0_0_0_2px_rgba(255,255,255,.35)]">{who.name[0]}</span>}
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F0A71F]">{who.name}{many ? ` · Step ${run.i + 1} of ${run.steps.length}` : ""}</p>
            </div>
            {step.title && <p className="mt-2 text-[13px] font-semibold text-white/75">{step.title}</p>}
            <p className={`text-[15px] font-semibold leading-snug ${step.title ? "mt-0.5" : "mt-2"}`}>{spot.text}</p>
            <div className="mt-3 flex items-center gap-2">
              {many && run.i > 0 && <button type="button" onClick={back} className="rounded-full px-3 py-1.5 text-sm text-white/80 hover:bg-white/10 hover:text-white" data-testid="lori-back">Back</button>}
              <span className="flex-1" />
              <button type="button" onClick={finish} className="rounded-full px-3 py-1.5 text-sm text-white/80 hover:bg-white/10 hover:text-white" data-testid="lori-stop">Stop</button>
              <button type="button" onClick={next} className="rounded-full bg-[#F0A71F] px-4 py-1.5 text-sm font-semibold text-[#1a1200] hover:bg-[#f5b944]" data-testid="lori-next">{many && run.i + 1 < run.steps.length ? "Next" : "Done"}</button>
            </div>
          </>
        ) : (<>
        <button type="button" onClick={finish} className="absolute right-2 top-2 rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Close" data-testid="guide-close"><X className="h-4 w-4" /></button>
        {step.title && <p className="pr-6 text-xs font-bold uppercase tracking-[0.14em] text-[#F0A71F]">{step.title}</p>}
        <p className={`pr-6 text-[15px] font-semibold leading-snug ${step.title ? "mt-1" : ""}`}>{spot.text}</p>
        <div className="mt-3 flex items-center gap-2">
          {many && <span className="text-xs text-white/60">{run.i + 1} of {run.steps.length}</span>}
          <span className="flex-1" />
          {many && run.i + 1 < run.steps.length && <button type="button" onClick={finish} className="rounded-full px-3 py-1.5 text-sm text-white/70 hover:text-white" data-testid="guide-skip">Skip</button>}
          <button type="button" onClick={next} className="rounded-full bg-[#F0A71F] px-4 py-1.5 text-sm font-semibold text-[#1a1200] hover:bg-[#f5b944]" data-testid="guide-next">
            {many && run.i + 1 < run.steps.length ? "Next" : "Got it"}
          </button>
        </div>
        </>)}
      </div>
    </div>
  );
}

/** The first visit to the dashboard home: what the things on it are. Once per browser. */
export const homeTour = (name = "Alex"): GuideStep[] => [
  // A guide (Lori) opens pages and points; the person makes every click, so she never offers to do it for them.
  { title: `Ask ${name}`, at: [{ sel: '[data-testid="dashboard-ask"]', text: name === "Alex" ? "Ask Alex anything: how to do something, or to do it for you." : `Ask ${name} anything: how to do something, or where to find it.` }] },
  { title: "Start here", at: [
    { sel: '[data-testid="todo-strip"] button[data-testid^="todo-"]', text: "Your next step, outlined. Click it and we'll take you there and show you exactly where to click." },
    { sel: '[data-testid="todo-strip"]', text: "The things you'll do most, one click each." },
  ] },
  { title: "Your files", at: [{ sel: '[data-testid="dashboard-files"]', text: "Everything you've made: your show and Social Bio Link, episodes, clips and posts." }] },
];
export const HOME_TOUR = homeTour();

const HOME_KEY = "mv_tour_home";
/** Runs the home tour on someone's first visit; renders nothing. */
export function HomeTour({ ready, name }: { ready: boolean; /** The account's guide, when it has one. */ name?: string }) {
  useEffect(() => {
    if (!ready) return;
    let seen = false;
    try { seen = localStorage.getItem(HOME_KEY) === "1"; } catch { /* private window: show it */ }
    if (seen) return;
    const t = window.setTimeout(() => {
      try { localStorage.setItem(HOME_KEY, "1"); } catch { /* fine */ }
      showGuide(homeTour(name));
    }, 900);
    return () => window.clearTimeout(t);
  }, [ready, name]);
  return null;
}
