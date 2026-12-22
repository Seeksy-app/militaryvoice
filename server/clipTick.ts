// "Post associated clips?" in an episode's publish box (Andrew in Social's chat, 22 Dec 2026).
// Ticked: when the episode is actually out (now, or when its scheduled time comes), its clips go on the creator's own
// posting queue. Unticked: nothing posts. The tick is kept as the episode's id in one setting (no new column), and is
// taken out of it the moment it has been acted on, so a clip is never posted twice from here. The posting itself is
// postEpisodeClips (server/episodeClips.ts), which also skips any clip already posted.
import { and, eq, inArray } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { clips, hostPosts, hostedEpisodes } from "../shared/schema.js";
import { postEpisodeClips } from "./episodeClips.js";

const KEY = "post-clips-pending";

const read = async (): Promise<number[]> => {
  try {
    const v = JSON.parse((await storage.getSetting(KEY)) || "{}") as { ids?: unknown };
    return Array.isArray(v.ids) ? v.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch { return []; }
};
const write = (ids: number[]) => storage.setSetting(KEY, JSON.stringify({ ids: Array.from(new Set(ids)).slice(-500) }));

/** The tick for one episode: on or off. */
export async function setClipTick(episodeId: number, on: boolean): Promise<void> {
  const ids = await read();
  if (on === ids.includes(episodeId)) return;
  await write(on ? [...ids, episodeId] : ids.filter((x) => x !== episodeId));
}

export const clipTickOn = async (episodeId: number): Promise<boolean> => (await read()).includes(episodeId);
export const clipTickIds = read;

/** How many clips of each recording are not posted yet (a recording with none is left out). */
export async function unpostedClips(recordingIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const ids = Array.from(new Set(recordingIds.filter((n) => n > 0)));
  if (!ids.length) return out;
  const rows = await db.select({ id: clips.id, recordingId: clips.recordingId }).from(clips).where(inArray(clips.recordingId, ids)).catch(() => []);
  if (!rows.length) return out;
  const posted = new Set((await db.select({ ref: hostPosts.refId }).from(hostPosts)
    .where(and(eq(hostPosts.kind, "clip"), inArray(hostPosts.refId, rows.map((r) => r.id)))).catch(() => [])).map((r) => r.ref));
  for (const r of rows) if (!posted.has(r.id)) out.set(r.recordingId, (out.get(r.recordingId) ?? 0) + 1);
  return out;
}

/**
 * If the episode has the tick and is out, take the tick off first (so nothing can post twice from here) and post its clips.
 * Never throws: a clip that can't be posted must never undo or hold up a publish.
 */
export async function postClipsIfDue(episodeId: number): Promise<{ posted: number; skipped: number; reason?: string } | null> {
  try {
    if (!(await clipTickOn(episodeId))) return null;
    const [e] = await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, episodeId)).limit(1);
    if (!e) { await setClipTick(episodeId, false); return null; }
    // Back to a draft: the tick is dropped (they tick again if they publish again).
    if (e.status !== "published") { await setClipTick(episodeId, false); return null; }
    const out = !!e.publishedAt && Date.parse(e.publishedAt) <= Date.now() && !!(e.audioKey || e.audioUrl);
    if (!out) return null;
    await setClipTick(episodeId, false);
    return await postEpisodeClips(episodeId);
  } catch (err) {
    console.error(`Post associated clips for episode ${episodeId}: ${(err as Error).message}`);
    return null;
  }
}

/** The 15-minute cron: every ticked episode whose time has come. */
export async function sweepClipPosts(): Promise<number> {
  let n = 0;
  for (const id of (await clipTickIds()).slice(0, 25)) { const r = await postClipsIfDue(id); if (r) n += r.posted; }
  return n;
}
