/**
 * Where an old show's name is still saved, in any text we keep (24 Dec 2026: Devil Dawg Double Dare became The Warriors'
 * Voice). Read only. It says the table, the column, how many rows and which ids: never the text itself or an address. It
 * looks across every account, so an id must be matched to its owner before anyone changes it.
 *   GET /api/admin/old-show-name
 */
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { inTransaction, schemaIsReady } from "./storage.js";

/** Fixed here, never from the request. */
const OLD = "devil[ _-]?d(aw|au|o)g|double[ -]dare";
const IDS = 300, LOOK_FOR_MS = 40_000;
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
/** A setting's key can end in someone's address: only its first part, and a number after it, are shown. */
export const shortKey = (k: string) => { const [a, b] = k.split(":"); return (/@/.test(a) ? "(hidden)" : a.slice(0, 60)) + (b === undefined ? "" : /^\d{1,12}$/.test(b) ? `:${b}` : ":…"); };

export function registerOldNameCount(app: Express, requireAdmin: RequestHandler) {
  app.get("/api/admin/old-show-name", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    res.set("Cache-Control", "no-store");
    try {
      await schemaIsReady();
      const until = Date.now() + LOOK_FOR_MS, found: { table: string; column: string; rows: number; ids: (string | number)[] }[] = [], notLooked: { table: string; why: string }[] = [];
      let tables = 0, columns = 0;
      await inTransaction(async (tx) => {
        await tx.execute(sql`SET TRANSACTION READ ONLY`);
        await tx.execute(sql`SET LOCAL statement_timeout = '15s'`);
        const cols = (await tx.execute(sql`SELECT c.table_name AS t, c.column_name AS c, c.data_type AS d FROM information_schema.columns c JOIN information_schema.tables b ON b.table_schema = c.table_schema AND b.table_name = c.table_name AND b.table_type = 'BASE TABLE'
          WHERE c.table_schema = 'public' ORDER BY c.table_name, c.ordinal_position`)) as unknown as { t: string; c: string; d: string }[];
        const by = new Map<string, { c: string; d: string }[]>();
        for (const { t, c, d } of cols) by.set(t, [...(by.get(t) ?? []), { c, d }]);
        for (const [t, all] of Array.from(by)) {
          const look = all.filter((x) => ["text", "character varying", "json", "jsonb", "ARRAY"].includes(x.d));
          if (!look.length) continue;
          if (Date.now() > until) { notLooked.push({ table: t, why: "out of time" }); continue; }
          const name = t === "site_settings" ? "key" : all.some((x) => x.c === "id") ? "id" : "";
          await tx.execute(sql`SAVEPOINT old_name`);
          try {
            // One pass over the table, whatever the number of columns.
            const hit = look.map((x) => `coalesce(${q(x.c)}::text ~* '${OLD}', false)`);
            const rows = (await tx.execute(sql.raw(`SELECT ${name ? `${q(name)}::text` : "''"} AS i, ${hit.map((h, n) => `${h} AS h${n}`).join(", ")} FROM ${q(t)} WHERE ${hit.join(" OR ")}`))) as unknown as Record<string, unknown>[];
            look.forEach((x, n) => {
              const mine = rows.filter((r) => r[`h${n}`]);
              if (mine.length) found.push({ table: t, column: x.c, rows: mine.length, ids: name ? mine.slice(0, IDS).map((r) => (name === "key" ? shortKey(String(r.i)) : /^\d+$/.test(String(r.i)) ? Number(r.i) : "(not a number)")) : [] });
            });
            tables++; columns += look.length;
            await tx.execute(sql`RELEASE SAVEPOINT old_name`);
          } catch (e) {
            await tx.execute(sql`ROLLBACK TO SAVEPOINT old_name`);
            notLooked.push({ table: t, why: (e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code ?? "couldn't be read" });
          }
        }
      });
      res.json({ tables, columns, found, notLooked });
    } catch (e) {
      console.error("[old name]", String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200));
      res.status(502).json({ message: "Couldn't look just now." });
    }
  });
}
