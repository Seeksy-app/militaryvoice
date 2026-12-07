import { and, eq, inArray } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { hostedEpisodes, hostedFeedHits, hostedShows, hostPosts, type PostResult } from "../shared/schema.js";

/**
 * The episode-day email (27 Nov 2026, first for Frank's Bounce Back): the morning an episode goes out, its links and its
 * clips, from MilitaryVoices.ai <hello@> as the team (outbox sender "riccoh" = default from, Riccoh blind-copied).
 * Queued in the outbox with kind "episode-day:<episodeId>" and filled in at send time, so every link is a real one.
 * If any link isn't live yet (the episode, Apple or Spotify not showing it, no clips), it is held,
 * never sent with a gap: the outbox tries again every 5 minutes until 11:45 am ET, then marks it "held" with the
 * reason and Slacks the team (#mv-inbox). YouTube (Andrew, 29 Nov): an episode set to post there (ticked, sent or
 * failed) holds the email until its video link is live, like Apple and Spotify; one never set to post there just leaves
 * the YouTube line out.
 */
export const EPISODE_DAY_KIND = "episode-day:";
const ORIGIN = (process.env.PUBLIC_ORIGIN || "https://www.militaryvoices.ai").replace(/\/+$/, "");

/**
 * When a link isn't live yet at send time (PM, 27 Nov): try again in 5 minutes, and send the moment everything resolves,
 * but only until 11:45 am ET, because the email says "is live this morning". Returns the next try (ISO), or null when
 * it's past 11:45 am ET and the email should be held for a person.
 */
export const EPISODE_DAY_LAST_TRY_ET = 11 * 60 + 45;
export function episodeDayRetryAt(nowIso: string): string | null {
  const t = new Date(nowIso);
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(t);
  const n = (k: string) => Number(p.find((x) => x.type === k)?.value ?? "0");
  if (n("hour") * 60 + n("minute") >= EPISODE_DAY_LAST_TRY_ET) return null;
  return new Date(t.getTime() + 5 * 60_000).toISOString();
}

type Built = { ok: true; subject: string; text: string; html: string } | { ok: false; why: string };

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.round(s % 60))).padStart(2, "0")}`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The show's page on an app, when that app has read the feed since the episode went out (so the episode is there). */
async function appLink(show: typeof hostedShows.$inferSelect, key: "apple" | "spotify", appName: string, publishedAt: string): Promise<{ url: string; why: string }> {
  let dirs: Record<string, { state?: string; url?: string }> = {};
  try { dirs = JSON.parse(show.directories || "{}"); } catch { /* none */ }
  const url = (dirs[key]?.url || (key === "apple" ? show.appleUrl : show.spotifyUrl) || "").trim();
  if (!/^https:\/\//.test(url)) return { url: "", why: `no ${appName} link for the show yet` };
  const [hit] = await db.select().from(hostedFeedHits).where(and(eq(hostedFeedHits.showId, show.id), eq(hostedFeedHits.app, appName))).limit(1);
  if (!hit?.seenUntil || hit.seenUntil < publishedAt) return { url: "", why: `${appName} hasn't picked up the episode from our feed yet` };
  return { url, why: "" };
}

/** The episode's YouTube video, from the post that sent it. `why` is set when the episode was meant to go to YouTube and
 *  the link isn't there yet (so the email waits); an episode never set to post there comes back with neither. */
async function youtubeLink(e: typeof hostedEpisodes.$inferSelect): Promise<{ url: string; why: string }> {
  let y: { state?: string; post?: number } = {};
  try { y = JSON.parse(e.youtube || "{}"); } catch { /* not posted */ }
  const url = await youtubeUrl(e, y);
  if (url) return { url, why: "" };
  if (y.state === "failed") return { url: "", why: "the YouTube post failed" };
  if (e.youtubeWanted || y.state === "sent") return { url: "", why: "the YouTube video isn't up yet" };
  return { url: "", why: "" };
}

/** The episode's YouTube video link ("" until there is one). ask=false reads only what's kept, never Upload-Post
 *  (page loads; the hosting list refreshes a missing one in the background). */
