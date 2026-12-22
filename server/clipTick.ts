// "Post associated clips?" in an episode's publish box (Andrew in Social's chat, 22 Dec 2026).
// Ticked: when the episode is actually out (now, or when its scheduled time comes), its clips go on the creator's own
// posting queue. Unticked: nothing posts. The tick is kept as the episode's id in one setting (no new column), and is
// taken out of it the moment it has been acted on, so a clip is never posted twice from here. The posting itself is
// postEpisodeClips (server/episodeClips.ts), which also skips any clip already posted.
import { eq } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { hostedEpisodes } from "../shared/schema.js";
import { postEpisodeClips } from "./episodeClips.js";

const KEY = "post-clips-pending";
type Pending = { ids: number[]; platforms: Record<string, string[]> };

const read = async (): Promise<Pending> => {
  try {
    const v = JSON.parse((await storage.getSetting(KEY)) || "{}") as { ids?: unknown; platforms?: unknown };
    const ids = Array.isArray(v.ids) ? v.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
    const platforms = v.platforms && typeof v.platforms === "object" ? (v.platforms as Record<string, string[]>) : {};
    return { ids, platforms };
  } catch { return { ids: [], platforms: {} }; }
};
const write = (p: Pending) => {
  const ids = Array.from(new Set(p.ids)).slice(-500);
  const platforms: Record<string, string[]> = {};
  for (const id of ids) if (p.platforms[String(id)]?.length) platforms[String(id)] = p.platforms[String(id)];
  return storage.setSetting(KEY, JSON.stringify({ ids, platforms }));
};

/** The tick for one episode: on or off, and the accounts they chose under it (none chosen = their usual ones). */
export async function setClipTick(episodeId: number, on: boolean, platforms?: string[]): Promise<void> {
  const cur = await read();
  const has = cur.ids.includes(episodeId);
  const chosen = platforms?.length ? platforms : undefined;
  if (on === has && !chosen) return;
  const next: Pending = { ids: on ? [...cur.ids.filter((x) => x !== episodeId), episodeId] : cur.ids.filter((x) => x !== episodeId), platforms: { ...cur.platforms } };
  if (on && chosen) next.platforms[String(episodeId)] = chosen; else delete next.platforms[String(episodeId)];
  await write(next);
}

export const clipTickOn = async (episodeId: number): Promise<boolean> => (await read()).ids.includes(episodeId);
export const clipTickIds = async (): Promise<number[]> => (await read()).ids;

/**
 * If the episode has the tick and is out, take the tick off first (so nothing can post twice from here) and post its clips.
 * Never throws: a clip that can't be posted must never undo or hold up a publish.
 */
export async function postClipsIfDue(episodeId: number): Promise<{ posted: number; skipped: number; queued: number; reason?: string } | null> {
  try {
    if (!(await clipTickOn(episodeId))) return null;
    const [e] = await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, episodeId)).limit(1);
    if (!e) { await setClipTick(episodeId, false); return null; }
    // Back to a draft: the tick is dropped (they tick again if they publish again).
    if (e.status !== "published") { await setClipTick(episodeId, false); return null; }
    const out = !!e.publishedAt && Date.parse(e.publishedAt) <= Date.now() && !!(e.audioKey || e.audioUrl);
    if (!out) return null;
    const chosen = (await read()).platforms[String(episodeId)];
    await setClipTick(episodeId, false);
    return await postEpisodeClips(episodeId, chosen?.length ? { platforms: chosen } : {});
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
