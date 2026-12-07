/**
 * Podcast analytics → YouTube (Andrew via PM, 2 Dec: "are we not able to pull more YT stats?" … "Yes, add them").
 *
 * The channel: subscribers and views in the last 30 days, from Upload-Post (the account they connected on the Social
 * screen). Their episodes on YouTube, newest first, each with views, likes and comments: only episodes whose video we
 * know from our own posts (sent from Podcast, or from the Library), never matched by title. Each post's numbers are kept
 * on host_posts.metrics and asked again after 6 hours, a few per load, the same rule as the Posts page.
 *
 * With YOUTUBE_API_KEY set (YouTube Data API v3, public data only), the channel also gets lifetime views and its video
 * count, kept for a day. Without it those two are null. Watch time and audience need the creator's own Google sign-in,
 * so they aren't here.
 */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { hostedEpisodes, hostedShows, hostPosts, type HostPostRow, type PostMetrics, type PostResult } from "../shared/schema.js";
import { isUploadPostConfigured, postAnalytics, postHistory, rawAnalytics, totalImpressions } from "./uploadPost.js";

const SIX_HOURS = 6 * 3600_000;
const DAY = 24 * 3600_000;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
const json = <T>(s: string, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export type YouTubeEpisode = { episodeId: number; title: string; publishedAt: string; url: string; views: number | null; likes: number | null; comments: number | null; asOf: string };
export type YouTubeTab = {
  connected: boolean;
  channel: { subscribers: number | null; views30d: number | null; asOf: string; stale: boolean; totalViews: number | null; videoCount: number | null } | null;
  episodes: YouTubeEpisode[];
};

/** The video's link from what the post keeps (results), or "". */
const keptUrl = (p: HostPostRow) => json<PostResult[]>(p.results, []).find((r) => r.platform === "youtube" && r.ok && /^https:\/\//.test(r.url))?.url ?? "";
const videoId = (url: string) => url.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/)?.[1] ?? "";

/** Asks Upload-Post for one post's numbers (and its link, if we didn't have it) and keeps them. Never throws. */
async function refreshPost(p: HostPostRow): Promise<void> {
  try {
    let rid = p.requestId;
    // A post from Podcast keeps hp-<id> until its real request id is found (the episode-day email does the same).
    if (!rid || rid.startsWith("hp-")) {
      const { history } = await postHistory(`hp-${p.id}`);
      rid = history.find((h) => h.request_id)?.request_id ?? "";
      if (!rid) return;
      await storage.updateHostPost(p.id, { requestId: rid });
      p.requestId = rid;
    }
    const a = await postAnalytics(rid);
    const m: PostMetrics = {};
    let url = "";
    for (const [pl, v] of Object.entries(a.platforms ?? {})) {
      const pm = v.post_metrics ?? {};
      m[pl] = { views: pm.views ?? pm.impressions ?? pm.plays, likes: pm.likes ?? pm.favorites, comments: pm.comments, shares: pm.shares ?? pm.reposts, saves: pm.saves, reach: pm.reach, ...(v.post_metrics_error ? { error: v.post_metrics_error.slice(0, 200) } : {}) };
      if (pl === "youtube" && v.success && v.post_url && /^https:\/\//.test(v.post_url)) url = v.post_url;
    }
    const patch: Partial<HostPostRow> = { metrics: JSON.stringify(m), metricsAt: new Date().toISOString() };
    // The link, when the post didn't keep one yet (it's only written when the owner opens Posts). Never one we marked
    // removed: Upload-Post can still report a deleted video's old link.
    const removed = json<PostResult[]>(p.results, []).some((r) => r.platform === "youtube" && r.removed);
    if (url && !keptUrl(p) && !removed) patch.results = JSON.stringify([...json<PostResult[]>(p.results, []).filter((r) => r.platform !== "youtube"), { platform: "youtube", ok: true, url, error: "", at: patch.metricsAt! }]);
    await storage.updateHostPost(p.id, patch);
    Object.assign(p, patch);
  } catch (err) {
    console.warn(`YouTube numbers for post ${p.id}:`, (err as Error).message);
  }
}

/** Lifetime views and video count, public data, only with YOUTUBE_API_KEY. Kept a day per channel (in memory per instance). */
const channelCache = new Map<string, { at: number; totalViews: number | null; videoCount: number | null }>();
async function lifetime(anyVideoId: string): Promise<{ totalViews: number | null; videoCount: number | null }> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key || !anyVideoId) return { totalViews: null, videoCount: null };
  try {
    const g = async (path: string) => {
      const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`YouTube Data API ${r.status}`);
      return r.json() as Promise<{ items?: Array<{ snippet?: { channelId?: string }; statistics?: { viewCount?: string; videoCount?: string } }> }>;
    };
    const channelId = (await g(`videos?part=snippet&id=${anyVideoId}`)).items?.[0]?.snippet?.channelId ?? "";
    if (!channelId) return { totalViews: null, videoCount: null };
    const hit = channelCache.get(channelId);
    if (hit && Date.now() - hit.at < DAY) return hit;
    const st = (await g(`channels?part=statistics&id=${channelId}`)).items?.[0]?.statistics;
    const out = { at: Date.now(), totalViews: st?.viewCount ? Number(st.viewCount) : null, videoCount: st?.videoCount ? Number(st.videoCount) : null };
    channelCache.set(channelId, out);
    return out;
  } catch (err) {
    console.warn("YouTube lifetime numbers:", (err as Error).message);
    return { totalViews: null, videoCount: null };
  }
}

