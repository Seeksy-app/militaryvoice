// Where a podcaster put the picture of a clip themselves (Andrew, 23 Dec 2026: "Build it"). The format agreed with UI/UX.
// One frame per person for the whole clip, per shape and view; the left or top person first. Nothing saved = ours.
import type { ClipView } from "./clipView.js";

/** x, y: the middle of the frame. h: how much of the height shows, so smaller is closer. All as fractions of the source picture. The width follows from the shape, so nothing can be stretched. */
export type Frame = { x: number; y: number; h: number };
/** Two people: [[A], [B]]. One: [[A]]. Each person's own list, so a clip that cuts between cameras can have one per shot later. */
export type Frames = Frame[][];
export type FramedShape = "vertical" | "square";
export type ByShape = Partial<Record<FramedShape, Partial<Record<ClipView, Frames>>>>;
/** A person's own picture, as fractions of the source. */
export type Part = { x: number; y: number; w: number; h: number };
/** What the worker saw when it made the clip. cuts: between cameras. */
export type Seen = { width: number; height: number; people: Part[] | null; cuts: boolean };

export const isFramedShape = (v: unknown): v is FramedShape => v === "vertical" || v === "square";
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1e4) / 1e4 : null);

/** What the page or the worker sent, or null when it isn't frames for this many people (0: one or two). */
export function framesOf(v: unknown, people: 0 | 1 | 2 = 0): Frames | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 2 || (people && v.length !== people)) return null;
  const out: Frames = [];
  for (const own of v) {
    if (!Array.isArray(own) || own.length !== 1 || !own[0] || typeof own[0] !== "object") return null;
    const f = own[0] as Record<string, unknown>, x = num(f.x, 0, 1), y = num(f.y, 0, 1), h = num(f.h, 0.02, 1);
    if (x === null || y === null || h === null) return null;
    out.push([{ x, y, h }]);
  }
  return out;
}

/** What the worker reports, or null. */
export function seenOf(v: unknown): Seen | null {
  const s = (v ?? {}) as Record<string, unknown>, width = Number(s.width), height = Number(s.height);
  if (!(Number.isInteger(width) && width > 0 && width < 20000 && Number.isInteger(height) && height > 0 && height < 20000) || typeof s.cuts !== "boolean") return null;
  const parts = Array.isArray(s.people) && s.people.length >= 1 && s.people.length <= 2
    ? s.people.map((p) => { const b = (p ?? {}) as Record<string, unknown>, q = { x: num(b.x, 0, 1), y: num(b.y, 0, 1), w: num(b.w, 0.01, 1), h: num(b.h, 0.01, 1) }; return Object.values(q).some((n) => n === null) ? null : (q as Part); })
    : [];
  return { width, height, cuts: s.cuts, people: parts.length && parts.every(Boolean) ? (parts as Part[]) : null };
}

export const viewFor = (frames: Frames): ClipView => (frames.length === 2 ? "both" : "speaker");
