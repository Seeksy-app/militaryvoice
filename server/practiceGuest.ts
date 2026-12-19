// The talking practice guest (approved plan, 19 Dec 2026; notes: practice-guest-plan-engineering.md).
//
// The host's page does the loop: it listens to its own copy of the host's mic, sends each turn here, gets the guest's
// words back and plays the guest's voice on that page only. The guest never joins the LiveKit room, so the recording,
// the live show and real guests never hear it.
//
// - Switch: setting practice:mode = { mode: "off" | "admin" | "everyone", dayCapMin }. Off by default; "admin" means an
//   admin session only (for Andrew to try first).
// - Time: each turn charges the time since the last one (at most 2 minutes) to practice:used:<email>:<YYYY-MM>, in
//   seconds (months and days on Eastern time), against PRACTICE_MINUTES for their plan; one go lasts at most PRACTICE_SESSION_MAX_MIN. All accounts
//   together stop at dayCapMin a day, with one Slack note when it's hit.
// - Refused while their studio is recording or live, and while anyone else is in their studio (they would hear the
//   host's half of the practice through the room).
// - Nothing is kept: no audio, and no turn text in logs or settings. The conversation lives in the host's browser.
//   The session is a signed token the browser hands back each turn, so there is no session row either.
import Anthropic from "@anthropic-ai/sdk";
import crypto from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { getAdminEmail, getSessionEmail } from "./session.js";
import { rooms } from "./livekit.js";
import { slackNote } from "./slack.js";
import { personalStudios } from "../shared/schema.js";
import { PRACTICE_MINUTES, PRACTICE_SESSION_MAX_MIN } from "../shared/tokens.js";
import { PRACTICE_BIO_MAX, PRACTICE_CRISIS_LINE, PRACTICE_LABEL, PRACTICE_PERSONAS, practicePersona, practiceSystem, type PracticePersona } from "../shared/practicePersonas.js";

export const PRACTICE_MODEL = "claude-haiku-5-5";
const MODE_KEY = "practice:mode";
const DEFAULT_DAY_CAP_MIN = 300;
const TURN_CHARGE_MAX_S = 120;
const AUDIO_MAX = 2 * 1024 * 1024;
const TURNS_PER_HOUR = 150;
/** Participants that are ours and hear nothing of the host's practice worth worrying about. */
// Our own connections, never a person: captions and listeners, feeds, the media player, and the host page's own
// hidden "Stage view" (view-<id>-…, roomStage.ts), which blocked Andrew's first try on 19 Dec as "someone else".
const BOT_PREFIXES = ["captions-", "booth-captions", "listener-", "feed-", "player-", "view-"];
/** LiveKit participant kinds that are machines, not people: ingress (stream-in), egress (recorder), agents. A phone
 *  caller (SIP, 3) is a person and counts. */
const MACHINE_KINDS = new Set([1, 2, 4]);

/** Whether one participant in their studio is someone else who could hear the practice: not the host (any of their
 *  own tabs or devices joins as role host), not one of our own connections, not a machine. */
export function countsAsSomeoneElse(p: { identity: string; kind?: number; attributes?: Record<string, string> }): boolean {
  if (p.attributes?.role === "host") return false;
  if (BOT_PREFIXES.some((x) => p.identity.startsWith(x))) return false;
  if (p.kind !== undefined && MACHINE_KINDS.has(Number(p.kind))) return false;
  return true;
}

type Mode = "off" | "admin" | "everyone";
type Switch = { mode: Mode; dayCapMin: number };
export async function practiceSwitch(): Promise<Switch> {
  try {
    const v = JSON.parse((await storage.getSetting(MODE_KEY)) ?? "{}");
    const mode: Mode = v.mode === "admin" || v.mode === "everyone" ? v.mode : "off";
    const cap = Number(v.dayCapMin);
    return { mode, dayCapMin: Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_DAY_CAP_MIN };
  } catch { return { mode: "off", dayCapMin: DEFAULT_DAY_CAP_MIN }; }
}

