// A clip's framing as the podcaster set it, for its video and, apart from that, for its thumbnail (Andrew, 23 Dec 2026). The
// format is in shared/clipFraming.ts. Everything is one row each in a table of its own:
//   video | shape | view   the frames they set for the video; the worker draws them from then on
//   thumb | shape          the frames of a thumbnail they made from the original, and whether they uploaded their own picture
//   auto  | shape | view   the framing we picked, as the worker reported it: where Adjust starts
//   who                    which of three people show: [0,1,2], or two of them (24 Dec 2026). Missing: everyone
//   was                    the clip's layout before three (or both people) were asked for, to go back to when the worker can't find them
//   why                    why the last change to who's in it couldn't be made, in words for the page. Gone when the clip is made
//   cams, cam              the cameras of a clip that switches between them, and their places (server/cameraViews.ts)
//   redo  | shape          a remake asked for here, and what the clip said then: if only this failed, it may be asked for again
//   seen                   what the worker saw: the picture's size, each person's part of it, and whether it cuts between cameras
// A remake asked for here goes the way of "Edit text and captions", so it uses no credits.
import type { Express, Request, RequestHandler } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { viewsOf } from "./clipViews.js";
import { titleBand, BAND_H, BAND_W } from "../agent/clipBand.js";
import { clipAt } from "../shared/clipSeconds.js";
import { clips, personalStudios, type CleanResult, type ClipRow, type RecordingRow } from "../shared/schema.js";
import { pairOf, type ClipView, type Shows } from "../shared/clipView.js";
import { registerClipWords } from "./clipWords.js";
import { registerCameraViews } from "./cameraViews.js";
import { cutFromClean } from "../shared/clipSource.js";
import { goesOut, goesPast, keptTo, countOf, framesOf, isFramedShape, isViewKey, keyFor, seenOf, viewFor, type ByShape, type Frames, type Part, type Seen } from "../shared/clipFraming.js";

let ready: Promise<void> | null = null;
export function ensureFraming(): Promise<void> {
  return (ready ??= (async () => {
    await schemaIsReady();
    await db.execute(sql`CREATE TABLE IF NOT EXISTS clip_framing (
      clip_id INTEGER NOT NULL, kind TEXT NOT NULL, shape TEXT NOT NULL DEFAULT '', view TEXT NOT NULL DEFAULT '',
      value TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (clip_id, kind, shape, view))`);
    await db.execute(sql`ALTER TABLE clip_framing ENABLE ROW LEVEL SECURITY`);
  })().catch((e) => { ready = null; throw e; }));
}

/** Everything a remake draws from, apart from the framing. Different after a failure: something else is waiting too. */
export const asked = (c: ClipRow, title: string, subtitle: string) => JSON.stringify([title, subtitle, c.startSec, c.endSec, c.captionStyle, c.editLayout]);

type Kind = "video" | "thumb" | "auto" | "seen" | "who" | "was" | "why" | "redo" | "fixed" | "words" | "cams" | "cam";
export type FramingRow = { kind: Kind; shape: string; view: string; value: string; updated_at: string };
type Row = FramingRow;
export async function rowsOf(clipId: number): Promise<Row[]> {
  await ensureFraming();
  const r = await db.execute(sql`select kind, shape, view, value, updated_at from clip_framing where clip_id = ${clipId}`);
  return ((r as { rows?: unknown[] }).rows ?? (r as unknown as unknown[])) as Row[];
}
export async function put(clipId: number, kind: Kind, shape: string, view: string, value: unknown): Promise<void> {
  await ensureFraming();
  if (value === null) { await db.execute(sql`delete from clip_framing where clip_id = ${clipId} and kind = ${kind} and shape = ${shape} and view = ${view}`); return; }
  const v = JSON.stringify(value), at = new Date().toISOString();
  await db.execute(sql`insert into clip_framing (clip_id, kind, shape, view, value, updated_at) values (${clipId}, ${kind}, ${shape}, ${view}, ${v}, ${at})
    on conflict (clip_id, kind, shape, view) do update set value = excluded.value, updated_at = excluded.updated_at`);
}
export const read = (v: string): unknown => { try { return JSON.parse(v); } catch { return null; } };
export function byShape(rows: Row[], kind: Kind): ByShape {
  const out: ByShape = {};
  for (const r of rows) {
    const f = r.kind === kind && isFramedShape(r.shape) && isViewKey(r.view) ? framesOf(read(r.value), countOf(r.view)) : null;
    if (f && isViewKey(r.view)) (out[r.shape as "vertical"] ??= {})[r.view] = f;
  }
  return out;
}
export const seenIn = (rows: Row[]): Seen | null => { const r = rows.find((x) => x.kind === "seen"); return r ? seenOf(read(r.value)) : null; };

