// Separate tracks per person (Andrew, 22 Dec 2026: "Pro only"; plan: separate-tracks-scope.md in the shared notes).
//
// While a My Studio recording runs, everyone on stage also gets a recording of their own: a LiveKit participant egress
// (their camera and mic as LiveKit received them, 720p MP4) next to the composite. Each stretch on stage is a part:
//   - Record pressed: a part for everyone already on stage (startTracks, from myStudio.ts).
//   - Someone joins on stage (the owner, an extra camera) while it records: a part (participant_joined webhook).
//   - A guest brought on stage: a part; sent backstage: their part stops (onStageChange, from roomStage.ts).
//   - They leave: LiveKit ends their part by itself.
//   - The recording stops (any way: the button, the empty-studio pass, a crash): the composite's egress_ended stops
//     every part still running.
// Each part's own start time (LiveKit's file timestamps) puts it on the composite's timeline. The clip worker
// (agent/tracksAlign.ts) checks that against the sound, pads every person's parts into one file the length of the
// recording, makes a WAV of each, and a zip of the WAVs. The host downloads them from the recording in their Library.
//
// Who: setting tracks:mode = "off" (default: nobody) | "pro" (Pro plans, comped Pro, the owner's accounts and admins).
// One account: tracks:<email> = "on" | "off" beats the mode either way, so Scale can be added per account or all at once
// later, and a test studio can be switched on alone while the mode is off.
// Cost: each part is a LiveKit egress, billed like the composite (about N people + 1 recordings' worth of minutes).
import type { Express, Request, RequestHandler } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, inTransaction, schemaIsReady, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { egressInfoById, isLiveKitConfigured, rooms, startPersonRecording, stopEgressById } from "./livekit.js";
import { signedRecordingDownload, signedRecordingUrl } from "./recordingStorage.js";
import { isOwnerAccount, planKeyOf } from "./studioHours.js";
import { personalStudios, recordingTracks, type PersonalStudioRow, type RecordingTrackRow } from "../shared/schema.js";
import { isExtraCamera, isTrackPerson, nsToMs, personKey, trackFileName, TRACKS_MODES, type RecordingTracks, type TracksMode } from "../shared/tracks.js";

const MODE_KEY = "tracks:mode";
const norm = (e: string) => e.trim().toLowerCase();
const now = () => new Date().toISOString();
const roomOf = (studioId: number) => `my-${studioId}`;
/** A recording that ended waits this long for its people's parts to report before it's lined up without them. */
const WAIT_MS = 10 * 60_000;
/** A line-up the worker took and never reported comes back after this long, up to MAX_ATTEMPTS times. */
const STALE_MS = 90 * 60_000;
const MAX_ATTEMPTS = 3;
const KEY_OK = /^clean\/[\w.-]{1,200}$/;

export async function tracksMode(): Promise<TracksMode> {
  const v = ((await storage.getSetting(MODE_KEY).catch(() => "")) || "").trim().toLowerCase();
  return (TRACKS_MODES as readonly string[]).includes(v) ? (v as TracksMode) : "off";
}

/** Whether this account's recordings get a track per person. */
export async function tracksOnFor(emailIn: string): Promise<boolean> {
  const email = norm(emailIn);
  if (!email) return false;
  const own = ((await storage.getSetting(`tracks:${email}`).catch(() => "")) || "").trim().toLowerCase();
  if (own === "on") return true;
  if (own === "off") return false;
  if ((await tracksMode()) !== "pro") return false;
  if (isOwnerAccount(email)) return true;
  if (await storage.isAdminEmail(email).catch(() => false)) return true;
  return (await planKeyOf(email)) === "pro";
}

