// MilitaryVoices Radio runs itself: every minute this starts each day's
// broadcast a few minutes before 7 am ET, renews the stream before LiveKit's
// 12-hour cap, and stops it after 10 pm. What goes out is the program page
// (/dx/program), which follows the clock. No producer needed.
//
// Recording is per live show, not the whole day (PM for Andrew, 5 Dec 2026: the
// all-day file was most of November's LiveKit overage). A live booking's file
// starts just before its on-air time once someone from the booking is in the
// room, and stops just after it ends (or after the host leaves). Encores, open
// time, replays and cards are never recorded. State per booking is
// site_settings "dx:rec:<signupId>": {egressId, startedAt, restartAt, done}.
// The host's Library copy is still cut from that file by radioLibrary.ts.
//
// Where it streams: the day's own house destinations (Admin → Studio on that
// event), plus those of the event named in site_settings
// "dx:destinations-event", so LiveOne and YouTube can be set once for the week.
// State per day is in site_settings "dx:air:<eventId>": {started, egressAt, done}.
//
// While Radio is switched off (radioOff, site_settings "dx:off") the pass starts and records nothing, and takes any day
// still on air off. POST /api/admin/radio/off flips it.
import type { Express, RequestHandler } from "express";
import { storage } from "./storage.js";
import { slackNote } from "./slack.js";
import { isLiveKitConfigured, isRecordingConfigured, roomName, rooms, startBroadcast, startSegmentRecording, stopEgressById, updateBroadcastTargets, egressIsActive, type BroadcastTarget } from "./livekit.js";
import { ensureRecordingsBucket } from "./recordingStorage.js";
import { dxEventIds, radioOff } from "./digitalExperience.js";
import { bookingTimes } from "./booth.js";

const LEAD_MS = 3 * 60_000;
/** Before LiveKit's 12-hour stream cap: at 11 hours (6 pm on a 7 am start, a slot boundary, so the change lands on an intro card). */
const RENEW_MS = 11 * 3600_000;

type Air = { started?: string; egressAt?: string; done?: string; error?: string; /** Taken off by the off switch, so switching Radio back on that day puts it on again. */ off?: boolean };
const readAir = async (id: number): Promise<Air> => { try { return JSON.parse((await storage.getSetting(`dx:air:${id}`)) ?? "{}") as Air; } catch { return {}; } };
const writeAir = (id: number, a: Air) => storage.setSetting(`dx:air:${id}`, JSON.stringify(a));

export function programUrl(origin: string): string {
  return `${origin}/dx/program`;
}

async function houseTargets(eventId: number): Promise<BroadcastTarget[]> {
  const from = Number(await storage.getSetting("dx:destinations-event")) || 0;
  const ids = Array.from(new Set([eventId, from].filter(Boolean)));
  const out: BroadcastTarget[] = [];
  for (const id of ids) {
    for (const d of await storage.listDestinations(id)) {
      if (!d.enabled || d.signupId || !d.rtmpUrl || !d.streamKey) continue;
      const url = `${d.rtmpUrl.replace(/\/+$/, "")}/${d.streamKey}`;
      if (!out.some((t) => t.url === url)) out.push({ url, label: d.label || d.platform });
    }
  }
  return out;
}

/** Put a day on air now: the room and the stream to its destinations. Each live show records itself (recordShows). */
export async function startDay(id: number, origin: string): Promise<string> {
  const ev = await storage.getEventById(id);
  if (!ev) throw new Error("No such day.");
  let studio = await storage.getOrCreateStudio(id);
  // Radio's one studio (dx:studio) follows the day it puts on air, so the console and anything reading
  // studio.eventId see today's day, not the day the studio was first made for.
  if (studio.eventId !== id && (await storage.radioStudioFor(id))?.id === studio.id) studio = (await storage.updateStudio(studio.id, { eventId: id })) ?? studio;
  const room = roomName(studio.id);
  // The room has to outlive the gaps when no one's in it, or the stream ends with it.
  await rooms().createRoom({ name: room, emptyTimeout: 20 * 3600, departureTimeout: 20 * 3600 }).catch(() => {});
  const targets = await houseTargets(id);
  let broadcastEgressId = "";
  if (targets.length) broadcastEgressId = await startBroadcast(room, targets, programUrl(origin));
  await storage.updateStudio(studio.id, { broadcastEgressId, recordingEgressId: "", status: "Live" });
  await writeAir(id, { started: new Date().toISOString(), egressAt: broadcastEgressId ? new Date().toISOString() : "" });
  return `${ev.name}: on air (${targets.map((t) => t.label).join(", ") || "no destinations"})`;
}

