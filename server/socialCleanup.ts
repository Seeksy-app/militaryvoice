// Upload-Post clean-up, for admins (Andrew via PM, 30 Nov 2026: "Go ahead and disconnect all of ours except for
// Rico and Frank, and my Next Mile"). One read and one action:
//   GET  /api/admin/social-profiles             who each of our Upload-Post profiles belongs to: email, show,
//                                               SmartLink and Pōstify plan
//   POST /api/admin/social-profiles/disconnect  { username }: deletes that profile at Upload-Post and clears the
//                                               account's connection here, so their pages read "not connected".
// Connecting again from Integrations makes the profile afresh (ensureUploadPostProfile, same mv-<id> name).
import type { Express, RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { bioPages, postifySubscriptions, podcasterProfiles, signups } from "../shared/schema.js";
import { deleteUploadPostProfile, isUploadPostConfigured } from "./uploadPost.js";

/** Never disconnected from here, whatever is asked: Riccoh and Frank. */
const NEVER = new Set(["mv-3", "mv-4"]);

export function registerSocialCleanup(app: Express, requireAdmin: RequestHandler) {
  const adminsOnly: RequestHandler = (req, res, next) =>
    (req as { studioHost?: unknown }).studioHost ? void res.status(403).json({ message: "Admins only." }) : next();

  app.get("/api/admin/social-profiles", requireAdmin, adminsOnly, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const profiles = await storage.listAllProfiles();
    const subs = await db.select().from(postifySubscriptions);
    const pages = await db.select({ email: bioPages.email, handle: bioPages.handle }).from(bioPages);
    const low = (s: string) => s.trim().toLowerCase();
    res.json({
      profiles: profiles
        .filter((p) => p.uploadPostUsername.trim() !== "")
        .map((p) => ({
          id: p.id,
          username: p.uploadPostUsername,
          email: p.email,
          show: p.podcastName,
          host: p.hostName,
          smartlink: pages.filter((b) => low(b.email) === low(p.email)).map((b) => b.handle).join(", "),
          plans: subs
            .filter((s) => low(s.email) === low(p.email))
            .map((s) => ({ plan: s.plan, status: s.status, paid: !!s.subscriptionId, periodEnd: s.periodEnd })),
        })),
    });
  });

  app.post("/api/admin/social-profiles/disconnect", requireAdmin, adminsOnly, async (req, res) => {
    const username = String(req.body?.username ?? "").trim();
    if (!username) return res.status(400).json({ message: "Which profile?" });
    if (NEVER.has(username)) return res.status(409).json({ message: `${username} is never disconnected from here.` });
    if (!isUploadPostConfigured()) return res.status(503).json({ message: "Upload-Post isn't set up." });
    let removed = true;
    try {
      await deleteUploadPostProfile(username);
    } catch (e) {
      // Already gone at Upload-Post still clears our side.
      if ((e as { status?: number }).status !== 404) return res.status(502).json({ message: (e as Error).message });
      removed = false;
    }
    const owners = await db.select({ email: podcasterProfiles.email }).from(podcasterProfiles).where(eq(podcasterProfiles.uploadPostUsername, username));
    for (const o of owners) {
      await storage.upsertProfile(o.email, { uploadPostUsername: "", socialAccounts: "" });
      await db.update(signups).set({ socialAccounts: "" }).where(eq(signups.email, o.email.trim().toLowerCase()));
    }
    console.log(`[social-cleanup] ${username}: ${removed ? "deleted at Upload-Post" : "already gone"}, cleared ${owners.map((o) => o.email).join(", ") || "no account"}`);
    res.json({ ok: true, username, deletedAtUploadPost: removed, cleared: owners.map((o) => o.email) });
  });
}
