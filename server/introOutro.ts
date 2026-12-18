// Podcast → Settings → Intro & outro (7 Dec 2026, Andrew picked version C): a Production podcaster sees the
// voiced intro and outro their episodes get (setting voiced:<email>, the preset agent/voicedIntro.ts reads) and
// changes the card's logo and background, their music, the voice, the words, their outro and on/off. The levels
// stay at the approved mix (memory warriors-voice-bookends) and are never shown. A change is heard before it is
// saved: the browser mixes the new voice over their music with the same levels. Saving changes new episodes only.
import type { Express, Request } from "express";
import crypto from "node:crypto";
import sharp from "sharp";
import { and, eq, inArray } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { requireHostSession, getSessionEmail } from "./session.js";
import { putRecordingObject, signedRecordingUrl } from "./recordingStorage.js";
import { renderStyledCard } from "./guestCard.js";
import { hostedEpisodes, hostedShows, type EpisodeEdit, type VoicedPreset } from "../shared/schema.js";
import { DEFAULT_INTRO, fillIntro, introProblem, splitIntro } from "../shared/introLine.js";

/** The voices on offer: ElevenLabs' own, each with a sample at /voices/<file>.mp3. */
export const INTRO_OUTRO_VOICES = [
  { id: "XrExE9yKIg1WjnnlVkGX", name: "Matilda", note: "warm", file: "matilda" },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", note: "soft and calm", file: "sarah" },
  { id: "nPczCjzI2devNBz1zQrb", name: "Brian", note: "deep and steady", file: "brian" },
  { id: "pqHfZKP75CvOlQylNhV4", name: "Bill", note: "older and trusted", file: "bill" },
  { id: "onwK4e9ZLuTAKqWW03F9", name: "Daniel", note: "newsreader", file: "daniel" },
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George", note: "warm British", file: "george" },
] as const;

const SAMPLES_A_DAY = 40;
const KEY = /^show-assets\/[\w.-]+$/;
const emailOf = (req: Request) => (getSessionEmail(req) ?? "").trim().toLowerCase();
const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

async function presetOf(email: string): Promise<VoicedPreset | null> {
  try {
    const v = JSON.parse((await storage.getSetting(`voiced:${email}`)) || "null");
    return v && typeof v === "object" && v.bedKey && v.cardBgKey && v.voiceId ? (v as VoicedPreset) : null;
  } catch { return null; }
}
async function productionOn(email: string): Promise<boolean> {
  try { return !!(JSON.parse((await storage.getSetting(`package:${email}`)) ?? "{}") as { on?: boolean }).on; } catch { return false; }
}
/**
 * A show whose intros are made by hand for each episode (Frank's Bounce Back; PM 18 Dec 2026: "A"): for the editor's tiles,
 * this recording's episode's own intro, or failing that the show's newest one, and the show's outro. Play and Upload only.
 */
export async function handBookends(email: string, recId: number): Promise<{ introUrl: string; introName: string; outroUrl: string; outroName: string; outroSec: number | null; episodeId: number | null } | null> {
  const e = email.trim().toLowerCase();
  const shows = await db.select().from(hostedShows).where(and(eq(hostedShows.email, e), eq(hostedShows.archivedAt, "")));
  if (!shows.length) return null;
  const eps = (await db.select().from(hostedEpisodes).where(inArray(hostedEpisodes.showId, shows.map((s) => s.id)))).filter((x) => x.introKey);
  const pick = eps.find((x) => x.recordingId === recId) ?? eps.sort((a, b) => b.id - a.id)[0];
  const show = shows.find((s) => s.id === pick?.showId) ?? shows.find((s) => s.outroKey);
  if (!pick && !show?.outroKey) return null;
  const sign10 = (k?: string) => (k ? signedRecordingUrl(k, 600).catch(() => "") : Promise.resolve(""));
  return {
    introUrl: await sign10(pick?.introKey), introName: pick ? `Intro from "${pick.title}"` : "",
    outroUrl: await sign10(show?.outroKey), outroName: show?.outroName || (show?.outroKey ? "Your show's outro" : ""), outroSec: show?.outroSec || null,
    episodeId: pick?.id ?? null,
  };
}

