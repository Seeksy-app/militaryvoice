// An account's main show, when it hosts more than one (PM, 8 Dec: Brands showed Riccoh's first show, Devil Dawg, not
// Warriors' Voice). The rule: a show in use (not archived) before an archived one; then the one with the most episodes;
// a tie goes to the show with the newest episode, then the newer show. The dashboard's Brands tile uses the same rule.
import { sql } from "drizzle-orm";
import { db } from "./storage.js";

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
    ORDER BY (s.archived_at <> '') ASC, coalesce(ep.n, 0) DESC, ep.newest DESC NULLS LAST, s.id DESC
    LIMIT 1`)) as unknown as { rows?: MainShow[] } | MainShow[];
  const row = (Array.isArray(r) ? r : r.rows ?? [])[0];
  return row ? { id: Number(row.id), title: row.title ?? "", artworkUrl: row.artworkUrl ?? "" } : null;
}