/**
 * Who shows of three people, or null when the clip doesn't have three. A choice made since we last looked counts too: on a clip
 * from before this the page finds the three itself, and the worker looks again when it makes the clip.
 */
export function whoIn(rows: Row[]): number[] | null {
  const seen = rows.find((r) => r.kind === "seen"), w = rows.find((r) => r.kind === "who"), v = w ? read(w.value) : null;
  const picked = pairOf(v) ?? (JSON.stringify(v) === "[0,1,2]" ? [0, 1, 2] : null);
  if (seenIn(rows)?.people?.length === 3) return picked ?? [0, 1, 2];
  return picked && (!seen || w!.updated_at > seen.updated_at) ? picked : null;
}
/**
 * A fix of ours that was put in (server/clipChecks.ts): how that shape was drawn, for the next "Update clip". kept: null forgets it. The
 * page's own idea of our framing goes with it, both ways. Only for the clip as it was cut: another start, end or layout, and it isn't used.
 */
const cutOf = (c: ClipRow) => JSON.stringify([c.startSec, c.endSec, c.editLayout || ""]);
export async function saveFixed(c: ClipRow, shape: string, kept: unknown): Promise<boolean> {
  const row = (await rowsOf(c.id)).find((r) => r.kind === "fixed" && r.shape === shape);
  if (kept === null) {
    const old = row ? (read(row.value) as { view?: unknown; was?: unknown } | null) : null;
    if (old && isFramedShape(shape) && isViewKey(String(old.view)) && framesOf(old.was)) await put(c.id, "auto", shape, String(old.view), old.was);
    if (row) await put(c.id, "fixed", shape, "", null);
    return !!row;
  }
  if (!kept || typeof kept !== "object" || JSON.stringify(kept).length > 60_000) return false;
  const { auto, pair, ...how } = kept as { auto?: unknown; pair?: unknown }, f = isFramedShape(shape) ? framesOf(auto) : null, view = f ? keyFor(viewFor(f), pairOf(pair)) : null;
  const was = f && isFramedShape(shape) ? byShape(await rowsOf(c.id), "auto")[shape]?.[view!] ?? null : null;
  await put(c.id, "fixed", shape, "", { cut: cutOf(c), how, ...(was ? { view, was } : {}) });
  if (f) await put(c.id, "auto", shape, view!, f);
  return true;
}
/** What to draw each shape with, for the worker. */
export async function fixedFor(c: ClipRow): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const r of await rowsOf(c.id)) if (r.kind === "fixed") { const v = read(r.value) as { cut?: unknown; how?: unknown } | null; if (v?.how && v.cut === cutOf(c)) out[r.shape] = v.how; }
  return out;
}
/** Why the last change to who's in it couldn't be made, in words for the page. */
export const whyIn = (rows: Row[]): string | null => { const r = rows.find((x) => x.kind === "why"), v = r ? read(r.value) : null; return typeof v === "string" && v ? v : null; };
export const NOT_TWO = "We could only find one person in this clip, so it stays as it was.";
export const NOT_THREE = "We couldn't find all three people in this clip, so it stays as it was.";
/**
 * Three people in a clip: on, off, or on for some accounts only, so our own can try it first (PM, 24 Dec 2026: a quick way to stop
 * it). Setting "clip-three": "on", or account numbers ("13"); anything else is off. Off: a new clip of three is made the way it was before we knew about three, and one that already shows three isn't made
 * again, so it never gets worse. Changed at POST /api/admin/clip-thumbs { three }.
 */
