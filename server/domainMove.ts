// The move from www.militaryvoices.ai to www.militaryvoices.io (PM for Andrew, 9 Dec: "we need to forward the .ai
// to the .io"). vercel.json forwards every .ai page to the same page on .io. A visitor who is signed in on .ai is
// sent here first, so they arrive signed in:
//
//   GET  .ai/api/move/carry?to=/path   packs their .ai cookies into a two-minute signed carry token (session.ts),
//                                      clears the .ai cookies, and posts the token to .io in a form that submits itself.
//   POST .io/api/move/arrive           takes the token only from a form on our own .ai pages (the Origin header),
//                                      sets the same cookies on .io, and goes on to the page.
//
// The token travels in a POST body, never in an address. Anyone not signed in never comes here: vercel.json sends
// them straight to .io.
import type { Express, Request, RequestHandler, Response } from "express";
import { sql } from "drizzle-orm";
import { db, inTransaction } from "./storage.js";
import { arriveCarry, makeCarry } from "./session.js";
import { SITE_ORIGIN } from "./origins.js";

/** "militaryvoices.ai" as text or a page link: not an email address, not a subdomain (news., links.), and not
 *  a feed, audio or API address (those stay on .ai). Postgres ARE, case-insensitive. */
const SAVED_AI = String.raw`(^|[^@a-z0-9.-])(www\.)?militaryvoices\.ai(?![a-z0-9-])(?!/(api|feed|e)/)`;

/** Only a path on our own site: "/x", never "//host" or "/\host". */
export function safePath(raw: unknown): string {
  const s = typeof raw === "string" ? raw : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") && !/[\r\n]/.test(s) ? s.slice(0, 2000) : "/";
}

/** The page they asked for: `to`, plus any other query they came with (vercel.json passes it through). */
function destination(req: Request): string {
  const to = safePath(req.query.to);
  const rest = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query)) {
    if (k === "to") continue;
    for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string") rest.append(k, x);
  }
  const q = rest.toString();
  return q ? `${to}${to.includes("?") ? "&" : "?"}${q}` : to;
}

