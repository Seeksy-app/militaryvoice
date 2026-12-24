// The one save of the Edit clip window (Andrew via PM, 23 Dec 2026: "Yes, build it"): everything changed there in one call, and the
// clip made again once. Pure: what was asked, checked against the clip as it is. All of it is right or none of it is kept.
import { framesOf, type FramedShape, type Frames } from "./clipFraming.js";
import { countFor, isClipView, pairOf, type ClipView, type Pair } from "./clipView.js";

export type EditPart = "trim" | "title" | "subtitle" | "captions" | "view" | "frames" | "caption";
export type EditRefusal = { message: string; part: EditPart; shape?: FramedShape };
export const TITLE_MAX = 90, SUBTITLE_MAX = 70, CAPTION_MAX = 2200, CLIP_MIN_SEC = 5, CLIP_MAX_SEC = 180;
/** The clip as it is. title and subtitle: with a change that didn't make it into the video, that one. people: how many we found, 0 when we don't know. pair: which two of three show. length: the recording's, 0 when we don't know. unknown: the worker never told us who is in it (made before 23 Dec 2026). */
export type EditNow = { startSec: number; endSec: number; title: string; subtitle: string; captionStyle: string; caption: string; view: ClipView | null; views?: Partial<Record<FramedShape, ClipView>>; pair?: Pair | null; people?: number; unknown?: boolean; shapes: FramedShape[]; cuts: boolean; length: number };
/** Only what they changed. frames: null for a shape goes back to ours. pair: with view "both", which two of three. */
export type Edit = { startSec?: number; endSec?: number; title?: string; subtitle?: string; captionStyle?: string; view?: ClipView; pair?: Pair; caption?: string; frames?: Partial<Record<FramedShape, Frames | null>> };

const line = (v: string) => v.replace(/\s+/g, " ").trim();
/** Bigger or smaller (0.6 to 1.8) and where they sit (the middle of them, of the height; null: the usual place), as it's kept. "": automatic. */
export function captionStyleOf(v: unknown): string | null {
  let s = v;
  if (typeof s === "string") { if (!s.trim()) return ""; try { s = JSON.parse(s); } catch { return null; } }
  if (s === null) return "";
  if (typeof s !== "object" || Array.isArray(s)) return null;
  const { scale = 1, pos = null } = s as { scale?: unknown; pos?: unknown };
  if (typeof scale !== "number" || !(scale >= 0.6 && scale <= 1.8) || (pos !== null && (typeof pos !== "number" || !(pos >= 0.05 && pos <= 0.95)))) return null;
  return scale === 1 && pos === null ? "" : JSON.stringify({ scale: Math.round(scale * 100) / 100, pos: pos === null ? null : Math.round(pos * 1000) / 1000 });
}