const me = (req: Request) => (getSessionEmail(req) ?? "").trim().toLowerCase();
// Months and days run on Eastern time (PM, 19 Dec): the minutes come back at midnight on the 1st in New York.
const EASTERN = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const day = (ms = Date.now()) => EASTERN.format(new Date(ms));
export const practiceMonth = (ms = Date.now()) => day(ms).slice(0, 7);
const month = practiceMonth;
const usedKey = (email: string, ms?: number) => `practice:used:${email}:${month(ms)}`;
const dayKey = (ms?: number) => `practice:day:${day(ms)}`;
const monthKey = (ms?: number) => `practice:month:${month(ms)}`;
const eleven = () => (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || "").trim();

async function num(key: string): Promise<number> { const n = Number((await storage.getSetting(key).catch(() => null)) ?? 0); return Number.isFinite(n) ? n : 0; }
async function add(key: string, by: number): Promise<number> { const n = (await num(key)) + by; await storage.setSetting(key, String(Math.round(n))); return n; }

async function planKeyOf(email: string): Promise<keyof typeof PRACTICE_MINUTES> {
  const sub = await storage.getSubscription(email).catch(() => undefined);
  if (sub && ["active", "trialing", "past_due"].includes(sub.status) && (sub.plan === "pro" || sub.plan === "creator")) return sub.plan;
  return "growth";
}
async function allowanceS(email: string): Promise<number> { return PRACTICE_MINUTES[await planKeyOf(email)] * 60; }
async function leftS(email: string): Promise<number> { return Math.max(0, (await allowanceS(email)) - (await num(usedKey(email)))); }

/** Is it switched on for this request? "admin" needs an admin session on top of the host one. */
async function allowed(req: Request): Promise<boolean> {
  const s = await practiceSwitch();
  return s.mode === "everyone" || (s.mode === "admin" && !!getAdminEmail(req));
}

// ---- the session token: signed, handed back each turn ----
type Tok = { e: string; s: number; l: number; m: number; p: string };
const SECRET = () => process.env.SESSION_SECRET || "dev-only-insecure-secret-change-me";
const mac = (body: string) => crypto.createHmac("sha256", SECRET()).update(`practice|${body}`).digest("base64url");
export function signTok(t: Tok): string { const body = Buffer.from(JSON.stringify(t)).toString("base64url"); return `${body}.${mac(body)}`; }
export function readTok(token: unknown): Tok | null {
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(mac(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); return t && typeof t.e === "string" ? (t as Tok) : null; } catch { return null; }
}

/** Why practice can't run in their studio right now, or null. */
async function studioBusy(email: string): Promise<string | null> {
  const [s] = await db.select().from(personalStudios).where(eq(personalStudios.ownerEmail, email)).limit(1);
  if (!s) return null;
  if (s.recordingEgressId || s.liveEgressId) return "You're recording or live. Practice when the show is over.";
  try {
    const others = (await rooms().listParticipants(`my-${s.id}`)).filter((p) =>
      countsAsSomeoneElse({ identity: p.identity, kind: Number(p.kind), attributes: p.attributes as Record<string, string> | undefined }));
    if (others.length) return "Someone else is in your studio. Practice when it's just you.";
  } catch { /* the room isn't up: nobody else is in it */ }
  return null;
}

/** Charge the time since the last turn (at most 2 minutes), to them, today and this month. */
async function charge(t: Tok, now = Date.now()): Promise<number> {
  const secs = Math.max(0, Math.min(TURN_CHARGE_MAX_S, (now - t.l) / 1000));
  if (secs > 0) {
    await add(usedKey(t.e, now), secs);
    await add(monthKey(now), secs);
    const today = await add(dayKey(now), secs);
    const { dayCapMin } = await practiceSwitch();
    if (today >= dayCapMin * 60 && !(await storage.getSetting(`practice:day-alerted:${day(now)}`).catch(() => null))) {
      await storage.setSetting(`practice:day-alerted:${day(now)}`, "1");
      void slackNote(`Practice guest: today's cap of ${dayCapMin} minutes across all accounts is used up. New practice is off until midnight Eastern.`);
    }
  }
  return secs;
}
async function dayCapHit(): Promise<boolean> { return (await num(dayKey())) >= (await practiceSwitch()).dayCapMin * 60; }

