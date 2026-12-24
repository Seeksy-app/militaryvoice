// Separate tracks per person (Andrew, 22 Dec 2026: "Pro only"; plan: separate-tracks-scope.md in the shared notes).
//
// While a My Studio recording runs, everyone on stage also gets a recording of their own next to the composite. What is
// recorded is the host's choice before they record (Andrew, 22 Dec: "Audio + video opt-in"), and holds for the recording:
//   - Always: each person's mic, copied as it arrives into an Ogg file (one LiveKit track egress per mic).
//   - "Also record each person's camera" ticked: a participant egress each instead (camera and mic, 720p MP4), and the
//     extra cameras too.
// Each stretch on stage is a part:
//   - Record pressed: a part for everyone already on stage (startTracks, from myStudio.ts).
//   - Someone joins on stage (the owner, an extra camera) while it records: a part (participant_joined webhook).
//   - A mic is published, or published again after a dropped connection: a part (track_published webhook). Muting
//     isn't a new part: the mic stays published and LiveKit keeps the time.
//   - A guest brought on stage: a part; sent backstage: their part stops (onStageChange, from roomStage.ts).
//   - They leave: LiveKit ends their part by itself.
//   - The recording stops: the button stops every part (stopTracks). Any other way (a crash), the composite's
//     egress_ended stops every part still running.
// LiveKit's webhooks reach us again (22 Dec), but nothing depends on them, since one can still go missing: about every 20 seconds
// reconcileTracks looks at the room itself, starts what's missing, stops what's over and files what ended.
// Each part's own start time (LiveKit's file timestamps) puts it on the composite's timeline. The clip worker
// (agent/tracksAlign.ts) checks that against the sound, pads every person's parts into one file the length of the
// recording, makes a WAV of each, and a zip of the WAVs. The host downloads them from the recording in their Library.
//
// Who: setting tracks:mode = "off" (default: nobody) | "pro" (Pro plans, comped Pro, the owner's accounts and admins).
// One account: tracks:<email> = "on" | "off" beats the mode either way, so Scale can be added per account or all at once
// later, and a test studio can be switched on alone while the mode is off.
// Cost (LiveKit's list, 22 Dec): a mic on its own is $0.001 a minute, a person's camera and mic $0.02 a minute like the
// composite. An hour with 3 people is about 18 cents for the mics, or $3.60 with cameras.
import type { Express, Request, RequestHandler } from "express";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, inTransaction, schemaIsReady, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { egressInfoById, isLiveKitConfigured, rooms, startMicRecording, startPersonRecording, stopEgressById } from "./livekit.js";
import { signedRecordingDownload, signedRecordingUrl } from "./recordingStorage.js";
import { isOwnerAccount, planKeyOf } from "./studioHours.js";
import { personalStudios, recordingTracks, type PersonalStudioRow, type RecordingTrackRow } from "../shared/schema.js";
import { isExtraCamera, isTrackPerson, micTracksOf, nsToMs, personKey, trackFileName, trackSidOf, TRACKS_MODES, type RecordingTracks, type StudioTracks, type TracksMode } from "../shared/tracks.js";

const MODE_KEY = "tracks:mode";
const norm = (e: string) => e.trim().toLowerCase();
const now = () => new Date().toISOString();
const roomOf = (studioId: number) => `my-${studioId}`;
/** A recording that ended waits this long for its people's parts to report before it's lined up without them. */
const WAIT_MS = 10 * 60_000;
/** A line-up the worker took and never reported comes back after this long, up to MAX_ATTEMPTS times. */
const STALE_MS = 90 * 60_000;
const MAX_ATTEMPTS = 3;
/** Someone whose track won't start is tried this many times in one recording, so a refusal can't repeat every 20 seconds. */
const MAX_FAILS = 3;
const KEY_OK = /^clean\/[\w.-]{1,200}$/;

export async function tracksMode(): Promise<TracksMode> {
  const v = ((await storage.getSetting(MODE_KEY).catch(() => "")) || "").trim().toLowerCase();
  return (TRACKS_MODES as readonly string[]).includes(v) ? (v as TracksMode) : "off";
}

/** This account's own switch, which beats the mode: "on" | "off" | "" (follow the mode). */
const ownSwitch = async (email: string) => ((await storage.getSetting(`tracks:${email}`)) || "").trim().toLowerCase();

