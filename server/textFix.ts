/**
 * An admin corrects words in one Library recording's title or one podcast episode's notes, exactly where they stand (24 Dec
 * 2026: the old show's name in four recording titles, "ward winning" in an episode's notes). `from` must be there exactly
 * once. Nothing is made again, posted or told to anyone. To undo, send it the other way round. A dry run unless dryRun is false.
 *   POST /api/admin/text-fix { kind: "recording-title" | "episode-notes", id, from, to, dryRun }
 */
import type { Express, RequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { hostedEpisodes, recordings } from "../shared/schema.js";

/** The text with `from` changed to `to`, or why not. */
export function fixOnce(text: string, from: unknown, to: unknown): { text: string } | string {
  if (typeof from !== "string" || typeof to !== "string" || !from || from.length > 500 || to.length > 500 || from === to) return "Give the words as they are (from) and as they should be (to).";
  const n = text.split(from).length - 1;
  if (n !== 1) return n ? `Those words are there ${n} times: send more of the sentence.` : "Those words aren't there.";
  const next = text.replace(from, () => to);
  return next.trim() ? { text: next } : "That would leave it empty.";
}

export function registerTextFix(app: Express, requireAdmin: RequestHandler) {
  app.post("/api/admin/text-fix", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    await schemaIsReady();
    const b = req.body ?? {}, id = Number(b.id), title = b.kind === "recording-title";
    if ((!title && b.kind !== "episode-notes") || !Number.isSafeInteger(id) || id < 1 || id >= 2 ** 31) return res.status(400).json({ message: "Which text? kind and id." });
    const was = title
      ? (await db.select({ t: recordings.title }).from(recordings).where(eq(recordings.id, id)).limit(1))[0]?.t
      : (await db.select({ t: hostedEpisodes.description }).from(hostedEpisodes).where(eq(hostedEpisodes.id, id)).limit(1))[0]?.t;
    if (was == null) return res.status(404).json({ message: "Not found." });
    const next = fixOnce(was, b.from, b.to);
    if (typeof next === "string") return res.status(409).json({ message: `${next} Nothing was changed.` });
    const answer = { kind: b.kind, id, before: was, after: next.text };
    if (b.dryRun !== false) return res.json({ dryRun: true, ...answer });
    const took = title
      ? await db.update(recordings).set({ title: next.text }).where(and(eq(recordings.id, id), eq(recordings.title, was))).returning({ id: recordings.id })
      : await db.update(hostedEpisodes).set({ description: next.text }).where(and(eq(hostedEpisodes.id, id), eq(hostedEpisodes.description, was))).returning({ id: hostedEpisodes.id });
    if (!took.length) return res.status(409).json({ message: "It just changed. Nothing was changed." });
    res.json({ done: true, ...answer });
  });
}
