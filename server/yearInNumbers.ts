// Admin → year-in-numbers (22 Dec 2026, PM for Andrew's end-of-year infographic): ALL-TIME counts for the hosted shows, read-only,
// counts only: no names, no addresses, no ids of people. Admin or script key only (a studio-crew session is refused, like the
// Directory audit). Nothing is written. The arithmetic is pure (tally) so the tests can check it without a database.
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";

export interface EpisodeLite { status: string; publishedAt: string; durationSec: number; showId: number }
export interface DirectoryCounts { live: number; submitted: number; rejected: number; savedByHost: number }

/** Live = published and its time has come (or has no readable time); scheduled = published for later; the rest are drafts. */
export function tallyEpisodes(rows: EpisodeLite[], nowMs: number) {
  const out = { live: 0, scheduled: 0, drafts: 0, liveHours: 0, scheduledHours: 0, showsWithALiveEpisode: 0 };
  let liveSec = 0; let schedSec = 0;
  const shows = new Set<number>();
  for (const e of rows) {
    if (e.status !== "published") { out.drafts++; continue; }
    const at = Date.parse(e.publishedAt);
    if (Number.isFinite(at) && at > nowMs) { out.scheduled++; schedSec += e.durationSec || 0; }
    else { out.live++; liveSec += e.durationSec || 0; shows.add(e.showId); }
  }
  out.liveHours = Math.round((liveSec / 3600) * 10) / 10;
  out.scheduledHours = Math.round((schedSec / 3600) * 10) / 10;
  out.showsWithALiveEpisode = shows.size;
  return out;
}

/** One directory key across every show's saved `directories` JSON. */
export function tallyDirectory(jsons: string[], key: string): DirectoryCounts {
  const c: DirectoryCounts = { live: 0, submitted: 0, rejected: 0, savedByHost: 0 };
  for (const j of jsons) {
    let d: Record<string, { state?: string; url?: string }> = {};
    try { d = JSON.parse(j || "{}") ?? {}; } catch { d = {}; }
    const e = d[key];
    if (!e) continue;
    if (e.state === "live") c.live++;
    else if (e.state === "submitted") c.submitted++;
    else if (e.state === "rejected") c.rejected++;
    else if (e.url) c.savedByHost++; // a link the host saved, with no state from us
  }
  return c;
}

/** Downloads by month ("2026-11": n), the total, and the best month. */
export function tallyMonths(rows: { month: string; n: number }[]) {
  const byMonth: Record<string, number> = {};
  let total = 0;
  for (const r of rows) { byMonth[r.month] = (byMonth[r.month] ?? 0) + r.n; total += r.n; }
  let best = { month: "", downloads: 0 };
  for (const [month, downloads] of Object.entries(byMonth)) if (downloads > best.downloads) best = { month, downloads };
  return { total, byMonth, best };
}

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>): Promise<Row[]> => { const r: any = await db.execute(q); return (r.rows ?? r) as Row[]; };

export function registerYearInNumbers(app: Express, requireAdmin: RequestHandler) {
  const adminOnly: RequestHandler = (req, res, next) => ((req as { studioHost?: unknown }).studioHost ? void res.status(403).json({ message: "Admins only." }) : next());
  app.get("/api/admin/hosting/year-in-numbers", requireAdmin, adminOnly, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    // One query at a time: an instance has few connections shared by everything it serves.
    const safe = async <T,>(f: () => Promise<T>, fallback: T): Promise<T> => { try { return await f(); } catch (e) { console.warn("year-in-numbers:", (e as Error).message); return fallback; } };
    const shows = await safe(() => rows(sql`select directories, ai_voice from hosted_shows`), [] as Row[]);
    const eps = await safe(() => rows(sql`select status, published_at, duration_sec, show_id from hosted_episodes`), [] as Row[]);
    const months = await safe(() => rows(sql`select substr(day, 1, 7) as ym, count(*)::int as n from hosted_downloads where app <> 'Spotify (copies)' group by 1 order by 1`), [] as Row[]);
    const copies = await safe(async () => Number((await rows(sql`select count(*)::int n from hosted_downloads where app = 'Spotify (copies)'`))[0]?.n ?? 0), 0);
    const dirs = shows.map((s) => String(s.directories ?? ""));
    const invites = await safe(() => rows(sql`select status, count(*)::int n from guest_invites group by 1`), [] as Row[]);
    const bookingsBy = await safe(() => rows(sql`select status, count(*)::int n, (count(*) filter (where invite_id > 0))::int from_invite from bookings group by 1`), [] as Row[]);
    const bookingPages = await safe(async () => Number((await rows(sql`select count(distinct page_id)::int n from bookings`))[0]?.n ?? 0), 0);
    const questions = await safe(() => rows(sql`select status, count(*)::int n from listener_questions group by 1`), [] as Row[]);
    const sum = (list: Row[], pick: (r: Row) => boolean = () => true, col = "n") => list.filter(pick).reduce((a, r) => a + Number(r[col] ?? 0), 0);
    const episodes = tallyEpisodes(eps.map((e) => ({ status: String(e.status ?? ""), publishedAt: String(e.published_at ?? ""), durationSec: Number(e.duration_sec ?? 0), showId: Number(e.show_id ?? 0) })), Date.now());
    const dl = tallyMonths(months.map((m) => ({ month: String(m.ym), n: Number(m.n) })));
    res.json({
      asOf: new Date().toISOString(),
      shows: { total: shows.length, aiVoiced: shows.filter((s) => s.ai_voice === true).length, withALiveEpisode: episodes.showsWithALiveEpisode },
      episodes: { live: episodes.live, scheduled: episodes.scheduled, drafts: episodes.drafts, liveHours: episodes.liveHours, scheduledHours: episodes.scheduledHours },
      // IAB-style, our counter, Spotify "copies" left out (the same rule as Admin → Analytics).
      downloads: { total: dl.total, bestMonth: dl.best, byMonth: dl.byMonth, spotifyCopiesLeftOut: copies },
      // Counts of what each show's saved Directory entries say. savedByHost = a link they saved with no state from us.
      directories: { apple: tallyDirectory(dirs, "apple"), spotify: tallyDirectory(dirs, "spotify"), listennotes: tallyDirectory(dirs, "listennotes") },
      guests: {
        invitesSent: sum(invites),
        invitesByStatus: Object.fromEntries(invites.map((r) => [String(r.status || "none"), Number(r.n)])),
        bookingsTotal: sum(bookingsBy),
        bookingsCancelled: sum(bookingsBy, (r) => r.status === "cancelled"),
        bookingsBooked: sum(bookingsBy, (r) => r.status === "booked"),
        bookedFromAnInvite: sum(bookingsBy, () => true, "from_invite"),
        hostsWithABooking: bookingPages,
      },
      askMyShow: { questions: sum(questions), answered: sum(questions, (r) => r.status === "answered") },
    });
  });
}
