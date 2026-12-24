// The thumbnail we pick for a clip, on the server's side: the waiting list, what the worker needs to draw one, and saving it as our
// own pick (by "auto" in clip_pictures). The worker's half is agent/clipThumbs.ts. A host's own picture is never touched: theirs is
// another row, and shared/clipPicture.ts always shows theirs first. No credits, and the clip's video is never made again.
//   status: queued | running | done | none (nobody with their eyes open: the clip shows its video, as before) | theirs (they picked
//   every shape themselves) | failed
import crypto from "node:crypto";
import type { Express, RequestHandler } from "express";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { registerClipPeople } from "./clipPeople.js";
import { registerClipChecks } from "./clipChecks.js";
import { putRecordingObject, signedRecordingUrl } from "./recordingStorage.js";
import { postCoverUrl } from "./postCovers.js";
import { OUT_SWITCH, PAST_SWITCH, THREE_SWITCH, framingFacts, outState, pastState, threeState } from "./clipFraming.js";
import { VIEWS_SWITCH, viewsState } from "./cameraViews.js";
import { lookOf } from "./clipPictures.js";
import { flatPicture } from "./flatPicture.js";
import { clipAt } from "../shared/clipSeconds.js";
import { clipPictures, parseClipOptions, type CleanResult, type ClipRow, type RecordingRow } from "../shared/schema.js";
import { cutFromClean } from "../shared/clipSource.js";
import { PICTURE_SHAPES, partsOf, pictureFile, pictureMoments, type PictureShape, type PictureSplit } from "../shared/clipPicture.js";
import { keyFor, type Frames, type Part } from "../shared/clipFraming.js";
import { countFor, type ClipView, type Pair } from "../shared/clipView.js";

/** Set to "on" to pick for every clip that comes in or is edited. Anything else: only the clips an admin names. Pictures already made stay. */
const SWITCH = "clip-thumbs";
/** Set to "on" to let the worker measure faces (agent/faces.ts). Anything else: it never does, and nothing about a face is saved. Off until a lawyer has looked. */
const FACES = "clip-thumb-faces";
const TRIES = 3, STALE_MS = 10 * 60_000, MAX_JPG = 2_500_000;

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  return (ready ??= (async () => {
    await schemaIsReady();
    await db.execute(sql`CREATE TABLE IF NOT EXISTS clip_thumb_jobs (
      clip_id INTEGER PRIMARY KEY, status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, by_admin BOOLEAN NOT NULL DEFAULT false,
      not_before TEXT NOT NULL DEFAULT '', claim TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL)`);
    await db.execute(sql`ALTER TABLE clip_thumb_jobs ENABLE ROW LEVEL SECURITY`);
  })().catch((e) => { ready = null; throw e; }));
}
const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));
type Job = { clip_id: number; status: string; tries: number; by_admin?: boolean; claim: string; result: string; updated_at: string };

/** Ask again whatever its state: a remake always wants a fresh one. A new clip goes before the older ones an admin asked for. */
async function queue(clipId: number, byAdmin: boolean): Promise<void> {
  await ensure();
  const now = new Date().toISOString();
  await db.execute(sql`insert into clip_thumb_jobs (clip_id, status, by_admin, updated_at) values (${clipId}, 'queued', ${byAdmin}, ${now})
    on conflict (clip_id) do update set status = 'queued', tries = 0, by_admin = excluded.by_admin, not_before = '', claim = '', updated_at = excluded.updated_at`);
}

/** The next one waiting, if any. Never a clip that's being made again: its words are about to change, and it asks when it's done. */
async function claim(all: boolean): Promise<Job | null> {
  await ensure();
  const now = new Date(), stale = new Date(now.getTime() - STALE_MS).toISOString(), at = now.toISOString(), token = crypto.randomBytes(8).toString("hex");
  const got = rowsIn<Job>(await db.execute(sql`update clip_thumb_jobs set status = 'running', tries = tries + 1, claim = ${token}, updated_at = ${at}
    where clip_id = (select j.clip_id from clip_thumb_jobs j join clips c on c.id = j.clip_id
      where (${all} or j.by_admin) and ((j.status = 'queued' and j.not_before <= ${at}) or (j.status = 'running' and j.updated_at < ${stale})) and j.tries < ${TRIES} and c.edit_status not in ('queued', 'running')
      order by j.by_admin, j.updated_at limit 1 for update of j skip locked) returning clip_id, status, tries, by_admin, claim, result, updated_at`));
  return got[0] ?? null;
}
/** Only while it's still ours: asked for again meanwhile, that newer ask stands. */
async function settle(job: Pick<Job, "clip_id" | "claim">, status: string, result: Record<string, unknown>, notBefore = ""): Promise<void> {
  await db.execute(sql`update clip_thumb_jobs set status = ${status}, result = ${JSON.stringify(result)}, not_before = ${notBefore}, updated_at = ${new Date().toISOString()} where clip_id = ${job.clip_id} and claim = ${job.claim} and status = 'running'`);
}

