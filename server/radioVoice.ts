// MilitaryVoices Radio's spoken clips, made on the Alex VPS (1 Dec 2026). Before, scripts/radio-voice.ts made them on a
// Mac against production; now an admin arms a list here and the clip worker (agent/radioVoice.ts, inside mv-clipper,
// which has ffmpeg) makes them one at a time:
//   the welcome at go-time, the sign-off at ten, and an intro and an outro for every booking,
//   Alex's voice (ElevenLabs text-to-speech) over a HoliznaCC0 bed from the Studio library (RADIO_BEDS).
//
// Spend: one ElevenLabs text-to-speech call per clip, made here (the key never leaves the server), at most once per
// clip per arming. A clip that fails is reported and left; nothing retries on its own.
//
//   POST /api/admin/radio/voice/remake {dryRun:true}   what would be made (count, characters), changes nothing
//   POST /api/admin/radio/voice/remake {force?:true}   arm it (force: every clip, not just the changed ones)
//   GET  /api/admin/radio/voice                        progress
//   POST /api/admin/radio/voice/cancel                 stop handing out clips
//
// Words (Andrew, 15 Nov 2026): never claim the station is "live" as a whole; recorded shows are "an encore of";
// Riccoh is spoken "Reeko"; MilitaryVoices.io "Military Voices dot I O"; "live" is spelled "lyve" so it has the long I; calm delivery.
import crypto from "node:crypto";
import type { Express, RequestHandler } from "express";
import { storage } from "./storage.js";
import { signedRecordingUrl, signedRecordingUpload } from "./recordingStorage.js";
import { dxEventIds } from "./digitalExperience.js";
import { bookingTimes } from "./booth.js";
import { getAdminEmail } from "./session.js";
import { radioBed, RADIO_BEDS, type RadioBedJob } from "./studioLibrary.js";

const VOICE = "NUjosfEayZAdRcDmcHM8";
const ET = "America/New_York";
const QUEUE = "radio-voice:queue";
/** A clip handed out and not back in this long is marked failed (its voice may have been paid for: not handed out again). */
const STALE_MS = 15 * 60_000;
const MAX_ITEMS = 120;

const say = (v: string) =>
  v.replace(/riccoh/gi, "Reeko").replace(/p[oō]stify/gi, "Post-ify").replace(/military ?voices\.io\b/gi, "Military Voices dot I O").replace(/&/g, "and").replace(/\bLt\.? ?Gen\.?/gi, "Lieutenant General")
    .replace(/\blive\b/gi, "lyve");
const hash = (t: string) => crypto.createHash("sha1").update(t).digest("hex").slice(0, 10);
const spokenTime = (iso: string) => {
  const d = new Date(iso);
  const h = Number(d.toLocaleString("en-US", { timeZone: ET, hour: "numeric", hour12: false })) % 24;
  const m = Number(d.toLocaleString("en-US", { timeZone: ET, minute: "numeric" }));
  const words = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
  const mw = m === 0 ? "" : m === 30 ? " thirty" : ` ${m}`;
  return `${words[h % 12]}${mw} ${h < 12 ? "a.m." : "p.m."}`;
};

/** How the worker mixes it: "short" = voice 2 s in, then tailSec of music; "window" = 180 s of music with the voice at voiceAt (or ending 3 s before the end). */
export type Mix = { type: "short"; tailSec: number } | { type: "window"; totalSec: number; voiceAt?: number };
export type ClipItem = {
  name: string;
  kind: "welcome" | "signoff" | "intro" | "outro";
  bookingId?: number;
  text: string;
  job: RadioBedJob;
  bedSlug: string;
  mix: Mix;
  hash: string;
  key: string;
  status: "queued" | "claimed" | "done" | "failed";
  claimedAt?: number;
  ttsAt?: number;
  sec?: number;
  error?: string;
};
type Queue = { armedAt: number; by: string; force: boolean; cancelled?: boolean; items: ClipItem[] };
type VoiceState = {
  welcome?: { key: string; sec: number; hash: string };
  signoff?: { key: string; sec: number; hash: string };
  map: Record<string, { introKey?: string; introHash?: string; outroKey?: string; outroHash?: string }>;
};

async function readState(): Promise<VoiceState> {
  try { const j = JSON.parse((await storage.getSetting("dx:voice")) ?? "{}"); return { welcome: j.welcome, signoff: j.signoff, map: j.map ?? {} }; } catch { return { map: {} }; }
}
async function readQueue(): Promise<Queue | null> {
  try { const j = JSON.parse((await storage.getSetting(QUEUE)) ?? "null"); return j && Array.isArray(j.items) ? j : null; } catch { return null; }
}
const saveQueue = (q: Queue) => storage.setSetting(QUEUE, JSON.stringify(q));

const WELCOME = "Good morning, and welcome to MilitaryVoices Radio, around the world. Weekdays, seven a.m. to ten p.m. Eastern, you'll hear the voices of veterans, service members, military spouses, and families, telling their own stories. Some are lyve, and some are top encore episodes from our archive. I'm Alex, the station's AI producer. Our first show starts in just a moment.";
const SIGNOFF = "That's all for today on MilitaryVoices Radio, around the world. Thank you for listening. We're back tomorrow at seven a.m. Eastern.";