type Person = { identity: string; name?: string; attributes?: Record<string, string> | { [k: string]: string } };
const onStage = (p: Person) => (p.attributes as Record<string, string> | undefined)?.stage !== "off";
const slug = (s: string) => s.replace(/^[a-z]+:/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "person";

async function mainFor(recordingEgressId: string): Promise<RecordingTrackRow | undefined> {
  if (!recordingEgressId) return undefined;
  const [m] = await db.select().from(recordingTracks)
    .where(and(eq(recordingTracks.egressId, recordingEgressId), eq(recordingTracks.role, "main"), eq(recordingTracks.status, "recording"))).limit(1);
  return m;
}

/**
 * A part for this person, unless one is already running for them. The check and the row are one step under a lock, so
 * the Record button, the join webhook and the stage button can't start two parts for the same person at once.
 */
async function startPart(main: RecordingTrackRow, p: Person, endingIds: number[] = []): Promise<void> {
  if (!isTrackPerson(p.identity, main.studioId) || !onStage(p)) return;
  const name = String(p.name || "").trim().slice(0, 60) || (isExtraCamera(p.identity) ? "Camera" : "Guest");
  const person = personKey(p.identity, name, main.studioId);
  const kind = isExtraCamera(p.identity) ? "video" : "av";
  const placeholder = `starting-${p.identity}`;
  const row = await inTransaction(async (tx) => {
    const q = tx as unknown as typeof db;
    await q.execute(sql`SELECT pg_advisory_xact_lock(48231, hashtext(${`${main.recordingId}:${p.identity}`}))`);
    // A part LiveKit is already ending (they were just sent backstage) doesn't count: it's filed when LiveKit reports it.
    const running = (await q.select({ id: recordingTracks.id }).from(recordingTracks)
      .where(and(eq(recordingTracks.recordingId, main.recordingId), eq(recordingTracks.identity, p.identity), eq(recordingTracks.status, "recording"))))
      .filter((r) => !endingIds.includes(r.id));
    if (running.length) return null;
    const [{ n }] = (await q.execute(sql`select count(*)::int as n from recording_tracks where recording_id = ${main.recordingId} and person = ${person} and role = 'person'`)) as unknown as { n: number }[];
    const part = Number(n) + 1;
    const [made] = await q.insert(recordingTracks).values({
      recordingId: main.recordingId, studioId: main.studioId, role: "person", egressId: placeholder, identity: p.identity, name, person, kind,
      path: `${main.path}/tracks/raw/${slug(person)}-part${part}-${p.identity}.mp4`, status: "recording", createdAt: now(),
    }).returning();
    return made;
  });
  if (!row) return;
  try {
    const egressId = await startPersonRecording(roomOf(main.studioId), p.identity, row.path);
    await db.update(recordingTracks).set({ egressId }).where(eq(recordingTracks.id, row.id));
  } catch (err) {
    console.warn(`[tracks] ${main.recordingId}: couldn't start ${p.identity}'s track:`, (err as Error).message);
    await db.update(recordingTracks).set({ status: "failed", error: String((err as Error).message).slice(0, 300), endedAt: now() }).where(eq(recordingTracks.id, row.id));
  }
}

/**
 * Record was pressed (myStudio.ts, after the composite started): the timeline row, then a part for everyone on stage.
 * base: the recording's file path without ".mp4"; the parts go under base/tracks/raw/. Never throws.
 */
export async function startTracks(s: PersonalStudioRow, recordingId: number, mainEgressId: string, filepath: string): Promise<void> {
  try {
    if (!isLiveKitConfigured() || !(await tracksOnFor(s.ownerEmail))) return;
    await schemaIsReady();
    const [main] = await db.insert(recordingTracks).values({
      recordingId, studioId: s.id, role: "main", egressId: mainEgressId, path: filepath.replace(/\.mp4$/, ""), status: "recording", createdAt: now(),
    }).returning();
    const people = await rooms().listParticipants(roomOf(s.id));
    await Promise.all(people.map((p) => startPart(main, { identity: p.identity, name: p.name, attributes: p.attributes })));
  } catch (err) {
    console.error(`[tracks] studio ${s.id}: separate tracks didn't start:`, err);
  }
}

/** A guest brought on stage (a part starts) or sent backstage (theirs stops). From the backstage route. Never throws. */
export async function onStageChange(s: PersonalStudioRow, p: Person, on: boolean): Promise<void> {
  try {
    if (!s.recordingEgressId) return;
    await schemaIsReady();
    const main = await mainFor(s.recordingEgressId);
    if (!main) return;
    const running = await db.select().from(recordingTracks)
      .where(and(eq(recordingTracks.recordingId, main.recordingId), eq(recordingTracks.identity, p.identity), eq(recordingTracks.status, "recording")));
    if (on) {
      // Back on stage soon after going backstage (live test, 22 Dec): their last part is still ending, and no webhook
      // tells us when it's done. Ask LiveKit; one that's ending or ended doesn't stop a new part, and an ended one is filed now.
      const ending: number[] = [];
      for (const r of running) {
        if (r.egressId.startsWith("starting-")) continue;
        const info = await egressInfoById(r.egressId).catch(() => null);
        if (!info || Number(info.status) < 2) continue;
        ending.push(r.id);
        if (Number(info.status) >= 3) await onTracksEgressEnded({ event: "egress_ended", egressInfo: info as unknown as WebhookLike["egressInfo"] });
      }
      return await startPart(main, { ...p, attributes: { ...(p.attributes ?? {}), stage: "on" } }, ending);
    }
    for (const r of running) if (!r.egressId.startsWith("starting-")) await stopEgressById(r.egressId).catch(() => {});
  } catch (err) {
    console.error(`[tracks] studio ${s.id}: stage change for ${p.identity} failed:`, err);
  }
}

type WebhookLike = {
  event?: string;
  room?: { name?: string };
  participant?: { identity?: string; name?: string; attributes?: Record<string, string> | { [k: string]: string } };
  egressInfo?: {
    egressId?: string; status?: unknown; error?: string; startedAt?: unknown; endedAt?: unknown;
    fileResults?: { filename?: string; startedAt?: unknown; endedAt?: unknown; duration?: unknown; size?: unknown }[];
  };
};

/** participant_joined: someone on stage came in while their studio records with tracks (the owner, an extra camera). */
export async function onTracksJoin(event: WebhookLike): Promise<void> {
  if (event.event !== "participant_joined") return;
  const m = /^my-(\d+)$/.exec(event.room?.name ?? "");
  const identity = event.participant?.identity ?? "";
  if (!m || !identity) return;
  const studioId = Number(m[1]);
  if (!isTrackPerson(identity, studioId)) return;
  await schemaIsReady();
  const [s] = await db.select().from(personalStudios).where(eq(personalStudios.id, studioId)).limit(1);
  if (!s?.recordingEgressId) return;
  const main = await mainFor(s.recordingEgressId);
  if (main) await startPart(main, { identity, name: event.participant?.name, attributes: event.participant?.attributes });
}

const bigText = (v: unknown) => (v === null || v === undefined || v === "" ? "" : String(v));

/**
 * egress_ended for one of ours. "person": a part, and the caller must not treat it as a recording. "main": the
 * composite, which the caller still finishes as usual; every part still running is stopped here. null: not ours.
 */
export async function onTracksEgressEnded(event: WebhookLike): Promise<"main" | "person" | null> {
  const info = event.egressInfo;
  if (event.event !== "egress_ended" || !info?.egressId) return null;
  await schemaIsReady();
  const [row] = await db.select().from(recordingTracks).where(eq(recordingTracks.egressId, info.egressId)).limit(1);
  if (!row) return null;
  // LiveKit sends a webhook again when it isn't answered fast: the first one filed it, so a line-up is never re-queued.
  if (row.status !== "recording") return row.role === "main" ? "main" : "person";
  const file = info.fileResults?.[0];
  // EGRESS_COMPLETE is 3; a part that ended because its person left is complete too.
  const ok = Number(info.status) === 3;
  const startedNs = bigText(file?.startedAt) || bigText(info.startedAt);
  const endedNs = bigText(file?.endedAt) || bigText(info.endedAt);
  // LiveKit's listing gives no file duration (live test, 22 Dec: 0 on every track), so the length falls back to end − start;
  // without it the worker skipped the sound check and cut every file at the last part's start.
  const durNs = file?.duration ? Number(file.duration) : 0;
  const spanMs = nsToMs(endedNs) - nsToMs(startedNs);
  await db.update(recordingTracks).set({
    status: ok ? "done" : "failed",
    startedNs,
    endedNs,
    durationSec: durNs ? Math.round(durNs / 1e9) : spanMs > 0 ? Math.round(spanMs / 1000) : 0,
    sizeBytes: file?.size ? Number(file.size) : 0,
    // The composite's own file, so the worker can line the parts up on it: the key LiveKit reports (what the recording
    // row keeps too), or the path we asked for when its file list comes back empty.
    ...(row.role === "main" ? { path: file?.filename ? String(file.filename) : `${row.path}.mp4` } : {}),
    error: ok ? "" : String(info.error ?? "The track stopped without saving.").slice(0, 300),
    endedAt: now(),
    ...(row.role === "main" ? { alignStatus: "waiting" } : {}),
  }).where(eq(recordingTracks.id, row.id));
  if (row.role === "main") {
    const still = await db.select().from(recordingTracks)
      .where(and(eq(recordingTracks.recordingId, row.recordingId), eq(recordingTracks.role, "person"), eq(recordingTracks.status, "recording")));
    for (const r of still) if (!r.egressId.startsWith("starting-")) await stopEgressById(r.egressId).catch(() => {});
  }
  await queueIfReady(row.recordingId);
  return row.role === "main" ? "main" : "person";
}

/**
 * LiveKit's webhooks don't reach us (live test, 22 Dec: none arrived for the whole recording), so every track still
 * marked recording is checked against LiveKit itself and filed the way its egress_ended would have filed it. Composites
 * first (that stops their parts), parts on the next pass. From the worker's claim (at most every 20 s per instance),
 * the admin view and the 15-minute reconcile. Returns how many it filed. Never throws.
 */
let lastSweep = 0;
export async function reconcileTracks(force = false): Promise<number> {
  try {
    if (!isLiveKitConfigured()) return 0;
    if (!force && Date.now() - lastSweep < 20_000) return 0;
    lastSweep = Date.now();
    await schemaIsReady();
    const open = await db.select().from(recordingTracks).where(eq(recordingTracks.status, "recording")).orderBy(asc(recordingTracks.id)).limit(200);
    let filed = 0;
    for (const r of open.sort((a, b) => (a.role === b.role ? 0 : a.role === "main" ? -1 : 1))) {
      if (r.egressId.startsWith("starting-")) continue;
      const info = await egressInfoById(r.egressId).catch(() => null);
      // STARTING 0, ACTIVE 1, ENDING 2: not over yet. COMPLETE 3, FAILED 4, ABORTED 5, LIMIT_REACHED 6: over.
      if (!info || Number(info.status) < 3) continue;
      if (await onTracksEgressEnded({ event: "egress_ended", egressInfo: info as unknown as WebhookLike["egressInfo"] })) filed++;
    }
    return filed;
  } catch (err) {
    console.error("[tracks] reconcile failed:", err);
    return 0;
  }
}

/** The recording has ended and every part has reported: hand it to the worker. */
async function queueIfReady(recordingId: number): Promise<void> {
  await db.execute(sql`
    update recording_tracks set align_status = 'queued'
    where recording_id = ${recordingId} and role = 'main' and align_status = 'waiting'
      and not exists (select 1 from recording_tracks p where p.recording_id = ${recordingId} and p.role = 'person' and p.status = 'recording')`);
}

export type TracksJob = {
  id: number;
  recordingId: number;
  title: string;
  mainUrl: string;
  mainStartMs: number;
  mainDurSec: number;
  people: { person: string; name: string; kind: "av" | "video"; parts: { part: number; url: string; startMs: number; durationSec: number }[] }[];
};

/** The next recording to line up, for the clip worker, or null. */
export async function claimTracksJob(): Promise<TracksJob | null> {
  await schemaIsReady();
  await reconcileTracks();
  const t = Date.now();
  const stale = new Date(t - STALE_MS).toISOString();
  const waited = new Date(t - WAIT_MS).toISOString();
  await db.execute(sql`
    update recording_tracks set align_status = 'failed', error = 'The worker stopped lining these tracks up too many times.'
    where role = 'main' and align_status = 'running' and align_claimed_at < ${stale} and align_attempts >= ${MAX_ATTEMPTS}`);
  const got = (await db.execute(sql`
    update recording_tracks set align_status = 'running', align_claimed_at = ${now()}, align_attempts = align_attempts + 1
    where id = (
      select id from recording_tracks
      where role = 'main' and (
        align_status = 'queued'
        or (align_status = 'waiting' and ended_at < ${waited})
        or (align_status = 'running' and align_claimed_at < ${stale} and align_attempts < ${MAX_ATTEMPTS}))
      order by id limit 1 for update skip locked)
    returning id`)) as unknown as { id: number }[];
  if (!got[0]) return null;
  const [main] = await db.select().from(recordingTracks).where(eq(recordingTracks.id, got[0].id)).limit(1);
  // Parts that never reported by now are stopped (so they stop billing) and left out.
  const rows = await db.select().from(recordingTracks)
    .where(and(eq(recordingTracks.recordingId, main.recordingId), eq(recordingTracks.role, "person"))).orderBy(asc(recordingTracks.id));
  for (const r of rows.filter((x) => x.status === "recording")) {
    if (!r.egressId.startsWith("starting-")) await stopEgressById(r.egressId).catch(() => {});
    await db.update(recordingTracks).set({ status: "failed", error: "It never reported back.", endedAt: now() }).where(eq(recordingTracks.id, r.id));
  }
  const rec = await storage.getRecording(main.recordingId).catch(() => undefined);
  const people = new Map<string, TracksJob["people"][number]>();
  for (const r of rows) {
    if (r.status !== "done" || !r.path) continue;
    const startMs = nsToMs(r.startedNs);
    if (!startMs) continue;
    const p = people.get(r.person) ?? { person: r.person, name: r.name, kind: "video" as "av" | "video", parts: [] };
    p.name = r.name || p.name;
    if (r.kind === "av") p.kind = "av";
    p.parts.push({ part: p.parts.length + 1, url: await signedRecordingUrl(r.path, 12 * 3600), startMs, durationSec: r.durationSec });
    people.set(r.person, p);
  }
  return {
    id: main.id,
    recordingId: main.recordingId,
    title: rec?.title || `Recording ${main.recordingId}`,
    mainUrl: main.status === "done" && main.path.endsWith(".mp4") ? await signedRecordingUrl(main.path, 12 * 3600) : "",
    mainStartMs: nsToMs(main.startedNs),
    // A row filed before the end − start fallback (recordings 578 and 579) still gets a length.
    mainDurSec: main.durationSec || rec?.durationSec || Math.max(0, Math.round((nsToMs(main.endedNs) - nsToMs(main.startedNs)) / 1000)),
    people: Array.from(people.values()),
  };
}

type Report = {
  people: { person: string; name: string; mp4Key: string; wavKey: string; durationSec: number; offsets: unknown[] }[];
  zipKey: string;
  notes?: string[];
};

function cleanReport(b: unknown): Report | null {
  const o = (b ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.people)) return null;
  const key = (v: unknown) => (typeof v === "string" && KEY_OK.test(v) ? v : "");
  return {
    people: o.people.slice(0, 20).map((p) => {
      const x = (p ?? {}) as Record<string, unknown>;
      return {
        person: String(x.person ?? "").slice(0, 80), name: String(x.name ?? "").slice(0, 60), mp4Key: key(x.mp4Key), wavKey: key(x.wavKey),
        durationSec: Math.max(0, Math.round(Number(x.durationSec) || 0)), offsets: Array.isArray(x.offsets) ? x.offsets.slice(0, 50) : [],
      };
    }),
    zipKey: key(o.zipKey),
    notes: Array.isArray(o.notes) ? o.notes.slice(0, 20).map((n) => String(n).slice(0, 300)) : [],
  };
}

