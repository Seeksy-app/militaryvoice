// Invite a guest, saved for later (21 Dec 2026, Andrew: "add the ability to save an invite as a template ... also the
// ability to save a draft invite"). Host only, per account, and nothing here emails anyone: a draft is sent by the
// ordinary POST /api/host/guest-invites with its id, which takes hold of it here first so it can't go out twice.
import type { Express, Request, RequestHandler } from "express";
import crypto from "node:crypto";
import { and, asc, desc, eq, or, lt, sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { ownerShows } from "./hostShows.js";
import { deleteBriefOf } from "./guestBrief.js";
import { guestInviteDrafts as drafts, guestInviteTemplates as templates } from "../shared/schema.js";

const WHERE = ["studio", "zoom", "streamyard", "restream", "obs", "booth"];
const MAX_TEMPLATES = 30, MAX_DRAFTS = 50;
/** Longer than a send can take: after this, whoever was sending it is gone. */
const STUCK_MS = 10 * 60_000;

const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const num = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
const where = (v: unknown) => (WHERE.includes(String(v)) ? String(v) : "");
const list = (v: unknown) => (Array.isArray(v) ? v : []).map((q) => str(q, 300)).filter(Boolean).slice(0, 10);
const iso = (v: unknown) => { const t = Date.parse(str(v, 40)); return Number.isFinite(t) ? new Date(t).toISOString() : ""; };
const now = () => new Date().toISOString();
const me = (req: Request) => (getSessionEmail(req) ?? "").trim().toLowerCase();

/** A show only counts while it's one of theirs. */
type Mine = Set<number>;
const myShows = async (owner: string): Promise<Mine> => new Set((await ownerShows(owner)).map((s) => s.id));
const showIn = (shows: Mine, id: unknown) => (shows.has(num(id)) ? num(id) : 0);

// ---- templates ----
const templateFields = (b: Record<string, unknown>, shows: Mine) => ({
  showId: showIn(shows, b.showId), whereKind: where(b.where) === "booth" ? "" : where(b.where), note: str(b.note, 1200),
  questions: JSON.stringify(list(b.questions)), includeBooking: b.includeBooking === true ? 1 : 0,
});
const templateView = (r: typeof templates.$inferSelect, shows: Mine) => ({
  id: r.id, name: r.name, showId: showIn(shows, r.showId) || null, where: r.whereKind, note: r.note,
  questions: parse<string[]>(r.questions, []), includeBooking: r.includeBooking === 1, updatedAt: r.updatedAt,
});
const nameOf = (v: unknown) => str(String(v ?? "").replace(/\s+/g, " "), 60);
function parse<T>(json: string, or: T): T { try { return JSON.parse(json) as T; } catch { return or; } }
const isTaken = (e: unknown) => [e, (e as { cause?: unknown })?.cause].some((x) => (x as { code?: string })?.code === "23505");

// ---- drafts ----
/** Everything on the form, however little of it there is. */
const draftForm = (b: Record<string, unknown>) => ({
  guestName: str(b.guestName, 80), guestEmail: str(b.guestEmail, 200), linkedin: str(b.linkedin, 300), showId: num(b.showId), where: where(b.where),
  bookingId: num(b.bookingId), whenIso: iso(b.whenIso), zoomLink: str(b.zoomLink, 500), linkLater: b.linkLater === true, includeBooking: b.includeBooking === true,
  note: str(b.note, 1200), questions: list(b.questions),
});
type DraftForm = ReturnType<typeof draftForm>;
/** The ticks and the show come with every form, so on their own they aren't anything to save. */
const isEmpty = (f: DraftForm) => !(f.guestName || f.guestEmail || f.linkedin || f.where || f.whenIso || f.zoomLink || f.note || f.questions.length);
const isSending = (r: { sendingAt: string }) => !!r.sendingAt && Date.parse(r.sendingAt) > Date.now() - STUCK_MS;
const draftView = (r: typeof drafts.$inferSelect, shows: Mine) => {
  const f = draftForm(parse<Record<string, unknown>>(r.form, {}));
  return { id: r.id, ...f, showId: showIn(shows, f.showId) || null, bookingId: f.bookingId || null, briefId: r.briefId || null, createdAt: r.createdAt, updatedAt: r.updatedAt, sending: isSending(r) };
};
const isMine = (owner: string, id: unknown) => and(eq(drafts.id, num(id)), eq(drafts.ownerEmail, owner));
/** Nobody is sending it, or whoever was is long gone. */
const isFree = () => or(eq(drafts.sendingAt, ""), lt(drafts.sendingAt, new Date(Date.now() - STUCK_MS).toISOString()));

const GONE = "This draft has already been sent or deleted.";
const SENDING = "This invitation is being sent now. Give it a moment.";
const UNSURE = "This invitation may already have gone out. Look for your guest on your Guest calendar. If they didn't get it, press their name, then Fix email or resend.";

export type Hold = { ok: true; token: string } | { ok: false; code: "draft-gone" | "draft-sending" | "draft-unsure"; message: string };
/** Take hold of a draft to send it. Only one send can: a second tap, or another tab, is told so and sends nothing. */
export async function holdDraft(owner: string, id: unknown): Promise<Hold> {
  await schemaIsReady();
  const [held] = await db.update(drafts).set({ sendingAt: now() }).where(and(isMine(owner, id), isFree(), eq(drafts.inviteId, 0))).returning({ token: drafts.token });
  if (held) return { ok: true, token: held.token };
  const [r] = await db.select().from(drafts).where(isMine(owner, id));
  if (!r) return { ok: false, code: "draft-gone", message: GONE };
  if (isSending(r)) return { ok: false, code: "draft-sending", message: SENDING };
  // A send made the invitation, then stopped before we heard whether the email went.
  return { ok: false, code: "draft-unsure", message: UNSURE };
}
/** The invitation this send made, before its email goes. */
export async function draftBecame(owner: string, id: unknown, inviteId: number): Promise<void> {
  await db.update(drafts).set({ inviteId }).where(isMine(owner, id));
}
/** It didn't go: the draft is theirs again, as it was. */
export async function letGo(owner: string, id: unknown): Promise<void> {
  await db.update(drafts).set({ sendingAt: "", inviteId: 0 }).where(isMine(owner, id));
}
/** It went, or they deleted it. Its brief stays only if an invitation or another draft has it. */
export async function dropDraft(owner: string, id: unknown): Promise<boolean> {
  const [gone] = await db.delete(drafts).where(isMine(owner, id)).returning({ briefId: drafts.briefId });
  if (gone) await deleteBriefOf(owner, gone.briefId);
  return !!gone;
}

export function registerInviteSaved(app: Express, requireHostSession: RequestHandler) {
  const T = "/api/host/guest-invite-templates", D = "/api/host/guest-invite-drafts";
  const ready: RequestHandler = async (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); try { await schemaIsReady(); next(); } catch (e) { next(e); } };

  app.get(T, requireHostSession, ready, async (req, res) => {
    const shows = await myShows(me(req));
    res.json((await db.select().from(templates).where(eq(templates.ownerEmail, me(req))).orderBy(asc(templates.nameKey))).map((r) => templateView(r, shows)));
  });
  const taken = async (owner: string, name: string) => {
    const [r] = await db.select({ id: templates.id }).from(templates).where(and(eq(templates.ownerEmail, owner), eq(templates.nameKey, name.toLowerCase())));
    return { message: `You already have a template called ${name}.`, id: r?.id ?? null };
  };
  app.post(T, requireHostSession, ready, async (req, res) => {
    const owner = me(req), name = nameOf(req.body?.name);
    if (!name) return res.status(400).json({ message: "Give the template a name." });
    const shows = await myShows(owner), at = now();
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(templates).where(eq(templates.ownerEmail, owner));
    if (n >= MAX_TEMPLATES) return res.status(400).json({ message: `You have ${MAX_TEMPLATES} templates. Delete one you don't use, then save this one.` });
    const [r] = await db.insert(templates).values({ ownerEmail: owner, name, nameKey: name.toLowerCase(), ...templateFields(req.body ?? {}, shows), createdAt: at, updatedAt: at }).onConflictDoNothing().returning();
    if (!r) return res.status(409).json(await taken(owner, name));
    res.status(201).json(templateView(r, shows));
  });
  /** Save over one (its name too, when there's one), or only rename it. */
  const change = (fields: (b: Record<string, unknown>, shows: Mine) => object): RequestHandler => async (req, res) => {
    const owner = me(req), name = nameOf(req.body?.name), shows = await myShows(owner);
    if (req.method === "PATCH" && !name) return res.status(400).json({ message: "Give the template a name." });
    try {
      const [r] = await db.update(templates).set({ ...fields(req.body ?? {}, shows), ...(name ? { name, nameKey: name.toLowerCase() } : {}), updatedAt: now() })
        .where(and(eq(templates.id, num(req.params.id)), eq(templates.ownerEmail, owner))).returning();
      if (!r) return res.status(404).json({ message: "That template is gone." });
      res.json(templateView(r, shows));
    } catch (e) {
      if (!isTaken(e)) throw e;
      res.status(409).json(await taken(owner, name));
    }
  };
  app.put(`${T}/:id`, requireHostSession, ready, change(templateFields));
  app.patch(`${T}/:id`, requireHostSession, ready, change(() => ({})));
  app.delete(`${T}/:id`, requireHostSession, ready, async (req, res) => {
    await db.delete(templates).where(and(eq(templates.id, num(req.params.id)), eq(templates.ownerEmail, me(req))));
    res.json({ ok: true });
  });

  app.get(D, requireHostSession, ready, async (req, res) => {
    const shows = await myShows(me(req));
    res.json((await db.select().from(drafts).where(eq(drafts.ownerEmail, me(req))).orderBy(desc(drafts.updatedAt), desc(drafts.id))).map((r) => draftView(r, shows)));
  });
  app.get(`${D}/:id`, requireHostSession, ready, async (req, res) => {
    const [r] = await db.select().from(drafts).where(isMine(me(req), req.params.id));
    if (!r) return res.status(404).json({ message: GONE });
    res.json(draftView(r, await myShows(me(req))));
  });
  app.post(D, requireHostSession, ready, async (req, res) => {
    const owner = me(req), form = draftForm(req.body ?? {}), at = now();
    if (isEmpty(form)) return res.status(400).json({ message: "There's nothing to save yet." });
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(drafts).where(eq(drafts.ownerEmail, owner));
    if (n >= MAX_DRAFTS) return res.status(400).json({ message: `You have ${MAX_DRAFTS} drafts. Send or delete one, then save this one.` });
    const [r] = await db.insert(drafts).values({ ownerEmail: owner, token: crypto.randomBytes(18).toString("base64url"), form: JSON.stringify(form), briefId: num(req.body?.briefId), createdAt: at, updatedAt: at }).returning();
    res.status(201).json(draftView(r, await myShows(owner)));
  });
  /** Not while it's being sent, or what they see here and what the guest got would differ. */
  const busy = async (owner: string, id: unknown) => {
    const [r] = await db.select().from(drafts).where(isMine(owner, id));
    return !r ? { status: 404, body: { message: GONE } } : isSending(r) ? { status: 409, body: { code: "draft-sending", message: SENDING } } : null;
  };
  app.put(`${D}/:id`, requireHostSession, ready, async (req, res) => {
    const owner = me(req);
    const [r] = await db.update(drafts).set({ form: JSON.stringify(draftForm(req.body ?? {})), briefId: num(req.body?.briefId), updatedAt: now() }).where(and(isMine(owner, req.params.id), isFree())).returning();
    if (r) return res.json(draftView(r, await myShows(owner)));
    const no = (await busy(owner, req.params.id)) ?? { status: 409, body: { code: "draft-sending", message: SENDING } };
    res.status(no.status).json(no.body);
  });
  app.delete(`${D}/:id`, requireHostSession, ready, async (req, res) => {
    const no = await busy(me(req), req.params.id);
    if (no?.status === 409) return res.status(409).json(no.body);
    await dropDraft(me(req), req.params.id);
    res.json({ ok: true });
  });
}