/** Whether this account's recordings get a track per person. */
export async function tracksOnFor(emailIn: string): Promise<boolean> {
  const email = norm(emailIn);
  if (!email) return false;
  const own = await ownSwitch(email).catch(() => "");
  if (own === "on") return true;
  if (own === "off") return false;
  if ((await tracksMode()) !== "pro") return false;
  if (isOwnerAccount(email)) return true;
  if (await storage.isAdminEmail(email).catch(() => false)) return true;
  return (await planKeyOf(email)) === "pro";
}

// ---- "Also record each person's camera" -------------------------------------
// One tick per studio, kept for the next recordings. It only counts while the account gets separate tracks, and it's
// forgotten when they leave Pro, so coming back starts unticked.
const videoKey = (studioId: number) => `tracks-video:${studioId}`;

/** What the Studio shows and the recorder does. The same answer everywhere, so the guest's page never says otherwise. */
export async function studioTracks(s: { id: number; ownerEmail: string }): Promise<StudioTracks> {
  const [on, saved] = await Promise.all([tracksOnFor(s.ownerEmail), storage.getSetting(videoKey(s.id)).catch(() => "")]);
  if (saved === "on" && !on) await forgetCameras(s.ownerEmail).catch(() => {});
  return { on, video: on && saved === "on" };
}

/** The host's box. For an account without separate tracks nothing is saved, and the answer says so. */
export async function setTracksVideo(s: { id: number; ownerEmail: string }, video: boolean): Promise<StudioTracks> {
  if (!(await tracksOnFor(s.ownerEmail))) return { on: false, video: false };
  await storage.setSetting(videoKey(s.id), video ? "on" : "");
  return { on: true, video };
}

/**
 * Untick the box of an account that isn't on Pro any more (Stripe's webhook, and any read that finds it). The mode being
 * off, or a database that didn't answer, is not leaving Pro: the subscription is read here so a failure throws and the tick stays.
 */
export async function forgetCameras(emailIn: string): Promise<void> {
  const email = norm(emailIn);
  if (!email || isOwnerAccount(email) || (await ownSwitch(email)) === "on" || (await storage.isAdminEmail(email))) return;
  const sub = await storage.getSubscription(email);
  if (sub?.plan === "pro" && ["active", "trialing", "past_due"].includes(sub.status)) return;
  await schemaIsReady();
  const [s] = await db.select({ id: personalStudios.id }).from(personalStudios).where(eq(personalStudios.ownerEmail, email)).limit(1);
  if (s && (await storage.getSetting(videoKey(s.id)))) await storage.setSetting(videoKey(s.id), "");
}

type Person = {
  identity: string; name?: string; attributes?: Record<string, string> | { [k: string]: string };
  tracks?: { sid?: string; type?: unknown; source?: unknown }[];
};
const onStage = (p: Person) => (p.attributes as Record<string, string> | undefined)?.stage !== "off";
const slug = (s: string) => s.replace(/^[a-z]+:/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 40) || "person";

async function mainFor(recordingEgressId: string): Promise<RecordingTrackRow | undefined> {
  if (!recordingEgressId) return undefined;
  const [m] = await db.select().from(recordingTracks)
    .where(and(eq(recordingTracks.egressId, recordingEgressId), eq(recordingTracks.role, "main"), eq(recordingTracks.status, "recording"))).limit(1);
  return m;
}

/**
 * What this recording takes of someone on stage: each mic they have published, or, with cameras on, the person whole.
 * Nothing yet for someone whose mic isn't published: the next look at the room finds it.
 */
async function startPart(main: RecordingTrackRow, p: Person, endingIds: number[] = []): Promise<void> {
  if (!isTrackPerson(p.identity, main.studioId) || !onStage(p)) return;
  if (main.kind !== "audio") return startOne(main, p, "", endingIds);
  if (isExtraCamera(p.identity)) return;
  await Promise.all(micTracksOf(p).map((sid) => startOne(main, p, sid, endingIds)));
}

/**
 * One part, unless it's already running. The check and the row are one step under a lock, so the Record button, the
 * webhooks, the stage button and the look at the room can't start two parts for the same person at once.
 * micSid: the mic track to copy; "" records their camera and mic together.
 */
