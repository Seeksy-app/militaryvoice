// Media checks for run of show v2, Packet B3 (29 Nov 2026). See shared/mediaCheck.ts.
//
// startMediaCheck queues a check and returns its id at once: the clip worker on the Alex VPS claims it (the claim route
// in routes.ts, "media-check" in the worker's can list), probes and decode-tests the file, measures loudness, makes a
// playable copy when it needs one, and reports here. Callers register onMediaCheckDone once to hear the result; there is
// no client route of ours, so nobody polls.
//
// A check the worker took and never reported (it restarted) is handed out again after STALE_MS, up to MAX_ATTEMPTS
// times; after that it's failed with the plain "couldn't check" line.
import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { publicHttpsAddress } from "./publicUrl.js";
import { mediaChecks, type MediaCheckRow } from "../shared/schema.js";
import { MEDIA_REFUSED, type MediaCheck, type MediaCheckReport, type MediaCheckStatus } from "../shared/mediaCheck.js";

const STALE_MS = 30 * 60_000;
const MAX_ATTEMPTS = 3;

type DoneFn = (check: MediaCheck, tag: string) => Promise<void>;
const listeners: DoneFn[] = [];

/** Hear every finished check (ok, refused or failed). Register once at startup. */
export function onMediaCheckDone(fn: DoneFn): void {
  if (!listeners.includes(fn)) listeners.push(fn);
}

const PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN || "https://www.militaryvoices.ai").replace(/\/+$/, "");
const KEY_OK = /^[\w./-]{1,300}$/;

/**
 * Queue a check of the file at `url` (a link the worker can fetch for 6 h or more). Returns the check's id.
 * key: the original's key in the recordings bucket, when you have one, so the play link can sign it on show day.
 */
export async function startMediaCheck(opts: { url: string; tag?: string; key?: string }): Promise<number> {
  const url = String(opts.url ?? "").trim();
  // https to a public address only; the worker checks again when it fetches (DNS can change in between).
  await publicHttpsAddress(url).catch((err: Error) => { throw new Error(`startMediaCheck: ${err.message}`); });
  const key = String(opts.key ?? "").trim();
  if (key && (!KEY_OK.test(key) || key.includes(".."))) throw new Error("startMediaCheck: that key isn't a storage key");
  await schemaIsReady();
  const [row] = await db.insert(mediaChecks).values({
    url, key, tag: String(opts.tag ?? "").slice(0, 200), token: crypto.randomBytes(18).toString("base64url"), createdAt: new Date().toISOString(),
  }).returning({ id: mediaChecks.id });
  return row.id;
}

export async function mediaCheckOf(id: number): Promise<MediaCheck | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  await schemaIsReady();
  const [row] = await db.select().from(mediaChecks).where(eq(mediaChecks.id, id)).limit(1);
  return row ? toCheck(row) : null;
}

/**
 * A link to play the copy we made. The recordings bucket is private, so this is a signed link that expires (default 6 h):
 * keep fixed.key on your row and call this when you hand the file to a screen or the console, never store the link.
 */
export async function mediaCheckFileUrl(fixedKey: string, expiresInSeconds = 6 * 3600): Promise<string> {
  if (!/^clean\/[\w.-]{1,200}$/.test(fixedKey)) throw new Error("Not a media check copy");
  return signedRecordingUrl(fixedKey, expiresInSeconds);
}

function toCheck(row: MediaCheckRow): MediaCheck {
  let r: MediaCheckReport | null = null;
  try { r = row.result ? JSON.parse(row.result) : null; } catch { r = null; }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const f = r?.fixed;
  return {
    id: row.id,
    status: row.status as MediaCheckStatus,
    durationSec: num(r?.durationSec),
    width: num(r?.width),
    height: num(r?.height),
    videoCodec: str(r?.videoCodec),
    audioCodec: str(r?.audioCodec),
    fps: num(r?.fps),
    lufs: num(r?.lufs),
    truePeakDb: num(r?.truePeakDb),
    hasVideo: r?.hasVideo === true,
    hasAudio: r?.hasAudio === true,
    fixed: f && typeof f.key === "string" && f.key ? { key: f.key, width: num(f.width), height: num(f.height), sizeBytes: num(f.sizeBytes) ?? 0 } : null,
    reason: row.reason || null,
    checkedAt: row.checkedAt || null,
    playUrl: row.status === "ok" && row.token ? `${PUBLIC_ORIGIN}/api/media-checks/play/${row.token}` : null,
  };
}

async function tell(row: MediaCheckRow): Promise<void> {
  const check = toCheck(row);
  for (const fn of listeners) {
    await fn(check, row.tag).catch((err) => console.error(`Media check ${row.id} (${row.tag}) listener failed:`, err));
  }
}

