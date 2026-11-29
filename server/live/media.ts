// Military Voices LIVE, run of show v2 step A8 (Podcasting, 29 Nov 2026): files for parts (intros, sponsor spots,
// transition and break videos). The browser PUTs the file straight to R2 (the private recordings bucket, as the site's
// other big uploads), then we queue Engineering's media check (server/mediaCheck.ts, Packet B3). A part only plays a
// file once its check says ok, and then it plays the check's permanent play link (playUrl), never a signed link.
//
// Contract: shared/live.ts, "Media routes" and FileCheck. Nothing here sends mail. Registered from routes.ts after
// registerRos2. This file imports ros2/programme but neither imports it back (ros2 loads it lazily), so it sits outside
// their import cycle, and nothing below uses another module's exports at load time.
import type { Express, Request, Response } from "express";
import crypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, schemaIsReady } from "../storage.js";
import { liveSessionParts, liveSessions, mediaChecks, type LiveSessionPartRow } from "../../shared/schema.js";
import type { FileCheck, LiveRole } from "../../shared/live.js";
import type { MediaCheck } from "../../shared/mediaCheck.js";
import { signedRecordingUpload, signedRecordingUrl } from "../recordingStorage.js";
import { mediaCheckOf, onMediaCheckDone, startMediaCheck } from "../mediaCheck.js";
import { audit, now, requireProductionRole, type LiveReq } from "./access.js";

const ORIGIN = (process.env.PUBLIC_ORIGIN || "https://www.militaryvoices.ai").replace(/\/+$/, "");
const MAX_BYTES = 2 * 1024 ** 3;
const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
const tagOf = (productionId: number) => `live:${productionId}`;
const keyPrefix = (productionId: number) => `live-media/${productionId}/`;

export class MediaError extends Error {
  constructor(public code: number, message: string) { super(message); }
}

/** The link the upload route hands back for a key: it opens the file for people on the production (a short signed
 *  redirect), and it's what the screens put on a part or a media submission. */
export const fileUrl = (productionId: number, key: string) => `${ORIGIN}/api/production/productions/${productionId}/media/file?key=${encodeURIComponent(key)}`;

const okKey = (productionId: number, k: string) => k.startsWith(keyPrefix(productionId)) && /^[\w./-]{1,300}$/.test(k) && !k.includes("..");
/** The R2 key inside one of our file links, if it's this production's. */
function keyIn(productionId: number, url: string): string {
  try {
    const u = new URL(url);
    if (!u.pathname.endsWith(`/api/production/productions/${productionId}/media/file`)) return "";
    const k = u.searchParams.get("key") || "";
    return okKey(productionId, k) ? k : "";
  } catch { return ""; }
}

/** MediaCheck (Engineering) → FileCheck (the screens). */
export function toFileCheck(c: MediaCheck, fallbackUrl: string, name: string): FileCheck {
  const image = IMAGE.test(name);
  const notes: string[] = [];
  if (c.status === "ok") {
    if (c.fixed) notes.push(`We made a playable copy${c.fixed.height ? ` at ${c.fixed.height}p` : ""}.`);
    if (!image && !c.hasAudio) notes.push("No sound.");
    if (!image && c.lufs !== null && c.lufs < -24) notes.push(`Quiet: ${Math.round(c.lufs)} LUFS (aim for about -16)`);
    if (!image && c.lufs !== null && c.lufs > -10) notes.push(`Loud: ${Math.round(c.lufs)} LUFS (aim for about -16)`);
  }
  return {
    status: c.status, url: c.playUrl || fallbackUrl, kind: image ? "image" : "video",
    seconds: image ? 0 : Math.ceil(c.durationSec ?? 0), width: c.fixed?.width ?? c.width ?? 0, height: c.fixed?.height ?? c.height ?? 0,
    loudnessLufs: image ? null : c.lufs, converted: !!c.fixed, reason: c.reason ?? "", notes, checkedAt: c.checkedAt ?? "",
  };
}

const stateOf = (status: string) => (status === "ok" ? "ready" : status === "queued" || status === "running" ? "checking" : "refused");

/** Check a file for this production: reuse the check already made for that upload, or queue one. url is one of our
 *  file links (from the upload route) or a play link from an earlier check on this production. Any other link is refused:
 *  the clip worker fetches what it's given, so it only ever gets our own signed R2 links (no outside or internal addresses). */
export async function checkFile(productionId: number, url: string): Promise<{ checkId: number; key: string; check: MediaCheck }> {
  await schemaIsReady();
  const key = keyIn(productionId, url);
  const token = /\/api\/media-checks\/play\/([\w-]{20,40})$/.exec(url)?.[1] ?? "";
  const [had] = key
    ? await db.select({ id: mediaChecks.id }).from(mediaChecks).where(and(eq(mediaChecks.tag, tagOf(productionId)), eq(mediaChecks.key, key))).orderBy(desc(mediaChecks.id)).limit(1)
    : token ? await db.select({ id: mediaChecks.id }).from(mediaChecks).where(and(eq(mediaChecks.tag, tagOf(productionId)), eq(mediaChecks.token, token))).limit(1)
    : [];
  if (!key && !token) throw new MediaError(400, "Upload the file here: we only play files added through the upload.");
  // A check that failed on our side is worth another go; a refusal stands (the same file is refused again).
  if (had) { const c = await mediaCheckOf(had.id); if (c && c.status !== "failed") return { checkId: had.id, key, check: c }; }
  if (!key) throw new MediaError(400, had ? "We couldn't check that file. Upload it again." : "That file isn't on this production.");
  const id = await startMediaCheck({ url: await signedRecordingUrl(key, 24 * 3600), tag: tagOf(productionId), key });
  return { checkId: id, key, check: (await mediaCheckOf(id))! };
}