export const THREE_SWITCH = "clip-three";
/** A switch as we keep it: on, off, or on for some accounts only. */
export const stateOf = async (key: string): Promise<boolean | number[]> => { const v = ((await storage.getSetting(key)) ?? "").trim(); return v === "on" || (/^\d+(,\d+)*$/.test(v) ? v.split(",").map(Number) : false); };
export const threeState = () => stateOf(THREE_SWITCH);
export const threeOn = (email: string | null | undefined) => onFor(THREE_SWITCH, email);
/**
 * A picture moved past its own edge, with the rest filled (Andrew, 24 Dec 2026: "all four directions, without it zooming"). Setting
 * "clip-past", as above. Off: nobody can save one, and one saved before is kept but drawn inside the picture. POST /api/admin/clip-thumbs { past }.
 */
export const PAST_SWITCH = "clip-past";
export const pastState = () => stateOf(PAST_SWITCH);
export const pastOn = (email: string | null | undefined) => onFor(PAST_SWITCH, email);
export const PAST_OFF = "Moving a picture past its edge is paused right now. Nothing was changed. Try again later.";
/** Zoomed out past the sides of an upright phone's picture, with the sides filled (24 Dec 2026). Setting "clip-out", as above: its own switch, and off. POST /api/admin/clip-thumbs { out }. */
export const OUT_SWITCH = "clip-out";
export const outState = () => stateOf(OUT_SWITCH);
export const outOn = (email: string | null | undefined) => onFor(OUT_SWITCH, email);
/** Why these places can't be saved for this account right now, or null when they can. */
export async function pausedFor(frames: Frames | null | undefined, email: string | null | undefined): Promise<string | null> {
  if (goesPast(frames) && !(await pastOn(email))) return PAST_OFF;
  return goesOut(frames) && !(await outOn(email)) ? "Zooming out past the sides is paused right now. Nothing was changed. Try again later." : null;
}
/** As drawn now: what's switched off for this account taken off again. */
async function allowed(all: Frames[], email: string | null | undefined): Promise<(f: Frames) => Frames> {
  const past = all.some(goesPast), out = all.some(goesOut);
  if (!past && !out) return (f) => f;
  const may = { past: past && (await pastOn(email)), out: out && (await outOn(email)) };
  return (f) => keptTo(f, may);
}
/** The places a clip is drawn from now: as saved, or inside the picture while the switch is off for them. */
export async function drawnNow(set: ByShape, email: string | null | undefined): Promise<ByShape> {
  const each = Object.values(set).flatMap((v) => Object.values(v ?? {}).flatMap((f) => (f ? [f] : []))), as = await allowed(each, email);
  return Object.fromEntries(Object.entries(set).map(([shape, v]) => [shape, Object.fromEntries(Object.entries(v ?? {}).map(([k, f]) => [k, f && as(f)]))]));
}
export async function onFor(key: string, email: string | null | undefined): Promise<boolean> {
  const v = await stateOf(key);
  if (!Array.isArray(v)) return v;
  if (!email?.trim()) return false;
  const own = await db.select({ id: personalStudios.id }).from(personalStudios).where(sql`lower(${personalStudios.ownerEmail}) = ${email.trim().toLowerCase()}`);
  return own.some((s) => v.includes(s.id));
}
export const THREE_OFF = "Showing three people is paused right now, so this clip stays as it was. Try again later.";

