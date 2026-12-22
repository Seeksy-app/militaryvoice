// YouTube's daily upload limit (PM for Andrew, 22 Dec 2026: a Warriors' Voice video didn't go to YouTube because the
// limit Upload-Post shares across all its customers had run out). Upload-Post says so per platform in a post's history
// (error_code youtube_project_daily_upload_limit) and does not retry it; the limit resets at midnight Pacific
// (https://docs.upload-post.com/guides/youtube-upload-limit). So we hold that one platform and send it again after the
// reset, while the post's other platforms stay as they went out. Pure, so it's tested (script/youtube-hold.test.ts).
import type { PostResult } from "./schema";

export const YT_LIMIT_CODE = "youtube_project_daily_upload_limit";
/** How many times a held post is sent again before it is left for its owner. */
export const MAX_YT_TRIES = 3;
/** After the reset, so the new day's allowance is really there. */
export const AFTER_RESET_MS = 5 * 60_000;

/** The profiles whose YouTube we never send again on our own: Riccoh self-publishes YouTube (PM, 22 Dec). */
export const NO_AUTO_YOUTUBE = new Set(["mv-3"]);

/** One platform's row in Upload-Post's history of a post (the fields used here). */
export type HistoryRow = { platform: string; success: boolean; post_url: string | null; error_message: string | null; error_code?: string | null; upload_timestamp: string; request_id?: string | null; fallback_to_inbox?: boolean };

export const isYoutubeLimit = (h: Pick<HistoryRow, "platform" | "success" | "error_code" | "error_message">): boolean =>
  h.platform === "youtube" && !h.success && (h.error_code === YT_LIMIT_CODE || /daily upload limit/i.test(h.error_message ?? ""));

/** The first midnight in Pacific time after `t` (ms). */
export function nextPacificMidnight(t: number): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = f.formatToParts(new Date(t));
  const n = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0);
  const intoDay = n("hour") * 3600 + n("minute") * 60 + n("second");
  return t - (t % 1000) + (86400 - intoDay) * 1000;
}

/**
 * When to send a limit-stopped upload again, as an ISO instant: five minutes after the reset Upload-Post names in its
 * message ("... (2026-12-23 08:00 UTC)"), or after the next midnight Pacific when it names none or it has passed.
 */
export function retryAtFor(message: string | null | undefined, now: number): string {
  const m = /(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) UTC/.exec(message ?? "");
  const named = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : NaN;
  const reset = Number.isFinite(named) && named > now ? named : nextPacificMidnight(now);
  return new Date(reset + AFTER_RESET_MS).toISOString();
}

/**
 * A post's results from its Upload-Post history: one per platform (the success when a platform has one, else its
 * latest row), so a second try is not a second row. A YouTube row stopped by the daily limit becomes `waiting` with
 * the time it goes out when `canHold`; otherwise it stays a plain failure.
 */
export function resultsFromHistory(history: HistoryRow[], now: number, canHold: boolean): PostResult[] {
  const pick = new Map<string, HistoryRow>();
  for (const h of history) {
    const had = pick.get(h.platform);
    if (!had || (h.success && !had.success) || (h.success === had.success && Date.parse(h.upload_timestamp) > Date.parse(had.upload_timestamp))) pick.set(h.platform, h);
  }
  return Array.from(pick.values()).map((h) => {
    const base: PostResult = { platform: h.platform, ok: !!h.success, url: h.success && h.post_url && /^https?:/.test(h.post_url) ? h.post_url : "", error: h.error_message ?? "", at: h.upload_timestamp, inbox: h.fallback_to_inbox || undefined };
    if (canHold && isYoutubeLimit(h)) return { ...base, error: "", waiting: true, retryAt: retryAtFor(h.error_message, now) };
    return base;
  });
}

/** The post's results when a held YouTube send is still on its way: nothing new in Upload-Post's history since we sent it again. */
export function youtubeSentAgain(history: HistoryRow[], sentAt: string): boolean {
  return history.some((h) => h.platform === "youtube" && Date.parse(h.upload_timestamp) >= Date.parse(sentAt) - 1000);
}
