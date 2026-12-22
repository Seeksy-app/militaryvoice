// Direct YouTube upload through our own Google app (22 Dec 2026). A host's YouTube post goes straight to their channel
// (videos.insert, resumable) instead of through Upload-Post's shared daily quota, only where the account's switch is on.
// Pure rules here, so they're tested (script/youtube-direct.test.ts); the work is in server/youtubeUpload.ts.
import type { PostResult } from "./schema";
import { NO_AUTO_YOUTUBE } from "./youtubeHold.js";

/** The account's switch, in site_settings: "1" = their YouTube posts go through our own app. Off for everyone by default. */
export const directSettingKey = (email: string) => `social:youtube-direct:${email.trim().toLowerCase()}`;
/** Our daily count of YouTube API units, kept per Pacific day (the day YouTube's quota resets). */
export const unitsSettingKey = (day: string) => `youtube:units:${day}`;

/** The daily quota is 10,000 units; stop sending direct at 9,000 and use Upload-Post for the rest of the day. */
export const DIRECT_BUDGET = 9000;
export const COST = { insert: 1600, thumbnail: 50, captions: 400, playlist: 50, read: 1 } as const;

/** The profiles that never go direct: Riccoh self-publishes YouTube. Same list as the daily-limit hold. */
export const directBlocked = (uploadPostUsername: string): boolean => NO_AUTO_YOUTUBE.has(uploadPostUsername);

export interface DirectExtras { thumbnail: boolean; captions: boolean; playlist: boolean }
/** What one post will cost in units, extras included. */
export const unitsFor = (x: DirectExtras): number => COST.insert + COST.read + (x.thumbnail ? COST.thumbnail : 0) + (x.captions ? COST.captions : 0) + (x.playlist ? COST.playlist : 0);

/** Today's date in Pacific time, YYYY-MM-DD: YouTube's quota day. */
export function pacificDay(t: number): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
  return p; // en-CA gives YYYY-MM-DD
}

/** Room left today for a post that costs `cost` units, given what is already counted. */
export const hasRoom = (usedToday: number, cost: number): boolean => usedToday + cost <= DIRECT_BUDGET;

/** Chunks are multiples of 256 KiB (YouTube's rule): 16 MiB each. */
export const CHUNK = 64 * 262144;
/** The next byte range to send, inclusive, or null when everything is sent. */
export function nextRange(sent: number, total: number, chunk = CHUNK): { start: number; end: number } | null {
  if (total <= 0 || sent >= total) return null;
  return { start: sent, end: Math.min(sent + chunk, total) - 1 };
}
export const contentRange = (r: { start: number; end: number }, total: number) => `bytes ${r.start}-${r.end}/${total}`;
/** Bytes YouTube already has, from the Range header of a 308 ("bytes=0-1234"); none = 0. */
export function receivedFrom(rangeHeader: string | null | undefined): number {
  const m = /bytes=0-(\d+)/.exec(rangeHeader ?? "");
  return m ? Number(m[1]) + 1 : 0;
}

/** YouTube keeps a scheduled video private until its time. */
export function videoBody(o: { title: string; description?: string; tags?: string[]; privacyStatus?: "public" | "unlisted" | "private"; madeForKids?: boolean; scheduledDate?: string }, now: number) {
  const at = o.scheduledDate ? Date.parse(o.scheduledDate) : NaN;
  const future = Number.isFinite(at) && at > now + 60_000;
  const tags: string[] = [];
  let len = 0;
  for (const t of o.tags ?? []) { const x = t.slice(0, 60); if (len + x.length > 450) break; tags.push(x); len += x.length; }
  return {
    snippet: { title: o.title.slice(0, 100), description: (o.description ?? "").slice(0, 5000), categoryId: "22", ...(tags.length ? { tags } : {}) },
    status: { privacyStatus: future ? "private" : o.privacyStatus ?? "public", selfDeclaredMadeForKids: !!o.madeForKids, ...(future ? { publishAt: new Date(at).toISOString() } : {}) },
    asked: (future ? "private" : o.privacyStatus ?? "public") as "public" | "unlisted" | "private",
  };
}

/** YouTube changed the privacy we asked for to private (not a schedule): its lock on a project that has not passed audit. */
export const lockedToPrivate = (asked: string, got: string | undefined, scheduled: boolean): boolean => !scheduled && asked !== "private" && got === "private";

export type UploadState = "queued" | "uploading" | "done" | "fallback" | "failed";
/** A post's YouTube row as the Social screen should show it while we send it ourselves (undefined: show nothing of ours). */
export function resultForUpload(u: { state: string; videoId: string; error: string; updatedAt: string }): PostResult | undefined {
  const base = { platform: "youtube", at: u.updatedAt };
  if (u.state === "queued" || u.state === "uploading") return { ...base, ok: false, url: "", error: "", waiting: true, retryAt: "" };
  if (u.state === "done" && u.videoId) return { ...base, ok: true, url: `https://www.youtube.com/watch?v=${u.videoId}`, error: "" };
  if (u.state === "failed") return { ...base, ok: false, url: "", error: u.error || "YouTube didn't take it." };
  return undefined; // fallback: Upload-Post's history tells it from here
}
