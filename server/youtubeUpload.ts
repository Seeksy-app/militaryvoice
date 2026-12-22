// Direct YouTube upload through our own Google app (22 Dec 2026, PM for Andrew: Upload-Post's YouTube quota is shared by all
// its customers; ours is our own). Behind a per-account switch, OFF for everyone; the profiles in NO_AUTO_YOUTUBE (Riccoh) never.
//
//  decide()   called by publishVideo for a post that includes YouTube: switch on + channel connected through our app + room in
//             today's units + not "next open slot" -> YouTube goes our way; every other platform goes to Upload-Post as always.
//  enqueue()  once the other platforms went out: a youtube_uploads row (one per post).
//  runYoutubeUploads()  the 5-minute job: ONE upload a run, in 16 MiB chunks of the (Range-fetched) video, resumable across runs.
//             Done: reads the privacy back, adds thumbnail / playlist / captions (best effort), writes the live link on the post.
//             Any trouble (quota, sign-in, 3 failed tries): sends that YouTube upload through Upload-Post instead, with the
//             daily-limit hold behind it, so a post is never lost to this path.
import { asc, eq, inArray } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { youtubeAccounts, youtubeUploads, type PostResult, type YoutubeUploadRow } from "../shared/schema.js";
import { type PublishVideoInput } from "./uploadPost.js";
import { refreshAccessToken } from "./youtube.js";
import { accessTokenFor as openToken, type TokenDeps } from "./youtubeToken.js";
import { holdYoutubeFor } from "./postReconcile.js";
import { AFTER_RESET_MS, nextPacificMidnight } from "../shared/youtubeHold.js";
import { COST, contentRange, directBlocked, directSettingKey, hasRoom, lockedToPrivate, nextRange, pacificDay, receivedFrom, unitsFor, unitsSettingKey, videoBody, DIRECT_BUDGET } from "../shared/youtubeDirect.js";

const MAX_TRIES = 3;
/** One run's working time: the job's function has 300 s. */
const RUN_MS = 150_000;
/** A "post now" upload gets this long inside the request; whatever is left continues in the 5-minute job. */
const INLINE_MS = 90_000;
const nowIso = () => new Date().toISOString();

/** A connected channel's sign-in, opened through storage (sealed at rest) and renewed through storage. */
export const tokenDeps: TokenDeps = {
  emailOf: async (id) => (await db.select({ email: youtubeAccounts.email }).from(youtubeAccounts).where(eq(youtubeAccounts.id, id)).limit(1))[0]?.email ?? null,
  getAccount: (email) => storage.getYoutubeAccount(email),
  saveAccount: (email, patch) => storage.upsertYoutubeAccount(email, patch),
  refresh: refreshAccessToken,
};

export async function unitsToday(now = Date.now()): Promise<number> {
  return Number(await storage.getSetting(unitsSettingKey(pacificDay(now))).catch(() => "0")) || 0;
}
async function addUnits(n: number, now = Date.now()): Promise<void> {
  await storage.setSetting(unitsSettingKey(pacificDay(now)), String((await unitsToday(now)) + n));
}

const extrasOf = (p: PublishVideoInput) => ({ thumbnail: !!(p.youtube?.thumbnailUrl || p.thumbnailUrl), captions: !!p.youtube?.subtitleUrl, playlist: !!p.youtube?.playlistId });

/**
 * Andrew, 22 Dec 2026: "If they post now and we're out of upload quota, then we should use YouTube. If they schedule... they might as
 * well just use Upload-Post." So a post made NOW goes to Upload-Post first; when YouTube's shared daily limit stops its YouTube part
 * (postReconcile.ts sees the error and holds it), the 5-minute job calls this: the held upload goes through our own app at once, if the
 * channel is connected through our app, the account's switch isn't off, it isn't Riccoh's profile and there is room under 9,000 units.
 * False = not done, the hold carries on to the reset as before. Scheduled posts and the queue never come here.
 */