type Turn = { role: "user" | "assistant"; content: string };
const cleanHistory = (h: unknown): Turn[] =>
  (Array.isArray(h) ? h : []).slice(-20)
    .map((m: any) => ({ role: m?.role === "assistant" ? "assistant" as const : "user" as const, content: String(m?.content ?? "").slice(0, 1500).trim() }))
    .filter((m) => m.content);
const notesOf = (v: unknown) => String(v ?? "").trim().slice(0, PRACTICE_BIO_MAX);

/** The guest's next words. */
export async function practiceReply(p: PracticePersona, notes: string, history: Turn[]): Promise<string> {
  // Turns must alternate and start with the host.
  const turns: Turn[] = [];
  for (const m of history) {
    if (!turns.length && m.role !== "user") continue;
    if (turns.length && turns[turns.length - 1].role === m.role) turns[turns.length - 1].content += `\n${m.content}`;
    else turns.push({ ...m });
  }
  if (!turns.length || turns[turns.length - 1].role !== "user") return "";
  const res = await new Anthropic().messages.create({
    model: PRACTICE_MODEL,
    max_tokens: 300,
    thinking: { type: "disabled" },
    output_config: { effort: "low" },
    system: [{ type: "text", text: practiceSystem(p, notes || undefined), cache_control: { type: "ephemeral" } }],
    messages: turns as Anthropic.MessageParam[],
  } as Anthropic.MessageCreateParamsNonStreaming);
  if (res.stop_reason === "refusal") return "Let's keep it to the interview. What's your next question?";
  const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join(" ").trim();
  // The crisis line goes out whole, never trimmed or mixed with anything else.
  return text.includes(PRACTICE_CRISIS_LINE.slice(0, 40)) ? PRACTICE_CRISIS_LINE : text;
}

