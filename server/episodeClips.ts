// "Post associated clips?" (Andrew, 22 Dec 2026, in the Social chat: clips go as the creator schedules them; the episode's publish box
// asks). Podcasting owns the checkbox and the saved flag (PodcastHosting.tsx / hosting.ts); this file is the whole seam:
//
//   episodeClipPlan(episodeId)        what the checkbox shows: how many clips would go, which accounts ("Posts to Instagram, TikTok ·
//                                     Change"), or why it can't ({disabled:"connect"|"none"|"over"}).
//   postEpisodeClips(episodeId, o?)   never throws; call it when the episode actually goes out (a scheduled one, at go-live), only if they ticked it.
//                                     Idempotent: a clip already queued or posted is never queued again.
//   runEpisodeClips()                 the 5-minute job: ONE waiting clip a run, on their posting queue ("next open slot"), so clips are
//                                     spread, never sent all at once; a clip whose render isn't ready waits (it is not skipped).
//
// Unticked = none of this runs: the clips stay in Pōstify / Social to schedule or post now, as before.
import { and, asc, eq, lt } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { episodeClipPosts, hostedEpisodes, hostedShows, type ClipRow } from "../shared/schema.js";
import { publishVideo, publishContext, isUploadPostConfigured, postHistory } from "./uploadPost.js";
import { dropFacebookIfOff } from "./facebookOff.js";
import { socialTrial } from "./socialTrial.js";
import { saveYoutubeHold } from "./postReconcile.js";
import { slackNote } from "./slack.js";
import { clipCover } from "./clipPictures.js";
import { NO_AUTO_YOUTUBE } from "../shared/youtubeHold.js";

const nowIso = () => new Date().toISOString();
/** A clip whose render never finishes stops waiting after this long. */
const WAIT_DAYS = 14;
const MAX_TRIES = 3;
/** A run that crashed while holding a clip: after this long the clip goes back to waiting. */
const STALE_MS = 15 * 60_000;

export interface ClipPlan {
  /** Clips of this episode not yet posted or queued. */
  clips: number;
  /** The accounts they would go to: the ones used on their last clip post. */
  platforms: string[];
  /** Why the checkbox is off, if it is: connect = no social accounts yet, none = no clips left to post, over = free posting is over. */
  disabled?: "connect" | "none" | "over";
}

async function episodeOwner(episodeId: number): Promise<{ email: string; recordingId: number; status: string } | null> {
  const [ep] = await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, episodeId)).limit(1);
  if (!ep) return null;
  const [show] = await db.select({ email: hostedShows.email }).from(hostedShows).where(eq(hostedShows.id, ep.showId)).limit(1);
  if (!show) return null;
  return { email: show.email.trim().toLowerCase(), recordingId: ep.recordingId ?? 0, status: ep.status };
}

/** The accounts they used on their last clip post (newest first), without ones that are off for them. */
async function lastPlatforms(email: string): Promise<string[]> {
  const rows = await storage.listHostPosts(email);
  const last = rows.filter((r) => r.kind === "clip").sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))[0];
  const list = (last?.platforms ?? "").split(",").map((p) => p.trim().toLowerCase()).filter(Boolean);
  return dropFacebookIfOff(email, list);
}

/** Clips of the episode that no post and no waiting row has yet. */
async function unpostedClips(email: string, recordingId: number, episodeId: number): Promise<ClipRow[]> {
  if (!recordingId) return [];
  const all = (await storage.listClips(recordingId)).filter((c) => c.email.trim().toLowerCase() === email && c.source !== "clean");
  const posted = new Set((await storage.listHostPosts(email)).filter((r) => r.kind === "clip").map((r) => r.refId));
  const queued = new Set((await db.select({ clipId: episodeClipPosts.clipId }).from(episodeClipPosts).where(eq(episodeClipPosts.episodeId, episodeId))).map((r) => r.clipId));
  return all.filter((c) => !posted.has(c.id) && !queued.has(c.id));
}

export async function episodeClipPlan(episodeId: number): Promise<ClipPlan> {
  const o = await episodeOwner(episodeId);
  if (!o) return { clips: 0, platforms: [], disabled: "none" };
  const clips = (await unpostedClips(o.email, o.recordingId, episodeId)).length;
  const profile = await storage.getProfileByEmail(o.email);
  const platforms = await lastPlatforms(o.email);
  if (!profile?.uploadPostUsername || platforms.length === 0) return { clips, platforms, disabled: "connect" };
  if ((await socialTrial(o.email)).over) return { clips, platforms, disabled: "over" };
  if (clips === 0) return { clips, platforms, disabled: "none" };
  return { clips, platforms };
}

