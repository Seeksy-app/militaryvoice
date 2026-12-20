import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useParticipants } from "@livekit/components-react";
import { Check, Grid2x2, ImageIcon, MonitorUp, Redo2, Trash2, Undo2, Upload, Video, X } from "lucide-react";
import { BOX_LIMIT, BOX_MIN, BOX_PRESETS, boxCast, gridColumns, isPlayer } from "@shared/roomLook";
import { LIMITS, bgCss, newId, type Asset, type Box, type RoomKit, type Scene } from "./look";
import { BoxThumb, typeOf, peopleOf, TYPES, useAddMedia } from "./ScenesPanel";
import { Select } from "./Select";
import { PRACTICE_ID, PRACTICE_NAME, practice, usePractice } from "./practiceGuest";
import { usePracticeTalk } from "./practiceVoice";

/**
 * The layout editor (StreamYard's, Andrew 21 Nov: "Yes" to the mockup). A scene's ⋯ → Edit layout
 * turns the stage into a canvas of boxes: a camera (one person), media (slides, a clip or a picture)
 * and a camera grid (everyone else). Drag to move, a corner to resize, gold lines when it snaps.
 * Everything here is a draft: nothing changes on air, or in the saved look, until Done.
 */
type Draft = { boxes: Box[]; media: Asset | null; name: string };
type Mode = "move" | "nw" | "ne" | "sw" | "se";
type Guide = { axis: "x" | "y"; at: number };

const round = (n: number) => Math.round(n * 10000) / 10000;
/** A circle is drawn in a square box: in the 16:9 frame that's h = w × 16/9. */
function squared(b: Box): Box {
  let w = b.w, h = (b.w * 16) / 9;
  if (h > 1 - b.y) { h = 1 - b.y; w = (h * 9) / 16; }
  if (w < BOX_MIN) { w = BOX_MIN; h = (w * 16) / 9; }
  return { ...b, w: round(w), h: round(h) };
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const initials = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-z0-9\u00C0-\u024F]/.test(w)).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";

/** A scene with no boxes opens on the ready-made layout closest to its type. */
function seed(s: Scene): Box[] {
  if (s.boxes?.length) return s.boxes.map((b) => ({ ...b }));
  const t = typeOf(s);
  const id = t === "single" || t === "profile" ? "solo" : t === "two" ? "side" : t === "group" ? "grid" : peopleOf(s) > 0 ? "media2" : "";
  if (!id) return [{ id: newId(), kind: "media", x: 0, y: 0, w: 1, h: 1, shape: "square", fit: "contain" }];
  return BOX_PRESETS.find((p) => p.id === id)!.boxes.map((b) => ({ ...b, id: newId() }));
}