/** How the worker framed each shape the last time it made the clip. Nothing for a shape it didn't say. */
export function madeOf(rows: Row[]): Partial<Record<"vertical" | "square", ClipView>> {
  const seen = rows.find((r) => r.kind === "seen"), out: Partial<Record<"vertical" | "square", ClipView>> = {};
  // A framing from an earlier time stays kept, for the other view: only what came with the last look counts.
  // Three people's places are always sent along, whoever shows: only on their own do they say that everyone does.
  for (const r of rows) if (seen && r.kind === "auto" && isFramedShape(r.shape) && r.updated_at >= seen.updated_at && isViewKey(r.view) && !(r.view === "all" && out[r.shape])) out[r.shape] = r.view === "all" || r.view === "speaker" ? r.view : "both";
  return out;
}

/** What they set for each clip's video, for the clip list: by clip id, only clips that have any. */
export async function framingOf(clipIds: number[]): Promise<Map<number, ByShape>> {
  const out = new Map<number, ByShape>();
  if (!clipIds.length) return out;
  await ensureFraming();
  const r = await db.execute(sql`select clip_id, kind, shape, view, value, updated_at from clip_framing where kind = 'video' and clip_id in (${sql.join(clipIds.map((id) => sql`${id}`), sql`, `)})`);
  const rows = ((r as { rows?: unknown[] }).rows ?? (r as unknown as unknown[])) as (Row & { clip_id: number })[];
  for (const id of Array.from(new Set(rows.map((x) => Number(x.clip_id))))) out.set(id, byShape(rows.filter((x) => Number(x.clip_id) === id), "video"));
  return out;
}

/**
 * who: on a clip with three people, which of them. asked: somebody chose that, so when the worker isn't sure of three it leaves
 * the clip as it is and says so (notThree). Nobody chose: it makes the clip the way it would have. Otherwise, for the worker's remake: the frames they set, for what each shape shows now. Nothing saved: undefined, and ours is used.
 */
export async function framingForWorker(clip: ClipRow): Promise<{ vertical?: Frames; square?: Frames; people: Part[] | null; who?: number[]; asked?: true; bothAsked?: true } | undefined> {
  try {
    const rows = await rowsOf(clip.id), video = await drawnNow(byShape(rows, "video"), clip.email);
    const who = whoIn(rows), bothAsked = !who && clip.editLayout === "both" && rows.some((r) => r.kind === "was"), chosen = rows.some((r) => r.kind === "who");
    if (!video.vertical && !video.square && !who && !bothAsked) return undefined;
    const now = (await viewsOf([clip])).get(clip.id), of = (s: "vertical" | "square") => video[s]?.[keyFor(now?.views[s] ?? "speaker", now?.pair)], v = of("vertical"), s = of("square");
    return v || s || who || bothAsked ? { ...(v ? { vertical: v } : {}), ...(s ? { square: s } : {}), people: seenIn(rows)?.people ?? null, ...(bothAsked ? { bothAsked } : {}), ...(who ? { who, ...(chosen && now?.view !== "speaker" ? { asked: true as const } : {}) } : {}) } : undefined;
  } catch (e) {
    // Their own framing left out without a word would look like it was lost: the remake fails instead, and the old video stays.
    throw new Error(`Couldn't read the clip's framing: ${(e as Error).message}`);
  }
}