async function hear(audio: Buffer, type: string): Promise<string> {
  const form = new FormData();
  form.append("model_id", "scribe_v1");
  form.append("language_code", "en");
  form.append("file", new Blob([new Uint8Array(audio)], { type }), `turn.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`);
  const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": eleven() }, body: form });
  if (!r.ok) throw new Error(`scribe ${r.status}`);
  const j = (await r.json()) as { text?: string };
  // Scribe marks sounds like "(laughs)"; the guest only needs the words.
  return String(j.text ?? "").replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * How long each step took, in ms only (PM, 19 Dec): sent back as a Server-Timing header and kept as the last 20 numbers
 * in practice:timings (no account, no words) so Admin → practice shows them after Andrew's first try.
 */
const TIMINGS_KEY = "practice:timings";
type Timing = { at: string; kind: "turn" | "speak"; scribe?: number; claude?: number; firstByte?: number };
const serverTiming = (t: Record<string, number | undefined>) => Object.entries(t).filter(([, v]) => typeof v === "number").map(([k, v]) => `${k};dur=${Math.round(v as number)}`).join(", ");
async function keepTiming(t: Omit<Timing, "at">): Promise<void> {
  try {
    const list = JSON.parse((await storage.getSetting(TIMINGS_KEY)) ?? "[]") as Timing[];
    const row: Timing = { at: new Date().toISOString(), kind: t.kind };
    for (const k of ["scribe", "claude", "firstByte"] as const) if (typeof t[k] === "number") row[k] = Math.round(t[k] as number);
    await storage.setSetting(TIMINGS_KEY, JSON.stringify([row, ...(Array.isArray(list) ? list : [])].slice(0, 20)));
  } catch { /* timing is a nice-to-have */ }
}
export async function practiceTimings(): Promise<Timing[]> { try { const v = JSON.parse((await storage.getSetting(TIMINGS_KEY)) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }

const hits = new Map<string, number[]>();
const limited = (k: string, max: number) => {
  const now = Date.now(), recent = (hits.get(k) ?? []).filter((t) => now - t < 3600_000);
  recent.push(now); hits.set(k, recent);
  return recent.length > max;
};

export function registerPracticeGuest(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler): void {
  const personas = PRACTICE_PERSONAS.map(({ id, name, about, hard, face }) => ({ id, name, about, hard: !!hard, face }));

  /** Is it on for them, how many minutes are left this month, and the guests to pick from. */
  app.get("/api/practice/me", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!(await allowed(req)) || !eleven()) return res.json({ on: false });
    const email = me(req);
    res.json({ on: true, label: PRACTICE_LABEL, minutesLeft: Math.floor((await leftS(email)) / 60), monthMinutes: (await allowanceS(email)) / 60, sessionMaxMin: PRACTICE_SESSION_MAX_MIN, bioMax: PRACTICE_BIO_MAX, personas });
  });

  /** Start a go: {persona, notes?}. Returns the token and how long this go may last. */
  app.post("/api/practice/start", requireHostSession, async (req, res) => {
    if (!(await allowed(req)) || !eleven()) return res.status(404).json({ message: "Not found." });
    const email = me(req);
    const p = practicePersona(req.body?.persona) ?? PRACTICE_PERSONAS[0];
    const left = await leftS(email);
    if (left < 30) return res.status(409).json({ message: "You've used this month's practice time.", reason: "month" });
    if (await dayCapHit()) return res.status(409).json({ message: "Practice is busy today. Try again tomorrow.", reason: "day" });
    const busy = await studioBusy(email);
    if (busy) return res.status(409).json({ message: busy, reason: "studio" });
    const now = Date.now();
    const maxS = Math.floor(Math.min(left, PRACTICE_SESSION_MAX_MIN * 60));
    res.json({ token: signTok({ e: email, s: now, l: now, m: maxS, p: p.id }), persona: { id: p.id, name: p.name, face: p.face }, seconds: maxS, minutesLeft: Math.floor(left / 60) });
  });

  /** One turn: {token, audio (base64), type, history, notes?}. Returns what we heard, the guest's reply and a fresh token. */
  app.post("/api/practice/turn", requireHostSession, async (req, res) => {
    const email = me(req), t = readTok(req.body?.token);
    if (!t || t.e !== email || !(await allowed(req))) return res.status(404).json({ message: "Not found." });
    if (limited(`t:${email}`, TURNS_PER_HOUR)) return res.status(429).json({ message: "That's a lot at once. Give it a few minutes." });
    const now = Date.now();
    if (now - t.s > t.m * 1000) { await charge(t, now); return res.status(409).json({ message: "That's the end of this practice.", reason: "time", ended: true }); }
    const audio = Buffer.from(String(req.body?.audio ?? ""), "base64");
    if (audio.length > AUDIO_MAX) return res.status(413).json({ message: "That turn was too long. Try a shorter question." });
    const p = practicePersona(t.p) ?? PRACTICE_PERSONAS[0];
    const type = String(req.body?.type ?? "audio/webm").split(";")[0].slice(0, 40);
    let scribeMs: number | undefined;
    const [busy, heard] = await Promise.all([
      studioBusy(email),
      audio.length < 500 ? Promise.resolve("") : (async () => { const t0 = performance.now(); try { return await hear(audio, type); } catch (e) { console.error("practice hear:", (e as Error).message); return null; } finally { scribeMs = performance.now() - t0; } })(),
    ]);
    if (scribeMs !== undefined) res.setHeader("Server-Timing", serverTiming({ scribe: scribeMs }));
    if (busy) { await charge(t, now); return res.status(409).json({ message: busy, reason: "studio", ended: true }); }
    await charge(t, now);
    const next = signTok({ ...t, l: now });
    const left = await leftS(email);
    if (heard === null) return res.status(502).json({ message: "I couldn't hear that just now. Try again.", token: next });
    if (!heard) return res.json({ heard: "", reply: "", token: next, minutesLeft: Math.floor(left / 60) });
    try {
      const c0 = performance.now();
      const reply = await practiceReply(p, notesOf(req.body?.notes), [...cleanHistory(req.body?.history), { role: "user", content: heard.slice(0, 1500) }]);
      const claudeMs = performance.now() - c0;
      res.setHeader("Server-Timing", serverTiming({ scribe: scribeMs, claude: claudeMs }));
      void keepTiming({ kind: "turn", scribe: scribeMs, claude: claudeMs });
      res.json({ heard, reply, token: next, minutesLeft: Math.floor(left / 60), ...(left <= 0 ? { ended: true, reason: "month" } : {}) });
    } catch (e) {
      console.error("practice reply:", (e as Error).message);
      res.status(502).json({ message: "The guest lost their train of thought. Ask again.", heard, token: next });
    }
  });

  /** The guest's voice for one reply: {token, text}. Played on the host's page only. */
  app.post("/api/practice/speak", requireHostSession, async (req, res) => {
    const email = me(req), t = readTok(req.body?.token);
    if (!t || t.e !== email || !(await allowed(req)) || !eleven()) return res.status(404).json({ message: "Not found." });
    if (limited(`v:${email}`, TURNS_PER_HOUR)) return res.status(429).json({ message: "Give it a few minutes." });
    const text = String(req.body?.text ?? "").trim().slice(0, 900);
    if (!text) return res.status(400).json({ message: "Nothing to say." });
    const p = practicePersona(t.p) ?? PRACTICE_PERSONAS[0];
    const s0 = performance.now();
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${p.voiceId}/stream?output_format=mp3_44100_64`, {
      method: "POST", headers: { "xi-api-key": eleven(), "Content-Type": "application/json" },
      body: JSON.stringify({ text, model_id: "eleven_flash_v2_5", voice_settings: { stability: 0.45, similarity_boost: 0.8 } }),
    });
    if (!r.ok || !r.body) { console.error("practice speak", r.status); return res.status(502).json({ message: "The guest's voice isn't working just now." }); }
    const reader = r.body.getReader();
    // The first sound: wait for ElevenLabs' first bytes, so the header can say how long the voice took to start.
    const first = await reader.read();
    const firstByteMs = performance.now() - s0;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Server-Timing", serverTiming({ firstByte: firstByteMs }));
    void keepTiming({ kind: "speak", firstByte: firstByteMs });
    if (!first.done && first.value) res.write(Buffer.from(first.value));
    if (!first.done) for (;;) { const { done, value } = await reader.read(); if (done) break; res.write(Buffer.from(value)); }
    res.end();
  });

  /** End a go: charges the last stretch. */
  app.post("/api/practice/end", requireHostSession, async (req, res) => {
    const email = me(req), t = readTok(req.body?.token);
    if (!t || t.e !== email) return res.json({ ok: true });
    await charge(t);
    res.json({ ok: true, minutesLeft: Math.floor((await leftS(email)) / 60) });
  });

  // ---- the switch (admin) ----
  const usage = async () => ({ todayMin: Math.round((await num(dayKey())) / 60), monthMin: Math.round((await num(monthKey())) / 60) });
  app.get("/api/admin/practice", requireAdmin, async (_req, res) => res.json({ ...(await practiceSwitch()), ...(await usage()), model: PRACTICE_MODEL, timings: await practiceTimings() }));
  app.patch("/api/admin/practice", requireAdmin, async (req, res) => {
    const cur = await practiceSwitch();
    const mode: Mode = ["off", "admin", "everyone"].includes(req.body?.mode) ? req.body.mode : cur.mode;
    const cap = Number(req.body?.dayCapMin);
    const next: Switch = { mode, dayCapMin: Number.isFinite(cap) && cap >= 0 && cap <= 5000 ? Math.round(cap) : cur.dayCapMin };
    await storage.setSetting(MODE_KEY, JSON.stringify(next));
    res.json({ ...next, ...(await usage()), model: PRACTICE_MODEL });
  });
}
