// The finished-clip check, on the server's side (Andrew's yes, 24 Dec 2026): which clips are looked at, what was found, and putting a
// better video in. The looking is the worker's (agent/clipCheck.ts). Two switches, both off until somebody turns them on:
//   clip-check-watch  the clips of these accounts are looked at, and the fix is tried, but nothing is ever put in
//   clip-check-fix    the better video is put in as well: only on a clip its podcaster hasn't touched
// "on", or account numbers ("13"). An admin can also name clips: looked at as they are, or tried out. Those are never changed.
// No credits. No picture is kept, only counts, the seconds, the time it took and the cost. The video that was there stays in storage,
// so it can be put back: { undo }.
import crypto from "node:crypto";
import type { Express, RequestHandler } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { fixedFor, framingFacts, framingForWorker, onFor, rowsOf, saveFixed, stateOf } from "./clipFraming.js";
import { getLayoutDefault } from "./layoutDefault.js";
import { fixesForRecording } from "./spellings.js";
import { lookOf } from "./clipPictures.js";
import { clipAt } from "../shared/clipSeconds.js";
import { cutFromClean } from "../shared/clipSource.js";
import { countFor } from "../shared/clipView.js";
import { clipPictures, clips, parseClipOptions, type CleanResult, type ClipRow, type RecordingRow } from "../shared/schema.js";
import { PICTURE_SHAPES, pictureFile, type PictureShape } from "../shared/clipPicture.js";

const WATCH = "clip-check-watch", FIX = "clip-check-fix", TRIES = 2, STALE_MS = 15 * 60_000;
let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  return (ready ??= (async () => {
    await schemaIsReady();
    await db.execute(sql`CREATE TABLE IF NOT EXISTS clip_checks (
      id SERIAL PRIMARY KEY, clip_id INTEGER NOT NULL, kind TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'watch', status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0,
      claim TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '{}', marks TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS clip_checks_clip ON clip_checks (clip_id)`);
    await db.execute(sql`ALTER TABLE clip_checks ENABLE ROW LEVEL SECURITY`);
  })().catch((e) => { ready = null; throw e; }));
}
const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));
type Row = { id: number; clip_id: number; kind: "made" | "look" | "try"; mode: "watch" | "fix"; status: string; tries: number; claim: string; result: string; marks: string; updated_at: string };
const read = <T,>(s: string, or: T): T => { try { return (JSON.parse(s) as T) ?? or; } catch { return or; } };
const token = () => crypto.randomBytes(8).toString("hex");

/** Their own work on it, of any kind: then it's theirs, and we never put another video in. */
async function untouched(c: ClipRow): Promise<boolean> {
  if (c.editStatus || c.editAt || c.captionStyle || c.editLayout) return false;
  if ((await rowsOf(c.id)).some((r) => r.kind === "video" || r.kind === "thumb" || r.kind === "who" || r.kind === "was")) return false;
  return !(await db.select({ id: clipPictures.id }).from(clipPictures).where(and(eq(clipPictures.clipId, c.id), eq(clipPictures.by, "host"))).limit(1)).length;
}
const COLUMN = { vertical: clips.verticalUrl, square: clips.squareUrl, wide: clips.url } as const, FIELD = { vertical: "verticalUrl", square: "squareUrl", wide: "url" } as const;
/** In place of the very video we looked at, and only while nobody has asked for a change. */
async function swap(c: ClipRow, shape: PictureShape, from: string, to: string): Promise<boolean> {
  return (await db.update(clips).set({ [FIELD[shape]]: to }).where(and(eq(clips.id, c.id), eq(COLUMN[shape], from), eq(clips.editStatus, ""), eq(clips.editAt, ""))).returning({ id: clips.id })).length > 0;
}
/** A file of ours, put up by the worker the same way as the one it replaces. */
const beside = (was: string, now: unknown): now is string => typeof now === "string" && now.length < 600 && now.endsWith(".mp4") && now !== was && now.slice(0, now.lastIndexOf("/")) === was.slice(0, was.lastIndexOf("/"));