const shapesOf = (c: ClipRow): PictureShape[] => PICTURE_SHAPES.filter((s) => pictureFile(c, s));
/** Every shape has a picture they chose, and it still shows the clip as it is: ours would never be seen. */
async function allTheirs(c: ClipRow): Promise<boolean> {
  const look = lookOf(c), rows = await db.select({ shape: clipPictures.shape, look: clipPictures.look }).from(clipPictures).where(and(eq(clipPictures.clipId, c.id), eq(clipPictures.by, "host")));
  return shapesOf(c).every((s) => rows.some((r) => r.shape === s && r.look === look));
}

type Work = {
  clipId: number; claim: string; look: string; url: string; startSec: number; endSec: number; shapes: PictureShape[]; title: string; subtitle: string;
  view: ClipView | null; /** Which two of three people. */ pair?: Pair; /** Only when the shapes don't show the same people: what each one shows. */ views?: { vertical?: ClipView; square?: ClipView }; whole: boolean; people: Part[] | null; cuts: boolean | null;
  auto: { vertical?: Frames; square?: Frames }; set: { vertical?: Frames; square?: Frames };
  redo?: { shape: PictureShape; at: number[]; frames: Frames | null; key: string }[];
  faces?: true;
};
/** Until then an upload of their own wasn't marked as one, so an unmarked thumbnail from before is never drawn again. */
const MARKED_SINCE = "2026-12-24T00:00:00.000Z";
/**
 * Their own thumbnails, when the clip was made again under them: a picture they uploaded stays as it is, and one from a moment
 * that's still in the clip is drawn again with the new words. Trimmed off, or not sure: as before, ours shows and the page says so.
 */
