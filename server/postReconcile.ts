// A host post's outcome, read back from Upload-Post (moved out of the Calendar's /api/host/posts, 19 Dec).
//
// The Calendar asks Upload-Post what happened to a post when its owner opens the page, but only for posts under 14
// days old, so rows nobody looked at stayed "scheduled" long after they went out (Admin → Queues showed 4; Social
// checked: all four posted). The 5-minute outbox cron now runs the same check for overdue "scheduled" posts, oldest
// first, 20 a run, and writes back exactly what the Calendar writes. Logs name the post id only.
import { and, asc, eq, inArray, lt, lte, ne } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { hostPosts, youtubeHolds, youtubeUploads, type HostPostRow, type PostResult, type YoutubeHoldRow } from "../shared/schema.js";
import { isUploadPostConfigured, postHistory, publishVideo, type PublishVideoInput } from "./uploadPost.js";
import { resultForUpload } from "../shared/youtubeDirect.js";
import { MAX_YT_TRIES, NO_AUTO_YOUTUBE, isYoutubeLimit, resultsFromHistory, youtubeSentAgain } from "../shared/youtubeHold.js";

const nowIso = () => new Date().toISOString();

/** The copy kept to send a post's YouTube upload again, if it has one. */
async function holdOf(postId: number): Promise<YoutubeHoldRow | null> {
  const [h] = await db.select().from(youtubeHolds).where(eq(youtubeHolds.hostPostId, postId)).limit(1);
  return h ?? null;
}

/** Keep a post's YouTube upload, as it was sent, in case YouTube's daily limit stops it (youtube_holds, 22 Dec 2026). Never stops a post. */
export async function saveYoutubeHold(postId: number, input: PublishVideoInput): Promise<void> {
  try {
    await db.insert(youtubeHolds).values({ hostPostId: postId, payload: JSON.stringify(input), state: "armed", createdAt: nowIso(), updatedAt: nowIso() }).onConflictDoNothing();
  } catch (err) {
    console.warn(`YouTube hold for hp-${postId}:`, (err as Error).message);
  }
}

/** A kept upload. approvedBy: the account's owner said in words to send it even though automatic sends skip them (shared/youtubeHold.ts NO_AUTO_YOUTUBE). */
export type HeldUpload = PublishVideoInput & { approvedBy?: string; /** Our own app already tried this one. */ directTried?: boolean };
const payloadOf = (h: YoutubeHoldRow): HeldUpload | null => { try { return JSON.parse(h.payload) as HeldUpload; } catch { return null; } };
const skipped = (p: HeldUpload) => NO_AUTO_YOUTUBE.has(p.username) && !p.approvedBy;

/**
 * Keep one post's YouTube upload for a time (admin, on the owner's own word: Riccoh's clip, 22 Dec). It goes out once, in the
 * first 5-minute run after `retryAt`: three tries are allowed, two are marked used.
 */
export async function holdYoutubeFor(postId: number, input: HeldUpload, retryAt: string): Promise<void> {
  const values = { payload: JSON.stringify(input), state: "waiting", retryAt, attempts: MAX_YT_TRIES - 1, updatedAt: nowIso() };
  await db.insert(youtubeHolds).values({ hostPostId: postId, createdAt: nowIso(), ...values }).onConflictDoUpdate({ target: youtubeHolds.hostPostId, set: values });
}

/** Ask Upload-Post what happened to one post and keep its answer: results, sent or failed, and Upload-Post's own
 *  request id. Nothing is written when Upload-Post has no history for it yet. Returns the patch it wrote, if any.
 *  A YouTube upload stopped by YouTube's daily limit is held (its result says waiting) and sent again after the reset. */
