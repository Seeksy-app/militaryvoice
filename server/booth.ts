// MilitaryVoices Radio booth: a podcaster's own simple studio for their
// booking, and the schedule the broadcast plays from. No producer, no scenes:
// the clock decides who's on (see client/src/pages/Program.tsx).
//
// Everyone on a day shares that day's LiveKit room; each person carries their
// booking's id as an attribute, so the program shows only the booking on the
// clock and each booth only shows its own people.
import crypto from "node:crypto";
import type { Express, RequestHandler } from "express";
import { storage, db } from "./storage.js";
import { eq } from "drizzle-orm";
import { recordings as recordingsTable } from "../shared/schema.js";
import { getAdminEmail, getSessionEmail } from "./session.js";
import { isLiveKitConfigured, publicLiveKitUrl, roomName, studioToken, rooms, egressIsActive } from "./livekit.js";
import { AccessToken } from "livekit-server-sdk";
import { scriptKeyOk } from "./adminKey.js";
import { MILITARY_KEYTERMS } from "../shared/captions.js";
import { dxEventIds, radioOff, OFF_LINE } from "./digitalExperience.js";
import { cornerLogoOf } from "./showLogo.js";
import { buildShareCard } from "./shareCard.js";
import { signedRecordingUrl, putRecordingObject } from "./recordingStorage.js";
import { RADIO_BEDS, radioBed, radioMusicCredits, type RadioBedJob } from "./studioLibrary.js";
import type { EventRow, SignupRow } from "../shared/schema.js";
import { listenForVodChecks, vodStatus, setVodFormat, startVodCheck, removeVodFile, vodPreviewUrl, vodChangesCloseMs, UPLOAD_KEY, VOD_CLOSE_MIN } from "./radioVod.js";

/** How early the booth opens, and how long after their end it stays open. */
const OPENS_MIN = 60;
const CLOSES_MIN = 10;

const secret = () => process.env.SESSION_SECRET ?? "";
/** The guest link's key: signed, not stored, so there's nothing to leak. */
export function boothGuestKey(signupId: number): string {
  return crypto.createHmac("sha256", secret()).update(`booth:${signupId}`).digest("base64url").slice(0, 22);
}
const keyOk = (signupId: number, g: unknown) => typeof g === "string" && g.length === 22 && crypto.timingSafeEqual(Buffer.from(g), Buffer.from(boothGuestKey(signupId)));
/**
 * A one-off host link for a host stuck at the sign-in code: an admin makes it (GET /api/admin/booth/:id/host-link),
 * it goes in the same ?g= place, and it only works on the day it was made (Eastern), so it can't be reused later.
 */
const etDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
function boothHostKey(signupId: number, day = etDay()): string {
  return crypto.createHmac("sha256", secret()).update(`booth-host:${signupId}:${day}`).digest("base64url").slice(0, 22);
}
const hostKeyOk = (signupId: number, g: unknown) => typeof g === "string" && g.length === 22 && crypto.timingSafeEqual(Buffer.from(g), Buffer.from(boothHostKey(signupId)));


/** A clip the host is showing on air from the booth: the file (in our storage), how long it runs, and when it was started ("" while it is only uploaded and waiting). */
type ClipState = { key: string; durationSec: number; startedAt: string };
async function readClip(signupId: number): Promise<ClipState | null> {
  try { const c = JSON.parse((await storage.getSetting(`dx:clip:${signupId}`)) ?? "") as ClipState; return c?.key ? c : null; } catch { return null; }
}
/** What the program page plays right now: only a clip that has been started and hasn't finished. */
async function clipFor(signupId: number): Promise<{ url: string; startedAtMs: number; durationSec: number } | null> {
  const c = await readClip(signupId);
  if (!c?.startedAt) return null;
  const startedAtMs = Date.parse(c.startedAt);
  if (!(Date.now() < startedAtMs + (c.durationSec + 5) * 1000)) return null;
  const url = await signedRecordingUrl(c.key, 6 * 3600).catch(() => "");
  return url ? { url, startedAtMs, durationSec: c.durationSec } : null;
}
/** What the host's booth shows: nothing, a clip waiting to be played, or one on air. */
async function clipStatus(signupId: number): Promise<{ ready: boolean; playing: boolean; durationSec: number; startedAtMs: number } | null> {
  const c = await readClip(signupId);
  if (!c) return null;
  const startedAtMs = c.startedAt ? Date.parse(c.startedAt) : 0;
  const playing = !!startedAtMs && Date.now() < startedAtMs + c.durationSec * 1000;
  return { ready: true, playing, durationSec: c.durationSec, startedAtMs };
}

const ms = (iso: string) => Date.parse(iso);
/** A booking's block, and when they're live inside it (the station's intro and outro either side). */
export function bookingTimes(ev: EventRow, s: Pick<SignupRow, "slotIndex" | "slotSpan">) {
  const start = ms(ev.startAtUtc) + s.slotIndex * ev.slotMinutes * 60_000;
  const end = start + Math.max(1, s.slotSpan || 1) * ev.slotMinutes * 60_000;
  const lead = ev.bufferPosition === "both" ? (ev.bufferMinutes / 2) * 60_000 : ev.bufferPosition === "before" ? ev.bufferMinutes * 60_000 : 0;
  const tail = ev.bufferPosition === "both" ? (ev.bufferMinutes / 2) * 60_000 : ev.bufferPosition === "after" ? ev.bufferMinutes * 60_000 : 0;
  return { start, end, onAirStart: start + lead, onAirEnd: end - tail };
}

async function bookingFor(id: number): Promise<{ s: SignupRow; ev: EventRow } | null> {
  const s = await storage.getSignupById(id);
  if (!s || s.status === "cancelled" || !(await dxEventIds()).includes(s.eventId)) return null;
  const ev = await storage.getEventById(s.eventId);
  return ev ? { s, ev } : null;
}