/** For the thumbnail we pick (server/clipThumbs.ts): where the people are, how we framed them, and how the podcaster did. */
export async function framingFacts(clip: ClipRow): Promise<{ people: Part[] | null; cuts: boolean | null; view: ClipView | null; views: Shows["views"]; pair: Shows["pair"]; auto: ByShape; set: ByShape; thumbs: Record<string, { frames: Frames | null; upload: boolean }> }> {
  const [rows, views] = await Promise.all([rowsOf(clip.id), viewsOf([clip])]), seen = seenIn(rows);
  const own = Object.fromEntries(rows.filter((r) => r.kind === "thumb").map((r) => { const v = (read(r.value) ?? {}) as { frames?: unknown; upload?: unknown }; return [r.shape, { frames: framesOf(v.frames), upload: v.upload === true }]; }));
  const as = await allowed(Object.values(own).flatMap((t) => (t.frames ? [t.frames] : [])), clip.email);
  for (const t of Object.values(own)) if (t.frames) t.frames = as(t.frames);
  return { people: seen?.people ?? null, cuts: seen ? seen.cuts : null, view: views.get(clip.id)?.view ?? null, views: views.get(clip.id)?.views ?? {}, pair: views.get(clip.id)?.pair, auto: byShape(rows, "auto"), set: await drawnNow(byShape(rows, "video"), clip.email), thumbs: own };
}

/** The thumbnail's own framing, saved with it. Saved without any: the old one goes. */
export async function saveThumbFraming(clipId: number, shape: string, body: { frames?: unknown; upload?: unknown }): Promise<void> {
  const frames = body.frames == null ? null : framesOf(body.frames);
  await put(clipId, "thumb", shape, "", frames || body.upload === true ? { ...(frames ? { frames } : {}), ...(body.upload === true ? { upload: true } : {}) } : null);
}
/** Frames sent with a thumbnail that we can't read: say so, before anything is saved. */
export const badThumbFrames = (body: { frames?: unknown }): boolean => body.frames != null && !framesOf(body.frames);

