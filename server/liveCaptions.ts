// Live closed captions (Andrew, 30 Nov 2026: "Yes, build it", Deepgram nova-3, capped at about $4.60 a day).
//
// The captions worker on the Alex VPS (agent/liveCaptions.ts) polls GET /api/agent/captions/rooms every 15s. A My
// Studio room is listed only while it is recording or live (with a running recorder, or live on the MilitaryVoices page)
// AND the host has turned captions on (off by default since 23 Dec; host only, not while on air) with "Show captions
// on the watch page" or "Put captions in the stream" on, and only while today's minutes are under the cap. Sitting in the room or the green room never lists it. The worker joins hidden, streams each
// unmuted on-stage mic to Deepgram, and sends lines on the room's "captions" topic ({type, speaker, text, final, role}).
// It never touches scenes, the live switch or anything else in the room.
//
// While a recording runs, finished lines come back here (POST /api/agent/captions/lines), timed from the recording's
// start, and when it stops the .srt and .vtt go to R2 beside the MP4. The host reads them from the Library.
//
// PM's cost guard (30 Nov): per-day minute cap (setting captions:cap-day-min, default 600 = about $4.62 at $0.0077 a
// minute). Reaching it posts once to #mv-inbox, and the worker leaves every room until tomorrow (UTC).
import type { Express, RequestHandler } from "express";
import { and, asc, eq, inArray, like, ne, or, sql } from "drizzle-orm";
import { AccessToken } from "livekit-server-sdk";
import { db, inTransaction, storage, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { studioCohostOf, studioControl, studioEmailOf } from "./studioCohost.js";
import { isLiveKitConfigured, publicLiveKitUrl, rooms, runningEgressIds } from "./livekit.js";
import { captionLines, personalStudios, recordings } from "../shared/schema.js";
import {
  DEFAULT_CAPTION_SETTINGS, MILITARY_KEYTERMS, toSrt, toVtt, type CaptionSettings, type RecordingCaptions, type TimedCaption,
} from "../shared/captions.js";
import { studioTitle } from "./hostShows.js";
import { fixesForRecording, keytermsForStudio } from "./spellings.js";
import { swapAll } from "../shared/spellings.js";
import { mergeRoomMeta } from "./roomStage.js";
import { putRecordingObject, signedRecordingUrl } from "./recordingStorage.js";
import { slackNote } from "./slack.js";
import { beat } from "./health.js";
import { captionsRev, wakeCaptions } from "./captionsWake.js";

const PAGE_ONLY = "page";
const CAP_DEFAULT_MIN = 600;
/** Lines can arrive a little after the recording stops (the worker sends every few seconds). */
const LATE_MS = 2 * 60_000;

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const day = (d = new Date()) => d.toISOString().slice(0, 10);
const settingsKey = (id: number) => `studio-captions:${id}`;
const usageKey = (d = day()) => `captions-usage:${d}`;
/** The recording a studio's lines belong to: set while it records, finished (files written) after it stops. */
const recKey = (id: number) => `captions-rec:${id}`;
type RecLink = { recordingId: number; egressId: string; startMs: number; seenAt: number; done?: boolean };

const readJson = async <T>(key: string, blank: T): Promise<T> => {
  try { const v = await storage.getSetting(key); return v ? { ...blank, ...(JSON.parse(v) as T) } : blank; } catch { return blank; }
};

/**
 * Studios whose captions were running when the host switch came in (PM, 23 Dec): they stay on until the host turns
 * them off, so nobody loses captions mid-week. Keyed by studio id, never by anyone's email: Riccoh's studio (2) and the
 * rehearsal studio (13) here, and any others in the setting "captions:kept-on", a list of studio ids like "27, 31". Every other
 * studio starts off. Once a host saves the switch, the saved value wins.
 */
const KEPT_ON_STUDIOS = [2, 13];
export const KEPT_ON_KEY = "captions:kept-on";

/** The studio ids kept on: the ones above plus the setting's. */
export const keptOnFrom = (setting: unknown): Set<number> =>
  new Set([...KEPT_ON_STUDIOS, ...String(setting ?? "").split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0)]);