export async function reconcilePost(r: HostPostRow): Promise<Partial<HostPostRow> | null> {
  try {
    const { history } = await postHistory(`hp-${r.id}`);
    // A YouTube upload we send ourselves (youtube_uploads) has no Upload-Post history: its row speaks for it.
    const [up] = await db.select().from(youtubeUploads).where(eq(youtubeUploads.hostPostId, r.id)).limit(1);
    const direct = up ? resultForUpload(up) : undefined;
    if (!history.length && !direct) return null;
    const hold = await holdOf(r.id);
    const pay = hold ? payloadOf(hold) : null;
    const canHold = !!hold && !!pay && hold.attempts < MAX_YT_TRIES && !skipped(pay) && hold.state !== "gave_up";
    // We sent the YouTube upload again and Upload-Post has no newer row for it yet: it is still on its way.
    const onItsWay = hold?.state === "retried" && !youtubeSentAgain(history, hold.updatedAt);
    let results: PostResult[] = resultsFromHistory(history, Date.now(), canHold);
    if (onItsWay) results = results.map((x) => (x.platform === "youtube" ? { ...x, ok: false, url: "", error: "", waiting: true, retryAt: hold!.updatedAt } : x));
    // Already waiting for a time: keep that time. (Upload-Post's message names a reset that may be a few minutes past by now,
    // and working it out again would push the send a whole day on.)
    const keepAt = hold?.state === "waiting" && hold.retryAt ? hold.retryAt : "";
    if (keepAt) results = results.map((x) => (x.platform === "youtube" && x.waiting ? { ...x, retryAt: keepAt } : x));
    // A YouTube upload that already went out (ours, sent straight to the channel) stays: Upload-Post's older failed row doesn't undo it.
    let had: PostResult | undefined;
    try { had = (JSON.parse(r.results || "[]") as PostResult[]).find((x) => x.platform === "youtube" && x.ok && /youtube\.com\/watch/.test(x.url)); } catch { had = undefined; }
    if (had) results = results.map((x) => (x.platform === "youtube" ? had! : x));
    if (direct) results = results.some((x) => x.platform === "youtube") ? results.map((x) => (x.platform === "youtube" ? direct : x)) : [...results, direct];
    const failed = results.every((x) => !x.ok && !x.waiting);
    // Upload-Post's own request id (a queued post only gets one when it goes out): per-post analytics use it.
    const rid = history.find((h) => h.request_id)?.request_id ?? "";
    const patch = { results: JSON.stringify(results), status: failed ? "failed" : "sent", error: failed ? results[0]?.error ?? "" : "", ...(rid && r.requestId.startsWith("hp-") ? { requestId: rid } : {}) };
    await storage.updateHostPost(r.id, patch);
    if (hold) {
      const yt = results.find((x) => x.platform === "youtube");
      if (yt?.ok) await db.update(youtubeHolds).set({ state: "done", retryAt: "", updatedAt: nowIso() }).where(eq(youtubeHolds.id, hold.id));
      else if (yt?.waiting && !onItsWay) await db.update(youtubeHolds).set({ state: "waiting", retryAt: yt.retryAt ?? "", updatedAt: nowIso() }).where(eq(youtubeHolds.id, hold.id));
      else if (!onItsWay && history.some((h) => isYoutubeLimit(h)) && !canHold) await db.update(youtubeHolds).set({ state: "gave_up", retryAt: "", updatedAt: nowIso() }).where(eq(youtubeHolds.id, hold.id));
    }
    return patch;
  } catch (err) {
    console.warn(`Post history for hp-${r.id}:`, (err as Error).message);
    return null;
  }
}

/**
 * The 5-minute job for held YouTube uploads (22 Dec 2026): look at the ones just sent (did YouTube's daily limit stop
 * them?), read the outcome of the ones sent again, and send ONE waiting upload whose time has come, so held posts go out
 * one run (five minutes) apart. Other platforms in those posts are never touched: only YouTube is sent again.
 */