const sign = (k?: string) => (k ? signedRecordingUrl(k, 6 * 3600).catch(() => "") : Promise.resolve(""));

/** The newest finished voiced edit: its card, its guest, and the guest and topic the worker wrote for it. */
async function lastVoiced(email: string, p: VoicedPreset): Promise<{ cardKey?: string; guestName?: string; guestPhoto?: boolean; guest?: string; topic?: string; title?: string }> {
  const recs = await storage.listRecordingsByEmail(email).catch(() => []);
  let best: { e: EpisodeEdit; title: string } | null = null;
  for (const r of recs) {
    let e: EpisodeEdit | null = null;
    try { e = r.episodeEdit ? (JSON.parse(r.episodeEdit) as EpisodeEdit) : null; } catch { e = null; }
    // A solo episode's card has no guest to show, and its words no guest to hear: the sample uses a guest episode.
    if (!e?.voiced || !e.voiced.guestName?.trim() || e.status !== "done" || !e.introKey || !/\.png$/i.test(e.introKey)) continue;
    if (!best || e.at > best.e.at) best = { e, title: r.title };
  }
  if (!best) return {};
  const v = best.e.voiced!;
  const words = splitIntro(v.preset.introTemplate?.trim() || DEFAULT_INTRO, { ...p, title: best.title }, v.introText ?? "");
  return { cardKey: best.e.introKey, guestName: v.guestName, guestPhoto: v.guestPhoto, title: best.title, ...words };
}

/** A picture's bytes from our storage. */
async function bytes(key: string): Promise<Buffer> {
  const r = await fetch(await signedRecordingUrl(key, 600));
  if (!r.ok) throw fail("That picture couldn't be opened. Try uploading it again.");
  return Buffer.from(await r.arrayBuffer());
}

/** The card as it would be made with this logo and background: their photo, and the last guest's. */
async function previewCard(email: string, p: VoicedPreset, logoKey: string, bgKey: string): Promise<Buffer> {
  const profile = await storage.getProfileByEmail(email);
  if (!profile?.photoUrl) throw fail("Add your own photo to your profile first: it goes on the left of the card.");
  const host = Buffer.from(await (await fetch(profile.photoUrl)).arrayBuffer());
  const last = await lastVoiced(email, p);
  // The last guest's photo is cut from the last card (the guest's circle: centre 950,285, radius 190).
  // A photo-optional show (18 Dec 2026): the host alone unless the last card was made with a guest's photo (the edit
  // records it as guestPhoto; a card from before that has no value and counts as the host alone).
  const fromCard = !!last.cardKey && (!p.photoOptional || last.guestPhoto === true);
  const guest = fromCard
    ? await sharp(await bytes(last.cardKey!)).extract({ left: 950 - 178, top: 285 - 178, width: 356, height: 356 }).png().toBuffer()
    : p.photoOptional ? undefined : await sharp({ create: { width: 400, height: 400, channels: 3, background: { r: 70, g: 72, b: 78 } } }).png().toBuffer();
  const [background, logo] = await Promise.all([bytes(bgKey), logoKey ? bytes(logoKey) : Promise.resolve(undefined)]);
  return renderStyledCard({ background, logo, hostName: p.hostFull || profile.hostName || "Host", hostPhoto: host, ...(guest ? { guestName: last.guestName || "Your guest", guestPhoto: guest } : {}), footerLeft: p.footerLeft });
}

/** An uploaded logo made to sit in the card's corner like Warriors' Voice's (at most 160 × 190). */
async function fitLogo(key: string): Promise<string> {
  const png = await sharp(await bytes(key)).resize(160, 190, { fit: "inside", withoutEnlargement: false }).png().toBuffer();
  const out = `show-assets/vl-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.png`;
  await putRecordingObject(out, png, "image/png");
  return out;
}
/** An uploaded background cut to the card (1280 × 720). */
async function fitBackground(key: string): Promise<string> {
  const png = await sharp(await bytes(key)).rotate().resize(1280, 720, { fit: "cover" }).png().toBuffer();
  const out = `show-assets/vb-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.png`;
  await putRecordingObject(out, png, "image/png");
  return out;
}

