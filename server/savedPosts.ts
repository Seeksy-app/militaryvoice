// Save in the post window (Andrew, 23 Dec 2026: "we need to add a 'Save' option"). A post kept for later: the words, the
// accounts, the shape, YouTube's settings and the picture, per account, so it opens again on any of their devices.
//
// Nothing here sends anything. A saved post goes out only through the ordinary publish routes, with its id in the body:
// it is taken hold of first (two devices can't send it twice) and removed once the post is made. A clear refusal gives
// it back as it was. Anything less clear (a timeout, a dropped connection, a server that stopped) gives it back marked
// "unsure": it may have gone out, so they're told to check before sending it again (Engineering, 23 Dec).
import type { Express, Request, RequestHandler, Response } from "express";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { hostPosts, savedPosts, type SavedPostRow } from "../shared/schema.js";
import { SAVED_UNSURE, SHOW_ASSET, savedPostForm, type SavedKind, type SavedPost } from "../shared/savedPost.js";

const MAX = 100;
/** Longer than a publish request can run: after this, whoever was sending it is gone. */
const SEND_LEASE_MS = 15 * 60_000;
const GOING = "This saved post is going out right now.";
const GONE = "This saved post was already posted or deleted, maybe on another device. Check your posts first. To post this copy too, press the button again.";

const me = (req: Request) => (getSessionEmail(req) ?? "").trim().toLowerCase();
const num = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
const now = () => new Date().toISOString();
const leaseCut = () => new Date(Date.now() - SEND_LEASE_MS).toISOString();
const isMine = (email: string, id: number) => and(eq(savedPosts.id, id), eq(savedPosts.email, email));
const isFree = eq(savedPosts.sendingAt, "");

function view(r: SavedPostRow): SavedPost {
  let form: unknown = {};
  try { form = JSON.parse(r.form); } catch { form = {}; }
  return { ...savedPostForm(form), id: r.id, kind: r.kind as SavedKind, refId: r.refId, mediaKey: r.mediaKey, unsure: r.unsure, createdAt: r.createdAt, updatedAt: r.updatedAt };
}

/** What it's a post of, when that's really theirs; else the reason. */
async function subject(email: string, b: Record<string, unknown>): Promise<{ kind: SavedKind; refId: number; mediaKey: string } | string> {
  if (b.kind === "photo") {
    const mediaKey = typeof b.mediaKey === "string" ? b.mediaKey : "";
    return mediaKey.length <= 300 && SHOW_ASSET.test(mediaKey) ? { kind: "photo", refId: 0, mediaKey } : "Upload the picture first.";
  }
  const refId = num(b.refId);
  const row = !refId ? undefined : b.kind === "clip" ? await storage.getClip(refId) : b.kind === "recording" ? await storage.getRecording(refId) : undefined;
  if (!row || row.email.trim().toLowerCase() !== email) return "That clip or episode isn't in your Library anymore.";
  return { kind: b.kind as SavedKind, refId, mediaKey: "" };
}

/**
 * The ones to show. A hold that ran out means the send stopped part way: if its post was made, the saved copy goes; if
 * we can't see one, it comes back marked unsure. One that's going out right now isn't listed.
 */
async function settled(rows: SavedPostRow[]): Promise<SavedPostRow[]> {
  const out: SavedPostRow[] = [];
  for (const r of rows) {
    if (!r.sendingAt) { out.push(r); continue; }
    if (r.sendingAt >= leaseCut()) continue;
    const held = and(eq(savedPosts.id, r.id), eq(savedPosts.sendingAt, r.sendingAt));
    const [went] = await db.select({ id: hostPosts.id }).from(hostPosts)
      .where(and(eq(hostPosts.email, r.email), eq(hostPosts.kind, r.kind), eq(hostPosts.refId, r.refId), eq(hostPosts.mediaKey, r.mediaKey), gte(hostPosts.createdAt, r.sendingAt), inArray(hostPosts.status, ["sent", "scheduled"]))).limit(1);
    if (went) { await db.delete(savedPosts).where(held); continue; }
    const [back] = await db.update(savedPosts).set({ sendingAt: "", unsure: true }).where(held).returning();
    if (back) out.push(back);
  }
  return out;
}

/**
 * Whether an answer from a publish route says for certain that nothing went out: anything short of a server error is
 * our own "no" before sending; a 502 is certain only when it carries the scheduler's own refusal (a 4xx, not a timeout).
 */
