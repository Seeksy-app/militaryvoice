// "Facebook off" for one account (PM for Andrew, 18 Dec 2026: Riccoh doesn't want his Parade Deck Facebook Page, and
// it kept coming back). While it's on:
//  - his connect page (Social → Manage) doesn't offer Facebook, so signing in with Meta can't bring the Page back;
//  - Facebook is left out of his connected accounts, so the post window, Social Images, Pōstify and GTM never tick it;
//  - the posting routes drop it even if a request names it;
//  - a Facebook part of an older post shows as a muted "off" in his Social history, never a red "failed".
// Admin-set for now. Kept in site_settings "social:facebook-off:<email>" ("1" = on).
import type { Express, RequestHandler } from "express";
import { storage } from "./storage.js";
import { registerYoutubeAdmin } from "./youtubeAdmin.js";

const settingKey = (email: string) => `social:facebook-off:${email.trim().toLowerCase()}`;

export async function facebookOff(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  try { return (await storage.getSetting(settingKey(email))) === "1"; } catch { return false; }
}

/** Their platforms without Facebook when it's off for them. */
export async function dropFacebookIfOff<T extends string>(email: string | null | undefined, platforms: T[]): Promise<T[]> {
  return (await facebookOff(email)) ? platforms.filter((p) => p !== "facebook") : platforms;
}

/** Their connected accounts without Facebook when it's off for them. */
export async function accountsWithoutFacebookIfOff<T extends { platform: string }>(email: string | null | undefined, accounts: T[]): Promise<T[]> {
  return (await facebookOff(email)) ? accounts.filter((a) => a.platform !== "facebook") : accounts;
}

export function registerFacebookOff(app: Express, requireAdmin: RequestHandler): void {
  // The admin YouTube tools (youtubeAdmin.ts) are registered here, so routes.ts needs no second line.
  registerYoutubeAdmin(app, requireAdmin);
  app.get("/api/admin/social-facebook-off", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ off: await facebookOff(String(req.query.email ?? "")) });
  });
  /** {email, off}: nothing is posted, cancelled or sent; their next connect page and posts follow it. */
  app.post("/api/admin/social-facebook-off", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (!email || !(await storage.getProfileByEmail(email))) return res.status(400).json({ message: "We don't have an account for that email." });
    await storage.setSetting(settingKey(email), req.body?.off === true ? "1" : "");
    res.json({ off: await facebookOff(email) });
  });
}