export function LayoutEditor({ kit, sceneId, onClose }: { kit: RoomKit; sceneId: string; onClose: () => void }) {
  const look = kit.look!;
  const scene = look.scenes.find((s) => s.id === sceneId)!;
  const [draft, setDraft] = useState<Draft>(() => ({ boxes: seed(scene), media: scene.media ?? null, name: scene.name }));
  const [sel, setSel] = useState<string | null>(null);
  const past = useRef<Draft[]>([]);
  const future = useRef<Draft[]>([]);
  const [, bump] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [guides, setGuides] = useState<Guide[]>([]);
  const canvas = useRef<HTMLDivElement>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // The boxes it opened with. A stock scene (no boxes of its own) keeps its standard layout unless the boxes changed:
  // renaming it, or ticking who's in it, doesn't turn it into a custom layout.
  const seeded = useRef(JSON.stringify(draft.boxes));

  /** Every change goes through here, so Undo can take it back. */
  const commit = (next: Draft) => {
    past.current = [...past.current.slice(-49), draftRef.current];
    future.current = [];
    setDraft(next);
    setDirty(true);
    bump((x) => x + 1);
  };
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current = [draftRef.current, ...future.current];
    setDraft(prev);
    bump((x) => x + 1);
  };
  const redo = () => {
    const [next, ...rest] = future.current;
    if (!next) return;
    past.current = [...past.current, draftRef.current];
    future.current = rest;
    setDraft(next);
    bump((x) => x + 1);
  };
  const setBox = (id: string, p: Partial<Box>) => commit({ ...draftRef.current, boxes: draftRef.current.boxes.map((b) => (b.id === id ? (p.shape === "circle" && b.shape !== "circle" ? squared({ ...b, ...p }) : { ...b, ...p }) : b)) });
  const remove = (id: string) => { commit({ ...draftRef.current, boxes: draftRef.current.boxes.filter((b) => b.id !== id) }); setSel(null); };

  const boxes = draft.boxes;
  const full = boxes.length >= BOX_LIMIT;
  const hasMedia = boxes.some((b) => b.kind === "media");
  const hasGrid = boxes.some((b) => b.kind === "grid");
  /** A shared screen is a Media box with no clip or picture: a share fills it, and with nobody sharing it isn't drawn. */
  const addScreen = () => {
    if (full || hasMedia) return;
    const b: Box = { id: newId(), kind: "media", x: 0.03, y: 0.06, w: 0.64, h: 0.88, shape: "rounded", fit: "contain" };
    commit({ ...draftRef.current, media: null, boxes: [...draftRef.current.boxes, b] });
    setSel(b.id);
  };
  const add = (kind: Box["kind"]) => {
    if (full) return;
    const k = boxes.filter((b) => b.kind === kind).length;
    const b: Box = kind === "camera" ? { id: newId(), kind, who: "next", x: round(0.35 + 0.04 * k), y: round(0.3 + 0.04 * k), w: 0.3, h: 0.3, shape: "rounded", fit: "cover" }
      : kind === "media" ? { id: newId(), kind, x: 0.2, y: 0.15, w: 0.6, h: 0.6, shape: "rounded", fit: "contain" }
      : { id: newId(), kind, x: 0.03, y: 0.66, w: 0.94, h: 0.3, shape: "rounded", fit: "cover" };
    commit({ ...draftRef.current, boxes: [...draftRef.current.boxes, b] });
    setSel(b.id);
  };
  const preset = (id: string) => {
    const p = BOX_PRESETS.find((x) => x.id === id)!;
    commit({ ...draftRef.current, boxes: p.boxes.map((b) => ({ ...b, id: newId() })) });
    setSel(null);
  };
  const toFront = (id: string) => { const b = boxes.find((x) => x.id === id)!; commit({ ...draft, boxes: [...boxes.filter((x) => x.id !== id), b] }); };
  const toBack = (id: string) => { const b = boxes.find((x) => x.id === id)!; commit({ ...draft, boxes: [b, ...boxes.filter((x) => x.id !== id)] }); };

  // Who would be where right now, so the canvas shows faces rather than empty frames.
  const participants = useParticipants();
  // The practice guest takes a box too while it's on stage, with its photo (20 Dec), as it does on the stage.
  const pg = usePractice();
  const talk = usePracticeTalk().guest;
  const practiceFace = talk?.face ?? pg.face;
  // The name its tile shows (the persona talking, e.g. Sam), never the account's own guide (20 Dec: it said Lori).
  const practiceName = talk?.name ?? PRACTICE_NAME;
  const practiceIn = pg.on && !pg.back;
  const people = useMemo(() => [...participants
    .filter((p) => !isPlayer(p.identity, p.attributes) && p.attributes?.stage !== "off")
    // since: when they came on stage, as the stage reads it (StageView), so each seat's hint is who the stage puts there.
    .map((p) => ({ identity: p.identity, name: p.name || p.identity, host: /^owner-/.test(p.identity) && !/-cam-/.test(p.identity), who: p.identity, since: Number(p.attributes?.onStageAt) || p.joinedAt?.getTime() || undefined })),
    ...(practiceIn ? [{ identity: PRACTICE_ID, name: practiceName, host: false, who: PRACTICE_ID, since: practice.since() || undefined }] : [])], [participants, practiceIn, practiceName]);
  const cast = boxCast(people, { ...scene, boxes });
  // Who's in it (Andrew, 20 Dec: "guest 1, guest 2, so it can be a preset without knowing what guest it might be"): the
  // scene's camera boxes are its seats, in the order the stage fills them (boxCast): the host's box, or the first open
  // box when there isn't one, then the other boxes, named ones first. Guest 1, Guest 2… go to whoever is on stage in
  // that order, so the scene works with any guest. Ticking adds a seat, unticking takes one away (saved on Done). It
  // never takes anyone off stage: someone on stage with no seat is still shown (the stage makes room).
  const cams = boxes.filter((b) => b.kind === "camera");
  const open = (b: Box) => !b.who || b.who === "next";
  const hostBox = cams.find((b) => b.who === "host") ?? cams.find(open);
  const guestBoxes = [...cams.filter((b) => !open(b)), ...cams.filter(open)].filter((b) => b !== hostBox);
  const grid = boxes.find((b) => b.kind === "grid");
  const slotOf = (id: string) => (id === hostBox?.id ? "Host" : (() => { const k = guestBoxes.findIndex((b) => b.id === id); return k < 0 ? "" : `Guest ${k + 1}`; })());
  const hasMediaBox = boxes.some((b) => b.kind === "media");
  const addSeat = (host: boolean) => {
    if (full) return;
    const k = guestBoxes.length;
    // A new seat lines up with the camera boxes already there: same size, stacked above the top one (beside it when
    // there's no room above), so "Media + me in the corner" grows a neat column.
    const top = [...cams].sort((a, b) => a.y - b.y)[0];
    const gap = 0.02;
    const stack = top ? (top.y - top.h - gap >= 0.03 ? { x: top.x, y: round(top.y - top.h - gap), w: top.w, h: top.h }
      : top.x - top.w - gap >= 0.03 ? { x: round(top.x - top.w - gap), y: top.y, w: top.w, h: top.h } : null) : null;
    const at = host ? (hasMediaBox || cams.length ? { x: 0.71, y: 0.64, w: 0.24, h: 0.24 } : { x: 0.03, y: 0.05, w: 0.94, h: 0.9 })
      : stack ?? (hasMediaBox ? { x: 0.71, y: 0.64, w: 0.24, h: 0.24 } : { x: round(0.35 + 0.04 * k), y: round(0.3 + 0.04 * k), w: 0.3, h: 0.3 });
    commit({ ...draftRef.current, boxes: [...draftRef.current.boxes, { id: newId(), kind: "camera", who: host ? "host" : "next", ...at, shape: "rounded", fit: "cover" }] });
  };
  const dropSeat = (id: string) => { commit({ ...draftRef.current, boxes: draftRef.current.boxes.filter((b) => b.id !== id) }); if (sel === id) setSel(null); };
  const onStageNow = people.filter((p) => !p.host && !cast.drawn.includes(p.identity));
  const nameOf = (id: string) => people.find((p) => p.identity === id)?.name ?? "";

  const done = () => {
    if (dirty) {
      kit.change((l) => ({
        ...l,
        scenes: l.scenes.map((s) => {
          if (s.id !== sceneId) return s;
          const { boxes: _old, ...rest } = s;
          const name = draft.name.replace(/\s+/g, " ").trim().slice(0, LIMITS.sceneName) || s.name;
          const stock = !s.boxes?.length && JSON.stringify(draft.boxes) === seeded.current;
          return { ...rest, name, ...(draft.boxes.length && !stock ? { boxes: draft.boxes } : {}), ...(draft.boxes.some((b) => b.kind === "media") || typeOf(s) === "media" ? { media: draft.media } : {}) };
        }),
      }));
    }
    onClose();
  };
  const cancel = () => { if (!dirty || window.confirm("Throw away your layout changes?")) onClose(); };

  // Keys: arrows nudge, Delete removes, ⌘Z / Ctrl+Z undo, ⇧⌘Z / Ctrl+Y redo, Escape lets go.
  const selRef = useRef(sel);
  selRef.current = sel;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      const id = selRef.current;
      if (e.key === "Escape") { setSel(null); return; }
      if (!id) return;
      const b = draftRef.current.boxes.find((x) => x.id === id);
      if (!b) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(id); return; }
      const step = e.shiftKey ? 0.025 : 0.005;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d) { e.preventDefault(); setBox(id, { x: round(clamp(b.x + d[0], 0, 1 - b.w)), y: round(clamp(b.y + d[1], 0, 1 - b.h)) }); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Drag a box (move) or one of its corners (resize). Edges snap to the frame, its centre and the other boxes. */
  const grab = (e: ReactPointerEvent, id: string, mode: Mode) => {
    e.preventDefault();
    e.stopPropagation();
    setSel(id);
    const el = canvas.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const orig = draftRef.current.boxes.find((b) => b.id === id)!;
    const others = draftRef.current.boxes.filter((b) => b.id !== id);
    const xs = [0, 0.03, 0.5, 0.97, 1, ...others.flatMap((b) => [b.x, b.x + b.w / 2, b.x + b.w])];
    const ys = [0, 0.05, 0.5, 0.95, 1, ...others.flatMap((b) => [b.y, b.y + b.h / 2, b.y + b.h])];
    const tx = 7 / rect.width, ty = 7 / rect.height;
    const near = (vals: number[], lines: number[], tol: number) => {
      let best: { d: number; line: number } | null = null;
      for (const v of vals) for (const l of lines) { const d = l - v; if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, line: l }; }
      return best;
    };
    let started = false;
    const sx = e.clientX, sy = e.clientY;
    const move = (ev: PointerEvent) => {
      let dx = (ev.clientX - sx) / rect.width, dy = (ev.clientY - sy) / rect.height;
      if (!started) {
        if (Math.abs(ev.clientX - sx) < 3 && Math.abs(ev.clientY - sy) < 3) return;
        started = true;
        past.current = [...past.current.slice(-49), draftRef.current];
        future.current = [];
        setDirty(true);
      }
      const g: Guide[] = [];
      let { x, y, w, h } = orig;
      if (mode === "move") {
        // Shift keeps it straight: only the way it has moved most.
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        x = clamp(orig.x + dx, 0, 1 - w); y = clamp(orig.y + dy, 0, 1 - h);
        const sxn = near([x, x + w / 2, x + w], xs, tx); if (sxn) { x = clamp(x + sxn.d, 0, 1 - w); g.push({ axis: "x", at: sxn.line }); }
        const syn = near([y, y + h / 2, y + h], ys, ty); if (syn) { y = clamp(y + syn.d, 0, 1 - h); g.push({ axis: "y", at: syn.line }); }
      } else {
        let l = orig.x, r = orig.x + orig.w, t = orig.y, b = orig.y + orig.h;
        if (mode === "nw" || mode === "sw") { l = clamp(l + dx, 0, r - BOX_MIN); const s = near([l], xs, tx); if (s) { l = clamp(l + s.d, 0, r - BOX_MIN); g.push({ axis: "x", at: s.line }); } }
        else { r = clamp(r + dx, l + BOX_MIN, 1); const s = near([r], xs, tx); if (s) { r = clamp(r + s.d, l + BOX_MIN, 1); g.push({ axis: "x", at: s.line }); } }
        if (mode === "nw" || mode === "ne") { t = clamp(t + dy, 0, b - BOX_MIN); const s = near([t], ys, ty); if (s) { t = clamp(t + s.d, 0, b - BOX_MIN); g.push({ axis: "y", at: s.line }); } }
        else { b = clamp(b + dy, t + BOX_MIN, 1); const s = near([b], ys, ty); if (s) { b = clamp(b + s.d, t + BOX_MIN, 1); g.push({ axis: "y", at: s.line }); } }
        x = l; y = t; w = r - l; h = b - t;
        if (orig.shape === "circle") {
          h = (w * 16) / 9;
          if (mode === "nw" || mode === "ne") { y = orig.y + orig.h - h; if (y < 0) { y = 0; h = orig.y + orig.h; w = (h * 9) / 16; if (mode === "nw") x = orig.x + orig.w - w; } }
          else if (y + h > 1) { h = 1 - y; w = (h * 9) / 16; if (mode === "sw") x = orig.x + orig.w - w; }
        }
      }
      setGuides(g);
      setDraft((d) => ({ ...d, boxes: d.boxes.map((bx) => (bx.id === id ? { ...bx, x: round(x), y: round(y), w: round(w), h: round(h) } : bx)) }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setGuides([]);
      if (started) bump((n) => n + 1);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const selected = boxes.find((b) => b.id === sel) ?? null;
  const bg = bgCss(scene.look?.background ?? look.background);
  const typeName = TYPES.find((t) => t.id === typeOf(scene))?.label ?? "";
  const tool = "flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold disabled:opacity-40";

  const presets = (
    <>
      <p className="mt-4 text-[13px] font-bold">Start from a layout</p>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6" data-testid="layout-presets">
        {BOX_PRESETS.map((p) => (
          <button key={p.id} type="button" onClick={() => preset(p.id)} className="rounded-xl border border-[#e4e7ec] bg-white p-1.5 text-center hover:border-[#98a2b3]" data-testid={`layout-preset-${p.id}`}>
            <BoxThumb boxes={p.boxes} />
            <span className="mt-1 block text-[11px] font-semibold leading-tight text-[#344054]">{p.label}</span>
          </button>
        ))}
      </div>
    </>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden" data-testid="layout-editor">
      <div className="flex min-w-0 flex-1 flex-col items-center px-4 pb-4 pt-5 lg:overflow-y-auto lg:px-6 lg:pb-6">
        <div className="w-full max-w-[900px]">
          {/* The canvas: the 16:9 frame, as recorded and streamed */}
          <div className="mx-auto" style={{ width: "min(100%, calc((100dvh - 330px) * 16 / 9))", minWidth: "min(100%, 320px)" }}>
            <div ref={canvas} className="relative aspect-video w-full touch-none select-none overflow-hidden rounded-2xl shadow-[0_12px_32px_rgba(16,24,40,0.22)] [container-type:inline-size]" style={{ background: bg }} onPointerDown={() => setSel(null)} data-testid="layout-canvas">
              {boxes.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
                  <p className="max-w-[60cqw] rounded-xl bg-white/90 px-4 py-3 text-[13px] font-semibold text-[#344054]">No boxes, so this scene uses its standard layout{typeName ? ` (${typeName})` : ""}. Add a box with the bar below, or start from a layout.</p>
                </div>
              )}
              {boxes.map((b, i) => {
                const on = b.id === sel;
                const ids = cast.byBox[b.id] ?? [];
                const label = b.kind === "media" ? (draft.media ? "Media · clip or picture" : "Shared screen") : b.kind === "grid" ? "Camera grid · everyone else, in turn" : `Camera · ${slotOf(b.id) || "Guest"}${ids[0] ? ` · ${nameOf(ids[0])}` : ""}`;
                return (
                  <div key={b.id} onPointerDown={(e) => grab(e, b.id, "move")} className="absolute cursor-move" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, zIndex: i + 1 }} data-testid={`layout-box-${b.kind}`} data-selected={on ? "yes" : "no"}>
                    <div className={`relative h-full w-full overflow-hidden [container-type:size] ${b.shape === "circle" ? "rounded-full" : b.shape === "square" ? "" : "rounded-[1.4cqmin]"} ${b.kind === "grid" ? "border-2 border-dashed border-white/70 bg-white/5" : "bg-[#1d3a70]/90"} ${on ? "outline outline-2 outline-offset-0 outline-[#F0A71F]" : "outline outline-1 outline-white/25"}`}>
                      <BoxPreview box={b} ids={ids} nameOf={nameOf} media={draft.media} practiceFace={practiceFace} />
                    </div>
                    <span className={`pointer-events-none absolute left-1.5 top-1.5 ${on ? "max-w-[calc(100%-46px)]" : "max-w-[calc(100%-12px)]"} truncate rounded bg-[#0a1633]/85 px-1.5 py-0.5 text-[10px] font-bold text-white sm:text-[11px]`}>{label}</span>
                  </div>
                );
              })}
              {/* The picked box's frame and corners sit above every box, so it keeps its real layer
                  (Send to back shows at once) and its corners can always be grabbed. */}
              {(() => {
                const b = boxes.find((x) => x.id === sel);
                if (!b) return null;
                return (
                  <div className="pointer-events-none absolute z-[45] outline-dashed outline-1 outline-[#F0A71F]" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} data-testid="layout-selection">
                    <span className="absolute bottom-1.5 right-1.5 rounded bg-[#F0A71F] px-1.5 py-0.5 text-[10px] font-bold text-[#101828]" data-testid="layout-size">{Math.round(b.w * 100)}% wide</span>
                    {/* A small black trash can, no background, in the picked box's top right corner (Andrew, 19 Dec: "let's add a trash can when cards
                        are highlighted", then "much smaller", "top right corner" and "lose the background, make it black"), just inside the corner handle, shown the
                        whole time it's picked. It takes the box out of this scene's layout only (Undo or ⌘Z brings it back);
                        the person and their camera stay. The ::before gives it a 44px tap area without making it bigger. */}
                    <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => remove(b.id)} aria-label="Remove this box from the scene" title="Remove this box (Delete). Undo brings it back." className="pointer-events-auto absolute right-4 top-1.5 flex h-[18px] w-[18px] items-center justify-center text-black hover:opacity-70 before:absolute before:-inset-[13px] before:content-['']" data-testid="layout-trash"><Trash2 className="h-[14px] w-[14px]" strokeWidth={2.25} /></button>
                    {(["nw", "ne", "sw", "se"] as const).map((m) => (
                      <span key={m} onPointerDown={(e) => grab(e, b.id, m)} className={`pointer-events-auto absolute flex h-6 w-6 items-center justify-center ${m === "nw" ? "-left-3 -top-3 cursor-nwse-resize" : m === "ne" ? "-right-3 -top-3 cursor-nesw-resize" : m === "sw" ? "-bottom-3 -left-3 cursor-nesw-resize" : "-bottom-3 -right-3 cursor-nwse-resize"}`} data-testid={`layout-handle-${m}`}>
                        <span className="h-3 w-3 rounded-[3px] border-2 border-[#F0A71F] bg-white shadow" />
                      </span>
                    ))}
                  </div>
                );
              })()}
              {guides.map((g, i) => (
                <span key={i} className="pointer-events-none absolute z-[50] bg-[#F0A71F]" style={g.axis === "x" ? { left: `${g.at * 100}%`, top: 0, bottom: 0, width: 1.5 } : { top: `${g.at * 100}%`, left: 0, right: 0, height: 1.5 }} data-testid="layout-guide" />
              ))}
            </div>
            {/* Tools: right under the frame, so the scene, its boxes and Done sit with what they change (PM, 1 Dec). */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-[#e4e7ec] bg-white p-2 shadow-[0_1px_2px_rgba(16,24,40,0.05)]" data-testid="layout-tools">
              <p className="mr-1 min-w-0 max-w-[45%] truncate px-1 text-[13px] font-bold sm:max-w-[150px]" title={`Editing: ${draft.name}`}><span className="sr-only">Editing: </span>{draft.name}</p>
              {/* On a phone the boxes take the second row, so the scene name, Undo and Done share the first. */}
              <div className="order-last flex w-full flex-wrap items-center gap-1.5 sm:order-none sm:w-auto">
                <button type="button" onClick={() => add("camera")} disabled={full} title={full ? "9 boxes is the most" : "One person's camera"} className={`${tool} bg-[#eef3fb] text-[#053877] hover:bg-[#e0e9f7]`} data-testid="layout-add-camera"><Video className="h-4 w-4" /> Camera</button>
                <button type="button" onClick={() => add("media")} disabled={full || hasMedia} title={hasMedia ? "One media or shared screen box per scene" : "A clip or a picture"} className={`${tool} bg-[#eef3fb] text-[#053877] hover:bg-[#e0e9f7]`} data-testid="layout-add-media"><ImageIcon className="h-4 w-4" /> Media</button>
                <button type="button" onClick={addScreen} disabled={full || hasMedia} title={hasMedia ? "One media or shared screen box per scene" : "Whoever shares their screen shows here"} className={`${tool} bg-[#eef3fb] text-[#053877] hover:bg-[#e0e9f7]`} data-testid="layout-add-screen"><MonitorUp className="h-4 w-4" /> Shared screen</button>
                <button type="button" onClick={() => add("grid")} disabled={full || hasGrid} title={hasGrid ? "One camera grid per scene" : "Everyone else, in turn"} className={`${tool} bg-[#eef3fb] text-[#053877] hover:bg-[#e0e9f7]`} data-testid="layout-add-grid"><Grid2x2 className="h-4 w-4" /> Camera grid</button>
              </div>
              <div className="ml-auto flex items-center gap-1.5">
                <button type="button" onClick={undo} disabled={!past.current.length} aria-label="Undo" title="Undo (⌘Z)" className={`${tool} text-[#344054] hover:bg-[#f2f4f7]`} data-testid="layout-undo"><Undo2 className="h-4 w-4" /><span className="sr-only">Undo</span></button>
                <button type="button" onClick={redo} disabled={!future.current.length} aria-label="Redo" title="Redo (⇧⌘Z)" className={`${tool} text-[#344054] hover:bg-[#f2f4f7]`} data-testid="layout-redo"><Redo2 className="h-4 w-4" /><span className="sr-only">Redo</span></button>
                <span className="mx-0.5 h-6 w-px bg-[#e4e7ec]" />
                <button type="button" onClick={cancel} className={`${tool} text-[#344054] hover:bg-[#f2f4f7]`} data-testid="layout-cancel">Cancel</button>
                <button type="button" onClick={done} className="h-9 rounded-lg bg-[#053877] px-4 text-[13px] font-bold text-white hover:bg-[#04306a]" data-testid="layout-done">Done</button>
              </div>
            </div>
            <p className="mt-2 text-center text-xs text-[#667085]">Boxes snap to the edges, the centre and each other. A thin gold line shows where.</p>
          </div>

          <div className="hidden lg:block">{presets}</div>
        </div>
      </div>

      {/* Settings for the box picked: beside the canvas on a laptop, right under it on a phone
          (the ready-made layouts move below them there, so a tapped box's settings show at once). */}
      <aside className="shrink-0 border-y border-[#e4e7ec] bg-white px-5 py-5 lg:w-[360px] lg:overflow-y-auto lg:border-l lg:border-y-0 2xl:w-[392px]" data-testid="layout-panel">
        {selected ? (
          <BoxPanel key={selected.id} box={selected} people={people} media={draft.media} kit={kit} onSet={(p) => setBox(selected.id, p)} onMedia={(m) => commit({ ...draftRef.current, media: m })} onFront={() => toFront(selected.id)} onBack={() => toBack(selected.id)} onDelete={() => remove(selected.id)} onClose={() => setSel(null)} />
        ) : (
          <div data-testid="layout-scene-panel">
            <p className="text-[15px] font-bold">Scene {scene.n}</p>
            <label className="mt-3 block text-[13px] font-semibold text-[#344054]" htmlFor="layout-name">Name</label>
            <input id="layout-name" value={draft.name} maxLength={LIMITS.sceneName} onChange={(e) => commit({ ...draftRef.current, name: e.target.value })} className="mt-1.5 h-10 w-full rounded-lg border border-[#d0d5dd] bg-white px-3 text-sm outline-none focus:border-[#053877]" data-testid="layout-name" />
            <p className="mt-4 text-[13px] font-semibold text-[#344054]">Who's in it</p>
            <ul className="mt-1" data-testid="layout-who-list">
              <Seat label="Host" hint={hostBox || grid ? `${people.find((p) => p.host)?.name ?? "You"} (you)` : "not in this scene"} checked={!!hostBox || !!grid} disabled={!!grid || guestBoxes.length > 0 || (!hostBox && full)}
                onChange={(v) => (v ? addSeat(true) : hostBox && dropSeat(hostBox.id))} testid="layout-seat-host" />
              {guestBoxes.map((b, k) => {
                const id = cast.byBox[b.id]?.[0];
                return <Seat key={b.id} label={`Guest ${k + 1}`} hint={id ? nameOf(id) : open(b) ? "empty until someone joins" : `${nameOf(b.who!) || "a past guest"}, when they're here`} checked onChange={() => dropSeat(b.id)} testid={`layout-seat-${k + 1}`} />;
              })}
              {!grid && guestBoxes.length < 4 && !full && <Seat label={`Guest ${guestBoxes.length + 1}`} hint="add a seat" checked={false} onChange={() => addSeat(false)} testid={`layout-seat-${guestBoxes.length + 1}`} />}
              {grid && <li className="py-2 text-[13px] text-[#475467]" data-testid="layout-seat-grid"><span className="font-semibold text-[#101828]">Camera grid</span> · everyone else on stage</li>}
            </ul>
            <p className="mt-1.5 text-[12px] leading-snug text-[#667085]">Guests fill the seats in order, so this scene works with whoever comes on. Anyone else you bring on stage is shown too{onStageNow.length ? ` (now: ${onStageNow.map((p) => p.name).join(", ")})` : ""}.</p>
            <p className="mt-4 text-[13px] leading-snug text-[#667085]">Tap a box to change it. Drag it to move it, or a corner to resize it.</p>
            {boxes.length > 0 && <button type="button" onClick={() => { commit({ ...draftRef.current, boxes: [] }); setSel(null); }} className="mt-2 text-[13px] font-semibold text-[#053877] underline-offset-2 hover:underline" data-testid="layout-standard">Use the standard layout instead</button>}
          </div>
        )}
        <div className="mt-5 hidden rounded-xl border border-[#fde9b8] bg-[#fffaeb] p-4 lg:block">
          <p className="text-[13px] font-bold">Tips</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12px] leading-snug text-[#475467]">
            <li>Shift while you drag keeps it straight.</li>
            <li>Arrow keys nudge the box you picked.</li>
            <li>⌘Z or Ctrl+Z undoes, ⇧⌘Z redoes.</li>
            <li>Nobody sees your changes until you press Done.</li>
          </ul>
        </div>
      </aside>
      <div className="px-4 pb-6 lg:hidden">{presets}</div>
    </div>
  );
}

