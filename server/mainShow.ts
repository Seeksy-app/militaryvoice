// An account's main show, when it hosts more than one (PM, 8 Dec: Brands showed Riccoh's first show, Devil Dawg, not
// Warriors' Voice). The rule: a show in use (not archived, not moved away: newFeedUrl empty) before an archived or
// moved-away one; then the one with the most episodes;
// a tie goes to the show with the newest episode, then the newer show. The dashboard's Brands tile uses the same rule.
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db } from "./storage.js";
import { parseTheme } from "../shared/bio.js";

export type MainShow = { id: number; title: string; artworkUrl: string };

export async function mainShowOf(email: string): Promise<MainShow | null> {
  const e = email.trim().toLowerCase();
  if (!e) return null;
  const r = (await db.execute(sql`
    SELECT s.id, s.title, s.artwork_url AS "artworkUrl"
    FROM hosted_shows s
    LEFT JOIN (
      SELECT show_id, count(*) AS n, max(NULLIF(published_at, '')) AS newest
      FROM hosted_episodes GROUP BY show_id
    ) ep ON ep.show_id = s.id
    WHERE lower(s.email) = ${e}
    ORDER BY (s.archived_at <> '' OR s.new_feed_url <> '') ASC, coalesce(ep.n, 0) DESC, ep.newest DESC NULLS LAST, s.id DESC
    LIMIT 1`)) as unknown as { rows?: MainShow[] } | MainShow[];
  const row = (Array.isArray(r) ? r : r.rows ?? [])[0];
  return row ? { id: Number(row.id), title: row.title ?? "", artworkUrl: row.artworkUrl ?? "" } : null;
}

const rowsOf = (r: unknown) => (Array.isArray(r) ? r : ((r as { rows?: unknown[] })?.rows ?? [])) as Record<string, unknown>[];

/**
 * Admin, read only (PM, 8 Dec): every account hosting more than one show, the show its pages pick today (the one its
 * SmartLink names, else the first by archivedAt then id) and the one mainShowOf would pick. Before the public pages
 * (site.ts, bioPage.ts, askShow.ts) move to mainShowOf.
 */
export function registerMainShow(app: Express, requireAdmin: RequestHandler): void {
  app.get("/api/admin/main-show/report", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const shows = rowsOf(await db.execute(sql`
      SELECT s.id, lower(s.email) AS email, s.title, s.archived_at <> '' AS archived,
        (SELECT count(*) FROM hosted_episodes e WHERE e.show_id = s.id) AS episodes
      FROM hosted_shows s
      WHERE lower(s.email) IN (SELECT lower(email) FROM hosted_shows GROUP BY lower(email) HAVING count(*) > 1)
      ORDER BY lower(s.email), s.archived_at, s.id`));
    const byEmail = new Map<string, Record<string, unknown>[]>();
    for (const s of shows) byEmail.set(String(s.email), [...(byEmail.get(String(s.email)) ?? []), s]);
    const accounts = [];
    for (const [email, list] of Array.from(byEmail.entries())) {
      const page = rowsOf(await db.execute(sql`SELECT theme FROM bio_pages WHERE lower(email) = ${email} LIMIT 1`))[0];
      const source = parseTheme((page?.theme as string) ?? "").podcast?.source ?? "";
      const named = source.startsWith("show:") ? list.find((s: Record<string, unknown>) => Number(s.id) === Number(source.slice(5))) : undefined;
      const today = source === "rss" ? null : named ?? list[0];
      const main = await mainShowOf(email);
      accounts.push({
        email, pageSource: source || "(none)", namesShow: !!named,
        today: today ? { id: Number(today.id), title: today.title } : null,
        main: main ? { id: main.id, title: main.title } : null,
        changes: !named && source !== "rss" && !!main && Number(today?.id) !== main.id,
        shows: list.map((s: Record<string, unknown>) => ({ id: Number(s.id), title: s.title, episodes: Number(s.episodes), archived: !!s.archived })),
      });
    }
    res.json({ accounts });
  });
}