/** What the switch says, from what's saved: off unless saved on (or the studio is one that kept captions). */
export function captionsOnFrom(saved: unknown, studioId: number, keptOn: Set<number>): boolean {
  return saved === true || (saved === undefined && keptOn.has(studioId));
}

export async function captionSettings(s: { id: number }): Promise<CaptionSettings> {
  const [v, kept] = await Promise.all([readJson<Partial<CaptionSettings>>(settingsKey(s.id), {}), storage.getSetting(KEPT_ON_KEY).catch(() => null)]);
  return { on: captionsOnFrom(v.on, s.id, keptOnFrom(kept)), watch: v.watch !== false, burn: v.burn === true };
}

/** What the room's views read: watch and burn count only while captions are on. */
export const roomCaptions = (set: CaptionSettings) => ({ captionsOn: set.on, captionsWatch: set.on && set.watch, captionsBurn: set.on && set.burn });

/** Recording or live by the studio's own row (the same lock the Show panel uses). */
export const studioOnAir = (s: { liveEgressId: string; recordingEgressId: string }) => !!(s.liveEgressId || s.recordingEgressId);
export const CAPTIONS_HOST_ONLY = "The host chooses this.";
export const CAPTIONS_ON_AIR = "Captions can't be turned on or off during a show. Change it after you stop.";

export async function captionsCapMinutes(): Promise<number> {
  const n = Number(await storage.getSetting("captions:cap-day-min").catch(() => null));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : CAP_DEFAULT_MIN;
}
type DayUsage = { sec: number; alerted: boolean; byStudio: Record<string, number> };
const blankUsage = (): DayUsage => ({ sec: 0, alerted: false, byStudio: {} });
export async function captionsToday(): Promise<{ minutes: number; capMinutes: number; capped: boolean; byStudio: Record<string, number> }> {
  const u = await readJson(usageKey(), blankUsage());
  const capMinutes = await captionsCapMinutes();
  return { minutes: Math.round(u.sec / 60), capMinutes, capped: u.sec >= capMinutes * 60, byStudio: u.byStudio };
}

async function addSeconds(studioId: number, sec: number): Promise<boolean> {
  // One report at a time across instances, so two can't drop each other's seconds.
  return inTransaction(async (tx) => {
    await (tx as unknown as typeof db).execute(sql`SELECT pg_advisory_xact_lock(48221, 1)`);
    return addNow(studioId, sec);
  });
}
async function addNow(studioId: number, sec: number): Promise<boolean> {
  const u = await readJson(usageKey(), blankUsage());
  u.sec += sec;
  u.byStudio[String(studioId)] = (u.byStudio[String(studioId)] ?? 0) + sec;
  const cap = await captionsCapMinutes();
  const capped = u.sec >= cap * 60;
  const alert = capped && !u.alerted;
  if (alert) u.alerted = true;
  await storage.setSetting(usageKey(), JSON.stringify(u));
  if (alert) {
    void slackNote(`Live captions hit today's cap of ${cap} minutes (about $${((cap * 0.77) / 100).toFixed(2)} of Deepgram). Captions are off in every studio until midnight UTC. Raise it in Admin with PATCH /api/admin/captions {capMinutes}.`);
  }
  return capped;
}

/**
 * The studio rows that are recording or live right now, by what LiveKit is actually running. Read only.
 * Null when LiveKit couldn't be asked, which is never read as "off air".
 */
async function onAir(): Promise<{ s: typeof personalStudios.$inferSelect; recording: boolean }[] | null> {
  const rows = await db.select().from(personalStudios).where(or(ne(personalStudios.liveEgressId, ""), ne(personalStudios.recordingEgressId, "")));
  if (!rows.length) return [];
  const running = await runningEgressIds().catch(() => null);
  if (!running) return null;
  return rows.map((s) => {
    const recording = !!s.recordingEgressId && running.has(s.recordingEgressId);
    const live = s.liveEgressId === PAGE_ONLY || (!!s.liveEgressId && running.has(s.liveEgressId));
    return { s, recording, live };
  }).filter((x) => x.recording || x.live);
}