export async function youtubeTab(email: string): Promise<YouTubeTab> {
  const profile = await storage.getProfileByEmail(email).catch(() => undefined);
  const u = profile?.uploadPostUsername ?? "";
  const connected = !!u && isUploadPostConfigured() && /youtube/i.test(profile?.socialAccounts ?? "");

  // Their episodes that went to YouTube from here, and the post behind each (ours, or the Library's for its recording).
  const shows = await db.select({ id: hostedShows.id }).from(hostedShows).where(and(sql`lower(${hostedShows.email}) = ${email.trim().toLowerCase()}`, eq(hostedShows.archivedAt, "")));
  const eps = shows.length ? await db.select().from(hostedEpisodes).where(and(inArray(hostedEpisodes.showId, shows.map((s) => s.id)), ne(hostedEpisodes.youtube, ""))) : [];
  const own = eps.map((e) => ({ e, y: json<{ state?: string; post?: number; via?: string }>(e.youtube, {}) })).filter(({ y }) => y.state === "sent" || y.state === "done");
  const postIds = own.map(({ y }) => y.post).filter((n): n is number => !!n);
  const recIds = own.filter(({ y }) => !y.post && y.via === "library").map(({ e }) => e.recordingId).filter((n): n is number => !!n);
  const posts = [
    ...(postIds.length ? await db.select().from(hostPosts).where(inArray(hostPosts.id, postIds)) : []),
    ...(recIds.length ? await db.select().from(hostPosts).where(and(eq(hostPosts.kind, "recording"), inArray(hostPosts.refId, recIds), sql`${hostPosts.platforms} like '%youtube%'`, eq(hostPosts.status, "sent"))) : []),
  ];
  const postOf = (e: typeof eps[number], y: { post?: number }) => (y.post ? posts.find((p) => p.id === y.post) : posts.filter((p) => p.kind === "recording" && p.refId === e.recordingId).sort((a, b) => b.id - a.id)[0]);

  // Fresh enough numbers: at most 6 asked per load, oldest first; page views never fan out further.
  const now = Date.now();
  const stale = posts.filter((p) => p.status === "sent" && !json<PostResult[]>(p.results, []).some((r) => r.platform === "youtube" && r.removed) && (!p.metricsAt || now - Date.parse(p.metricsAt) > SIX_HOURS))
    .sort((a, b) => (a.metricsAt || "").localeCompare(b.metricsAt || "")).slice(0, 6);
  if (isUploadPostConfigured()) await Promise.all(stale.map(refreshPost));

  const episodes: YouTubeEpisode[] = [];
  for (const { e, y } of own) {
    const p = postOf(e, y);
    const url = p ? keptUrl(p) : "";
    if (!p || !url) continue; // matched only by a link we keep
    const m = json<PostMetrics>(p.metrics, {}).youtube ?? {};
    episodes.push({ episodeId: e.id, title: e.title, publishedAt: e.publishedAt, url, views: num(m.views), likes: num(m.likes), comments: num(m.comments), asOf: p.metricsAt });
  }
  episodes.sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""));

  if (!connected) return { connected, channel: null, episodes };
  const [a, t, life] = await Promise.all([
    rawAnalytics(u, ["youtube"]).catch(() => ({} as Record<string, unknown>)),
    totalImpressions(u, { start: ymd(now - 30 * DAY), end: ymd(now) }).catch(() => ({} as Record<string, unknown>)),
    lifetime(videoId(episodes[0]?.url ?? "")),
  ]);
  const yt = (a.youtube ?? {}) as { followers?: number; impressions?: number; stale?: boolean };
  const tv = t as { views_by_platform?: Record<string, number>; views_as_of_by_platform?: Record<string, string> };
  return {
    connected,
    channel: {
      subscribers: num(yt.followers),
      // Upload-Post's YouTube "Video Views": a 30-day total from the latest daily snapshot.
      views30d: num(tv.views_by_platform?.youtube) ?? num(yt.impressions),
      asOf: tv.views_as_of_by_platform?.youtube ?? "",
      stale: !!yt.stale,
      totalViews: life.totalViews,
      videoCount: life.videoCount,
    },
    episodes,
  };
}