export function registerClipFraming(app: Express, requireHostSession: RequestHandler, requireAgent: RequestHandler, deps: { showName: (rec: RecordingRow) => Promise<string> }): void {
  /** Their clip and its recording, or undefined: someone else's reads the same as none. */
  const mine = async (req: Request) => {
    const id = Number(req.params.id), me = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const clip = me && Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await storage.getClip(id) : undefined;
    const rec = clip && clip.email.trim().toLowerCase() === me ? await storage.getRecording(clip.recordingId) : undefined;
    return clip && rec ? { clip, rec } : undefined;
  };
  const GONE = "That clip isn't in your Library anymore.";
  const trouble = (what: string, e: unknown) => console.error(`[clip framing] ${what}:`, (e as Error).message);

  /** The file the clip is cut from, for a frame of it, and everything we know about its framing. */
  app.get("/api/host/clips/:id/source", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const m = await mine(req);
      if (!m) return res.status(404).json({ message: GONE });
      let clean: Partial<CleanResult> | null = null;
      try { clean = m.rec.clean ? JSON.parse(m.rec.clean) : null; } catch { clean = null; }
      const from = clean?.videoKey && cutFromClean(m.clip, m.rec.clean) ? clean.videoKey : m.rec.url;
      const url = !from ? "" : /^https?:\/\//i.test(from) ? from : await signedRecordingUrl(from, 7200).catch(() => "");
      if (!url) return res.status(409).json({ message: "The recording this clip came from couldn't be opened." });
      const [rows, views] = await Promise.all([rowsOf(m.clip.id), viewsOf([m.clip])]), seen = seenIn(rows), auto = byShape(rows, "auto");
      const thumbs: Record<string, unknown> = {};
      for (const r of rows) if (r.kind === "thumb") thumbs[r.shape] = read(r.value);
      res.json({
        url, start: m.clip.startSec, end: m.clip.endSec, length: m.rec.durationSec || null, width: seen?.width ?? null, height: seen?.height ?? null,
        people: seen?.people ?? null, cuts: seen ? seen.cuts : null, view: views.get(m.clip.id)?.view ?? null, views: views.get(m.clip.id)?.views ?? {},
        ...(seen?.people?.length === 3 || views.get(m.clip.id)?.pair ? { pair: views.get(m.clip.id)?.pair ?? null } : {}), why: whyIn(rows), three: await threeOn(m.clip.email), past: await pastOn(m.clip.email), out: await outOn(m.clip.email),
        auto: Object.keys(auto).length ? auto : null, framing: await drawnNow(byShape(rows, "video"), m.clip.email), thumbs,
      });
    } catch (e) { trouble("source", e); res.status(502).json({ message: "Couldn't open that clip's recording. Try again in a minute." }); }
  });

  /** { shape, view, frames, remake }. frames: null goes back to ours. remake: true makes that one shape's video again; no credits. */
  app.put("/api/host/clips/:id/framing", requireHostSession, async (req, res) => {
    try {
      const m = await mine(req);
      if (!m) return res.status(404).json({ message: GONE });
      const { shape, view, remake } = req.body ?? {}, c = m.clip;
      if (!isFramedShape(shape) || !(shape === "vertical" ? c.verticalUrl : c.squareUrl)) return res.status(400).json({ message: "This clip doesn't have that shape." });
      if (view !== "both" && view !== "speaker") return res.status(400).json({ message: "Pick both people or one person." });
      const frames = req.body.frames === null ? null : framesOf(req.body.frames, view === "both" ? 2 : 1);
      if (!frames && req.body.frames !== null) return res.status(400).json({ message: "That framing couldn't be read. Try again." });
      if (c.editStatus === "queued" || c.editStatus === "running") return res.status(409).json({ message: "That clip is already being updated." });
      const paused = await pausedFor(frames, c.email);
      if (paused) return res.status(409).json({ message: paused });
      const rows = await rowsOf(c.id);
      if (frames && seenIn(rows)?.cuts) return res.status(409).json({ message: "This clip switches between cameras, so one framing can't fit all of it." });
      if (remake === true) {
        // Their last change isn't in the video yet: remaking one shape would leave it in some shapes and not in others. Not when that change was this one.
        if (c.editStatus === "failed" && !rows.some((r) => r.kind === "redo" && r.shape === shape && read(r.value) === asked(c, c.editTitle, c.editSubtitle))) return res.status(409).json({ message: "Your last change to this clip didn't finish. Press Update clip first." });
        const now = (await viewsOf([c])).get(c.id)?.views[shape] ?? "speaker";
        if (now === "all") return res.status(409).json({ message: "This clip shows three people. Reload the page to change it." });
        if (now !== view) return res.status(409).json({ message: now === "both" ? "This clip shows both people right now." : "This clip shows one person right now." });
      }
      const before = byShape(rows, "video")[shape]?.[view as ClipView] ?? null;
      await put(c.id, "video", shape, view, frames);
      if (remake !== true) return res.json({ ok: true, remaking: false });
      const subtitle = c.subtitle || (await deps.showName(m.rec));
      const got = await db.update(clips).set({ editTitle: c.title, editSubtitle: subtitle, editStatus: "queued", editError: "", editShapes: `only:${shape}`, editAt: new Date().toISOString() })
        .where(and(eq(clips.id, c.id), eq(clips.editStatus, c.editStatus))).returning({ id: clips.id });
      if (!got.length) { await put(c.id, "video", shape, view, before); return res.status(409).json({ message: "That clip is already being updated." }); }
      await put(c.id, "redo", shape, "", asked(c, c.title, subtitle));
      res.json({ ok: true, remaking: true });
    } catch (e) { trouble("save", e); res.status(502).json({ message: "Couldn't save that. Try again in a minute." }); }
  });

  /** The title band as it is on the clip: 1080 by 220. */
  app.get("/api/host/clips/:id/band", requireHostSession, async (req, res) => {
    try {
      const m = await mine(req);
      if (!m) return res.status(404).json({ message: GONE });
      const png = await titleBand(m.clip.title, BAND_W, BAND_H, (m.clip.subtitle || (await deps.showName(m.rec))).toUpperCase());
      res.setHeader("Cache-Control", "private, no-cache");
      res.type("png").send(png);
    } catch (e) { trouble("band", e); res.status(502).json({ message: "Couldn't draw the title. Try again in a minute." }); }
  });

  registerClipWords(app, requireAgent);
  registerCameraViews(app, requireAgent);

  /** The worker, when it finds three people in a clip: may it show them? */
  app.get("/api/agent/clip-three", requireAgent, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { const id = Number(req.query.recordingId), rec = Number.isInteger(id) && id > 0 ? await storage.getRecording(id) : undefined; res.json({ on: await threeOn(rec?.email) }); } catch (e) { trouble("three switch", e); res.status(502).json({ message: "Couldn't read that." }); }
  });

  /** The worker, after making a clip: what it saw and how it framed it. { clipId } or { recordingId, startSec, endSec }, seen, auto. */
  app.post("/api/agent/clip-framing", requireAgent, async (req, res) => {
    const b = req.body ?? {}, seen = seenOf(b.seen);
    if (!seen && b.notThree !== true && b.notTwo !== true) return res.status(400).json({ message: "Nothing to keep." });
    const clip = Number.isInteger(b.clipId) ? await storage.getClip(b.clipId)
      : Number.isInteger(b.recordingId) ? clipAt(await storage.listClips(b.recordingId), b.startSec, b.endSec) : undefined;
    if (!clip) return res.status(404).json({ message: "No such clip." });
    // Three were asked for and the worker isn't sure there are three: the old video stays, and the page can say why. What they
    // asked for is dropped, so the clip is what it was and the next change isn't refused for the same thing.
    if (b.notThree === true) { 
      const was = (await rowsOf(clip.id)).find((r) => r.kind === "was"), layout = was ? read(was.value) : null;
      if (typeof layout === "string") await db.update(clips).set({ editLayout: layout }).where(eq(clips.id, clip.id));
      // Switched off, on a clip we know has three: who they picked is kept for when it's on again.
      if (b.off !== true || was) await put(clip.id, "who", "", "", null);
      await put(clip.id, "was", "", "", null);
      const message = b.off === true ? THREE_OFF : NOT_THREE;
      await put(clip.id, "why", "", "", message);
      return res.json({ ok: true, message }); }
    // The same for "Both people", when only one was found.
    if (b.notTwo === true) {
      const was = (await rowsOf(clip.id)).find((r) => r.kind === "was"), layout = was ? read(was.value) : null;
      if (typeof layout === "string") await db.update(clips).set({ editLayout: layout }).where(eq(clips.id, clip.id));
      await put(clip.id, "was", "", "", null);
      await put(clip.id, "why", "", "", NOT_TWO);
      return res.json({ ok: true, message: NOT_TWO }); }
    if (!seen) return;
    for (const kind of ["why", "was"] as const) await put(clip.id, kind, "", "", null);
    // Nobody found this time (a look failed): what we knew stays.
    const known = seen.people ? null : seenIn(await rowsOf(clip.id));
    await put(clip.id, "seen", "", "", known?.people && known.width === seen.width && known.height === seen.height ? { ...seen, people: known.people } : seen);
    for (const shape of ["vertical", "square"] as const) {
      const f = framesOf(b.auto?.[shape]);
      if (f) await put(clip.id, "auto", shape, keyFor(viewFor(f), seen.people?.length === 3 ? pairOf(b.pair) : null), f);
      // Three people: where each one's head is, whoever shows, so the page can start any choice from it. The clip maker looks only
      // for the heads that show; for anybody else it sends the middle of their picture, which never goes over a place we found before.
      const all = seen.people?.length === 3 ? framesOf(b.all?.[shape], 3) : null, before = all && f?.length !== 3 ? byShape(await rowsOf(clip.id), "auto")[shape]?.all : null;
      if (all && f?.length !== 3) await put(clip.id, "auto", shape, "all", before?.length === 3 ? all.map((x, i) => (pairOf(b.pair)?.includes(i) ? x : before[i])) : all);
    }
    res.json({ ok: true });
  });
}
