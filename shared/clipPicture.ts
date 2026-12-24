// A clip's picture: the still its card shows and its post goes out with, one per shape (Andrew, 23 Dec 2026: "Allows podcaster
// to choose an image from the video without modifying the clip"). The page's half is client/src/lib/clipPoster.ts.
import type { ClipRow } from "./schema.js";

export const PICTURE_SHAPES = ["vertical", "square", "wide"] as const;
export type PictureShape = (typeof PICTURE_SHAPES)[number];
/** Where the two people meet: "y" one above the other, "x" side by side; at: a fraction of the full height or width. */
export type PictureSplit = { axis: "y" | "x"; at: number } | null;
/** by: "auto" we picked it when the clip was made, "host" they did. */
export type SavedPicture = { clipId: number; shape: string; by: string; key: string; at: string; startSec: number; look: string; top: number; split: string };
/** Three people in one picture: where each one's part is, [x, y, w, h] as fractions. */
export type PicturePart = [number, number, number, number];
export type ShapePicture = { key: string; at: number[]; top?: number; split?: PictureSplit; parts?: PicturePart[] };
export type ClipPictures = {
  poster: ({ by: "auto" | "host"; /** Shapes whose chosen picture showed the clip as it was before an edit: the moment is kept, to offer again. */ changed?: PictureShape[]; /** Of those, the ones whose moment was trimmed off: back to our pick, and the page says so. */ cut?: PictureShape[] } & Partial<Record<PictureShape, ShapePicture>>) | null;
  /** The pictures to show and post, by shape. {} for none: never missing, which would tell the page we don't keep pictures. */
  posterKeys: Partial<Record<PictureShape, string>>;
};

/** An uploaded picture's key. The same form a post's cover has (server/postCovers.ts), so its public link never runs out. */
export const PICTURE_KEY = /^show-assets\/\d{13}-[0-9a-f]{12}-[\w.-]{1,120}\.(?:jpe?g|png|webp)$/i;
type Clip = Pick<ClipRow, "id" | "title" | "subtitle" | "startSec" | "endSec" | "captionStyle" | "editLayout" | "transcript" | "url" | "verticalUrl" | "squareUrl">;
export const pictureFile = (c: Clip, s: PictureShape) => (s === "vertical" ? c.verticalUrl : s === "square" ? c.squareUrl : c.url);

/**
 * Everything drawn into the clip that an edit can change. A picture is good only while this is the same: after a new title or a
 * trim the clip is remade, and its old picture would show the old words. Its files aren't in it: adding music changes those
 * and not the picture. The words to post with it aren't either.
 */
export const pictureLook = (c: Clip) => JSON.stringify([c.title, c.subtitle, c.startSec, c.endSec, c.captionStyle, c.editLayout, c.transcript]);

/** The moments sent with a picture: one, or one for each person (top or left person first), in seconds from the start of the clip. */
export function pictureMoments(v: unknown, c: Clip): number[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 3) return null;
  const long = c.endSec - c.startSec + 5; // the ends are kept in whole seconds, and the file can run a little over
  return v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= long) ? v.map((n: number) => Math.round(n * 100) / 100) : null;
}
const parse = <T,>(s: string, or: T): T => { try { return JSON.parse(s) as T; } catch { return or; } };

/** Kept in the one column: { axis, at } for two people, { parts } for three. */
export const partsOf = (v: unknown): PicturePart[] | null => { const p = (v as { parts?: unknown } | null)?.parts; return Array.isArray(p) && p.length === 3 && p.every((b) => Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === "number" && n >= 0 && n <= 1)) ? (p as PicturePart[]) : null; };
const joined = (s: string): Pick<ShapePicture, "split" | "parts"> => { const v = parse<unknown>(s, null), parts = partsOf(v); return parts ? { split: null, parts } : { split: v as PictureSplit }; };

/** What the page gets for one clip. look: pictureLook, as it was hashed when each picture was saved. */
export function picturesFor(c: Clip, rows: SavedPicture[], look: string): ClipPictures {
  const poster = {} as NonNullable<ClipPictures["poster"]>;
  const posterKeys: ClipPictures["posterKeys"] = {}, changed: PictureShape[] = [], cut: PictureShape[] = [];
  let theirs = false;
  for (const s of PICTURE_SHAPES) {
    if (!pictureFile(c, s)) continue;
    const mine = rows.find((r) => r.clipId === c.id && r.shape === s && r.by === "host");
    const ours = rows.find((r) => r.clipId === c.id && r.shape === s && r.by === "auto" && r.look === look);
    if (!mine && !ours) continue;
    const good = mine && mine.look === look ? mine : ours;
    let at = parse<number[]>((mine ?? ours)!.at, []);
    if (mine && good !== mine) {
      changed.push(s);
      // The same moment of the episode, counted from the clip's new start. Trimmed away: nothing to offer but ours.
      at = at.map((t) => Math.round((t + mine.startSec - c.startSec) * 100) / 100);
      if (at.some((t) => t < 0 || t >= c.endSec - c.startSec)) { cut.push(s); at = ours ? parse<number[]>(ours.at, []) : []; }
    }
    if (mine) theirs = true;
    poster[s] = { key: good?.key ?? "", at, ...(ours ? { top: ours.top, ...joined(ours.split) } : {}) };
    if (good) posterKeys[s] = good.key;
  }
  if (!PICTURE_SHAPES.some((s) => poster[s])) return { poster: null, posterKeys };
  poster.by = theirs ? "host" : "auto";
  if (changed.length) poster.changed = changed;
  if (cut.length) poster.cut = cut;
  return { poster, posterKeys };
}
