// Booking page templates (Andrew via PM, 30 Nov 2026: "Yes, build it"): a creator's saved hours, length, gap, notice
// and days ahead, to put back on their booking page in one go. Per login, up to 10, names unique per login. A
// template never holds the calendar, the time zone or the link: those stay on the page, so applying one is a plain
// copy of its five fields onto PUT /api/host/booking.
import type { Express, Request, RequestHandler } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, inTransaction, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { bookingTemplates, type BookingTemplateRow } from "../shared/schema.js";
import {
  checkHours, DAYS_AHEAD, GAPS, LENGTHS, NOTICE_HOURS, parseHours, TEMPLATE_NAME_MAX, TEMPLATES_MAX,
  type BookingTemplate, type WeekHours,
} from "../shared/booking.js";

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const now = () => new Date().toISOString();
const LOCK = 48_220;

const out = (r: BookingTemplateRow): BookingTemplate => ({
  id: r.id, name: r.name, hours: parseHours(r.hours), length: r.length, gap: r.gap, noticeHours: r.noticeHours, daysAhead: r.daysAhead,
});

type Fields = { name?: string; hours?: WeekHours; length?: number; gap?: number; noticeHours?: number; daysAhead?: number };
class Bad extends Error { constructor(message: string, readonly status = 400) { super(message); } }

/** The fields in a body, checked. `all` for a new template: every field must be there. */
function fieldsOf(b: Record<string, unknown>, all: boolean): Fields {
  const f: Fields = {};
  if (all || b.name !== undefined) {
    if (typeof b.name !== "string") throw new Bad("Give the template a name.");
    const name = b.name.replace(/\s+/g, " ").trim();
    if (!name) throw new Bad("Give the template a name.");
    if (name.length > TEMPLATE_NAME_MAX) throw new Bad(`Keep the name under ${TEMPLATE_NAME_MAX} characters.`);
    f.name = name;
  }
  if (all || b.hours !== undefined) {
    const h = checkHours(b.hours);
    if ("message" in h) throw new Bad(h.message);
    f.hours = h.hours;
  }
  const pick = (k: "length" | "gap" | "noticeHours" | "daysAhead", list: readonly number[], msg: string) => {
    if (!all && b[k] === undefined) return;
    const n = Number(b[k]);
    if (b[k] === null || b[k] === "" || !list.includes(n)) throw new Bad(msg);
    f[k] = n;
  };
  // The same lists and words as the booking page's own PUT.
  pick("length", LENGTHS, "Pick 15, 30, 45 or 60 minutes.");
  pick("gap", GAPS, "Pick a gap from the list.");
  pick("noticeHours", NOTICE_HOURS, "Pick how far ahead from the list.");
  pick("daysAhead", DAYS_AHEAD, "Pick how many days ahead from the list.");
  return f;
}

const row = (f: Fields) => ({
  ...(f.name !== undefined ? { name: f.name, nameKey: f.name.toLowerCase() } : {}),
  ...(f.hours !== undefined ? { hours: JSON.stringify(f.hours) } : {}),
  ...(f.length !== undefined ? { length: f.length } : {}),
  ...(f.gap !== undefined ? { gap: f.gap } : {}),
  ...(f.noticeHours !== undefined ? { noticeHours: f.noticeHours } : {}),
  ...(f.daysAhead !== undefined ? { daysAhead: f.daysAhead } : {}),
});

const DUPLICATE = "You already have a template with that name.";

export function registerBookingTemplates(app: Express, requireHostSession: RequestHandler) {
  const me = (req: Request) => norm(getSessionEmail(req));
  const fail = (res: import("express").Response, err: unknown) => {
    if (err instanceof Bad) return res.status(err.status).json({ message: err.message });
    // The unique (email, name) index: two saves of the same name at once.
    if (String((err as { code?: string })?.code ?? "") === "23505") return res.status(409).json({ message: DUPLICATE });
    console.error("Booking templates:", (err as Error)?.message);
    return res.status(500).json({ message: "That didn't save. Try again." });
  };
  // One login's saves and renames one at a time, so the limit and the name check hold.
  const locked = <T>(email: string, fn: (tx: typeof db) => Promise<T>) => inTransaction(async (tx) => {
    const q = tx as unknown as typeof db;
    await q.execute(sql`SELECT pg_advisory_xact_lock(${LOCK}, hashtext(${email}))`);
    return fn(q);
  });
  const taken = async (q: typeof db, email: string, name: string, exceptId = 0) => {
    const rows = await q.select({ id: bookingTemplates.id }).from(bookingTemplates)
      .where(and(eq(bookingTemplates.email, email), eq(bookingTemplates.nameKey, name.toLowerCase())));
    return rows.some((r) => r.id !== exceptId);
  };

  app.get("/api/host/booking/templates", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const rows = await db.select().from(bookingTemplates).where(eq(bookingTemplates.email, me(req)))
      .orderBy(desc(bookingTemplates.createdAt), desc(bookingTemplates.id));
    res.json({ templates: rows.map(out), max: TEMPLATES_MAX });
  });

  app.post("/api/host/booking/templates", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const email = me(req);
    try {
      const f = fieldsOf(req.body ?? {}, true);
      const made = await locked(email, async (q) => {
        const [{ n }] = await q.select({ n: sql<number>`count(*)::int` }).from(bookingTemplates).where(eq(bookingTemplates.email, email));
        if (Number(n) >= TEMPLATES_MAX) throw new Bad(`You can keep up to ${TEMPLATES_MAX} templates.`);
        if (await taken(q, email, f.name!)) throw new Bad(DUPLICATE, 409);
        const [r] = await q.insert(bookingTemplates).values({ email, ...row(f), createdAt: now() } as typeof bookingTemplates.$inferInsert).returning();
        return r;
      });
      res.status(201).json(out(made));
    } catch (err) { fail(res, err); }
  });

  app.patch("/api/host/booking/templates/:id", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const email = me(req);
    const id = Number(req.params.id);
    try {
      if (!Number.isInteger(id) || id <= 0) throw new Bad("That template isn't there any more.", 404);
      const f = fieldsOf(req.body ?? {}, false);
      const saved = await locked(email, async (q) => {
        const [mine] = await q.select().from(bookingTemplates).where(and(eq(bookingTemplates.id, id), eq(bookingTemplates.email, email))).limit(1);
        if (!mine) throw new Bad("That template isn't there any more.", 404);
        if (f.name !== undefined && await taken(q, email, f.name, id)) throw new Bad(DUPLICATE, 409);
        const patch = row(f);
        if (!Object.keys(patch).length) return mine;
        const [r] = await q.update(bookingTemplates).set({ ...patch, updatedAt: now() })
          .where(and(eq(bookingTemplates.id, id), eq(bookingTemplates.email, email))).returning();
        return r;
      });
      res.json(out(saved));
    } catch (err) { fail(res, err); }
  });

  app.delete("/api/host/booking/templates/:id", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const id = Number(req.params.id);
    const gone = Number.isInteger(id) && id > 0
      ? await db.delete(bookingTemplates).where(and(eq(bookingTemplates.id, id), eq(bookingTemplates.email, me(req)))).returning({ id: bookingTemplates.id })
      : [];
    if (!gone.length) return res.status(404).json({ message: "That template isn't there any more." });
    res.json({ ok: true, id });
  });
}