/**
 * They ticked it and the episode went out: line up every clip not yet posted, then send the first right away.
 * `platforms` is what they saw under the checkbox (or changed it to); omitted = the accounts of their last clip post.
 */
export async function postEpisodeClips(episodeId: number, o: { platforms?: string[] } = {}): Promise<{ posted: number; skipped: number; queued: number; reason?: string }> {
  // Never throws: a failed clip post must not undo the episode's publish.
  try {
    const owner = await episodeOwner(episodeId);
    if (!owner) return { posted: 0, skipped: 0, queued: 0, reason: "no such episode" };
    if (owner.status !== "published") return { posted: 0, skipped: 0, queued: 0, reason: "not published" };
    const profile = await storage.getProfileByEmail(owner.email);
    if (!profile?.uploadPostUsername) return { posted: 0, skipped: 0, queued: 0, reason: "connect" };
    if ((await socialTrial(owner.email)).over) return { posted: 0, skipped: 0, queued: 0, reason: "over" };
    const platforms = await dropFacebookIfOff(owner.email, (o.platforms?.length ? o.platforms : await lastPlatforms(owner.email)).map((p) => p.trim().toLowerCase()).filter(Boolean));
    if (platforms.length === 0) return { posted: 0, skipped: 0, queued: 0, reason: "connect" };
    const clips = await unpostedClips(owner.email, owner.recordingId, episodeId);
    let queued = 0;
    for (const c of clips) {
      const r = await db.insert(episodeClipPosts).values({ episodeId, clipId: c.id, email: owner.email, platforms: platforms.join(","), state: "waiting", createdAt: nowIso(), updatedAt: nowIso() }).onConflictDoNothing().returning({ id: episodeClipPosts.id });
      queued += r.length;
    }
    // The first goes out now; the rest follow one per 5-minute run, so they are spread on the creator's queue.
    const first = await runEpisodeClips({ episodeId });
    return { posted: first.posted, skipped: clips.length - queued, queued };
  } catch (err) {
    console.warn(`Episode clips ${episodeId}:`, (err as Error).message);
    return { posted: 0, skipped: 0, queued: 0, reason: "error" };
  }
}

/** One waiting clip, on their posting queue. Returns "wait" when its render isn't ready (it stays waiting). */
async function postOne(row: { id: number; clipId: number; email: string; platforms: string; createdAt: string; attempts: number }): Promise<"posted" | "wait" | "skipped" | "failed"> {
  const set = (patch: Partial<typeof episodeClipPosts.$inferInsert>) => db.update(episodeClipPosts).set({ ...patch, updatedAt: nowIso() }).where(eq(episodeClipPosts.id, row.id));
  const clip = await storage.getClip(row.clipId);
  if (!clip) { await set({ state: "skipped", error: "The clip is gone." }); return "skipped"; }
  const videoUrl = clip.verticalUrl;
  if (!videoUrl) {
    if (Date.now() - Date.parse(row.createdAt) > WAIT_DAYS * 86400_000) { await set({ state: "skipped", error: "Its video never finished." }); return "skipped"; }
    return "wait";
  }
  const profile = await storage.getProfileByEmail(row.email);
  if (!profile?.uploadPostUsername) { await set({ state: "skipped", error: "No connected accounts." }); return "skipped"; }
  // Riccoh's rule: nothing of ours goes to his YouTube on its own.
  let platforms = (await dropFacebookIfOff(row.email, row.platforms.split(",").filter(Boolean)));
  if (NO_AUTO_YOUTUBE.has(profile.uploadPostUsername)) platforms = platforms.filter((p) => p !== "youtube");
  if (platforms.length === 0) { await set({ state: "skipped", error: "No accounts to post to." }); return "skipped"; }
  const title = clip.title, description = clip.caption ?? "";
  // The clip's own thumbnail, as when they post it themselves. None: the platform picks a frame, as before.
  const thumbnailUrl = await clipCover(clip, "vertical").catch(() => undefined);
  const post = await storage.addHostPost({ email: row.email, kind: "clip", refId: clip.id, shape: "vertical", title, description, platforms: platforms.join(","), scheduledAt: "", status: "sending", error: "", jobId: "", requestId: "", results: "", mediaKey: "", metrics: "", metricsAt: "" });
  // Written down BEFORE Upload-Post is asked, so a run that dies half-way leaves a trace of what it may have sent.
  await set({ hostPostId: post.id });
  try {
    const r = await publishContext.run({ email: row.email }, () => publishVideo({ username: profile.uploadPostUsername!, platforms, videoUrl, title, description: description || undefined, ...(thumbnailUrl ? { thumbnailUrl } : {}), addToQueue: true, externalId: `hp-${post.id}` }));
    const at = r.scheduledDate && Number.isFinite(Date.parse(r.scheduledDate)) ? new Date(r.scheduledDate).toISOString() : "";
    await storage.updateHostPost(post.id, { status: at ? "scheduled" : "sent", scheduledAt: at, jobId: r.jobId ?? "", requestId: r.requestId ?? `hp-${post.id}` });
    if (r.youtubeRetry) await saveYoutubeHold(post.id, r.youtubeRetry);
    await set({ state: "posted", hostPostId: post.id, error: "" });
    return "posted";
  } catch (err) {
    await storage.deleteHostPost(post.id).catch(() => undefined);
    const msg = (err as Error).message ?? "error";
    // Two more chances (the next runs) before it is marked failed.
    const tries = row.attempts + 1;
    await set({ state: tries >= MAX_TRIES ? "failed" : "waiting", attempts: tries, hostPostId: 0, error: msg.slice(0, 300) }); // its post row was deleted above
    console.warn(`Episode clip ${row.clipId} (try ${tries}):`, msg);
    return "failed";
  }
}