export async function sendHeldDirect(hostPostId: number, input: PublishVideoInput): Promise<boolean> {
  if (!input.videoUrl || directBlocked(input.username)) return false;
  const post = await storage.getHostPost(hostPostId);
  if (!post || post.scheduledAt) return false; // only a post made now
  const email = post.email.trim().toLowerCase();
  if ((await storage.getSetting(directSettingKey(email))) === "off") return false; // an admin can turn one account off
  const acct = await storage.getYoutubeAccount(email);
  if (!acct || acct.enabled === false) return false;
  const cost = unitsFor(extrasOf(input));
  if (!hasRoom(await unitsToday(), cost)) return false;
  const [had] = await db.select({ id: youtubeUploads.id }).from(youtubeUploads).where(eq(youtubeUploads.hostPostId, hostPostId)).limit(1);
  if (had) return false;
  const ins = await db.insert(youtubeUploads).values({ hostPostId, email, payload: JSON.stringify(input), state: "queued", units: cost, createdAt: nowIso(), updatedAt: nowIso() }).onConflictDoNothing().returning({ id: youtubeUploads.id });
  if (!ins.length) return false;
  await addUnits(cost);
  // Starts now: a clip fits in this run; the rest of a big file goes on in the 5-minute job.
  const [row] = await db.select().from(youtubeUploads).where(eq(youtubeUploads.id, ins[0].id)).limit(1);
  if (row) await work(row, INLINE_MS).catch((e) => console.warn(`YouTube direct hp-${hostPostId}:`, (e as Error).message));
  return true;
}

// ---- the job ---------------------------------------------------------------------------------------------------------------

async function sizeOf(url: string): Promise<number> {
  const r = await fetch(url, { headers: { Range: "bytes=0-0" } });
  const cr = /\/(\d+)\s*$/.exec(r.headers.get("content-range") ?? "");
  if (r.status === 206 && cr) return Number(cr[1]);
  const len = Number(r.headers.get("content-length") ?? 0);
  if (r.status === 200 && len > 0) return len;
  throw new Error(`Couldn't read the video's size (${r.status}).`);
}
async function slice(url: string, start: number, end: number, total: number): Promise<Buffer> {
  const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
  if (r.status === 206) return Buffer.from(await r.arrayBuffer());
  if (r.status === 200 && total <= 64 * 1024 * 1024) return Buffer.from(await r.arrayBuffer()).subarray(start, end + 1); // a host that ignores Range
  throw new Error(`Couldn't read part of the video (${r.status}).`);
}

class Fatal extends Error {}

async function startSession(p: PublishVideoInput, token: string, total: number, now: number): Promise<string> {
  const body = videoBody({ title: p.youtube?.title || p.title, description: p.youtube?.description || p.description, tags: p.youtube?.tags, privacyStatus: p.youtube?.privacyStatus, madeForKids: p.youtube?.madeForKids, scheduledDate: p.scheduledDate }, now);
  const q = new URLSearchParams({ uploadType: "resumable", part: "snippet,status" });
  if (p.youtube?.notifySubscribers !== undefined) q.set("notifySubscribers", String(p.youtube.notifySubscribers));
  const init = await fetch(`https://www.googleapis.com/upload/youtube/v3/videos?${q}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(total), "X-Upload-Content-Type": "video/mp4" },
    body: JSON.stringify({ snippet: body.snippet, status: body.status }),
  });
  const loc = init.headers.get("location");
  if (!init.ok || !loc) {
    const t = (await init.text()).slice(0, 400);
    if (init.status === 401 || init.status === 403) throw new Fatal(`YouTube refused the upload (${init.status}): ${t}`);
    throw new Error(`YouTube wouldn't start the upload (${init.status}).`);
  }
  return loc;
}

/** Ask YouTube how much of the video it already has. */
async function received(session: string, total: number): Promise<{ done: boolean; sent: number; id: string }> {
  const r = await fetch(session, { method: "PUT", headers: { "Content-Range": `bytes */${total}`, "content-length": "0" } });
  if (r.status === 308) return { done: false, sent: receivedFrom(r.headers.get("range")), id: "" };
  if (r.ok) return { done: true, sent: total, id: ((await r.json().catch(() => ({}))) as { id?: string }).id ?? "" };
  throw new Error(`Couldn't ask YouTube about the upload (${r.status}).`);
}

