/**
 * An admin sets where one recording's voiced card video starts, in seconds (24 Dec 2026: Joe Polish's opens on a false
 * start, Rodney Magallan's on the end of a sentence before the show). The card and the words stay; the video is made with
 * what is before that left out, as a new private Library copy. The recording and any earlier copy are untouched, nothing
 * is published or posted, and its owner gets no push. Body { startSec: 0 to 120, dryRun }: a dry run unless dryRun is false.
 */
import type { Express, RequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { recordings } from "../shared/schema.js";

export const START_MAX = 120;
type Edit = Record<string, unknown> & { status?: string; voiced?: unknown; trimStart?: number };

/** The edit to make, or why not. Only a voiced one that is waiting or finished: never one being made now, or cut by hand. */
export function withStart(text: string, startSec: unknown, at: string): Edit | string {
  if (typeof startSec !== "number" || !Number.isFinite(startSec) || startSec < 0 || startSec > START_MAX) return `startSec is the second it starts at: 0 to ${START_MAX}.`;
  let e: Edit | null = null;
  try { e = JSON.parse(text || "null") as Edit | null; } catch { e = null; }
  if (!e?.voiced) return "That recording has no voiced card video.";
  if (e.status !== "queued" && e.status !== "done") return "Its video is being made now. Try again when it's done.";
  if (Array.isArray(e.cuts) && e.cuts.length) return "That one was cut by hand, so its start isn't changed here.";
  const start = Math.round(startSec * 100) / 100;
  if ((e.trimStart ?? 0) === start) return "It already starts there.";
  const { resultId: _made, error: _error, ...rest } = e;
  return { ...rest, trimStart: start, quiet: true, status: "queued", at };
}

export function registerEditStart(app: Express, requireAdmin: RequestHandler) {
  app.post("/api/admin/recordings/:id/edit-start", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const id = Number(req.params.id);
    await schemaIsReady();
    const [r] = Number.isSafeInteger(id) && id > 0 ? await db.select({ edit: recordings.episodeEdit, status: recordings.status }).from(recordings).where(eq(recordings.id, id)).limit(1) : [];
    if (!r || r.status !== "Ready") return res.status(404).json({ message: "No such recording." });
    const next = withStart(r.edit ?? "", req.body?.startSec, new Date().toISOString());
    if (typeof next === "string") return res.status(409).json({ message: next });
    const answer = { recordingId: id, startSec: next.trimStart };
    if (req.body?.dryRun !== false) return res.json({ dryRun: true, ...answer });
    // Only if nothing changed it in between (the worker taking it, or its owner).
    const took = await db.update(recordings).set({ episodeEdit: JSON.stringify(next) }).where(and(eq(recordings.id, id), eq(recordings.episodeEdit, r.edit))).returning({ id: recordings.id });
    if (!took.length) return res.status(409).json({ message: "It just changed. Look again." });
    res.json({ queued: true, ...answer });
  });
}