/** Take a day off air: the stream stops, and any show still recording. */
export async function stopDay(id: number): Promise<string> {
  const ev = await storage.getEventById(id);
  const studio = await storage.getOrCreateStudio(id);
  if (studio.broadcastEgressId) await stopEgressById(studio.broadcastEgressId).catch(() => {});
  if (studio.recordingEgressId) await stopEgressById(studio.recordingEgressId).catch(() => {});
  for (const s of await storage.listSignups(id)) {
    const r = await readRec(s.id);
    if (r.egressId && !r.done) { await stopEgressById(r.egressId).catch(() => {}); await writeRec(s.id, { ...r, done: new Date().toISOString() }); }
  }
  const retiring = await storage.getSetting(`retire_egress:${studio.id}`);
  if (retiring) { await stopEgressById(retiring).catch(() => {}); await storage.setSetting(`retire_egress:${studio.id}`, ""); }
  await storage.updateStudio(studio.id, { broadcastEgressId: "", recordingEgressId: "", status: "Offline" });
  // Stopped before the day itself (a rehearsal): forget it, so the day still starts on its own.
  if (ev && Date.now() < Date.parse(ev.startAtUtc) - LEAD_MS) await writeAir(id, {});
  else { const air = await readAir(id); await writeAir(id, { ...air, started: air.started || new Date().toISOString(), done: new Date().toISOString() }); }
  return `${ev?.name ?? id}: off air`;
}

export { readAir };

/** A show's recording starts this long before its on-air time: two cron passes, so one always lands before the intro. */
const REC_LEAD_MS = 150_000;
/** And stops this long after it ends (or after the host leaves), so the outro is in the file. */
const REC_TAIL_MS = 30_000;
type Rec = { egressId?: string; startedAt?: string; restartAt?: string; done?: string; skipped?: string };
const recKey = (signupId: number) => `dx:rec:${signupId}`;
const readRec = async (signupId: number): Promise<Rec> => { try { return JSON.parse((await storage.getSetting(recKey(signupId))) ?? "{}") as Rec; } catch { return {}; } };
const writeRec = (signupId: number, r: Rec) => storage.setSetting(recKey(signupId), JSON.stringify(r));
const etTime = (t: number) => new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

type Lk = {
  present: (room: string) => Promise<Set<string> | null>;
  start: (room: string, filepath: string, url: string) => Promise<string>;
  stop: (egressId: string) => Promise<void>;
  active: (egressId: string) => Promise<boolean>;
};
const liveKit: Lk = {
  present: async (room) => {
    try { const out = new Set<string>(); for (const p of await rooms().listParticipants(room)) { const sid = p.attributes?.signupId; if (sid) out.add(String(sid)); } return out; } catch { return null; }
  },
  start: async (room, filepath, url) => { await ensureRecordingsBucket(); return startSegmentRecording(room, filepath, url); },
  stop: async (egressId) => { await stopEgressById(egressId).catch(() => {}); },
  active: (egressId) => egressIsActive(egressId).catch(() => true), // LiveKit unreachable is not evidence it stopped
};

/**
 * Record each live show on its own. Prerecorded (encore) bookings are never recorded, and a booking no one came to gets no
 * file: its recording starts only once someone from the booking is in the room (if LiveKit can't say who is, from on-air time,
 * so a show is never lost to that). It stops at the end of the show, or when the host has left. If a show's file dies
 * mid-show, a "(continued)" file starts, at most once in five minutes.
 */
