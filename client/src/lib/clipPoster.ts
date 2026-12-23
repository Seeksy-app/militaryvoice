import type { ClipRow } from "@shared/schema";

/**
 * A clip's picture: the still its card shows and its post goes out with, one per shape. Picked by us when the clip is made
 * (eyes open), or by the host (Andrew, 23 Dec: "always show a 'clip thumbnail' that presents the person without their eyes
 * closed… offer the ability to adjust both images on the clip").
 */
export type ClipShape = "vertical" | "square" | "wide";
export const CLIP_SHAPES: ClipShape[] = ["vertical", "square", "wide"];
/** Where the two people meet: "y" one above the other, "x" side by side; at: a fraction of the full height or width. */
export type PosterSplit = { axis: "y" | "x"; at: number } | null;
/** at: seconds from the start of the clip, top or left person first; one number is one moment for the whole picture. */
export type ShapePoster = { key: string; at: number[]; top?: number; split?: PosterSplit };
/** changed: shapes remade since the host picked (their moment is kept, to save again); cut: of those, the ones trimmed off. */
export type ClipPoster = { by: "auto" | "host"; changed?: ClipShape[]; cut?: ClipShape[] } & Partial<Record<ClipShape, ShapePoster>>;
export type PosterClip = ClipRow & { poster?: string | ClipPoster | null; posterUrls?: Partial<Record<ClipShape, string>> | null };

export function readPoster(c: ClipRow): ClipPoster | null {
  const p = (c as PosterClip).poster;
  if (!p) return null;
  if (typeof p !== "string") return p;
  try { return JSON.parse(p) as ClipPoster; } catch { return null; }
}
export const posterUrl = (c: ClipRow, s: ClipShape) => (c as PosterClip).posterUrls?.[s] || "";
/** The server keeps clip pictures (posterUrls comes with the list): without it there's nowhere to save one, so it isn't offered. */
export const canPick = (c: ClipRow) => !!(c as PosterClip).posterUrls;
/** The clip list, while a clip is being made or updated: asked for again every few seconds, so the new video shows by itself. */
export const isUpdating = (c: ClipRow) => c.editStatus === "queued" || c.editStatus === "running";
export const pollClips = (q: { state: { data?: unknown } }) => ((q.state.data as ClipRow[] | undefined)?.some(isUpdating) ? 5000 : false);
export const shapeFile = (c: ClipRow, s: ClipShape) => (s === "vertical" ? c.verticalUrl : s === "square" ? c.squareUrl : c.url);
/** The picture for the card: the shape its video shows. */
export const cardPoster = (c: ClipRow) => { const s = CLIP_SHAPES.find((x) => shapeFile(c, x)); return s ? posterUrl(c, s) : ""; };

/**
 * Where a shape can take two different moments. Captions are burned into the finished video, so two moments can leave half of
 * each caption. One above the other: only when the host put the captions where the two people meet. Side by side: captions
 * always cross the middle, so their band comes from one moment (captionBand); moved up over the faces, it can't.
 * Then it's one moment for both.
 */
export function splitFor(p: ShapePoster | undefined, look: CaptionLook): PosterSplit {
  const s = p?.split ?? null;
  if (!s) return null;
  if (look.pos != null && (s.axis === "y" ? Math.abs(look.pos - s.at) < 0.1 : look.pos < 0.7)) return null;
  return s;
}
export type CaptionLook = { scale: number; pos: number | null };
export function captionLook(c: ClipRow): CaptionLook {
  try { const j = c.captionStyle ? JSON.parse(c.captionStyle) : null; return { scale: Number(j?.scale) || 1, pos: j?.pos ?? null }; } catch { return { scale: 1, pos: null }; }
}
/** The rows the captions can cover, as fractions of the height: the clipper's own layout (captionLayout in agent/wordCaptions.ts). */
export function captionBand(shape: ClipShape, look: CaptionLook): [number, number] {
  const [w, h] = shape === "vertical" ? [9, 16] : shape === "square" ? [1, 1] : [16, 9];
  const size = ((shape === "wide" ? 0.054 : 0.066) * Math.min(w, h) * Math.min(1.8, Math.max(0.6, look.scale))) / h;
  const mid = look.pos ?? (shape === "wide" ? 0.84 : shape === "square" ? 0.86 : 0.82);
  const tall = size * 2.98, y = Math.max(0, Math.min(0.98 - tall, mid - tall / 2));
  return [y, y + tall];
}
/** The part of the picture one person has, as fractions: [x, y, w, h]. Under the title band, which is the same in every moment. */
export function personBox(split: PosterSplit, who: 0 | 1, top = 0): [number, number, number, number] {
  if (!split) return [0, top, 1, 1 - top];
  if (split.axis === "y") return who === 0 ? [0, top, 1, split.at - top] : [0, split.at, 1, 1 - split.at];
  return who === 0 ? [0, top, split.at, 1 - top] : [split.at, top, 1 - split.at, 1 - top];
}
/** For the Post window: the picture each shape goes out with, unless they pick another there. */
export function postPosters(c: ClipRow): Partial<Record<ClipShape, { key: string; url: string }>> {
  const p = readPoster(c), out: Partial<Record<ClipShape, { key: string; url: string }>> = {};
  for (const s of CLIP_SHAPES) { const key = p?.[s]?.key, url = posterUrl(c, s); if (key && url) out[s] = { key, url }; }
  return out;
}
