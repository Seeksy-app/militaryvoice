import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * Flip view for VOICES · The Creator Edition (Andrew, 28 Nov: "more of a flip magazine, not a PDF").
 * Opened with /creator-edition?view=flip (#page-7 opens on page 7; the page's own #p6-style anchors are for the scroll view). It takes the magazine's own 50 .pg sections and shows them
 * as a magazine you turn:
 * - Computer: two-page spreads (even pages left, odd pages right; the covers alone). The arrows, the ← → keys or a swipe
 *   turn the page. The right page lifts over the spine and the next left page lies down.
 * - Phone (≤760px): one page at a time, swiped sideways. Text pages keep their phone layout so they stay readable; the
 *   covers and the ads show whole.
 * - "All pages" opens a row of small pictures (public/edition/thumbs/pNN.jpg) to jump to any page.
 * The pages themselves are untouched: the scroll view and the PDF use the same markup.
 */

const PHONE = "(max-width: 760px)";
const TURN_MS = 280;
/** The pictures are of all 50 pages. While the Radio spread (36–37) is out, the pages after it use the picture two on. */
const thumb = (n: number, count: number) => `/edition/thumbs/p${String(count < 50 && n > 35 ? n + 2 : n).padStart(2, "0")}.jpg`;

export const FLIP_CSS = String.raw`
.ce.flipping { height:100vh; height:100dvh; min-height:0; overflow:hidden; }
.ce-stack.flip { position:relative; display:block; padding:0; gap:0; width:calc(1632px * var(--fs, .5)); height:calc(1056px * var(--fs, .5));
  margin:var(--ftop, 40px) auto 0; transform:translateX(calc(var(--fshift, 0) * 408px * var(--fs, .5))); transition:transform .56s ease; perspective:none; }
.ce-stack.flip .ce-frame, .ce-stack.flip .ce-sheet { display:contents; }
.ce-stack.flip .pg { position:absolute; top:calc(528px * (var(--fs, .5) - 1)); visibility:hidden; z-index:1;
  transform:perspective(4000px) scale(var(--fs, .5)); box-shadow:0 30px 60px -20px rgba(20,16,8,.35), 0 8px 18px -6px rgba(20,16,8,.18); }
.ce-stack.flip .pg.fl { left:calc(816px * var(--fs, .5) - 816px); transform-origin:816px 50%; }
.ce-stack.flip .pg.fr { left:calc(816px * var(--fs, .5)); transform-origin:0 50%; }
.ce-stack.flip .pg.on { visibility:visible; z-index:2; }

.fv-arrow { position:fixed; top:calc(50% + 28px); z-index:60; transform:translateY(-50%); width:48px; height:48px; border-radius:999px; border:1px solid rgba(0,7,65,.18);
  background:rgba(255,255,255,.94); display:flex; align-items:center; justify-content:center; box-shadow:0 4px 14px rgba(0,0,0,.08); cursor:pointer; }
.fv-arrow:hover { background:#fff; border-color:rgba(0,7,65,.35); }
.fv-arrow:disabled { opacity:0; pointer-events:none; }
.fv-arrow.l { left:24px; } .fv-arrow.r { right:24px; }
.fv-arrow svg, .fv-bar .ch svg { width:20px; height:20px; stroke:#000741; stroke-width:2.2; fill:none; stroke-linecap:round; stroke-linejoin:round; }
.fv-bar { position:fixed; left:50%; bottom:14px; z-index:60; transform:translateX(-50%); display:flex; align-items:center; gap:14px; height:42px; padding:0 6px 0 18px;
  border-radius:999px; background:rgba(255,255,255,.95); border:1px solid rgba(0,7,65,.12); box-shadow:0 6px 18px rgba(0,0,0,.08); font:600 14px/1 var(--sans); color:#000741; white-space:nowrap; }
.fv-bar .of { color:var(--muted); font-weight:500; margin-left:-8px; }
.fv-bar .prog { width:160px; height:4px; border-radius:9px; background:rgba(0,7,65,.12); overflow:hidden; }
.fv-bar .prog i { display:block; height:100%; background:var(--gold); transition:width .3s ease; }
.fv-bar .all { height:30px; padding:0 14px; border-radius:999px; border:0; background:#000741; color:#fff; font:600 13.5px/1 var(--sans); cursor:pointer; }
.fv-bar .ch { display:none; width:30px; height:30px; border-radius:999px; border:0; background:transparent; align-items:center; justify-content:center; cursor:pointer; padding:0; }
.fv-bar .ch:disabled { opacity:.25; }
.fv-thumbs { position:fixed; left:0; right:0; bottom:66px; z-index:55; display:flex; gap:12px; overflow-x:auto; padding:10px 24px 26px; scroll-padding:0 40%;
  scrollbar-width:thin; }
.fv-thumbs::before, .fv-thumbs::after { content:""; flex:1 0 0; }
.fv-th { position:relative; flex:none; display:flex; padding:0; border:0; background:#fff; border-radius:2px; box-shadow:0 2px 8px rgba(0,0,0,.18);
  outline:2px solid transparent; outline-offset:3px; cursor:pointer; }
.fv-th.on { outline-color:var(--gold); }
.fv-th img { display:block; width:57px; height:74px; object-fit:cover; }
.fv-th span { position:absolute; left:0; right:0; bottom:-17px; text-align:center; font:600 10.5px/1 var(--sans); color:var(--muted); }
.fv-hint { position:fixed; left:50%; bottom:72px; z-index:60; transform:translateX(-50%); padding:11px 18px; border-radius:999px; background:rgba(0,7,65,.88); color:#fff;
  font:600 13.5px/1 var(--sans); white-space:nowrap; pointer-events:none; }

@media screen and (max-width:760px) {
  .ce-stack.flip { display:flex; flex-direction:column; width:auto; height:calc(100vh - 56px); height:calc(100dvh - 56px); margin:0; transform:none; transition:none;
    overflow-y:auto; overscroll-behavior:contain; touch-action:pan-y; padding:0 0 76px; }
  .ce-stack.flip .pg, .ce-stack.flip .pg.fl, .ce-stack.flip .pg.fr { position:relative; top:auto; left:auto; visibility:visible; transform:none; box-shadow:none; flex:none; }
  .ce-stack.flip .pg:not(.on) { display:none !important; }
  .ce-stack.flip .pg.on { margin:auto 0; }
  .ce-stack.flip .ce-frame.keep .pg { width:816px !important; height:1056px !important; overflow:hidden; zoom:var(--ps, .45); }
  .fv-arrow { display:none; }
  .fv-bar { gap:10px; padding:0 4px; height:40px; font-size:13px; bottom:12px; }
  .fv-bar .lbl { margin-left:2px; }
  .fv-bar .of { margin-left:-6px; }
  .fv-bar .prog { width:56px; }
  .fv-bar .ch { display:flex; }
  .fv-bar .all { height:30px; padding:0 12px; font-size:12.5px; }
  .fv-thumbs { bottom:60px; padding:10px 16px 24px; background:linear-gradient(transparent, rgba(217,214,207,.96) 30%); }
  .fv-hint { bottom:132px; }
  /* Ask Alex sits above the page bar on a phone */
  body:has(.ce.flipping) [data-testid="button-help-open"] { bottom:64px; }
}
/* The All pages row needs the corner Ask Alex sits in */
body:has(.fv-thumbs) [data-testid="button-help-open"] { display:none; }
@media print {
  .fv-arrow, .fv-bar, .fv-thumbs, .fv-hint { display:none !important; }
  .ce.flipping { height:auto; overflow:visible; }
  .ce-stack.flip { width:auto; height:auto; margin:0; transform:none; }
  .ce-stack.flip .pg { position:relative; top:auto; left:auto; visibility:visible; transform:none; box-shadow:none; }
}
`;

const Chevron = ({ dir }: { dir: "l" | "r" }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={dir === "l" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} /></svg>
);

function startPage(count: number) {
  const m = /^#page-(\d+)$/.exec(window.location.hash);
  const n = m ? Number(m[1]) : 1;
  return Math.min(Math.max(1, n), count || 50);
}

export function FlipView({ stackRef }: { stackRef: RefObject<HTMLElement> }) {
  const pagesRef = useRef<HTMLElement[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1); // phone: the page shown; computer: any page in the spread shown
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  const [open, setOpen] = useState(false);
  const [turned, setTurned] = useState(false);
  const busy = useRef(false);
  const queued = useRef<0 | 1 | -1>(0);
  const thumbsRef = useRef<HTMLDivElement>(null);

  const pg = (n: number) => pagesRef.current[n - 1];
  const spreadOf = (n: number) => Math.floor(n / 2); // 0 = cover alone, last = back cover alone
  const lastSpread = spreadOf(count);
  const pagesIn = (k: number) => [2 * k, 2 * k + 1].filter((n) => n >= 1 && n <= count);

  // Collect the pages once, and give each its side (even pages on the left).
  useEffect(() => {
    const stack = stackRef.current;
    if (!stack) return;
    const pages = Array.from(stack.querySelectorAll<HTMLElement>(".pg"));
    pagesRef.current = pages;
    pages.forEach((el, i) => el.classList.add((i + 1) % 2 === 0 ? "fl" : "fr"));
    setCount(pages.length);
    setPage(startPage(pages.length));
    const mq = window.matchMedia(PHONE);
    const onMq = () => setPhone(mq.matches);
    mq.addEventListener("change", onMq);
    return () => {
      mq.removeEventListener("change", onMq);
      pages.forEach((el) => { el.classList.remove("fl", "fr", "on"); el.style.removeProperty("z-index"); el.style.removeProperty("visibility"); });
      ["--fs", "--ftop", "--fshift"].forEach((v) => stack.style.removeProperty(v));
    };
  }, [stackRef]);

  // Size the book to the window (computer).
  const fit = useCallback(() => {
    const stack = stackRef.current;
    if (!stack) return;
    const W = window.innerWidth, H = window.innerHeight - 56;
    const room = open ? 220 : 96;
    const fs = Math.max(0.2, Math.min(1, (H - room - 24) / 1056, (W - 190) / 1632));
    stack.style.setProperty("--fs", String(fs));
    stack.style.setProperty("--ftop", `${Math.max(12, Math.round((H - room - 1056 * fs) / 2))}px`);
  }, [stackRef, open]);
  useEffect(() => {
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit]);

  // Show the pages for the current spread (computer) or page (phone).
  useEffect(() => {
    const stack = stackRef.current;
    if (!stack || !count) return;
    const shown = phone ? [page] : pagesIn(spreadOf(page));
    pagesRef.current.forEach((el, i) => {
      el.classList.toggle("on", shown.includes(i + 1));
      el.style.removeProperty("z-index");
    });
    const k = spreadOf(page);
    stack.style.setProperty("--fshift", phone ? "0" : k === 0 ? "-1" : 2 * k + 1 > count ? "1" : "0");
    if (phone) stack.scrollTop = 0;
    const url = `${window.location.pathname}${window.location.search}#page-${page}`;
    window.history.replaceState(window.history.state, "", url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, phone, count, stackRef]);

  const animate = (el: HTMLElement | undefined, frames: Keyframe[], easing: string) =>
    el ? el.animate(frames, { duration: TURN_MS, easing }).finished.catch(() => undefined) : Promise.resolve(undefined);

  const go = useCallback(async (dir: 1 | -1) => {
    if (!count) return;
    if (busy.current) { queued.current = dir; return; }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTurned(true);
    if (phone) {
      const next = page + dir;
      if (next < 1 || next > count) return;
      setPage(next);
      if (!reduce) requestAnimationFrame(() => void animate(pg(next), [{ transform: `translateX(${dir * 48}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], "ease-out"));
      return;
    }
    const k = spreadOf(page), nk = k + dir;
    if (nk < 0 || nk > lastSpread) return;
    const target = nk === 0 ? 1 : 2 * nk;
    if (reduce) { setPage(target); return; }
    busy.current = true;
    const fs = Number(stackRef.current?.style.getPropertyValue("--fs")) || 0.5;
    const T = (deg: number) => `perspective(4000px) scale(${fs}) rotateY(${deg}deg)`;
    const stack = stackRef.current;
    // The new spread's outer page waits underneath; the page over the spine turns in two halves.
    const [lift, under, land] = dir > 0 ? [pg(2 * k + 1), pg(2 * nk + 1), pg(2 * nk)] : [pg(2 * k), pg(2 * nk), pg(2 * nk + 1)];
    if (stack) stack.style.setProperty("--fshift", nk === 0 ? "-1" : 2 * nk + 1 > count ? "1" : "0");
    if (under) { under.classList.add("on"); under.style.zIndex = "1"; }
    if (lift) lift.style.zIndex = "3";
    await animate(lift, [{ transform: T(0), filter: "brightness(1)" }, { transform: T(dir > 0 ? -90 : 90), filter: "brightness(.82)" }], "ease-in");
    if (lift) lift.classList.remove("on");
    if (land) { land.classList.add("on"); land.style.zIndex = "3"; }
    await animate(land, [{ transform: T(dir > 0 ? 90 : -90), filter: "brightness(.82)" }, { transform: T(0), filter: "brightness(1)" }], "ease-out");
    setPage(target);
    busy.current = false;
  }, [count, page, phone, lastSpread, stackRef]);

  // A turn pressed while a page was still moving runs once it has landed.
  useEffect(() => {
    if (!queued.current || busy.current) return;
    const dir = queued.current;
    queued.current = 0;
    void go(dir);
  }, [go]);

  // Typing a new #p number in the address bar opens that page.
  useEffect(() => {
    const onHash = () => { if (/^#page-\d+$/.test(window.location.hash)) setPage(startPage(count)); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [count]);

  // Keys and swipes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); void go(1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); void go(-1); }
      else if (e.key === "Home") { e.preventDefault(); setPage(1); }
      else if (e.key === "End") { e.preventDefault(); setPage(count); }
      else if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const stack = stackRef.current;
    let x0 = 0, y0 = 0, down = false;
    const onDown = (e: PointerEvent) => { if (e.pointerType === "mouse") return; down = true; x0 = e.clientX; y0 = e.clientY; };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      down = false;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) void go(dx < 0 ? 1 : -1);
    };
    const onCancel = () => { down = false; };
    stack?.addEventListener("pointerdown", onDown);
    stack?.addEventListener("pointerup", onUp);
    stack?.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("keydown", onKey);
      stack?.removeEventListener("pointerdown", onDown);
      stack?.removeEventListener("pointerup", onUp);
      stack?.removeEventListener("pointercancel", onCancel);
    };
  }, [go, count, stackRef]);

  // Keep the current page in view in the All pages row.
  useEffect(() => {
    if (open) thumbsRef.current?.querySelector<HTMLElement>(".fv-th.on")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [open, page]);

  if (!count) return null;
  const k = spreadOf(page);
  const shown = phone ? [page] : pagesIn(k);
  const first = shown[0], last = shown[shown.length - 1];
  const label = last === 1 ? "Cover" : first === count ? "Back cover" : shown.length > 1 ? `Pages ${first}–${last}` : `Page ${first}`;
  const atStart = phone ? page <= 1 : k <= 0;
  const atEnd = phone ? page >= count : k >= lastSpread;
  const items = phone ? Array.from({ length: count }, (_, i) => [i + 1]) : Array.from({ length: lastSpread + 1 }, (_, j) => pagesIn(j));

  return (
    <>
      <button type="button" className="fv-arrow l" onClick={() => void go(-1)} disabled={atStart} aria-label="Previous page" data-testid="flip-prev"><Chevron dir="l" /></button>
      <button type="button" className="fv-arrow r" onClick={() => void go(1)} disabled={atEnd} aria-label="Next page" data-testid="flip-next"><Chevron dir="r" /></button>
      {open && (
        <div className="fv-thumbs" ref={thumbsRef} role="list" aria-label="All pages">
          {items.map((ns) => (
            <button type="button" role="listitem" key={ns.join("-")} className={`fv-th ${ns.includes(page) || (!phone && spreadOf(ns[0]) === k) ? "on" : ""}`}
              onClick={() => { setPage(ns[0]); setOpen(false); setTurned(true); }} aria-label={ns.length > 1 ? `Pages ${ns[0]} and ${ns[1]}` : `Page ${ns[0]}`}>
              {ns.map((n) => <img key={n} src={thumb(n, count)} alt="" loading="lazy" width={57} height={74} />)}
              <span>{ns.join("–")}</span>
            </button>
          ))}
        </div>
      )}
      {phone && !turned && page === 1 && <div className="fv-hint">Swipe to turn the page &nbsp;→</div>}
      <div className="fv-bar" data-testid="flip-bar">
        <button type="button" className="ch" onClick={() => void go(-1)} disabled={atStart} aria-label="Previous page"><Chevron dir="l" /></button>
        <span className="lbl" aria-live="polite">{label}</span>
        <span className="of">of {count}</span>
        <span className="prog" aria-hidden="true"><i style={{ width: `${Math.round((last / count) * 100)}%` }} /></span>
        <button type="button" className="ch" onClick={() => void go(1)} disabled={atEnd} aria-label="Next page"><Chevron dir="r" /></button>
        <button type="button" className="all" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="flip-all">{open ? "Close" : "All pages"}</button>
      </div>
    </>
  );
}