export async function recordShows(
  ev: NonNullable<Awaited<ReturnType<typeof storage.getEventById>>>,
  studioId: number,
  room: string,
  origin: string,
  now: number,
  lk: Lk = liveKit,
): Promise<string[]> {
  const did: string[] = [];
  if (!isRecordingConfigured()) return did;
  const shows = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled" && s.showFormat !== "prerecorded");
  let present: Set<string> | null | undefined;
  for (const s of shows) {
    const t = bookingTimes(ev, s);
    if (now < t.onAirStart - REC_LEAD_MS) continue;
    const r = await readRec(s.id);
    if (r.done) continue;
    const endedRaw = await storage.getSetting(`dx:ended:${s.id}`);
    const ended = endedRaw ? Date.parse(endedRaw) : NaN;
    const stopAt = Math.min(t.onAirEnd, Number.isFinite(ended) ? ended : Infinity) + REC_TAIL_MS;
    const filepath = (tag: string) => `event-${ev.id}/show-${s.id}-${new Date(now).toISOString().replace(/[:.]/g, "-")}${tag}.mp4`;
    if (!r.egressId) {
      // Over before anyone came (or ended early before we began): nothing to keep.
      if (now >= stopAt || Number.isFinite(ended)) { await writeRec(s.id, { ...r, done: new Date(now).toISOString(), skipped: Number.isFinite(ended) ? "no one came" : "never started" }); continue; }
      if (present === undefined) present = await lk.present(room);
      const here = present ? present.has(String(s.id)) : now >= t.onAirStart;
      if (!here) continue;
      const fp = filepath("");
      const egressId = await lk.start(room, fp, programUrl(origin));
      await storage.createRecording({ eventId: ev.id, studioId, signupId: s.id, email: "", title: s.podcastName || ev.name, egressId, filepath: fp });
      await writeRec(s.id, { egressId, startedAt: new Date(now).toISOString() });
      did.push(`${s.podcastName}: recording`);
      continue;
    }
    if (now >= stopAt) {
      await lk.stop(r.egressId);
      await writeRec(s.id, { ...r, done: new Date(now).toISOString() });
      did.push(`${s.podcastName}: recording stopped`);
      continue;
    }
    // Still on: a file that died mid-show gets a "(continued)" one (one in the first three minutes is still starting up).
    const since = Date.parse(r.restartAt || r.startedAt || "");
    if (Number.isFinite(since) && now - since < (r.restartAt ? 5 * 60_000 : 3 * 60_000)) continue;
    if (await lk.active(r.egressId)) continue;
    const fp = filepath("-continued");
    const egressId = await lk.start(room, fp, programUrl(origin));
    await storage.createRecording({ eventId: ev.id, studioId, signupId: s.id, email: "", title: `${s.podcastName || ev.name} (continued)`, egressId, filepath: fp });
    await writeRec(s.id, { ...r, egressId, restartAt: new Date(now).toISOString() });
    await slackNote(`:movie_camera: The recording of ${s.podcastName} on ${ev.name} had stopped, so a new one started at ${etTime(now)} ET.`);
    did.push(`${s.podcastName}: recording had stopped, started again`);
  }
  return did;
}

/** One pass over the week. Returns what it did, for the cron's log. */
/**
 * A host who leaves before their time is up (or never turns up): once nobody from their booking has been in the room for
 * 90 seconds (three minutes if they never came), the show ends as if they'd pressed "End my show early": the outro plays
 * and open time takes the rest of the slot, so the station never sits with an empty booth.
 */
async function watchHosts(ev: NonNullable<Awaited<ReturnType<typeof storage.getEventById>>>, room: string, now: number): Promise<string[]> {
  const did: string[] = [];
  const live = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled" && s.showFormat !== "prerecorded").filter((s) => {
    const t = bookingTimes(ev, s);
    return now >= t.onAirStart && now < t.onAirEnd;
  });
  if (!live.length) return did;
  const present = new Set<string>();
  try { for (const p of await rooms().listParticipants(room)) { const sid = p.attributes?.signupId; if (sid) present.add(String(sid)); } } catch { return did; }
  for (const s of live) {
    const key = `dx:seen:${s.id}`;
    if (present.has(String(s.id))) { await storage.setSetting(key, new Date(now).toISOString()); continue; }
    if (await storage.getSetting(`dx:ended:${s.id}`)) continue;
    const seen = Date.parse((await storage.getSetting(key)) ?? "");
    const base = Number.isFinite(seen) ? seen : bookingTimes(ev, s).onAirStart;
    if (now - base > (Number.isFinite(seen) ? 90_000 : 180_000)) {
      await storage.setSetting(`dx:ended:${s.id}`, new Date(now).toISOString());
      did.push(`${s.podcastName}: ${Number.isFinite(seen) ? "host left" : "no one came"}, moving on`);
    }
  }
  return did;
}

/** Who is in the room for each booking, and whether any of them is sending sound (an unmuted audio track). */
export type BoothSound = Map<string, { people: number; sound: boolean }>;
async function boothSound(room: string): Promise<BoothSound | null> {
  try {
    const out: BoothSound = new Map();
    for (const p of await rooms().listParticipants(room)) {
      const sid = p.attributes?.signupId;
      if (!sid) continue;
      const cur = out.get(sid) ?? { people: 0, sound: false };
      cur.people += 1;
      if ((p.tracks ?? []).some((t) => t.type === 0 /* AUDIO */ && !t.muted)) cur.sound = true;
      out.set(sid, cur);
    }
    return out;
  } catch {
    return null; // LiveKit unreachable is not evidence of silence
  }
}