async function startOne(main: RecordingTrackRow, p: Person, micSid: string, endingIds: number[]): Promise<void> {
  const name = String(p.name || "").trim().slice(0, 60) || (isExtraCamera(p.identity) ? "Camera" : "Guest");
  const person = personKey(p.identity, name, main.studioId);
  const kind = micSid ? "audio" : isExtraCamera(p.identity) ? "video" : "av";
  const placeholder = `starting-${p.identity}`;
  const row = await inTransaction(async (tx) => {
    const q = tx as unknown as typeof db;
    await q.execute(sql`SELECT pg_advisory_xact_lock(48231, hashtext(${`${main.recordingId}:${p.identity}`}))`);
    // A part LiveKit is already ending (they were just sent backstage) doesn't count: it's filed when LiveKit reports it.
    // A mic published again (a dropped connection) is a new track, so the old one's part doesn't count either.
    const theirs = (await q.select({ id: recordingTracks.id, status: recordingTracks.status, path: recordingTracks.path }).from(recordingTracks)
      .where(and(eq(recordingTracks.recordingId, main.recordingId), eq(recordingTracks.role, "person"), eq(recordingTracks.identity, p.identity))))
      .filter((r) => trackSidOf(r.path) === micSid);
    if (theirs.some((r) => r.status === "recording" && !endingIds.includes(r.id))) return null;
    if (theirs.filter((r) => r.status === "failed").length >= MAX_FAILS) return null;
    const [{ n }] = (await q.execute(sql`select count(*)::int as n from recording_tracks where recording_id = ${main.recordingId} and person = ${person} and role = 'person'`)) as unknown as { n: number }[];
    const part = Number(n) + 1;
    const [made] = await q.insert(recordingTracks).values({
      recordingId: main.recordingId, studioId: main.studioId, role: "person", egressId: placeholder, identity: p.identity, name, person, kind,
      path: `${main.path}/tracks/raw/${slug(person)}-part${part}-${p.identity}${micSid ? `-${micSid}.ogg` : ".mp4"}`, status: "recording", createdAt: now(),
    }).returning();
    return made;
  });
  if (!row) return;
  try {
    const egressId = micSid
      ? await startMicRecording(roomOf(main.studioId), micSid, row.path)
      : await startPersonRecording(roomOf(main.studioId), p.identity, row.path);
    await db.update(recordingTracks).set({ egressId }).where(eq(recordingTracks.id, row.id));
    // The recording ended while this one was starting: nothing else would stop it for ten minutes.
    const [m] = await db.select({ status: recordingTracks.status }).from(recordingTracks).where(eq(recordingTracks.id, main.id)).limit(1);
    if (m && m.status !== "recording") await stopEgressById(egressId).catch(() => {});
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
    if (!isLiveKitConfigured()) return;
    const want = await studioTracks(s);
    if (!want.on) return;
    await schemaIsReady();
    const [main] = await db.insert(recordingTracks).values({
      // The box as it stands now holds for the whole recording.
      recordingId, studioId: s.id, role: "main", kind: want.video ? "av" : "audio", egressId: mainEgressId, path: filepath.replace(/\.mp4$/, ""), status: "recording", createdAt: now(),
    }).returning();
    const people = await rooms().listParticipants(roomOf(s.id));
    await Promise.all(people.map((p) => startPart(main, p)));
  } catch (err) {
    console.error(`[tracks] studio ${s.id}: separate tracks didn't start:`, err);
  }
}

/** Stop was pressed (or the empty studio was ended): every part stops now, not when we next hear from LiveKit. Never throws. */
export async function stopTracks(mainEgressId: string): Promise<void> {
  try {
    const main = await mainFor(mainEgressId);
    if (!main) return;
    const running = await db.select().from(recordingTracks)
      .where(and(eq(recordingTracks.recordingId, main.recordingId), eq(recordingTracks.role, "person"), eq(recordingTracks.status, "recording")));
    await Promise.all(running.filter((r) => !r.egressId.startsWith("starting-")).map((r) => stopEgressById(r.egressId).catch(() => {})));
  } catch (err) {
    console.error("[tracks] stopping the parts failed:", err);
  }
}

/** A part younger than this isn't checked against the room yet: LiveKit may not list its mic for a moment. */
const SETTLE_MS = 10_000;
/**
 * One look at a recording studio's room: a part for everyone on stage who has none (they joined, came back, or
 * published their mic since), and a stop for any mic that's gone or backstage. Never throws.
 */