/** The part fields for a file and its check (L9: a ready video sets the part's length). */
export function partFileFields(url: string, key: string, checkId: number, c: MediaCheck, label: string): Partial<LiveSessionPartRow> {
  const name = key || label || url.split("?")[0];
  const fc = toFileCheck(c, url, name);
  const set: Partial<LiveSessionPartRow> = {
    mediaUrl: c.status === "ok" && c.playUrl ? c.playUrl : url, mediaKey: key, mediaKind: fc.kind, mediaState: stateOf(c.status), checkId, fileCheck: JSON.stringify(fc),
  };
  if (c.status === "ok" && fc.kind === "video" && fc.seconds > 0) set.seconds = Math.min(14_400, fc.seconds);
  return set;
}

/** A finished check updates every part waiting on it (the run of show's version rises: a file went on or was refused). */
async function checkDone(c: MediaCheck, tag: string): Promise<void> {
  if (!tag.startsWith("live:")) return;
  const productionId = Number(tag.slice(5)) || 0;
  await (await import("./submissions.js")).submissionCheckDone(c, productionId);
  const parts = await db.select().from(liveSessionParts).where(and(eq(liveSessionParts.productionId, productionId), eq(liveSessionParts.checkId, c.id)));
  if (!parts.length) return;
  const { touchSession } = await import("./ros2.js");
  for (const p of parts) {
    const url = p.mediaKey ? fileUrl(productionId, p.mediaKey) : p.mediaUrl;
    const [after] = await db.update(liveSessionParts).set({ ...partFileFields(url, p.mediaKey, c.id, c, p.mediaLabel), version: p.version + 1, updatedAt: now() }).where(eq(liveSessionParts.id, p.id)).returning();
    const [s] = await db.select().from(liveSessions).where(eq(liveSessions.id, p.sessionId)).limit(1);
    if (s) await touchSession(s);
    await audit(productionId, "script", c.status === "ok" ? "part.file_ready" : "part.file_refused", "part", p.id, { mediaState: p.mediaState }, { mediaState: after.mediaState, checkId: c.id, reason: c.reason ?? "" });
  }
}

/* ── Routes ── */

const send = (res: Response, p: Promise<unknown>, code = 200) => p.then((v) => res.status(code).json(v)).catch((e: unknown) => {
  if (e instanceof MediaError) return void res.status(e.code).json({ message: e.message });
  console.error("LIVE media route failed:", (e as Error).message);
  res.status(500).json({ message: "Something went wrong. Try again." });
});
const body = (req: Request) => (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;

export function registerLiveMedia(app: Express): void {
  onMediaCheckDone(checkDone);
  // MV roles, and the host team who send files in media submissions (a Client Viewer only reads).
  const UPLOAD: LiveRole[] = ["mv_producer", "mv_coordinator", "client_admin", "client_reviewer", "client_contributor", "sponsor_contact"];
  const P = "/api/production/productions/:id/media";
  const pid = (req: Request) => (req as LiveReq).productionId!;
  const who = (req: Request) => (req as LiveReq).live.email;

  app.post(`${P}/upload-url`, ...requireProductionRole(...UPLOAD), (req, res) => send(res, (async () => {
    const b = body(req);
    const type = String(b.type ?? "").toLowerCase();
    if (!/^(video|image)\//.test(type)) throw new MediaError(400, "Add a video or a picture.");
    const size = Number(b.size) || 0;
    if (size > MAX_BYTES) throw new MediaError(400, "That file is over 2 GB. Trim it or send a smaller copy.");
    const name = String(b.name ?? "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-80) || "file";
    const key = `${keyPrefix(pid(req))}${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${name}`;
    return { uploadUrl: signedRecordingUpload(key), url: fileUrl(pid(req), key) };
  })()));

  app.post(P, ...requireProductionRole(...UPLOAD), (req, res) => send(res, (async () => {
    const b = body(req);
    const url = String(b.url ?? "").trim().slice(0, 1000);
    if (!/^https:\/\//.test(url)) throw new MediaError(400, "The file needs an https:// link.");
    const r = await checkFile(pid(req), url);
    await audit(pid(req), who(req), "media.check_started", "media_check", r.checkId, null, { url, key: r.key, label: String(b.label ?? "").slice(0, 160) });
    return { checkId: r.checkId, check: toFileCheck(r.check, url, r.key || String(b.label ?? "") || url.split("?")[0]) };
  })(), 202));

  app.get(`${P}/file`, ...requireProductionRole(...UPLOAD, "client_viewer", "crew_lead"), (req, res) => {
    const key = String(req.query.key ?? "");
    if (!okKey(pid(req), key)) return void res.status(404).json({ message: "We couldn't find that file." });
    signedRecordingUrl(key, 2 * 3600).then((u) => res.redirect(302, u)).catch(() => res.status(502).json({ message: "Couldn't open the file. Try again." }));
  });

  app.get(`${P}/:checkId`, ...requireProductionRole(...UPLOAD), (req, res) => send(res, (async () => {
    const id = Number(req.params.checkId) || 0;
    const [row] = id ? await db.select({ tag: mediaChecks.tag, key: mediaChecks.key, url: mediaChecks.url }).from(mediaChecks).where(eq(mediaChecks.id, id)).limit(1) : [];
    if (!row || row.tag !== tagOf(pid(req))) throw new MediaError(404, "We couldn't find that check.");
    const c = await mediaCheckOf(id);
    if (!c) throw new MediaError(404, "We couldn't find that check.");
    return toFileCheck(c, row.key ? fileUrl(pid(req), row.key) : row.url, row.key || row.url.split("?")[0]);
  })()));
}