export function registerIntroOutro(app: Express) {
  const send = (res: import("express").Response, e: unknown) => {
    const err = e as { status?: number; message?: string };
    res.status(err.status ?? 500).json({ message: err.status ? err.message : "That didn't work. Try again in a minute." });
    if (!err.status) console.error("intro-outro:", e);
  };

  /** What the tab shows. Without Production: { production: false }; Production but not set up yet: { setUp: false }. */
  app.get("/api/host/voiced", requireHostSession, async (req, res) => {
    try {
      const email = emailOf(req);
      if (!(await productionOn(email))) return res.json({ production: false });
      const p = await presetOf(email);
      if (!p) return res.json({ production: true, setUp: false });
      const last = await lastVoiced(email, p);
      const voices = INTRO_OUTRO_VOICES.map((v) => ({ id: v.id, name: v.name, note: v.note, sample: `/voices/${v.file}.mp3` }));
      if (!voices.some((v) => v.id === p.voiceId)) voices.unshift({ id: p.voiceId, name: "Your voice", note: "as set up with us", sample: "" } as never);
      const [cardUrl, bedUrl, outroUrl, logoUrl, bgUrl] = await Promise.all([sign(last.cardKey), sign(p.bedKey), sign(p.outroAudioKey), sign(p.logoKey), sign(p.cardBgKey)]);
      res.json({
        production: true, setUp: true,
        on: p.on, voiceId: p.voiceId, words: p.introTemplate?.trim() || DEFAULT_INTRO,
        show: p.show, host: p.host, hostFull: p.hostFull,
        music: { key: p.bedKey, name: p.bedName || "Your opening theme", url: bedUrl },
        outro: p.outroAudioKey ? { key: p.outroAudioKey, name: p.outroName || "Your closing theme", url: outroUrl } : null,
        logo: p.logoKey ? { key: p.logoKey, url: logoUrl } : null,
        background: { key: p.cardBgKey, url: bgUrl },
        cardUrl,
        sample: { guestName: last.guestName || "", guest: last.guest || last.guestName || "today's guest", topic: last.topic || "their story", title: last.title || "this episode" },
        levels: { voiceLufs: p.voiceLufs, leadDb: p.leadDb, underDb: p.underDb, swellDb: p.swellDb, leadSec: p.leadSec, fadeSec: p.fadeSec, tailSec: p.tailSec },
        voices,
      });
    } catch (e) { send(res, e); }
  });

  /** The new voice reading the new words, for the sample the browser mixes. A few dozen a day. */
  app.post("/api/host/voiced/voice", requireHostSession, async (req, res) => {
    try {
      const email = emailOf(req);
      if (!(await productionOn(email))) throw fail("Intro & outro come with Production.", 403);
      const p = await presetOf(email);
      if (!p) throw fail("Your intro and outro aren't set up yet.", 404);
      const voiceId = String(req.body?.voiceId ?? "");
      if (voiceId !== p.voiceId && !INTRO_OUTRO_VOICES.some((v) => v.id === voiceId)) throw fail("Pick a voice from the list.");
      const words = String(req.body?.words ?? "").trim();
      const bad = introProblem(words);
      if (bad) throw fail(bad);
      const day = new Date().toISOString().slice(0, 10);
      const countKey = `voiced-samples:${email}`;
      let used = { day, n: 0 };
      try { const u = JSON.parse((await storage.getSetting(countKey)) || "null"); if (u?.day === day) used = u; } catch { /* first today */ }
      if (used.n >= SAMPLES_A_DAY) throw fail("That's enough samples for today. Try again tomorrow.", 429);
      const key = (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY || "").trim();
      if (!key) throw fail("The voice isn't available right now.", 503);
      const last = await lastVoiced(email, p);
      let line = fillIntro(words, { ...p, title: last.title || "this episode" }, last.guest || last.guestName || "today's guest", last.topic || "their story");
      for (const [from, to] of Object.entries(p.say ?? {})) line = line.split(from).join(to);
      await storage.setSetting(countKey, JSON.stringify({ day, n: used.n + 1 }));
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
        method: "POST", signal: AbortSignal.timeout(60_000),
        headers: { "xi-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ text: line, model_id: p.model || "eleven_multilingual_v2", voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.2, ...(voiceId === p.voiceId ? p.settings ?? {} : {}) } }),
      }).catch(() => null);
      if (!r?.ok) throw fail("The voice didn't come back. Try again in a minute.", 502);
      res.setHeader("content-type", "audio/mpeg");
      res.setHeader("cache-control", "no-store");
      res.send(Buffer.from(await r.arrayBuffer()));
    } catch (e) { send(res, e); }
  });

  /** The card with a new logo or background, before it's saved. */
  app.post("/api/host/voiced/card", requireHostSession, async (req, res) => {
    try {
      const email = emailOf(req);
      if (!(await productionOn(email))) throw fail("Intro & outro come with Production.", 403);
      const p = await presetOf(email);
      if (!p) throw fail("Your intro and outro aren't set up yet.", 404);
      const logoKey = req.body?.logoKey === undefined ? p.logoKey ?? "" : String(req.body.logoKey);
      const bgKey = req.body?.cardBgKey === undefined ? p.cardBgKey : String(req.body.cardBgKey);
      if ((logoKey && !KEY.test(logoKey)) || !KEY.test(bgKey)) throw fail("Upload the picture again.");
      const logo = logoKey && logoKey !== p.logoKey ? await sharp(await bytes(logoKey)).resize(160, 190, { fit: "inside" }).png().toBuffer() : undefined;
      // A new logo is sized the way saving sizes it, so the preview is what episodes get.
      const card = logo
        ? await (async () => { const tmp = `show-assets/vp-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.png`; await putRecordingObject(tmp, logo, "image/png"); return previewCard(email, p, tmp, bgKey); })()
        : await previewCard(email, p, logoKey, bgKey);
      res.setHeader("content-type", "image/png");
      res.setHeader("cache-control", "no-store");
      res.send(await sharp(card).resize(960, 540).png().toBuffer());
    } catch (e) { send(res, e); }
  });

  /** Save: new episodes get it. The levels, the voice's settings and everything else in the preset stay as they are. */
  app.put("/api/host/voiced", requireHostSession, async (req, res) => {
    try {
      const email = emailOf(req);
      if (!(await productionOn(email))) throw fail("Intro & outro come with Production.", 403);
      const p = await presetOf(email);
      if (!p) throw fail("Your intro and outro aren't set up yet.", 404);
      const b = req.body ?? {};
      const next: VoicedPreset = { ...p };
      if (b.on !== undefined) next.on = !!b.on;
      if (b.voiceId !== undefined) {
        const id = String(b.voiceId);
        if (id !== p.voiceId && !INTRO_OUTRO_VOICES.some((v) => v.id === id)) throw fail("Pick a voice from the list.");
        if (id !== p.voiceId) { next.voiceId = id; delete next.settings; }
      }
      if (b.words !== undefined) {
        const w = String(b.words).replace(/\s+/g, " ").trim();
        const bad = introProblem(w);
        if (bad) throw fail(bad);
        if (w === DEFAULT_INTRO) delete next.introTemplate; else next.introTemplate = w;
      }
      const name = (v: unknown) => String(v ?? "").replace(/[^\w .()'-]/g, "").trim().slice(0, 60);
      if (b.bedKey !== undefined && b.bedKey !== p.bedKey) {
        if (!KEY.test(String(b.bedKey))) throw fail("Upload the music again.");
        next.bedKey = String(b.bedKey); next.bedName = name(b.bedName) || "Your music";
      }
      if (b.outroAudioKey !== undefined && b.outroAudioKey !== p.outroAudioKey) {
        if (!KEY.test(String(b.outroAudioKey))) throw fail("Upload the outro again.");
        next.outroAudioKey = String(b.outroAudioKey); next.outroName = name(b.outroName) || "Your outro";
      }
      if (b.logoKey !== undefined && b.logoKey !== p.logoKey) {
        if (!KEY.test(String(b.logoKey))) throw fail("Upload the logo again.");
        next.logoKey = await fitLogo(String(b.logoKey));
      }
      if (b.cardBgKey !== undefined && b.cardBgKey !== p.cardBgKey) {
        if (!KEY.test(String(b.cardBgKey))) throw fail("Upload the background again.");
        next.cardBgKey = await fitBackground(String(b.cardBgKey));
      }
      await storage.setSetting(`voiced:${email}`, JSON.stringify(next));
      res.json({ ok: true });
    } catch (e) { send(res, e); }
  });
}
