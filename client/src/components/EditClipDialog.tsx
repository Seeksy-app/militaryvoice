import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowRightToLine, ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, GripVertical, Image as ImageIcon, Loader2, Minus, Move, Pause, Play, Plus, RotateCcw, Sparkles, Upload } from "lucide-react";
import type { ClipRow } from "@shared/schema";
import { countFor, pairOf, type ClipView, type Pair } from "@shared/clipView";
import type { EditPart } from "@shared/clipEdit";
import type { Frame, Part } from "@shared/clipFraming";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { uploadToStorage } from "@/lib/upload";
import { useToast } from "@/hooks/use-toast";
import { CLIP_SHAPES, canPick, captionBand, captionLook, isUpdating, personBox, posterUrl, readPoster, shapeFile, splitFor, type CaptionLook, type ClipShape } from "@/lib/clipPoster";
import { BAND, apartIn, cutOf, drawPlaced, follow, holds, keyOf, limits, ours, oursOf, panels, placedThumb, placedVideo, roomsOf, same, settle as keepIn, shownOf, toSend, withFoot, type Source } from "@/lib/clipAdjust";
import { NoPicture, sureOf, SIZE, cover, drawBand, drop, frameAt, join, load, loadUrl, lookOver, openOriginal, guess, seek, shotAt, type Loaded, type Original, grayFrom, looksOf } from "@/lib/clipFrames";
import { sameMade, shownBy } from "@/lib/clipSeen";

/**
 * "Edit clip": trim, picture, text and captions, and thumbnail in one window, with one save at the end (Andrew, 23 Dec: "Yes, build
 * it"). The clip stays in view on every tab and shows the changes so far. Nothing is saved until the button, and the button says what
 * it saves: a new video, or only the thumbnail or the caption.
 */
export type EditTab = "trim" | "picture" | "text" | "thumb";
const TABS: [EditTab, string][] = [["trim", "Trim"], ["picture", "Picture"], ["text", "Text and captions"], ["thumb", "Thumbnail"]];
const NAME: Record<ClipShape, string> = { vertical: "Vertical", square: "Square", wide: "Wide" };
const PLACES: { label: string; pos: number | null }[] = [
  // The clip maker picks: between two people when it finds both heads, else the lower third.
  { label: "Automatic", pos: null }, { label: "Top", pos: 0.24 }, { label: "Middle", pos: 0.5 }, { label: "Lower third", pos: 0.82 }, { label: "Bottom", pos: 0.9 },
];
/** The server keeps a clip's ends in whole seconds, from 5 seconds to 3 minutes. */
const SHORTEST = 5, LONGEST = 180, MORE = 15;
/** Pictures in the timeline: more where it runs the whole width. */
const FEW = 9, MANY = 16;
/** Since when captions nobody moved can sit between two people (the clip maker restarted on d1351fc1). */
const OFF_FACES = Date.parse("2026-12-23T16:52:00Z");
const FADE = "linear-gradient(to bottom, transparent, #000 5px, #000 calc(100% - 5px), transparent)";

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
/** A time in the recording, as the clip's card shows it. */
const at = (t: number) => { const s = Math.round(t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
const secs = (n: number) => (n < 60 ? `${n} seconds` : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`);
const viewOf = (c: ClipRow): ClipView | null => { const v = (c as { view?: string }).view; return v === "all" || v === "both" || v === "speaker" ? v : null; };
const viewsOf = (c: ClipRow) => (c as { views?: Source["views"] }).views ?? {};
const sameLook = (a: CaptionLook, b: CaptionLook) => a.scale === b.scale && (a.pos ?? null) === (b.pos ?? null);
/** The server's own sentence when it says no; nothing for a crash or a lost connection. */
const saysWhy = (e: unknown) => { const { status, message } = e as Error & { status?: number }; return status === 409 || status === 400 ? message : null; };
/** PUT /edit said no: which part, when it's one of them. */
type Refusal = { part?: EditPart; shape?: ClipShape };
class NotSaved extends Error { constructor(m: string, readonly no?: Refusal) { super(m); } }
const PART_TAB: Record<EditPart, EditTab> = { trim: "trim", view: "picture", frames: "picture", title: "text", subtitle: "text", captions: "text", caption: "text" };
const HELP: Record<EditTab, string> = { trim: "trim-a-clip", picture: "adjust-a-clip-thumbnail", text: "clips-with-captions", thumb: "pick-a-clip-thumbnail" };
const tidy = (v: string) => v.replace(/\s+/g, " ").trim();

const LINK = "flex min-h-[32px] items-center gap-1.5 text-[13px] font-semibold text-[#053877] hover:underline disabled:opacity-50 dark:text-[#8fb5e8]";
const ARROWS = [{ key: "ArrowLeft", dx: -1, dy: 0, name: "left", Icon: ArrowLeft }, { key: "ArrowRight", dx: 1, dy: 0, name: "right", Icon: ArrowRight }, { key: "ArrowUp", dx: 0, dy: -1, name: "up", Icon: ArrowUp }, { key: "ArrowDown", dx: 0, dy: 1, name: "down", Icon: ArrowDown }] as const;
const ROUND = "flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border hover:bg-muted disabled:opacity-40";
const GO = "shrink-0 gap-2 rounded-md bg-[#053877] text-white hover:bg-[#0a4a99]";

function Row({ label, side, children }: { label: string; side?: ReactNode; children: ReactNode }) {
  return <div className="min-w-0"><div className="mb-1.5 flex min-h-[20px] items-center justify-between gap-2 text-[13px]"><span className="font-semibold">{label}</span>{side}</div>{children}</div>;
}
function Reset({ onClick, id }: { onClick: () => void; id: string }) {
  return <button type="button" onClick={onClick} className="flex items-center gap-1 font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid={id}><RotateCcw className="h-3.5 w-3.5" /> Reset</button>;
}
function Pick<T extends string | number>({ v, set, list, label, id, snug }: { v: T | null; set: (v: T) => void; list: (readonly [T, string])[]; label: string; id: string; /** As wide as their words, so a long one stays on one line. */ snug?: boolean }) {
  return (
    <div className="flex gap-1 rounded-md bg-muted p-1" role="group" aria-label={label}>
      {list.map(([k, n]) => <button key={k} type="button" aria-pressed={v === k} onClick={() => set(k)} className={`min-h-[36px] ${snug ? "flex-auto whitespace-nowrap" : "flex-1"} rounded-sm px-2 text-[13px] font-semibold ${v === k ? "bg-[#053877] text-white dark:bg-white dark:text-[#04102b]" : "text-foreground hover:bg-background"}`} data-testid={`${id}-${k}`}>{n}</button>)}
    </div>
  );
}

/** Three people, by their own pictures: nobody has to work out who "the second one" is. */
function Faces({ faces, on, press, label }: { faces: string[]; on: number[]; press: (i: number) => void; label: string }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label={label}>
      {faces.map((f, i) => { const yes = on.includes(i); return (
        <button key={i} type="button" aria-pressed={yes} aria-label={`Person ${i + 1}`} onClick={() => press(i)} className={`relative min-w-0 rounded-md border-2 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[#F0A71F] ${yes ? "border-[#053877] dark:border-white" : "border-transparent"}`} data-testid={`clip-face-${i}`}>
          <img src={f} alt="" className={`aspect-video w-full rounded-sm object-cover ${yes ? "" : "opacity-60"}`} />
          {yes && <span aria-hidden className="absolute bottom-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#053877] text-white"><Check className="h-3 w-3" strokeWidth={3} /></span>}
        </button>); })}
    </div>
  );
}

export function EditClipDialog({ c, open, onOpenChange, tab: first = "trim" }: { c: ClipRow; open: boolean; onOpenChange: (v: boolean) => void; tab?: EditTab }) {
  const { toast } = useToast();
  const [tab, setTab] = useState<EditTab>(first);
  useEffect(() => { if (open) setTab(first); }, [open, first]);
  const held = useRef({ dirty: false, busy: false });
  const [ask, setAsk] = useState(false);
  const close = () => { if (held.current.busy) return; if (held.current.dirty) setAsk(true); else onOpenChange(false); };
  // A remade clip is a new file: the window starts over on it. The same file with a fresh link changes nothing.
  const files = CLIP_SHAPES.map((s) => (shapeFile(c, s) ?? "").split("?")[0]).join("|"), was = useRef(files);
  useEffect(() => {
    if (open && was.current !== files) toast({ title: "Your new video is ready" });
    was.current = files;
  }, [files, open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())}>
        <DialogContent className="flex max-h-[94dvh] flex-col gap-0 overflow-hidden p-0 outline-none max-sm:h-[100dvh] max-sm:max-h-none max-sm:rounded-none max-sm:border-0 sm:h-[min(calc(100dvh-1.5rem),max(92dvh,53rem))] sm:max-h-none sm:max-w-[min(80rem,calc(100vw-3rem))]" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus(); }} data-testid="edit-clip">
          {/* One line with the tabs where there's room: the height goes to the clip. */}
          <DialogHeader className="px-4 pt-4 text-left sm:px-6 md:pointer-events-none md:absolute md:inset-x-0 md:top-0 md:h-[52px] md:justify-center md:py-0">
            <div className="flex items-baseline justify-between gap-3 pr-8 md:items-center md:[&>*]:pointer-events-auto">
              <DialogTitle>Edit clip</DialogTitle>
              <a href={`/help/${HELP[tab]}`} target="_blank" rel="noopener" className="text-[13px] font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="edit-clip-help">How it works</a>
            </div>
            <DialogDescription className="sr-only">Trim it, move the picture, change its text, or pick a thumbnail.</DialogDescription>
          </DialogHeader>
          {open && <Editor key={`${c.id}|${files}`} c={c} tab={tab} setTab={setTab} held={held.current} onDone={() => onOpenChange(false)} />}
        </DialogContent>
      </Dialog>
      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent data-testid="edit-clip-ask">
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>Your changes to this clip aren't saved yet.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {/* Keep editing has the focus, so Enter never throws their work away. */}
            <AlertDialogCancel data-testid="edit-clip-stay">Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => onOpenChange(false)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="edit-clip-leave">Leave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type Shapes<T> = Partial<Record<ClipShape, T>>;
/** What the picture area draws: the frames it needs, by name, and how. */
type Job = { key: string; need: string[]; draw: (got: HTMLCanvasElement[]) => void };