/**
 * A run that died holding a clip. If it never reached Upload-Post (no host post written down) the clip goes back to waiting. If it
 * did, it may already be posted, so it is never sent again on a guess: Upload-Post is asked about its post (hp-<id>); any history
 * means it went (posted), none means it is marked "review" for a person to look at.
 */
async function settleStale(): Promise<void> {
  const stale = await db.select().from(episodeClipPosts).where(and(eq(episodeClipPosts.state, "sending"), lt(episodeClipPosts.updatedAt, new Date(Date.now() - STALE_MS).toISOString()))).limit(10);
  for (const r of stale) {
    if (!r.hostPostId) { await db.update(episodeClipPosts).set({ state: "waiting", updatedAt: nowIso() }).where(and(eq(episodeClipPosts.id, r.id), eq(episodeClipPosts.state, "sending"))); continue; }
    const seen = await postHistory(`hp-${r.hostPostId}`).then((h) => h.history.length > 0).catch(() => null);
    if (seen === null) continue; // Upload-Post didn't answer: ask again next run
    await db.update(episodeClipPosts).set(seen ? { state: "posted", updatedAt: nowIso() } : { state: "review", error: "A run stopped while posting this; check Upload-Post before sending it again.", updatedAt: nowIso() }).where(and(eq(episodeClipPosts.id, r.id), eq(episodeClipPosts.state, "sending")));
    // A row in review must reach a person (PM, 22 Dec): one line to #mv-inbox, ids only (no names, no emails).
    if (!seen) await slackNote(`Episode clip needs a look: a run stopped while posting clip ${r.clipId} of episode ${r.episodeId} (post hp-${r.hostPostId}). It is NOT re-sent. Check Upload-Post for hp-${r.hostPostId}, then post or drop it from Social.`).catch(() => undefined);
  }
}

/** The 5-minute job: ONE waiting clip a run (oldest first), skipping ones whose render isn't ready yet. A run claims a clip in one statement first, so two runs that start together can never post the same clip. */
export async function runEpisodeClips(o: { episodeId?: number } = {}): Promise<{ posted: number }> {
  if (!isUploadPostConfigured()) return { posted: 0 };
  await settleStale();
  const rows = await db.select().from(episodeClipPosts).where(o.episodeId ? and(eq(episodeClipPosts.state, "waiting"), eq(episodeClipPosts.episodeId, o.episodeId)) : eq(episodeClipPosts.state, "waiting")).orderBy(asc(episodeClipPosts.id)).limit(20);
  for (const row of rows) {
    const [mine] = await db.update(episodeClipPosts).set({ state: "sending", updatedAt: nowIso() }).where(and(eq(episodeClipPosts.id, row.id), eq(episodeClipPosts.state, "waiting"))).returning({ id: episodeClipPosts.id });
    if (!mine) continue; // another run has it
    const out = await postOne(row);
    if (out === "wait") { await db.update(episodeClipPosts).set({ state: "waiting" }).where(eq(episodeClipPosts.id, row.id)); continue; } // not ready: try the next clip
    return { posted: out === "posted" ? 1 : 0 };
  }
  return { posted: 0 };
}
