// The step 1 tools: reads only, every one scoped to the signed-in creator's own email. Each answer is picked field
// by field, so a new column on a table never reaches Claude or ChatGPT by accident. Never returned: stream keys and
// ingest links, invite and join links, storage keys and signed media links, Upload-Post ids, stats API credentials,
// payment details, guests' email addresses, phone numbers, LinkedIn or form answers (Andrew, 28 Nov), other accounts.
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, storage } from "../storage.js";
import { events, hostedEpisodes, showTranscripts } from "../../shared/schema.js";
import { ownerShows } from "../hostShows.js";
import { hostedAsStats, connectedStats, listHostEpisodes } from "../hosting.js";
import { passages } from "../askShow.js";
import { boothBookings } from "../guestInvites.js";
import { orgIdsOf } from "../orgs.js";
import { shortHostSession } from "../session.js";
import { rows } from "./store.js";

export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (email: string, args: Record<string, unknown>, ctx: { origin: string }) => Promise<unknown>;
};
export class ToolError extends Error {}

const DAY = 86_400_000;
const int = (v: unknown, def: number, min: number, max: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const day = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const json = <T>(s: unknown, fallback: T): T => { try { return typeof s === "string" && s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; } };
const obj = (props: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties: props, ...(required.length ? { required } : {}), additionalProperties: false });

/** Published with a date ahead = scheduled; that's how the Podcast screen reads it too. */
const epStatus = (status: unknown, at: unknown) => (status === "published" ? (Date.parse(String(at)) > Date.now() ? "scheduled" : "published") : "draft");

async function myEpisodes(email: string) {
  return (await listHostEpisodes(email)).map((e) => ({
    id: Number(e.id), showId: Number(e.showId), show: String(e.show ?? ""), title: String(e.title ?? ""),
    status: epStatus(e.status, e.publishedAt), publishedAt: String(e.publishedAt ?? ""), durationSec: Number(e.durationSec) || 0, kind: String(e.kind ?? ""),
  }));
}
async function ownEpisode(email: string, id: number) {
  const ep = (await myEpisodes(email)).find((e) => e.id === id);
  if (!ep) throw new ToolError("That episode isn't one of yours. Use the episodes tool to see your episode ids.");
  return ep;
}
const mmss = (s: number) => { const t = Math.max(0, Math.floor(s)); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const x = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };

export const TOOLS: Tool[] = [
  {
    name: "my_shows",
    title: "My shows",
    description: "The creator's podcasts on MilitaryVoices (id, title, slug). Start here to get show ids.",
    inputSchema: obj({}),
    run: async (email) => ({ shows: (await ownerShows(email)).map((s) => ({ id: s.id, title: s.title, slug: s.slug })) }),
  },
  {
    name: "episodes",
    title: "Episodes",
    description: "The creator's episodes, newest first: id, show, title, status (published, scheduled or draft), publish date, length. Filter by show or status.",
    inputSchema: obj({
      show_id: { type: "integer", description: "Only this show (from my_shows)." },
      status: { type: "string", enum: ["published", "scheduled", "draft"] },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
    }),
    run: async (email, a) => {
      let list = await myEpisodes(email);
      if (a.show_id != null) list = list.filter((e) => e.showId === Number(a.show_id));
      if (typeof a.status === "string") list = list.filter((e) => e.status === a.status);
      return { total: list.length, episodes: list.slice(0, int(a.limit, 25, 1, 100)) };
    },
  },
  {
    name: "transcript",
    title: "Episode transcript",
    description: "One episode's transcript with timestamps. Long ones come in parts: pass from_sec to continue where the last part ended.",
    inputSchema: obj({ episode_id: { type: "integer" }, from_sec: { type: "number", minimum: 0, default: 0 } }, ["episode_id"]),
    run: async (email, a) => {
      const ep = await ownEpisode(email, int(a.episode_id, 0, 0, 2 ** 31));
      const [t] = await db.select({ status: showTranscripts.status, lines: showTranscripts.lines }).from(showTranscripts)
        .where(and(eq(showTranscripts.email, email), eq(showTranscripts.episodeKey, `hosted:${ep.id}`)));
      if (!t || t.status !== "done") return { episode: ep.title, status: t?.status ?? "none", note: "There's no transcript for this episode yet." };
      const lines = json<[number, number, string, string][]>(t.lines, []);
      const from = Number(a.from_sec) || 0;
      const out: string[] = [];
      let size = 0;
      let next: number | null = null;
      for (const [start, , speaker, words] of lines) {
        if (start < from) continue;
        const line = `[${mmss(start)}]${speaker ? ` ${speaker}:` : ""} ${words}`;
        if (size + line.length > 40_000) { next = start; break; }
        out.push(line);
        size += line.length + 1;
      }
      return { episode: ep.title, show: ep.show, transcript: out.join("\n"), ...(next != null ? { continue_from_sec: next } : {}) };
    },
  },
  {
    name: "search_transcripts",
    title: "Search transcripts",
    description: "Find where something was said across the creator's transcribed episodes (or one episode): passages with episode title and time.",
    inputSchema: obj({ query: { type: "string", minLength: 2, maxLength: 300 }, episode_id: { type: "integer", description: "Only this episode." } }, ["query"]),
    run: async (email, a) => {
      const q = text(a.query, 300);
      if (q.length < 2) throw new ToolError("Give a word or phrase to look for.");
      const title = a.episode_id != null ? (await ownEpisode(email, int(a.episode_id, 0, 0, 2 ** 31))).title : "";
      const hits = await passages(email, q, title);
      return { passages: hits.map((p) => ({ episode: p.title, at: mmss(p.start_sec), startSec: p.start_sec, publishedAt: p.published_at, text: p.text })) };
    },
  },
  {
    name: "download_stats",
    title: "Downloads and stats",
    description: "Downloads (or streams) per show: the total, the total for a date range (default the last 30 days), and per-episode counts. Only real listener downloads count.",
    inputSchema: obj({
      from: { type: "string", description: "YYYY-MM-DD. Default 30 days ago." },
      to: { type: "string", description: "YYYY-MM-DD. Default today." },
      episodes: { type: "integer", minimum: 0, maximum: 100, default: 20, description: "How many top episodes to list." },
    }),
    run: async (email, a) => {
      const to = day(a.to) || new Date().toISOString().slice(0, 10);
      const from = day(a.from) || new Date(Date.parse(`${to}T12:00:00Z`) - 29 * DAY).toISOString().slice(0, 10);
      if (from > to) throw new ToolError("from has to be on or before to.");
      // Stored numbers only: never the live refresh from another host, and never the saved API credentials.
      const ours = await hostedAsStats(email).catch(() => []);
      const theirs = (await connectedStats(email).catch(() => [])).map((r) => ({ source: r.source, showName: r.showName, status: r.status, fetchedAt: r.fetchedAt, data: json<Record<string, unknown>>(r.data, {}) }));
      const shows = [...ours.map((s) => ({ source: s.source, showName: s.showName, status: s.status, fetchedAt: s.fetchedAt, data: s.data as unknown as Record<string, unknown> })), ...theirs];
      const n = int(a.episodes, 20, 0, 100);
      return {
        from, to,
        shows: shows.map((s) => {
          const d = s.data as { total?: number; unit?: string; series?: { date: string; count: number }[]; episodes?: { title: string; published: string; count: number; days?: Record<string, number> }[] };
          const inRange = (d.series ?? []).filter((p) => p.date >= from && p.date <= to);
          return {
            show: s.showName, source: s.source, unit: d.unit ?? "downloads", allTime: d.total ?? null, inRange: inRange.length ? inRange.reduce((x, p) => x + (Number(p.count) || 0), 0) : null,
            byDay: inRange.length <= 120 ? inRange : undefined, updatedAt: s.fetchedAt,
            topEpisodes: (d.episodes ?? []).slice().sort((x, y) => (y.count || 0) - (x.count || 0)).slice(0, n).map((e) => ({
              title: e.title, published: e.published, count: e.count,
              inRange: e.days ? Object.entries(e.days).filter(([k]) => k >= from && k <= to).reduce((x, [, v]) => x + (Number(v) || 0), 0) : undefined,
            })),
          };
        }),
      };
    },
  },
  {
    name: "clips_and_posts",
    title: "Clips and posts",
    description: "The creator's clips (title, caption, times in the recording) and social posts (platforms, status, scheduled time, the numbers we last read).",
    inputSchema: obj({ which: { type: "string", enum: ["clips", "posts", "both"], default: "both" }, limit: { type: "integer", minimum: 1, maximum: 100, default: 25 } }),
    run: async (email, a) => {
      const which = a.which === "clips" || a.which === "posts" ? a.which : "both";
      const n = int(a.limit, 25, 1, 100);
      const out: Record<string, unknown> = {};
      if (which !== "posts") {
        const clips = await storage.listClipsByEmail(email);
        out.clips = clips.slice(0, n).map((c) => ({ id: c.id, title: c.title, caption: c.caption, show: c.subtitle, recordingId: c.recordingId, startSec: c.startSec, endSec: c.endSec, editStatus: c.editStatus }));
      }
      if (which !== "clips") {
        const posts = await storage.listHostPosts(email);
        out.posts = posts.slice(0, n).map((p) => ({
          id: p.id, kind: p.kind, title: p.title, description: p.description, platforms: String(p.platforms ?? "").split(",").map((x) => x.trim()).filter(Boolean),
          status: p.status, scheduledAt: p.scheduledAt || null, postedAt: p.status === "sent" ? p.createdAt : null, numbers: json<unknown>(p.metrics, null), numbersAt: p.metricsAt || null,
        }));
      }
      return out;
    },
  },
  {
    name: "calendar",
    title: "Calendar",
    description: "What's coming up between two dates (default the next 30 days): episodes due to publish, scheduled social posts, MilitaryVoices Radio bookings, and the creator's own events.",
    inputSchema: obj({ from: { type: "string", description: "YYYY-MM-DD. Default today." }, to: { type: "string", description: "YYYY-MM-DD. Default 30 days on." } }),
    run: async (email, a) => {
      const fromDay = day(a.from) || new Date().toISOString().slice(0, 10);
      const toDay = day(a.to) || new Date(Date.parse(`${fromDay}T12:00:00Z`) + 30 * DAY).toISOString().slice(0, 10);
      const from = Date.parse(`${fromDay}T00:00:00Z`), to = Date.parse(`${toDay}T23:59:59Z`);
      if (!(from <= to) || to - from > 366 * DAY) throw new ToolError("Pick a range of up to a year, from before to.");
      const items: { at: string; type: string; title: string; detail?: string }[] = [];
      const shows = await ownerShows(email);
      if (shows.length) {
        const eps = await db.select({ title: hostedEpisodes.title, showId: hostedEpisodes.showId, publishedAt: hostedEpisodes.publishedAt }).from(hostedEpisodes)
          .where(and(inArray(hostedEpisodes.showId, shows.map((s) => s.id)), eq(hostedEpisodes.status, "published"),
            sql`${hostedEpisodes.publishedAt} >= ${new Date(Math.max(from, Date.now())).toISOString()}`, sql`${hostedEpisodes.publishedAt} <= ${new Date(to).toISOString()}`))
          .limit(200);
        for (const e of eps) items.push({ at: e.publishedAt, type: "episode", title: e.title, detail: shows.find((s) => s.id === e.showId)?.title });
      }
      for (const p of await storage.listHostPosts(email)) {
        const t = Date.parse(p.scheduledAt || "");
        if (p.status === "scheduled" && t >= from && t <= to) items.push({ at: new Date(t).toISOString(), type: "post", title: p.title || "Social post", detail: String(p.platforms ?? "").split(",").filter(Boolean).join(", ") });
      }
      for (const b of await boothBookings(email).catch(() => [])) if (b.startMs >= from && b.startMs <= to) items.push({ at: new Date(b.startMs).toISOString(), type: "radio", title: `MilitaryVoices Radio: ${b.show}`, detail: `until ${new Date(b.endMs).toISOString()}` });
      const orgIds = await orgIdsOf(email).catch(() => [] as number[]);
      const mine = await db.select({ name: events.name, startAtUtc: events.startAtUtc, endAtUtc: events.endAtUtc, occasion: events.occasion, ownerEmail: events.ownerEmail, orgId: events.orgId }).from(events)
        .where(orgIds.length ? sql`(${events.ownerEmail} = ${email} or ${inArray(events.orgId, orgIds)})` : eq(events.ownerEmail, email)).limit(200);
      for (const e of mine) {
        const t = Date.parse(e.startAtUtc);
        if (e.occasion !== "Personal studio" && t >= from && t <= to) items.push({ at: new Date(t).toISOString(), type: "event", title: e.name, detail: e.endAtUtc ? `until ${e.endAtUtc}` : undefined });
      }
      items.sort((x, y) => x.at.localeCompare(y.at));
      return { from: fromDay, to: toDay, items };
    },
  },
  {
    name: "guests",
    title: "Guests",
    description: "The creator's guest invites: guest name, show, interview time and status (invited, answered and so on). No contact details.",
    inputSchema: obj({ limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } }),
    run: async (email, a) => {
      const shows = await ownerShows(email);
      const list = await db.execute(sql`select id, guest_name, show_id, when_text, when_iso, status, invited_at, answered_at from guest_invites
        where owner_email = ${email} order by id desc limit ${int(a.limit, 50, 1, 100)}`).then((r) => rows<Record<string, unknown>>(r)).catch(() => []);
      return {
        guests: list.map((g) => ({
          id: Number(g.id), name: String(g.guest_name ?? ""), show: shows.find((s) => s.id === Number(g.show_id))?.title ?? null,
          when: String(g.when_text ?? "") || null, whenIso: String(g.when_iso ?? "") || null, status: String(g.status ?? ""), invitedAt: String(g.invited_at ?? "") || null, answeredAt: String(g.answered_at ?? "") || null,
        })),
      };
    },
  },
  {
    name: "discovery_search",
    title: "Discovery search",
    description: "Search MilitaryVoices Discovery for military and veteran creators (Instagram, YouTube, TikTok, X, Twitch). Counts toward the creator's monthly Discovery searches; 10 a day from here. Returns names, handles, followers and engagement, never contact details.",
    inputSchema: obj({
      query: { type: "string", minLength: 2, maxLength: 200, description: "Plain English, e.g. 'Army veterans who talk about fitness'." },
      platform: { type: "string", enum: ["instagram", "youtube", "tiktok", "twitter", "twitch"], default: "instagram" },
      branch: { type: "string", description: "Optional: Army, Navy, Air Force, Marine Corps, Coast Guard, Space Force or Military spouse." },
      min_followers: { type: "integer", minimum: 0 },
      max_followers: { type: "integer", minimum: 0 },
    }, ["query"]),
    run: async (email, a, ctx) => {
      const q = text(a.query, 200);
      if (q.length < 2) throw new ToolError("Say what kind of creator to look for.");
      // The Discover screen's own route, as this creator for two minutes: its monthly allowance, counting, caching and
      // daily spend cap all apply exactly as on the screen. Page 1 only; no full profiles or contact reveals (step 3).
      const r = await fetch(`${ctx.origin}/api/discover/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: shortHostSession(email) },
        body: JSON.stringify({ q, platform: typeof a.platform === "string" ? a.platform : "instagram", branch: text(a.branch, 40), minFollowers: a.min_followers ?? null, maxFollowers: a.max_followers ?? null, page: 0 }),
        signal: AbortSignal.timeout(45_000),
      });
      const body = (await r.json().catch(() => ({}))) as { message?: string; total?: number; brief?: string; results?: Record<string, unknown>[] };
      if (!r.ok) throw new ToolError(body.message || "Discovery couldn't search just now. Try again in a minute.");
      return {
        understood: body.brief, total: body.total ?? null,
        creators: (body.results ?? []).slice(0, 25).map((c) => ({
          name: c.name, handle: c.handle, platform: c.platform, followers: c.followers ?? null, engagementRate: c.engagement ?? null, branch: c.branch || null,
          category: c.category || null, onMilitaryVoices: c.verified ? { show: (c.verified as { show?: string }).show } : c.member ? { show: (c.member as { show?: string }).show } : null,
        })),
      };
    },
  },
];