function Editor({ c, tab, setTab, held, onDone }: { c: ClipRow; tab: EditTab; setTab: (t: EditTab) => void; held: { dirty: boolean; busy: boolean }; onDone: () => void }) {
  const { toast, dismiss } = useToast();
  const qc = useQueryClient();
  const poster = readPoster(c), pictures = canPick(c);
  const shapes = CLIP_SHAPES.filter((s) => shapeFile(c, s));
  const [shape, setShape] = useState<ClipShape>(shapes[0]);
  const [W, H] = SIZE[shape];
  const updating = isUpdating(c), failed = c.editStatus === "failed";

  // ---- What they've changed. base: what's saved. An update that's waiting, or didn't finish, holds its title apart from the clip's.
  const [base, setBase] = useState(() => {
    const waiting = updating || failed;
    return { title: (waiting && c.editTitle) || c.title, subtitle: (waiting && c.editSubtitle) || c.subtitle, look: captionLook(c), caption: c.caption ?? "", cut: [c.startSec, c.endSec] as [number, number], view: viewOf(c), pair: pairOf((c as { pair?: unknown }).pair), chosen: false };
  });
  const [title, setTitle] = useState(base.title);
  const [subtitle, setSubtitle] = useState(base.subtitle);
  const [look, setLook] = useState<CaptionLook>(base.look);
  const [caption, setCaption] = useState(base.caption);
  const [cut, setCut] = useState(base.cut);
  /** Who's in it, once they press one. */
  const [chose, setChose] = useState<ClipView | null>(null);
  /** Which two of three people, the one picked last at the end. */
  const [two, setTwo] = useState<Pair>(base.pair ?? [0, 1]);
  /** Where the finished video sits in the recording. An update that isn't in it may have moved the ends: then it's read from the recording. */
  const [fin] = useState(() => ({ from: c.startSec, to: c.endSec, ok: !updating && !failed }));
  const long = fin.to - fin.from;

  // ---- The recording: who is where, and what's around the clip.
  const [src, setSrc] = useState<Source | null>(null);
  const [orig, setOrig] = useState<Original | null>(null);
  const [noOrig, setNoOrig] = useState(false);
  const [tries, setTries] = useState(0);
  /** Whether the clip switches cameras. null: made before we kept that, so we look (undefined: we couldn't). */
  const [switches, setSwitches] = useState<boolean | null | undefined>(null);
  const origNow = useRef<Original | null>(null);
  origNow.current = orig;
  const gone = useRef(false);
  const readSource = () => apiRequest("GET", `/api/host/clips/${c.id}/source`).then((r) => r.json()).then((s: Source) => { if (!s?.url || typeof s.start !== "number") throw new Error(""); return s; });

  // ---- The thumbnail's moments: one for each person where they can be told apart, and one for a shape that shows them together.
  const splitOf = (s: ClipShape) => splitFor(poster?.[s], captionLook(c));
  const split = splitOf(shape), top = poster?.[shape]?.top ?? 0;
  const first = shapes.map((s) => poster?.[s]?.at).find((a) => a && a.length > 1) ?? shapes.map((s) => poster?.[s]?.at).find((a) => a?.length) ?? [1];
  const [picked, setPicked] = useState<{ each: number[]; own: number | null } | null>(null);
  /** Everybody's moment, by who they are. A picture's own go by who's in it. */
  const each = picked?.each ?? [0, 1, 2].map((i) => first[(base.pair ?? [0, 1, 2]).indexOf(i)] ?? first[0]);
  const [who, setWho] = useState<number | "both">(0);
  /** Their own picture, in place of a moment. */
  const [mine, setMine] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; };
  }, []);
  /** Clips may show three people (a switch). Known before the recording is here. */
  const [may3, setMay3] = useState(false);
  const still0 = useRef<ImageData | null>(null), labels = useRef<Parameters<typeof withFoot>[4]>(new Map());
  useEffect(() => {
    let off = false;
    void (async () => {
      // Once more, quietly, before we say it won't open: one slow moment isn't a lost recording (PM, 24 Dec: clip 758, with three tabs loading).
      for (let again = true; ; again = false) try {
        const s = await readSource();
        if (!off) setMay3(s.three === true);
        const o = await openOriginal(c.id, s, shapes.some((x) => x !== "wide"), first[0]);
        const told = await guess(c.id, s, o, shapes);
        if (off) return drop(o.el);
        // One whole picture of the recording, to find a name label in: it's left out when they move somebody up past it.
        if (s.past) { const shot = await shotAt(o, first[0]).catch(() => null); still0.current = shot && shot.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, shot.width, shot.height); labels.current.clear(); if (off) return drop(o.el); }
        setSrc(told.src); setOrig({ ...o, people: told.people });
        if ("still" in told) setSwitches(told.still === undefined ? undefined : !told.still);
        else if (s.cuts === null) lookOver(s, o.people?.length === 3 ? 3 : s.view === "both" && o.people ? 2 : 0).then((still) => !off && setSwitches(!still)).catch(() => !off && setSwitches(undefined));
        return;
      } catch {
        if (!off && again) await new Promise((r) => setTimeout(r, 1500));
        if (off) return;
        if (!again) return setNoOrig(true);
      }
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id, tries]);
  useEffect(() => () => drop(origNow.current?.el), []);
  const cuts = src?.cuts ?? switches;

  // ---- The picture: everyone, two of them or one, each placed in their own part of the recording.
  const [solo, setSolo] = useState<number | null>(null);
  const [placed, setPlaced] = useState<Record<string, Shapes<Frame[]>>>({});
  const [skips, setSkips] = useState<Shapes<boolean>>({});
  const found = src && orig ? apartIn(src, orig.people) : null, no3 = found?.length === 3 && !may3;
  // Three people, and clips can't show three yet: one the clip maker hasn't told us of stays as it always was.
  const apart = no3 && !src?.people ? null : found, three = apart?.length === 3;
  /** Three people the clip maker hasn't told us of: the clip was made before it looked for them, so its picture is none of the choices yet. */
  const old3 = three && !src?.people && !base.chosen;
  /** Three people, even before the recording has loaded. */
  const trio = three || base.view === "all" || !!base.pair, off3 = trio && !may3;
  const pair = [...two].sort() as Pair;
  const shownIn = (s: ClipShape) => (src ? shownOf(src, s, apart) : 0);
  /** What a shape's video shows, and what it will. The shapes can differ: one framed on a person, the other still with both (clip 614). null: we know of one person. */
  const views = { ...(src?.views ?? viewsOf(c)) }, mixed = views.vertical && views.square && views.vertical !== views.square;
  const tall = shapes.filter((s): s is "vertical" | "square" => s !== "wide"), read = src?.shown;
  /** What we read in the finished video wins. On a clip nobody told us about it's all we know, so a wide goes with the others only when they agree. */
  const was = (s: ClipShape): ClipView | null => (old3 ? null : read && s !== "wide" && s in read ? read[s]?.view ?? null : src?.guess ? (agree ? was(tall[0]) : null) : told(s));
  const told = (s: ClipShape): ClipView | null => base.view ?? (s !== "wide" && views[s] ? views[s]! : mixed && !trio ? "both" : views.vertical ?? views.square ?? null);
  const agree = tall.length > 0 && !!was(tall[0]) && tall.every((s) => was(s) === was(tall[0]));
  const viewIn = (s: ClipShape) => chose ?? was(s), view = viewIn(shape);
  /** Another two of the three. */
  const newPair = trio && shapes.some((s) => s !== "wide" && viewIn(s) === "both") && String(pair) !== String(base.pair ?? "");
  /** We go by what we read in a finished video, not by what's saved: then nothing they press is "already so", and a save always says it all. */
  const doubt = !!read;
  const viewChanged = newPair || (!!chose && (doubt || shapes.some((s) => was(s) !== chose)));
  /** We can't tell what this shape's video shows, or it's none of the choices yet. Until they choose, it's the video itself they see. */
  const open = (s: ClipShape) => !!apart && !chose && !was(s) && (s === "wide" ? !!src?.guess : read?.[s] === null);
  const unset = (old3 && !chose) || open(shape);
  /** Who shows, by their places in the recording: "0,2". whole: one picture, from anywhere in it. */
  type Way = string;
  const whoIn = (k: Way) => (k === "whole" ? null : k.split(",").map(Number)), several = (k: Way) => k.includes(",");
  const wayOf = (s: ClipShape, v: ClipView | null, p2: Pair, i: number | null): Way =>
    three && s === "wide" ? "whole" : three && (v === "all" || (old3 && !v)) ? "0,1,2" : v === "both" && apart ? (three ? p2 : [0, 1]).join() : i === null ? "whole" : String(i);
  const roomOf = (k: Way): Part | null => (apart && k !== "whole" && !several(k) ? apart[Number(k)] : null);
  /** Who shows in a shape now: whoever they picked, else who's in its video. A view that's new starts on the same person in all of them. */
  const wayFor = (s: ClipShape) => wayOf(s, viewIn(s), pair, solo ?? shownIn(viewIn(s) !== was(s) ? "vertical" : s)), way0For = (s: ClipShape) => wayOf(s, was(s), base.pair ?? [0, 1], shownIn(s));
  const countIn = (s: ClipShape) => whoIn(wayFor(s))?.length ?? 1;
  const way = wayFor(shape), way0 = way0For(shape), count = countIn(shape);
  const size = orig ? { w: orig.el.el.videoWidth, h: orig.el.el.videoHeight } : { w: 1920, h: 1080 };
  const roomsIn = (s: ClipShape, k: Way): Part[] => roomsOf(s, several(k) ? whoIn(k)!.map((i) => apart![i]) : [roomOf(k) ?? orig!.one]);
  /** Zoomed out past the sides only while the clip maker may draw it so: with that off, one saved like it stops at the sides here too. */
  const mayOut = (f: Frame): Frame => { const { out, ...rest } = f; return out && src?.out ? f : rest; };
  const fit = (s: ClipShape, k: Way, f: Frame[]) => f.map((x, i) => keepIn(mayOut(x), roomsIn(s, k)[i], panels(s, f.length)[i], size));
  /** Kept frames for this way of showing it. One person's, or some of three people's: only when they're in those people's parts. */
  const kept = (f: Frame[] | null, s: ClipShape, k: Way) => {
    const rooms = roomOf(k) ? [roomOf(k)!] : three && several(k) ? roomsIn(s, k) : null;
    return f && (!rooms || rooms.every((r, i) => holds(r, f[i]))) ? fit(s, k, f) : null;
  };
  /** Read in the finished video: where it's really framed. */
  const readFor = (s: ClipShape, k: Way) => (s !== "wide" && read?.[s] && k === way0For(s) ? fit(s, k, read[s]!.frames) : null);
  const oursFor = (s: ClipShape, k: Way): Frame[] => {
    // Nobody framed this clip but us, so what its video shows is ours.
    if (src!.guess && readFor(s, k)) return readFor(s, k)!;
    return fit(s, k, s !== "wide" && (roomOf(k) || (three && whoIn(k)?.length === 2)) ? oursOf(src!, s, roomsIn(s, k), whoIn(k)!) : ours(src!, s, roomsIn(s, k), orig!.start));
  };
  const onTheVideo = (s: ClipShape, k: Way) => readFor(s, k) ?? kept(placedVideo(src!, s, keyOf(whoIn(k), apart?.length ?? 0)), s, k);
  const onVideo = (s: ClipShape) => onTheVideo(s, way0For(s)) ?? oursFor(s, way0For(s));
  const thumbKept = (s: ClipShape, k: Way) => kept(placedThumb(src!, s, whoIn(k)?.length ?? 1), s, k);
  const firstOf = (s: ClipShape, k: Way) => thumbKept(s, k) ?? onTheVideo(s, k) ?? oursFor(s, k);
  /** The frames on screen: theirs, else the thumbnail's or the video's, else ours. */
  const framesNow = (s: ClipShape) => { const k = wayFor(s), f = placed[k]?.[s]; return f ? fit(s, k, f) : firstOf(s, k); };
  /** The clip's own video takes the framing too, unless they say not to. Never on a clip that switches cameras: one place can't fit all of it. */
  const canVideo = (s: ClipShape) => s !== "wide" && !!orig && cuts === false && countFor(viewIn(s)) === countIn(s);
  // Placed before, and only on the thumbnail: the box starts unchecked, as they left it.
  const skipping = (s: ClipShape) => skips[s] ?? (!!orig && wayFor(s) === way0For(s) && !!thumbKept(s, way0For(s)) && !same(thumbKept(s, way0For(s)), onVideo(s)));
  const reframed = !orig || !src ? [] : shapes.filter((s) => {
    if (!canVideo(s)) return false;
    // Who's in it never goes without where they are: then the clip maker can't pick somebody else (PM, 24 Dec: clip 758).
    if (viewChanged) return true;
    return !skipping(s) && !same(framesNow(s), onVideo(s));
  });
  const thumbMoved = (s: ClipShape) => !!orig && (viewChanged ? !!placed[wayFor(s)]?.[s] : wayFor(s) !== way0For(s) || !same(framesNow(s), firstOf(s, way0For(s))));
  // What we were told about a clip with two people, checked against its finished videos (PM, 24 Dec: a square drawn with two large
  // faces while its video was still the old small one). A video that won't load changes nothing.
  /** What they pressed that was already on. It saves nothing, until we see that the finished video shows something else: then it counts (PM, 24 Dec). */
  const pressed = useRef<{ view: ClipView; who: typeof solo } | null>(null);
  const sentOff = useRef(false), touched = useRef(false); touched.current = !!chose || solo !== null || Object.keys(placed).length > 0;
  const checking = !!orig && !updating && !sentOff.current && !!src && !src.guess && !read && apart?.length === 2 && cuts === false && fin.ok && tall.length > 0 && !!was(tall[0]);
  useEffect(() => {
    if (!checking) return;
    let off = false;
    void (async () => {
      const looks = await looksOf(c.id, src!, shapes), wrong: NonNullable<Source["shown"]> = {};
      for (const s of tall) {
        const l = looks[s], k = way0For(s);
        if (!l) continue;
        const cv = Object.assign(document.createElement("canvas"), { width: SIZE[s][0], height: SIZE[s][1] }), f = onVideo(s), t = [0.15, 0.5, 0.85];
        let like = 0;
        for (let i = 0; i < l.length; i++) { const shot = await shotAt(orig!, src!.start + (src!.end - src!.start) * t[i]); drawPlaced(cv, s, f, roomsIn(s, k), f.map(() => shot), null); if (sameMade(l[i].made, grayFrom(cv), s)) like++; }
        if (off || like > 1) continue;
        const got = shownBy(l, s, apart as [Part, Part]);
        // Followed a head that moves, or framed a little differently: the same people, so it stands.
        if (!got || (got.view === "both" ? k !== "0,1" : k !== String(got.who))) wrong[s] = got;
      }
      if (off || !Object.keys(wrong).length || (touched.current && !pressed.current)) return;
      setSrc((x) => (x ? { ...x, shown: wrong } : x));
      if (pressed.current) { setChose(pressed.current.view); setSolo(pressed.current.who); }
    })().catch(() => {});
    return () => { off = true; };
  }, [checking]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What the new video will show for this shape. */
  const willShow = (s: ClipShape): { frames: Frame[]; rooms: Part[] } => (reframed.includes(s) || viewChanged ? { frames: framesNow(s), rooms: roomsIn(s, wayFor(s)) } : { frames: onVideo(s), rooms: roomsIn(s, way0For(s)) });
  const p = who !== "both" && who < count ? who : 0;
  /** [closest, furthest] for one person. Ours may already be closer than we let them go: then that's the closest. */
  const range = (i: number): [number, number] => { const [lo, hi] = limits(roomsIn(shape, way)[i], panels(shape, count)[i], size, src?.out); return [Math.min(lo, oursFor(shape, way)[i].h), hi]; };
  /** Only one answer can be saved. Where the shapes we read differ, what they change here says it for all of them. */
  const forAll = (i = Number(way) || 0) => { if (doubt && !chose && !agree && view) { setChose(view); if (view === "speaker") setSolo(i); } };
  /** Where they moved or zoomed it, for the gold dots: on Thumbnail, on Picture, or on both. */
  const [via, setVia] = useState("");
  const place = (i: number, f: Frame) => {
    if (!orig || held.busy || updating) return;
    const [lo, hi] = range(i), next = framesNow(shape).map((x, k) => (k === i ? { ...f, h: Math.min(hi, Math.max(lo, f.h)), ...(src?.out ? { out: true as const } : {}) } : x));
    setPlaced((l) => ({ ...l, [way]: { ...l[way], [shape]: fit(shape, way, next) } }));
    setVia((l) => (l.includes(tab) ? l : l + tab));
    forAll();
  };
  /** Moved by hand or by keys, not zoomed: past the edge it comes a little closer, so it goes on moving. */
  const shift = (i: number, f: Frame) => {
    const room = roomsIn(shape, way)[i], panel = panels(shape, count)[i], past: Frame = { ...f, past: true, ...(src?.out ? { out: true } : {}) };
    // Move is its own tool: it never zooms (Andrew, 24 Dec). Until the clip maker can fill past an edge, a drag there comes closer, as before.
    place(i, !src?.past ? follow(f, room, panel, size) : still0.current ? withFoot(past, room, panel, still0.current, labels.current) : past);
  };

  // ---- What's changed, tab by tab, and what the button does about it.
  const newTitle = tidy(title) !== tidy(base.title), newSub = tidy(subtitle) !== tidy(base.subtitle), newBand = newTitle || newSub, newLook = !sameLook(look, base.look), newCaption = caption.trim() !== base.caption.trim();
  const trimmed = cut[0] !== base.cut[0] || cut[1] !== base.cut[1];
  const movedShapes = shapes.filter(thumbMoved);
  const changed: Record<EditTab, boolean> = { trim: trimmed, picture: viewChanged || reframed.length > 0 || (movedShapes.length > 0 && via !== "thumb"), text: newBand || newLook || newCaption, thumb: !!picked || !!mine || (movedShapes.length > 0 && via.includes("thumb")) };
  const dirty = Object.values(changed).some(Boolean);
  /** An update that didn't finish: the next save makes it again too. When only the framing of some shapes was waiting, just those. */
  const allWaiting = failed && !/^only:/.test(c.editShapes ?? "");
  /** These change every frame of the clip, so its thumbnail is drawn again after. A new framing alone doesn't. */
  const remade = trimmed || newBand || newLook || viewChanged || (allWaiting && (reframed.length > 0 || newCaption));
  /** Read in the finished video: who's in it goes along with any change to the video, so it comes out with the same people. */
  const tellView = viewChanged || (doubt && agree && (remade || reframed.length > 0)), redrawn = remade || tellView;
  const newVideo = redrawn || reframed.length > 0 || (failed && newCaption);
  const theirs = pictures && poster?.by === "host" && shapes.some((s) => poster[s] && !poster.changed?.includes(s));
  const lo = Math.max(0, cut[0] - fin.from), hi = Math.min(long, cut[1] - fin.from);
  const inCut = (t: number) => t >= lo && t <= hi;
  /** Whose moments a shape has, when each person has their own. Three people's pictures come from the recording, so they always can. */
  const slotsOf = (s: ClipShape): number[] | null => (three && !unset ? (cuts === false && several(wayFor(s)) ? whoIn(wayFor(s)) : null) : splitOf(s) ? [0, 1] : null);
  /** A shape with one moment: the one set for it, else the first person's. One that's trimmed off gives way to what they pick. */
  const oneOf = (s: ClipShape) => { const t = picked?.own ?? (poster?.[s]?.split ? each[0] : poster?.[s]?.at?.[0] ?? each[0]); return picked && !inCut(t) ? each[0] : t; };
  const momentsIn = (s: ClipShape) => slotsOf(s)?.map((i) => each[i]) ?? [oneOf(s)];
  /** The moment they chose is trimmed off now. Ours is picked again after an update, and an uploaded picture has no moment. */
  const momentsUsed = mine || shapes.some((s) => src?.thumbs?.[s]?.upload && !picked) ? [] : picked ? shapes.flatMap(momentsIn) : theirs ? shapes.flatMap((s) => (poster!.changed?.includes(s) ? [] : poster![s]?.at ?? [])) : [];
  const lost = trimmed && !momentsUsed.every(inCut);
  /** Moments are one for each person: with fewer people showing, there's no saying whose. */
  const pairOff = (chose === "speaker" || three) && viewChanged && theirs && !picked && !mine && shapes.some((s) => s !== "wide" && !poster!.changed?.includes(s) && (poster![s]?.at?.length ?? 0) > (viewIn(s) === was(s) ? 1 : countIn(s)));
  /** A picture they uploaded isn't from the clip: moving the clip's picture leaves it alone, unless it's only the thumbnail they move. */
  const uploaded = (s: ClipShape) => poster?.by === "host" && !!src?.thumbs?.[s]?.upload && !picked && !mine;
  // Every shape takes a new moment or a picture of theirs. A new framing goes on the thumbnails of the shapes it's on, and theirs is
  // drawn again from it after the new video. Ours follows the video by itself, and a moment that's trimmed off can't be drawn.
  const thumbs = !pictures ? [] : (mine || picked ? shapes : movedShapes.filter((s) => !reframed.includes(s) || ((!redrawn || theirs) && !uploaded(s)))).filter((s) => mine || !trimmed || momentsIn(s).every(inCut));

  // ---- The picture area. One canvas for every tab, drawn from the finished clip or from the recording.
  const canvas = useRef<HTMLCanvasElement>(null);
  const [head, setHead] = useState(fin.from + Math.min(long / 4, first[0]));
  const [playing, setPlaying] = useState(false);
  /** Another moment to look at on Picture and on Text: it changes nothing. In seconds of the recording. */
  const [peek, setPeek] = useState<number | null>(null);
  const peekAt = peek === null || peek < cut[0] || peek >= cut[1] ? null : peek;
  const fins = useRef<Shapes<Promise<Loaded>>>({});
  const openFin = (s: ClipShape) => (fins.current[s] ??= load(c.id, s).catch((e) => { delete fins.current[s]; throw e; }));
  useEffect(() => () => { for (const l of Object.values(fins.current)) void l.then(drop, () => {}); }, []);
  const band = useMemo(() => (newBand ? drawBand(title.trim() || "Your title", subtitle.trim()) : null), [newBand, title, subtitle]);
  const clean = tab === "text" && !!orig && !unset && (shape === "wide" || cuts === false);
  /** Trim plays the finished clip while it can. Outside it, or in a new framing, it's the recording: no captions there yet. */
  const fromRaw = (t: number) => !!orig && (!fin.ok || t < fin.from || t > fin.to || (shape !== "wide" && (viewChanged ? cuts === false : reframed.includes(shape))));
  const topOff = (g: CanvasRenderingContext2D) => { if (band && shape !== "wide") g.drawImage(band, 0, 0, W, BAND); };
  /** The recording as the new video will have it. Wide, and a clip that switches cameras: all of the picture, whole. */
  const drawRaw = (shot: HTMLCanvasElement) => {
    const cv = canvas.current!, g = cv.getContext("2d")!;
    if (shape !== "wide" && cuts === false && !unset) { const { frames, rooms } = willShow(shape); drawPlaced(cv, shape, frames, rooms, rooms.map(() => shot), band ?? orig!.band); return; }
    const y = shape === "wide" ? 0 : BAND, k = Math.min(W / shot.width, (H - y) / shot.height), w = shot.width * k, h = shot.height * k;
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.drawImage(shot, (W - w) / 2, y + (H - y - h) / 2, w, h);
    if (y && orig?.band && !band) g.drawImage(orig.band, 0, 0, W, BAND);
    topOff(g);
  };
  /** A thumbnail made from the recording, not from the finished clip: they placed it, or it shows somebody else. */
  const fromFrames = (s: ClipShape) => !!orig && (!!placed[wayFor(s)]?.[s] || !!thumbKept(s, wayFor(s)) || (wayFor(s) !== way0For(s) && cuts === false) || (three && !!slotsOf(s)));
  const momentsOf = (s: ClipShape, mode: boolean) => (mode && !three && count !== 2 ? [oneOf(s)] : momentsIn(s));
  const rawKey = (t: number) => `raw:${t.toFixed(1)}`, finKey = (s: ClipShape, t: number) => `${s}:${t.toFixed(1)}`;
  const looking = tab === "picture" || tab === "text";
  const makeJob = (): Job | null => {
    const words = `${shape}|${band ? `${title}|${subtitle}` : ""}|${updating}`;
    if (tab === "thumb" && mine) return { key: `mine|${shape}|${mine.src}`, need: [], draw: () => cover(canvas.current!, mine) };
    if (tab === "trim") {
      const raw = fromRaw(head);
      return { key: `trim|${raw}|${words}|${head.toFixed(1)}|${raw && shape !== "wide" && cuts === false ? JSON.stringify(willShow(shape).frames) : cuts}`, need: [raw ? rawKey(head) : finKey(shape, head - fin.from)], draw: ([f]) => { if (raw) drawRaw(f); else { const g = canvas.current!.getContext("2d")!; g.drawImage(f, 0, 0, W, H); topOff(g); } } };
    }
    if (tab === "picture" ? !orig : false) return null;
    if (clean) { const t = peekAt ?? fin.from + momentsOf(shape, false)[0]; return { key: `text|${words}|${t}|${shape === "wide" ? "" : JSON.stringify(willShow(shape).frames)}`, need: [rawKey(t)], draw: ([f]) => drawRaw(f) }; }
    if ((tab === "picture" && !unset) || (tab === "thumb" && fromFrames(shape))) {
      const f = framesNow(shape), ts = tab === "picture" && peekAt !== null ? [rawKey(peekAt)] : momentsOf(shape, true).map((t) => rawKey(fin.from + t));
      return { key: `placed|${words}|${ts}|${JSON.stringify(f)}`, need: ts, draw: (got) => { drawPlaced(canvas.current!, shape, f, roomsIn(shape, way), f.map((_, i) => got[i] ?? got[0]), band ?? orig!.band); } };
    }
    const ts = looking && peekAt !== null && peekAt >= fin.from && peekAt < fin.to ? [Math.round((peekAt - fin.from) * 10) / 10] : momentsOf(shape, false);
    return { key: `fin|${words}|${ts}|${split?.at}`, need: ts.map((t) => finKey(shape, t)), draw: ([a, b]) => { join(canvas.current!, a, b ?? a, b ? split : null, captionBand(shape, captionLook(c))); topOff(canvas.current!.getContext("2d")!); } };
  };
  const job = useRef<Job | null>(null);
  job.current = makeJob();
  const cache = useRef(new Map<string, HTMLCanvasElement>());
  const live = useRef(false), fetching = useRef(false);
  const [drawn, setDrawn] = useState<{ shape: ClipShape | ""; from: string }>({ shape: "", from: "" });
  /** The shape whose video wouldn't open. */
  const [broken, setBroken] = useState<ClipShape | "">("");
  const tryDraw = () => {
    const j = job.current, got = j?.need.map((k) => cache.current.get(k));
    if (!j || !canvas.current || !got!.every(Boolean)) return false;
    j.draw(got as HTMLCanvasElement[]);
    const from = j.key.split("|")[0];
    setDrawn((d) => (d.shape === shape && d.from === from ? d : { shape, from }));
    setBroken((b) => (b === shape ? "" : b));
    return true;
  };
  const drawNow = useRef(tryDraw);
  drawNow.current = tryDraw;
  const paint = async () => {
    if (live.current || drawNow.current() || fetching.current || !job.current) return;
    fetching.current = true;
    let tried = "", stuck = false;
    try {
      // While they slide, only the newest moment is fetched.
      for (;;) {
        const need = job.current?.need ?? [];
        tried = need.join();
        for (const k of need) {
          if (live.current || gone.current) break;
          if (cache.current.has(k)) continue;
          const [where, t] = k.split(":"), f = where === "raw" ? await shotAt(origNow.current!, Number(t)) : await frameAt(await openFin(where as ClipShape), Number(t));
          if (cache.current.size > 6) cache.current.delete(cache.current.keys().next().value!);
          cache.current.set(k, f);
        }
        if (live.current || gone.current || (job.current?.need ?? []).join() === need.join()) break;
      }
    } catch { stuck = true; /* a slow seek: the next move draws it. Or a video that won't open: say so. */ }
    fetching.current = false;
    if (gone.current || live.current) return;
    if (stuck && (job.current?.need ?? []).join() !== tried) void paintNow.current(); // they've moved on to another shape
    else if (!drawNow.current() && stuck) setBroken(shapeNow.current);
  };
  const paintNow = useRef(paint), shapeNow = useRef(shape);
  paintNow.current = paint; shapeNow.current = shape;
  const jobKey = job.current?.key ?? "";
  useEffect(() => { void paint(); }, [jobKey, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = drawn.shape !== shape || (tab === "picture" && drawn.from !== (unset ? "fin" : "placed"));

  // ---- Playing it, on Trim.
  const stopper = useRef<() => void>(() => {});
  const drawLive = useRef<(raw: boolean, el: HTMLVideoElement) => void>(() => {});
  const scratch = useRef<HTMLCanvasElement | null>(null);
  drawLive.current = (raw, el) => {
    if (!canvas.current || el.readyState < 2) return;
    if (!raw) { const g = canvas.current.getContext("2d")!; g.drawImage(el, 0, 0, W, H); topOff(g); return; }
    const s = (scratch.current ??= document.createElement("canvas"));
    if (s.width !== el.videoWidth) { s.width = el.videoWidth; s.height = el.videoHeight; }
    s.getContext("2d")!.drawImage(el, 0, 0, s.width, s.height);
    drawRaw(s);
  };
  const play = async (from: number, to: number) => {
    stopper.current();
    const raw = fromRaw(from) || fromRaw(to) || !fin.ok;
    if (raw && !orig) return;
    live.current = true; setPlaying(true);
    let on = true, frame = 0, el: HTMLVideoElement | null = null, told = 0;
    const off = raw ? 0 : fin.from;
    stopper.current = () => {
      if (!on) return;
      on = false; cancelAnimationFrame(frame); live.current = false;
      if (el) { el.pause(); el.muted = true; }
      stopper.current = () => {};
      if (!gone.current) setPlaying(false);
    };
    const stop = stopper.current;
    try {
      const l = raw ? orig!.el : await openFin(shape);
      if (!on) return;
      el = l.el; el.muted = false; el.currentTime = Math.max(0, from - off);
      await el.play();
      const step = () => {
        if (!on || !el) return;
        const t = Math.min(to, el.currentTime + off);
        drawLive.current(raw, el);
        if (performance.now() - told > 90) { told = performance.now(); setHead(Math.round(t * 10) / 10); }
        if (el.ended || t >= to - 0.03) { setHead(Math.round(t * 10) / 10); return stop(); }
        frame = requestAnimationFrame(step);
      };
      step();
    } catch { stop(); }
  };
  useEffect(() => () => stopper.current(), [tab, shape, updating]);

  // ---- Trim: the recording around the clip, so it can go longer.
  const whole = orig?.el.d ? Math.min(Math.floor(orig.el.d), src?.length ? Math.ceil(src.length) : Infinity) : 0, canGrow = !!orig && !noOrig;
  const [win, setWin] = useState<[number, number]>([fin.from, fin.to]);
  const wide = (a: number, z: number): [number, number] => (canGrow ? [Math.max(0, a - MORE), Math.min(Math.max(whole, base.cut[1]), z + MORE)] : [fin.from, fin.to]);
  useEffect(() => { if (canGrow) setWin(wide(Math.min(cut[0], base.cut[0]), Math.max(cut[1], base.cut[1]))); }, [canGrow]); // eslint-disable-line react-hooks/exhaustive-deps
  const pc = (t: number) => Math.max(0, Math.min(100, ((t - win[0]) / (win[1] - win[0])) * 100));
  const most = Math.max(LONGEST, base.cut[1] - base.cut[0]);
  const edge = canGrow ? [0, Math.max(whole, base.cut[1])] : [fin.from, fin.to];
  const trim = (i: 0 | 1, to: number, settle = false) => {
    stopper.current();
    const t = Math.round(to), next: [number, number] = i
      ? [cut[0], Math.min(edge[1], cut[0] + most, Math.max(t, cut[0] + SHORTEST))]
      : [Math.max(edge[0], cut[1] - most, Math.min(t, cut[1] - SHORTEST)), cut[1]];
    setCut(next); setHead(next[i]);
    // Out at the end of the strip: more of the recording comes in, once they let go.
    if (settle) roomFor(next);
  };
  const roomFor = (k: [number, number]) => { if (canGrow && ((k[0] <= win[0] && win[0] > 0) || (k[1] >= win[1] && win[1] < edge[1]))) setWin(wide(Math.min(k[0], win[0] + MORE), Math.max(k[1], win[1] - MORE))); };
  const track = useRef<HTMLDivElement>(null);
  const timeAt = (e: PointerEvent) => { const b = track.current!.getBoundingClientRect(); return win[0] + Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * (win[1] - win[0]); };
  const scrub = (e: PointerEvent) => { stopper.current(); setHead(Math.round(timeAt(e) * 10) / 10); };
  const small = useSmall(), many = small ? FEW : MANY;
  const trimStrip = useStrip(many, (tab === "trim" || (!small && tab !== "thumb")) && (!!src || noOrig), `${win}|${noOrig}|${many}`, () => (noOrig ? load(c.id, shapes[0]) : loadUrl(src!.url, "wide")), win.map((t) => t - (noOrig ? fin.from : 0)) as [number, number]);

  // ---- The thumbnail's moment.
  const slots = slotsOf(shape), whose = who !== "both" && who < (slots?.length ?? 1) ? who : 0;
  const now = slots ? each[slots[whose]] : oneOf(shape);
  const move = (t: number) => {
    const v = Math.max(Math.ceil(lo * 10) / 10, Math.min(Math.round(t * 10) / 10, Math.floor((hi - 0.1) * 10) / 10));
    setMine(null);
    // Everyone else's moment stays where it is, unless it's trimmed off: then it comes along.
    const stay = (x: number) => (inCut(x) ? x : v);
    if (!slots) return setPicked({ each: each.map(stay), own: v });
    setPicked({ own: picked?.own ?? null, each: each.map((x, i) => (who === "both" || i === slots[whose] ? v : stay(x))) });
  };
  const fromHere = head > fin.from && head < fin.to && fin.ok;
  const peekTo = (e: PointerEvent) => setPeek(Math.round(Math.max(cut[0], Math.min(cut[1] - 0.1, timeAt(e))) * 10) / 10);
  const useHead = () => { const v = Math.round((head - fin.from) * 10) / 10; stopper.current(); setMine(null); setPicked({ each: [v, v, v], own: v }); setTab("thumb"); };
  /** Three people: the small pictures are of whoever they're choosing for, from the recording. */
  const rawStrip = three && !unset && shape !== "wide" && cuts === false, off = rawStrip ? fin.from : 0;
  const momentStrip = useStrip(many, tab === "thumb" && !(mine && small), `${rawStrip ? "raw" : shape}|${lo}|${hi}|${many}`, () => (rawStrip ? loadUrl(src!.url, "wide") : load(c.id, shape)), [lo + off, hi + off]);
  const upload = (f: File) => {
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => setMine(img);
    img.onerror = () => { URL.revokeObjectURL(url); toast({ title: "We couldn't open that picture", description: "Try a JPG or PNG.", variant: "destructive" }); };
    img.src = url;
  };
  useEffect(() => () => { if (mine) URL.revokeObjectURL(mine.src); }, [mine]);
  /** Made before the last update, so it isn't on the clip now: one press puts it back. */
  const old = shapes.filter((s) => poster?.changed?.includes(s) && !poster.cut?.includes(s));
  const oldUpload = old.some((s) => src?.thumbs?.[s]?.upload);
  const saved = pictures && !picked && !mine && !(orig && thumbMoved(shape)) ? posterUrl(c, shape) : "";

  // ---- Titles to choose from.
  const [ideas, setIdeas] = useState<string[]>([]);
  const suggest = useMutation({
    mutationFn: async () => ((await (await apiRequest("POST", `/api/host/clips/${c.id}/suggest-title`)).json()) as { titles: string[] }).titles,
    onSuccess: setIdeas,
    onError: (e) => toast({ title: "No ideas just now", description: saysWhy(e) ?? "Try again in a minute.", variant: "destructive" }),
  });

  // ---- One save for everything. Thumbnails go first: a clip that's being updated doesn't take one.
  const [step, setStep] = useState("");
  const shotFor = async (k: string) => cache.current.get(k) ?? (k.startsWith("raw:") ? shotAt(orig!, Number(k.slice(4))) : frameAt(await openFin(k.split(":")[0] as ClipShape), Number(k.split(":")[1])));
  /** For a save: never a frame that didn't come through. */
  const sureShot = async (k: string) => {
    const [where, t] = k.split(":"), raw = where === "raw", s = where as ClipShape;
    const afresh = async () => { const l = raw ? await loadUrl(src!.url, "wide") : await load(c.id, s); try { return raw ? await shotAt({ el: l }, Number(t)) : await frameAt(l, Number(t)); } finally { drop(l); } };
    const f = await sureOf(await shotFor(k), raw ? 0 : poster?.[s]?.top ?? 0, afresh);
    cache.current.set(k, f);
    return f;
  };
  const makeThumb = async (s: ClipShape) => {
    const raw = !mine && fromFrames(s), ts = momentsOf(s, raw), [w, h] = SIZE[s], out = document.createElement("canvas"); out.width = w; out.height = h;
    if (mine) cover(out, mine);
    else {
      const got: HTMLCanvasElement[] = [];
      for (const t of ts) got.push(await sureShot(raw ? rawKey(fin.from + t) : finKey(s, t)));
      if (raw) { const f = framesNow(s); drawPlaced(out, s, f, roomsIn(s, wayFor(s)), f.map((_, i) => got[i] ?? got[0]), orig!.band); }
      else join(out, got[0], got[1] ?? got[0], splitOf(s), captionBand(s, captionLook(c)));
    }
    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/jpeg", 0.9));
    if (!blob) throw new Error("");
    return { s, blob, ts, raw };
  };
  const saveThumb = async ({ s, blob, ts, raw }: Awaited<ReturnType<typeof makeThumb>>) => {
    const key = await uploadToStorage(new File([blob], `clip-${s}.jpg`, { type: "image/jpeg" }), () => {});
    await apiRequest("POST", `/api/host/clips/${c.id}/poster`, { shape: s, key, at: ts, ...(mine ? { upload: true } : raw ? { frames: toSend(framesNow(s)) } : {}) });
  };
  /** Only what they changed: the server leaves the rest as it is, and makes the video once. null for a shape: back to our framing. */
  const changes = () => {
    // null: back to our framing. Never for one of the people: the clip maker would choose who.
    const tell = viewIn(tall[0] ?? shape), some = trio && tell !== "speaker";
    const framed = (s: ClipShape) => { const f = framesNow(s), k = wayFor(s); return (some || (!tellView && (several(k) || !apart) && k === way0For(s))) && same(f, oursFor(s, k)) ? null : toSend(f); };
    // Of three people, who's in it is enough: the clip maker frames everyone, or those two, better than we can guess here. So only a
    // shape where they moved, zoomed or reset somebody goes along (Engineering, 24 Dec: two of three, and a head was cut in half).
    const sent = !tellView ? reframed : tall.filter((s) => canVideo(s) && (!some || !!placed[wayFor(s)]?.[s]));
    return {
      ...(trimmed ? { trim: { startSec: cut[0], endSec: cut[1] } } : {}), ...(newTitle ? { title: tidy(title) } : {}), ...(newSub ? { subtitle: tidy(subtitle) } : {}), ...(newLook ? { captionStyle: look } : {}),
      ...(tellView ? { view: tell, ...(trio && tell === "both" ? { pair } : {}) } : {}), ...(sent.length ? { frames: Object.fromEntries(sent.map((s) => [s, framed(s)])) } : {}), ...(newCaption ? { caption: caption.trim() } : {}),
    };
  };
  const save = useMutation({
    /** again: the update that didn't finish, once more, with nothing new. */
    mutationFn: async (again: boolean) => {
      stopper.current();
      dismiss(); // what an earlier try said isn't true anymore
      if (!again) {
        // All of them are made before any is saved: one that can't be read leaves everything as it was.
        setStep("Saving…");
        const made = await Promise.all(thumbs.map(makeThumb));
        for (let i = 0; i < made.length; i++) { if (!newVideo) setStep(`Saving ${i + 1} of ${made.length}…`); await saveThumb(made[i]); }
      }
      if (!again && !newVideo && !newCaption) return false;
      setStep(again || newVideo ? "Starting…" : "Saving…");
      try { return ((await (await apiRequest("PUT", `/api/host/clips/${c.id}/edit`, again ? {} : changes())).json()) as { remaking?: boolean }).remaking === true; } catch (e) { throw new NotSaved(saysWhy(e) ?? "Your changes are still here. Try again in a minute.", (e as { body?: Refusal }).body); }
    },
    onSuccess: async (made, again) => {
      if (!made) {
        toast(thumbs.length && !again ? { title: newCaption ? "Thumbnail and caption saved" : "Thumbnail saved", description: "It's on the clip, and it goes out when you post it." }
          : newCaption ? { title: "Caption saved", description: "Copy the caption and new posts use it." } : { title: "Your clip already looks like this" });
        return onDone();
      }
      // The window stays and says it's updating; what they set is what's saved now.
      sentOff.current = true; // the finished videos aren't what's saved anymore
      const s = await readSource().catch(() => null);
      await qc.invalidateQueries({ queryKey: ["/api/host/clips"] });
      if (gone.current) return;
      // Still not told who shows: what we read in the finished videos is all there is.
      if (s) setSrc(tellView || !src?.guess ? s : { ...s, guess: true, shown: src.shown });
      const tell = viewIn(tall[0] ?? shape);
      setBase({ title, subtitle, look, caption, cut, view: tellView ? tell : base.view, pair: !tellView ? base.pair : trio && tell === "both" ? pair : null, chosen: base.chosen || !!chose });
      setChose(null); setPicked(null); setMine(null); setSkips({});
    },
    onError: (e, again) => {
      void qc.invalidateQueries({ queryKey: ["/api/host/clips"] });
      const thumbToo = thumbs.length > 0 && !again;
      if (e instanceof NoPicture) { toast({ title: "We couldn't read that picture", description: "Nothing was saved. Try again, or pick another moment.", variant: "destructive" }); return; }
      if (!(e instanceof NotSaved)) { toast({ title: thumbToo ? "Couldn't save that thumbnail" : "Couldn't save that", description: saysWhy(e) ?? "Your changes are still here. Try again in a minute.", variant: "destructive" }); return; }
      // The part that can't be used comes up, so they can fix it there. Nothing of the update was kept.
      const at = e.no?.part && PART_TAB[e.no.part];
      if (at) { setTab(at); if (e.no?.shape && shapes.includes(e.no.shape)) setShape(e.no.shape); }
      const what = again || newVideo ? "the clip wasn't updated" : "your caption wasn't";
      toast({ title: thumbToo ? `Thumbnail saved, but ${what}` : again || newVideo ? "Couldn't update your clip" : "Couldn't save your caption", description: e.message, variant: "destructive" });
    },
    onSettled: () => { setStep(""); if (gone.current) void qc.invalidateQueries({ queryKey: ["/api/host/clips"] }); },
  });
  const back = useMutation({
    mutationFn: async () => { for (const s of shapes) await apiRequest("DELETE", `/api/host/clips/${c.id}/poster?shape=${s}`); setSrc(await readSource().catch(() => src)); await qc.invalidateQueries({ queryKey: ["/api/host/clips"] }); },
    onSuccess: () => { setPicked(null); setMine(null); toast({ title: "Back to our pick" }); },
    onError: () => toast({ title: "Couldn't change that", description: "Try again in a minute.", variant: "destructive" }),
  });
  const busy = save.isPending || back.isPending;
  held.busy = save.isPending; held.dirty = dirty && !updating;

  const still = updating || busy;
  const some = tab === "thumb" ? slots?.length ?? Math.max(2, count) : count, acrossIt = tab === "thumb" && split && !three ? split.axis === "x" : shape !== "vertical";
  /** Where each person is in the finished picture. With one showing, where the two are in the recording. */
  const people = some === 3 ? (acrossIt ? ["Left", "Right", "Bottom"] : ["Top", "Middle", "Bottom"]) : some === 2 && !acrossIt ? ["Top", "Bottom"] : ["Left", "Right"];
  const boxes = !slots ? null : three ? panels(shape, slots.length).map((b): [number, number, number, number] => [b.x / W, b.y / H, b.w / W, b.h / H]) : [personBox(split, 0, top), personBox(split, 1, top)];
  /** What a small picture in the strip shows of its frame. */
  const stripBox = ((): [number, number, number, number] => {
    if (!rawStrip) return boxes && who !== "both" ? boxes[whose] : [0, top, 1, 1 - top];
    const r = who === "both" && slots ? null : slots ? apart![slots[whose]] : roomOf(way);
    return r ? [r.x, r.y, r.w, r.h] : [0, 0, 1, 1];
  })();
  /** Move and Zoom are on Thumbnail too, the same ones (Andrew, 24 Dec: "there are two different spots where adjust comes into play"). Not on a picture they uploaded. */
  const placing = tab === "picture" || (tab === "thumb" && !!src?.past && !mine && !uploaded(shape) && !noOrig && !unset), nobody = tab === "thumb" && count > 1 && !!slots && who === "both";
  /** Both people share one moment there: whose picture is only about moving and zooming. */
  const oneMoment = tab === "thumb" && placing && count > 1 && !slots;
  const canMove = placing && !!orig && !unset && !waiting && !updating;
  const cur = orig && placing && !unset ? framesNow(shape)[p] : null, [near, far] = cur ? range(p) : [0.5, 1];
  /** The slider goes by how much closer it looks, so every step is the same size: 0 is all the way out. */
  const zoomed = cur ? Math.round((Math.log(far / cur.h) / Math.log(far / near)) * 100) : 0;
  /** Closer than looks sharp, by their own zoom. We only say so. */
  const soft = !!cur && cur.h < Math.min(limits(roomsIn(shape, way)[p], panels(shape, count)[p], size)[2], oursFor(shape, way)[p].h) * 0.99;
  const zoom = (by: number) => { if (cur) place(p, { ...cur, h: cur.h * by }); };
  const drag = useRef<{ id: number; x: number; y: number; f: Frame; on: boolean } | null>(null);
  /** A small step: the picture goes the way the arrow points, like a drag. */
  const stepped = (i: number, dx: number, dy: number): Frame => { const f = framesNow(shape)[i], k = cutOf(f, roomsIn(shape, way)[i], panels(shape, count)[i], size); return { ...f, x: f.x - dx * (k.w / size.w) * 0.03, y: f.y - dy * (k.h / size.h) * 0.03 }; };
  const nudge = (i: number, e: KeyboardEvent) => {
    const f = framesNow(shape)[i], move = ARROWS.find((a) => a.key === e.key), by = { "+": 1 / 1.06, "=": 1 / 1.06, "-": 1.06, _: 1.06 }[e.key];
    if ((!move && !by) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault(); setWho(i); if (move) shift(i, stepped(i, move.dx, move.dy)); else place(i, { ...f, h: f.h * by! });
  };
  /** Each tool's own way back to our framing: Move keeps their zoom, Zoom keeps their place. */
  const settled = (f: Frame) => keepIn(f, roomsIn(shape, way)[p], panels(shape, count)[p], size), ours1 = cur ? oursFor(shape, way)[p] : null;
  const home = cur && ours1 ? settled({ x: ours1.x, y: ours1.y, h: cur.h, ...(cur.out ? { out: true } : {}) }) : null, movedBy = !!cur && !!home && !same([cur], [home]), zoomedBy = !!cur && !!ours1 && Math.abs(cur.h - ours1.h) >= 0.003;
  /** As far as Move goes that way. */
  const stuck = (dx: number, dy: number) => !cur || same([settled({ ...stepped(p, dx, dy), past: true })], [cur]);
  const atEdge = movedBy && ARROWS.some(({ dx, dy }) => stuck(dx, dy));
  /** Of two people, Reset means both, each as we frame them, whatever we made or they saved (PM, 24 Dec). The wide keeps its own: only its thumbnail is framed. */
  const toBoth = !!src && apart?.length === 2 && cuts === false && shape !== "wide" && !!view, wayBack: Way = toBoth ? "0,1" : way0;
  const resetPicture = () => {
    pressed.current = toBoth ? { view: "both", who: null } : null;
    setChose(toBoth && tall.some((s) => was(s) !== "both") ? "both" : null); setTwo(base.pair ?? [0, 1]); setSolo(null); setWho(0);
    // Back to our framing, on this shape. Where the saved one is theirs, ours is put in its place.
    setPlaced((l) => ({ ...l, [wayBack]: { ...l[wayBack], [shape]: oursFor(shape, wayBack) } }));
  };
  const whoOff = !!orig && !unset && ((!toBoth && viewChanged) || way !== wayBack);
  const usual = orig && !unset && ((!toBoth && viewChanged) || way !== wayBack || !same(framesNow(shape), oursFor(shape, wayBack)));

  /** The two tools, and what they change: the same on Picture and on Thumbnail. */
  const tools = nobody ? <p className="text-pretty text-[13px] text-muted-foreground" data-testid="clip-move-nobody">To move or zoom, pick one person.</p> : <>
    {!unset && src?.past && <Row label="Move" side={canMove && movedBy && <Reset id="clip-move-reset" onClick={() => place(p, home!)} />}>
      <div className="flex items-center gap-2" role="group" aria-label="Move the picture" onKeyDown={(e) => { if (canMove && e.key.startsWith("Arrow")) nudge(p, e); }}>
        {ARROWS.map(({ key, dx, dy, name, Icon }) => <button key={key} type="button" onClick={() => shift(p, stepped(p, dx, dy))} aria-disabled={!canMove || stuck(dx, dy)} disabled={!canMove} aria-label={`Move ${name}`} title={`Move ${name}`} className={`${ROUND} aria-disabled:opacity-40`} data-testid={`clip-move-${name}`}><Icon className="h-4 w-4" /></button>)}
        <span className="ml-1 text-[13px] text-muted-foreground">Or drag it.</span>
      </div>
      {canMove && atEdge && <p className="mt-1.5 text-pretty text-[13px] text-muted-foreground" role="status" data-testid="clip-move-edge">{stuck(0, -1) && zoomed <= 0 ? "That's as far as it goes. Zoom in to close the rest." : "That's as far as it goes."}</p>}
    </Row>}
    {!unset && <Row label="Zoom" side={!waiting && (src?.past ? zoomedBy : usual) && <Reset id="clip-adjust-reset" onClick={src?.past ? () => place(p, { ...cur!, h: ours1!.h }) : resetPicture} />}>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => zoom(1.06)} disabled={!canMove || zoomed <= 0} aria-label="Zoom out" className={ROUND} data-testid="clip-adjust-out"><Minus className="h-4 w-4" /></button>
        <input type="range" min={0} max={100} value={zoomed} onChange={(e) => { if (cur) place(p, { ...cur, h: far * Math.pow(near / far, Number(e.target.value) / 100) }); }} disabled={!canMove} aria-label="Zoom" aria-valuetext={`${zoomed} percent`} className="mv-range min-w-0 flex-1 bg-muted" data-testid="clip-adjust-zoom" />
        <button type="button" onClick={() => zoom(1 / 1.06)} disabled={!canMove || zoomed >= 100} aria-label="Zoom in" className={ROUND} data-testid="clip-adjust-in"><Plus className="h-4 w-4" /></button>
      </div>
      {canMove && soft && <p className="mt-1.5 text-pretty text-[13px] text-muted-foreground" role="status" data-testid="clip-adjust-soft">This close, the picture may look a little soft.</p>}
    </Row>}
    {canMove && canVideo(shape) && !viewChanged && (
      <label className="flex cursor-pointer items-start gap-2.5 text-[13px]" data-testid="clip-adjust-remake">
        <Checkbox checked={!skipping(shape)} onCheckedChange={(v) => setSkips((l) => ({ ...l, [shape]: v !== true }))} className="mt-0.5" />
        <span><span className="font-semibold">Use this for the {shape} clip too</span><span className="block text-pretty text-muted-foreground">{skipping(shape) ? "Only the thumbnail changes." : uploaded(shape) ? "Only the video changes. Your own picture stays on." : "The video and the thumbnail both change."}</span></span>
      </label>
    )}
    {/* Never nothing there: why the video can't take it. */}
    {canMove && !canVideo(shape) && <p className="text-pretty text-[13px] text-muted-foreground" data-testid="clip-adjust-cuts">{shape === "wide" ? "The wide video always shows the whole recording, so this changes its thumbnail only."
      : cuts === null ? "Checking if the video can change too…"
      : viewChanged && view === "speaker" ? "This clip switches between cameras, so we pick one person in each shot."
      : viewChanged ? `You'll see ${view === "all" ? "everyone" : trio ? "the two you picked" : "both people"} after the update.${placed[wayFor(shape)]?.[shape] ? " Your move or zoom changes only the thumbnail." : ""}`
      : `This clip ${src?.cuts ? "switches" : "may switch"} between cameras, so this changes the thumbnail and not the video.`}</p>}
  </>;

  // ---- The caption line on Text and captions: where the new video will have it. The clip's own are blurred when they're in the picture.
  /** Two over one in a square: the clip maker always takes its smaller size there, clear of the head below. */
  const sized = (l: CaptionLook) => l.scale * (l.pos == null && shape === "square" && three && countIn(shape) === 3 ? 0.9 : 1);
  const spot = (l: CaptionLook): [number, number] => {
    // Where the pictures meet: between two, and with three, above the last one. In the middle they'd be on the second person's face.
    const meet = l.pos != null || shape === "wide" ? null : three && countIn(shape) === 3 ? panels(shape, 3)[2].y / H : shape === "vertical" && (view === "both" || (!view && !!split)) ? (BAND + (H - BAND) / 2) / H : null;
    const [a, z] = captionBand(shape, { scale: sized(l), pos: meet ?? l.pos });
    const least = shape === "wide" ? 0.015 : BAND / H + 0.015, y = Math.max(least, a);
    return [y, y + z - a];
  };
  const capAt = spot(look), sample = tab === "text" && !waiting && (newLook || (clean ? drawn.from === "text" : noOrig || cuts === true || cuts === undefined));
  const veil = sample && drawn.from !== "text";
  const saved0 = captionLook(c), oldAt = captionBand(shape, saved0), oldFrom = saved0.pos == null && was(shape) === "both" && Math.max(Date.parse(String(c.createdAt ?? "")) || 0, Date.parse(String(c.editAt ?? "")) || 0) >= OFF_FACES ? Math.min(oldAt[0], 0.44) : saved0.pos == null && was(shape) === "all" && shape !== "wide" ? Math.min(oldAt[0], panels(shape, 3)[2].y / H - 0.06) : oldAt[0];
  const capDrag = useRef<{ y: number; mid: number } | null>(null), stage = useRef<HTMLDivElement>(null);
  const setPos = (v: number) => setLook((l) => ({ ...l, pos: Math.round(Math.max(0.15, Math.min(0.92, v)) * 100) / 100 }));
  const mid = (capAt[0] + capAt[1]) / 2, place0 = PLACES.find((x) => (x.pos ?? null) === (look.pos ?? null));

  // ---- The last line: what the button does, before they press it.
  const failedNow = failed && !dirty;
  const button = newVideo ? "Update clip" : thumbs.length ? (newCaption ? "Save both" : "Save thumbnail") : newCaption ? "Save caption" : "Update clip";
  const says = lost ? "Your thumbnail's moment is trimmed off, so we'll pick a new one."
    : pairOff ? `Your thumbnail shows ${three ? "other" : "both"} people, so we'll pick a new one.`
    : newVideo ? "One new video with all your changes, ready in a few minutes."
    : dirty ? "Saves right away. The video stays the same." : "";
  /** One person, before the recording is here: we can't say where they are yet, and the clip maker would choose who. */
  const tooSoon = viewChanged && !orig && !noOrig && viewIn(tall[0] ?? shape) === "speaker";
  const canSave = dirty && !!title.trim() && !tooSoon && !(thumbs.length > 0 && !mine && !drawn.shape);

  const handle = (i: 0 | 1) => (
    <div role="slider" tabIndex={0} aria-label={i ? "Where it ends" : "Where it starts"} aria-valuemin={edge[0]} aria-valuemax={edge[1]} aria-valuenow={cut[i]} aria-valuetext={at(cut[i])}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) trim(i, timeAt(e)); }}
      onPointerUp={() => roomFor(cut)} onPointerCancel={() => roomFor(cut)}
      onKeyDown={(e) => { const by = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : 0; if (by) { e.preventDefault(); trim(i, cut[i] + by, true); } }}
      className={`absolute inset-y-0 z-10 flex w-[18px] sm:w-6 cursor-ew-resize touch-none items-center justify-center bg-[#F0A71F] text-[#1a1200] outline-none before:absolute before:inset-y-0 before:w-9 sm:before:w-11 before:content-[''] focus-visible:ring-2 focus-visible:ring-[#053877] dark:focus-visible:ring-white ${i ? "rounded-r-md before:left-0" : "rounded-l-md before:right-0"}`}
      style={i ? { left: `${pc(cut[1])}%` } : { left: `calc(${pc(cut[0])}% - ${small ? 18 : 24}px)` }} data-testid={i ? "clip-trim-to" : "clip-trim-from"}><GripVertical className="h-4 w-4 sm:h-5 sm:w-5" /></div>
  );
  const momentTop = <div className="mb-1.5 flex min-h-[20px] items-center justify-between gap-2 text-[13px]"><span className="font-semibold">Pick a moment</span><span className="tabular-nums text-muted-foreground" data-testid="clip-picture-time">{lost ? "" : clock(now)}</span></div>;
  const trimTop = <div className="flex min-h-[20px] items-center justify-between gap-2 text-[13px]"><span className="text-balance font-semibold">{canGrow ? "Drag the ends in to cut, or out for more" : "Drag the ends in to cut"}</span>{trimmed && <Reset id="clip-trim-reset" onClick={() => { stopper.current(); setCut(base.cut); setHead(base.cut[0]); }} />}</div>;
  /**
   * The timeline, the whole width under the clip and its controls (Andrew via PM, 24 Dec: "Let's use more of our frame to allow editing").
   * There on every tab, so the clip keeps its size and place: Trim cuts on it, Thumbnail picks a moment, Picture and Text look at another.
   */
  const thumbTab = tab === "thumb", from0 = fin.from + now, needle = thumbTab ? (hi > lo ? ((now - lo) / (hi - lo)) * 100 : 0) : pc(tab === "trim" ? head : peekAt ?? from0);
  const onFilm = (e: PointerEvent) => (thumbTab ? move(lo + (timeAt(e) - win[0]) / (win[1] - win[0]) * (hi - lo)) : looking ? peekTo(e) : scrub(e));
  const strip = (!small || tab === "trim" || (thumbTab && !mine)) && (
    <div {...(still ? { inert: "" } : {})} className={`shrink-0 max-sm:px-4 max-sm:pt-4 sm:col-span-2 sm:row-start-3 sm:pb-3 sm:pt-2.5 ${updating ? "pointer-events-none opacity-45" : ""}`} data-testid="edit-clip-film">
      {small && (tab === "trim" ? <div className="mb-1.5">{trimTop}</div> : momentTop)}
      <div className="rounded-md bg-muted px-[18px] sm:px-6">
        <div ref={track} className="relative h-14 cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-[#053877] dark:focus-visible:ring-white sm:h-[clamp(2.75rem,6.6dvh,4.5rem)]" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onFilm(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onFilm(e); }} {...(looking && !still ? { role: "slider", tabIndex: 0, "aria-label": "Look at another moment", "aria-valuemin": cut[0], "aria-valuemax": cut[1], "aria-valuenow": peekAt ?? from0, "aria-valuetext": at(peekAt ?? from0), onKeyDown: (e: KeyboardEvent) => { const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (by) { e.preventDefault(); setPeek(Math.round(Math.max(cut[0], Math.min(cut[1] - 0.1, (peekAt ?? from0) + by)) * 10) / 10); } } } : {})} data-testid={thumbTab ? "clip-picture-strip" : "clip-trim-strip"}>
          <div className="absolute inset-0 flex gap-px overflow-hidden">{Array.from({ length: many }, (_, i) => { const f = (thumbTab ? momentStrip : trimStrip)[i]; return <span key={i} className="relative min-w-0 flex-1 overflow-hidden">{f && <Crop src={f.src} box={thumbTab ? stripBox : noOrig || !orig ? [0, 0, 1, 1] : (({ x, y, w, h }) => [x, y, w, h])(apart ? apart[i % apart.length] : orig.one)} ratio={f.ratio} />}</span>; })}</div>
          {!thumbTab && <><span className="absolute inset-y-0 left-0 bg-background/75" style={{ width: `${pc(cut[0])}%` }} /><span className="absolute inset-y-0 right-0 bg-background/75" style={{ width: `${100 - pc(cut[1])}%` }} /></>}
          {tab === "trim" && <span className="pointer-events-none absolute inset-y-0 border-y-[3px] border-[#F0A71F]" style={{ left: `${pc(cut[0])}%`, right: `${100 - pc(cut[1])}%` }} />}
          {!(thumbTab && (mine || lost)) && !(tab === "picture" && noOrig) && <span className="pointer-events-none absolute -inset-y-1 z-20 -ml-px w-[3px] rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,.55)]" style={{ left: `${needle}%` }} data-testid="clip-trim-head" />}
          {tab === "trim" && <>{handle(0)}{handle(1)}</>}
        </div>
      </div>
    </div>
  );
  const noRecording = <div className="rounded-md border border-border p-3 text-[13px]" data-testid="clip-adjust-failed">
    <p className="text-pretty">We couldn't open the recording this clip came from.</p>
    <button type="button" onClick={() => { setNoOrig(false); setTries((n) => n + 1); }} className={LINK}>Try again</button>
  </div>;

  return (
    <>
      <div className="mt-2 flex shrink-0 gap-5 border-b border-border px-4 max-sm:justify-between max-sm:gap-2 sm:px-6 md:mt-0 md:pl-36" role="tablist" aria-label="Edit clip">
        {TABS.filter(([k]) => k !== "thumb" || pictures).map(([k, n]) => (
          <button key={k} type="button" role="tab" id={`edit-clip-${k}`} aria-selected={tab === k} aria-controls="edit-clip-panel" onClick={() => setTab(k)} className={`-mb-px flex min-h-[44px] items-center gap-1.5 whitespace-nowrap border-b-2 text-[13px] font-semibold sm:min-h-[40px] sm:text-sm md:min-h-[52px] ${tab === k ? "border-[#053877] text-foreground dark:border-white" : "border-transparent text-muted-foreground hover:text-foreground"}`} data-testid={`edit-clip-tab-${k}`}>
            {n}{changed[k] && !updating && <span className="h-1.5 w-1.5 rounded-full bg-[#F0A71F]" role="img" aria-label="not saved yet" title="Not saved yet" data-testid={`edit-clip-dot-${k}`} />}
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col sm:grid sm:grid-cols-[minmax(0,1fr)_18rem] sm:grid-rows-[auto_minmax(0,1fr)_auto] sm:gap-x-6 sm:px-6 sm:pt-3 lg:grid-cols-[minmax(0,1fr)_24rem]">
        {/* The clip: always here, whatever tab. One area for every shape, so nothing else moves when they switch. */}
        <div className="min-w-0 max-sm:px-4 max-sm:pt-3 sm:row-span-2">
          <div className="flex h-[min(36dvh,19rem)] items-center justify-center rounded-md bg-muted [container-type:size] sm:h-full" data-testid="edit-clip-stage">
            <div ref={stage} className="relative shrink-0 overflow-hidden rounded-md bg-black" style={{ width: `min(100cqw, calc(100cqh * ${W / H}))`, aspectRatio: `${W} / ${H}`, containerType: "size" }}>
              {waiting && posterUrl(c, shape) && <img src={posterUrl(c, shape)} alt="" className="absolute inset-0 h-full w-full object-cover" />}
              <canvas ref={canvas} width={W} height={H} role="img" aria-label="The clip" className={`relative block h-full w-full ${drawn.shape === shape ? "" : "opacity-0"}`} data-testid="clip-picture-canvas" />
              {/* The thumbnail that's on the clip now, until they change it. */}
              {tab === "thumb" && saved && <img src={saved} alt="The thumbnail now" className="absolute inset-0 h-full w-full object-cover" data-testid="edit-clip-saved" />}
              {veil && <div aria-hidden className="absolute inset-x-0" style={{ top: `${(oldFrom - 0.015) * 100}%`, height: `${(oldAt[1] - oldFrom + 0.03) * 100}%`, maskImage: FADE, WebkitMaskImage: FADE, background: "rgba(16,24,40,0.3)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" }} data-testid="edit-clip-veil" />}
              {sample && (
                <div role="slider" tabIndex={0} aria-orientation="vertical" aria-label="Where the captions sit" aria-valuemin={15} aria-valuemax={92} aria-valuenow={Math.round(mid * 100)} aria-disabled={still}
                  onPointerDown={(e) => { if (still) return; e.currentTarget.setPointerCapture(e.pointerId); capDrag.current = { y: e.clientY, mid }; }}
                  onPointerMove={(e) => { const d = capDrag.current; if (d && Math.abs(e.clientY - d.y) > 2) setPos(d.mid + (e.clientY - d.y) / stage.current!.clientHeight); }}
                  onPointerUp={() => { capDrag.current = null; }} onPointerCancel={() => { capDrag.current = null; }}
                  onKeyDown={(e) => { if (still || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return; e.preventDefault(); setPos(mid + (e.key === "ArrowUp" ? -0.02 : 0.02)); }}
                  className="absolute inset-x-[3%] flex cursor-ns-resize touch-none select-none items-center justify-center whitespace-nowrap rounded border border-dashed border-white/80 text-center text-white outline-none focus-visible:border-solid focus-visible:border-[#F0A71F]"
                  style={{ top: `${capAt[0] * 100}%`, height: `${(capAt[1] - capAt[0]) * 100}%`, fontFamily: "Montserrat, 'Arial Black', sans-serif", fontWeight: 800, fontSize: shape === "wide" ? `${5.4 * sized(look)}cqh` : `${6.6 * sized(look)}cqw`, lineHeight: 1.24, WebkitTextStroke: "0.12em #000", paintOrder: "stroke fill" }} data-testid="edit-clip-captions">
                  <GripVertical aria-hidden className="absolute left-px top-1/2 h-4 w-4 -translate-y-1/2 drop-shadow" />
                  {/* Bigger words, fewer at a time: two lines are all a caption gets. */}
                  <span aria-hidden>{look.scale > 1.45 ? "That's" : look.scale > 1.1 ? "That's when" : "That's when I knew"}<br />{look.scale > 1.1 ? "" : "to "}<span className="rounded px-[0.12em]" style={{ background: "#F0A71F", WebkitTextStroke: "0" }}>{look.scale > 1.45 ? "when" : look.scale > 1.1 ? "I knew" : "keep"}</span>{look.scale > 1.1 ? "" : " going"}</span>
                </div>
              )}
              {tab === "trim" && !updating && !waiting && (
                <button type="button" onClick={() => { if (playing) return stopper.current(); const end = head >= fin.from && head < fin.to - 0.2 ? Math.max(fin.to, cut[1]) : head < fin.from ? cut[1] : win[1]; void (head >= end - 0.2 ? play(cut[0], cut[1]) : play(head, end)); }} aria-label={playing ? "Pause" : "Play"} className="group absolute inset-0 flex items-start justify-center pt-[45%] outline-none" style={{ paddingTop: shape === "wide" ? "18%" : shape === "square" ? "42%" : "48%" }} data-testid="edit-clip-play">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white group-focus-visible:ring-2 group-focus-visible:ring-white ${playing ? "opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" : ""}`}>{playing ? <Pause className="h-5 w-5 fill-current" /> : <Play className="ml-0.5 h-5 w-5 fill-current" />}</span>
                </button>
              )}
              {/* Whose moment they're choosing: a line round that person. */}
              {tab === "thumb" && boxes && !mine && !still && !canMove && <>
                {who !== "both" && <span aria-hidden className="pointer-events-none absolute border-2 border-[#F0A71F]" style={{ left: `${boxes[whose][0] * 100}%`, top: `${boxes[whose][1] * 100}%`, width: `${boxes[whose][2] * 100}%`, height: `${boxes[whose][3] * 100}%` }} />}
                {boxes.map((b, i) => <button key={i} type="button" onClick={() => setWho(i)} aria-label={`Choose the ${people[i].toLowerCase()} person's moment`} className="absolute" style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` }} data-testid={`clip-picture-person-${i}`} />)}
              </>}
              {canMove && panels(shape, count).map((b, i) => {
                const on = p === i && !nobody;
                return (
                  <div key={i} role="group" tabIndex={0} aria-label={`${count > 1 ? `${people[i]} person's picture` : "The picture"}. Arrow keys move it, plus and minus zoom.`}
                    onPointerDown={(e) => { if (busy || drag.current) return; setWho(i); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, f: framesNow(shape)[i], on: false }; }}
                    onPointerMove={(e) => {
                      const g = drag.current;
                      if (!g || g.id !== e.pointerId) return;
                      const x = e.clientX - g.x, y = e.clientY - g.y;
                      // A tap picks the person, and a finger is never quite still.
                      if (!g.on && Math.hypot(x, y) < 4) return;
                      g.on = true;
                      const cutNow = cutOf(g.f, roomsIn(shape, way)[i], b, size), r = e.currentTarget.getBoundingClientRect();
                      shift(i, { ...g.f, x: g.f.x - (x / r.width) * (cutNow.w / size.w), y: g.f.y - (y / r.height) * (cutNow.h / size.h) });
                    }}
                    onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
                    onKeyDown={(e) => nudge(i, e)}
                    className={`absolute cursor-grab touch-none select-none outline-none active:cursor-grabbing ${on ? "border-2 border-[#F0A71F] focus-visible:border-4" : `focus-visible:border-2 focus-visible:border-white ${tab === "thumb" ? "" : "bg-black/45"}`}`}
                    style={{ left: `${(b.x / W) * 100}%`, top: `${(b.y / H) * 100}%`, width: `${(b.w / W) * 100}%`, height: `${(b.h / H) * 100}%` }} data-testid={`clip-adjust-person-${i}`}>
                    {on && <span className="pointer-events-none absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white" aria-hidden><Move className="h-4 w-4" /></span>}
                  </div>
                );
              })}
              {waiting && broken !== shape && !(tab === "picture" && noOrig) && !(tab === "thumb" && saved) && <span className="absolute inset-0 flex items-center justify-center text-white"><Loader2 className="h-6 w-6 animate-spin drop-shadow" /></span>}
              {broken === shape && drawn.shape !== shape && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 p-4 text-center text-[13px] text-white" data-testid="clip-picture-failed"><p>{shapes.length > 1 ? `We couldn't open the ${shape} video.` : "We couldn't open this clip's video."}</p><Button type="button" size="sm" variant="secondary" className="rounded-md" onClick={() => { setBroken(""); setNoOrig(false); setTries((n) => n + 1); }}>Try again</Button></div>}
            </div>
          </div>
        </div>
        <div className="max-sm:px-4 max-sm:pt-2">{shapes.length > 1 && <Pick v={shape} set={setShape} label="Which shape" list={shapes.map((s) => [s, NAME[s]] as const)} id="clip-picture-shape" />}</div>
        {strip}

        <div id="edit-clip-panel" role="tabpanel" aria-labelledby={`edit-clip-${tab}`} {...(still ? { inert: "" } : {})} className={`flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto px-4 py-4 max-sm:flex-1 sm:-mx-1 sm:px-1 sm:py-4 ${updating ? "pointer-events-none opacity-45" : ""}`} data-testid="edit-clip-panel">
          {tab === "trim" && <>
            {!small && trimTop}
            <div className="grid grid-cols-2 gap-5 sm:gap-6">
              {([[0, "Starts at", "Start here", ArrowLeftToLine, "start"], [1, "Ends at", "End here", ArrowRightToLine, "end"]] as const).map(([i, n, b, I, id]) => (
                <div key={i} className="min-w-0">
                  <p className="mb-1.5 text-[13px] font-semibold">{n}</p>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => trim(i, cut[i] - 1, true)} aria-label={`${n}: a second earlier`} className={ROUND} data-testid={`clip-trim-${id}-back`}><ChevronLeft className="h-4 w-4" /></button>
                    <span className="flex-1 text-center text-sm font-semibold tabular-nums" data-testid={`clip-trim-${id}-time`}>{at(cut[i])}</span>
                    <button type="button" onClick={() => trim(i, cut[i] + 1, true)} aria-label={`${n}: a second later`} className={ROUND} data-testid={`clip-trim-${id}-on`}><ChevronRight className="h-4 w-4" /></button>
                  </div>
                  <button type="button" onClick={() => trim(i, head, true)} className={`${LINK} mt-1.5`} data-testid={`clip-trim-${id}`}><I className="h-4 w-4" /> {b} ({at(head)})</button>
                </div>
              ))}
            </div>
            <div className="border-t border-border pt-3 text-[13px]">
              <div className="flex min-h-[32px] items-center justify-between gap-3">
                <span className="tabular-nums" data-testid="clip-trim-length"><b>{secs(cut[1] - cut[0])}</b>{cut[1] - cut[0] !== base.cut[1] - base.cut[0] && <span className="text-muted-foreground"> · was {secs(base.cut[1] - base.cut[0]).replace(" seconds", "")}</span>}</span>
                {trimmed && <button type="button" onClick={() => void play(cut[0], cut[1])} className={LINK} data-testid="clip-trim-play"><Play className="h-4 w-4" /> Play the new cut</button>}
              </div>
              {pictures && fromHere && <button type="button" onClick={useHead} className={LINK} data-testid="clip-trim-thumbnail"><ImageIcon className="h-4 w-4" /> Use this moment as the thumbnail</button>}
            </div>
          </>}

          {tab === "picture" && <>
            {!off3 && (was(shape) || unset || three || (chose && doubt)) && <Row label="Who's in it?" side={src?.past && !waiting && whoOff && <Reset id="clip-view-reset" onClick={resetPicture} />}><Pick v={view} set={(v) => { pressed.current = v === was(shape) ? { view: v, who: v === "speaker" ? solo ?? shownIn(shape) : null } : null; setChose(!doubt && v === was(shape) ? null : v); setWho(0); }} label="Who's in it" list={trio ? [["all", "Everyone"], ["both", "Pick two"], ["speaker", "One person"]] : [["both", "Both people"], ["speaker", "One person"]]} id="clip-view" snug={trio} />{unset && !three && <p className="text-pretty text-muted-foreground" data-testid="clip-view-choose">Choose who shows in the new video.</p>}</Row>}
            {three && !off3 && view === "both" && <Row label="Which two?"><Faces faces={orig!.faces} on={pair} label="Which two" press={(i) => {
              // Somebody who's in it steps out for the third. Somebody who isn't comes in, for the one picked first.
              setTwo(two.includes(i) ? [two[0] === i ? two[1] : two[0], 3 - two[0] - two[1]] : [two[1], i]); setChose("both"); setWho(0);
            }} /></Row>}
            {three && view === "speaker" && cuts === false && <Row label="Whose picture?"><Faces faces={orig!.faces} on={[solo ?? shownIn(viewIn(shape) !== was(shape) ? "vertical" : shape) ?? 0]} label="Whose picture" press={setSolo} /></Row>}
            {unset && three && !still && <p className="text-pretty text-[13px] text-muted-foreground" data-testid="clip-view-new">This clip was made before we could show three people. Pick who's in it, and we'll make it again.</p>}
            {noOrig ? noRecording : <>
              {(three ? !unset && count > 1 : count === 2 || (view && apart && cuts === false)) && <Row label="Whose picture?"><Pick v={count > 1 ? p : Number(way) || 0} set={(i) => { if (count > 1) return setWho(i); if (view === "speaker") pressed.current = { view, who: i }; setSolo(i); forAll(i); }} label="Whose picture" list={people.map((n, i) => [i, n] as const)} id="clip-adjust-who" /></Row>}
              {tools}
            </>}
          </>}

          {tab === "text" && <>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[13px]"><label htmlFor={`clip-title-${c.id}`} className="font-semibold">Title</label>
                <button type="button" onClick={() => suggest.mutate()} disabled={suggest.isPending} className="flex items-center gap-1 font-semibold text-[#053877] hover:underline disabled:opacity-60 dark:text-[#8fb5e8]" data-testid="clip-title-suggest">{suggest.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Suggest titles</button></div>
              <Input id={`clip-title-${c.id}`} value={title} maxLength={90} onChange={(e) => setTitle(e.target.value)} className="h-10" data-testid="input-clip-title" />
              {ideas.length > 0 && <div className="mt-2 flex flex-col gap-1.5" data-testid="clip-title-ideas">{ideas.map((t) => <button key={t} type="button" onClick={() => setTitle(t)} aria-pressed={title === t} className={`rounded-md border px-3 py-1.5 text-left text-[13px] ${title === t ? "border-[#053877] font-semibold dark:border-white" : "border-border hover:bg-muted"}`}>{t}</button>)}</div>}
            </div>
            <div><label htmlFor={`clip-sub-${c.id}`} className="mb-1.5 block text-[13px] font-semibold">Subtitle</label><Input id={`clip-sub-${c.id}`} value={subtitle} maxLength={70} onChange={(e) => setSubtitle(e.target.value)} placeholder="Your show · the guest" className="h-10" data-testid="input-clip-subtitle" /></div>
            <div>
              <div className="grid grid-cols-2 gap-4">
                <Row label="Caption size"><div className="flex h-10 items-center gap-2"><input type="range" min={60} max={180} step={5} value={Math.round(look.scale * 100)} onChange={(e) => setLook((l) => ({ ...l, scale: Number(e.target.value) / 100 }))} aria-label="Caption size" aria-valuetext={`${Math.round(look.scale * 100)} percent`} className="mv-range min-w-0 flex-1 bg-muted" data-testid="caption-size" /><span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{Math.round(look.scale * 100)}%</span></div></Row>
                <Row label="Where they sit" side={newLook && <Reset id="caption-reset" onClick={() => setLook(base.look)} />}><div className="relative">
                  <select value={place0?.label ?? "own"} onChange={(e) => { const x = PLACES.find((q) => q.label === e.target.value); if (x) setLook((l) => ({ ...l, pos: x.pos })); }} aria-label="Where captions sit" className="h-10 w-full appearance-none rounded-md border border-input bg-background pl-3 pr-9 text-sm" data-testid="caption-place">{PLACES.map((x) => <option key={x.label}>{x.label}</option>)}{!place0 && <option value="own">Your spot</option>}</select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-muted-foreground" />
                </div></Row>
              </div>
              {sample && look.pos == null && <p className="mt-2 text-pretty text-[13px] text-muted-foreground" data-testid="caption-auto">We pick the best spot, so they may sit higher or lower.</p>}
            </div>
            <div className="border-t border-border pt-4"><label htmlFor={`clip-caption-${c.id}`} className="mb-1.5 block text-[13px] font-semibold">Caption for your posts</label><Textarea id={`clip-caption-${c.id}`} value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} placeholder="What to say when you post it" className="min-h-[68px]" data-testid="input-clip-caption" /></div>
          </>}

          {tab === "thumb" && <>
            {!picked && !mine && (old.length > 0 || !!poster?.cut?.length) && <div className="text-[13px]" data-testid="clip-picture-note">
              <p className="text-pretty">{poster?.cut?.length ? "Your moment was trimmed off, so we went back to our pick." : "Your thumbnail is being drawn again. Still not here in a few minutes?"}</p>
              {old.length > 0 && !poster?.cut?.length && !oldUpload && <button type="button" onClick={() => setPicked({ each, own: null })} className={LINK} data-testid="clip-picture-again"><RotateCcw className="h-3.5 w-3.5" /> Put it back on</button>}
            </div>}
            {mine ? <div data-testid="clip-picture-mine"><p className="text-[13px] font-semibold">Your picture</p><p className="mt-0.5 text-pretty text-[13px] text-muted-foreground">It fills the frame, so the edges may be cut off{shapes.length > 1 ? ". Check each shape." : "."}</p></div> : <>
              {/* Kept in place on a shape that shows both together: one moment there is both people's. */}
              {(shapes.some(slotsOf) || oneMoment) && <Row label="Whose picture?"><Pick v={oneMoment ? p : slots ? (who === "both" ? who : whose) : "both"} set={(i) => { if (slots || oneMoment || i === "both") setWho(i as number | "both"); }} label="Whose picture" list={[...(slots || oneMoment ? people.map((n, i) => [i, n] as const) : []), ...(oneMoment ? [] : [["both", three && view === "all" ? "All" : "Both"]])] as (readonly [number | "both", string])[]} id="clip-picture-who" /></Row>}
              <div className="min-w-0">{!small && momentTop}
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => move(now - 0.2)} aria-label="A little earlier" className={ROUND} data-testid="clip-picture-earlier"><ChevronLeft className="h-4 w-4" /></button>
                  <input type="range" min={lo} max={Math.max(lo + 0.1, hi - 0.1)} step={0.1} value={now} onChange={(e) => move(Number(e.target.value))} aria-label="Moment in the clip" aria-valuetext={clock(now)} className="mv-range min-w-0 flex-1 bg-muted" data-testid="clip-picture-slider" />
                  <button type="button" onClick={() => move(now + 0.2)} aria-label="A little later" className={ROUND} data-testid="clip-picture-later"><ChevronRight className="h-4 w-4" /></button>
                </div>
                <p className={`mt-2 text-pretty text-[13px] ${lost ? "font-semibold" : "text-muted-foreground"}`} data-testid="clip-picture-hint">{lost ? "That moment is trimmed off now. Pick another, or we'll pick one for you." : "Eyes shut? Press an arrow to move a blink's length."}</p>
              </div>
            </>}
            {placing && tools}
            <div className="flex flex-wrap items-center gap-x-5">
              {!mine && !src?.past && <button type="button" onClick={() => setTab("picture")} className={LINK} data-testid="clip-picture-adjust"><Move className="h-4 w-4" /> Adjust the picture</button>}
              <label className={`${LINK} relative cursor-pointer focus-within:underline`} data-testid="clip-picture-upload">
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
                <Upload className="h-4 w-4" /> {mine ? "Upload another" : "Upload your own"}
              </label>
              {mine && <button type="button" onClick={() => setMine(null)} className={LINK} data-testid="clip-picture-moment">Pick a moment instead</button>}
              {!mine && (picked || poster?.by === "host") && <button type="button" onClick={() => (poster?.by === "host" ? back.mutate() : setPicked(null))} className={LINK} data-testid="clip-picture-back">{back.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Go back to our pick</button>}
            </div>
          </>}
        </div>
      </div>

      <div className="flex min-h-[64px] shrink-0 items-center justify-between gap-4 border-t border-border bg-background px-4 py-3 sm:min-h-[56px] sm:px-6 sm:py-2" data-testid="edit-clip-foot">
        {updating ? <>
          <p className="flex min-w-0 items-center gap-2.5 text-[13px]" role="status"><Loader2 className="h-4 w-4 shrink-0 animate-spin" /><span><b>Updating your clip…</b> <span className="text-muted-foreground max-sm:block">The old one stays until it's ready.</span></span></p>
          <Button type="button" variant="outline" className="shrink-0 rounded-md" onClick={onDone} data-testid="edit-clip-close">Close</Button>
        </> : failedNow ? <>
          <p className="min-w-0 text-[13px]"><b>Your last change didn't finish.</b> <span className="text-pretty text-muted-foreground max-sm:block">{src?.why ?? "Your clip is as it was."}</span></p>
          <Button type="button" className={GO} onClick={() => save.mutate(true)} disabled={busy} data-testid="edit-clip-retry">{save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Try again</Button>
        </> : <>
          <p className="min-w-0 text-balance text-[13px] text-muted-foreground" aria-live="polite" data-testid="edit-clip-says">{/* The dot again, by the words for it: what the ones on the tabs mean (Andrew, 24 Dec). */}
            {dirty && <><b className="whitespace-nowrap text-foreground max-sm:block" data-testid="edit-clip-unsaved"><span aria-hidden className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#F0A71F] align-middle" />Not saved yet.</b> </>}{says}{(lost || pairOff) && tab !== "thumb" && <> <button type="button" onClick={() => setTab("thumb")} className="whitespace-nowrap font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="edit-clip-pick">Pick a moment</button></>}</p>
          <Button type="button" className={GO} onClick={() => save.mutate(false)} disabled={busy || !canSave} data-testid="edit-clip-save">{save.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> {step || "Saving…"}</> : button}</Button>
        </>}
      </div>
    </>
  );
}

/** A phone: the timeline sits between the clip and its controls, and only where it's needed. */
function useSmall() {
  const [small, setSmall] = useState(() => matchMedia("(max-width: 639px)").matches);
  useEffect(() => { const m = matchMedia("(max-width: 639px)"), f = () => setSmall(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return small;
}

type Still = { t: number; src: string; ratio: number };
/** Small frames across a stretch of a video, in a copy of its own so it never holds up the picture. Kept, so a tab they come back to is ready. */
function useStrip(many: number, on: boolean, key: string, open: () => Promise<Loaded>, [from, to]: [number, number]): Still[] {
  const [got, setGot] = useState<Record<string, Still[]>>({});
  const full = (got[key]?.length ?? 0) >= many;
  useEffect(() => {
    if (!on || full) return;
    let off = false, l: Loaded | null = null;
    void (async () => {
      try {
        l = await open();
        const small = document.createElement("canvas"), ratio = l.el.videoWidth / l.el.videoHeight;
        small.width = Math.round(Math.sqrt(120_000 * ratio)); small.height = Math.round(small.width / ratio);
        const out: Still[] = [];
        for (let i = 0; i < many && !off; i++) {
          const t = Math.round((from + ((i + 0.5) / many) * (to - from)) * 10) / 10;
          await seek(l, t);
          small.getContext("2d")!.drawImage(l.el, 0, 0, small.width, small.height);
          out.push({ t, src: small.toDataURL("image/jpeg", 0.8), ratio });
          if (!off) setGot((g) => ({ ...g, [key]: [...out] }));
        }
      } catch { /* no strip: the slider and the arrows still work */ }
      drop(l); l = null;
    })();
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key]);
  return got[key] ?? [];
}

/** One part of a still, filling its tile: whoever they're choosing for, big enough to see their eyes. */
function Crop({ src, box: [x, y, w, h], ratio }: { src: string; box: [number, number, number, number]; ratio: number }) {
  const tile = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState<[number, number]>([40, 56]);
  useEffect(() => { const e = tile.current!, o = new ResizeObserver(() => setSize((z) => (z[0] === e.clientWidth && z[1] === e.clientHeight ? z : [e.clientWidth, e.clientHeight]))); o.observe(e); return () => o.disconnect(); }, []);
  const tall = Math.max(size[0] / (w * ratio), size[1] / h), across = tall * ratio; // the whole still, so the part covers the tile
  return (
    <span ref={tile} className="absolute inset-0 block overflow-hidden">
      <img src={src} alt="" draggable={false} className="absolute max-w-none" style={{ height: tall, width: across, left: size[0] / 2 - (x + w / 2) * across, top: size[1] / 2 - (y + h / 2) * tall }} />
    </span>
  );
}
