/**
 * A post kept for later from the post window (Andrew, 23 Dec 2026: "we need to add a 'Save' option"). What was in the
 * window, word for word, so it opens again the way it was left. It is not a post: it lives in its own table
 * (saved_posts), so nothing that sends, counts or lists posts ever sees one.
 */
export type SavedShape = "vertical" | "square" | "wide";
export type SavedKind = "clip" | "recording" | "photo";
/** The picture they settled on: its storage key, and what it was made from, so the title on it can be made again. */
export interface SavedThumb { key: string; frameKey: string; titled: string; own: boolean; cover: boolean }
export interface SavedPostForm {
  platforms: string[];
  /** For a clip. */
  shape: SavedShape | "";
  title: string;
  description: string;
  /** Different words for LinkedIn, when they asked for them. */
  liOwn: boolean;
  liText: string;
  youtube: { privacyStatus: "public" | "unlisted" | "private"; tags: string; madeForKids: boolean; notifySubscribers: boolean };
  thumb: SavedThumb | null;
}
export interface SavedPost extends SavedPostForm {
  id: number;
  kind: SavedKind;
  /** The clip or recording; 0 for a picture. */
  refId: number;
  /** For a picture: its storage key. */
  mediaKey: string;
  /** It was sent and we never heard back clearly: it may have gone out, so they check before sending it again. */
  unsure: boolean;
  createdAt: string;
  updatedAt: string;
}

export const SAVED_UNSURE = "We couldn't tell if this went out. Check your posts first.";
export const SHOW_ASSET = /^show-assets\/[\w.-]+$/;
const text = (v: unknown, n: number) => (typeof v === "string" ? v : "").slice(0, n);
const asset = (v: unknown) => (typeof v === "string" && v.length <= 300 && SHOW_ASSET.test(v) ? v : "");

/** What the window sent, cleaned. Half-finished is fine: no accounts, no title and words that run long are all kept. */
export function savedPostForm(b: unknown): SavedPostForm {
  const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
  const y = (o.youtube && typeof o.youtube === "object" ? o.youtube : {}) as Record<string, unknown>;
  const t = (o.thumb && typeof o.thumb === "object" ? o.thumb : {}) as Record<string, unknown>;
  const platforms = (Array.isArray(o.platforms) ? o.platforms : []).filter((p: unknown): p is string => typeof p === "string" && /^[a-z_]{1,20}$/.test(p));
  const key = asset(t.key);
  return {
    platforms: Array.from(new Set(platforms)).slice(0, 20),
    shape: o.shape === "vertical" || o.shape === "square" || o.shape === "wide" ? o.shape : "",
    title: text(o.title, 300),
    description: text(o.description, 20_000),
    liOwn: o.liOwn === true,
    liText: text(o.liText, 20_000),
    youtube: {
      privacyStatus: y.privacyStatus === "unlisted" || y.privacyStatus === "private" ? y.privacyStatus : "public",
      tags: text(y.tags, 2000),
      madeForKids: y.madeForKids === true,
      notifySubscribers: y.notifySubscribers !== false,
    },
    thumb: key ? { key, frameKey: asset(t.frameKey), titled: text(t.titled, 300), own: t.own === true, cover: t.cover === true } : null,
  };
}