export type Score = { head: number; words: number; small: number; bars: boolean; person: boolean; at: number[]; seen: number };
type Scores = Partial<Record<PictureShape, Score>>;
type Result = { ms?: number; costUsd?: number; asks?: number; before?: Scores; after?: Scores; better?: PictureShape[]; put?: PictureShape[]; was?: Partial<Record<PictureShape, string>>; now?: Partial<Record<PictureShape, string>>; note?: string; steps?: string; error?: string; changed?: boolean };
type Marks = { wrong?: PictureShape[]; missed?: PictureShape[] };
const num = (v: unknown, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, hi) : 0);
const shapesIn = (v: unknown): PictureShape[] => (Array.isArray(v) ? PICTURE_SHAPES.filter((s) => v.includes(s)) : []);
export function scoresOf(v: unknown): Scores {
  const out: Scores = {};
  for (const s of PICTURE_SHAPES) {
    const x = (v as Record<string, Record<string, unknown>> | null | undefined)?.[s];
    if (x && typeof x === "object") out[s] = { head: num(x.head, 99), words: num(x.words, 99), small: num(x.small, 99), bars: x.bars === true, person: x.person === true, at: (Array.isArray(x.at) ? x.at : []).slice(0, 12).map((t) => num(t, 1e5)), seen: num(x.seen, 99) };
  }
  return out;
}

/**
 * PM's scorecard: one line for each problem, before and after, counted in shapes (one square with a cut head is one). after: with the
 * better video, put in or not. wrong: we said something was wrong and it wasn't; missed: something was and we didn't say. Both are marked by hand.
 */
export function cardOf(rows: { clip: number; result: Result; marks: Marks }[]) {
  const zero = () => ({ headCut: 0, wordsOnFace: 0, emptyBars: 0, wrongPerson: 0, smallLean: 0 }), before = zero(), after = zero();
  const count = (to: ReturnType<typeof zero>, s: Score) => { if (s.head) to.headCut++; if (s.words) to.wordsOnFace++; if (s.bars) to.emptyBars++; if (s.person) to.wrongPerson++; if (s.small && !s.head) to.smallLean++; };
  let shapes = 0, tried = 0, better = 0, wrong = 0, missed = 0, ms = 0, usd = 0, flagged = 0, slowest = 0;
  for (const { result: r, marks } of rows) {
    for (const s of PICTURE_SHAPES) {
      const b = r.before?.[s];
      if (!b) continue;
      shapes++; count(before, b); if (b.head || b.words || b.bars) flagged++;
      if (r.after?.[s]) tried++;
      const good = r.better?.includes(s) && r.after?.[s]; if (good) better++;
      count(after, good || b);
    }
    wrong += marks.wrong?.length ?? 0; missed += marks.missed?.length ?? 0; ms += r.ms ?? 0; usd += r.costUsd ?? 0; slowest = Math.max(slowest, r.ms ?? 0);
  }
  const n = rows.length || 1;
  return { clips: rows.length, shapes, before, after, shapesFlagged: flagged, triedAgain: tried, madeBetter: better, wrongAlarms: wrong, missed, secondsPerClip: Math.round(ms / n / 100) / 10, slowestSeconds: Math.round(slowest / 100) / 10, centsPerClip: Math.round((usd / n) * 10_000) / 100 };
}

const trouble = (what: string, e: unknown) => console.error(`[clip check] ${what}:`, String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200));
const idOf = (v: unknown) => { const id = Number(v); return Number.isInteger(id) && id > 0 && id < 2 ** 31 ? id : 0; };
const shapesOf = (c: ClipRow) => PICTURE_SHAPES.filter((s) => pictureFile(c, s));

