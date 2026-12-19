// A host post's outcome, read back from Upload-Post (moved out of the Calendar's /api/host/posts, 19 Dec).
//
// The Calendar asks Upload-Post what happened to a post when its owner opens the page, but only for posts under 14
// days old, so rows nobody looked at stayed "scheduled" long after they went out (Admin → Queues showed 4; Social
// checked: all four posted). The 5-minute outbox cron now runs the same check for overdue "scheduled" posts, oldest
// first, 20 a run, and writes back exactly what the Calendar writes. Logs name the post id only.
import { and, asc, eq, lt, ne } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { hostPosts, type HostPostRow, type PostResult } from "../shared/schema.js";
import { isUploadPostConfigured, postHistory } from "./uploadPost.js";

/** Ask Upload-Post what happened to one post and keep its answer: results, sent or failed, and Upload-Post's own
 *  request id. Nothing is written when Upload-Post has no history for it yet. Returns the patch it wrote, if any. */
export async function reconcilePost(r: HostPostRow): Promise<Partial<HostPostRow> | null> {
  try {
    const { history } = await postHistory(`hp-${r.id}`);
    if (!history.length) return null;
    const results: PostResult[] = history.map((h) => ({ platform: h.platform, ok: !!h.success, url: h.success && h.post_url && /^https?:/.test(h.post_url) ? h.post_url : "", error: h.error_message ?? "", at: h.upload_timestamp, inbox: h.fallback_to_inbox || undefined }));
    const failed = results.every((x) => !x.ok);
    // Upload-Post's own request id (a queued post only gets one when it goes out): per-post analytics use it.
    const rid = history.find((h) => h.request_id)?.request_id ?? "";
    const patch = { results: JSON.stringify(results), status: failed ? "failed" : "sent", error: failed ? results[0]?.error ?? "" : "", ...(rid && r.requestId.startsWith("hp-") ? { requestId: rid } : {}) };
    await storage.updateHostPost(r.id, patch);
    return patch;
  } catch (err) {
    console.warn(`Post history for hp-${r.id}:`, (err as Error).message);
    return null;
  }
}

/** How many overdue posts one cron run asks about. */
export const RECONCILE_PER_RUN = 20;

/** Overdue "scheduled" posts with an Upload-Post request id, whatever their age, oldest first, up to 20 a run.
 *  One at a time, so Upload-Post sees at most 20 calls every 5 minutes from here. */
export async function reconcileOverdue(limit = RECONCILE_PER_RUN): Promise<{ checked: number; sent: number; failed: number }> {
  if (!isUploadPostConfigured()) return { checked: 0, sent: 0, failed: 0 };
  const cutoff = new Date(Date.now() - 60_000).toISOString();
  const rows = await db.select().from(hostPosts)
    .where(and(eq(hostPosts.status, "scheduled"), ne(hostPosts.requestId, ""), ne(hostPosts.scheduledAt, ""), lt(hostPosts.scheduledAt, cutoff)))
    .orderBy(asc(hostPosts.scheduledAt)).limit(Math.max(0, Math.min(limit, RECONCILE_PER_RUN)));
  let sent = 0, failed = 0;
  for (const r of rows) {
    const p = await reconcilePost(r);
    if (p?.status === "sent") sent++;
    else if (p?.status === "failed") failed++;
  }
  return { checked: rows.length, sent, failed };
}