async function theirsAgain(c: ClipRow, view: (shape: PictureShape) => ClipView | null, thumbs: Record<string, { frames: Frames | null; upload: boolean }>): Promise<{ redo: NonNullable<Work["redo"]>; shown: PictureShape[] }> {
  const look = lookOf(c), long = c.endSec - c.startSec, redo: NonNullable<Work["redo"]> = [], shown: PictureShape[] = [];
  for (const r of await db.select().from(clipPictures).where(and(eq(clipPictures.clipId, c.id), eq(clipPictures.by, "host")))) {
    const shape = PICTURE_SHAPES.find((s) => s === r.shape), t = thumbs[r.shape];
    if (!shape || !pictureFile(c, shape)) continue;
    if (r.look === look) { shown.push(shape); continue; }
    if (t?.upload) {
      const kept = await db.update(clipPictures).set({ look, startSec: c.startSec, at: "[0]" }).where(and(eq(clipPictures.id, r.id), eq(clipPictures.key, r.key))).returning({ id: clipPictures.id });
      if (kept.length) shown.push(shape);
      continue;
    }
    if (!t && r.updatedAt < MARKED_SINCE) continue;
    let was: number[] = [];
    try { was = JSON.parse(r.at); } catch { /* nothing to go by */ }
    const at = was.map((s) => Math.round((s + r.startSec - c.startSec) * 100) / 100);
    // More than one moment is one for each person: on a clip that shows another number of them now, there's no saying whose.
    if (!at.length || at.some((s) => !(s >= 0 && s < long)) || (at.length > 1 && at.length !== countFor(view(shape)) && shape !== "wide")) continue;
    redo.push({ shape, at, frames: t?.frames ?? null, key: r.key });
  }
  return { redo, shown };
}
/** What the worker draws from, or why there's nothing to draw. */
async function workFor(job: Job, showName: (rec: RecordingRow) => Promise<string>): Promise<Work | string | null> {
  const c = await storage.getClip(job.clip_id), rec = c && (await storage.getRecording(c.recordingId));
  if (!c || !rec) return "The clip or its recording is gone.";
  const shapes = shapesOf(c);
  if (!shapes.length) return "The clip has no video yet.";
  let clean: Partial<CleanResult> | null = null;
  try { clean = rec.clean ? JSON.parse(rec.clean) : null; } catch { clean = null; }
  // As each shape's own video shows it. One vertical with one person and a square with both (clip 614, 24 Dec 2026) get
  // thumbnails to match.
  const f = await framingFacts(c), kinds = Object.values(f.views), mixed = new Set(kinds).size > 1, view = mixed ? (kinds.includes("all") ? "all" : "both") : f.view;
  const shown = (s: PictureShape) => (s === "wide" ? view : f.views[s] ?? f.view);
  // Only after a remake: an admin's run over older clips changes nothing of theirs.
  const again = job.by_admin ? null : await theirsAgain(c, shown, f.thumbs), theirs = again ? [...again.shown, ...again.redo.map((r) => r.shape)] : [];
  // Every shape has one of theirs: ours would never be seen, so nothing is asked of Claude.
  const need = shapes.every((s) => theirs.includes(s)) ? [] : shapes;
  if (!need.length && !again?.redo.length) return null;
  const from = clean?.videoKey && cutFromClean(c, rec.clean) ? clean.videoKey : rec.url;
  const url = !from ? "" : /^https?:\/\//i.test(from) ? from : await signedRecordingUrl(from, 3600);
  if (!url) return "The recording couldn't be opened.";
  const one = (b: typeof f.auto) => { const vertical = b.vertical?.[keyFor(shown("vertical") ?? "speaker", f.pair)], square = b.square?.[keyFor(shown("square") ?? "speaker", f.pair)]; return { ...(vertical ? { vertical } : {}), ...(square ? { square } : {}) }; };
  const auto = one(f.auto), layout = c.editLayout || parseClipOptions(rec.clipOptions).layout || "";
  // The video shows the whole picture: "side by side" was chosen, or the scene changes in a studio clip of two people.
  const whole = layout === "side" || (f.cuts === true && view === "both" && !auto.vertical && !auto.square);
  return { clipId: c.id, claim: job.claim, look: lookOf(c), url, startSec: c.startSec, endSec: c.endSec, shapes: need, title: c.title, subtitle: c.subtitle || (await showName(rec)), view, ...(f.pair ? { pair: f.pair } : {}), ...(mixed ? { views: f.views } : {}), whole, people: f.people, cuts: f.cuts, auto, set: one(f.set), ...(again?.redo.length ? { redo: again.redo } : {}) };
}