/** Thumbnail, playlist and captions: each best effort, a failure never loses the video. Returns the units spent. */
async function extras(p: PublishVideoInput, token: string, videoId: string): Promise<number> {
  let spent = 0;
  const auth = { Authorization: `Bearer ${token}` };
  const thumb = p.youtube?.thumbnailUrl || p.thumbnailUrl;
  if (thumb) {
    try {
      const img = await fetch(thumb);
      if (img.ok) {
        const r = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, { method: "POST", headers: { ...auth, "content-type": img.headers.get("content-type") || "image/jpeg" }, body: Buffer.from(await img.arrayBuffer()) });
        spent += COST.thumbnail;
        if (!r.ok) console.warn("YouTube thumbnail:", r.status);
      }
    } catch (e) { console.warn("YouTube thumbnail:", (e as Error).message); }
  }
  if (p.youtube?.playlistId) {
    try {
      const r = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ snippet: { playlistId: p.youtube.playlistId, resourceId: { kind: "youtube#video", videoId } } }) });
      spent += COST.playlist;
      if (!r.ok) console.warn("YouTube playlist:", r.status);
    } catch (e) { console.warn("YouTube playlist:", (e as Error).message); }
  }
  if (p.youtube?.subtitleUrl) {
    try {
      const srt = await fetch(p.youtube.subtitleUrl);
      if (srt.ok) {
        const boundary = `mv${Date.now()}`;
        const meta = JSON.stringify({ snippet: { videoId, language: p.youtube.subtitleLanguage || "en", name: p.youtube.subtitleName || "English", isDraft: false } });
        const body = Buffer.concat([
          Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
          Buffer.from(await srt.arrayBuffer()),
          Buffer.from(`\r\n--${boundary}--`),
        ]);
        const r = await fetch("https://www.googleapis.com/upload/youtube/v3/captions?uploadType=multipart&part=snippet", { method: "POST", headers: { ...auth, "content-type": `multipart/related; boundary=${boundary}` }, body });
        spent += COST.captions;
        if (!r.ok) console.warn("YouTube captions:", r.status);
      }
    } catch (e) { console.warn("YouTube captions:", (e as Error).message); }
  }
  return spent;
}

/** Write a post's YouTube result onto the post (the Social screen reads these). */
async function writeResult(hostPostId: number, r: PostResult): Promise<void> {
  const post = await storage.getHostPost(hostPostId);
  if (!post) return;
  let results: PostResult[] = [];
  try { results = JSON.parse(post.results || "[]") as PostResult[]; } catch { results = []; }
  results = results.some((x) => x.platform === "youtube") ? results.map((x) => (x.platform === "youtube" ? r : x)) : [...results, r];
  await storage.updateHostPost(hostPostId, { results: JSON.stringify(results), status: "sent", error: "" });
}

/**
 * Our own app couldn't send it: back to the daily-limit hold, which sends it through Upload-Post just after the limit starts over
 * (the reason we came here was that Upload-Post's limit was used up). The post says when.
 */
