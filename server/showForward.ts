/**
 * An admin closes a show whose episodes have all moved to another show of the same owner (Andrew, 24 Dec 2026: Devil Dawg
 * Double Dare became The Warriors' Voice). Its feed then forwards to the other show's, its page opens the other show's
 * page, and it is archived. Nothing is deleted, and nobody is told. Undo puts it back here, but an app that followed the
 * forward may keep reading the new feed. A dry run unless dryRun is false.
 *   POST /api/admin/hosted-shows/:id/forward { toShowId, dryRun }   |   { undo: true, dryRun }
 */
import type { Express, RequestHandler } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, schemaIsReady, inTransaction } from "./storage.js";
import { hostedEpisodes, hostedShows, type HostedShowRow } from "../shared/schema.js";
import { FEED_ORIGIN } from "./origins.js";
import { readSetting, writeSetting } from "./settingClaim.js";

const feedOf = (slug: string) => `${FEED_ORIGIN}/feed/${slug}`;
const key = (id: number) => `show-forward:${id}`;

/** The show here that a closed one forwards to, or null: it's open, or it moved to another host. */
export async function forwardedTo(s: Pick<HostedShowRow, "newFeedUrl" | "email">): Promise<HostedShowRow | null> {
  const slug = s.newFeedUrl.startsWith(`${FEED_ORIGIN}/feed/`) ? s.newFeedUrl.slice(FEED_ORIGIN.length + 6) : "";
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const [to] = await db.select().from(hostedShows).where(eq(hostedShows.slug, slug)).limit(1);
  return to && !to.newFeedUrl && to.email.trim().toLowerCase() === s.email.trim().toLowerCase() ? to : null;
}

export function registerShowForward(app: Express, requireAdmin: RequestHandler) {
  app.post("/api/admin/hosted-shows/:id/forward", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    await schemaIsReady();
    const id = Number(req.params.id), toId = Number(req.body?.toShowId), undo = req.body?.undo === true, dry = req.body?.dryRun !== false;
    const good = (n: number) => Number.isSafeInteger(n) && n > 0;
    const out = await inTransaction(async (tx): Promise<{ status: number; body: object }> => {
      const no = (status: number, message: string) => ({ status, body: { message: `${message} Nothing was changed.` } });
      if (!good(id) || (!undo && !good(toId))) return no(400, "Which show, and which show to forward to?");
      const rows = (await tx.select().from(hostedShows).where(inArray(hostedShows.id, undo ? [id] : [id, toId])).orderBy(hostedShows.id).for("update")) as HostedShowRow[];
      const from = rows.find((s) => s.id === id), to = rows.find((s) => s.id === toId);
      if (!from) return no(404, "No such show.");
      const at = new Date().toISOString();
      if (undo) {
        let was: { before: { newFeedUrl: string; archivedAt: string }; after: { newFeedUrl: string; archivedAt: string } } | null = null;
        try { was = JSON.parse((await readSetting(tx, key(id), true)) || "null"); } catch { was = null; }
        if (!was) return no(404, "That show wasn't forwarded here.");
        if (from.newFeedUrl !== was.after.newFeedUrl || from.archivedAt !== was.after.archivedAt) return no(409, "That show changed since.");
        const body = { show: { id, title: from.title }, forwardsTo: was.before.newFeedUrl, archived: !!was.before.archivedAt };
        if (dry) return { status: 200, body: { dryRun: true, ...body } };
        await tx.update(hostedShows).set({ ...was.before, updatedAt: at }).where(eq(hostedShows.id, id));
        await writeSetting(tx, key(id), "");
        return { status: 200, body: { undone: true, ...body } };
      }
      if (id === toId) return no(400, "Those are the same show.");
      if (!to) return no(404, "No such show to forward to.");
      if (from.email.trim().toLowerCase() !== to.email.trim().toLowerCase()) return no(409, "Those two shows have different owners.");
      if (from.newFeedUrl) return no(409, `"${from.title}" already forwards.`);
      if (to.newFeedUrl || to.archivedAt) return no(409, `"${to.title}" isn't open.`);
      const left = await tx.select({ id: hostedEpisodes.id }).from(hostedEpisodes).where(eq(hostedEpisodes.showId, id));
      if (left.length) return no(409, `"${from.title}" still has ${left.length} episode${left.length === 1 ? "" : "s"}.`);
      const after = { newFeedUrl: feedOf(to.slug), archivedAt: from.archivedAt || at };
      const body = { show: { id, title: from.title }, to: { id: toId, title: to.title }, feed: feedOf(from.slug), forwardsTo: after.newFeedUrl, archived: true };
      if (dry) return { status: 200, body: { dryRun: true, ...body } };
      await writeSetting(tx, key(id), JSON.stringify({ at, before: { newFeedUrl: from.newFeedUrl, archivedAt: from.archivedAt }, after }));
      await tx.update(hostedShows).set({ ...after, updatedAt: at }).where(and(eq(hostedShows.id, id)));
      return { status: 200, body: { done: true, ...body } };
    });
    res.status(out.status).json(out.body);
  });
}
