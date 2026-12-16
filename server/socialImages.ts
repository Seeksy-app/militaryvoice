// Images (16 Dec 2026, Andrew: "Yes, build it"): a creator's saved pictures, in Social → Create → Images beside
// Clips and Episodes. Picking one opens the normal post window with its caption filled in. A picture they upload
// to post is kept here too, so nothing they put up has to be found again. We can also put pictures here for them
// (the admin route), e.g. the Season 4 graphics made for Riccoh.
//
// Kept per account in site_settings "social:images:<email>" (JSON, newest first). The files are R2 keys under
// show-assets/, the same place a photo post's picture goes, so posting one is the existing photo post.
import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import { storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { signedRecordingDownload, signedRecordingUpload, signedRecordingUrl } from "./recordingStorage.js";

export type SocialImage = { id: string; storageKey: string; title: string; caption: string; createdAt: string };

const KEY_RE = /^show-assets\/[\w.-]+$/;
const settingKey = (email: string) => `social:images:${email.trim().toLowerCase()}`;
const str = (v: unknown, n: number) => (typeof v === "string" ? v : "").trim().slice(0, n);
const MAX = 300;

export async function listSocialImages(email: string): Promise<SocialImage[]> {
  try { return JSON.parse((await storage.getSetting(settingKey(email))) || "[]") as SocialImage[]; } catch { return []; }
}
async function save(email: string, list: SocialImage[]): Promise<void> {
  await storage.setSetting(settingKey(email), JSON.stringify(list.slice(0, MAX)));
}
async function addImage(email: string, x: { storageKey: string; title: string; caption: string }): Promise<SocialImage> {
  const list = await listSocialImages(email);
  // The same file twice (a re-pick, a retry) is one image.
  const had = list.find((i) => i.storageKey === x.storageKey);
  if (had) return had;
  const img: SocialImage = { id: crypto.randomBytes(6).toString("hex"), storageKey: x.storageKey, title: x.title || "Picture", caption: x.caption, createdAt: new Date().toISOString() };
  await save(email, [img, ...list]);
  return img;
}
/**
 * The saved file's name: the title (cut at a word, about 60 letters), then the name the file was uploaded with,
 * so the three sizes of one graphic don't all save as the same name. "Back for Season 4 (riccoh-s4-a-square).png"
 */
export function downloadName(img: Pick<SocialImage, "storageKey" | "title">): string {
  const file = img.storageKey.split("/").pop() ?? "";
  const original = file.replace(/^\d+-[0-9a-f]{12}-/, "");
  const dot = original.lastIndexOf(".");
  const ext = dot > 0 ? original.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") || "png" : "png";
  const stem = dot > 0 ? original.slice(0, dot) : original;
  let title = img.title.replace(/[\u0000-\u001f"\\/:*?<>|]+/g, " ").replace(/\s+/g, " ").trim();
  if (title.length > 60) {
    title = title.slice(0, 60).replace(/\s+\S*$/, "");
    // Not "…UnBelievable with": a cut title ends on a word that means something.
    while (/\s(a|an|and|at|by|for|in|of|on|or|the|to|with)$/i.test(title)) title = title.replace(/\s+\S+$/, "");
  }
  title = title.replace(/[\s.,;!-]+$/, "");
  const same = stem.toLowerCase() === title.toLowerCase() || stem.toLowerCase() === "image" || !stem;
  return `${title || stem || "picture"}${title && !same ? ` (${stem})` : ""}.${ext}`;
}
const me = (req: Parameters<RequestHandler>[0]) => (getSessionEmail(req) ?? "").trim().toLowerCase();

export function registerSocialImages(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler): void {
  app.get("/api/host/social-images", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    // storageKey goes back so picking one posts it the way an uploaded picture is posted (/api/host/posts/photo).
    res.json((await listSocialImages(me(req))).map(({ id, storageKey, title, caption, createdAt }) => ({ id, storageKey, title, caption, createdAt, url: `/api/host/social-images/${id}/file` })));
  });

  /** The picture itself: a redirect to a fresh signed link. */
  app.get("/api/host/social-images/:id/file", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const img = (await listSocialImages(me(req))).find((i) => i.id === req.params.id);
    if (!img) return res.status(404).end();
    res.redirect(302, await signedRecordingUrl(img.storageKey, 3600));
  });

  /** Save it to their computer or phone: the original file, full size, as an attachment named from the title. */
  app.get("/api/host/social-images/:id/download", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const img = (await listSocialImages(me(req))).find((i) => i.id === req.params.id);
    if (!img) return res.status(404).end();
    res.redirect(302, await signedRecordingDownload(img.storageKey, downloadName(img), 3600));
  });

  /** Keep a picture they uploaded (Upload new keeps every picture here). */
  app.post("/api/host/social-images", requireHostSession, async (req, res) => {
    const storageKey = str(req.body?.storageKey, 300);
    if (!KEY_RE.test(storageKey)) return res.status(400).json({ message: "Upload the picture first." });
    const img = await addImage(me(req), { storageKey, title: str(req.body?.title, 160), caption: str(req.body?.caption, 2200) });
    res.json({ id: img.id, storageKey: img.storageKey });
  });

  /** Take it out of Images. The file stays: a post made from it still shows it. */
  app.delete("/api/host/social-images/:id", requireHostSession, async (req, res) => {
    const email = me(req);
    await save(email, (await listSocialImages(email)).filter((i) => i.id !== req.params.id));
    res.json({ ok: true });
  });

  // ---- Admin: put pictures in someone's Images (nothing is posted or sent) ----
  app.post("/api/admin/social-images/upload-url", requireAdmin, async (req, res) => {
    const name = str(req.body?.fileName, 80).replace(/[^a-zA-Z0-9._-]/g, "_") || "image.png";
    const key = `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
    try { res.json({ uploadUrl: signedRecordingUpload(key), storageKey: key }); }
    catch { res.status(502).json({ message: "Couldn't start the upload." }); }
  });
  app.post("/api/admin/social-images", requireAdmin, async (req, res) => {
    const email = str(req.body?.email, 200).toLowerCase();
    const storageKey = str(req.body?.storageKey, 300);
    if (!(await storage.getProfileByEmail(email))) return res.status(400).json({ message: "We don't have an account for that email." });
    if (!KEY_RE.test(storageKey)) return res.status(400).json({ message: "Upload the picture first." });
    res.json(await addImage(email, { storageKey, title: str(req.body?.title, 160), caption: str(req.body?.caption, 2200) }));
  });
  app.get("/api/admin/social-images", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await listSocialImages(str(req.query.email, 200)));
  });
}
