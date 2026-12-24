/**
 * The voiced intro and outro on a show's already-published hosted episodes (22 Dec 2026).
 *
 * The show's voiced preset (voiced:<owner>) says how an intro and outro sound. A new episode gets them when it is saved
 * in the editor. An episode that was imported with the show, or published before the preset, has no Library edit to put
 * them on, so the team does it here, one episode at a time:
 *   - a read-only list (what is out, what already has them, what is queued),
 *   - "queue one": the worker writes the words from the episode's own transcript, the show's voice reads them over the
 *     show's music, and the intro, the episode and the outro are joined into one MP3,
 *   - the finished file takes the episode's place IN PLACE (same id, same GUID, same page and link; the length and size
 *     are updated). The file it replaces is kept, and recorded, so "undo" puts it back.
 * Nothing is posted anywhere, nothing is emailed, and YouTube is never touched.
 */
import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, storage, schemaIsReady, inTransaction } from "./storage.js";
import { hostedShows, hostedEpisodes, showTranscripts, recordings, type VoicedPreset } from "../shared/schema.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { readSetting, takeSetting, writeSetting, type Tx } from "./settingClaim.js";
import { wantsBookends } from "./hosting.js";
import { madeFileInPlace, wrongShow } from "./voicedShowGuard.js";
import { readSkip, skipMismatch } from "./voicedSkip.js";
import { registerEpisodeToShow } from "./episodeToShow.js";
import { registerEditStart } from "./editStart.js";
import { registerShowForward } from "./showForward.js";
import { registerGuestStills } from "./guestStills.js";
import { registerClipBandSwap } from "./clipBandSwap.js";
import { registerTextFix } from "./textFix.js";
import { registerOldNameCount } from "./oldNameCount.js";

const swapKey = (id: number) => `voiced-swap:${id}`;
const QUEUE = "voiced-swap-queue";
/** A swap that has been "running" this long is taken as lost, and goes back in the queue. */
const STALE_MS = 90 * 60_000;

export interface Swap {
  status: "queued" | "running" | "done" | "failed";
  queuedAt: string;
  startedAt?: string;
  /** Which taking of the job this is. Only the lane that was given it can finish or fail the job. */
  claim?: string;
  doneAt?: string;
  error?: string;
  /** Left blank: the worker names the guest from the conversation (an imported episode has none on file). */
  guestName?: string;
  /** Written by the worker (or given by us); kept so the words can be read back. */
  introText?: string;
  /** Where the episode starts, in seconds: what is before it (its old theme music) is left out, and our intro takes its place. */
  skipSec?: number;
  /** What was playing before, so it can be put back. The files stay where they are. */
  prev?: { audioKey: string; audioUrl: string; mime: string; sizeBytes: number; durationSec: number; bookends: string };
  restoredAt?: string;
}

async function getSwap(id: number): Promise<Swap | null> {
  try { return JSON.parse((await storage.getSetting(swapKey(id))) || "null") as Swap | null; } catch { return null; }
}
const putSwap = (id: number, s: Swap) => storage.setSetting(swapKey(id), JSON.stringify(s));
async function getQueue(): Promise<number[]> {
  try { const q = JSON.parse((await storage.getSetting(QUEUE)) || "{}") as { ids?: number[] }; return Array.isArray(q.ids) ? q.ids.filter((n) => Number.isSafeInteger(n)) : []; } catch { return []; }
}
const putQueue = (ids: number[]) => storage.setSetting(QUEUE, JSON.stringify({ ids }));

async function presetOf(ownerEmail: string): Promise<VoicedPreset | null> {
  try {
    const p = JSON.parse((await storage.getSetting(`voiced:${ownerEmail.trim().toLowerCase()}`)) || "null") as VoicedPreset | null;
    return p && p.on && p.voiceId && p.bedKey ? p : null;
  } catch { return null; }
}

const now = () => new Date().toISOString();

/**
 * The worker's answer for a job, with the job's record held until we're done. Null unless the job is still being made AND
 * the answer is from the lane that holds it: each time a job is taken it gets its own `claim`, which the worker sends back.
 */
async function heldSwap(tx: Tx, id: number, claim: unknown): Promise<Swap | null> {
  let s: Swap | null = null;
  try { s = JSON.parse((await readSetting(tx, swapKey(id), true)) || "null") as Swap | null; } catch { s = null; }
  return s?.status === "running" && !!s.claim && s.claim === claim ? s : null;
}
async function finishIn(tx: Tx, id: number, s: Swap) {
  await writeSetting(tx, swapKey(id), JSON.stringify(s));
  let ids: number[] = [];
  try { ids = (JSON.parse((await readSetting(tx, QUEUE, true)) || "{}") as { ids?: number[] }).ids ?? []; } catch { ids = []; }
  await writeSetting(tx, QUEUE, JSON.stringify({ ids: ids.filter((n) => n !== id) }));
}