/** Our .ai pages, the only place a carry form may come from. */
const FROM = /^https:\/\/(www\.)?militaryvoices?\.ai$/;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function registerDomainMove(app: Express, requireAdmin: RequestHandler) {
  /**
   * Read only (PM, 9 Dec: "Send me a count of what's stored with '.ai' in it"): every text column in the
   * database, with how many rows still say militaryvoices.ai as text or a page link. Counts only, no values.
   */
  /**
   * Read only (PM, 10 Dec: "go ahead with the read-only sent/unsent breakdown"): of the saved text that still says
   * militaryvoices.ai, how much could still reach people — counts by status, and the names of the settings
   * (an email address in a name is cut). No values.
   */
  app.get("/api/admin/brand-text/breakdown", requireAdmin, async (_req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    const re = `'${SAVED_AI.replace(/'/g, "''")}'`;
    const hit = (...cols: string[]) => `(${cols.map((c) => `coalesce(${c}, '') ~* ${re}`).join(" OR ")})`;
    const out: Record<string, unknown> = {};
    const run = async (tx: { execute: (q: ReturnType<typeof sql.raw>) => Promise<unknown> }, name: string, query: string) => {
      await tx.execute(sql.raw(`SAVEPOINT brand_breakdown`));
      try {
        out[name] = await tx.execute(sql.raw(query));
        await tx.execute(sql.raw(`RELEASE SAVEPOINT brand_breakdown`));
      } catch (e) {
        await tx.execute(sql.raw(`ROLLBACK TO SAVEPOINT brand_breakdown`));
        out[name] = { error: String((e as Error)?.message ?? e).slice(0, 160) };
      }
    };
    await inTransaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION READ ONLY`);
      await tx.execute(sql`SET LOCAL statement_timeout = '20s'`);
      await run(tx, "broadcasts", `SELECT status, coalesce(is_template, false) AS template, (coalesce(scheduled_for, '') <> '') AS scheduled, count(*)::int AS rows
        FROM broadcasts WHERE ${hit("subject", "body_text", "preheader")} GROUP BY 1, 2, 3 ORDER BY 4 DESC`);
      await run(tx, "outbox_mail", `SELECT status, kind, count(*)::int AS rows FROM outbox_mail WHERE ${hit("html", "text")} GROUP BY 1, 2 ORDER BY 3 DESC`);
      await run(tx, "scheduled_texts", `SELECT status, kind, count(*)::int AS rows FROM scheduled_texts WHERE ${hit("body")} GROUP BY 1, 2 ORDER BY 3 DESC`);
      await run(tx, "automation_steps", `SELECT coalesce(a.status, '(no automation)') AS automation_status, count(*)::int AS rows
        FROM automation_steps s LEFT JOIN automations a ON a.id = s.automation_id WHERE ${hit("s.subject", "s.body_text")} GROUP BY 1 ORDER BY 2 DESC`);
      await run(tx, "site_settings", `SELECT CASE WHEN key LIKE '%@%' THEN split_part(key, ':', 1) || ':(an address)' ELSE left(key, 80) END AS key, count(*)::int AS rows
        FROM site_settings WHERE ${hit("value")} GROUP BY 1 ORDER BY 2 DESC`);
      await run(tx, "magazine_ads", `SELECT event_id, count(*)::int AS rows FROM magazine_ads WHERE ${hit("name", "url", "logo_url", "headline", "body")} GROUP BY 1 ORDER BY 2 DESC`);
    });
    res.json(out);
  });

  app.get("/api/admin/brand-text/count", requireAdmin, async (_req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    const cols = (await db.execute(sql`SELECT table_name AS t, column_name AS c, data_type AS d FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type IN ('text', 'character varying', 'jsonb', 'json') ORDER BY table_name, column_name`)) as unknown as { t: string; c: string; d: string }[];
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const found: { table: string; column: string; rows: number }[] = [];
    const skipped: { table: string; column: string; why: string }[] = [];
    // One connection, read only, 20 s a column; a savepoint each, so one slow column can't spoil the rest.
    await inTransaction(async (tx) => {
      await tx.execute(sql`SET TRANSACTION READ ONLY`);
      await tx.execute(sql`SET LOCAL statement_timeout = '20s'`);
      for (const { t, c, d } of cols) {
        const expr = d === "jsonb" || d === "json" ? `${q(c)}::text` : q(c);
        await tx.execute(sql`SAVEPOINT brand_count`);
        try {
          const r = (await tx.execute(sql.raw(`SELECT count(*)::int AS n FROM ${q(t)} WHERE ${expr} ~* '${SAVED_AI.replace(/'/g, "''")}'`))) as unknown as { n: number }[];
          const n = Number(r[0]?.n ?? 0);
          if (n) found.push({ table: t, column: c, rows: n });
          await tx.execute(sql`RELEASE SAVEPOINT brand_count`);
        } catch (e) {
          await tx.execute(sql`ROLLBACK TO SAVEPOINT brand_count`);
          skipped.push({ table: t, column: c, why: String((e as Error)?.message ?? e).slice(0, 120) });
        }
      }
    });
    found.sort((a, b) => b.rows - a.rows);
    res.json({ columnsScanned: cols.length, found, skipped });
  });

  app.get("/api/move/carry", (req: Request, res: Response) => {
    const to = destination(req);
    res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
    const carry = makeCarry(req);
    if (!carry) return res.redirect(302, `${SITE_ORIGIN}${to}`);
    // Signed in from here on only at the new address.
    res.append("Set-Cookie", "mv_host_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    res.append("Set-Cookie", "mv_admin_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    res.type("html").send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>MilitaryVoices</title>` +
        `<style>body{font-family:system-ui,sans-serif;background:#000741;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0}button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#fff;color:#000741;cursor:pointer}</style></head>` +
        `<body><form method="post" action="${esc(SITE_ORIGIN)}/api/move/arrive"><input type="hidden" name="carry" value="${esc(carry)}"><input type="hidden" name="to" value="${esc(to)}">` +
        `<noscript><p>We moved to MilitaryVoices.io.</p><button type="submit">Continue</button></noscript></form>` +
        `<script>document.forms[0].submit()</script></body></html>`,
    );
  });

  app.post("/api/move/arrive", (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    const to = safePath(req.body?.to);
    // Only a form on our own .ai pages can sign someone in here, so no other site can sign a visitor into its account.
    if (FROM.test(req.get("origin") ?? "") && typeof req.body?.carry === "string") arriveCarry(res, req.body.carry);
    res.redirect(303, to);
  });
}
