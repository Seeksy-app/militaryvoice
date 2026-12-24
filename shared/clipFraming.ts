// Where a podcaster put the picture of a clip themselves (Andrew, 23 Dec 2026: "Build it"). The format agreed with UI/UX.
// One frame per person for the whole clip, per shape and view; the left or top person first. Nothing saved = ours.
import type { ClipView, Pair } from "./clipView.js";

/** x, y: the middle of the frame. h: how much of the height shows, so smaller is closer. All as fractions of the source picture. The width follows from the shape, so nothing can be stretched.
 * past: it may reach past the picture's edges, and the rest is filled (Andrew, 24 Dec 2026). Only on ones saved since: an older one stays inside, as it came out then.
 * foot: with past, how much of the source's height at the bottom of the picture is a name label, left out when the picture is moved up past it (labelIn, agent/fillFrame.ts).
 * out: zoomed out past the sides of a picture narrower than its place (an upright phone), and the sides are filled. Without it, the zoom stops at the sides. */
export type Frame = { x: number; y: number; h: number; past?: true; foot?: number; out?: true };
/** Three people: [[A], [B], [C]]. Two: [[A], [B]]. One: [[A]]. Each person's own list, so a clip that cuts between cameras can have one per shot later. */
export type Frames = Frame[][];
export type FramedShape = "vertical" | "square";
/** What a view's frames are kept under. Two of three people have a name of their own, so another two never get their frames. */
export type ViewKey = ClipView | `both:${number},${number}`;
export const keyFor = (view: ClipView, pair?: Pair | null): ViewKey => (view === "both" && pair ? `both:${pair[0]},${pair[1]}` : view);
export const isViewKey = (v: string): v is ViewKey => ["all", "both", "speaker", "both:0,1", "both:0,2", "both:1,2"].includes(v);
/** How many people's frames are under it. */
export const countOf = (k: ViewKey): 1 | 2 | 3 => (k === "all" ? 3 : k === "speaker" ? 1 : 2);
export type ByShape = Partial<Record<FramedShape, Partial<Record<ViewKey, Frames>>>>;
/** A person's own picture, as fractions of the source. */
export type Part = { x: number; y: number; w: number; h: number };
/** What the worker saw when it made the clip. cuts: between cameras. */
export type Seen = { width: number; height: number; people: Part[] | null; cuts: boolean };

/** Some of it reaches past an edge. */
export const goesPast = (f: Frames | null | undefined): boolean => !!f?.some((p) => p.some((x) => x.past));
/** Some of it is zoomed out past the sides. */
export const goesOut = (f: Frames | null | undefined): boolean => !!f?.some((p) => p.some((x) => x.out));
/** The same places without what's switched off for them: moving past the edge, zooming out past the sides. Those are drawn inside the picture. */
export const keptTo = (f: Frames, may: { past: boolean; out: boolean }): Frames => f.map((p) => p.map(({ x, y, h, past, foot, out }) => ({ x, y, h, ...(past && may.past ? { past, ...(foot ? { foot } : {}) } : {}), ...(out && may.out ? { out } : {}) })));
export const isFramedShape = (v: unknown): v is FramedShape => v === "vertical" || v === "square";
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1e4) / 1e4 : null);

/** What the page or the worker sent, or null when it isn't frames for this many people (0: one, two or three). */
export function framesOf(v: unknown, people: 0 | 1 | 2 | 3 = 0): Frames | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 3 || (people && v.length !== people)) return null;
  const out: Frames = [];
  for (const own of v) {
    if (!Array.isArray(own) || own.length !== 1 || !own[0] || typeof own[0] !== "object") return null;
    const f = own[0] as Record<string, unknown>, x = num(f.x, 0, 1), y = num(f.y, 0, 1), h = num(f.h, 0.02, 1);
    if (x === null || y === null || h === null) return null;
    const foot = f.past === true ? num(f.foot, 0.005, 0.2) : null;
    out.push([{ x, y, h, ...(f.past === true ? { past: true as const } : {}), ...(foot ? { foot } : {}), ...(f.out === true ? { out: true as const } : {}) }]);
  }
  return out;
}

/** What the worker reports, or null. */
export function seenOf(v: unknown): Seen | null {
  const s = (v ?? {}) as Record<string, unknown>, width = Number(s.width), height = Number(s.height);
  if (!(Number.isInteger(width) && width > 0 && width < 20000 && Number.isInteger(height) && height > 0 && height < 20000) || typeof s.cuts !== "boolean") return null;
  const parts = Array.isArray(s.people) && s.people.length >= 1 && s.people.length <= 3
    ? s.people.map((p) => { const b = (p ?? {}) as Record<string, unknown>, q = { x: num(b.x, 0, 1), y: num(b.y, 0, 1), w: num(b.w, 0.01, 1), h: num(b.h, 0.01, 1) }; return Object.values(q).some((n) => n === null) ? null : (q as Part); })
    : [];
  return { width, height, cuts: s.cuts, people: parts.length && parts.every(Boolean) ? (parts as Part[]) : null };
}

export const viewFor = (frames: Frames): ClipView => (frames.length === 3 ? "all" : frames.length === 2 ? "both" : "speaker");