/** Remember which recording this studio's lines go to, the first time we see it running. */
async function linkRecording(studioId: number, egressId: string): Promise<void> {
  const cur = await readJson<RecLink | null>(recKey(studioId), null);
  if (cur && cur.egressId === egressId) {
    if (Date.now() - cur.seenAt > 30_000) await storage.setSetting(recKey(studioId), JSON.stringify({ ...cur, seenAt: Date.now() }));
    return;
  }
  if (cur && !cur.done) await finish(studioId, cur).catch((e) => console.warn("[captions] finish:", (e as Error).message));
  const [rec] = await db.select({ id: recordings.id, startedAt: recordings.startedAt }).from(recordings).where(eq(recordings.egressId, egressId)).limit(1);
  if (!rec) return;
  await storage.setSetting(recKey(studioId), JSON.stringify({ recordingId: rec.id, egressId, startMs: Date.parse(rec.startedAt) || Date.now(), seenAt: Date.now() } satisfies RecLink));
}

async function linesOf(recordingId: number): Promise<TimedCaption[]> {
  const rows = await db.select().from(captionLines).where(eq(captionLines.recordingId, recordingId)).orderBy(asc(captionLines.startMs), asc(captionLines.id));
  return rows.map((r) => ({ startMs: r.startMs, endMs: r.endMs, speaker: r.speaker, text: r.text }));
}

/** A time in the original, placed in the clean copy (a time inside a cut lands where the cut closed), as agent/clipper.ts does. */
export function intoCleanMs(ms: number, keeps: [number, number][]): number {
  let before = 0;
  for (const [a, z] of keeps) {
    if (ms < a * 1000) return before;
    if (ms <= z * 1000) return before + (ms - a * 1000);
    before += (z - a) * 1000;
  }
  return before;
}
/** The source's lines, placed in the clean copy: a line wholly inside a cut goes, the rest keep their words. */
export function throughKeeps(lines: TimedCaption[], keeps: [number, number][]): TimedCaption[] {
  const out: TimedCaption[] = [];
  for (const l of lines) {
    if (!keeps.some(([a, z]) => l.startMs < z * 1000 && l.endMs > a * 1000)) continue;
    const startMs = Math.round(intoCleanMs(l.startMs, keeps));
    const endMs = Math.max(Math.round(intoCleanMs(l.endMs, keeps)), startMs + 1);
    out.push({ ...l, startMs, endMs });
  }
  return out;
}
const keepsOf = (v: unknown): [number, number][] | null => {
  if (!Array.isArray(v) || !v.length) return null;
  const k = v.filter((x): x is [number, number] => Array.isArray(x) && x.length === 2 && x.every((n) => Number.isFinite(Number(n)))).map(([a, z]) => [Number(a), Number(z)] as [number, number]);
  return k.length === v.length ? k : null;
};

/**
 * A recording's caption lines. A clean copy (egressId CLEAN_<source>, made by the clean pass, which cuts fillers,
 * pauses and the lead-in) has none of its own: it reads its source's, mapped through the stretches the pass kept,
 * but only while the copy is still the file those stretches describe (a re-clean can leave it on an older file).
 */
export async function captionLinesFor(recordingId: number): Promise<TimedCaption[]> {
  const own = await linesOf(recordingId);
  if (own.length) return own;
  const [rec] = await db.select({ egressId: recordings.egressId, url: recordings.url }).from(recordings).where(eq(recordings.id, recordingId)).limit(1);
  const src = Number(/^CLEAN_(\d+)$/.exec(rec?.egressId ?? "")?.[1]);
  if (!src) return [];
  const [source] = await db.select({ clean: recordings.clean }).from(recordings).where(eq(recordings.id, src)).limit(1);
  let c: { videoKey?: string; keeps?: unknown } = {};
  try { c = JSON.parse(source?.clean || "{}"); } catch { return []; }
  const keeps = keepsOf(c.keeps);
  if (!keeps || !c.videoKey || c.videoKey !== rec?.url) return [];
  return throughKeeps(await linesOf(src), keeps);
}

