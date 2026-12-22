// Admin tools for YouTube, 22 Dec 2026 (Andrew in the Social chat: "Post a test to militaryvoices, you can use Riccohs clip").
//   GET  /api/admin/youtube-channels            the channels connected through OUR Google app: id + title, never a token
//   POST /api/admin/youtube-test                {accountId, hostPostId}: ONE unlisted upload of that post's clip to that channel through
//                                               our own Google app (videos.insert), read back; says whether YouTube locked it to private
//   POST /api/admin/youtube-test/delete         {accountId, videoId}: take the test video off again
//   POST /api/admin/host-posts/:id/youtube-hold {retryAt, approvedBy}: send that post's YouTube upload once, just after retryAt, through
//                                               the daily-limit hold (postReconcile.ts), for a post made before the hold existed
// Nothing here is reachable by a host. No token is ever returned or logged.
import type { Express, RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { youtubeAccounts, youtubeHolds, type PostResult } from "../shared/schema.js";
import { holdYoutubeFor } from "./postReconcile.js";
import { accessTokenFor as openToken } from "./youtubeToken.js";
import { tokenDeps, unitsToday } from "./youtubeUpload.js";
import { directBlocked, directSettingKey } from "../shared/youtubeDirect.js";

const MAX_BYTES = 120 * 1024 * 1024;

const accessTokenFor = (id: number, force = false) => openToken(id, tokenDeps, force);

/** The clip's video link for a post of ours (a clip post only). */
async function clipUrlOf(hostPostId: number): Promise<{ url: string; title: string; description: string; email: string } | null> {
  const post = await storage.getHostPost(hostPostId);
  if (!post || post.kind !== "clip") return null;
  const clip = await storage.getClip(post.refId);
  if (!clip) return null;
  const url = post.shape === "square" ? clip.squareUrl : post.shape === "wide" ? clip.url : clip.verticalUrl;
  return url ? { url, title: post.title, description: post.description, email: post.email } : null;
}

export function registerYoutubeAdmin(app: Express, requireAdmin: RequestHandler): void {
  app.get("/api/admin/youtube-channels", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const rows = await db.select().from(youtubeAccounts);
    res.json({ channels: rows.map((r) => ({ id: r.id, channelTitle: r.channelTitle, channelId: r.channelId, enabled: r.enabled, scope: r.scope })) });
  });

  /** The account's direct-upload switch. {email, on}. Off for everyone by default; Riccoh's profile can't be switched on. */
  app.get("/api/admin/social-youtube-direct", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = String(req.query.email ?? "").trim().toLowerCase();
    res.json({ on: !!email && (await storage.getSetting(directSettingKey(email))) === "1", unitsToday: await unitsToday() });
  });
  app.post("/api/admin/social-youtube-direct", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const profile = email ? await storage.getProfileByEmail(email) : null;
    if (!profile) return res.status(400).json({ message: "We don't have an account for that email." });
    const on = req.body?.on === true;
    if (on && directBlocked(profile.uploadPostUsername ?? "")) return res.status(400).json({ message: "That account publishes its own YouTube: direct upload can't be switched on for it." });
    if (on && !(await storage.getYoutubeAccount(email))) return res.status(400).json({ message: "Their YouTube channel isn't connected through our app yet." });
    await storage.setSetting(directSettingKey(email), on ? "1" : "");
    res.json({ on });
  });

  app.post("/api/admin/youtube-test", requireAdmin, async (req, res) => {
    const accountId = Number(req.body?.accountId);
    const hostPostId = Number(req.body?.hostPostId);
    try {
      let auth = await accessTokenFor(accountId);
      if (!auth) return res.status(404).json({ message: "No such connected channel." });
      // Is the saved token good, and whose channel is it? (1 unit.) A refused token is replaced once from the refresh token.
      const whoami = async (token: string) => fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: `Bearer ${token}` } });
      let me = await whoami(auth.token);
      if (me.status === 401) { auth = (await accessTokenFor(accountId, true)) ?? auth; me = await whoami(auth.token); }
      if (!me.ok) return res.status(502).json({ message: `YouTube won't accept this channel's sign-in (${me.status}). It needs to be connected again.`, detail: (await me.text()).slice(0, 300) });
      const mine = ((await me.json().catch(() => ({}))) as { items?: { id?: string; snippet?: { title?: string } }[] }).items?.[0];
      const expect = String(req.body?.expectChannelTitle ?? "");
      if (expect && mine?.snippet?.title !== expect) return res.status(409).json({ message: `That sign-in belongs to "${mine?.snippet?.title ?? "?"}", not "${expect}". Nothing uploaded.` });
      const clip = await clipUrlOf(hostPostId);
      if (!clip) return res.status(404).json({ message: "No clip behind that post." });
      const src = await fetch(clip.url);
      if (!src.ok) return res.status(502).json({ message: `Couldn't read the clip (${src.status}).` });
      const bytes = Buffer.from(await src.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_BYTES) return res.status(400).json({ message: "The clip is empty or too big for a test." });
      // 1. open the resumable upload: UNLISTED, because a private test can't show YouTube's lock.
      const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}`, "content-type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(bytes.length), "X-Upload-Content-Type": "video/mp4" },
        body: JSON.stringify({ snippet: { title: "MilitaryVoices upload test (to be deleted)", description: "Test of our own YouTube connection.", categoryId: "22" }, status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: false } }),
      });
      const session = init.headers.get("location");
      if (!init.ok || !session) return res.status(502).json({ message: `YouTube refused to start the upload (${init.status}).`, detail: (await init.text()).slice(0, 600) });
      // 2. the bytes
      const put = await fetch(session, { method: "PUT", headers: { "content-type": "video/mp4", "content-length": String(bytes.length) }, body: bytes });
      const made = (await put.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
      if (!put.ok || !made.id) return res.status(502).json({ message: `The upload failed (${put.status}).`, detail: made.error?.message ?? "" });
      // 3. read it back: did YouTube keep it unlisted, or lock it to private?
      const back = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(made.id)}`, { headers: { Authorization: `Bearer ${auth.token}` } });
      const status = ((await back.json().catch(() => ({}))) as { items?: { status?: Record<string, unknown> }[] }).items?.[0]?.status ?? {};
      const asked = "unlisted";
      res.json({ channel: mine?.snippet?.title ?? auth.channelTitle, videoId: made.id, asked, privacyStatus: status.privacyStatus, uploadStatus: status.uploadStatus, rejectionReason: status.rejectionReason ?? null, failureReason: status.failureReason ?? null, lockedToPrivate: status.privacyStatus !== asked, unitsUsed: 1600 + 2, bytes: bytes.length });
    } catch (err: any) {
      console.error("YouTube test upload failed:", err?.message);
      res.status(502).json({ message: err?.message ?? "The test failed." });
    }
  });

  app.post("/api/admin/youtube-test/delete", requireAdmin, async (req, res) => {
    try {
      const auth = await accessTokenFor(Number(req.body?.accountId));
      const videoId = String(req.body?.videoId ?? "");
      if (!auth || !videoId) return res.status(400).json({ message: "Need accountId and videoId." });
      const del = await fetch(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${auth.token}` } });
      res.json({ deleted: del.status === 204, status: del.status, unitsUsed: 50 });
    } catch (err: any) {
      res.status(502).json({ message: err?.message ?? "Couldn't delete it." });
    }
  });

  /**
   * Publish one clip post to a connected channel NOW through our own Google app, on the owner's word (approvedBy says where it was
   * said). One upload (videos.insert, about 1,600 units), privacy read back, the live link written onto the post, and any waiting
   * YouTube hold for that post closed so it can't go out a second time. Refuses a post whose YouTube already went out.
   */
  app.post("/api/admin/host-posts/:id/youtube-publish-now", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const accountId = Number(req.body?.accountId);
    const expect = String(req.body?.expectChannelTitle ?? "");
    const approvedBy = String(req.body?.approvedBy ?? "").trim().slice(0, 200);
    if (!approvedBy) return res.status(400).json({ message: "approvedBy: say where the owner said yes." });
    if (!expect) return res.status(400).json({ message: "expectChannelTitle: say which channel this is for." });
    try {
      const post = await storage.getHostPost(id);
      const clip = post ? await clipUrlOf(id) : null;
      if (!post || !clip) return res.status(404).json({ message: "No clip post with that id." });
      let results: PostResult[] = [];
      try { results = JSON.parse(post.results || "[]") as PostResult[]; } catch { results = []; }
      if (results.some((r) => r.platform === "youtube" && r.ok)) return res.status(409).json({ message: "That post's YouTube already went out. Nothing sent." });
      let auth = await accessTokenFor(accountId);
      if (!auth) return res.status(404).json({ message: "No such connected channel." });
      const whoami = async (token: string) => fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: `Bearer ${token}` } });
      let me = await whoami(auth.token);
      if (me.status === 401) { auth = (await accessTokenFor(accountId, true)) ?? auth; me = await whoami(auth.token); }
      if (!me.ok) return res.status(502).json({ message: `YouTube won't accept this channel's sign-in (${me.status}).` });
      const mine = ((await me.json().catch(() => ({}))) as { items?: { snippet?: { title?: string } }[] }).items?.[0];
      if (mine?.snippet?.title !== expect) return res.status(409).json({ message: `That sign-in belongs to "${mine?.snippet?.title ?? "?"}", not "${expect}". Nothing uploaded.` });
      if (req.body?.dryRun === true) return res.json({ dryRun: true, channel: mine?.snippet?.title, title: clip.title, descriptionChars: clip.description.length });
      const src = await fetch(clip.url);
      if (!src.ok) return res.status(502).json({ message: `Couldn't read the clip (${src.status}).` });
      const bytes = Buffer.from(await src.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_BYTES) return res.status(400).json({ message: "The clip is empty or too big for this tool." });
      const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}`, "content-type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(bytes.length), "X-Upload-Content-Type": "video/mp4" },
        body: JSON.stringify({ snippet: { title: clip.title.slice(0, 100), description: clip.description.slice(0, 5000), categoryId: "22" }, status: { privacyStatus: "public", selfDeclaredMadeForKids: false } }),
      });
      const session = init.headers.get("location");
      if (!init.ok || !session) return res.status(502).json({ message: `YouTube refused to start the upload (${init.status}).`, detail: (await init.text()).slice(0, 400) });
      const put = await fetch(session, { method: "PUT", headers: { "content-type": "video/mp4", "content-length": String(bytes.length) }, body: bytes });
      const made = (await put.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
      if (!put.ok || !made.id) return res.status(502).json({ message: `The upload failed (${put.status}).`, detail: made.error?.message ?? "" });
      const back = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(made.id)}`, { headers: { Authorization: `Bearer ${auth.token}` } });
      const status = ((await back.json().catch(() => ({}))) as { items?: { status?: Record<string, unknown> }[] }).items?.[0]?.status ?? {};
      const url = `https://www.youtube.com/watch?v=${made.id}`;
      const done: PostResult = { platform: "youtube", ok: true, url, error: "", at: new Date().toISOString() };
      results = results.some((r) => r.platform === "youtube") ? results.map((r) => (r.platform === "youtube" ? done : r)) : [...results, done];
      await storage.updateHostPost(id, { results: JSON.stringify(results), status: "sent", error: "" });
      await db.update(youtubeHolds).set({ state: "done", retryAt: "", updatedAt: new Date().toISOString() }).where(eq(youtubeHolds.hostPostId, id));
      console.log(`YouTube publish-now hp-${id} -> ${mine?.snippet?.title}: ${made.id} (${approvedBy})`);
      res.json({ ok: true, channel: mine?.snippet?.title, videoId: made.id, url, privacyStatus: status.privacyStatus, uploadStatus: status.uploadStatus, rejectionReason: status.rejectionReason ?? null, unitsUsed: 1602, bytes: bytes.length });
    } catch (err: any) {
      console.error("YouTube publish-now failed:", err?.message);
      res.status(502).json({ message: err?.message ?? "It failed." });
    }
  });

  /** Send one post's YouTube upload once after `retryAt`, on the owner's word (approvedBy says where it was said). */
  app.post("/api/admin/host-posts/:id/youtube-hold", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const retryAt = new Date(String(req.body?.retryAt ?? "")).getTime();
    const approvedBy = String(req.body?.approvedBy ?? "").trim().slice(0, 200);
    if (!Number.isFinite(retryAt) || retryAt < Date.now() + 60_000) return res.status(400).json({ message: "retryAt must be a time in the future." });
    if (!approvedBy) return res.status(400).json({ message: "approvedBy: say where the owner said yes." });
    const post = await storage.getHostPost(id);
    const clip = post ? await clipUrlOf(id) : null;
    if (!post || !clip) return res.status(404).json({ message: "No clip post with that id." });
    const profile = await storage.getProfileByEmail(post.email);
    if (!profile?.uploadPostUsername) return res.status(400).json({ message: "They have no connected accounts." });
    if (req.body?.dryRun === true) return res.json({ dryRun: true, username: profile.uploadPostUsername, title: clip.title, descriptionChars: clip.description.length, retryAt: new Date(retryAt).toISOString() });
    await holdYoutubeFor(id, { username: profile.uploadPostUsername, platforms: ["youtube"], videoUrl: clip.url, title: clip.title, description: clip.description || undefined, externalId: `hp-${id}`, approvedBy }, new Date(retryAt).toISOString());
    // Show the host what is happening: YouTube waiting, the other platforms as they went out.
    let results: PostResult[] = [];
    try { results = JSON.parse(post.results || "[]") as PostResult[]; } catch { results = []; }
    const wait: PostResult = { platform: "youtube", ok: false, url: "", error: "", at: new Date().toISOString(), waiting: true, retryAt: new Date(retryAt).toISOString() };
    results = results.some((r) => r.platform === "youtube") ? results.map((r) => (r.platform === "youtube" ? wait : r)) : [...results, wait];
    await storage.updateHostPost(id, { results: JSON.stringify(results), status: "sent", error: "" });
    res.json({ ok: true, hostPostId: id, goesOutAfter: new Date(retryAt).toISOString() });
  });
}