/** How long a booking can be in the room with no sound before the desk hears about it. */
const SILENT_MS = 60_000;
type Silent = { since?: string; posted?: string };

/**
 * Dead air (PM, 10 Dec, after Frank's 17:00Z slot went out silent: his booth was in the room but his browser never sent
 * a mic): once a live booking's people have been in the room for a minute of their on-air time with nobody sending
 * sound, the desk gets one Slack post in #mv-inbox so someone can call the host. Once per booking, never again. It only
 * reads LiveKit; it changes nothing on air. A clip the host is playing counts as sound. State per booking is site_settings
 * "dx:silent:<signupId>": {since, posted}.
 */
export async function watchSilence(
  ev: NonNullable<Awaited<ReturnType<typeof storage.getEventById>>>,
  room: string,
  now: number,
  read: (room: string) => Promise<BoothSound | null> = boothSound,
  post: typeof slackNote = slackNote,
): Promise<string[]> {
  const did: string[] = [];
  const live = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled" && s.showFormat !== "prerecorded").filter((s) => {
    const t = bookingTimes(ev, s);
    return now >= t.onAirStart && now < t.onAirEnd;
  });
  if (!live.length) return did;
  let sound: BoothSound | null | undefined;
  for (const s of live) {
    const key = `dx:silent:${s.id}`;
    let st: Silent = {};
    try { st = JSON.parse((await storage.getSetting(key)) ?? "{}") as Silent; } catch { /* start fresh */ }
    if (st.posted || (await storage.getSetting(`dx:ended:${s.id}`))) continue;
    if (sound === undefined) sound = await read(room);
    if (!sound) return did;
    const here = sound.get(String(s.id));
    let clip = false;
    try {
      const c = JSON.parse((await storage.getSetting(`dx:clip:${s.id}`)) ?? "{}") as { startedAt?: string; durationSec?: number };
      const at = Date.parse(c.startedAt ?? "");
      clip = Number.isFinite(at) && now >= at && now < at + (Number(c.durationSec) || 0) * 1000;
    } catch { /* no clip */ }
    // Nobody from the booking here is watchHosts' job; sound or a clip playing is fine.
    if (!here || here.sound || clip) {
      if (st.since) await storage.setSetting(key, JSON.stringify({}));
      continue;
    }
    const since = Math.max(Date.parse(st.since ?? "") || now, bookingTimes(ev, s).onAirStart);
    if (!st.since) await storage.setSetting(key, JSON.stringify({ since: new Date(since).toISOString() }));
    if (now - since < SILENT_MS) continue;
    await storage.setSetting(key, JSON.stringify({ since: new Date(since).toISOString(), posted: new Date(now).toISOString() }));
    const who = s.hostName ? `${s.hostName} is` : "The host is";
    await post(
      `:mute: ${s.podcastName || "A show"} is on MilitaryVoices Radio with no sound, since ${etTime(since)} ET. ${who} in the booth, but no mic is on, so listeners hear silence. Call or text them now: their browser may be blocking the mic.`,
      { label: "Watch their booth", url: `/booth/${s.id}?watch=1` },
    );
    did.push(`${s.podcastName}: no sound, desk told`);
  }
  return did;
}

const dayWindow = (ev: { startAtUtc: string; durationHours: number }) => { const start = Date.parse(ev.startAtUtc); return { start, end: start + ev.durationHours * 3600_000 }; };

/** Radio is off: take any day still on air (or a rehearsal of one to come) off, cleanly. Days long over are left alone. */
export async function stopForOff(now = Date.now()): Promise<string[]> {
  const did: string[] = [];
  for (const id of await dxEventIds()) {
    const ev = await storage.getEventById(id);
    if (!ev || now > dayWindow(ev).end + 30 * 60_000) continue;
    const air = await readAir(id);
    if (!air.started || air.done) continue;
    did.push(await stopDay(id));
    const after = await readAir(id);
    if (after.done) await writeAir(id, { ...after, off: true });
  }
  return did;
}