/** The recording stopped: its .srt and .vtt beside the MP4 in R2. Never throws into the caller's work. */
async function finish(studioId: number, link: RecLink): Promise<void> {
  const lines = await linesOf(link.recordingId);
  if (lines.length) {
    const [rec] = await db.select({ url: recordings.url }).from(recordings).where(eq(recordings.id, link.recordingId)).limit(1);
    const base = String(rec?.url ?? "").replace(/^https?:\/\/[^/]+\//, "").replace(/\.[a-z0-9]+$/i, "");
    if (base) {
      await putRecordingObject(`${base}.srt`, Buffer.from(toSrt(lines)), "application/x-subrip");
      await putRecordingObject(`${base}.vtt`, Buffer.from(toVtt(lines)), "text/vtt");
    }
  }
  await storage.setSetting(recKey(studioId), JSON.stringify({ ...link, done: true }));
}

/**
 * A whole recording going to YouTube: its caption track for Upload-Post (Andrew via PM, 30 Nov: "YouTube gets
 * captions as a CC track"). Only when the posted file IS the recording's own file (never a clip, never an episode
 * with bookends, whose times would be off) and it has lines. The .srt is written fresh from the lines, so it never
 * waits on finish(), and the link lasts 7 days (the most R2 signs for) so a queued or scheduled post still reads it.
 * Never throws: no track is better than no post.
 */
export async function youtubeCaptionTrack(recordingId: number, postedKey: string): Promise<{ subtitleUrl: string; subtitleLanguage: string; subtitleName: string } | undefined> {
  const keyOf = (u: unknown) => String(u ?? "").replace(/^https?:\/\/[^/]+\//, "").replace(/\?.*$/, "");
  try {
    if (!recordingId) return undefined;
    const [rec] = await db.select({ url: recordings.url }).from(recordings).where(eq(recordings.id, recordingId)).limit(1);
    const key = keyOf(rec?.url);
    if (!key || key !== keyOf(postedKey)) return undefined;
    const lines = await captionLinesFor(recordingId);
    if (!lines.length) return undefined;
    const srtKey = `${key.replace(/\.[a-z0-9]+$/i, "")}.srt`;
    await putRecordingObject(srtKey, Buffer.from(toSrt(lines)), "application/x-subrip");
    return { subtitleUrl: await signedRecordingUrl(srtKey, 7 * 24 * 3600), subtitleLanguage: "en", subtitleName: "English" };
  } catch (err) {
    console.error("Captions track for YouTube skipped:", (err as Error).message);
    return undefined;
  }
}

/** Recordings with at least one caption line, for the Library's hasCaptions. */
export async function captionedRecordingIds(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  try {
    const rows = await db.selectDistinct({ id: captionLines.recordingId }).from(captionLines).where(inArray(captionLines.recordingId, ids));
    const out = new Set(rows.map((r) => r.id));
    // Clean copies read their source's lines.
    const rest = ids.filter((i) => !out.has(i));
    const copies = rest.length ? await db.select({ id: recordings.id }).from(recordings).where(and(inArray(recordings.id, rest), like(recordings.egressId, "CLEAN_%"))) : [];
    for (const c of copies) if ((await captionLinesFor(c.id)).length) out.add(c.id);
    return out;
  } catch {
    return new Set();
  }
}

const cleanName = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export function registerLiveCaptions(app: Express, deps: { requireHostSession: RequestHandler; requireAgent: RequestHandler; requireAdmin: RequestHandler }) {
  const { requireHostSession, requireAgent, requireAdmin } = deps;
  // Captions are in the room, so a co-host can switch them too (studioCohost.ts).
  const control = studioControl(requireHostSession);
  const myStudio = async (req: Parameters<RequestHandler>[0]) => {
    const email = norm(studioEmailOf(req));
    if (!email) return null;
    await schemaIsReady();
    const [row] = await db.select().from(personalStudios).where(eq(personalStudios.ownerEmail, email)).limit(1);
    return row ?? null;
  };

  // ---- The host's settings -----------------------------------------------------------------------------------------
  app.get("/api/host/my-studio/captions", control, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const s = await myStudio(req);
    res.json(s ? await captionSettings(s) : DEFAULT_CAPTION_SETTINGS);
  });

  app.patch("/api/host/my-studio/captions", control, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const s = await myStudio(req);
    if (!s) return res.status(404).json({ message: "Open your studio first." });
    const b = (req.body ?? {}) as Record<string, unknown>;
    for (const k of ["on", "watch", "burn"] as const) {
      if (b[k] !== undefined && typeof b[k] !== "boolean") return res.status(400).json({ message: "That setting didn't come through. Try again." });
    }
    const cur = await captionSettings(s);
    // The on/off switch is the host's (it's their cost), and it holds still while the studio records or is live.
    // Watch and burn stay as before: a co-host may switch them, and they only count while captions are on.
    if (typeof b.on === "boolean" && b.on !== cur.on) {
      if (studioCohostOf(req)) return res.status(403).json({ message: CAPTIONS_HOST_ONLY });
      if (studioOnAir(s)) return res.status(409).json({ message: CAPTIONS_ON_AIR });
    }
    const next: CaptionSettings = {
      on: typeof b.on === "boolean" ? b.on : cur.on,
      watch: typeof b.watch === "boolean" ? b.watch : cur.watch,
      burn: typeof b.burn === "boolean" ? b.burn : cur.burn,
    };
    try {
      await storage.setSetting(settingsKey(s.id), JSON.stringify(next));
    } catch (err) {
      console.error("Captions settings:", (err as Error).message);
      return res.status(500).json({ message: "That didn't save. Try again." });
    }
    // Every view reads them from the room. No room yet: the worker's poll writes them once one is up.
    await mergeRoomMeta(`my-${s.id}`, roomCaptions(next)).catch(() => false);
    void wakeCaptions();
    res.json(next);
  });

  // ---- The worker --------------------------------------------------------------------------------------------------
  /** Polled every 2 s: when this moves (a recording or live stream started or stopped), the worker asks for the rooms. */
  app.get("/api/agent/captions/rev", requireAgent, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ rev: await captionsRev() });
  });

  app.get("/api/agent/captions/rooms", requireAgent, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    void beat("captions");
    if (!isLiveKitConfigured()) return res.json({ rooms: [], off: [], capped: false });
    await schemaIsReady();
    const today = await captionsToday();
    const out: unknown[] = [];
    const off: number[] = [];
    const asked = await onAir();
    // sure: LiveKit answered, so a studio missing from the list is off air and the worker leaves it at once.
    const sure = asked !== null;
    const live = asked ?? [];
    const seen = new Set<number>();
    for (const { s, recording } of live) {
      seen.add(s.id);
      const set = await captionSettings(s);
      if (recording) await linkRecording(s.id, s.recordingEgressId).catch((e) => console.warn("[captions] link:", (e as Error).message));
      const room = `my-${s.id}`;
      // Keep the room's copy of the settings right (a room made after the last save starts without them).
      const want = roomCaptions(set);
      try {
        const [r] = await rooms().listRooms([room]);
        if (!r) continue;
        const md = JSON.parse(r.metadata || "{}") as { captionsOn?: boolean; captionsWatch?: boolean; captionsBurn?: boolean };
        if (md.captionsOn !== want.captionsOn || md.captionsWatch !== want.captionsWatch || md.captionsBurn !== want.captionsBurn) await mergeRoomMeta(room, want);
      } catch { continue; }
      // Captions off (the host's switch, off by default): the worker never joins, so no Deepgram minutes.
      if (!set.on || !(set.watch || set.burn) || today.capped) { off.push(s.id); continue; }
      const people = await rooms().listParticipants(room).catch(() => []);
      const names = people.filter((p) => /^(owner|guest)-/.test(p.identity)).map((p) => cleanName(p.name)).filter(Boolean);
      const title = await studioTitle(s.ownerEmail, s.id, s.name).catch(() => s.name);
      // The show's spelling list first after the names: its words are the ones a speech-to-text pass gets wrong.
      const listed = await keytermsForStudio(s.ownerEmail, title).catch(() => [] as string[]);
      const keyterms = Array.from(new Set([cleanName(title), ...names, ...listed, ...MILITARY_KEYTERMS].filter(Boolean))).slice(0, 90);
      const at = new AccessToken(process.env.LIVEKIT_API_KEY ?? "", process.env.LIVEKIT_API_SECRET ?? "", { identity: `captions-${s.id}`, name: "Captions", ttl: "6h" });
      // Hidden: no tile, never filmed. It may only send data (the caption lines), never audio or video.
      at.addGrant({ room, roomJoin: true, hidden: true, canPublish: false, canSubscribe: true, canPublishData: true });
      out.push({ studioId: s.id, room, url: publicLiveKitUrl(), token: await at.toJwt(), keyterms, recording });
    }
    // A recording that stopped (and whose late lines are in): its .srt and .vtt go beside the MP4.
    const linked = (await db.execute(sql`select key, value from site_settings where key like 'captions-rec:%'`)) as unknown as { rows?: { key: string; value: string }[] } & { key: string; value: string }[];
    for (const r of (linked.rows ?? linked) as { key: string; value: string }[]) {
      const id = Number(String(r.key).split(":")[1]);
      let link: RecLink | null = null;
      try { link = JSON.parse(String(r.value)) as RecLink; } catch { link = null; }
      if (!id || !link || link.done || !sure) continue;
      const stillRecording = live.some((x) => x.s.id === id && x.recording && x.s.recordingEgressId === link!.egressId);
      if (!stillRecording && Date.now() - link.seenAt > LATE_MS) await finish(id, link).catch((e) => console.warn("[captions] finish:", (e as Error).message));
    }
    res.json({ rooms: out, off, capped: today.capped, onAir: Array.from(seen), sure });
  });

  /** A Deepgram token for one streaming connection, for a box without its own key. The key never leaves here. */
  app.post("/api/agent/captions/stt-token", requireAgent, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const key = (process.env.DEEPGRAM_API_KEY ?? "").trim();
    if (!key) return res.status(503).json({ message: "No Deepgram key here." });
    if ((await captionsToday()).capped) return res.status(429).json({ message: "Today's captions cap is reached." });
    try {
      const r = await fetch("https://api.deepgram.com/v1/auth/grant", { method: "POST", headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ ttl_seconds: 600 }), signal: AbortSignal.timeout(8000) });
      const j = (await r.json().catch(() => ({}))) as { access_token?: string };
      if (!r.ok || !j.access_token) return res.status(502).json({ message: `Deepgram said ${r.status}` });
      res.json({ token: j.access_token });
    } catch (err) {
      res.status(502).json({ message: (err as Error).message });
    }
  });

  /** Seconds of audio sent to Deepgram since the last report (every stream counted). Answers whether the cap is hit. */
  app.post("/api/agent/captions/usage", requireAgent, async (req, res) => {
    const id = Number(req.body?.studioId);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: "Which studio?" });
    // A minute's report from up to 20 streams at most.
    const sec = Math.max(0, Math.min(1200, Math.round(Number(req.body?.seconds) || 0)));
    const capped = sec ? await addSeconds(id, sec) : (await captionsToday()).capped;
    res.json({ capped });
  });

  /** Finished lines (wall-clock ms). Kept only while a recording runs, timed from its start. */
  app.post("/api/agent/captions/lines", requireAgent, async (req, res) => {
    const id = Number(req.body?.studioId);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: "Which studio?" });
    const list = (Array.isArray(req.body?.lines) ? req.body.lines : []).slice(0, 200) as Record<string, unknown>[];
    await schemaIsReady();
    const link = await readJson<RecLink | null>(recKey(id), null);
    if (!link || link.done || Date.now() - link.seenAt > LATE_MS + 60_000) return res.json({ kept: 0 });
    // Spelled the show's way (its spelling list) as it's kept.
    const [rec] = await db.select({ id: recordings.id, email: recordings.email, title: recordings.title }).from(recordings).where(eq(recordings.id, link.recordingId)).limit(1);
    const fixes = await fixesForRecording(rec).catch(() => []);
    const rows = list.map((l) => {
      const at = Number(l.at), end = Number(l.end);
      const said = String(l.text ?? "").replace(/\s+/g, " ").trim().slice(0, 1000);
      const text = fixes.length ? swapAll(said, fixes).text : said;
      if (!Number.isFinite(at) || !text) return null;
      const startMs = Math.round(at - link.startMs);
      if (startMs < 0) return null;
      const endMs = Math.max(startMs + 1, Math.round((Number.isFinite(end) ? end : at) - link.startMs));
      return { studioId: id, recordingId: link.recordingId, startMs, endMs, speaker: cleanName(l.speaker), role: l.role === "host" ? "host" : "guest", text, createdAt: new Date().toISOString() };
    }).filter((x): x is NonNullable<typeof x> => !!x);
    if (rows.length) await db.insert(captionLines).values(rows);
    res.json({ kept: rows.length });
  });

  // ---- After the show ----------------------------------------------------------------------------------------------
  const mine = async (req: Parameters<RequestHandler>[0]) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return null;
    await schemaIsReady();
    const [rec] = await db.select({ id: recordings.id, email: recordings.email, title: recordings.title }).from(recordings).where(eq(recordings.id, id)).limit(1);
    return rec && norm(rec.email) === norm(getSessionEmail(req)) ? rec : null;
  };
  const NONE = "No captions for this recording.";
  // A plain ASCII name for old browsers, and the real title (with its "·") for the rest.
  const disposition = (title: string, ext: string) => {
    const full = `${(title || "captions").replace(/[\u0000-\u001f"\\/]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "captions"}.${ext}`;
    const plain = full.replace(/[^\x20-\x7e]+/g, "-").replace(/-+/g, "-");
    return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(full)}`;
  };

  app.get("/api/host/recordings/:id/captions", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const rec = await mine(req);
    if (!rec) return res.status(404).json({ message: NONE });
    const lines = await captionLinesFor(rec.id);
    if (!lines.length) return res.status(404).json({ message: NONE });
    const speakers = Array.from(new Set(lines.map((l) => l.speaker).filter(Boolean)));
    const out: RecordingCaptions = { srtUrl: `/api/host/recordings/${rec.id}/captions.srt`, vttUrl: `/api/host/recordings/${rec.id}/captions.vtt`, speakers, lines };
    res.json(out);
  });
  for (const ext of ["srt", "vtt"] as const) {
    app.get(`/api/host/recordings/:id/captions.${ext}`, requireHostSession, async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const rec = await mine(req);
      const lines = rec ? await captionLinesFor(rec.id) : [];
      if (!rec || !lines.length) return res.status(404).json({ message: NONE });
      res.setHeader("Content-Type", ext === "srt" ? "application/x-subrip; charset=utf-8" : "text/vtt; charset=utf-8");
      res.setHeader("Content-Disposition", disposition(rec.title, ext));
      res.send(ext === "srt" ? toSrt(lines) : toVtt(lines));
    });
  }

  // ---- Admin -------------------------------------------------------------------------------------------------------
  app.get("/api/admin/captions", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const t = await captionsToday();
    res.json({ ...t, dollarsToday: Math.round(t.minutes * 0.77) / 100 });
  });
  app.patch("/api/admin/captions", requireAdmin, async (req, res) => {
    const n = Number(req.body?.capMinutes);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) return res.status(400).json({ message: "Give a whole number of minutes from 1 to 10,000." });
    await storage.setSetting("captions:cap-day-min", String(n));
    res.json(await captionsToday());
  });
}