export function registerClipThumbs(app: Express, requireAgent: RequestHandler, requireAdmin: RequestHandler, deps: { showName: (rec: RecordingRow) => Promise<string> }): void {
  registerClipPeople(app, requireAdmin);
  registerClipChecks(app, requireAgent, requireAdmin, deps);
  const trouble = (what: string, e: unknown) => console.error(`[clip thumbs] ${what}:`, String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200));
  const isOn = async () => ((await storage.getSetting(SWITCH).catch(() => null)) ?? "").trim() === "on";
  const facesOn = async () => ((await storage.getSetting(FACES).catch(() => null)) ?? "").trim() === "on";
  const idOf = (v: unknown) => { const id = Number(v); return Number.isInteger(id) && id > 0 && id < 2 ** 31 ? id : 0; };
  const isJpg = (b: Buffer) => b.length >= 1000 && b.length <= MAX_JPG && b[0] === 0xff && b[1] === 0xd8;
  const keyFor = (id: number, shape: string) => `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-clip-${id}-${shape}.jpg`;
  const num = (v: unknown, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, hi) : 0);

  /** The worker, when a clip is in or was made again. { clipId } or { recordingId, startSec, endSec }. */
  app.post("/api/agent/clip-thumbs/ask", requireAgent, async (req, res) => {
    try {
      const b = req.body ?? {}, rid = idOf(b.recordingId);
      const c = idOf(b.clipId) ? await storage.getClip(idOf(b.clipId)) : rid ? clipAt(await storage.listClips(rid), b.startSec, b.endSec) : undefined;
      if (!c) return res.status(404).json({ message: "No such clip." });
      if (!(await isOn())) return res.json({ ok: true, queued: false });
      await queue(c.id, false);
      res.json({ ok: true, queued: true });
    } catch (e) { trouble("ask", e); res.status(502).json({ message: "Couldn't queue that thumbnail." }); }
  });

  app.post("/api/agent/clip-thumbs/claim", requireAgent, async (_req, res) => {
    try {
      const all = await isOn();
      for (let i = 0; i < 10; i++) {
        const j = await claim(all);
        if (!j) break;
        const w = await workFor(j, deps.showName).catch((e) => { trouble(`clip ${j.clip_id}`, e); return "Couldn't read what the thumbnail needs."; });
        if (w && typeof w !== "string") return res.json({ job: (await facesOn()) ? { ...w, faces: true } : w });
        await settle(j, w === null ? "theirs" : "failed", w === null ? {} : { error: w });
      }
      res.json({ job: null });
    } catch (e) { trouble("claim", e); res.status(502).json({ message: "Couldn't read the waiting list." }); }
  });

  /** { claim, look, ms, costUsd, asks, note, pictures: [{ shape, at, top, split, jpg }] }: about 1 MB for three. */
  app.post("/api/agent/clip-thumbs/:id/done", requireAgent, async (req, res) => {
    const id = idOf(req.params.id), b = req.body ?? {}, job = { clip_id: id, claim: String(b.claim ?? "") };
    try {
      await ensure();
      const c = id ? await storage.getClip(id) : undefined;
      if (!c) return res.status(404).json({ message: "No such clip." });
      const did = { ms: num(b.ms, 1e7), costUsd: num(b.costUsd, 100), asks: num(b.asks, 100), note: String(b.note ?? "").slice(0, 400) };
      // Changed while we drew: this one has the old words on it. The remake asks for its own.
      if (b.look !== lookOf(c)) { await settle(job, "done", { ...did, stale: true }); return res.json({ ok: true, saved: 0 }); }
      let saved = 0;
      for (const p of Array.isArray(b.pictures) ? b.pictures.slice(0, 3) : []) {
        const shape = PICTURE_SHAPES.find((s) => s === p?.shape), at = pictureMoments(p?.at, c), jpg = Buffer.from(String(p?.jpg ?? ""), "base64");
        if (!shape || !pictureFile(c, shape) || !at || !isJpg(jpg)) continue;
        const s = p.split as PictureSplit, split: PictureSplit = s && (s.axis === "x" || s.axis === "y") && s.at > 0 && s.at < 1 ? { axis: s.axis, at: s.at } : null, parts = partsOf(p);
        const key = keyFor(c.id, shape);
        await putRecordingObject(key, jpg, "image/jpeg");
        const row = { key, at: JSON.stringify(at), startSec: c.startSec, look: b.look as string, top: num(p.top, 0.9), split: JSON.stringify(parts ? { parts } : split), updatedAt: new Date().toISOString() };
        await db.insert(clipPictures).values({ clipId: c.id, shape, by: "auto", ...row }).onConflictDoUpdate({ target: [clipPictures.clipId, clipPictures.shape, clipPictures.by], set: row });
        saved++;
      }
      // Theirs, drawn again with the new words: only over the very one it was drawn from. They may have picked another meanwhile.
      let redone = 0;
      for (const p of Array.isArray(b.redone) ? b.redone.slice(0, 3) : []) {
        const shape = PICTURE_SHAPES.find((s) => s === p?.shape), at = pictureMoments(p?.at, c), jpg = Buffer.from(String(p?.jpg ?? ""), "base64");
        if (!shape || !pictureFile(c, shape) || !at || typeof p.key !== "string" || !p.key || !isJpg(jpg)) continue;
        const key = keyFor(c.id, shape);
        await putRecordingObject(key, jpg, "image/jpeg");
        redone += (await db.update(clipPictures).set({ key, at: JSON.stringify(at), startSec: c.startSec, look: b.look as string, updatedAt: new Date().toISOString() })
          .where(and(eq(clipPictures.clipId, c.id), eq(clipPictures.shape, shape), eq(clipPictures.by, "host"), eq(clipPictures.key, p.key))).returning({ id: clipPictures.id })).length;
      }
      await settle(job, saved || redone ? "done" : "failed", { ...did, saved, ...(redone ? { redone } : {}) });
      res.json({ ok: true, saved, redone });
    } catch (e) { trouble(`save ${id}`, e); res.status(502).json({ message: "Couldn't save that thumbnail." }); }
  });

  /** final: we looked, and there was nothing to use. Otherwise it's tried again in a few minutes, three times in all. */
  app.post("/api/agent/clip-thumbs/:id/failed", requireAgent, async (req, res) => {
    const id = idOf(req.params.id), b = req.body ?? {};
    try {
      await ensure();
      const j = rowsIn<Job>(await db.execute(sql`select clip_id, status, tries, claim, result, updated_at from clip_thumb_jobs where clip_id = ${id} and claim = ${String(b.claim ?? "")}`))[0];
      if (!j) return res.json({ ok: true });
      const did = { error: String(b.error ?? "").slice(0, 300), ms: num(b.ms, 1e7), costUsd: num(b.costUsd, 100), asks: num(b.asks, 100) };
      const again = b.final !== true && j.tries < TRIES;
      await settle(j, again ? "queued" : b.final === true ? "none" : "failed", did, again ? new Date(Date.now() + j.tries * 3 * 60_000).toISOString() : "");
      res.json({ ok: true, again });
    } catch (e) { trouble(`failed ${id}`, e); res.status(502).json({ message: "Couldn't keep that." }); }
  });

  /** Older clips: { clipIds: [...] }, up to 60. Thumbnails only. { clipIds, remove: true } takes our picks off again (never theirs). { on: true }
   *  picks for every clip that comes in or is edited from then on; { on: false } stops that. The clips named here are done either way. { faces: true | false }: whether faces may be measured.
   *  { three: true | false | [account numbers] }: whether clips may show three people, or only those accounts' (server/clipFraming.ts); the videos too, not only thumbnails.
   *  { past: the same }: whether a picture may be moved past its own edge, with the rest filled. { out: the same }: whether an upright phone's picture may be zoomed out past its sides. */
  app.post("/api/admin/clip-thumbs", requireAdmin, async (req, res) => {
    if (typeof req.body?.on === "boolean") {
      try { await storage.setSetting(SWITCH, req.body.on ? "on" : "off"); return res.json({ on: await isOn() }); }
      catch (e) { trouble("switch", e); return res.status(502).json({ message: "Couldn't change that." }); }
    }
    if (typeof req.body?.faces === "boolean") {
      try { await storage.setSetting(FACES, req.body.faces ? "on" : "off"); return res.json({ faces: await facesOn() }); }
      catch (e) { trouble("switch", e); return res.status(502).json({ message: "Couldn't change that." }); }
    }
    for (const [k, key, state] of [["three", THREE_SWITCH, threeState], ["past", PAST_SWITCH, pastState], ["out", OUT_SWITCH, outState], ["views", VIEWS_SWITCH, viewsState]] as const) {
      const v = req.body?.[k];
      if (v === undefined) continue;
      if (typeof v !== "boolean" && !(Array.isArray(v) && v.length > 0 && v.length <= 50 && v.every((n) => Number.isInteger(n) && n > 0))) return res.status(400).json({ message: `Send ${k}: true, false, or a list of account numbers.` });
      try { await storage.setSetting(key, Array.isArray(v) ? v.join(",") : v ? "on" : "off"); return res.json({ [k]: await state() }); }
      catch (e) { trouble("switch", e); return res.status(502).json({ message: "Couldn't change that." }); }
    }
    const ids: number[] = Array.from(new Set((Array.isArray(req.body?.clipIds) ? req.body.clipIds : []).map(idOf))).filter(Boolean) as number[];
    if (!ids.length || ids.length > 60) return res.status(400).json({ message: "Send clipIds: 1 to 60 clip numbers." });
    try {
      await ensure();
      const out: { clipId: number; title?: string; result: string }[] = [];
      for (const id of ids) {
        const c = await storage.getClip(id);
        if (!c) { out.push({ clipId: id, result: "no such clip" }); continue; }
        if (req.body.remove === true) {
          await db.execute(sql`delete from clip_thumb_jobs where clip_id = ${id}`);
          const gone = await db.delete(clipPictures).where(and(eq(clipPictures.clipId, id), eq(clipPictures.by, "auto"))).returning({ id: clipPictures.id });
          out.push({ clipId: id, title: c.title, result: `removed ${gone.length}` });
        } else if (!shapesOf(c).length) out.push({ clipId: id, title: c.title, result: "no video yet" });
        else if (await allTheirs(c)) out.push({ clipId: id, title: c.title, result: "has their own thumbnails" });
        else { await queue(id, true); out.push({ clipId: id, title: c.title, result: "queued" }); }
      }
      res.json({ on: await isOn(), clips: out });
    } catch (e) { trouble("admin", e); res.status(502).json({ message: "Couldn't queue those." }); }
  });

  /**
   * Podcasters' own thumbnails that are one flat color under the title (see flatPicture.ts). Reads only: nothing is changed, and no
   * name, title or picture is sent. 120 at a time: more: true means ask again with ?after=next. shown: it's on the clip now, not
   * replaced by ours after an edit. moment: a moment that's still in the clip is kept with it, so it can be drawn again.
   */
  app.get("/api/admin/clip-thumbs/flat", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      await ensure();
      const rows = await db.select().from(clipPictures).where(and(eq(clipPictures.by, "host"), gt(clipPictures.id, idOf(req.query.after)))).orderBy(clipPictures.id).limit(120);
      const flat: { clipId: number; shape: string; savedAt: string; flat: "all" | "half"; shown: boolean; moment: boolean }[] = [], unread: { clipId: number; shape: string }[] = [];
      let next = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        for (let r = rows[next++]; r; r = rows[next++]) {
          const shape = PICTURE_SHAPES.find((s) => s === r.shape);
          try {
            if (!shape) continue;
            let at: number[] = [];
            try { at = JSON.parse(r.at); } catch { /* no moment */ }
            const got = await fetch(await signedRecordingUrl(r.key, 300), { signal: AbortSignal.timeout(10_000) });
            if (!got.ok) throw new Error(String(got.status));
            const how = await flatPicture(Buffer.from(await got.arrayBuffer()), shape, at.length === 2);
            if (!how) continue;
            const c = await storage.getClip(r.clipId);
            if (!c) continue;
            const now = at.map((t) => t + r.startSec - c.startSec), upload = (await framingFacts(c)).thumbs[shape]?.upload === true;
            flat.push({ clipId: r.clipId, shape, savedAt: r.updatedAt, flat: how, shown: r.look === lookOf(c), moment: !upload && now.length > 0 && now.every((t) => t >= 0 && t < c.endSec - c.startSec) });
          } catch { unread.push({ clipId: r.clipId, shape: r.shape }); }
        }
      }));
      flat.sort((a, b) => a.clipId - b.clipId || a.shape.localeCompare(b.shape));
      res.json({ checked: rows.length - unread.length, flat, unread, more: rows.length === 120, next: rows[rows.length - 1]?.id ?? null });
    } catch (e) { trouble("flat list", e); res.status(502).json({ message: "Couldn't read those." }); }
  });

  /** ?ids=1,2,3, or the 40 latest: how each went, what it cost, and our picture of each shape. */
  app.get("/api/admin/clip-thumbs", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      await ensure();
      const ids = String(req.query.ids ?? "").split(",").map(idOf).filter(Boolean).slice(0, 60);
      const jobs = rowsIn<Job>(await db.execute(ids.length ? sql`select * from clip_thumb_jobs where clip_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) order by clip_id` : sql`select * from clip_thumb_jobs order by updated_at desc limit 40`));
      const pics = jobs.length ? await db.select().from(clipPictures).where(and(inArray(clipPictures.clipId, jobs.map((j) => Number(j.clip_id))), eq(clipPictures.by, "auto"))) : [];
      const clipsOut = await Promise.all(jobs.map(async (j) => {
        const pictures: Partial<Record<string, string>> = {};
        for (const p of pics) if (p.clipId === Number(j.clip_id)) pictures[p.shape] = await postCoverUrl(p.key);
        let result: Record<string, unknown> = {};
        try { result = JSON.parse(j.result); } catch { /* shown empty */ }
        return { clipId: Number(j.clip_id), status: j.status, tries: j.tries, updatedAt: j.updated_at, ...result, pictures };
      }));
      res.json({ on: await isOn(), faces: await facesOn(), three: await threeState(), past: await pastState(), out: await outState(), views: await viewsState(), clips: clipsOut });
    } catch (e) { trouble("admin list", e); res.status(502).json({ message: "Couldn't read those." }); }
  });
}