/** The next queued swap for the worker (one at a time), with everything it needs; null when there is none. */
export async function claimVoicedSwap(): Promise<null | {
  id: number; title: string; durationSec: number; audioUrl: string; transcript: { speaker: string; text: string; startSec: number; endSec: number }[];
  voiced: Record<string, unknown>;
}> {
  await schemaIsReady();
  const ids = await getQueue();
  if (!ids.length) return null;
  // One at a time: nothing starts while another is running (unless that one has gone quiet).
  const swaps = await Promise.all(ids.map(async (id) => {
    const raw = await readSetting(db, swapKey(id));
    let s: Swap | null = null;
    try { s = JSON.parse(raw || "null") as Swap | null; } catch { s = null; }
    return { id, raw, s };
  }));
  const live = swaps.some(({ s }) => s?.status === "running" && s.startedAt && Date.now() - Date.parse(s.startedAt) < STALE_MS);
  if (live) return null;
  const next = swaps.find(({ s }) => s && (s.status === "queued" || s.status === "running"));
  if (!next || !next.s) { await putQueue([]); return null; }
  const [e] = await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, next.id)).limit(1);
  const [sh] = e ? await db.select().from(hostedShows).where(eq(hostedShows.id, e.showId)).limit(1) : [];
  const preset = sh ? await presetOf(sh.email) : null;
  const src = e ? (e.audioKey ? await signedRecordingUrl(e.audioKey, 6 * 3600).catch(() => "") : e.audioUrl) : "";
  if (!e || !sh || !preset || !src) {
    const gone: Swap = { ...next.s, status: "failed", error: "The episode, its show's voiced intro, or its audio couldn't be found." };
    if (await takeSetting(swapKey(next.id), next.raw, JSON.stringify(gone))) await putQueue((await getQueue()).filter((n) => n !== next.id));
    return null;
  }
  // Ours only if the record still says what we read above: when two lanes get here together, one gets it.
  const claim = crypto.randomUUID();
  if (!(await takeSetting(swapKey(next.id), next.raw, JSON.stringify({ ...next.s, status: "running", startedAt: now(), claim, error: undefined } satisfies Swap)))) return null;
  // What was said in it, when Ask my show has already listened; otherwise the worker listens.
  let transcript: { speaker: string; text: string; startSec: number; endSec: number }[] = [];
  try {
    const [t] = await db.select().from(showTranscripts).where(and(eq(showTranscripts.email, sh.email), eq(showTranscripts.episodeKey, `hosted:${e.id}`))).limit(1);
    if (t?.status === "done" && t.lines) {
      transcript = (JSON.parse(t.lines) as [number, number, string, string][]).map((l) => ({ startSec: l[0], endSec: l[1], speaker: l[2], text: l[3] }));
    }
  } catch { transcript = []; }
  const sign = async (k?: string) => (!k ? "" : /^https?:\/\//i.test(k) ? k : await signedRecordingUrl(k, 6 * 3600).catch(() => ""));
  const guest = (next.s.guestName ?? "").trim();
  return {
    id: e.id, title: e.title, durationSec: e.durationSec, audioUrl: src, transcript,
    voiced: {
      ...preset, intro: true, outro: !!preset.outroAudioKey, guestName: guest, findGuest: !guest || undefined, soloCheck: undefined,
      introText: next.s.introText?.trim() || undefined, title: e.title, skipSec: next.s.skipSec || undefined, claim,
      bedUrl: await sign(preset.bedKey), outroAudioUrl: preset.outroAudioKey ? await sign(preset.outroAudioKey) : undefined,
      cardBgUrl: await sign(preset.cardBgKey), logoUrl: await sign(preset.logoKey),
    },
  };
}