let lastSweep = 0;
/** The next check for the worker, or null. Checks the worker dropped come back after STALE_MS; past MAX_ATTEMPTS they fail. */
export async function claimMediaCheck(): Promise<{ id: number; url: string; tag: string } | null> {
  await schemaIsReady();
  const stale = new Date(Date.now() - STALE_MS).toISOString();
  // Dropped too often: give up on them, and say so (once a minute is plenty; the worker asks every few seconds).
  const dead = Date.now() - lastSweep < 60_000 ? [] : (lastSweep = Date.now(), (await db.execute(sql`
    update media_checks set status = 'failed', reason = ${MEDIA_REFUSED.failed}, checked_at = ${new Date().toISOString()}
    where status = 'running' and claimed_at < ${stale} and attempts >= ${MAX_ATTEMPTS}
    returning id`)) as unknown as { id: number }[]);
  for (const d of dead) {
    const [row] = await db.select().from(mediaChecks).where(eq(mediaChecks.id, d.id)).limit(1);
    if (row) await tell(row);
  }
  const got = (await db.execute(sql`
    update media_checks set status = 'running', claimed_at = ${new Date().toISOString()}, attempts = attempts + 1
    where id = (
      select id from media_checks
      where status = 'queued' or (status = 'running' and claimed_at < ${stale} and attempts < ${MAX_ATTEMPTS})
      order by id limit 1 for update skip locked)
    returning id, url, tag`)) as unknown as { id: number; url: string; tag: string }[];
  return got[0] ?? null;
}

const clampNum = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const cleanStr = (v: unknown, max = 40) => (typeof v === "string" && v ? v.slice(0, max) : null);

export function registerMediaCheck(app: Express, requireAgent: RequestHandler): void {
  /**
   * The permanent play link (MediaCheck.playUrl): anyone with it, like the room's other files (the stage player and
   * the recorder have no login). The fixed copy when we made one, else the original's key signed, else its own link.
   */
  app.get("/api/media-checks/play/:token", async (req, res) => {
    const token = String(req.params.token ?? "");
    if (!/^[\w-]{20,40}$/.test(token)) return res.status(404).type("text/plain").send("Not found.");
    await schemaIsReady();
    const [row] = await db.select().from(mediaChecks).where(eq(mediaChecks.token, token)).limit(1);
    if (!row || row.status !== "ok") return res.status(404).type("text/plain").send("Not found.");
    const fixedKey = toCheck(row).fixed?.key ?? "";
    const key = fixedKey || row.key;
    res.setHeader("Cache-Control", "private, max-age=300");
    if (key) return res.redirect(302, await signedRecordingUrl(key, 6 * 3600));
    res.redirect(302, row.url);
  });

  app.post("/api/agent/media-checks/:id/done", requireAgent, async (req, res) => {
    const id = Number(req.params.id);
    const b = (req.body ?? {}) as MediaCheckReport;
    const fixed = b.fixed && typeof b.fixed.key === "string" && /^[\w./-]{1,300}$/.test(b.fixed.key)
      ? { key: b.fixed.key, width: clampNum(b.fixed.width, 1, 10000), height: clampNum(b.fixed.height, 1, 10000), sizeBytes: clampNum(b.fixed.sizeBytes, 0, 1e12) ?? 0 }
      : null;
    const report: MediaCheckReport = {
      ok: b.ok === true,
      durationSec: clampNum(b.durationSec, 0, 1e6),
      width: clampNum(b.width, 1, 10000),
      height: clampNum(b.height, 1, 10000),
      videoCodec: cleanStr(b.videoCodec),
      audioCodec: cleanStr(b.audioCodec),
      fps: clampNum(b.fps, 0, 1000),
      lufs: clampNum(b.lufs, -100, 10),
      truePeakDb: clampNum(b.truePeakDb, -100, 30),
      hasVideo: b.hasVideo === true,
      hasAudio: b.hasAudio === true,
      fixed,
    };
    const reason = report.ok ? "" : (cleanStr(b.reason, 300) ?? MEDIA_REFUSED.failed);
    await schemaIsReady();
    const [row] = await db.update(mediaChecks)
      .set({ status: report.ok ? "ok" : "refused", result: JSON.stringify(report), reason, checkedAt: new Date().toISOString() })
      .where(sql`${mediaChecks.id} = ${id} and ${mediaChecks.status} = 'running'`)
      .returning();
    if (!row) return res.status(404).json({ message: "No running check with that id." });
    // Before answering: on Vercel, work after the response can be cut off.
    await tell(row);
    res.json({ ok: true });
  });

  /** The worker hit an error of its own (not the file's fault): try again later, up to MAX_ATTEMPTS. */
  app.post("/api/agent/media-checks/:id/failed", requireAgent, async (req, res) => {
    const id = Number(req.params.id);
    console.warn(`Media check ${id} failed on the worker: ${String(req.body?.error ?? "").slice(0, 300)}`);
    await schemaIsReady();
    const [row] = await db.update(mediaChecks)
      .set({
        status: sql`case when ${mediaChecks.attempts} >= ${MAX_ATTEMPTS} then 'failed' else 'queued' end`,
        reason: sql`case when ${mediaChecks.attempts} >= ${MAX_ATTEMPTS} then ${MEDIA_REFUSED.failed} else '' end`,
        checkedAt: sql`case when ${mediaChecks.attempts} >= ${MAX_ATTEMPTS} then ${new Date().toISOString()} else '' end`,
      })
      .where(sql`${mediaChecks.id} = ${id} and ${mediaChecks.status} = 'running'`)
      .returning();
    if (!row) return res.status(404).json({ message: "No running check with that id." });
    if (row.status === "failed") await tell(row);
    res.json({ ok: true });
  });
}