export async function runDxBroadcast(origin: string): Promise<string[]> {
  const did: string[] = [];
  if (!isLiveKitConfigured()) return did;
  if (await radioOff()) return stopForOff();
  const now = Date.now();
  for (const id of await dxEventIds()) {
    const ev = await storage.getEventById(id);
    if (!ev) continue;
    const start = Date.parse(ev.startAtUtc);
    const end = start + ev.durationHours * 3600_000;
    if (now < start - LEAD_MS || now > end + 30 * 60_000) continue;
    const air = await readAir(id);
    const studio = await storage.getOrCreateStudio(id);
    const room = roomName(studio.id);
    try {
      // Start: once, a few minutes ahead, so the first intro is already on air at 7.
      if (!air.started && now < end) {
        did.push(await startDay(id, origin));
        continue;
      }
      // Renew the stream before the cap: a new egress takes the outputs over.
      if (air.started && !air.done && studio.broadcastEgressId && air.egressAt && now - Date.parse(air.egressAt) > RENEW_MS && now < end) {
        const old = studio.broadcastEgressId;
        const targets = await houseTargets(id);
        await updateBroadcastTargets(old, [], targets.map((t) => t.url)).catch(() => {});
        const neu = await startBroadcast(room, targets, programUrl(origin));
        for (let i = 0; i < 30 && !(await egressIsActive(neu).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 1000));
        await stopEgressById(old).catch(() => {});
        await storage.updateStudio(studio.id, { broadcastEgressId: neu });
        await writeAir(id, { ...air, egressAt: new Date().toISOString() });
        did.push(`${ev.name}: stream renewed`);
        continue;
      }
      if (air.started && !air.done && now < end) did.push(...(await watchHosts(ev, room, now)));
      // Dead air: a booking in the room with no mic on (after watchHosts, so a show it just ended isn't reported).
      if (air.started && !air.done && now < end) did.push(...(await watchSilence(ev, room, now).catch((e) => [`silence check failed: ${(e as Error).message}`])));
      // Each live show's own recording (after watchHosts, so a host who just left stops theirs this pass).
      if (air.started && !air.done) did.push(...(await recordShows(ev, studio.id, room, origin, now)));
      // Stop: a minute after 10 pm, once the last outro has played.
      if (air.started && !air.done && now > end + 60_000) did.push(await stopDay(id));
    } catch (err) {
      const msg = (err as Error).message ?? String(err);
      console.error(`[dx] ${ev.name}:`, msg);
      await writeAir(id, { ...air, error: `${new Date().toISOString()} ${msg}`.slice(0, 300) });
      did.push(`${ev.name}: error ${msg}`);
    }
  }
  return did;
}