/** What the host sees for one of their recordings, with download links (signed, 6 h). Null: this recording has no tracks. */
export async function tracksFor(recordingId: number, title: string): Promise<RecordingTracks | null> {
  await schemaIsReady();
  const rows = await db.select().from(recordingTracks).where(eq(recordingTracks.recordingId, recordingId)).orderBy(asc(recordingTracks.id));
  const main = rows.find((r) => r.role === "main");
  if (!main) return null;
  if (main.status === "recording" || rows.some((r) => r.role === "person" && r.status === "recording")) return { status: "recording", people: [], zipUrl: null };
  if (main.alignStatus === "failed") return { status: "failed", people: [], zipUrl: null };
  if (main.alignStatus !== "done") return { status: "processing", people: [], zipUrl: null };
  const report = cleanReport(JSON.parse(main.result || "{}"));
  if (!report) return { status: "failed", people: [], zipUrl: null };
  return {
    status: "ready",
    people: await Promise.all(report.people.map(async (p) => ({
      person: p.person,
      name: p.name,
      durationSec: p.durationSec,
      videoUrl: p.mp4Key ? await signedRecordingDownload(p.mp4Key, trackFileName(title, p.name, "mp4")) : null,
      audioUrl: p.wavKey ? await signedRecordingDownload(p.wavKey, trackFileName(title, p.name, "wav")) : null,
    }))),
    zipUrl: report.zipKey ? await signedRecordingDownload(report.zipKey, trackFileName(title, "Audio tracks", "zip")) : null,
  };
}