export function registerEpisodeVoiced(app: Express, requireAgent: RequestHandler, requireAdmin: RequestHandler) {
  const adminOnly = (req: any, res: any) => {
    if (req.studioHost || req.eventAdmin) { res.status(403).json({ message: "Admins only." }); return false; }
    return true;
  };

  registerEpisodeToShow(app, requireAdmin);
  registerEditStart(app, requireAdmin);
  registerShowForward(app, requireAdmin);
  registerClipBandSwap(app, requireAdmin);
  registerGuestStills(app, requireAgent, requireAdmin);
  registerTextFix(app, requireAdmin);
  registerOldNameCount(app, requireAdmin);

  // Read only: a show's episodes, and where each stands. Nothing here changes anything, and no one's address is returned.
  app.get("/api/admin/hosted-shows/:id/voiced-swaps", requireAdmin, async (req, res) => {
    if (!adminOnly(req, res)) return;
    const showId = Number(req.params.id);
    const [sh] = Number.isSafeInteger(showId) ? await db.select().from(hostedShows).where(eq(hostedShows.id, showId)).limit(1) : [];
    if (!sh) return res.status(404).json({ message: "No such show." });
    const preset = await presetOf(sh.email);
    const eps = await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.showId, showId)).orderBy(asc(hostedEpisodes.publishedAt));
    const recIds = eps.map((e) => e.recordingId).filter((n): n is number => !!n);
    const recs = recIds.length ? await db.select({ id: recordings.id, episodeEdit: recordings.episodeEdit }).from(recordings).where(inArray(recordings.id, recIds)) : [];
    const editOf = new Map(recs.map((r) => [r.id, r.episodeEdit]));
    const out = [];
    for (const e of eps) {
      const swap = await getSwap(e.id);
      let libraryEdit = "";
      try { const x = JSON.parse((e.recordingId && editOf.get(e.recordingId)) || "{}") as { status?: string; voiced?: unknown }; libraryEdit = x.voiced ? (x.status ?? "voiced") : ""; } catch { libraryEdit = ""; }
      out.push({
        id: e.id, number: e.episodeNumber, title: e.title, status: e.status, publishedAt: e.publishedAt, durationSec: e.durationSec, sizeBytes: e.sizeBytes,
        hasOurFile: !!e.audioKey, hasOwnIntro: !!e.introKey, showBookendsApply: wantsBookends(sh, e), recordingId: e.recordingId ?? null,
        libraryVoicedEdit: libraryEdit, swap: swap ? { status: madeFileInPlace(swap) ? "done" : swap.status, queuedAt: swap.queuedAt, doneAt: swap.doneAt ?? null, error: madeFileInPlace(swap) ? null : swap.error ?? null, introText: swap.introText ?? null, skipSec: swap.skipSec ?? 0, restored: !!swap.restoredAt } : null,
      });
    }
    res.json({
      show: { id: sh.id, title: sh.title, slug: sh.slug },
      voicedPreset: preset ? { voiceId: preset.voiceId, show: preset.show, host: preset.host, hasMusic: !!preset.bedKey, musicName: preset.bedName ?? "", hasOutro: !!preset.outroAudioKey, outroName: preset.outroName ?? "", ownWords: !!preset.introTemplate?.trim() } : null,
      queue: await getQueue(),
      episodes: out,
    });
  });

  // Queue ONE episode. Body { showId, guestName?, introText?, skipSec?, dryRun? }. skipSec (voicedSkip.ts) is where the
  // episode starts, for one whose opening theme our intro replaces; audio episodes only. showId is the show you mean: none, or a different
  // one, is refused (voicedShowGuard.ts), dry run or not, and the answer names the show. Also refused for a draft, for an
  // episode with no audio, when the show has no voiced intro, or while another is queued or running (one at a time).
  app.post("/api/admin/hosted-episodes/:id/voiced-swap", requireAdmin, async (req, res) => {
    if (!adminOnly(req, res)) return;
    const id = Number(req.params.id);
    const [e] = Number.isSafeInteger(id) ? await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, id)).limit(1) : [];
    if (!e) return res.status(404).json({ message: "No such episode." });
    const [sh] = await db.select().from(hostedShows).where(eq(hostedShows.id, e.showId)).limit(1);
    const wrong = wrongShow(req.body?.showId, sh);
    if (wrong) return res.status(wrong.status).json(wrong.body);
    if (e.status !== "published") return res.status(409).json({ message: "That episode isn't published. Only published ones are swapped this way." });
    if (!e.audioKey && !e.audioUrl) return res.status(409).json({ message: "That episode has no audio." });
    const preset = sh ? await presetOf(sh.email) : null;
    if (!sh || !preset) return res.status(409).json({ message: "That show has no voiced intro turned on." });
    const prior = await getSwap(id);
    if (prior && (prior.status === "queued" || prior.status === "running")) return res.status(409).json({ message: "That one is already queued." });
    if (madeFileInPlace(prior)) return res.status(409).json({ message: "That episode already has its intro and outro. Undo it first to make it again." });
    const queue = await getQueue();
    for (const other of queue) {
      const s = await getSwap(other);
      if (s && (s.status === "queued" || (s.status === "running" && s.startedAt && Date.now() - Date.parse(s.startedAt) < STALE_MS))) return res.status(409).json({ message: `Episode ${other} is still being made. One at a time.` });
    }
    const guestName = String(req.body?.guestName ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    const introText = String(req.body?.introText ?? "").replace(/\s+/g, " ").trim().slice(0, 600);
    const skip = readSkip(req.body?.skipSec, e.mime);
    if (typeof skip === "string") return res.status(400).json({ message: skip });
    const plan = { skipSec: skip, show: { id: sh.id, title: sh.title }, episode: { id: e.id, number: e.episodeNumber, title: e.title, durationSec: e.durationSec }, guestName: guestName || "(named from the conversation)", ownWords: !!introText, outro: !!preset.outroAudioKey, showBookendsApply: wantsBookends(sh, e) };
    if (req.body?.dryRun === true) return res.json({ dryRun: true, ...plan });
    await putSwap(id, { status: "queued", queuedAt: now(), guestName: guestName || undefined, introText: introText || undefined, skipSec: skip || undefined, ...(prior?.prev ? { prev: prior.prev } : {}) });
    await putQueue([id]);
    res.json({ queued: true, ...plan });
  });

  // Undo: the episode plays the file it had before. The made file stays in storage. Body { showId }, checked the same way.
  app.post("/api/admin/hosted-episodes/:id/voiced-swap/undo", requireAdmin, async (req, res) => {
    if (!adminOnly(req, res)) return;
    const id = Number(req.params.id);
    const [e] = Number.isSafeInteger(id) ? await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, id)).limit(1) : [];
    if (!e) return res.status(404).json({ message: "No such episode." });
    const [sh] = await db.select().from(hostedShows).where(eq(hostedShows.id, e.showId)).limit(1);
    const wrong = wrongShow(req.body?.showId, sh);
    if (wrong) return res.status(wrong.status).json(wrong.body);
    const swap = await getSwap(id);
    if (!swap?.prev || !madeFileInPlace(swap)) return res.status(409).json({ message: "There is nothing to put back for that episode." });
    await db.update(hostedEpisodes).set({ audioKey: swap.prev.audioKey, audioUrl: swap.prev.audioUrl, mime: swap.prev.mime, sizeBytes: swap.prev.sizeBytes, durationSec: swap.prev.durationSec, bookends: swap.prev.bookends }).where(eq(hostedEpisodes.id, id));
    await putSwap(id, { ...swap, restoredAt: now() });
    res.json({ restored: true, show: { id: sh.id, title: sh.title }, episodeId: id });
  });

  // The worker is done: the new file takes the episode's place. Same row, so the id, GUID, page and link do not change.
  app.post("/api/agent/episode-voiced/:id/done", requireAgent, async (req, res) => {
    const id = Number(req.params.id);
    const key = String(req.body?.audioKey ?? "");
    if (!/^clean\/[\w.-]+$/.test(key)) return res.status(400).json({ message: "No audio." });
    const sizeBytes = Math.round(Number(req.body?.sizeBytes));
    const durationSec = Math.round(Number(req.body?.durationSec));
    if (!(sizeBytes > 100_000) || !(durationSec > 30)) return res.status(400).json({ message: "That file is too small to be an episode." });
    const out = await inTransaction(async (tx): Promise<{ status: number; body: object }> => {
      const swap = await heldSwap(tx, id, req.body?.claim);
      const [e] = await tx.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, id)).limit(1);
      if (!swap || !e) return { status: 409, body: { message: "Nothing is waiting for that." } };
      // A worker from before skipSec would have left the opening in: its file is not put in place.
      if (skipMismatch(swap.skipSec, req.body?.skipSec)) return { status: 409, body: { message: "That file wasn't cut where it was asked to be, so it was not used." } };
      const prev = { audioKey: e.audioKey, audioUrl: e.audioUrl, mime: e.mime, sizeBytes: e.sizeBytes, durationSec: e.durationSec, bookends: e.bookends };
      // bookends "off": the show's own intro and outro are not put on top of these.
      // A video episode stays a video: the made file is an MP4 and the episode's type stays video.
      const video = req.body?.video === true;
      await tx.update(hostedEpisodes).set({ audioKey: key, mime: video ? "video/mp4" : "audio/mpeg", sizeBytes, durationSec, bookends: "off" }).where(eq(hostedEpisodes.id, id));
      await finishIn(tx, id, { ...swap, status: "done", doneAt: now(), prev, introText: String(req.body?.introText ?? swap.introText ?? "").slice(0, 600) || undefined, error: undefined });
      return { status: 200, body: { ok: true } };
    });
    res.status(out.status).json(out.body);
  });
  app.post("/api/agent/episode-voiced/:id/failed", requireAgent, async (req, res) => {
    const id = Number(req.params.id);
    const ignored = await inTransaction(async (tx) => {
      const swap = await heldSwap(tx, id, req.body?.claim);
      // A late word from a lane that doesn't hold the job never changes its record.
      if (!swap) return true;
      await finishIn(tx, id, { ...swap, status: "failed", error: String(req.body?.error ?? "It didn't finish.").slice(0, 300) });
      return false;
    });
    res.json({ ok: true, ...(ignored ? { ignored } : {}) });
  });
}