/** Every clip Radio should have now, with its words and bed; `only changed` leaves out the ones already made with the same words and bed. */
export async function planClips(force: boolean): Promise<ClipItem[]> {
  const state = await readState();
  const out: ClipItem[] = [];
  const item = (name: string, kind: ClipItem["kind"], text: string, job: RadioBedJob, mix: Mix, h: string, bookingId?: number): ClipItem => ({
    name, kind, bookingId, text, job, bedSlug: RADIO_BEDS[job], mix, hash: h,
    key: bookingId ? `radio-voice/${bookingId}-${kind}-${h}.mp3` : `radio-voice/${kind}-${h}.mp3`, status: "queued",
  });
  for (const [kind, text, job] of [["welcome", WELCOME, "welcome"], ["signoff", SIGNOFF, "signoff"]] as const) {
    radioBed(job);
    const h = hash(text + RADIO_BEDS[job]);
    if (force || state[kind]?.hash !== h) out.push(item(kind, kind, text, job, { type: "short", tailSec: 6 }, h));
  }
  for (const id of (await dxEventIds()).sort((a, b) => a - b)) {
    const ev = await storage.getEventById(id);
    if (!ev) continue;
    // 60 is the demo booking.
    const list = (await storage.listSignups(id)).filter((s) => s.status !== "cancelled" && s.id !== 60).sort((a, b) => a.slotIndex - b.slotIndex);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const show = say(s.podcastName), host = say(s.hostName);
      const who = host.trim().toLowerCase() === show.trim().toLowerCase() ? show : `${show}, with ${host}`;
      const recorded = s.showFormat === "prerecorded";
      const t = bookingTimes(ev, s);
      // Up next only when the very next thing on the clock is a booking.
      const nx = list[i + 1];
      const nt = nx ? bookingTimes(ev, nx) : null;
      let next = "Stay with us.";
      if (nx && nt && nt.start - t.end <= 5 * 60_000) {
        const nshow = say(nx.podcastName), nhost = say(nx.hostName);
        next = `Up next, at ${spokenTime(new Date(nt.start).toISOString())}: ${nhost.trim().toLowerCase() === nshow.trim().toLowerCase() ? nshow : `${nshow}, with ${nhost}`}.`;
      }
      // A booking whose notes read "Guest: Name, what they do" names its guest in the introduction.
      const guest = /^guest:\s*(.+)$/i.exec(s.notes ?? "")?.[1]?.trim();
      const introText = `Now, on MilitaryVoices Radio${recorded ? ", an encore of " : ": "}${who}.${guest && !recorded ? ` Today's guest: ${say(guest)}.` : ""}`;
      const outroText = `That was ${who}. Thank you for listening to MilitaryVoices Radio. ${next}`;
      const e = state.map[String(s.id)] ?? {};
      for (const [kind, text, job] of [["intro", introText, "intro"], ["outro", outroText, "outro"]] as const) {
        radioBed(job);
        // intro: music the whole window, voice at the end; outro: voice first (2 s in), music the whole window.
        const h = hash(text + RADIO_BEDS[job] + "|full3" + (kind === "outro" ? "|voice-first" : ""));
        if (!force && e[`${kind}Hash`] === h && e[`${kind}Key`]) continue;
        out.push(item(`${s.id}-${kind}`, kind, text, job, kind === "intro" ? { type: "window", totalSec: 180 } : { type: "window", totalSec: 180, voiceAt: 2 }, h, s.id));
      }
    }
  }
  return out;
}

const summary = (q: Queue | null) => q && ({
  armedAt: new Date(q.armedAt).toISOString(), by: q.by, force: q.force, cancelled: !!q.cancelled,
  counts: q.items.reduce((m, i) => ({ ...m, [i.status]: (m[i.status] ?? 0) + 1 }), {} as Record<string, number>),
  failed: q.items.filter((i) => i.status === "failed").map((i) => ({ name: i.name, error: i.error })),
});

