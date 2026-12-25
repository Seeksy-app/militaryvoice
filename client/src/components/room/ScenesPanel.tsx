import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { useParticipants } from "@livekit/components-react";
import { RoomEvent } from "livekit-client";
import { Check, ChevronDown, Clapperboard, Copy, GripVertical, Image as ImageIcon, LayoutDashboard, Loader2, Lock, MonitorUp, MoreHorizontal, Pencil, Play, Plus, Square, Trash2, Users, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { BOX_PRESETS, awayNow, boxCast, castOf, isPlayer, type RoomBoxKind, type RoomBoxShape } from "@shared/roomLook";
import { LIMITS, PEOPLE_DEFAULT, bgCss, newId, type Asset, type Background, type Layout, type RoomKit, type Scene, type SceneType, type Slot } from "./look";
import { isVideo, mmss, useThumb } from "./thumbs";
import { PRACTICE_ID, PRACTICE_NAME, practice, usePractice } from "./practiceGuest";
import { usePracticeTalk } from "./practiceVoice";
import { Select } from "./Select";
import { useStageAway } from "./stageAway";
import { shareLayout } from "./shareStage";

/**
 * What a media scene shows, as a small picture (Andrew, 24 Nov: "we need to be able to see the video
 * thumbnail in the scene"): the clip's frame or the picture; ▶ and the length on a video; a screen
 * icon for a shared screen. A picture that won't load shows a plain clapperboard or picture icon.
 */
export function MediaTile({ a, className = "", style }: { a: Asset | null | undefined; className?: string; style?: CSSProperties }) {
  const t = useThumb(a);
  const vid = isVideo(a);
  const len = mmss(a?.sec || t?.sec);
  return (
    <span className={`relative block overflow-hidden rounded-[4px] bg-[#101828] ${className}`} style={style} data-testid="media-tile">
      {!a ? <span className="flex h-full w-full items-center justify-center text-white/90"><MonitorUp className="h-4 w-4" aria-label="A shared screen" /></span>
        : t ? <img src={t.src} alt="" className="h-full w-full object-cover" draggable={false} />
        : <span className="flex h-full w-full items-center justify-center text-white/70">{vid ? <Clapperboard className="h-4 w-4" aria-hidden /> : <ImageIcon className="h-4 w-4" aria-hidden />}</span>}
      {vid && <span className="absolute bottom-1 left-1 flex items-center gap-0.5 rounded-[3px] bg-black/75 px-1 text-[9px] font-bold leading-[13px] text-white tabular-nums"><Play className="h-2 w-2 fill-current" aria-label="Video" />{len}</span>}
    </span>
  );
}

export const isMediaScene = (s: Scene) => typeOf(s) === "media" && (s.type === "media" || !!s.media);

/** Who a scene would show, in order, as the stage picks them (castOf): the people in the room who are on stage. A scene from before types: the ones it names, the host first. */
function useCast(kit: RoomKit): (s: Scene) => string[] {
  const parts = useParticipants({ updateOnlyOn: [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.ParticipantNameChanged, RoomEvent.ParticipantAttributesChanged] });
  const roster = parts
    .filter((p) => !isPlayer(p.identity, p.attributes) && p.attributes?.role !== "listener" && kit.isOnStage(p.identity, p.attributes?.stage))
    .map((p) => ({ name: p.name || p.identity, host: p.attributes?.role === "host", who: p.attributes?.who ?? p.identity, seat: { identity: p.identity, host: /^owner-/.test(p.identity) && !/-cam-/.test(p.identity), who: p.identity, pinned: p.attributes?.role === "guest" && p.attributes?.stage === "on", since: Number(p.attributes?.onStageAt) || p.joinedAt?.getTime() || undefined } }))
    .sort((a, b) => Number(b.host) - Number(a.host));
  // The practice guest counts in the scene pictures, as it does on the host's stage: not when it would be alone while
  // recording or live, where the stage shows "We'll be right back" (23 Dec).
  const pg = usePractice();
  const alone = roster.length === 0 && !pg.counts;
  const withPractice = pg.on && !pg.back ? [...roster, { name: PRACTICE_NAME, host: false, who: PRACTICE_ID, seat: { identity: PRACTICE_ID, host: false, who: PRACTICE_ID, pinned: true, since: practice.since() || undefined } }] : roster;
  return (s) => {
    const here = alone && awayNow(0, { v3: true }, s) ? roster : withPractice;
    if (!s.type) return here.filter((p) => p.host || !s.stage?.length || s.stage.includes(p.who)).map((p) => p.name);
    const nameOf = (id?: string) => here.find((p) => p.seat.identity === id)?.name ?? "";
    // A scene with its own layout: who's in each box, box by box.
    if (s.boxes?.length) { const { byBox } = boxCast(here.map((p) => p.seat), s); return s.boxes.map((b) => (b.kind === "camera" ? nameOf(byBox[b.id]?.[0]) : "")); }
    return castOf(here.map((p) => p.seat), s).drawn.map(nameOf);
  };
}
const initials = (name: string) => name.trim().split(/\s+/).map((w) => w[0] ?? "").slice(0, 2).join("").toUpperCase();

/** The stage's own blue: flat, as it's recorded and streamed (roomLook's COLORS), not the swatch's gradient. */
const STAGE_BLUE = "#0a3a8f";
const stageBg = (b: Background) => (b.kind === "color" && b.value === "blue" ? STAGE_BLUE : bgCss(b));

export type MiniBox = { x: number; y: number; w: number; h: number; k: "p" | "media" | "screen" | "grid"; i: number; round?: boolean };
/** A scene's own boxes, as the layout editor saved them. */
const ownBoxes = (s: Scene): MiniBox[] => s.boxes!.map((b, i) => ({ x: b.x, y: b.y, w: b.w, h: b.h, k: b.kind === "camera" ? "p" : b.kind === "grid" ? "grid" : s.media ? "media" : "screen", i, round: b.shape === "circle" }));
/** The stage's 16:9 pictures in equal cells (StageView's "contain"), with its margins and gaps as they are on a 1280-wide stage. */
const PAD = { x: 16 / 1280, y: 16 / 720 }, GAP = { x: 12 / 1280, y: 12 / 720 };
/**
 * A scene's boxes in the 16:9 frame (0 to 1), where the stage draws them, so a card is a small copy of it (Andrew, 23 Dec:
 * the cards drew the same boxes about two thirds as big). `cast` is how many the scene would show now; never fewer than its
 * own seats. The numbers are StageView's (StageLayout, PeopleColumn) and RoomStage's: change them there, change them here.
 */
export function boxesOf(s: Scene, cast: number): MiniBox[] {
  const P = (x: number, y: number, w: number, h: number, i: number): MiniBox => ({ x, y, w, h, k: "p", i });
  const cells = (n: number, cols: number, rows: number, pad: typeof PAD, gap: typeof GAP) => {
    const w = (1 - 2 * pad.x - (cols - 1) * gap.x) / cols, h = (1 - 2 * pad.y - (rows - 1) * gap.y) / rows;
    return Array.from({ length: n }, (_, i) => P(pad.x + (i % cols) * (w + gap.x), pad.y + Math.floor(i / cols) * (h + gap.y), w, h, i));
  };
  // One person fills the frame (to its edges in a group).
  const one = P(0.015, 0.025, 0.97, 0.95, 0), whole = P(0, 0, 1, 1, 0);
  // Side by side: each camera whole in a 16:9 box, in the middle of its cell. In this frame 16:9 is w = h.
  const contain = (n: number) => {
    if (n <= 1) return [one];
    const cols = n <= 4 ? 2 : 3;
    return cells(n, cols, Math.ceil(n / cols), PAD, GAP).map((b) => { const d = Math.min(b.w, b.h); return P(b.x + (b.w - d) / 2, b.y + (b.h - d) / 2, d, d, b.i); });
  };
  // A group: edge to edge, no gaps.
  const cover = (n: number) => (n <= 1 ? [whole] : cells(n, n <= 4 ? 2 : 3, n <= 2 ? 1 : 2, { x: 0, y: 0 }, { x: 0, y: 0 }));
  const stack = (n: number, x: number, w: number, h: number, gap: number, from: number) => {
    const top = 0.5 - (h * n + gap * (n - 1)) / 2;
    return Array.from({ length: n }, (_, j) => P(x, top + j * (h + gap), w, h, from + j));
  };
  // A shared screen, with the people beside it.
  const screen = (n: number): MiniBox[] => {
    const lay = shareLayout(n, false);
    return [{ ...lay.screen, k: "screen", i: -1 }, ...lay.people.map((b, i): MiniBox => ({ ...b, k: "p", i }))];
  };
  if (isMediaScene(s)) {
    const n = Math.max(peopleOf(s), s.type ? cast : 0);
    if (!s.media) return screen(n);
    if (!n) return [{ ...whole, k: "media", i: -1 }];
    const m = Math.min(n, 4);
    return [{ x: 0.012, y: 0.105, w: 0.76, h: 0.79, k: "media", i: -1 }, ...stack(m, 0.79, 0.198, Math.min(0.26, (0.79 - 0.018 * (m - 1)) / m), 0.018, 0)];
  }
  switch (s.type) {
    case "single": return contain(Math.max(1, cast));
    case "two": return contain(Math.max(2, cast));
    case "group": return cover(Math.min(6, Math.max(peopleOf(s), cast)));
    // The guest's card: their photo in a circle, the words beside it.
    case "profile": return [{ ...P(0.08, 0.5 - (0.3 * 16) / 18, 0.3, (0.3 * 16) / 9, 0), round: true }];
  }
  switch (s.layout) {
    case "solo": return [one];
    case "side": return contain(2);
    case "speaker": { const n = Math.min(3, Math.max(1, cast - 1)); return [P(0.012, 0.022, 0.72, 0.956, 0), ...stack(n, 0.745, 0.243, (0.956 - 0.015 * (n - 1)) / n, 0.015, 1)]; }
    case "screen": return screen(Math.max(1, cast));
    case "pip": return [whole, P(0.84, 0.782, 0.145, 0.193, 1)];
    default: return cover(Math.min(6, Math.max(1, cast)));
  }
}

/**
 * A scene's card picture: a small copy of the scene itself (Andrew, 24 Nov, from StreamYard's own: "Their system
 * even confuses me"), so each one reads at a glance: its own background and logo (on the card behind this), the
 * media's frame, and the people's initials in their boxes.
 */
function MiniScene({ s, cast, light }: { s: Scene; cast: string[]; light: boolean }) {
  // The practice guest shows as its photo, as it does on the stage (Andrew, 20 Dec: "show the full image").
  const pg = usePractice();
  const talkFace = usePracticeTalk().guest?.face;
  const practiceFace = talkFace ?? pg.face;
  return (
    <span className="absolute inset-0 block" data-testid="scene-thumb">
      {(s.boxes?.length ? ownBoxes(s) : boxesOf(s, cast.length)).map((b, j) => {
        const style = { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` };
        if (b.k === "media") return <MediaTile key={j} a={s.media} className={`!absolute ring-1 ${light ? "ring-[rgba(5,56,119,0.25)]" : "ring-white/40"}`} style={style} />;
        if (b.k === "grid") return <span key={j} className={`absolute rounded-[3px] border border-dashed ${light ? "border-[rgba(5,56,119,0.6)] bg-[#053877]/15" : "border-white/70 bg-white/20"}`} style={style} data-testid="mini-grid" />;
        if (b.k === "screen") return <span key={j} className={`absolute flex items-center justify-center rounded-[4px] border border-dashed ${light ? "border-[rgba(5,56,119,0.45)] text-[#053877]" : "border-white/60 text-white"}`} style={style} data-testid="mini-screen"><MonitorUp className="h-4 w-4" aria-label="A shared screen" /></span>;
        const name = s.type === "profile" ? s.profile?.name : cast[b.i];
        return (
          <span key={j} className={`absolute flex items-center justify-center overflow-hidden ${b.round ? "rounded-full" : "rounded-[3px]"} ${light ? "bg-[#053877] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.5)]" : "bg-white/90 text-[#053877] shadow-[inset_0_0_0_1px_rgba(5,56,119,0.35)]"} ${name ? "" : "opacity-45"}`} style={style} title={name} data-testid="mini-person">
            {name === PRACTICE_NAME ? <img src={practiceFace} alt="" className="h-full w-full object-cover object-[50%_25%]" data-testid="mini-practice" />
              : s.type === "profile" && s.profile?.photo ? <img src={s.profile.photo.url} alt="" className="h-full w-full object-cover object-[50%_28%]" />
              : name && <span className="text-[10px] font-bold leading-none">{initials(name)}</span>}
          </span>
        );
      })}
      {s.type === "profile" && [["42%", "34%", "7%", 0.9], ["51.5%", "24%", "4.5%", 0.6], ["59%", "40%", "4.5%", 0.45]].map(([top, width, height, o]) => <span key={top} className={`absolute rounded-full ${light ? "bg-[#053877]" : "bg-white"}`} style={{ left: "43%", top, width, height, opacity: o }} aria-hidden />)}
    </span>
  );
}

/** A small picture of a scene's layout without the room (a template's scenes), in a 16:9 frame. */
export function ScenePicture({ s, bg = STAGE_BLUE }: { s: Partial<Scene> | null; bg?: string }) {
  const scene = { id: "x", n: 1, name: "", layout: "grid", stage: [], ...(s ?? {}) } as Scene;
  return (
    <span className="relative block h-full w-full" style={{ background: bg }} data-testid="scene-picture">
      {scene.boxes?.length ? <BoxThumb boxes={scene.boxes} media={scene.media} className="!bg-transparent" /> : <MiniScene s={scene} cast={["You", "Guest", "Guest", "Guest", "Guest", "Guest"].slice(0, Math.max(1, peopleOf(scene)))} light={false} />}
    </span>
  );
}

const ACCEPT = "video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp";
/**
 * Add a video or picture from right where the scene is (Andrew, 24 Nov: "you would think the uploads would be with
 * the scenes as well"): pick (or drop) the file, tick the rights, and it uploads. `done` gets the new asset.
 */
export function useAddMedia(kit: RoomKit, done: (a: Asset) => void) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const offer = (f?: File | null) => {
    if (!f) return;
    if (!/^(video|image)\//.test(f.type)) { toast({ title: "That isn't a video or picture", description: "Use an MP4, MOV or WebM video, or a PNG, JPG or WebP picture.", variant: "destructive" }); return; }
    setRights(false);
    setFile(f);
  };
  const send = async () => {
    if (!file || !rights) return;
    const video = file.type.startsWith("video/");
    setPct(0);
    try { const a = await kit.addAsset(video ? "video" : "photo", file, setPct, video ? true : undefined); setFile(null); done(a); }
    catch (e) { toast({ title: "Couldn't add that file", description: (e as Error).message, variant: "destructive" }); }
    finally { setPct(null); }
  };
  const el = <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { offer(e.target.files?.[0]); e.target.value = ""; }} data-testid="media-file" />;
  const panel = pct !== null ? (
    <p className="flex items-center gap-1.5 rounded-lg bg-white p-2 text-[12px] font-semibold text-[#667085]" data-testid="media-uploading"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading {pct}%</p>
  ) : file ? (
    <div className="rounded-lg border border-[#e4e7ec] bg-white p-2.5" data-testid="media-rights-box">
      <p className="truncate text-[12px] font-semibold text-[#101828]" title={file.name}>{file.name}</p>
      <label className="mt-1.5 flex items-start gap-2 text-[12px] font-semibold text-[#344054]"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-0.5" data-testid="scene-media-rights" /> I have the rights to use this</label>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" disabled={!rights} onClick={() => void send()} className="h-8 rounded-lg bg-[#053877] px-3 text-[12px] font-bold text-white disabled:opacity-40" data-testid="media-add">Add it</button>
        <button type="button" onClick={() => setFile(null)} className="h-8 px-1.5 text-[12px] font-semibold text-[#475467]">Cancel</button>
      </div>
    </div>
  ) : null;
  return { choose: () => input.current?.click(), offer, el, panel, busy: !!file || pct !== null };
}
const hasFile = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

/** Scroll the rail (only the rail, never the page) so a just-opened editor or picker is in view. */
function reveal(el: HTMLElement | null) {
  let p = el?.parentElement ?? null;
  while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  if (!el || !p) return;
  const r = el.getBoundingClientRect(), pr = p.getBoundingClientRect();
  if (r.bottom > pr.bottom) p.scrollTop += Math.min(r.bottom - pr.bottom + 8, r.top - pr.top - 8);
}

/** v3 scene types (Studio phase 3 mockup, 21 Nov). The layout follows the type, for players that only know layouts. */
export const TYPES: { id: SceneType; label: string; line: string; layout: Layout }[] = [
  // Names after StreamYard's own picker (Andrew, 21 Nov: "mirror the features"), in our words.
  { id: "single", label: "Speaker view", line: "One person, full frame", layout: "solo" },
  { id: "two", label: "Two people", line: "Side by side", layout: "side" },
  { id: "group", label: "Group discussion", line: "Everyone on stage", layout: "grid" },
  { id: "media", label: "Media presentation", line: "A clip, picture or screen fills the scene", layout: "screen" },
  { id: "profile", label: "Profile", line: "A guest's photo, name and a line about them", layout: "solo" },
];
export const typeOf = (s: Scene): SceneType => s.type ?? (s.layout === "solo" || s.layout === "speaker" ? "single" : s.layout === "side" ? "two" : s.layout === "grid" ? "group" : "media");
export const peopleOf = (s: Scene) => s.people ?? PEOPLE_DEFAULT[typeOf(s)];
const typeLabel = (t: SceneType) => TYPES.find((x) => x.id === t)!.label;
/**
 * Who's on a scene, in plain words, on its card (Andrew, 24 Nov: "How are both of them kind of
 * choreographed together?"): a scene is what viewers see; this says which of the people in the room it shows.
 */
export function whoOn(s: Scene): string {
  if (typeOf(s) === "media") { const n = peopleOf(s); return n === 0 ? "Media only" : `Media + ${n} ${n === 1 ? "person" : "people"}`; }
  if (s.stage?.length) { const n = s.stage.length + 1; return `${n} people`; }
  return "Everyone on stage";
}

/**
 * The left column of the studio (mockup v8): numbered scene cards, the one on air marked
 * ON STAGE, and the keys 1 to 9 to switch. Each scene has a name and a layout. The intro
 * and outro videos sit above and below, each with Play.
 */
export const LAYOUTS: { id: Layout; label: string; icon: ReactNode }[] = [
  { id: "solo", label: "Solo", icon: <rect x="5" y="1" width="12" height="14" rx="2" /> },
  { id: "side", label: "Side by side", icon: <><rect x="1" y="2" width="9" height="12" rx="2" /><rect x="12" y="2" width="9" height="12" rx="2" /></> },
  { id: "grid", label: "Grid", icon: <><rect x="1" y="1" width="9" height="6" rx="1.5" /><rect x="12" y="1" width="9" height="6" rx="1.5" /><rect x="1" y="9" width="9" height="6" rx="1.5" /><rect x="12" y="9" width="9" height="6" rx="1.5" /></> },
  { id: "speaker", label: "Speaker and strip", icon: <><rect x="1" y="1" width="20" height="10" rx="1.5" /><rect x="1" y="12.5" width="6" height="3" rx="1" /><rect x="8" y="12.5" width="6" height="3" rx="1" /></> },
  { id: "screen", label: "Screen share", icon: <><rect x="1" y="1" width="15" height="14" rx="1.5" /><rect x="17" y="1" width="4" height="6" rx="1" /></> },
  { id: "pip", label: "Picture in picture", icon: <><rect x="1" y="1" width="20" height="14" rx="1.5" /><rect x="13" y="8" width="7" height="6" rx="1" opacity="0.55" /></> },
];

/** Two people, tall (Andrew, 23 Dec): its own boxes, so it's a "Two people" scene with a layout. v3 only, like Over/under. */
const TALL = { name: "Two people, tall", line: "Side by side, taller" };
const tallBoxes = (): Scene["boxes"] => BOX_PRESETS.find((p) => p.id === "tall")!.boxes.map((b) => ({ ...b, id: newId() }));

/**
 * Instant scenes (Andrew, 24 Nov: "just do a dropdown… When you click it, it adds it to the bottom of the scene rack,
 * and not live"): the common layouts, one click each. Over/under needs a scene's own layout, so it's v3 only.
 */
type Instant = { id: string; label: string; icon: ReactNode; v3?: true; media?: true; scene: Pick<Scene, "type" | "layout" | "people"> & { boxes?: Scene["boxes"] } };
export const INSTANT: Instant[] = [
  { id: "me", label: "Just me", icon: <rect x="5" y="1" width="12" height="14" rx="2" />, scene: { type: "single", layout: "solo", people: 1 } },
  { id: "side", label: "Side by side", icon: <><rect x="1" y="2" width="9" height="12" rx="2" /><rect x="12" y="2" width="9" height="12" rx="2" /></>, scene: { type: "two", layout: "side", people: 2 } },
  { id: "stack", label: "Over/under", v3: true, icon: <><rect x="5" y="0.5" width="12" height="7" rx="1.5" /><rect x="5" y="8.5" width="12" height="7" rx="1.5" /></>,
    scene: { type: "two", layout: "side", people: 2, boxes: [
      { id: "top", kind: "camera", who: "host", x: 0.27, y: 0.03, w: 0.46, h: 0.46, shape: "rounded", fit: "cover" },
      { id: "bottom", kind: "camera", who: "next", x: 0.27, y: 0.51, w: 0.46, h: 0.46, shape: "rounded", fit: "cover" },
    ] } },
  { id: "corner", label: "Media + me in the corner", media: true, icon: <><rect x="1" y="1" width="20" height="14" rx="1.5" opacity="0.55" /><rect x="14" y="9" width="6" height="5" rx="1" /></>, scene: { type: "media", layout: "screen", people: 1 } },
  { id: "full", label: "Media full screen", media: true, icon: <rect x="1" y="1" width="20" height="14" rx="1.5" opacity="0.55" />, scene: { type: "media", layout: "screen", people: 0 } },
  { id: "group", label: "Group", icon: <><rect x="1" y="1" width="9" height="6" rx="1.5" /><rect x="12" y="1" width="9" height="6" rx="1.5" /><rect x="1" y="9" width="9" height="6" rx="1.5" /><rect x="12" y="9" width="9" height="6" rx="1.5" /></>, scene: { type: "group", layout: "grid", people: 3 } },
];

function InstantMenu({ v3, onPick }: { v3: boolean; onPick: (x: Instant) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) reveal(box.current); }, [open]);
  return (
    <div ref={box} className="shrink-0" data-testid="instant-scene">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#d0d5dd] bg-white text-sm font-semibold text-[#344054] hover:bg-[#f9fafb]" data-testid="instant-scene-open">
        Instant scene <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="mt-1.5 rounded-xl border border-[#e4e7ec] bg-white p-1 shadow-[0_12px_32px_rgba(16,24,40,0.14)]" data-testid="instant-scene-menu">
          {INSTANT.filter((x) => v3 || !x.v3).map((x) => (
            <button key={x.id} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(x); }} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13px] font-semibold text-[#101828] hover:bg-[#f5f8fd]" data-testid={`instant-${x.id}`}>
              <svg width="22" height="16" viewBox="0 0 22 16" fill="#053877" className="shrink-0" aria-hidden>{x.icon}</svg>{x.label}
            </button>
          ))}
          <p className="px-2 pb-1 pt-0.5 text-[11px] leading-snug text-[#667085]">Adds it to the end of your list. Nothing goes on air.</p>
        </div>
      )}
    </div>
  );
}

export function LayoutPicker({ value, onPick, size = "md" }: { value: Layout; onPick: (l: Layout) => void; size?: "sm" | "md" }) {
  const sm = size === "sm";
  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" role="radiogroup" aria-label="Layouts">
      {LAYOUTS.map((l) => {
        const on = l.id === value;
        return (
          <button key={l.id} type="button" role="radio" aria-checked={on} aria-label={l.label} title={l.label} onClick={() => onPick(l.id)} className={`flex items-center justify-center rounded-[10px] ${sm ? "h-8 w-10" : "h-10 w-[46px] sm:w-[54px]"} ${on ? "border-2 border-[#053877] bg-[#eef3fb]" : "border border-[#e4e7ec] bg-white hover:border-[#98a2b3]"}`} data-testid={`layout-${l.id}`}>
            <svg width="22" height="16" viewBox="0 0 22 16" fill={on ? "#053877" : "#98a2b3"} aria-hidden>{l.icon}</svg>
          </button>
        );
      })}
    </div>
  );
}

/**
 * A small drawing of a layout (the ready-made buttons, and a scene card with its own layout). With `media`, the
 * scene's media box shows that media's still (a picture, or a video's poster or first frame), as the Media full
 * card does (Andrew, 1 Dec: "Once a media is loaded it should show the thumbnail within the thumbnail of the scene").
 */
export function BoxThumb({ boxes, light = false, media, className = "" }: { boxes: { kind: RoomBoxKind; x: number; y: number; w: number; h: number; shape?: RoomBoxShape }[]; light?: boolean; media?: Asset | null; className?: string }) {
  const ink = light ? "#053877" : "#ffffff";
  const t = useThumb(media);
  const uid = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 160 90" className={`block w-full rounded-md bg-[#0a3a8f] ${className}`} aria-hidden>
      {boxes.map((b, i) => {
        const r = { x: b.x * 160, y: b.y * 90, width: Math.max(2, b.w * 160), height: Math.max(2, b.h * 90), rx: b.shape === "circle" ? Math.min(b.w * 160, b.h * 90) / 2 : b.shape === "square" ? 0 : 2.5 };
        if (b.kind === "media" && media) {
          const id = `${uid}m${i}`;
          return (
            <g key={i} data-testid="thumb-media">
              <clipPath id={id}><rect {...r} /></clipPath>
              <rect {...r} fill="#101828" />
              {t ? <image href={t.src} x={r.x} y={r.y} width={r.width} height={r.height} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
                : isVideo(media) && <path d={`M${r.x + r.width / 2 - 4} ${r.y + r.height / 2 - 5}v10l8-5z`} fill="#ffffff" fillOpacity={0.8} />}
              <rect {...r} fill="none" stroke={light ? "rgba(5,56,119,0.25)" : "rgba(255,255,255,0.4)"} strokeWidth={0.8} />
            </g>
          );
        }
        return <rect key={i} {...r} fill={ink} fillOpacity={b.kind === "media" ? 0.95 : b.kind === "grid" ? 0.3 : 0.75} stroke={b.kind === "grid" ? ink : light ? "none" : "rgba(16,24,40,0.22)"} strokeWidth={b.kind === "grid" ? 1 : 0.6} strokeDasharray={b.kind === "grid" ? "4 3" : undefined} />;
      })}
    </svg>
  );
}

/**
 * The scenes rail's width (Andrew, 28 Nov: "make the rail wider, kind of pull it back and forth"): a handle on its
 * right edge drags it between 208px and about a quarter of the window (380 at most); the scene pictures grow with it
 * and the stage keeps 16:9 and shrinks to fit. Kept per browser; double-click the handle for the default. Computers only: phones use the scenes sheet.
 */
const SCENES_W = { min: 208, max: 380, step: 16, key: "mv-studio-scenes-w" };
const scenesMax = () => Math.max(SCENES_W.min, Math.min(SCENES_W.max, Math.round(window.innerWidth * 0.28)));
const clampScenes = (n: number) => Math.max(SCENES_W.min, Math.min(scenesMax(), Math.round(n)));
function useScenesWidth() {
  const [w, setW] = useState<number | null>(() => {
    try { const n = Number(localStorage.getItem(SCENES_W.key)); return n >= SCENES_W.min ? n : null; } catch { return null; }
  });
  const keep = (n: number | null) => {
    setW(n);
    try { if (n == null) localStorage.removeItem(SCENES_W.key); else localStorage.setItem(SCENES_W.key, String(n)); } catch { /* private window */ }
  };
  return { w, setW, keep };
}

/**
 * The drag handle between the scenes rail and the stage. It captures the pointer, so a drag never reaches a scene card:
 * nothing is picked and nothing goes on air (the rail never switches live). Arrow keys move it 16px (Shift: 48).
 */
function ScenesResize({ rail, width }: { rail: RefObject<HTMLElement | null>; width: ReturnType<typeof useScenesWidth> }) {
  const [active, setActive] = useState(false);
  const now = () => rail.current?.offsetWidth ?? SCENES_W.min;
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const x0 = e.clientX, w0 = now();
    let last = w0;
    el.setPointerCapture(e.pointerId);
    setActive(true);
    const select = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    const move = (ev: PointerEvent) => { last = clampScenes(w0 + ev.clientX - x0); width.setW(last); };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      document.body.style.userSelect = select;
      setActive(false);
      if (last !== w0) width.keep(last);
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const key = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const by = e.shiftKey ? SCENES_W.step * 3 : SCENES_W.step;
    const to = e.key === "ArrowLeft" ? now() - by : e.key === "ArrowRight" ? now() + by : e.key === "Home" ? SCENES_W.min : e.key === "End" ? scenesMax() : null;
    if (to == null) return;
    e.preventDefault();
    e.stopPropagation(); // never the 1–9 scene keys
    width.keep(clampScenes(to));
  };
  const cur = width.w ?? (rail.current?.offsetWidth || SCENES_W.min);
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Scenes width" aria-valuemin={SCENES_W.min} aria-valuemax={scenesMax()} aria-valuenow={cur} tabIndex={0}
      title="Drag to resize. Double-click to reset." onPointerDown={down} onDoubleClick={() => width.keep(null)} onKeyDown={key}
      className="group relative z-10 hidden shrink-0 cursor-col-resize touch-none outline-none lg:block" style={{ width: 10, marginLeft: -5, marginRight: -5 }} data-testid="scenes-resize">
      <span aria-hidden className={`absolute inset-y-0 left-1/2 -translate-x-1/2 transition-colors ${active ? "bg-[#2e90fa]" : "bg-transparent group-hover:bg-[#b9cdea] group-focus-visible:bg-[#2e90fa]"}`} style={{ width: 2 }} />
      <span aria-hidden className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#d0d5dd] bg-white shadow-sm transition-colors ${active ? "border-[#2e90fa]" : "group-hover:border-[#98a2b3]"}`} style={{ width: 8, height: 36 }} />
    </div>
  );
}

/** The scene to point at right now (kit.spot), for five seconds. */
export function useSpot(kit: RoomKit) {
  const [, tick] = useState(0);
  const at = kit.spot?.at ?? 0;
  useEffect(() => { if (!at) return; const t = window.setTimeout(() => tick((x) => x + 1), Math.max(0, at + 5000 - Date.now()) + 50); return () => window.clearTimeout(t); }, [at]);
  return kit.spot && Date.now() - at < 5000 ? kit.spot.id : null;
}

export function ScenesPanel({ kit, v3 = false, sheet = false, onEditLayout, menu }: { kit: RoomKit; v3?: boolean; sheet?: boolean; onEditLayout?: (sceneId: string) => void; menu?: ReactNode }) {
  const look = kit.look!;
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const scenes = [...look.scenes].sort((a, b) => a.n - b.n);
  const last = scenes[scenes.length - 1]?.n ?? 0;
  const onAir = kit.live.activeScene ?? scenes[0]?.id;
  const castOf = useCast(kit);

  // 1 to 9 put that scene on air, unless they're typing.
  useEffect(() => {
    if (sheet) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      const n = Number(e.key);
      if (!n) return;
      const s = look.scenes.find((x) => x.n === n);
      if (s) { e.preventDefault(); kit.toScene(s.id); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [look.scenes, kit, sheet]);

  // A new scene goes last, or right below one (`below`), moving the later ones (and their keys) down one.
  const [below, setBelow] = useState<number | null>(null);
  // The server numbers scenes by their place in the list (Andrew, 24 Nov: "when I try to add a scene under my
  // first one, the video scene moves up"), so the list always goes out in order, numbered 1, 2, 3…
  const inOrder = (xs: Scene[]) => [...xs].sort((a, b) => a.n - b.n).map((x, i) => ({ ...x, n: i + 1 }));
  const place = (l: typeof look, s: Scene, after: number | null) => {
    if (after === null) return { ...l, scenes: inOrder([...l.scenes, { ...s, n: 99 }]) };
    return { ...l, scenes: inOrder([...l.scenes.map((x) => (x.n > after ? { ...x, n: x.n + 1 } : x)), { ...s, n: after + 1 }]) };
  };
  /**
   * Drag to reorder (Andrew, 24 Nov: "I kept wanting to do that tonight"): a mouse drags the card itself or its grip, a
   * finger drags the grip (so the list still scrolls). A line shows where it lands; the numbers (and keys 1–9) follow the
   * new order. Nothing goes on air: the scene on air stays on air, and a drag never counts as a click.
   */
  const root = useRef<HTMLElement>(null);
  const width = useScenesWidth();
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const dragged = useRef(0);
  const slotAt = (y: number) => {
    let i = 0;
    for (const r of Array.from(root.current?.querySelectorAll<HTMLElement>("[data-scene-row]") ?? [])) { const b = r.getBoundingClientRect(); if (y > b.top + b.height / 2) i++; }
    return i;
  };
  const moveTo = (id: string, slot: number) => kit.change((l) => {
    const xs = [...l.scenes].sort((a, b) => a.n - b.n);
    const from = xs.findIndex((x) => x.id === id);
    if (from < 0) return l;
    const to = slot > from ? slot - 1 : slot;
    if (to === from) return l;
    const [it] = xs.splice(from, 1);
    xs.splice(to, 0, it);
    return { ...l, scenes: xs.map((x, i) => ({ ...x, n: i + 1 })) };
  });
  const beginDrag = (id: string, e: ReactPointerEvent, grip: boolean) => {
    if (e.pointerType === "mouse" ? e.button !== 0 : !grip) return;
    if (grip) e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
    let on = false;
    const scroller = root.current;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!on) { on = true; document.body.style.userSelect = "none"; }
      ev.preventDefault();
      if (scroller) { const r = scroller.getBoundingClientRect(); if (ev.clientY < r.top + 48) scroller.scrollBy(0, -14); else if (ev.clientY > r.bottom - 48) scroller.scrollBy(0, 14); }
      setDrag({ id, to: slotAt(ev.clientY) });
    };
    const end = (ev: PointerEvent, drop: boolean) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (!on) return;
      document.body.style.userSelect = "";
      dragged.current = Date.now();
      if (drop) moveTo(id, slotAt(ev.clientY));
      setDrag(null);
    };
    const up = (ev: PointerEvent) => end(ev, true);
    const cancel = (ev: PointerEvent) => end(ev, false);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };
  // The click that ends a drag never puts the scene on air.
  // v3 with the one editor: Rename is on the card, and a new scene opens the editor once it's in the look.
  const one = v3 && !!onEditLayout;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [openNext, setOpenNext] = useState<string | null>(null);
  useEffect(() => {
    if (openNext && onEditLayout && look.scenes.some((x) => x.id === openNext)) { setOpenNext(null); onEditLayout(openNext); }
  }, [openNext, look.scenes, onEditLayout]);
  // A clip just added from Media (or picked there again): bring its card into view and ring it for a moment.
  const spotted = useSpot(kit);
  useEffect(() => { if (spotted) root.current?.querySelector(`[data-scene-row="${spotted}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [spotted, kit.spot?.at]);
  const pickScene = (id: string) => { if (Date.now() - dragged.current > 400) kit.toScene(id); };
  const add = (type?: SceneType, people?: number, media?: Asset | null, edit = true, tall = false) => {
    const n = below !== null ? below + 1 : last + 1;
    if (look.scenes.length >= LIMITS.scenes) return;
    const t = type && TYPES.find((x) => x.id === type)!;
    // v3: a new scene starts with the studio's starting background (look.background).
    const s: Scene = t
      ? { id: newId(), n, name: t.label, layout: t.layout, stage: [], type: t.id, people: people ?? PEOPLE_DEFAULT[t.id], look: { background: look.background }, ...(t.id === "profile" ? { profile: { photo: null, name: "", title: "", line: "", links: [] } } : {}), ...(t.id === "media" && media ? { media, name: (media.name || t.label).replace(/\.[a-z0-9]{2,4}$/i, "").slice(0, LIMITS.sceneName) } : {}), ...(tall ? { name: TALL.name, boxes: tallBoxes() } : {}) }
      : { id: newId(), n, name: `Scene ${n}`, layout: "grid", stage: [] };
    const after = below;
    kit.change((l) => place(l, s, after));
    setPicking(false);
    setBelow(null);
    if (one) { if (edit) setOpenNext(s.id); } else setEditing(edit ? s.id : null);
  };
  /** An instant scene: last in the list, named for its layout, never on air; a media one opens its editor to pick what it shows. */
  const addInstant = (x: Instant) => {
    if (look.scenes.length >= LIMITS.scenes) return;
    const s: Scene = { id: newId(), n: last + 1, name: x.label, stage: [], ...x.scene, ...(x.scene.boxes ? { boxes: x.scene.boxes.map((b) => ({ ...b })) } : {}), ...(x.media ? { media: null } : {}), look: { background: look.background } };
    kit.change((l) => place(l, s, null));
    setPicking(false);
    setBelow(null);
    if (one) { if (x.media) setOpenNext(s.id); } else setEditing(x.media ? s.id : null);
  };
  const duplicate = (s: Scene) => {
    if (look.scenes.length >= LIMITS.scenes) return;
    const copy: Scene = { ...JSON.parse(JSON.stringify(s)) as Scene, id: newId(), name: `${s.name} copy`.slice(0, LIMITS.sceneName) };
    kit.change((l) => place(l, copy, s.n));
  };
  const addBelow = (s: Scene) => { setBelow(s.n); setPicking(true); };
  const remove = (s: Scene) => {
    if (!window.confirm(`Delete ${s.name}?`)) return;
    const next = scenes.find((x) => x.id !== s.id);
    kit.change((l) => ({ ...l, scenes: inOrder(l.scenes.filter((x) => x.id !== s.id)) }));
    if (onAir === s.id && next) kit.toScene(next.id, true);
    setEditing(null);
  };

  return (
    <>
    <aside ref={root} className={sheet ? "flex flex-col gap-3 px-4 pb-6 pt-2" : "hidden w-[208px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-[#e4e7ec] bg-white px-3.5 pb-4 pt-[18px] lg:flex 2xl:w-[232px]"} style={!sheet && width.w ? { width: clampScenes(width.w) } : undefined} data-testid={sheet ? "scenes-sheet" : "scenes-panel"}>
      {!sheet && <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><p className="text-[15px] font-bold">Scenes</p>{last > 1 && <p className="text-xs text-[#667085]">Press 1–{last} to switch. Drag to reorder.</p>}</div>{menu}</div>}
      {sheet && menu && <div className="flex items-center justify-between"><p className="text-xs text-[#667085]">Templates and saved setups</p>{menu}</div>}
      {/* Scenes vs People (Andrew, 24 Nov). */}
      <p className="rounded-lg bg-[#f5f8fd] px-2.5 py-2 text-[11.5px] leading-snug text-[#344054]" data-testid="scenes-vs-people">Scenes = what viewers see. People = who's in the room.</p>
      {!v3 && <VideoSlot slot="intro" kit={kit} />}
      {scenes.map((s, i) => (
        <div key={s.id} data-scene-row={s.id} className={`relative rounded-xl transition-shadow ${drag?.id === s.id ? "opacity-50" : ""} ${spotted === s.id ? "shadow-[0_0_0_3px_#fff,0_0_0_6px_#F0A71F]" : ""}`} data-spot={spotted === s.id || undefined}>
          {drag && drag.to === i && <DropLine top />}
          {drag && drag.to === scenes.length && i === scenes.length - 1 && <DropLine />}
          <SceneCard s={s} kit={kit} v3={v3} sheet={sheet} cast={castOf(s)} onDragStart={(e, grip) => beginDrag(s.id, e, grip)} onChooseMedia={() => setEditing(s.id)} on={onAir === s.id} next={kit.live.playing?.slot === "countdown" && kit.live.playing.next === s.id} onPick={() => pickScene(s.id)}
            full={look.scenes.length >= LIMITS.scenes}
            renaming={renaming === s.id} onRenamed={() => setRenaming(null)}
            onRename={() => { if (one) { setEditing(null); setRenaming(s.id); } else setEditing(editing === s.id ? null : s.id); }} onEditLayout={onEditLayout ? () => { setEditing(null); onEditLayout(s.id); } : undefined} onDuplicate={() => duplicate(s)} onAddBelow={() => addBelow(s)} onDelete={look.scenes.length > 1 ? () => remove(s) : undefined} />
          {editing === s.id && <SceneEditor s={s} kit={kit} v3={v3} onDelete={look.scenes.length > 1 ? () => remove(s) : undefined} onClose={() => setEditing(null)} />}
          {picking && below === s.n && <div className="mt-3"><TypePicker kit={kit} v3={v3} onPick={add} onClose={() => { setPicking(false); setBelow(null); }} /></div>}
        </div>
      ))}
      {look.scenes.length < LIMITS.scenes && <InstantMenu v3={v3} onPick={addInstant} />}
      {look.scenes.length < LIMITS.scenes && (picking && below === null
        ? <TypePicker kit={kit} v3={v3} onPick={add} onClose={() => setPicking(false)} />
        : <button type="button" onClick={() => { setBelow(null); setPicking(true); }} className="h-[42px] shrink-0 rounded-xl border border-dashed border-[#98a2b3] bg-white text-sm font-semibold text-[#344054] hover:bg-[#f9fafb]" data-testid="scene-add">+ New scene</button>)}
      {!v3 && <VideoSlot slot="outro" kit={kit} />}
    </aside>
    {!sheet && <ScenesResize rail={root} width={width} />}
    </>
  );
}

/** v3: what kind of scene, and for a group how many people. More types come with the add-on. */
function TypePicker({ kit, v3, onPick, onClose }: { kit: RoomKit; v3: boolean; onPick: (t: SceneType, people?: number, media?: Asset | null, edit?: boolean, tall?: boolean) => void; onClose: () => void }) {
  const [group, setGroup] = useState(3);
  const [mediaStep, setMediaStep] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { reveal(box.current); }, [mediaStep]);
  // Media presentation goes straight to the file picker (Andrew via PM, 24 Nov); the other two ways wait beside it.
  const add = useAddMedia(kit, (a) => onPick("media", undefined, a));
  const choice = "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[13px] font-bold text-[#101828] hover:bg-[#f5f8fd]";
  return (
    <div ref={box} className="shrink-0 rounded-xl border border-[#e4e7ec] bg-white p-2 shadow-[0_12px_32px_rgba(16,24,40,0.14)]" data-testid={mediaStep ? "scene-media-step" : "scene-type-picker"}>
      {add.el}
      <div className="flex items-center justify-between px-1.5 pb-1"><span className="text-xs font-bold uppercase tracking-[0.06em] text-[#667085]">{mediaStep ? "Media presentation" : "New scene"}</span><button type="button" onClick={onClose} aria-label="Close" className="text-[#667085] hover:text-[#101828]"><X className="h-4 w-4" /></button></div>
      {mediaStep ? (add.panel ? <div className="p-0.5">{add.panel}</div> : <>
        <button type="button" onClick={add.choose} className={choice} data-testid="new-media-upload"><Plus className="h-4 w-4 text-[#053877]" /> Upload a video or picture</button>
        <button type="button" onClick={() => onPick("media")} className={choice} data-testid="new-media-pick"><ImageIcon className="h-4 w-4 text-[#053877]" /> Pick from Media</button>
        <button type="button" onClick={() => onPick("media", undefined, null, false)} className={choice} data-testid="new-media-screen"><MonitorUp className="h-4 w-4 text-[#053877]" /> A shared screen</button>
        <button type="button" onClick={() => setMediaStep(false)} className="mt-1 px-2 text-[12px] font-semibold text-[#667085] hover:text-[#101828]">Back</button>
      </>) : <>
      {TYPES.map((t) => (
        <Fragment key={t.id}>
        <div className="rounded-lg hover:bg-[#f5f8fd]">
          <button type="button" onClick={() => { if (t.id === "media") { add.choose(); setMediaStep(true); } else onPick(t.id, t.id === "group" ? group : undefined); }} className="block w-full px-2 py-1.5 text-left" data-testid={`scene-type-${t.id}`}>
            <span className="block text-[13px] font-bold">{t.label}</span><span className="block text-[11px] leading-snug text-[#667085]">{t.line}</span>
          </button>
          {t.id === "group" && (
            <div className="flex gap-1 px-2 pb-2" role="radiogroup" aria-label="People in the group">
              {[2, 3, 4, 5, 6].map((n) => <button key={n} type="button" role="radio" aria-checked={group === n} onClick={() => setGroup(n)} className={`h-6 flex-1 rounded-md text-[11px] font-bold ${group === n ? "bg-[#053877] text-white" : "bg-[#f2f4f7] text-[#344054]"}`}>{n === 6 ? "6+" : n}</button>)}
            </div>
          )}
        </div>
        {t.id === "two" && v3 && (
          <button type="button" onClick={() => onPick("two", 2, null, true, true)} className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-[#f5f8fd]" data-testid="scene-type-tall">
            <span className="block text-[13px] font-bold">{TALL.name}</span><span className="block text-[11px] leading-snug text-[#667085]">{TALL.line}</span>
          </button>
        )}
        </Fragment>
      ))}
      <div className="mt-1 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[#98a2b3]" title="Screen and speaker, picture in picture and a panel with a topic bar come with an add-on">
        <Lock className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 flex-1"><span className="block text-[12px] font-semibold">More scene types</span><span className="block text-[11px]">With the add-on</span></span>
      </div>
      </>}
    </div>
  );
}

/** Where a dragged scene lands. */
function DropLine({ top = false }: { top?: boolean }) {
  return <span aria-hidden className={`pointer-events-none absolute inset-x-0 z-30 h-[3px] rounded-full bg-[#053877] ${top ? "-top-[7.5px]" : "-bottom-[7.5px]"}`} data-testid="scene-drop-line" />;
}

/** Rename right on the card (v3): Enter or clicking away keeps it, Escape leaves the old name. */
function RenameField({ s, kit, onDone }: { s: Scene; kit: RoomKit; onDone: () => void }) {
  const done = useRef(false);
  const save = (v: string) => {
    if (done.current) return;
    done.current = true;
    const name = v.replace(/\s+/g, " ").trim().slice(0, LIMITS.sceneName);
    if (name && name !== s.name) kit.change((l) => ({ ...l, scenes: l.scenes.map((x) => (x.id === s.id ? { ...x, name } : x)) }));
    onDone();
  };
  return (
    <div className="absolute inset-x-0 bottom-0 z-[5] rounded-b-[12px] bg-white px-2 py-1.5">
      <input autoFocus defaultValue={s.name} maxLength={LIMITS.sceneName} onFocus={(e) => e.currentTarget.select()} aria-label="Scene name"
        onKeyDown={(e) => { if (e.key === "Enter") save(e.currentTarget.value); if (e.key === "Escape") { done.current = true; onDone(); } }}
        onBlur={(e) => save(e.currentTarget.value)}
        className="h-8 w-full rounded-md border border-[#053877] bg-white px-2 text-[13px] font-bold outline-none" data-testid="scene-rename-input" />
    </div>
  );
}

function SceneCard({ s, kit, v3, cast, on, next, full, sheet = false, onPick, onDragStart, onChooseMedia, onRename, onEditLayout, onDuplicate, onAddBelow, onDelete, renaming = false, onRenamed }: { sheet?: boolean; s: Scene; kit: RoomKit; v3: boolean; cast: string[]; on: boolean; next: boolean; full: boolean; renaming?: boolean; onRenamed?: () => void; onPick: () => void; onDragStart: (e: ReactPointerEvent, grip: boolean) => void; onChooseMedia: () => void; onRename: () => void; onEditLayout?: () => void; onDuplicate: () => void; onAddBelow: () => void; onDelete?: () => void }) {
  const look = kit.look!;
  const [menu, setMenu] = useState(false);
  const media = isMediaScene(s);
  const [drag, setDrag] = useState(false);
  const add = useAddMedia(kit, (a) => kit.change((l) => ({ ...l, scenes: l.scenes.map((x) => (x.id === s.id ? { ...x, media: a } : x)) })));
  // A video or picture dropped on a media scene's card goes into that scene.
  const drop = media ? {
    onDragOver: (e: DragEvent) => { if (hasFile(e)) { e.preventDefault(); setDrag(true); } },
    onDragLeave: () => setDrag(false),
    onDrop: (e: DragEvent) => { if (!hasFile(e)) return; e.preventDefault(); setDrag(false); add.offer(e.dataTransfer.files?.[0]); },
  } : {};
  const item = "flex w-full [&>svg]:shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold text-[#101828] hover:bg-[#f2f4f7] disabled:opacity-40 disabled:hover:bg-transparent";
  const pick = (fn: () => void) => () => { setMenu(false); fn(); };
  const logo = s.look && "logo" in s.look ? s.look.logo : look.logo;
  // The layout drawing is white so it shows clearly on the dark, blue and picture backgrounds;
  // navy on the light one.
  const cardBg = s.look?.background ?? look.background;
  const lightBg = cardBg.kind === "color" && cardBg.value === "light";
  // Picked, but the stage shows "We'll be right back": the navy edge stays, the green ON STAGE waits for someone on it.
  const stageAway = useStageAway();
  // Nothing picked yet: add it right here (beside the card's button, so pressing it never puts the scene on air).
  const pickMedia = (at: string) => media && !s.media && !add.busy && (
    <button type="button" onClick={add.choose} className={`absolute flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 text-[11px] font-bold text-[#053877] shadow-[0_2px_8px_rgba(16,24,40,0.25)] hover:bg-[#eef3fb] ${at}`} data-testid="scene-card-add-media">
      <Plus className="h-3.5 w-3.5" /> Add a video or picture
    </button>
  );
  // Beside the name, above the number, so it never covers anyone in the picture (PM, 23 Dec: it hid the host's initials).
  const more = (at: string) => (
    <button type="button" onClick={() => setMenu(!menu)} aria-label={`${s.name}: more`} aria-expanded={menu} title="Scene options" className={`absolute flex items-center justify-center text-[#344054] transition-colors hover:text-[#101828] ${at}`} data-testid={`scene-menu-${s.n}`}><MoreHorizontal className="h-4 w-4" /></button>
  );
  // On a phone the picture sits beside the name, so nine cards stay a short list.
  const pic = `aspect-video ${sheet ? "w-[148px] shrink-0" : "w-full"}`;
  return (
    <div {...drop} data-scene-card className={`group relative shrink-0 rounded-[14px] ${drag ? "border-2 border-dashed border-[#053877] bg-[#eef3fb]" : on ? "border-2 border-[#053877] shadow-[0_6px_16px_rgba(5,56,119,0.16)]" : next ? "border-2 border-[#F0A71F] shadow-[0_0_0_4px_rgba(240,167,31,0.2)]" : "border border-[#e4e7ec]"}`} data-testid={`scene-${s.n}`}>
      {add.el}
      {/* The clip is on the button, not the card, so the ⋯ menu isn't cut off. */}
      <button type="button" data-scene-pick onClick={onPick} onPointerDown={(e) => onDragStart(e, false)} onDragStart={(e) => e.preventDefault()} className={`w-full select-none overflow-hidden rounded-[12px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[#2e90fa] [-webkit-user-drag:none] ${sheet ? "flex" : "block"}`} aria-label={`Show on stage: ${s.name} (key ${s.n})`} aria-pressed={on}>
        {/* The whole stage, small: 16:9, the same background, everything where the stage draws it (Andrew, 23 Dec). */}
        <div className={`relative overflow-hidden ${pic}`}>
          {/* The scenes that aren't on stage step back a little, and come forward when pointed at (Andrew, 23 Dec: "Fades the
              other scenes"). Only the picture fades: the name stays easy to read. */}
          <div className={`absolute inset-0 transition-opacity duration-150 motion-reduce:transition-none ${on || next ? "" : "opacity-60 group-hover:opacity-100 group-focus-within:opacity-100"}`} style={{ background: v3 ? stageBg(cardBg) : bgCss(cardBg) }} data-testid="scene-frame">
          <MiniScene s={s} cast={cast} light={lightBg} />
          {logo && <img src={logo.asset.url} alt="" className={`absolute h-auto w-[11.7%] ${logo.corner.startsWith("b") ? "bottom-[4%]" : "top-[4%]"} ${logo.corner.endsWith("l") ? "left-[3%]" : "right-[3%]"}`} />}
          </div>
          {/* Pointed at, or reached with Tab: what a click does. It's part of the card's one button, so the whole picture still
              switches in a click. It keeps clear of the grip and "Add a video or picture". Never on a phone: a tap switches. */}
          {!on && !sheet && <span aria-hidden className="absolute inset-0 bg-[#101828]/30 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-has-[[data-scene-pick]:focus-visible]:opacity-100 motion-reduce:transition-none" data-testid="scene-show">
            <span className={`absolute inset-x-[38px] mx-auto flex h-[30px] max-w-[160px] -translate-y-1/2 items-center justify-center whitespace-nowrap rounded-lg bg-white text-[12px] font-bold text-[#053877] shadow-[0_2px_8px_rgba(16,24,40,0.25)] ${media && !s.media ? "top-[41%]" : "top-1/2"}`}>Show on stage</span>
          </span>}
          {on && !stageAway && <span className="absolute left-2.5 top-2.5 rounded-full bg-[#12b76a] px-[7px] py-0.5 text-[10px] font-bold tracking-[0.02em] text-white">ON STAGE</span>}
          {!on && next && <span className="absolute left-2.5 top-2.5 rounded-full bg-[#F0A71F] px-[7px] py-0.5 text-[10px] font-bold tracking-[0.02em] text-[#101828]">TAKE ME NEXT</span>}
        </div>
        <div className={`flex justify-between gap-2 bg-white px-3 py-2 ${sheet ? "min-w-0 flex-1 items-start" : ""}`}>
          <span className="min-w-0"><span className={`block truncate text-[13px] font-bold ${sheet ? "pr-7" : ""}`}>{s.name}</span>{v3 ? (s.boxes?.length ? <span className="block text-[11px] text-[#667085]">Your own layout</span> : <span className="flex items-center gap-1 text-[11px] text-[#667085]">{typeOf(s) === "media" ? "Media" : typeOf(s) === "group" ? "Group" : typeLabel(typeOf(s))} · <Users className="h-3 w-3" aria-label="People on stage" />{peopleOf(s)}</span>)
            : <span className="flex items-center gap-1 text-[11px] text-[#667085]" data-testid="scene-who"><Users className="h-3 w-3 shrink-0" aria-hidden />{whoOn(s)}</span>}</span>
          <span className="self-end rounded-md bg-[#f2f4f7] px-[7px] py-px text-xs font-semibold text-[#667085]">{s.n}</span>
        </div>
      </button>
      {renaming && <RenameField s={s} kit={kit} onDone={() => onRenamed?.()} />}
      {/* Drag to reorder (StreamYard's grip, Andrew 24 Nov: he couldn't find the hidden one). Always there, stronger on
          hover; the only way a finger drags, so it's touch-sized and the browser doesn't scroll from it. */}
      <div className={`pointer-events-none absolute left-0 top-0 ${pic}`}>
        <span onPointerDown={(e) => onDragStart(e, true)} title="Drag to reorder" aria-label={`Drag to reorder ${s.name}`} className={`pointer-events-auto absolute ${sheet ? "left-1" : "left-2"} top-1/2 flex h-9 w-6 -translate-y-1/2 cursor-grab touch-none select-none items-center justify-center rounded-md bg-white/90 text-[#667085] shadow transition-colors hover:text-[#101828] group-hover:text-[#344054] active:cursor-grabbing`} data-testid={`scene-grip-${s.n}`}><GripVertical className="h-4 w-4" /></span>
        {!sheet && pickMedia("pointer-events-auto left-1/2 bottom-1.5 -translate-x-1/2")}
        {!sheet && more("pointer-events-auto right-1.5 top-full mt-0.5 h-6 w-7 rounded-md hover:bg-[#f2f4f7]")}
      </div>
      {sheet && pickMedia("bottom-2 left-[160px]")}
      {add.panel && <div className="border-t border-[#e4e7ec] p-1.5">{add.panel}</div>}
      {sheet && more("right-2.5 top-2.5 h-7 w-7 rounded-full bg-white/90 shadow")}
      {menu && (
        <>
          <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(false)} />
          {/* Scene ⋯ (StreamYard's own set, Andrew 21 Nov). Nothing here puts a scene on air. */}
          <div className="absolute left-1.5 top-10 z-20 w-max min-w-[calc(100%-12px)] whitespace-nowrap rounded-xl border border-[#e4e7ec] bg-white p-1 shadow-[0_12px_32px_rgba(16,24,40,0.18)]" data-testid={`scene-menu-list-${s.n}`}>
            {/* One Edit, one editor (Andrew, 20 Dec: "1" to the picture): Rename on the card, Edit opens the editor on the
                stage, where the scene's name, what it shows, who's in it and its boxes all are. */}
            {v3 && onEditLayout ? <>
              <button type="button" onClick={pick(onRename)} className={item} data-testid="scene-rename"><Pencil className="h-4 w-4" /> Rename</button>
              <button type="button" onClick={pick(onEditLayout)} className={item} data-testid="scene-edit"><LayoutDashboard className="h-4 w-4" /> Edit</button>
            </> : <>
              <button type="button" onClick={pick(onRename)} className={item} data-testid="scene-rename"><Pencil className="h-4 w-4" /> {v3 ? "Rename and edit" : "Rename"}</button>
              {media && <button type="button" onClick={pick(onChooseMedia)} className={item} data-testid="scene-choose-media"><ImageIcon className="h-4 w-4" /> Choose video or picture</button>}
            </>}
            <button type="button" onClick={pick(onDuplicate)} disabled={full} title={full ? "9 scenes is the most" : undefined} className={item} data-testid="scene-duplicate"><Copy className="h-4 w-4" /> Duplicate</button>
            <button type="button" onClick={pick(onAddBelow)} disabled={full} title={full ? "9 scenes is the most" : undefined} className={item} data-testid="scene-add-below"><Plus className="h-4 w-4" /> Add scene below</button>
            {onDelete && <><div className="my-1 h-px bg-[#eaecf0]" /><button type="button" onClick={pick(onDelete)} className={`${item} text-[#b42318]`} data-testid="scene-delete"><Trash2 className="h-4 w-4" /> Delete scene</button></>}
          </div>
        </>
      )}
    </div>
  );
}

function SceneEditor({ s, kit, v3, onDelete, onClose }: { s: Scene; kit: RoomKit; v3: boolean; onDelete?: () => void; onClose: () => void }) {
  const set = (p: Partial<Scene>) => kit.change((l) => ({ ...l, scenes: l.scenes.map((x) => (x.id === s.id ? { ...x, ...p } : x)) }));
  const type = typeOf(s);
  const people = peopleOf(s);
  const min = type === "media" ? 0 : 1;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (v3) reveal(box.current); }, [v3]);
  return (
    <div ref={box} className="mt-2 rounded-xl border border-[#e4e7ec] bg-[#fcfcfd] p-3" data-testid="scene-editor">
      <div className="flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-[0.06em] text-[#667085]">Scene {s.n}</span><button type="button" onClick={onClose} aria-label="Done editing" className="text-[#667085] hover:text-[#101828]"><X className="h-4 w-4" /></button></div>
      <input value={s.name} onChange={(e) => set({ name: e.target.value.slice(0, LIMITS.sceneName) })} aria-label="Scene name" className="mt-2 h-9 w-full rounded-lg border border-[#d0d5dd] bg-white px-2.5 text-sm outline-none focus:border-[#053877]" />
      {v3 ? (
        <>
          <label className="mt-3 block text-xs font-semibold text-[#475467]" htmlFor={`type-${s.id}`}>Scene type</label>
          <Select id={`type-${s.id}`} value={type} onChange={(e) => { const t = TYPES.find((x) => x.id === e.target.value)!; set({ type: t.id, layout: t.layout, people: PEOPLE_DEFAULT[t.id], ...(t.id === "profile" && !s.profile ? { profile: { photo: null, name: "", title: "", line: "", links: [] } } : {}) }); }} wrap="mt-1.5 w-full" className="h-9 rounded-lg border border-[#d0d5dd] bg-white pl-3 text-sm" data-testid="scene-type">
            {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </Select>
          {s.boxes?.length ? <p className="mt-3 rounded-lg bg-[#eef3fb] px-2.5 py-2 text-[11px] leading-snug text-[#344054]" data-testid="scene-own-layout">This scene has its own layout. Use ⋯ → Edit layout to change who shows and where.</p> : <>
          <p className="mt-3 text-xs font-semibold text-[#475467]">People on stage</p>
          <div className="mt-1.5 flex items-center gap-2" data-testid="scene-people">
            <button type="button" onClick={() => set({ people: Math.max(min, people - 1) })} disabled={people <= min} aria-label="Fewer people" className="h-8 w-8 rounded-lg border border-[#d0d5dd] bg-white text-base font-bold disabled:opacity-40">−</button>
            <span className="w-6 text-center text-sm font-bold tabular-nums">{people}</span>
            <button type="button" onClick={() => set({ people: Math.min(9, people + 1) })} disabled={people >= 9} aria-label="More people" className="h-8 w-8 rounded-lg border border-[#d0d5dd] bg-white text-base font-bold disabled:opacity-40">+</button>
            <span className="text-[11px] leading-snug text-[#667085]">{type === "media" ? (people === 0 ? "The media fills the scene" : people === 1 ? "One person in a corner" : "People in a strip") : ""}</span>
          </div></>}
          {type === "media" && <MediaPick s={s} kit={kit} set={set} upload />}
          {type === "profile" && <ProfileFields s={s} kit={kit} set={set} />}
        </>
      ) : type === "media" && s.type === "media" ? (
        // v2 (Andrew, 24 Nov: "It just drops down to scene 2 and then asks for a layout"): a Media presentation
        // asks what it shows, and how many people sit with it; the layout icons wait under More layouts.
        <>
          <MediaPick s={s} kit={kit} set={set} upload />
          <p className="mt-3 text-xs font-semibold text-[#475467]">People on stage</p>
          <div className="mt-1.5 flex items-center gap-2" data-testid="scene-people">
            <button type="button" onClick={() => set({ people: Math.max(0, people - 1) })} disabled={people <= 0} aria-label="Fewer people" className="h-8 w-8 rounded-lg border border-[#d0d5dd] bg-white text-base font-bold disabled:opacity-40">−</button>
            <span className="w-6 text-center text-sm font-bold tabular-nums">{people}</span>
            <button type="button" onClick={() => set({ people: Math.min(9, people + 1) })} disabled={people >= 9} aria-label="More people" className="h-8 w-8 rounded-lg border border-[#d0d5dd] bg-white text-base font-bold disabled:opacity-40">+</button>
            <span className="text-[11px] leading-snug text-[#667085]">{people === 0 ? "The media fills the scene" : people === 1 ? "One person in a corner" : "People in a strip"}</span>
          </div>
          <details className="mt-3" data-testid="scene-more-layouts">
            <summary className="cursor-pointer text-xs font-semibold text-[#053877]">More layouts</summary>
            <div className="mt-1.5"><LayoutPicker value={s.layout} onPick={(layout) => set({ layout, type: undefined, people: undefined, media: undefined })} size="sm" /></div>
          </details>
        </>
      ) : (
        <>
          <p className="mt-3 text-xs font-semibold text-[#475467]">Layout</p>
          <div className="mt-1.5"><LayoutPicker value={s.layout} onPick={(layout) => set({ layout })} size="sm" /></div>
        </>
      )}
      <div className="mt-3 flex items-center justify-between">
        <button type="button" onClick={onClose} className="h-8 rounded-lg bg-[#053877] px-3 text-xs font-bold text-white">Done</button>
        {onDelete && <button type="button" onClick={onDelete} className="flex items-center gap-1 text-xs font-semibold text-[#667085] hover:text-[#b42318]"><Trash2 className="h-3.5 w-3.5" /> Delete</button>}
      </div>
    </div>
  );
}

/**
 * A media scene shows one clip or picture from Media (or a shared screen when it has none). `upload`
 * (the v2 editor, where there's no Media tab): "What does this scene show?" with Upload one beside the list.
 */
function MediaPick({ s, kit, set, upload = false }: { s: Scene; kit: RoomKit; set: (p: Partial<Scene>) => void; upload?: boolean }) {
  const look = kit.look!;
  const add = useAddMedia(kit, (a) => set({ media: a }));
  const all = [...(look.videos ?? []).map((v) => v.asset), ...(look.backgrounds ?? []), ...look.logos, ...(s.media ? [s.media] : [])].filter((a, i, xs) => xs.findIndex((b) => b.id === a.id) === i);
  return (
    <>
      <p className="mt-3 block text-xs font-semibold text-[#475467]" id={`media-${s.id}`}>{upload ? "What does this scene show?" : "Shows"}</p>
      {/* Upload first (Andrew via PM, 24 Nov): the scene is where people look for it. */}
      {upload && <>
        {add.el}
        {add.panel ? <div className="mt-1.5">{add.panel}</div>
          : <button type="button" onClick={add.choose} className="mt-1.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#98a2b3] bg-white text-[12px] font-semibold text-[#344054] hover:bg-[#f9fafb]" data-testid="scene-media-upload"><Plus className="h-3.5 w-3.5" /> Upload a video or picture</button>}
      </>}
      <div role="radiogroup" aria-labelledby={`media-${s.id}`} className="mt-1.5 max-h-[232px] space-y-1 overflow-y-auto" data-testid="scene-media">
        {[null, ...all].map((a) => {
          const on = (s.media?.id ?? null) === (a?.id ?? null);
          const name = !a ? "A shared screen" : a.name || (isVideo(a) ? "Video" : "Picture");
          return (
            <button key={a?.id ?? "screen"} type="button" role="radio" aria-checked={on} onClick={() => set({ media: a })} title={name}
              className={`flex w-full items-center gap-2 rounded-lg border p-1.5 text-left ${on ? "border-[#053877] bg-[#eef3fb]" : "border-[#e4e7ec] bg-white hover:bg-[#f9fafb]"}`} data-testid={`scene-media-${a?.id ?? "screen"}`}>
              <MediaTile a={a} className="h-[34px] w-[60px] shrink-0" />
              <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[#101828]">{name}</span>
              {on && <Check className="mr-1 h-4 w-4 shrink-0 text-[#053877]" aria-hidden />}
            </button>
          );
        })}
      </div>
      {!upload && !all.length && <p className="mt-1 text-[11px] text-[#98a2b3]">Add clips or pictures in Media to show one here.</p>}
      {/* A clip plays once, then the studio goes back to the scene before it; ticked, it loops instead. */}
      {isVideo(s.media) && <label className="mt-2 flex items-start gap-2 text-[12px] font-semibold text-[#344054]"><input type="checkbox" checked={s.loop === true} onChange={(e) => set({ loop: e.target.checked })} className="mt-0.5" data-testid="scene-media-loop" /> Loop it until I pick another scene</label>}
      {upload && !s.media && <p className="mt-1.5 text-[11px] leading-snug text-[#667085]">A shared screen: press Present or invite, then Share screen.</p>}
    </>
  );
}

/** The profile scene: photo, name, title, one line and up to 3 links (shown, not clickable). */
function ProfileFields({ s, kit, set }: { s: Scene; kit: RoomKit; set: (p: Partial<Scene>) => void }) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null);
  const p = s.profile ?? { photo: null, name: "", title: "", line: "", links: [] };
  const put = (q: Partial<typeof p>) => set({ profile: { ...p, ...q } });
  const field = "mt-1 h-8 w-full rounded-lg border border-[#d0d5dd] bg-white px-2 text-[13px] outline-none focus:border-[#053877]";
  const pick = async (f?: File) => {
    if (!f) return;
    setPct(0);
    try { const a = await kit.addAsset("photo", f, setPct); kit.change((l) => ({ ...l, scenes: l.scenes.map((x) => (x.id === s.id ? { ...x, profile: { ...(x.profile ?? p), photo: a } } : x)) })); }
    catch (e) { toast({ title: "Couldn't add the photo", description: (e as Error).message, variant: "destructive" }); }
    finally { setPct(null); if (input.current) input.current.value = ""; }
  };
  return (
    <div className="mt-3 border-t border-[#eaecf0] pt-3" data-testid="profile-fields">
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => input.current?.click()} disabled={pct !== null} aria-label="Add a photo" className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-dashed border-[#98a2b3] bg-white text-[#667085]">
          {pct !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : p.photo ? <img src={p.photo.url} alt="" className="h-full w-full object-cover" /> : <Plus className="h-4 w-4" />}
        </button>
        <span className="text-[11px] text-[#667085]">{p.photo ? "Press to change the photo" : "Add their photo"}</span>
      </div>
      <input value={p.name} onChange={(e) => put({ name: e.target.value.slice(0, 60) })} placeholder="Name" aria-label="Name" className={`${field} mt-2`} />
      <input value={p.title} onChange={(e) => put({ title: e.target.value.slice(0, 80) })} placeholder="Title, e.g. Army veteran, author" aria-label="Title" className={field} />
      <input value={p.line} onChange={(e) => put({ line: e.target.value.slice(0, 140) })} placeholder="One line about them" aria-label="One line about them" className={field} />
      {[0, 1, 2].map((i) => <input key={i} value={p.links[i] ?? ""} onChange={(e) => put({ links: [0, 1, 2].map((j) => (j === i ? e.target.value.slice(0, 200) : p.links[j] ?? "")) })} placeholder="https://…" aria-label={`Link ${i + 1}`} className={field} />)}
      <p className="mt-1 text-[11px] text-[#98a2b3]">Links show on screen as text. Start each with https://</p>
    </div>
  );
}


/** Intro or outro video: add one, play it full screen, remove it. */
export function VideoSlot({ slot, kit }: { slot: Slot; kit: RoomKit }) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null);
  const a = kit.look![slot];
  const label = slot === "intro" ? "Intro video" : "Outro video";
  const playing = kit.live.playing?.slot === slot;
  const pick = async (f?: File) => {
    if (!f) return;
    setPct(0);
    try { await kit.addAsset(slot, f, setPct); toast({ title: `${label} added` }); }
    catch (e) { toast({ title: `Couldn't add the ${label.toLowerCase()}`, description: (e as Error).message, variant: "destructive" }); }
    finally { setPct(null); if (input.current) input.current.value = ""; }
  };
  return (
    <>
      <input ref={input} type="file" accept="video/*,audio/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
      {a ? (
        <div className={`group flex shrink-0 items-center gap-2 rounded-xl border px-2 py-2 ${playing ? "border-[#053877] bg-[#f5f8fd]" : "border-[#e4e7ec] bg-[#fcfcfd]"}`} data-testid={`slot-${slot}`}>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] bg-[#101828] text-white"><Clapperboard className="h-3.5 w-3.5" /></div>
          <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-semibold">{label}</p><p className="text-xs text-[#667085]">{playing ? "Playing now" : mmss(a.sec) || a.name}</p></div>
          {!playing && <button type="button" onClick={() => { if (window.confirm(`Remove the ${label.toLowerCase()}?`)) void kit.removeAsset(slot, a.id); }} aria-label={`Remove the ${label.toLowerCase()}`} className="shrink-0 rounded-md p-1 text-[#101828] hover:text-[#b42318]"><Trash2 className="h-4 w-4" /></button>}
          <button type="button" onClick={() => kit.play(playing ? null : slot)} aria-label={playing ? `Stop the ${label.toLowerCase()}` : `Play the ${label.toLowerCase()}`} title={playing ? "Stop" : "Play"} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${playing ? "bg-[#053877] text-white" : "border border-[#053877] text-[#053877] hover:bg-[#eef3fb]"}`} data-testid={`play-${slot}`}>
            {playing ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3.5 w-3.5 translate-x-px fill-current" />}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={pct !== null} className="flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#d0d5dd] bg-white text-[13px] font-semibold text-[#667085] hover:bg-[#f9fafb] disabled:opacity-70" data-testid={`slot-${slot}`}>
          {pct !== null ? <><Loader2 className="h-4 w-4 animate-spin" /> {pct}%</> : <><Plus className="h-4 w-4" /> {label}</>}
        </button>
      )}
    </>
  );
}