/** What to change, or the first part that can't be used. A part that's the same as now isn't a change. */
export function readEdit(body: unknown, now: EditNow): { edit: Edit } | { no: EditRefusal } {
  const b = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>, edit: Edit = {};
  const no = (part: EditPart, message: string, shape?: FramedShape) => ({ no: { message, part, ...(shape ? { shape } : {}) } });
  if (b.trim !== undefined) {
    const t = (b.trim ?? {}) as Record<string, unknown>;
    if (typeof t.startSec !== "number" || typeof t.endSec !== "number" || !Number.isFinite(t.startSec) || !Number.isFinite(t.endSec)) return no("trim", "Pick where the clip starts and ends.");
    // Whole seconds: that's how the clip's times are kept.
    const startSec = Math.round(t.startSec), endSec = Math.round(t.endSec);
    if (startSec < 0) return no("trim", "That starts before the recording does.");
    if (now.length > 0 && endSec > Math.ceil(now.length)) return no("trim", "That goes past the end of the recording.");
    if (endSec - startSec < CLIP_MIN_SEC) return no("trim", `A clip needs at least ${CLIP_MIN_SEC} seconds.`);
    if (endSec - startSec > CLIP_MAX_SEC) return no("trim", "Clips are 3 minutes at most.");
    if (startSec !== now.startSec || endSec !== now.endSec) Object.assign(edit, { startSec, endSec });
  }
  if (b.title !== undefined) {
    const v = typeof b.title === "string" ? line(b.title) : "";
    if (!v) return no("title", "A clip needs a title.");
    if (v.length > TITLE_MAX) return no("title", `Keep the title to ${TITLE_MAX} letters.`);
    if (v !== now.title) edit.title = v;
  }
  if (b.subtitle !== undefined) {
    if (typeof b.subtitle !== "string") return no("subtitle", "That subtitle couldn't be read.");
    const v = line(b.subtitle);
    if (v.length > SUBTITLE_MAX) return no("subtitle", `Keep the subtitle to ${SUBTITLE_MAX} letters.`);
    if (v !== now.subtitle) edit.subtitle = v;
  }
  if (b.captionStyle !== undefined) {
    const v = captionStyleOf(b.captionStyle);
    if (v === null) return no("captions", "That caption size or place can't be used. Pick another.");
    if (v !== now.captionStyle) edit.captionStyle = v;
  }
  if (b.view !== undefined) {
    if (!isClipView(b.view)) return no("view", "Pick both people or one person.");
    // Shapes that show different people have no one view: either choice is a change then.
    const mixed = !now.view && Object.keys(now.views ?? {}).length > 0;
    // Nobody has looked yet: the page finds them itself, and any choice is one (clip 737, 24 Dec 2026). The worker looks again when it makes the clip.
    const open = mixed || (!now.view && now.unknown === true && !now.cuts), three = now.people === 3 || !now.people, pair = b.pair === undefined || b.pair === null ? null : pairOf(b.pair);
    if (b.pair !== undefined && b.pair !== null && (!pair || b.view !== "both")) return no("view", "Pick which two people to show.");
    if ((b.view === "all" || pair) && !three) return no("view", now.people === 2 ? "We only found two people in this clip." : "We only found one person in this clip.");
    if (b.view === "both" && now.people === 3 && !pair) return no("view", "Pick which two people to show.");
    if (!now.view && !open && b.view === "both" && !pair) return no("view", "We only found one person in this clip.");
    if (open || ((now.view || b.view !== "speaker") && (b.view !== now.view || (b.view === "both" && String(pair ?? "") !== String(now.pair ?? ""))))) { edit.view = b.view; if (pair) edit.pair = pair; }
  } else if (b.pair !== undefined) return no("view", "Pick which two people to show.");
  if (b.frames !== undefined) {
    if (!b.frames || typeof b.frames !== "object" || Array.isArray(b.frames)) return no("frames", "That framing couldn't be read. Try again.");
    const f = b.frames as Record<string, unknown>;
    for (const shape of Object.keys(f)) if (shape !== "vertical" && shape !== "square") return no("frames", "Only the vertical and square videos can be framed.");
    for (const shape of ["vertical", "square"] as const) {
      if (f[shape] === undefined) continue;
      if (!now.shapes.includes(shape)) return no("frames", `This clip doesn't have a ${shape} video.`, shape);
      const v = f[shape] === null ? null : framesOf(f[shape], countFor(edit.view ?? now.views?.[shape] ?? now.view ?? "speaker"));
      if (v === null && f[shape] !== null) return no("frames", "That framing couldn't be read. Try again.", shape);
      if (v && now.cuts) return no("frames", "This clip switches between cameras, so one framing can't fit all of it.", shape);
      (edit.frames ??= {})[shape] = v;
    }
  }
  if (b.caption !== undefined) {
    if (typeof b.caption !== "string") return no("caption", "That caption couldn't be read.");
    const v = b.caption.replace(/\r\n/g, "\n").trim();
    if (v.length > CAPTION_MAX) return no("caption", `Keep the caption to ${CAPTION_MAX.toLocaleString("en-US")} letters.`);
    if (v !== now.caption) edit.caption = v;
  }
  return { edit };
}

/** Whether the words, the length, the captions or the view change: then every shape is made again, and not just the ones framed. */
export const changesAll = (e: Edit): boolean => [e.startSec, e.title, e.subtitle, e.captionStyle, e.view].some((v) => v !== undefined);