async function fallback(row: YoutubeUploadRow, why: string): Promise<void> {
  console.warn(`YouTube direct hp-${row.hostPostId} -> the daily-limit hold: ${why}`);
  let payload: PublishVideoInput | null = null;
  try { payload = JSON.parse(row.payload) as PublishVideoInput; } catch { payload = null; }
  if (!payload) {
    await db.update(youtubeUploads).set({ state: "failed", error: "Couldn't read the saved upload.", updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
    return;
  }
  try {
    const retryAt = new Date(nextPacificMidnight(Date.now()) + AFTER_RESET_MS).toISOString();
    await holdYoutubeFor(row.hostPostId, { ...payload, platforms: ["youtube"], addToQueue: false, scheduledDate: undefined, directTried: true }, retryAt);
    await writeResult(row.hostPostId, { platform: "youtube", ok: false, url: "", error: "", at: nowIso(), waiting: true, retryAt });
    await db.update(youtubeUploads).set({ state: "fallback", error: why.slice(0, 300), updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
  } catch (e) {
    const msg = `Couldn't send that to YouTube: ${(e as Error).message}`.slice(0, 300);
    await db.update(youtubeUploads).set({ state: "failed", error: msg, updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
    await writeResult(row.hostPostId, { platform: "youtube", ok: false, url: "", error: msg, at: nowIso() });
  }
}

async function work(row: YoutubeUploadRow, budgetMs = RUN_MS): Promise<void> {
  const start = Date.now();
  const p = JSON.parse(row.payload) as PublishVideoInput;
  const m = await db.select({ id: youtubeAccounts.id }).from(youtubeAccounts).where(eq(youtubeAccounts.email, row.email)).limit(1);
  const accountId = m[0]?.id;
  let auth = accountId ? await openToken(accountId, tokenDeps) : null;
  if (!auth) return fallback(row, "That channel isn't connected through our app any more.");

  let total = row.totalBytes, session = row.sessionUrl, sent = row.sentBytes;
  try {
    if (!session) {
      total = await sizeOf(p.videoUrl);
      try { session = await startSession(p, auth.token, total, Date.now()); }
      catch (e) {
        if (!(e instanceof Fatal)) throw e;
        auth = (await openToken(accountId!, tokenDeps, true)) ?? auth; // one renewal, then once more
        session = await startSession(p, auth.token, total, Date.now());
      }
      sent = 0;
      await db.update(youtubeUploads).set({ state: "uploading", sessionUrl: session, totalBytes: total, sentBytes: 0, updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
    }
    let videoId = "";
    if (sent > 0 && !videoId) {
      const s = await received(session, total);
      sent = s.sent;
      if (s.done) videoId = s.id;
    }
    for (let r = videoId ? null : nextRange(sent, total); r; r = nextRange(sent, total)) {
      if (Date.now() - start > budgetMs) break;
      const bytes = await slice(p.videoUrl, r.start, r.end, total);
      const put = await fetch(session, { method: "PUT", headers: { "Content-Range": contentRange(r, total), "content-length": String(bytes.length) }, body: bytes });
      if (put.status === 308) sent = receivedFrom(put.headers.get("range")) || r.end + 1;
      else if (put.ok) { videoId = ((await put.json().catch(() => ({}))) as { id?: string }).id ?? ""; sent = total; break; }
      else throw new Error(`YouTube stopped the upload (${put.status}).`);
      await db.update(youtubeUploads).set({ sentBytes: sent, updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
    }
    if (!videoId) return; // more chunks next run
    // Done: read the privacy back, add the extras, show the live link.
    const back = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${encodeURIComponent(videoId)}`, { headers: { Authorization: `Bearer ${auth.token}` } });
    const got = ((await back.json().catch(() => ({}))) as { items?: { status?: { privacyStatus?: string } }[] }).items?.[0]?.status?.privacyStatus;
    const body = videoBody({ title: p.title, scheduledDate: p.scheduledDate, privacyStatus: p.youtube?.privacyStatus }, Date.now());
    const spent = await extras(p, auth.token, videoId);
    void spent; // the extras were counted with the estimate when it was queued
    if (lockedToPrivate(body.asked, got, body.status.privacyStatus === "private" && !!body.status.publishAt)) {
      const msg = "YouTube kept this video private: our connection hasn't been approved for public uploads yet.";
      await db.update(youtubeUploads).set({ state: "failed", videoId, sentBytes: total, error: msg, updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
      await writeResult(row.hostPostId, { platform: "youtube", ok: false, url: "", error: msg, at: nowIso() });
      return;
    }
    await db.update(youtubeUploads).set({ state: "done", videoId, sentBytes: total, updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
    await writeResult(row.hostPostId, { platform: "youtube", ok: true, url: `https://www.youtube.com/watch?v=${videoId}`, error: "", at: nowIso() });
  } catch (e) {
    const msg = (e as Error).message ?? "error";
    const tries = row.attempts + 1;
    if (/quotaExceeded|dailyLimitExceeded/i.test(msg)) await storage.setSetting(unitsSettingKey(pacificDay(Date.now())), String(DIRECT_BUDGET + 1));
    if (e instanceof Fatal || tries >= MAX_TRIES || /quotaExceeded|dailyLimitExceeded/i.test(msg)) return fallback(row, msg);
    await db.update(youtubeUploads).set({ attempts: tries, error: msg.slice(0, 300), updatedAt: nowIso() }).where(eq(youtubeUploads.id, row.id));
  }
}

/** The 5-minute job: ONE direct upload a run (oldest first). */
export async function runYoutubeUploads(): Promise<{ worked: number }> {
  const [row] = await db.select().from(youtubeUploads).where(inArray(youtubeUploads.state, ["queued", "uploading"])).orderBy(asc(youtubeUploads.updatedAt)).limit(1);
  if (!row) return { worked: 0 };
  await work(row).catch(async (e) => { console.warn(`YouTube direct hp-${row.hostPostId}:`, (e as Error).message); });
  return { worked: 1 };
}