/** What a box would show right now: a face, the media, or the grid's people. */
function BoxPreview({ box, ids, nameOf, media, practiceFace }: { box: Box; ids: string[]; nameOf: (id: string) => string; media: Asset | null; practiceFace: string }) {
  const face = (id: string | null, key?: string) => (
    <div key={key} className="relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-[1cqmin] bg-[#2c4a85]/80">
      {id === PRACTICE_ID ? <img src={practiceFace} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[50%_25%]" data-testid="layout-practice" />
        : id ? <span className="flex aspect-square h-[42%] max-h-16 items-center justify-center rounded-full bg-[#8ea4cf] text-[clamp(9px,12cqmin,20px)] font-bold text-white">{initials(nameOf(id))}</span>
        : <span className="px-1 text-center text-[clamp(8px,8cqmin,12px)] font-semibold text-white/70">Empty until someone joins</span>}
    </div>
  );
  if (box.kind === "media") {
    if (!media) return <div className="flex h-full w-full flex-col items-center justify-center gap-[2cqmin] p-2 text-center text-[clamp(9px,7cqmin,13px)] font-semibold text-white/80"><MonitorUp className="h-[clamp(14px,14cqmin,32px)] w-[clamp(14px,14cqmin,32px)]" aria-hidden />A shared screen shows here</div>;
    return (media.mime ?? "").startsWith("image")
      ? <img src={media.url} alt="" draggable={false} className={`pointer-events-none h-full w-full ${box.fit === "cover" ? "object-cover" : "object-contain"}`} />
      : <video src={media.url} muted playsInline className={`pointer-events-none h-full w-full ${box.fit === "cover" ? "object-cover" : "object-contain"}`} />;
  }
  if (box.kind === "camera") return <div className="grid h-full w-full p-[1.5cqmin]">{face(ids[0] ?? null)}</div>;
  const cells = ids.length ? ids : [];
  const n = cells.length + (cells.length < 3 ? 1 : 0);
  const cols = gridColumns(n, (box.w / box.h) * (16 / 9));
  return (
    <div className="grid h-full w-full gap-[1.5cqmin] p-[2cqmin]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${Math.ceil(n / cols)}, minmax(0, 1fr))` }}>
      {cells.map((id) => face(id, id))}
      {cells.length < 3 && face(null, "empty")}
    </div>
  );
}