/** The day for listeners: the one on today (Eastern), else the next one, else the last one. */
async function radioDay(): Promise<EventRow | undefined> {
  const days: EventRow[] = [];
  for (const id of await dxEventIds()) { const ev = await storage.getEventById(id); if (ev) days.push(ev); }
  days.sort((a, b) => ms(a.startAtUtc) - ms(b.startAtUtc));
  const now = Date.now();
  const end = (e: EventRow) => ms(e.startAtUtc) + e.durationHours * 3600_000;
  const et = (t: number) => new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York" });
  return days.find((e) => et(ms(e.startAtUtc)) === et(now) && end(e) > now) ?? days.find((e) => ms(e.startAtUtc) > now) ?? days[days.length - 1];
}


/** The station's spoken clips (made on the Alex VPS by server/radioVoice.ts + agent/radioVoice.ts, stored in R2): one welcome, one sign-off, an intro and an outro per booking. */
type VoiceMap = { welcome?: { key: string; sec: number }; signoff?: { key: string; sec: number }; map: Record<string, { introKey?: string; outroKey?: string }> };
async function readVoice(): Promise<VoiceMap> {
  try { const j = JSON.parse((await storage.getSetting("dx:voice")) ?? "{}"); return { welcome: j.welcome, signoff: j.signoff, map: j.map ?? {} }; } catch { return { map: {} }; }
}

/**
 * The station's music for off-air listening: each Radio bed once, in the day's order (welcome, intro, outro,
 * sign-off, then the dead-air bed), with its CC BY 4.0 credit. A bed whose link won't sign is left out.
 */
async function stationLoop(): Promise<Array<{ title: string; artist: string; credit: string; page: string; sec: number; url: string }>> {
  const seen = new Set<string>();
  const out: Array<{ title: string; artist: string; credit: string; page: string; sec: number; url: string }> = [];
  for (const job of Object.keys(RADIO_BEDS) as RadioBedJob[]) {
    let x;
    try { x = radioBed(job); } catch { continue; }
    if (seen.has(x.slug)) continue;
    seen.add(x.slug);
    const url = await signedRecordingUrl(x.key, 6 * 3600).catch(() => "");
    if (url) out.push({ title: x.source.title, artist: x.source.artist, credit: x.source.credit ?? "", page: x.source.page, sec: x.sec, url });
  }
  return out;
}

/** An admin can open one booking's booth early, so the host and guests can get in before the hour. */
async function openEarly(signupId: number): Promise<boolean> {
  return (await storage.getSetting(`dx:openEarly:${signupId}`)) === "1";
}

/**
 * Booth captions (Andrew, 10 Dec: "Yes, build it"): the free captions worker on the Alex VPS (agent/boothCaptions.ts,
 * whisper.cpp, no paid API) asks this every 10 s. While a live booking is on air it gets that booking and a hidden
 * pass to the station's room that can only send data (the caption lines) and never audio or video; otherwise on: false
 * and it leaves. It captions only the people carrying that booking's signupId: the next host often waits in the same
 * room early, with a live mic.
 */
export function registerBoothCaptions(app: Express, requireAgent: RequestHandler): void {
  app.get("/api/agent/booth-captions/room", requireAgent, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    // Its heartbeat for Admin → System health (loaded when called, so booth.ts never imports health.ts at the top).
    void import("./health.js").then((h) => h.beat("booth-captions")).catch(() => {});
    if (!isLiveKitConfigured() || (await radioOff())) return res.json({ on: false });
    const ev = await radioDay();
    if (!ev) return res.json({ on: false });
    // Look, don't make: no studio yet means nothing is on air.
    const studio = (await storage.listStudios(ev.id))[0];
    if (!studio) return res.json({ on: false });
    const now = Date.now();
    const live = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled" && s.showFormat !== "prerecorded").find((s) => {
      const t = bookingTimes(ev, s);
      return now >= t.onAirStart && now < t.onAirEnd;
    });
    if (!live || (await storage.getSetting(`dx:ended:${live.id}`))) return res.json({ on: false });
    const t = bookingTimes(ev, live);
    const room = roomName(studio.id);
    const at = new AccessToken(process.env.LIVEKIT_API_KEY ?? "", process.env.LIVEKIT_API_SECRET ?? "", { identity: "booth-captions", name: "Captions", ttl: "2h" });
    // Hidden: no tile, never on the station. It may only send data (the caption lines), never audio or video.
    at.addGrant({ room, roomJoin: true, hidden: true, canPublish: false, canSubscribe: true, canPublishData: true });
    const prompt = Array.from(new Set([live.podcastName, live.hostName, ...MILITARY_KEYTERMS].map((x) => String(x ?? "").trim()).filter(Boolean))).join(", ");
    res.json({ on: true, room, url: publicLiveKitUrl(), token: await at.toJwt(), signupId: live.id, show: live.podcastName, host: live.hostName, prompt, offAirAtUtc: new Date(t.onAirEnd).toISOString() });
  });
}