export function registerRecordingTracks(app: Express, requireAgent: RequestHandler, requireAdmin: RequestHandler): void {
  /** The host's tracks for one of their own recordings. */
  app.get("/api/host/recordings/:id/tracks", async (req: Request, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = norm(getSessionEmail(req) ?? "");
    if (!email) return res.status(401).json({ message: "Sign in first." });
    const rec = await storage.getRecording(Number(req.params.id)).catch(() => undefined);
    if (!rec || norm(rec.email || "") !== email) return res.status(404).json({ message: "No such recording." });
    const out = await tracksFor(rec.id, rec.title);
    if (!out) return res.status(404).json({ message: "This recording has no separate tracks." });
    res.json(out);
  });

  // The worker reports a line-up.
  app.post("/api/agent/tracks/:id/done", requireAgent, async (req, res) => {
    const report = cleanReport(req.body);
    if (!report) return res.status(400).json({ message: "No people." });
    await db.update(recordingTracks).set({ alignStatus: "done", result: JSON.stringify(report), error: "" })
      .where(and(eq(recordingTracks.id, Number(req.params.id)), eq(recordingTracks.role, "main")));
    res.json({ ok: true });
  });
  app.post("/api/agent/tracks/:id/failed", requireAgent, async (req, res) => {
    await db.update(recordingTracks).set({ alignStatus: "failed", error: String(req.body?.error ?? "").slice(0, 300) })
      .where(and(eq(recordingTracks.id, Number(req.params.id)), eq(recordingTracks.role, "main")));
    res.json({ ok: true });
  });

  /** Admin: the switch. {mode: "off" | "pro"}, and/or {email, on: "on" | "off" | ""} for one account ("" = follow the mode). */
  app.get("/api/admin/tracks", requireAdmin, async (_req, res) => {
    res.json({ mode: await tracksMode() });
  });
  app.post("/api/admin/tracks", requireAdmin, async (req, res) => {
    const mode = String(req.body?.mode ?? "");
    if (mode) {
      if (!(TRACKS_MODES as readonly string[]).includes(mode)) return res.status(400).json({ message: `mode is one of ${TRACKS_MODES.join(", ")}.` });
      await storage.setSetting(MODE_KEY, mode);
    }
    const email = norm(String(req.body?.email ?? ""));
    if (email) {
      const on = String(req.body?.on ?? "");
      if (!["on", "off", ""].includes(on)) return res.status(400).json({ message: "on is on, off or \"\"." });
      await storage.setSetting(`tracks:${email}`, on);
    }
    res.json({ mode: await tracksMode(), ...(email ? { email, on: await tracksOnFor(email) } : {}) });
  });
  /** Admin: every row of one recording, with the worker's report (how each part was lined up), for checking sync. */
  app.get("/api/admin/tracks/:recordingId", requireAdmin, async (req, res) => {
    await schemaIsReady();
    await reconcileTracks(true);
    const rows = await db.select().from(recordingTracks).where(eq(recordingTracks.recordingId, Number(req.params.recordingId))).orderBy(asc(recordingTracks.id));
    res.json({ rows: rows.map((r) => ({ ...r, startMs: nsToMs(r.startedNs), endMs: nsToMs(r.endedNs), result: r.result ? JSON.parse(r.result) : null })) });
  });
  /** Admin: line a recording up again (after a worker fix). */
  app.post("/api/admin/tracks/:recordingId/requeue", requireAdmin, async (req, res) => {
    await db.update(recordingTracks).set({ alignStatus: "queued", alignAttempts: 0, error: "" })
      .where(and(eq(recordingTracks.recordingId, Number(req.params.recordingId)), eq(recordingTracks.role, "main")));
    res.json({ ok: true });
  });
}