function Seg<T extends string>({ value, options, onPick, label }: { value: T; options: { id: T; label: string }[]; onPick: (v: T) => void; label: string }) {
  return (
    <div className="mt-1.5 grid overflow-hidden rounded-lg border border-[#d0d5dd]" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onPick(o.id)} className={`h-9 text-[13px] font-semibold ${i ? "border-l border-[#d0d5dd]" : ""} ${value === o.id ? "bg-[#053877] text-white" : "bg-white text-[#344054] hover:bg-[#f9fafb]"}`}>{o.label}</button>
      ))}
    </div>
  );
}

function BoxPanel({ box, people, media, kit, onSet, onMedia, onFront, onBack, onDelete, onClose }: {
  box: Box; people: { identity: string; name: string; host: boolean }[]; media: Asset | null; kit: RoomKit;
  onSet: (p: Partial<Box>) => void; onMedia: (m: Asset | null) => void; onFront: () => void; onBack: () => void; onDelete: () => void; onClose: () => void;
}) {
  const look = kit.look!;
  // A Media box shows a clip or picture, or, with none, a shared screen (Andrew, 20 Dec: one editor, "Shared screen" beside the rest).
  const [shows, setShows] = useState<"screen" | "clip">(media ? "clip" : "screen");
  const title = box.kind === "camera" ? "Camera box" : box.kind === "media" ? (shows === "screen" ? "Shared screen" : "Media box") : "Camera grid";
  const label = "mt-4 block text-[13px] font-semibold text-[#344054]";
  const guests = people.filter((p) => !p.host);
  const all = [...(look.videos ?? []).map((v) => v.asset), ...(look.backgrounds ?? []), ...look.logos, ...(media ? [media] : [])].filter((a, i, xs) => xs.findIndex((b) => b.id === a.id) === i);
  const who = box.who ?? "next";
  // A new picture or video straight into this box (Andrew, 1 Dec: he didn't know where to get media).
  const upload = useAddMedia(kit, (a) => onMedia(a));
  return (
    <div data-testid="layout-box-panel">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[15px] font-bold">{title}</p>
          <p className="mt-0.5 text-[13px] leading-snug text-[#667085]">Selected. Drag it to move it, or a corner to resize it.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Done with this box" className="text-[#667085] hover:text-[#101828]"><X className="h-4 w-4" /></button>
      </div>

      {box.kind === "camera" && (
        <>
          <label className={label} htmlFor="box-who">Who shows here</label>
          <Select id="box-who" value={who} onChange={(e) => onSet({ who: e.target.value })} wrap="mt-1.5 w-full" className="h-10 rounded-lg border border-[#d0d5dd] bg-white pl-3 text-sm" data-testid="layout-who">
            <option value="host">You (host)</option>
            <option value="next">Next guest</option>
            {guests.map((g) => <option key={g.identity} value={g.identity}>{g.name}</option>)}
            {who !== "host" && who !== "next" && !guests.some((g) => g.identity === who) && <option value={who}>Someone not here now</option>}
          </Select>
          <p className="mt-1.5 text-[12px] leading-snug text-[#667085]">Next guest: whoever is on stage and not shown in another box.</p>
        </>
      )}
      {box.kind === "media" && (
        <>
          <p className={label}>This box shows</p>
          <div className="mt-1.5 space-y-1.5" role="radiogroup" aria-label="This box shows">
            {([["screen", "Shared screen", "Whoever shares, you first"], ["clip", "A clip or picture", "Pick one from Media, or upload"]] as const).map(([id, name, line]) => (
              <button key={id} type="button" role="radio" aria-checked={shows === id} onClick={() => { setShows(id); if (id === "screen") onMedia(null); }}
                className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left ${shows === id ? "border-[#053877] bg-[#f2f6fc] ring-1 ring-[#053877]" : "border-[#d0d5dd] bg-white hover:bg-[#f9fafb]"}`} data-testid={`layout-shows-${id}`}>
                <span className={`h-4 w-4 shrink-0 rounded-full border-[1.5px] ${shows === id ? "border-[5px] border-[#053877]" : "border-[#98a2b3]"}`} aria-hidden />
                <span className="min-w-0"><span className={`block text-[13px] ${shows === id ? "font-bold" : "font-semibold"} text-[#101828]`}>{name}</span><span className="block text-[12px] leading-snug text-[#667085]">{line}</span></span>
              </button>
            ))}
          </div>
          {shows === "screen" ? (
            <p className="mt-2 text-[12px] leading-snug text-[#667085]" data-testid="layout-screen-note">Press Share at the bottom of your studio and your screen fills this box. With nobody sharing, it isn't shown.</p>
          ) : <>
          <label className={label} htmlFor="box-media">Clip or picture</label>
          {upload.el}
          {upload.panel ? <div className="mt-1.5">{upload.panel}</div> : all.length === 0 ? (
            // Nothing in this Studio yet: lead with the upload (Andrew, 1 Dec: "upload media if there are none").
            <div className="mt-1.5 rounded-xl border border-[#e4e7ec] bg-[#f9fafb] p-3" data-testid="layout-media-empty">
              <p className="text-[13px] font-semibold text-[#101828]">No media in this Studio yet</p>
              <p className="mt-0.5 text-[12px] leading-snug text-[#667085]">Upload a picture or video and it shows in this box.</p>
              <button type="button" onClick={upload.choose} className="mt-2.5 flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#053877] text-[13px] font-bold text-white hover:bg-[#04306a]" data-testid="layout-media-upload"><Upload className="h-4 w-4" /> Upload media</button>
            </div>
          ) : (
            <>
              <Select id="box-media" value={media?.id ?? ""} onChange={(e) => onMedia(all.find((a) => a.id === e.target.value) ?? null)} wrap="mt-1.5 w-full" className="h-10 rounded-lg border border-[#d0d5dd] bg-white pl-3 text-sm" data-testid="layout-media">
                <option value="">Nothing yet</option>
                {all.map((a) => <option key={a.id} value={a.id}>{a.name || (a.kind === "video" ? "Video" : "Picture")}</option>)}
              </Select>
              <button type="button" onClick={upload.choose} className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#d0d5dd] bg-white text-[13px] font-semibold text-[#053877] hover:bg-[#f9fafb]" data-testid="layout-media-upload"><Upload className="h-4 w-4" /> Upload media</button>
            </>
          )}
          <p className="mt-1.5 text-[12px] leading-snug text-[#667085]">A screen you share shows here instead while you share.</p>
          </>}
        </>
      )}
      {box.kind === "grid" && <p className="mt-3 text-[13px] leading-snug text-[#475467]">Fills itself with everyone on stage who isn't in another box, in order, and makes room as people join (up to 9).</p>}

      <p className={label}>Shape</p>
      <Seg label="Shape" value={box.shape ?? "rounded"} onPick={(shape) => onSet({ shape })} options={[{ id: "rounded", label: "Rounded" }, { id: "square", label: "Square" }, { id: "circle", label: "Circle" }]} />
      <p className={label}>Picture</p>
      <Seg label="Picture" value={box.fit ?? (box.kind === "media" ? "contain" : "cover")} onPick={(fit) => onSet({ fit })} options={[{ id: "cover", label: "Fill the box" }, { id: "contain", label: "Show all" }]} />
      <p className={label}>Layer</p>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        <button type="button" onClick={onFront} className="h-9 rounded-lg border border-[#d0d5dd] bg-white text-[13px] font-semibold text-[#344054] hover:bg-[#f9fafb]" data-testid="layout-front">Bring to front</button>
        <button type="button" onClick={onBack} className="h-9 rounded-lg border border-[#d0d5dd] bg-white text-[13px] font-semibold text-[#344054] hover:bg-[#f9fafb]" data-testid="layout-back">Send to back</button>
      </div>
      <button type="button" onClick={onDelete} className="mt-5 text-[13px] font-semibold text-[#b42318] hover:underline" data-testid="layout-delete">Delete this box</button>
    </div>
  );
}

/** One seat in Who's in it: Host, Guest 1, Guest 2… with who fills it now as a small hint. */
function Seat({ label, hint, checked, disabled, onChange, testid }: { label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; testid: string }) {
  return (
    <li className="border-b border-[#f2f4f7] last:border-0">
      <label className={`flex items-center gap-2.5 py-2 ${disabled ? "" : "cursor-pointer"}`}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className={`h-4 w-4 shrink-0 accent-[#053877] ${disabled && checked ? "sr-only" : ""}`} data-testid={testid} />
        {disabled && checked && <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] bg-[#053877] text-white" aria-hidden><Check className="h-3 w-3" strokeWidth={3} /></span>}
        <span className="shrink-0 text-[13px] font-semibold text-[#101828]">{label}</span>
        <span className={`min-w-0 truncate text-[12px] ${checked ? "text-[#475467]" : "text-[#98a2b3]"}`}>· {hint}</span>
      </label>
    </li>
  );
}