export function registerBooth(app: Express): void {
  listenForVodChecks();
  /** Open (or close again) one booth before its hour. Admin only. */
  app.post("/api/admin/booth/:id/open-early", async (req, res) => {
    // An admin's browser, or our own scripts with the admin script key (10 Dec: Frank's check-in test before his show).
    if (!getAdminEmail(req) && !scriptKeyOk(req)) return res.status(403).json({ message: "Admins only." });
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ message: "Which booking?" });
    await storage.setSetting(`dx:openEarly:${id}`, req.body?.open === false ? "" : "1");
    res.json({ ok: true, open: req.body?.open !== false });
  });
  /** Make a one-off host link (works today only, no sign-in code needed) for an admin to send to a stuck host. */
  app.get("/api/admin/booth/:id/host-link", (req, res) => {
    if (!getAdminEmail(req)) return res.status(403).json({ message: "Admins only." });
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ message: "Which booking?" });
    res.json({ link: `https://www.militaryvoices.io/booth/${id}?g=${boothHostKey(id)}`, validOn: etDay() });
  });

  /** What the program page needs to play the welcome and the sign-off. */
  async function voiceFor() {
    const v = await readVoice();
    return {
      welcomeUrl: v.welcome?.key ? await signedRecordingUrl(v.welcome.key, 6 * 3600).catch(() => "") : "",
      welcomeSec: v.welcome?.sec ?? 0,
      signoffUrl: v.signoff?.key ? await signedRecordingUrl(v.signoff.key, 6 * 3600).catch(() => "") : "",
      signoffSec: v.signoff?.sec ?? 0,
      // A soft music bed for any stretch that would otherwise be silent (a replay that ends before its slot does, a booth with
      // no one in it): HoliznaCC0's Calm Current from the Studio library since 1 Dec (Andrew: "Yes, go"), no longer ElevenLabs.
      bedUrl: await (async () => { try { return await signedRecordingUrl(radioBed("bed").key, 6 * 3600); } catch { return ""; } })(),
    };
  }

  /** Who they are to this booking, or nothing: the booking's owner or co-host signed in, an admin, or a guest with the link. */
  const roleOf = (req: Parameters<Parameters<Express["get"]>[1]>[0], s: SignupRow, g: unknown): "host" | "guest" | "admin" | null => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    if (email && (email === s.email.trim().toLowerCase() || (s.coHostEmail && email === s.coHostEmail.trim().toLowerCase()))) return "host";
    if (hostKeyOk(s.id, g)) return "host";
    if (keyOk(s.id, g)) return "guest";
    if (getAdminEmail(req)) return "admin";
    return null;
  };

  /**
   * The day's running order, for the broadcast page: who, when, and the
   * station's own pieces (filler while nobody's booked). Names and photos
   * only, the same as the public schedule. By room (the recorder's token
   * names it) or by event.
   */
  app.get("/api/booth/program", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const ids = await dxEventIds();
    let ev: EventRow | undefined;
    const room = String(req.query.room ?? "");
    if (room) {
      const matches: number[] = [];
      for (const id of ids) {
        const studio = await storage.getOrCreateStudio(id);
        if (roomName(studio.id) === room) matches.push(id);
      }
      // Radio's one studio serves every day without its own (dx:studio), so one room can match several days: the
      // clock picks (today's, else the next, else the last), the same day /api/radio shows.
      if (matches.length === 1) ev = await storage.getEventById(matches[0]);
      else if (matches.length > 1) {
        const day = await radioDay();
        ev = day && matches.includes(day.id) ? day : await storage.getEventById(matches[matches.length - 1]);
      }
    } else if (ids.includes(Number(req.query.eventId))) ev = await storage.getEventById(Number(req.query.eventId));
    if (!ev) return res.status(404).json({ message: "Not a MilitaryVoices Radio room." });
    const voice = await readVoice();
    const list = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled").sort((a, b) => a.slotIndex - b.slotIndex);
    res.json({
      eventId: ev.id,
      day: ev.name,
      startAtUtc: ev.startAtUtc,
      endAtUtc: new Date(ms(ev.startAtUtc) + ev.durationHours * 3600_000).toISOString(),
      fillerUrl: (await storage.getSetting("dx:filler-url")) ?? "",
      voice: await voiceFor(),
      // Open time plays replays (setting "dx:replays": [{key, show, host, photo, durationSec}], in play order).
      // The day's place in the week shifts where the rotation starts, so each day opens on something different.
      dayIndex: Math.max(0, ids.slice().sort((a, b) => a - b).indexOf(ev.id)),
      replays: await (async () => {
        let list: Array<{ key?: string; show?: string; host?: string; photo?: string; durationSec?: number }> = [];
        try { list = JSON.parse((await storage.getSetting("dx:replays")) ?? "[]"); } catch { list = []; }
        return Promise.all(list.filter((r) => r.key).slice(0, 200).map(async (r, i) => ({
          id: i, show: r.show ?? "", host: r.host ?? "", photo: r.photo ?? "", durationSec: r.durationSec ?? 0,
          mediaUrl: await signedRecordingUrl(r.key!, 6 * 3600).catch(() => ""),
        })));
      })(),
      bookings: await Promise.all(list.map(async (s) => {
        const t = bookingTimes(ev!, s);
        // A recorded episode rolls in its slot: the page plays this file from where the clock is.
        const key = s.showFormat === "prerecorded" ? s.recordingUrl.trim() : "";
        const mediaUrl = key ? (/^https?:\/\//i.test(key) ? key : await signedRecordingUrl(key, 6 * 3600).catch(() => "")) : "";
        // Ended early from the booth: the outro plays now, and the rest of the slot goes to open time.
        const endedRaw = await storage.getSetting(`dx:ended:${s.id}`);
        const endedMs = endedRaw ? Date.parse(endedRaw) : NaN;
        const early = Number.isFinite(endedMs) && endedMs >= t.onAirStart && endedMs < t.onAirEnd;
        if (early) { t.onAirEnd = endedMs; t.end = Math.min(t.end, endedMs + 45_000); }
        const corner = await cornerLogoOf(s.email).catch(() => ({ url: "", plate: "none" as const }));
        return { id: s.id, endedEarly: early, logo: corner.url, logoPlate: corner.plate, show: s.podcastName, host: s.hostName, photo: s.photoUrl, about: s.notes ?? "", mediaUrl, introUrl: voice.map[String(s.id)]?.introKey ? await signedRecordingUrl(voice.map[String(s.id)].introKey!, 6 * 3600).catch(() => "") : "", outroUrl: voice.map[String(s.id)]?.outroKey ? await signedRecordingUrl(voice.map[String(s.id)].outroKey!, 6 * 3600).catch(() => "") : "", startAtUtc: new Date(t.start).toISOString(), endAtUtc: new Date(t.end).toISOString(), onAirAtUtc: new Date(t.onAirStart).toISOString(), offAirAtUtc: new Date(t.onAirEnd).toISOString() };
      })),
    });
  });

  /**
   * MilitaryVoices Radio for listeners (/radio): which day, whether it's on air,
   * the day's lineup, and where else to watch (set in site_settings
   * "dx:youtube-url" / "dx:liveone-url" once those streams exist).
   */
  app.get("/api/radio", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    // Switched off: no day, whatever the clock says, so every page (an old tab too) shows nothing on air or coming up.
    if (await radioOff()) return res.json({ off: true, day: null, onAir: false, loop: [], youtube: "", liveone: "", music: [], bookings: [], open: [] });
    const ev = await radioDay();
    if (!ev) return res.json({ day: null, music: radioMusicCredits(), loop: await stationLoop() });
    // Look, don't make: every page's nav chip asks this, and a new day must not get a studio just from being read.
    const studio = (await storage.listStudios(ev.id))[0];
    const list = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled").sort((a, b) => a.slotIndex - b.slotIndex);
    const start = ms(ev.startAtUtc), end = start + ev.durationHours * 3600_000;
    const onAir = studio?.status === "Live" || (Date.now() >= start && Date.now() < end);
    res.json({
      day: { eventId: ev.id, name: ev.name, startAtUtc: ev.startAtUtc, endAtUtc: new Date(end).toISOString() },
      onAir,
      // Off air, listeners hear the station's music (no LiveKit): the beds in order, signed for 6 h.
      loop: onAir ? [] : await stationLoop(),
      youtube: (await storage.getSetting("dx:youtube-url")) ?? "",
      liveone: (await storage.getSetting("dx:liveone-url")) ?? "",
      // The station's music, for the credit under the lineup (CC BY 4.0: title, artist, licence, and that we changed it).
      music: radioMusicCredits(),
      bookings: list.map((s) => { const t = bookingTimes(ev, s); return { id: s.id, show: s.podcastName, host: s.hostName, photo: s.photoUrl, about: s.notes, startAtUtc: new Date(t.start).toISOString(), endAtUtc: new Date(t.end).toISOString() }; }),
      // Half hours nobody has booked: the encore that plays there (same pick as the player), and the slot to claim.
      open: await (async () => {
        let replays: Array<{ key?: string; show?: string; host?: string; photo?: string }> = [];
        try { replays = (JSON.parse((await storage.getSetting("dx:replays")) ?? "[]") as typeof replays).filter((r) => r.key); } catch { replays = []; }
        const di = Math.max(0, (await dxEventIds()).slice().sort((a, b) => a - b).indexOf(ev.id));
        const slots = Math.floor((ev.durationHours * 60) / ev.slotMinutes);
        const out: Array<Record<string, unknown>> = [];
        for (let k = 0; k < slots; k++) {
          if (list.some((x) => k >= x.slotIndex && k < x.slotIndex + Math.max(1, x.slotSpan))) continue;
          const a = start + k * ev.slotMinutes * 60_000;
          const r = replays.length ? replays[(di * 30 + k) % replays.length] : null;
          out.push({ eventId: ev.id, slotIndex: k, startAtUtc: new Date(a).toISOString(), endAtUtc: new Date(a + ev.slotMinutes * 60_000).toISOString(), encore: r ? { show: r.show ?? "", host: r.host ?? "", photo: r.photo ?? "" } : null });
        }
        return out;
      })(),
    });
  });

  /**
   * The producer's run of show (Admin → /admin/radio-ros): all five days, every half hour, what is in it
   * (LIVE booth, VOD recorded episode, REPLAY filling open time, or nothing yet), whether it has the station's
   * intro and outro, and what the room looks like right now. Admins only.
   */
  app.get("/api/admin/radio/ros", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const adminEmail = getAdminEmail(req);
    if (!adminEmail || !(await storage.isAdminEmail(adminEmail))) return res.status(401).json({ message: "Sign in to the admin." });
    const ids = (await dxEventIds()).slice().sort((a, b) => a - b);
    const voiceMap = await readVoice();
    let replays: Array<{ key?: string; show?: string; host?: string; durationSec?: number }> = [];
    try { replays = (JSON.parse((await storage.getSetting("dx:replays")) ?? "[]") as typeof replays).filter((r) => r.key); } catch { replays = []; }
    const now = Date.now();
    const days = [];
    for (let di = 0; di < ids.length; di++) {
      const ev = await storage.getEventById(ids[di]);
      if (!ev) continue;
      const studio = await storage.getOrCreateStudio(ev.id);
      const slots = Math.floor((ev.durationHours * 60) / ev.slotMinutes);
      const list = (await storage.listSignups(ev.id)).filter((x) => x.status !== "cancelled" && x.id !== 60).sort((a, b) => a.slotIndex - b.slotIndex);
      // Who is in the room now (only worth asking for the day that is on).
      let inRoom: Array<{ name: string; signupId: number }> = [];
      const dayStart = ms(ev.startAtUtc), dayEnd = dayStart + ev.durationHours * 3600_000;
      let recording = false;
      if (isLiveKitConfigured() && now >= dayStart - 3600_000 && now < dayEnd) {
        try { inRoom = (await rooms().listParticipants(roomName(studio.id))).map((p) => ({ name: p.name || p.identity, signupId: Number((p.attributes as Record<string, string> | undefined)?.signupId) || 0 })); } catch { /* the room is not up */ }
        // Radio records each live show on its own (dxBroadcast.ts, dx:rec:<signupId>), not the whole day.
        for (const b of list) {
          let r: { egressId?: string; done?: string } = {};
          try { r = JSON.parse((await storage.getSetting(`dx:rec:${b.id}`)) ?? "{}"); } catch { r = {}; }
          if (r.egressId && !r.done) { try { recording = await egressIsActive(r.egressId); } catch { /* unknown */ } if (recording) break; }
        }
      }
      const rows: Array<Record<string, unknown>> = [];
      for (let k = 0; k < slots; k++) {
        const b = list.find((x) => x.slotIndex === k);
        const covered = list.find((x) => x.slotIndex < k && k < x.slotIndex + Math.max(1, x.slotSpan));
        if (covered) continue;
        const slotStart = dayStart + k * ev.slotMinutes * 60_000;
        if (b) {
          const t = bookingTimes(ev, b);
          const vod = b.showFormat === "prerecorded";
          let durationSec = 0;
          if (vod && b.recordingUrl) {
            const [rec] = await db.select({ d: recordingsTable.durationSec }).from(recordingsTable).where(eq(recordingsTable.url, b.recordingUrl)).limit(1);
            durationSec = rec?.d ?? 0;
          }
          // A booth upload's state (radioVod.ts), so the run of show can say Checking or Can't air, not only "No file yet".
          const vs = vod ? await vodStatus(ev, b) : null;
          if (vs && !durationSec) durationSec = vs.durationSec;
          const liveWindow = (t.onAirEnd - t.onAirStart) / 1000;
          rows.push({
            slot: k, span: Math.max(1, b.slotSpan), startAtUtc: new Date(t.start).toISOString(), endAtUtc: new Date(t.end).toISOString(),
            kind: vod ? "vod" : "live", show: b.podcastName, host: b.hostName, note: b.notes, signupId: b.id,
            intro: true, outro: true, introAudio: !!voiceMap.map[String(b.id)]?.introKey, outroAudio: !!voiceMap.map[String(b.id)]?.outroKey, introMin: (t.onAirStart - t.start) / 60_000, outroMin: (t.end - t.onAirEnd) / 60_000,
            onAirAtUtc: new Date(t.onAirStart).toISOString(), offAirAtUtc: new Date(t.onAirEnd).toISOString(),
            durationSec, warning: vod && !b.recordingUrl ? "No file yet" : vod && durationSec && durationSec > liveWindow ? "Runs longer than its window" : "",
            opensAtUtc: new Date(t.start - OPENS_MIN * 60_000).toISOString(),
            ...(vs ? { vod: { state: vs.state, reason: vs.reason } } : {}),
          });
        } else if (replays.length) {
          const r = replays[(di * 30 + k) % replays.length];
          rows.push({ slot: k, span: 1, startAtUtc: new Date(slotStart).toISOString(), endAtUtc: new Date(slotStart + ev.slotMinutes * 60_000).toISOString(), kind: "replay", show: r.show ?? "", host: r.host ?? "", intro: false, outro: false, durationSec: r.durationSec ?? 0, warning: "" });
        } else {
          rows.push({ slot: k, span: 1, startAtUtc: new Date(slotStart).toISOString(), endAtUtc: new Date(slotStart + ev.slotMinutes * 60_000).toISOString(), kind: "open", show: "", host: "", intro: false, outro: false, durationSec: 0, warning: "" });
        }
      }
      days.push({ eventId: ev.id, name: ev.name, startAtUtc: ev.startAtUtc, endAtUtc: new Date(dayEnd).toISOString(), status: studio.status, recording, inRoom, rows });
    }
    res.json({ now: new Date(now).toISOString(), days });
  });

  /**
   * What the station is doing right now, for the share card and the link preview: the show on
   * air, else the next one up today, else the plain station line. Names and times only.
   */
  async function radioNow(showId = 0): Promise<{ show: string; host: string; photo: string; label: string; line: string }> {
    const plain = { show: "MilitaryVoices Radio", host: "", photo: "", label: "Weekdays 7 am – 10 pm ET", line: "The live station for military and veteran voices, weekdays 7 am to 10 pm ET." };
    if (await radioOff()) return { show: "MilitaryVoices Radio", host: "", photo: "", label: "Taking a break", line: OFF_LINE };
    const et = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
    const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long" });
    // A shared show: "come and hear this one".
    if (showId) {
      const b = await bookingFor(showId);
      if (b) {
        const t = bookingTimes(b.ev, b.s);
        const when = `${day(new Date(t.start).toISOString())} at ${et(new Date(t.start).toISOString())} ET`;
        return { show: b.s.podcastName, host: b.s.hostName, photo: b.s.photoUrl ?? "", label: `Live ${when}`, line: `${b.s.podcastName}, with ${b.s.hostName}. Live on MilitaryVoices Radio ${when}.` };
      }
    }
    const ev = await radioDay();
    if (!ev) return plain;
    const list = (await storage.listSignups(ev.id)).filter((s) => s.status !== "cancelled").sort((a, b) => a.slotIndex - b.slotIndex);
    const now = Date.now();
    for (const s of list) {
      const t = bookingTimes(ev, s);
      if (now >= t.start && now < t.end) return { show: s.podcastName, host: s.hostName, photo: s.photoUrl ?? "", label: "ON AIR NOW", line: `On air now: ${s.podcastName}, with ${s.hostName}. Listen live on MilitaryVoices Radio.` };
    }
    const next = list.find((s) => bookingTimes(ev, s).start > now);
    if (next) {
      const iso = new Date(bookingTimes(ev, next).start).toISOString();
      return { show: next.podcastName, host: next.hostName, photo: next.photoUrl ?? "", label: `Up next ${et(iso)} ET`, line: `Up next at ${et(iso)} ET: ${next.podcastName}, with ${next.hostName}. MilitaryVoices Radio, live.` };
    }
    return plain;
  }

  /** The picture that goes with a shared /radio link: what's on air now (or the show that was shared). */
  app.get("/og/radio.jpg", async (req, res) => {
    const n = await radioNow(Number(req.query.show) || 0);
    const origin = `https://${req.get("host")}`;
    const jpg = await buildShareCard({
      podcastName: n.show,
      hostName: n.host,
      subline: n.host ? undefined : "Live From Anywhere",
      whenLabel: n.label,
      photoUrl: n.photo ? (n.photo.startsWith("http") ? n.photo : `${origin}${n.photo}`) : undefined,
      eyebrow: "MilitaryVoices Radio",
      footer: "militaryvoices.io/radio",
    }, "wide");
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=120, s-maxage=300");
    res.end(jpg);
  });

  /**
   * Link previews for /radio: the preview robots (vercel.json sends only their user agents here)
   * get a page with the right title and picture; people get the app as always.
   */
  const PREVIEW_BOT = /facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview/i;
  const radioPreview = (book: boolean): RequestHandler => async (req, res, next) => {
    if (!PREVIEW_BOT.test(String(req.get("user-agent") ?? ""))) return next();
    const showId = Number(req.query.show) || 0;
    const n = await radioNow(showId);
    const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const origin = `https://${req.get("host")}`;
    const url = `${origin}/radio${book ? "/book" : ""}${showId ? `?show=${showId}` : ""}`;
    const title = n.line === OFF_LINE ? "MilitaryVoices Radio" : showId && n.host ? `${n.show} · MilitaryVoices Radio` : book ? "Book your slot · MilitaryVoices Radio" : "MilitaryVoices Radio · Live From Anywhere";
    const img = `${origin}/og/radio.jpg?${showId ? `show=${showId}&` : ""}v=${Math.floor(Date.now() / 600_000)}`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120");
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${esc(title)}</title><meta name="description" content="${esc(n.line)}" /><meta property="og:type" content="website" /><meta property="og:site_name" content="MilitaryVoices.io" /><meta property="og:title" content="${esc(title)}" /><meta property="og:description" content="${esc(n.line)}" /><meta property="og:url" content="${url}" /><meta property="og:image" content="${img}" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta name="twitter:card" content="summary_large_image" /><meta name="twitter:title" content="${esc(title)}" /><meta name="twitter:description" content="${esc(n.line)}" /><meta name="twitter:image" content="${img}" /><link rel="canonical" href="${url}" /></head><body><h1>${esc(title)}</h1><p>${esc(n.line)}</p></body></html>`);
  };
  /** A booth link (host or guest) shared in a message: its own show and time, not the Marathon. The access key never goes in the page. */
  app.get("/booth/:id", async (req, res, next) => {
    if (!PREVIEW_BOT.test(String(req.get("user-agent") ?? ""))) return next();
    const id = Number(req.params.id);
    const s = Number.isInteger(id) ? await storage.getSignupById(id) : undefined;
    const ev = s ? await storage.getEventById(s.eventId) : undefined;
    if (!s || !ev || !(await dxEventIds()).includes(ev.id)) return next();
    const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const t = bookingTimes(ev, s);
    const when = `${new Date(t.start).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric" })} at ${new Date(t.start).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET`;
    const origin = `https://${req.get("host")}`;
    const title = `${s.podcastName} · MilitaryVoices Radio`;
    const line = (await radioOff()) ? OFF_LINE : `Join ${s.hostName}${s.hostName === s.podcastName ? "" : ` on ${s.podcastName}`}, live on MilitaryVoices Radio, ${when}. Open the link to check your camera and mic.`;
    const img = `${origin}/og/radio.jpg?show=${s.id}&v=${Math.floor(Date.now() / 600_000)}`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120");
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${esc(title)}</title><meta name="description" content="${esc(line)}" /><meta property="og:type" content="website" /><meta property="og:site_name" content="MilitaryVoices Radio" /><meta property="og:title" content="${esc(title)}" /><meta property="og:description" content="${esc(line)}" /><meta property="og:image" content="${esc(img)}" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta property="og:url" content="${esc(`${origin}/booth/${s.id}`)}" /><meta name="twitter:card" content="summary_large_image" /><meta name="twitter:title" content="${esc(title)}" /><meta name="twitter:description" content="${esc(line)}" /><meta name="twitter:image" content="${esc(img)}" /></head><body><p>${esc(line)}</p></body></html>`);
  });
  app.get("/radio", radioPreview(false));
  // The link hosts are sent and share ("Your graphics, caption and link"): its preview used to be the Marathon's.
  app.get("/radio/book", radioPreview(true));

  /**
   * The station's voice (Alex, in Madison's voice) for a booking's intro and outro. Made once with
   * ElevenLabs and kept in the bucket; the program page plays it as the intro or outro card starts.
   */
  app.get("/api/radio/voice/:id/:kind.mp3", async (req, res) => {
    const kind = req.params.kind === "outro" ? "outro" : "intro";
    const b = await bookingFor(Number(req.params.id));
    const key = (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || "").trim();
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    // The finished clip (voice over music), made on the Alex VPS (server/radioVoice.ts): use it when it is there.
    const made = (await readVoice()).map[String(b.s.id)]?.[kind === "outro" ? "outroKey" : "introKey"];
    if (made) {
      res.setHeader("Cache-Control", "public, max-age=600");
      return res.redirect(302, await signedRecordingUrl(made, 3 * 3600));
    }
    if (!key) return res.status(503).json({ message: "No voice key on this server." });
    // Spoken spellings: Riccoh reads "Reeko", Pōstify "Post-ify", MilitaryVoices.io "Military Voices dot I O" (written text keeps the real ones).
    const say = (v: string) => v.replace(/riccoh/gi, "Reeko").replace(/p[oō]stify/gi, "Post-ify").replace(/military ?voices\.io\b/gi, "Military Voices dot I O").replace(/&/g, "and");
    const show = say(b.s.podcastName), host = say(b.s.hostName);
    const who = host.trim().toLowerCase() === show.trim().toLowerCase() ? show : `${show}, with ${host}`;
    const recorded = b.s.showFormat === "prerecorded";
    const text = kind === "intro"
      ? `Coming up on MilitaryVoices Radio${recorded ? ", an encore of " : ": "}${who}. Starting in three minutes.`
      : `That was ${who}. Thank you for listening to MilitaryVoices Radio.`;
    const hash = crypto.createHash("sha1").update(text).digest("hex").slice(0, 10);
    const path = `radio-voice/${b.s.id}-${kind}-${hash}.mp3`;
    try {
      const have = await fetch(await signedRecordingUrl(path, 300), { method: "HEAD" });
      if (!have.ok) {
        const t = await fetch("https://api.elevenlabs.io/v1/text-to-speech/NUjosfEayZAdRcDmcHM8?output_format=mp3_44100_128", {
          method: "POST", signal: AbortSignal.timeout(45_000),
          headers: { "xi-api-key": key, "content-type": "application/json" },
          body: JSON.stringify({ text, model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.25, speed: 1.0 } }),
        });
        if (!t.ok) return res.status(502).end();
        await putRecordingObject(path, Buffer.from(await t.arrayBuffer()), "audio/mpeg");
      }
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.redirect(302, await signedRecordingUrl(path, 3 * 3600));
    } catch (err) {
      console.error("Radio voice failed:", err);
      res.status(502).end();
    }
  });

  /** A listener's pass into the day's room: watch and hear only, while the day is on. */
  app.post("/api/radio/token", async (_req, res) => {
    if (await radioOff()) return res.status(404).json({ off: true, offAir: true, message: OFF_LINE });
    if (!isLiveKitConfigured()) return res.status(503).json({ message: "The station isn't on yet." });
    const ev = await radioDay();
    if (!ev) return res.status(404).json({ message: "Nothing scheduled." });
    // Only while the day is on (from 15 minutes before to 10 after) or the studio is live: off air nothing publishes,
    // and a listener sitting in the room only costs LiveKit minutes (1 Dec). Off air the page plays /api/radio's loop.
    const start = ms(ev.startAtUtc), end = start + ev.durationHours * 3600_000, now = Date.now();
    const live = (await storage.listStudios(ev.id))[0]?.status === "Live";
    if (!live && (now < start - 15 * 60_000 || now >= end + 10 * 60_000)) return res.status(404).json({ message: "The station is off air.", offAir: true });
    const studio = await storage.getOrCreateStudio(ev.id);
    const token = await studioToken({ room: roomName(studio.id), identity: `listener-${crypto.randomBytes(6).toString("hex")}`, name: "Listener", canPublish: false, canPublishData: false, attributes: { role: "listener" } });
    res.json({ url: publicLiveKitUrl(), token, eventId: ev.id });
  });

  app.get("/api/booth/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.query.g);
    if (!role) return res.status(401).json({ message: req.query.g ? "This guest link isn't right. Ask your host to send it again from their Radio show." : "Sign in with the email you booked with, or use the guest link you were sent." });
    const t = bookingTimes(b.ev, b.s);
    const origin = `${req.protocol}://${req.get("host")}`;
    res.json({
      signupId: b.s.id,
      clip: await clipStatus(b.s.id),
      // Live or recorded, and the recorded file's state (host and admin only).
      vod: role === "guest" ? null : await vodStatus(b.ev, b.s),
      role,
      show: b.s.podcastName,
      host: b.s.hostName,
      // The host's photo, for the booth's camera-off tile (already public on /api/radio's lineup).
      photo: b.s.photoUrl,
      day: b.ev.name,
      startAtUtc: new Date(t.start).toISOString(),
      endAtUtc: new Date(t.end).toISOString(),
      onAirAtUtc: new Date(t.onAirStart).toISOString(),
      offAirAtUtc: new Date(t.onAirEnd).toISOString(),
      opensAtUtc: new Date(t.start - OPENS_MIN * 60_000).toISOString(),
      closesAtUtc: new Date(t.end + CLOSES_MIN * 60_000).toISOString(),
      endedAtUtc: (await storage.getSetting(`dx:ended:${b.s.id}`)) || "",
      // Who is on the station after this booking (the next booked show of the day), so the booth can say so.
      next: await (async () => {
        const mine = bookingTimes(b.ev, b.s);
        const later = (await storage.listSignups(b.ev.id)).filter((x) => x.status !== "cancelled" && x.id !== b.s.id && x.id !== 60 && bookingTimes(b.ev, x).start >= mine.end - 60_000).sort((x, y) => bookingTimes(b.ev, x).start - bookingTimes(b.ev, y).start)[0];
        return later ? { show: later.podcastName, host: later.hostName, startAtUtc: new Date(bookingTimes(b.ev, later).start).toISOString() } : null;
      })(),
      guestLink: role === "guest" ? "" : `${origin}/booth/${b.s.id}?g=${boothGuestKey(b.s.id)}`,
      // An admin can open any booth at any time (to see it, or to help); so can a developer's machine.
      anytime: !!getAdminEmail(req) || (process.env.NODE_ENV === "development" && !process.env.VERCEL) || (await openEarly(b.s.id) && Date.now() < t.end + CLOSES_MIN * 60_000),
      ready: isLiveKitConfigured(),
    });
  });

  /** The host ends their show early, from the booth: the station plays the outro now and moves on. Only while they are on air. */
  app.post("/api/booth/:id/end", async (req, res) => {
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.body?.g);
    if (role !== "host" && role !== "admin") return res.status(403).json({ message: "Only the host can end the show." });
    const t = bookingTimes(b.ev, b.s);
    const now = Date.now();
    if (now < t.onAirStart || now >= t.onAirEnd) return res.status(409).json({ message: "You can end your show while you're on air." });
    await storage.setSetting(`dx:ended:${b.s.id}`, new Date(now).toISOString());
    res.json({ ok: true, endedAtUtc: new Date(now).toISOString() });
  });


  /** What the program page plays for one booking right now (asked every couple of seconds, so it stays small). */
  app.get("/api/booth/:id/clip-state", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ clip: await clipFor(Number(req.params.id)) });
  });
  /** The host's own copy of their clip, to rehearse with (it is not on air). */
  app.get("/api/booth/:id/clip/preview", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.query.g);
    if (role !== "host" && role !== "admin") return res.status(403).json({ message: "Only the host can preview a clip." });
    const c = await readClip(b.s.id);
    if (!c) return res.status(404).json({ message: "No clip yet." });
    res.json({ url: await signedRecordingUrl(c.key, 3600).catch(() => "") });
  });
  /** The host's clip is uploaded: it waits in their booth until they press Play. */
  app.post("/api/booth/:id/clip", async (req, res) => {
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.body?.g);
    if (role !== "host" && role !== "admin") return res.status(403).json({ message: "Only the host can show a clip." });
    const key = String(req.body?.key ?? "");
    const durationSec = Math.round(Number(req.body?.durationSec));
    if (!/^show-assets\/[\w.-]+$/.test(key)) return res.status(400).json({ message: "That clip didn't upload. Try again." });
    if (!(durationSec > 0 && durationSec <= 20 * 60)) return res.status(400).json({ message: "A clip can run up to 20 minutes." });
    await storage.setSetting(`dx:clip:${b.s.id}`, JSON.stringify({ key, durationSec, startedAt: "" } satisfies ClipState));
    res.json({ ok: true, durationSec });
  });
  /** Play it: on air, from the start, in about two seconds. */
  app.post("/api/booth/:id/clip/play", async (req, res) => {
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.body?.g);
    if (role !== "host" && role !== "admin") return res.status(403).json({ message: "Only the host can play a clip." });
    const t = bookingTimes(b.ev, b.s);
    const now = Date.now();
    if (now < t.onAirStart || now >= t.onAirEnd) return res.status(409).json({ message: "You can play a clip while you're on air." });
    const c = await readClip(b.s.id);
    if (!c) return res.status(400).json({ message: "Upload a clip first." });
    const startedAtMs = now + 2000;
    await storage.setSetting(`dx:clip:${b.s.id}`, JSON.stringify({ ...c, startedAt: new Date(startedAtMs).toISOString() } satisfies ClipState));
    res.json({ ok: true, startedAtMs, durationSec: c.durationSec });
  });
  /** Stop the clip: back to the show. It stays uploaded, so it can be played again. */
  app.post("/api/booth/:id/clip/stop", async (req, res) => {
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.body?.g);
    if (role !== "host" && role !== "admin") return res.status(403).json({ message: "Only the host can stop a clip." });
    const c = await readClip(b.s.id);
    await storage.setSetting(`dx:clip:${b.s.id}`, c ? JSON.stringify({ ...c, startedAt: "" } satisfies ClipState) : "");
    res.json({ ok: true });
  });
  /** Take the uploaded clip away. */
  app.post("/api/booth/:id/clip/remove", async (req, res) => {
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.body?.g);
    if (role !== "host" && role !== "admin") return res.status(403).json({ message: "Only the host can do that." });
    await storage.setSetting(`dx:clip:${b.s.id}`, "");
    res.json({ ok: true });
  });

  /**
   * Recorded episodes (radioVod.ts). The host picks live or recorded, and uploads the file here; it airs only once the
   * check passes and it fits the time. Changes close VOD_CLOSE_MIN before the booking starts (an admin can still help).
   */
  async function vodGate(req: Parameters<Parameters<Express["get"]>[1]>[0], res: Parameters<Parameters<Express["get"]>[1]>[1], g: unknown) {
    const b = await bookingFor(Number(req.params.id));
    if (!b) { res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." }); return null; }
    const role = roleOf(req, b.s, g);
    if (role !== "host" && role !== "admin") { res.status(403).json({ message: "Only the host can change this." }); return null; }
    if (role !== "admin" && Date.now() >= vodChangesCloseMs(b.ev, b.s)) { res.status(409).json({ message: `Changes close ${VOD_CLOSE_MIN} minutes before your time.` }); return null; }
    return b;
  }
  app.post("/api/booth/:id/format", async (req, res) => {
    const format = req.body?.format;
    if (format !== "live" && format !== "recorded") return res.status(400).json({ message: "Pick live or recorded." });
    const b = await vodGate(req, res, req.body?.g);
    if (!b) return;
    await setVodFormat(b.s, format);
    const s = (await storage.getSignupById(b.s.id))!;
    res.json({ vod: await vodStatus(b.ev, s) });
  });
  app.post("/api/booth/:id/recording", async (req, res) => {
    const key = String(req.body?.key ?? "");
    const fileName = String(req.body?.fileName ?? "").trim() || key.split("/").pop() || "Your episode";
    if (!UPLOAD_KEY.test(key)) return res.status(400).json({ message: "That file didn't upload. Try again." });
    const b = await vodGate(req, res, req.body?.g);
    if (!b) return;
    try {
      await startVodCheck(b.s, key, fileName);
    } catch (err) {
      console.error(`Radio VOD check for booking ${b.s.id} didn't start:`, err);
      return res.status(502).json({ message: "We couldn't start checking your file. Try again in a moment." });
    }
    const s = (await storage.getSignupById(b.s.id))!;
    res.json({ vod: await vodStatus(b.ev, s) });
  });
  app.post("/api/booth/:id/recording/remove", async (req, res) => {
    const b = await vodGate(req, res, req.body?.g);
    if (!b) return;
    await removeVodFile(b.s);
    const s = (await storage.getSignupById(b.s.id))!;
    res.json({ vod: await vodStatus(b.ev, s) });
  });
  app.get("/api/booth/:id/recording/preview", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.query.g);
    if (role !== "host" && role !== "admin") return res.status(403).json({ message: "Only the host can watch this." });
    const url = await vodPreviewUrl(b.s).catch(() => "");
    if (!url) return res.status(404).json({ message: "No file ready yet." });
    res.json({ url });
  });

  /** Into the day's room, carrying the booking's id. Open from an hour before until ten minutes after. */
  app.post("/api/booth/:id/token", async (req, res) => {
    const b = await bookingFor(Number(req.params.id));
    if (!b) return res.status(404).json({ message: "That booking isn't on MilitaryVoices Radio." });
    const role = roleOf(req, b.s, req.body?.g);
    if (!role) return res.status(401).json({ message: req.body?.g ? "This guest link isn't right. Ask your host to send it again from their Radio show." : "Sign in with the email you booked with, or use the guest link you were sent." });
    if (!isLiveKitConfigured()) return res.status(503).json({ message: "The studio isn't switched on yet." });
    const t = bookingTimes(b.ev, b.s);
    const now = Date.now();
    // On a developer's machine the booth opens any time, to try it.
    const anytime = !!getAdminEmail(req) || (process.env.NODE_ENV === "development" && !process.env.VERCEL);
    if (!anytime && now < t.start - OPENS_MIN * 60_000 && !(await openEarly(b.s.id))) return res.status(409).json({ message: `Your Radio show opens an hour before your time.` });
    if (!anytime && now > t.end + CLOSES_MIN * 60_000) return res.status(409).json({ message: "Your time has finished. Thank you for being on!" });
    const studio = await storage.getOrCreateStudio(b.ev.id);
    const name = String(req.body?.name ?? "").trim().slice(0, 60) || (role === "guest" ? "Guest" : b.s.hostName);
    // An admin can watch a booth exactly as the host sees it, without being in the show: no camera, no mic, no signupId
    // (so they don't appear on the station, and their presence doesn't hide a host who has left).
    const watch = role === "admin" && req.body?.watch === true;
    const token = await studioToken({
      room: roomName(studio.id),
      identity: `${watch ? "w" : "b"}-${b.s.id}-${crypto.randomBytes(4).toString("hex")}`,
      name: watch ? "Admin watching" : name,
      canPublish: !watch,
      attributes: watch ? { role: "watcher" } : {
        signupId: String(b.s.id),
        role: role === "guest" ? "guest" : "host",
        displayTitle: role === "guest" ? `Guest · ${b.s.podcastName}` : b.s.podcastName,
        photoUrl: role === "guest" ? "" : b.s.photoUrl,
      },
    });
    res.json({ url: publicLiveKitUrl(), token, name });
  });

}