export async function youtubeUrl(e: typeof hostedEpisodes.$inferSelect, y: { state?: string; post?: number }, ask = true): Promise<string> {
  const ids = y.post ? [y.post] : [];
  const posts = ids.length ? await db.select().from(hostPosts).where(inArray(hostPosts.id, ids)) : [];
  if (!posts.length && e.recordingId) posts.push(...await db.select().from(hostPosts).where(and(eq(hostPosts.kind, "recording"), eq(hostPosts.refId, e.recordingId))));
  for (const p of posts) {
    let rs: PostResult[] = [];
    try { rs = JSON.parse(p.results || "[]"); } catch { /* none */ }
    const yt = rs.find((r) => r.platform === "youtube" && r.ok && /^https:\/\//.test(r.url));
    if (yt) return yt.url;
  }
  if (!ask) return "";
  // A post's live link is otherwise only read from Upload-Post when its owner opens their Posts page (2 Dec: Frank's
  // #57 was up on YouTube but the email held). Ask Upload-Post here too and keep what it says, the same as that page does.
  for (const p of posts) {
    if (!p.requestId || p.status !== "sent" || !p.platforms.includes("youtube")) continue;
    // Taken down from YouTube by us: its old link isn't read back.
    try { if ((JSON.parse(p.results || "[]") as PostResult[]).some((r) => r.platform === "youtube" && r.removed)) continue; } catch { /* none kept */ }
    try {
      const { history } = await (await import("./uploadPost.js")).postHistory(`hp-${p.id}`);
      if (!history.length) continue;
      const results: PostResult[] = history.map((h) => ({ platform: h.platform, ok: !!h.success, url: h.success && h.post_url && /^https?:/.test(h.post_url) ? h.post_url : "", error: h.error_message ?? "", at: h.upload_timestamp, inbox: h.fallback_to_inbox || undefined }));
      const failed = results.every((x) => !x.ok);
      const rid = history.find((h) => h.request_id)?.request_id ?? "";
      await storage.updateHostPost(p.id, { results: JSON.stringify(results), status: failed ? "failed" : "sent", error: failed ? results[0]?.error ?? "" : "", ...(rid && p.requestId.startsWith("hp-") ? { requestId: rid } : {}) });
      const yt = results.find((r) => r.platform === "youtube" && r.ok && /^https:\/\//.test(r.url));
      if (yt) return yt.url;
    } catch (err) {
      console.warn(`Episode-day email, post history for hp-${p.id}:`, (err as Error).message);
    }
  }
  return "";
}

/** The episode's clips. An episode made from a clean copy (egressId "CLEAN_<original>") has its clips on the original
 *  recording, where Pōstify cut them (29 Nov: Frank's three episodes), so those count too. */
async function clipsOf(recordingId: number | null) {
  if (!recordingId) return [];
  const own = await storage.listClips(recordingId);
  if (own.length) return own;
  const rec = await storage.getRecording(recordingId);
  const original = Number(/^CLEAN_(\d+)$/.exec(rec?.egressId ?? "")?.[1] ?? 0);
  return original ? storage.listClips(original) : [];
}

export async function episodeDayMail(episodeId: number, nowIso = new Date().toISOString()): Promise<Built> {
  const [e] = await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, episodeId)).limit(1);
  if (!e) return { ok: false, why: "the episode is gone" };
  if (e.status !== "published" || !e.publishedAt || e.publishedAt > nowIso) return { ok: false, why: "the episode isn't live yet" };
  const [show] = await db.select().from(hostedShows).where(eq(hostedShows.id, e.showId)).limit(1);
  if (!show) return { ok: false, why: "the show is gone" };
  const missing: string[] = [];
  const apple = await appLink(show, "apple", "Apple Podcasts", e.publishedAt);
  const spotify = await appLink(show, "spotify", "Spotify", e.publishedAt);
  if (apple.why) missing.push(apple.why);
  if (spotify.why) missing.push(spotify.why);
  const yt = await youtubeLink(e);
  if (yt.why) missing.push(yt.why);
  const youtube = yt.url;
  const clips = (await clipsOf(e.recordingId)).filter((c) => /^https:\/\//.test(c.verticalUrl || c.url));
  if (!clips.length) missing.push("no clips ready for the episode yet");
  if (missing.length) return { ok: false, why: missing.join("; ") };

  const profile = await storage.getProfileByEmail(show.email.trim().toLowerCase()).catch(() => undefined);
  const first = (profile?.hostName || "").trim().split(/\s+/)[0] || "there";
  const mv = `${ORIGIN}/podcast/${show.slug}`;
  const num = e.episodeNumber != null ? `Episode ${e.episodeNumber}, ` : "";
  const subject = `Your new episode is live: ${e.title}`;
  const lines = clips.map((c) => ({ title: (c.editTitle || c.title || "Clip").trim(), len: mmss(Math.max(0, c.endSec - c.startSec)), url: c.verticalUrl || c.url }));
  const text = [
    `Hi ${first},`,
    "",
    `${num}"${e.title}", is live this morning. Here is everything you need to share it.`,
    "",
    "Listen and share",
    `- Your show page: ${mv}`,
    `- Apple Podcasts: ${apple.url}`,
    `- Spotify: ${spotify.url}`,
    ...(youtube ? [`- YouTube: ${youtube}`] : []),
    "",
    "Your clips and creatives",
    ...lines.map((l) => `- ${l.title} (${l.len}): ${l.url}`),
    "",
    "Each link downloads the file, ready to post. The same clips are waiting for you in Pōstify, in your account, to review and publish to your channels whenever you like: https://www.militaryvoices.ai/host/dashboard/postify. If you'd rather we post them for you, just reply and we'll take care of it.",
    "",
    "Reply to this email if you'd like anything changed.",
    "",
    "The MilitaryVoices.ai team",
  ].join("\n");
  // Plain, as text: the html part is the same words with the links clickable, nothing more.
  const link = (u: string) => `<a href="${esc(u)}">${esc(u)}</a>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111">`
    + `<p>Hi ${esc(first)},</p><p>${esc(`${num}"${e.title}", is live this morning. Here is everything you need to share it.`)}</p>`
    + `<p>Listen and share<br>- Your show page: ${link(mv)}<br>- Apple Podcasts: ${link(apple.url)}<br>- Spotify: ${link(spotify.url)}${youtube ? `<br>- YouTube: ${link(youtube)}` : ""}</p>`
    + `<p>Your clips and creatives<br>${lines.map((l) => `- ${esc(l.title)} (${l.len}): ${link(l.url)}`).join("<br>")}</p>`
    + `<p>Each link downloads the file, ready to post. The same clips are waiting for you in Pōstify, in your account, to review and publish to your channels whenever you like: ${link("https://www.militaryvoices.ai/host/dashboard/postify")}. If you'd rather we post them for you, just reply and we'll take care of it.</p>`
    + `<p>Reply to this email if you'd like anything changed.</p><p>The MilitaryVoices.ai team</p></div>`;
  return { ok: true, subject, text, html };
}