async function syncRoom(main: RecordingTrackRow): Promise<void> {
  try {
    const [s] = await db.select().from(personalStudios).where(eq(personalStudios.id, main.studioId)).limit(1);
    if (!s || s.recordingEgressId !== main.egressId) return;
    // The rows before the room, so a mic published in between is never taken for one that's gone.
    const running = await db.select().from(recordingTracks)
      .where(and(eq(recordingTracks.recordingId, main.recordingId), eq(recordingTracks.role, "person"), eq(recordingTracks.status, "recording")));
    const people = await rooms().listParticipants(roomOf(main.studioId));
    await Promise.all(people.map((p) => startPart(main, p)));
    if (main.kind !== "audio") return;
    const live = new Set(people.filter((p) => isTrackPerson(p.identity, main.studioId) && onStage(p)).flatMap((p) => micTracksOf(p)));
    for (const r of running) {
      const sid = trackSidOf(r.path);
      if (!sid || live.has(sid) || r.egressId.startsWith("starting-") || Date.now() - Date.parse(r.createdAt) < SETTLE_MS) continue;
      await stopEgressById(r.egressId).catch(() => {});
    }
  } catch (err) {
    console.warn(`[tracks] ${main.recordingId}: couldn't look at the room:`, (err as Error).message);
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
      // Back on stage soon after going backstage (live test, 22 Dec): their last part is still ending, and a webhook may never
      // tell us when it's done. Ask LiveKit; one that's ending or ended doesn't stop a new part, and an ended one is filed now.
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

/**
 * participant_joined: someone on stage came in while their studio records with tracks (the owner, an extra camera).
 * track_published / track_unpublished: a mic came or went, when mics are recorded on their own. LiveKit's track events
 * don't say whether that person is on stage, so those look at the room.
 */
export async function onTracksJoin(event: WebhookLike): Promise<void> {
  const mic = event.event === "track_published" || event.event === "track_unpublished";
  if (event.event !== "participant_joined" && !mic) return;
  const m = /^my-(\d+)$/.exec(event.room?.name ?? "");
  const identity = event.participant?.identity ?? "";
  if (!m || !identity) return;
  const studioId = Number(m[1]);
  if (!isTrackPerson(identity, studioId)) return;
  await schemaIsReady();
  const [s] = await db.select().from(personalStudios).where(eq(personalStudios.id, studioId)).limit(1);
  if (!s?.recordingEgressId) return;
  const main = await mainFor(s.recordingEgressId);
  if (mic) return main?.kind === "audio" ? syncRoom(main) : undefined;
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
    // A copied mic's file type is LiveKit's to pick, so its name can come back different from the one we asked for.
    ...(row.kind === "audio" && row.role === "person" && file?.filename ? { path: String(file.filename) } : {}),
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
 * LiveKit's webhooks can go missing (live test, 22 Dec: none arrived for a whole recording), so every track still
 * marked recording is checked against LiveKit itself and filed the way its egress_ended would have filed it. Composites
 * first (that stops their parts), parts on the next pass. A recording still running gets a look at its room (syncRoom),
 * for the joins and mics no webhook told us about. From the worker's claim (at most every 20 s per instance), the
 * studio's minute cron, the admin view and the 15-minute reconcile. Returns how many it filed. Never throws.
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
      if (!info) continue;
      if (Number(info.status) < 3) {
        if (r.role === "main" && Number(info.status) < 2) await syncRoom(r);
        continue;
      }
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
  people: { person: string; name: string; kind: "av" | "video" | "audio"; parts: { part: number; url: string; startMs: number; durationSec: number; spanSec: number }[] }[];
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
    const p = people.get(r.person) ?? { person: r.person, name: r.name, kind: (r.kind === "audio" ? "audio" : "video") as "av" | "video" | "audio", parts: [] };
    p.name = r.name || p.name;
    if (r.kind === "av") p.kind = "av";
    p.parts.push({
      part: p.parts.length + 1, url: await signedRecordingUrl(r.path, 12 * 3600), startMs, durationSec: r.durationSec,
      // How long LiveKit was recording it. A mic that was muted at first has a shorter file than this.
      spanSec: Math.max(0, Math.round(nsToMs(r.endedNs) - startMs) / 1000),
    });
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

/** Which of these recordings have separate tracks, for the Library's rows (hasTracks). */
export async function trackedRecordingIds(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  await schemaIsReady();
  const rows = await db.select({ id: recordingTracks.recordingId }).from(recordingTracks)
    .where(and(eq(recordingTracks.role, "main"), inArray(recordingTracks.recordingId, ids)));
  return new Set(rows.map((r) => r.id));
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