export function registerRadioVoice(app: Express, requireAdmin: RequestHandler, requireAgent: RequestHandler): void {
  app.get("/api/admin/radio/voice", requireAdmin, async (_req, res) => {
    res.json({ queue: summary(await readQueue()), beds: RADIO_BEDS });
  });

  app.post("/api/admin/radio/voice/remake", requireAdmin, async (req, res) => {
    const force = req.body?.force === true;
    const items = await planClips(force);
    const chars = items.reduce((n, i) => n + i.text.length, 0);
    const preview = { clips: items.length, ttsCalls: items.length, characters: chars, names: items.map((i) => i.name), beds: RADIO_BEDS };
    if (req.body?.dryRun === true) return res.json({ dryRun: true, ...preview });
    const cur = await readQueue();
    if (cur && !cur.cancelled && cur.items.some((i) => i.status === "queued" || i.status === "claimed") && req.body?.replace !== true)
      return res.status(409).json({ message: "Clips are still being made. Cancel first, or send replace:true.", queue: summary(cur) });
    if (!items.length) return res.json({ ...preview, message: "Nothing to make: every clip has these words and beds." });
    if (items.length > MAX_ITEMS) return res.status(400).json({ message: `${items.length} clips is more than the ${MAX_ITEMS} allowed in one go.` });
    const q: Queue = { armedAt: Date.now(), by: getAdminEmail(req) ?? "admin", force, items };
    await saveQueue(q);
    res.json({ armed: true, ...preview });
  });

  app.post("/api/admin/radio/voice/cancel", requireAdmin, async (_req, res) => {
    const q = await readQueue();
    if (!q) return res.json({ queue: null });
    q.cancelled = true;
    await saveQueue(q);
    res.json({ queue: summary(q) });
  });

  /** The worker asks for the next clip (once a minute). */
  app.post("/api/agent/radio-voice/claim", requireAgent, async (_req, res) => {
    const q = await readQueue();
    if (!q || q.cancelled) return res.json({ job: null });
    let changed = false;
    for (const i of q.items) if (i.status === "claimed" && Date.now() - (i.claimedAt ?? 0) > STALE_MS) { i.status = "failed"; i.error = "No answer from the worker in 15 minutes."; changed = true; }
    const next = q.items.find((i) => i.status === "queued");
    if (!next) { if (changed) await saveQueue(q); return res.json({ job: null }); }
    next.status = "claimed"; next.claimedAt = Date.now();
    await saveQueue(q);
    const bed = radioBed(next.job);
    res.json({ job: { name: next.name, mix: next.mix, bedSlug: bed.slug, bedUrl: await signedRecordingUrl(bed.key, 3600), uploadUrl: signedRecordingUpload(next.key, 3600) } });
  });

  const claimed = async (name: string) => {
    const q = await readQueue();
    const it = q?.items.find((i) => i.name === name);
    return q && it && it.status === "claimed" && !q.cancelled ? { q, it } : null;
  };

  /** Alex's voice for a claimed clip, once: the words come from the list, never from the request. */
  app.post("/api/agent/radio-voice/:name/tts", requireAgent, async (req, res) => {
    const c = await claimed(String(req.params.name));
    if (!c) return res.status(404).json({ message: "That clip isn't handed out." });
    if (c.it.ttsAt) return res.status(409).json({ message: "This clip's voice was already made once." });
    const key = (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || "").trim();
    if (!key) return res.status(503).json({ message: "No voice key on this server." });
    c.it.ttsAt = Date.now();
    await saveQueue(c.q);
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=mp3_44100_128`, {
      method: "POST", signal: AbortSignal.timeout(60_000),
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ text: c.it.text, model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.25, speed: 1.0 } }),
    }).catch((e: Error) => e);
    if (r instanceof Error || !r.ok) {
      const why = r instanceof Error ? r.message : `ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`;
      c.it.status = "failed"; c.it.error = why;
      await saveQueue(c.q);
      return res.status(502).json({ message: why });
    }
    res.setHeader("content-type", "audio/mpeg");
    res.send(Buffer.from(await r.arrayBuffer()));
  });

  /** The worker put the mixed clip at the upload link: check it's there, then point Radio at it. */
  app.post("/api/agent/radio-voice/:name/done", requireAgent, async (req, res) => {
    const c = await claimed(String(req.params.name));
    if (!c) return res.status(404).json({ message: "That clip isn't handed out." });
    const sec = Math.ceil(Number(req.body?.sec) || 0);
    const head = await fetch(await signedRecordingUrl(c.it.key, 300), { method: "HEAD" }).catch(() => null);
    if (!head?.ok || !(sec > 0)) {
      c.it.status = "failed"; c.it.error = !head?.ok ? "The clip isn't in storage." : "No length given.";
      await saveQueue(c.q);
      return res.status(400).json({ message: c.it.error });
    }
    const state = await readState();
    if (c.it.kind === "welcome" || c.it.kind === "signoff") state[c.it.kind] = { key: c.it.key, sec, hash: c.it.hash };
    else {
      const e = state.map[String(c.it.bookingId)] ?? {};
      e[`${c.it.kind}Key`] = c.it.key; e[`${c.it.kind}Hash`] = c.it.hash;
      state.map[String(c.it.bookingId)] = e;
    }
    await storage.setSetting("dx:voice", JSON.stringify(state));
    c.it.status = "done"; c.it.sec = sec;
    await saveQueue(c.q);
    res.json({ ok: true });
  });

  app.post("/api/agent/radio-voice/:name/failed", requireAgent, async (req, res) => {
    const c = await claimed(String(req.params.name));
    if (!c) return res.status(404).json({ message: "That clip isn't handed out." });
    c.it.status = "failed"; c.it.error = String(req.body?.error ?? "failed").slice(0, 300);
    await saveQueue(c.q);
    res.json({ ok: true });
  });
}