export function clearlyRefused(status: number, message: string): boolean {
  if (status < 500) return true;
  const m = message.match(/^Upload-Post couldn't post that \((4\d\d)\)/);
  return !!m && m[1] !== "408";
}

/** In front of the publish routes: a request with savedId takes hold of that saved post first. Without one, straight on. */
const fromSaved: RequestHandler = async (req, res, next) => {
  if (req.body?.savedId == null) return next();
  try {
    await schemaIsReady();
    const email = me(req), id = num(req.body.savedId);
    const kind: SavedKind = req.path.includes("/clips/") ? "clip" : req.path.includes("/recordings/") ? "recording" : "photo";
    // Theirs, this very clip or episode, nobody else sending it, and, if we weren't sure about it, they've been told.
    const [held] = await db.update(savedPosts).set({ sendingAt: now() })
      .where(and(isMine(email, id), isFree, eq(savedPosts.kind, kind), eq(savedPosts.refId, kind === "photo" ? 0 : num(req.params.id)), req.body.unsureOk === true ? undefined : eq(savedPosts.unsure, false))).returning();
    if (!held) {
      const [there] = await settled(await db.select().from(savedPosts).where(isMine(email, id)));
      if (there?.unsure) return void res.status(409).json({ message: SAVED_UNSURE, savedUnsure: true });
      const busy = !there && (await db.$count(savedPosts, isMine(email, id))) > 0;
      return void res.status(409).json(busy ? { message: GOING } : { message: GONE, savedGone: true });
    }
    // The routes answer with res.json either way: settle the saved copy first, then let the answer go. If the server
    // stops before that, the hold runs out and settled() above sorts it out.
    const answer = res.json.bind(res);
    let done = false;
    res.json = ((body: any): Response => {
      if (done) return answer(body);
      done = true;
      const mine = and(eq(savedPosts.id, held.id), eq(savedPosts.sendingAt, held.sendingAt));
      const went = res.statusCode < 400;
      const unsure = !went && !clearlyRefused(res.statusCode, String(body?.message ?? ""));
      const settle = async () => { if (went) await db.delete(savedPosts).where(mine); else await db.update(savedPosts).set({ sendingAt: "", ...(unsure ? { unsure: true } : {}) }).where(mine); };
      void settle().catch((e: Error) => console.error("Settling saved post", held.id, e.message)).finally(() => answer(unsure ? { ...body, message: SAVED_UNSURE, savedUnsure: true } : body));
      return res;
    }) as Response["json"];
    next();
  } catch (e) { next(e); }
};

/** Register before the publish routes: fromSaved has to run ahead of them. */
export function registerSavedPosts(app: Express, requireHostSession: RequestHandler): void {
  const PATH = "/api/host/saved-posts";
  app.post(["/api/host/posts/photo", "/api/host/clips/:id/publish", "/api/host/recordings/:id/publish"], requireHostSession, fromSaved);

  app.get(PATH, requireHostSession, async (req, res, next) => {
    try {
      await schemaIsReady();
      res.setHeader("Cache-Control", "no-store");
      const rows = await db.select().from(savedPosts).where(eq(savedPosts.email, me(req))).orderBy(desc(savedPosts.updatedAt), desc(savedPosts.id)).limit(MAX);
      res.json((await settled(rows)).map(view));
    } catch (e) { next(e); }
  });

  app.post(PATH, requireHostSession, async (req, res, next) => {
    try {
      await schemaIsReady();
      const email = me(req);
      const what = await subject(email, req.body ?? {});
      if (typeof what === "string") return void res.status(400).json({ message: what });
      if ((await db.$count(savedPosts, eq(savedPosts.email, email))) >= MAX) return void res.status(409).json({ message: `You have ${MAX} saved posts. Post or delete one first.` });
      const at = now();
      const [row] = await db.insert(savedPosts).values({ email, ...what, form: JSON.stringify(savedPostForm(req.body)), createdAt: at, updatedAt: at }).returning();
      res.status(201).json(view(row));
    } catch (e) { next(e); }
  });

  /** Save over it. What it's a post of never changes, and neither does "unsure": only sending or deleting it settles that. */
  app.put(`${PATH}/:id`, requireHostSession, async (req, res, next) => {
    try {
      await schemaIsReady();
      const email = me(req), id = num(req.params.id);
      const [row] = await db.update(savedPosts).set({ form: JSON.stringify(savedPostForm(req.body)), updatedAt: now() }).where(and(isMine(email, id), isFree)).returning();
      if (row) return void res.json(view(row));
      const there = await db.$count(savedPosts, isMine(email, id));
      res.status(there ? 409 : 404).json({ message: there ? GOING : "That saved post is gone." });
    } catch (e) { next(e); }
  });

  /** One that's already gone counts as deleted. */
  app.delete(`${PATH}/:id`, requireHostSession, async (req, res, next) => {
    try {
      await schemaIsReady();
      const email = me(req), id = num(req.params.id);
      await db.delete(savedPosts).where(and(isMine(email, id), isFree));
      if (await db.$count(savedPosts, isMine(email, id))) return void res.status(409).json({ message: GOING });
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
}