export async function retryYoutubeHolds(): Promise<{ looked: number; sentAgain: number; gaveUp: number }> {
  if (!isUploadPostConfigured()) return { looked: 0, sentAgain: 0, gaveUp: 0 };
  const now = Date.now();
  const posts = async (ids: number[]) => (ids.length ? await db.select().from(hostPosts).where(inArray(hostPosts.id, ids)) : []);
  let looked = 0;
  // Just sent (armed), 2 minutes to 30 hours ago, or sent again 4+ minutes ago: ask Upload-Post what became of the YouTube upload.
  const check = await db.select().from(youtubeHolds).where(
    inArray(youtubeHolds.state, ["armed", "retried"]),
  ).orderBy(asc(youtubeHolds.updatedAt)).limit(40);
  const due = check.filter((h) => (h.state === "armed" ? now - Date.parse(h.createdAt) > 2 * 60_000 && now - Date.parse(h.createdAt) < 30 * 3600_000 : now - Date.parse(h.updatedAt) > 4 * 60_000)).slice(0, 10);
  for (const p of await posts(due.map((h) => h.hostPostId))) { if (p.status !== "sending") { await reconcilePost(p); looked++; } }
  // An armed hold more than 30 hours old never met the limit: its copy (and its link) is dropped.
  await db.delete(youtubeHolds).where(and(eq(youtubeHolds.state, "armed"), lt(youtubeHolds.createdAt, new Date(now - 30 * 3600_000).toISOString())));
  await db.delete(youtubeHolds).where(and(inArray(youtubeHolds.state, ["done", "gave_up"]), lt(youtubeHolds.updatedAt, new Date(now - 3 * 86400_000).toISOString())));
  // Post NOW and YouTube's shared limit stopped it: send it through our own Google app at once instead of waiting for the reset
  // (Andrew, 22 Dec 2026). Scheduled posts, Riccoh's profile, accounts without our connection and a full day's budget stay on the hold.
  const waitingNow = await db.select().from(youtubeHolds).where(eq(youtubeHolds.state, "waiting")).orderBy(asc(youtubeHolds.id)).limit(5);
  for (const h of waitingNow) {
    const p = payloadOf(h);
    if (!p || p.approvedBy || p.directTried) continue;
    const ok = await import("./youtubeUpload.js").then((m) => m.sendHeldDirect(h.hostPostId, p)).catch((e: Error) => { console.warn(`YouTube direct for hp-${h.hostPostId}:`, e.message); return false; });
    if (ok) {
      // Our own app may already have failed inside that call and put the hold back (directTried): leave it waiting then.
      const [now] = await db.select().from(youtubeHolds).where(eq(youtubeHolds.id, h.id)).limit(1);
      if (now && !payloadOf(now)?.directTried) await db.update(youtubeHolds).set({ state: "gave_up", retryAt: "", updatedAt: nowIso() }).where(eq(youtubeHolds.id, h.id));
      break;
    }
  }
  // One waiting upload whose time has come, oldest first.
  const [next] = await db.select().from(youtubeHolds).where(and(eq(youtubeHolds.state, "waiting"), ne(youtubeHolds.retryAt, ""), lte(youtubeHolds.retryAt, new Date(now).toISOString()))).orderBy(asc(youtubeHolds.retryAt)).limit(1);
  if (!next) return { looked, sentAgain: 0, gaveUp: 0 };
  const pay = payloadOf(next);
  if (!pay || next.attempts >= MAX_YT_TRIES || skipped(pay)) {
    await db.update(youtubeHolds).set({ state: "gave_up", retryAt: "", updatedAt: nowIso() }).where(eq(youtubeHolds.id, next.id));
    return { looked, sentAgain: 0, gaveUp: 1 };
  }
  try {
    await publishVideo({ ...pay, platforms: ["youtube"], scheduledDate: undefined, addToQueue: false, externalId: `hp-${next.hostPostId}` });
    await db.update(youtubeHolds).set({ state: "retried", attempts: next.attempts + 1, updatedAt: nowIso() }).where(eq(youtubeHolds.id, next.id));
    console.log(`YouTube hold: sent hp-${next.hostPostId} again (try ${next.attempts + 1})`);
    return { looked, sentAgain: 1, gaveUp: 0 };
  } catch (err) {
    const tries = next.attempts + 1;
    console.warn(`YouTube hold hp-${next.hostPostId}:`, (err as Error).message);
    await db.update(youtubeHolds).set(tries >= MAX_YT_TRIES ? { state: "gave_up", retryAt: "", attempts: tries, updatedAt: nowIso() } : { retryAt: new Date(now + 30 * 60_000).toISOString(), attempts: tries, updatedAt: nowIso() }).where(eq(youtubeHolds.id, next.id));
    return { looked, sentAgain: 0, gaveUp: tries >= MAX_YT_TRIES ? 1 : 0 };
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