export function registerDxBroadcast(app: Express, origin: string, requireAdmin?: RequestHandler): void {
  if (requireAdmin) {
    const mvOnly: RequestHandler = (req, res, next) => ((req as any).studioHost || (req as any).eventAdmin ? res.status(403).json({ message: "Admins only." }) : next());
    const switchState = async () => {
      const upcoming = [];
      for (const id of await dxEventIds()) {
        const ev = await storage.getEventById(id);
        if (!ev || dayWindow(ev).end <= Date.now()) continue;
        const air = await readAir(id);
        upcoming.push({ eventId: id, name: ev.name, onAir: !!air.started && !air.done, bookings: (await storage.listSignups(id)).filter((s) => s.status !== "cancelled" && bookingTimes(ev, s).end > Date.now()).map((s) => s.id) });
      }
      return { off: await radioOff(), upcoming };
    };
    app.get("/api/admin/radio/off", requireAdmin, mvOnly, async (_req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.json(await switchState());
    });
    /**
     * The Radio off switch: { off: true } or { off: false }. Off takes a day on air off at once, empties the Radio room
     * of booths and listeners, and ends any booth's early access. It cancels no booking and writes to nobody. On lets
     * the minute cron start days again, and the day it was switched off in goes back on if it isn't over.
     */
    app.post("/api/admin/radio/off", requireAdmin, mvOnly, async (req, res) => {
      const off = req.body?.off;
      if (typeof off !== "boolean") return res.status(400).json({ message: "Send { off: true } or { off: false }." });
      const was = await radioOff();
      await storage.setSetting("dx:off", off ? "1" : "");
      const did: string[] = [];
      if (off) {
        did.push(...(await stopForOff().catch((e: Error) => [`taking the day off air failed, the cron tries again in a minute: ${e.message}`])));
        const seen = new Set<string>();
        for (const id of await dxEventIds()) {
          const ev = await storage.getEventById(id);
          if (!ev || dayWindow(ev).end <= Date.now()) continue;
          for (const s of await storage.listSignups(id)) {
            if ((await storage.getSetting(`dx:openEarly:${s.id}`)) !== "1") continue;
            await storage.setSetting(`dx:openEarly:${s.id}`, "");
            did.push(`booking ${s.id}: early access ended`);
          }
          const st = (await storage.listStudios(id))[0];
          if (!st || !isLiveKitConfigured() || seen.has(roomName(st.id))) continue;
          const room = roomName(st.id);
          seen.add(room);
          // Only Radio's own people: a booking's booth, an admin watching one, a listener.
          for (const p of await rooms().listParticipants(room).catch(() => [])) {
            if (!p.attributes?.signupId && !["listener", "watcher"].includes(p.attributes?.role ?? "")) continue;
            await rooms().removeParticipant(room, p.identity).catch(() => {});
            did.push(`${p.identity}: left the room`);
          }
        }
      } else {
        for (const id of await dxEventIds()) {
          const ev = await storage.getEventById(id);
          if (!ev || dayWindow(ev).end <= Date.now() || !(await readAir(id)).off) continue;
          await writeAir(id, {});
          did.push(`${ev.name}: goes back on air within a minute or two`);
        }
      }
      console.log(`[dx] Radio switched ${off ? "off" : "on"} (was ${was ? "off" : "on"})`, did);
      res.json({ was: was ? "off" : "on", did, ...(await switchState()) });
    });
    /** The day at a glance for Admin → Studio: on air or not, where it streams, the lineup and who's in their booth. */
    app.get("/api/admin/dx/:eventId", requireAdmin, async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const id = Number(req.params.eventId);
      if (!(await dxEventIds()).includes(id)) return res.status(404).json({ message: "Not a MilitaryVoices Radio day." });
      const ev = (await storage.getEventById(id))!;
      const studio = await storage.getOrCreateStudio(id);
      const room = roomName(studio.id);
      const inRoom = new Map<string, number>();
      try {
        for (const p of await rooms().listParticipants(room)) {
          const sid = p.attributes?.signupId;
          if (sid) inRoom.set(sid, (inRoom.get(sid) ?? 0) + 1);
        }
      } catch { /* no room yet */ }
      const start = Date.parse(ev.startAtUtc), slot = ev.slotMinutes * 60_000;
      const list = (await storage.listSignups(id)).filter((s) => s.status !== "cancelled").sort((a, b) => a.slotIndex - b.slotIndex);
      res.json({
        eventId: id,
        name: ev.name,
        startAtUtc: ev.startAtUtc,
        endAtUtc: new Date(start + ev.durationHours * 3600_000).toISOString(),
        onAir: studio.status === "Live",
        air: await readAir(id),
        destinationsEventId: Number(await storage.getSetting("dx:destinations-event")) || id,
        streams: (await houseTargets(id)).map((t) => t.label),
        bookings: list.map((s) => ({ id: s.id, show: s.podcastName, host: s.hostName, email: s.email, photo: s.photoUrl, startAtUtc: new Date(start + s.slotIndex * slot).toISOString(), endAtUtc: new Date(start + (s.slotIndex + (s.slotSpan || 1)) * slot).toISOString(), inBooth: inRoom.get(String(s.id)) ?? 0 })),
      });
    });
    /** Put the day on air now, or take it off: for a rehearsal, or if something needs a restart. */
    app.post("/api/admin/dx/:eventId/air", requireAdmin, async (req, res) => {
      const id = Number(req.params.eventId);
      if (!(await dxEventIds()).includes(id)) return res.status(404).json({ message: "Not a MilitaryVoices Radio day." });
      if (!isLiveKitConfigured()) return res.status(503).json({ message: "The studio isn't switched on." });
      try {
        const studio = await storage.getOrCreateStudio(id);
        if (req.body?.action === "stop") return res.json({ did: await stopDay(id) });
        if (await radioOff()) return res.status(409).json({ off: true, message: "Radio is switched off. Switch it on first." });
        if (studio.status === "Live") return res.status(409).json({ message: "Already on air." });
        res.json({ did: await startDay(id, origin) });
      } catch (err) {
        res.status(502).json({ message: (err as Error).message || "Couldn't do that." });
      }
    });
  }
  app.get("/api/cron/dx-broadcast", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== secret) return res.status(401).json({ message: "Not authorised." });
    res.json({ did: await runDxBroadcast(origin) });
  });
}