/** What the worker needs for a clip an admin named, or why it can't be done. */
async function workFor(row: Row, showName: (rec: RecordingRow) => Promise<string>): Promise<Record<string, unknown> | string> {
  const c = await storage.getClip(row.clip_id), rec = c && (await storage.getRecording(c.recordingId));
  if (!c || !rec) return "The clip or its recording is gone.";
  const shapes = shapesOf(c), started = { clipId: c.id, claim: row.claim, look: lookOf(c) };
  if (!shapes.length) return "The clip has no video yet.";
  const open = async (v: string) => (/^https?:\/\//i.test(v) ? v : (await signedRecordingUrl(v, 3600)) ?? "");
  if (row.kind === "look") {
    const f = await framingFacts(c), files: Record<string, string> = {}, people: Record<string, number> = {};
    for (const s of shapes) { files[s] = await open(pictureFile(c, s)); people[s] = s === "wide" ? 1 : countFor(f.views[s] ?? f.view); }
    return { look: { ...started, len: Math.max(1, c.endSec - c.startSec), files, people } };
  }
  // Made again from the recording, the way "Update clip" makes it, but nothing of it is kept.
  const clean = read<Partial<CleanResult> | null>(rec.clean || "null", null), from = clean?.videoKey && cutFromClean(c, rec.clean) ? clean.videoKey : rec.url, downloadUrl = from ? await open(from) : "";
  if (!downloadUrl) return "The recording couldn't be opened.";
  const options = parseClipOptions(rec.clipOptions), layout = c.editLayout || options.layout, style = read<Record<string, unknown> | null>(c.captionStyle || "null", null), framing = await framingForWorker(c);
  return { started, job: { recordingId: rec.id, title: rec.title, durationSec: rec.durationSec, downloadUrl, show: await showName(rec), host: "", transcript: [], fixes: await fixesForRecording(rec), layoutDefault: await getLayoutDefault(rec.email),
    options: { formats: shapes, captions: "animated", ...(layout ? { layout } : {}) },
    clipEdit: { clipId: c.id, title: c.title, subtitle: c.subtitle || (await showName(rec)), startSec: c.startSec, endSec: c.endSec, shapes, ...(style ? { style } : {}), ...(framing ? { framing } : {}) } } };
}

export function registerClipChecks(app: Express, requireAgent: RequestHandler, requireAdmin: RequestHandler, deps: { showName: (rec: RecordingRow) => Promise<string> }): void {
  /** The worker, when a clip is in. { clipId } or { recordingId, startSec, endSec }; edited: the podcaster just changed it. */
  app.post("/api/agent/clip-checks/start", requireAgent, async (req, res) => {
    try {
      const b = req.body ?? {}, rid = idOf(b.recordingId), c = idOf(b.clipId) ? await storage.getClip(idOf(b.clipId)) : rid ? clipAt(await storage.listClips(rid), b.startSec, b.endSec) : undefined;
      if (!c) return res.status(404).json({ message: "No such clip." });
      const fix = await onFor(FIX, c.email), watch = fix || (await onFor(WATCH, c.email));
      if (!watch) return res.json({ mode: "off" });
      const mode = fix && b.edited !== true && (await untouched(c)) ? "fix" : "watch", claim = token(), now = new Date().toISOString();
      await ensure();
      await db.execute(sql`insert into clip_checks (clip_id, kind, mode, status, tries, claim, created_at, updated_at) values (${c.id}, 'made', ${mode}, 'running', 1, ${claim}, ${now}, ${now})`);
      res.json({ mode, clipId: c.id, claim, look: lookOf(c) });
    } catch (e) { trouble("start", e); res.status(502).json({ message: "Couldn't start that." }); }
  });

  /** The next clip an admin named: { look } its files, or { job, started } to try it out. {} when there's none. */
  app.post("/api/agent/clip-checks/claim", requireAgent, async (_req, res) => {
    try {
      await ensure();
      for (let i = 0; i < 10; i++) {
        const now = new Date(), stale = new Date(now.getTime() - STALE_MS).toISOString(), claim = token();
        const row = rowsIn<Row>(await db.execute(sql`update clip_checks set status = 'running', tries = tries + 1, claim = ${claim}, updated_at = ${now.toISOString()}
          where id = (select id from clip_checks where kind in ('look', 'try') and (status = 'queued' or (status = 'running' and updated_at < ${stale})) and tries < ${TRIES} order by id limit 1 for update skip locked) returning *`))[0];
        if (!row) break;
        const w = await workFor(row, deps.showName).catch((e) => { trouble(`clip ${row.clip_id}`, e); return "Couldn't read what the check needs."; });
        if (typeof w !== "string") return res.json(w);
        await db.execute(sql`update clip_checks set status = 'failed', result = ${JSON.stringify({ error: w })}, updated_at = ${new Date().toISOString()} where id = ${row.id} and claim = ${claim}`);
      }
      res.json({});
    } catch (e) { trouble("claim", e); res.status(502).json({ message: "Couldn't read the waiting list." }); }
  });

  /** Before the worker makes a clip again: what we put right on it, by shape (saveFixed). */
  app.get("/api/agent/clip-checks/:id/kept", requireAgent, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try { const id = idOf(req.params.id), c = id ? await storage.getClip(id) : undefined; res.json({ kept: c ? await fixedFor(c) : {} }); } catch (e) { trouble("kept", e); res.status(502).json({ message: "Couldn't read that." }); }
  });

  /** { claim, look, ms, costUsd, asks, before, after, better, note, urls, kept }: urls and kept only while fixing. */
  app.post("/api/agent/clip-checks/:id/done", requireAgent, async (req, res) => {
    const id = idOf(req.params.id), b = req.body ?? {};
    try {
      await ensure();
      const row = rowsIn<Row>(await db.execute(sql`select * from clip_checks where clip_id = ${id} and claim = ${String(b.claim ?? "")} and status = 'running'`))[0], c = id ? await storage.getClip(id) : undefined;
      if (!row || !c) return res.status(404).json({ message: "No such check." });
      const r: Result = { ms: num(b.ms, 1e7), costUsd: num(b.costUsd, 100), asks: num(b.asks, 100), before: scoresOf(b.before), after: scoresOf(b.after), better: shapesIn(b.better), put: [], note: String(b.note ?? "").slice(0, 600), steps: String(b.steps ?? "").slice(0, 700), ...(b.error ? { error: String(b.error).slice(0, 200) } : {}) };
      const same = b.look === lookOf(c);
      if (!same) r.changed = true;
      if (row.mode === "fix" && same && r.better!.length && (await onFor(FIX, c.email)) && (await untouched(c))) {
        r.was = {}; r.now = {};
        for (const s of r.better!) {
          const was = c[FIELD[s]], now = b.urls?.[s];
          if (was && beside(was, now) && (await swap(c, s, was, now))) {
            r.put!.push(s); r.was[s] = was; r.now[s] = now;
            // Remembered for their next change. Can't be: the better video is in all the same.
            if (b.kept?.[s]) await saveFixed(c, s, b.kept[s]).catch((e) => trouble(`remember ${id}`, e));
          }
        }
      }
      await db.execute(sql`update clip_checks set status = ${Object.keys(r.before!).length ? "done" : "failed"}, result = ${JSON.stringify(r)}, updated_at = ${new Date().toISOString()} where id = ${row.id} and claim = ${row.claim}`);
      res.json({ ok: true, put: r.put });
    } catch (e) { trouble(`save ${id}`, e); res.status(502).json({ message: "Couldn't keep that check." }); }
  });

  app.post("/api/agent/clip-checks/:id/failed", requireAgent, async (req, res) => {
    const id = idOf(req.params.id), b = req.body ?? {};
    try {
      await ensure();
      await db.execute(sql`update clip_checks set status = 'failed', result = ${JSON.stringify({ error: String(b.error ?? "").slice(0, 300), costUsd: num(b.costUsd, 100), asks: num(b.asks, 100), steps: String(b.steps ?? "").slice(0, 700) })}, updated_at = ${new Date().toISOString()} where clip_id = ${id} and claim = ${String(b.claim ?? "")} and status = 'running'`);
      res.json({ ok: true });
    } catch (e) { trouble(`failed ${id}`, e); res.status(502).json({ message: "Couldn't keep that." }); }
  });

  /**
   * { watch: true | false | [account numbers] }, { fix: the same }: the two switches.
   * { clipIds: [...] }, up to 40: look at these as they are. With tryOut: true, make each one again and try the fix too; nothing is kept.
   * { mark: clip id, wrong: [shapes], missed: [shapes] }: after a person has looked, for the scorecard.
   * { undo: clip id }: the video that was there before we put ours in, and we forget the fix. Updated since: only forgets it, so the next
   * update makes the clip without it.
   */
  app.post("/api/admin/clip-checks", requireAdmin, async (req, res) => {
    const b = req.body ?? {};
    try {
      for (const [k, key] of [["watch", WATCH], ["fix", FIX]] as const) {
        const v = b[k];
        if (v === undefined) continue;
        if (typeof v !== "boolean" && !(Array.isArray(v) && v.length > 0 && v.length <= 50 && v.every((n) => Number.isInteger(n) && n > 0))) return res.status(400).json({ message: `Send ${k}: true, false, or a list of account numbers.` });
        await storage.setSetting(key, Array.isArray(v) ? v.join(",") : v ? "on" : "off");
        return res.json({ [k]: await stateOf(key) });
      }
      await ensure();
      const last = async (id: number) => rowsIn<Row>(await db.execute(sql`select * from clip_checks where clip_id = ${id} and status = 'done' order by id desc limit 1`))[0];
      if (b.mark !== undefined) {
        const row = await last(idOf(b.mark)), marks: Marks = { wrong: shapesIn(b.wrong), missed: shapesIn(b.missed) };
        if (!row) return res.status(404).json({ message: "That clip hasn't been checked." });
        await db.execute(sql`update clip_checks set marks = ${JSON.stringify(marks)} where id = ${row.id}`);
        return res.json({ clipId: row.clip_id, ...marks });
      }
      if (b.undo !== undefined) {
        const id = idOf(b.undo), c = id ? await storage.getClip(id) : undefined, rows = c ? rowsIn<Row>(await db.execute(sql`select * from clip_checks where clip_id = ${id} and mode = 'fix' and status = 'done' order by id desc`)) : [], back: PictureShape[] = [];
        for (const row of rows) { const r = read<Result>(row.result, {}); for (const s of r.put ?? []) if (c && r.was?.[s] && r.now?.[s] && (await swap(c, s, r.now[s]!, r.was[s]!))) back.push(s); }
        const forgot: PictureShape[] = [];
        if (c) for (const s of PICTURE_SHAPES) if (await saveFixed(c, s, null)) forgot.push(s);
        return back.length || forgot.length ? res.json({ clipId: id, back, forgot }) : res.status(404).json({ message: "Nothing of ours is on that clip now." });
      }
      const ids = Array.from(new Set((Array.isArray(b.clipIds) ? b.clipIds : []).map(idOf))).filter(Boolean) as number[];
      if (!ids.length || ids.length > 40) return res.status(400).json({ message: "Send clipIds: 1 to 40 clip numbers." });
      const out: { clipId: number; result: string }[] = [], now = new Date().toISOString(), kind = b.tryOut === true ? "try" : "look";
      for (const id of ids) {
        const c = await storage.getClip(id);
        if (!c) out.push({ clipId: id, result: "no such clip" });
        else if (!shapesOf(c).length) out.push({ clipId: id, result: "no video yet" });
        else { await db.execute(sql`insert into clip_checks (clip_id, kind, mode, status, created_at, updated_at) values (${id}, ${kind}, 'watch', 'queued', ${now}, ${now})`); out.push({ clipId: id, result: "queued" }); }
      }
      res.json({ clips: out });
    } catch (e) { trouble("admin", e); res.status(502).json({ message: "Couldn't do that." }); }
  });

  /** ?ids=1,2,3, or the 60 latest: the scorecard over each clip's latest check, then the clips themselves. */
  app.get("/api/admin/clip-checks", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      await ensure();
      const ids = String(req.query.ids ?? "").split(",").map(idOf).filter(Boolean).slice(0, 60);
      const all = rowsIn<Row>(await db.execute(ids.length ? sql`select distinct on (clip_id) * from clip_checks where clip_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) order by clip_id, id desc` : sql`select * from (select distinct on (clip_id) * from clip_checks order by clip_id, id desc) t order by id desc limit 60`));
      const list = all.map((r) => ({ clipId: Number(r.clip_id), kind: r.kind, mode: r.mode, status: r.status, updatedAt: r.updated_at, ...read<Result>(r.result, {}), marks: read<Marks>(r.marks, {}) }));
      res.json({ watch: await stateOf(WATCH), fix: await stateOf(FIX), card: cardOf(all.filter((r) => r.status === "done").map((r) => ({ clip: Number(r.clip_id), result: read<Result>(r.result, {}), marks: read<Marks>(r.marks, {}) }))), clips: list });
    } catch (e) { trouble("list", e); res.status(502).json({ message: "Couldn't read those." }); }
  });
}
