// The cameras of a clip, and where its podcaster placed each one: rows of clip_framing (server/clipFraming.ts), so they go when the clip's
// framing goes. The clip maker asks and tells here (Andrew's yes, 24 Dec 2026); setting "clip-views" says for whom, and it's off until then.
//   cams                    the cameras the worker found, the last time it made the clip
//   cam  | shape | id       the podcaster's own place for one camera. It stays when a trim takes that camera out, for when it's back
import type { Express, RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { clipAt } from "../shared/clipSeconds.js";
import { drawnNow, ensureFraming, onFor, read, rowsOf, stateOf, type FramingRow } from "./clipFraming.js";
import { framesOf, isFramedShape, type Frame, type FramedShape } from "../shared/clipFraming.js";
import { isCameraId, MOST_VIEWS, type Places, type SavedView } from "../shared/cameraViews.js";
import { PRINT, sameViews } from "../agent/cameraViews.js";

const frameOf = (v: unknown): Frame | null => framesOf([[v]], 1)?.[0][0] ?? null;
const second = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 200_000 ? Math.round(v * 1000) / 1000 : null);
export const printOf = (v: unknown): Uint8Array | null => { const b = typeof v === "string" && v.length <= 4000 ? Buffer.from(v, "base64") : null; return b?.length === PRINT.size ? new Uint8Array(b) : null; };
type Found = Omit<SavedView, "id">;
/** What the worker sent, or null when it isn't two to six cameras. */
export function foundOf(v: unknown): Found[] | null {
  if (!Array.isArray(v) || v.length < 2 || v.length > MOST_VIEWS) return null;
  const out: Found[] = [];
  for (const x of v) {
    const c = (x ?? {}) as Record<string, unknown>, at = second(c.at), auto: Found["auto"] = {}, on: [number, number][] = [];
    if (at === null || !printOf(c.print) || !Array.isArray(c.on) || !c.on.length || c.on.length > 400) return null;
    for (const r of c.on) { const a = Array.isArray(r) ? second(r[0]) : null, b = Array.isArray(r) ? second(r[1]) : null; if (a === null || b === null || b <= a) return null; on.push([a, b]); }
    for (const [shape, f] of Object.entries((c.auto ?? {}) as Record<string, unknown>)) { const ok = isFramedShape(shape) ? frameOf(f) : null; if (ok) auto[shape as FramedShape] = ok; }
    out.push({ at, on, auto, print: String(c.print) });
  }
  return out;
}
/** Every camera this clip has ever had: the ones in it now, and gone ones their podcaster had placed. */
type Kept = { now: SavedView[]; gone: { id: string; print: string }[]; next: number; /** Made with each camera framed closer, so a remake is too. */ closer?: true };
function keptIn(rows: FramingRow[]): Kept {
  const v = (read(rows.find((r) => r.kind === "cams")?.value ?? "null") ?? {}) as Partial<Kept>;
  return { now: Array.isArray(v.now) ? v.now : [], gone: Array.isArray(v.gone) ? v.gone : [], next: Number.isInteger(v.next) ? v.next! : 1, ...(v.closer === true ? { closer: true as const } : {}) };
}
export function placesIn(rows: FramingRow[]): Places {
  const out: Places = {};
  for (const r of rows) if (r.kind === "cam" && isFramedShape(r.shape) && isCameraId(r.view)) { const f = frameOf(read(r.value)); if (f) (out[r.shape] ??= {})[r.view] = f; }
  return out;
}
export async function camerasOf(clipId: number): Promise<{ views: SavedView[]; places: Places }> { const rows = await rowsOf(clipId); return { views: keptIn(rows).now, places: placesIn(rows) }; }

async function put(clipId: number, kind: "cams" | "cam", shape: string, view: string, value: unknown): Promise<void> {
  const v = JSON.stringify(value), at = new Date().toISOString();
  await db.execute(sql`insert into clip_framing (clip_id, kind, shape, view, value, updated_at) values (${clipId}, ${kind}, ${shape}, ${view}, ${v}, ${at})
    on conflict (clip_id, kind, shape, view) do update set value = excluded.value, updated_at = excluded.updated_at`);
}
/**
 * The cameras of a clip just made; [] when it's down to one. One we know keeps its id, and with it the podcaster's place; a new one gets an id nobody had. Null when
 * they can't be matched for certain: then nothing is changed, and the clip is made the way it is today.
 */
export async function saveCameras(clipId: number, sent: unknown, closer = false): Promise<SavedView[] | null> {
  const found = Array.isArray(sent) && !sent.length ? [] : foundOf(sent);
  if (!found) return null;
  await ensureFraming();
  const rows = await rowsOf(clipId), had = keptIn(rows), placed = new Set(rows.filter((r) => r.kind === "cam").map((r) => r.view));
  const known = [...had.now.map(({ id, print }) => ({ id, print })), ...had.gone].filter((k) => printOf(k.print)), match = sameViews(known.map((k) => printOf(k.print)!), found.map((f) => printOf(f.print)!));
  if (match === "close") return null;
  let next = had.next;
  const now = found.map((f, i) => ({ id: match[i] === null ? `c${next++}` : known[match[i]!].id, ...f })), ids = new Set(now.map((v) => v.id));
  await put(clipId, "cams", "", "", { now, gone: known.filter((k) => !ids.has(k.id) && placed.has(k.id)), next, ...(closer || had.closer ? { closer: true } : {}) } satisfies Kept);
  // What a clip looked like goes when the clip is gone.
  await db.execute(sql`delete from clip_framing where kind in ('cams', 'cam') and clip_id <> ${clipId} and not exists (select 1 from clips where clips.id = clip_framing.clip_id)`);
  return now;
}
/** The podcaster's place for one camera of this clip, or null to go back to ours. False: no such camera, or not a place. */
export async function placeCamera(clipId: number, id: string, shape: unknown, frame: unknown): Promise<boolean> {
  const f = frame === null ? null : frameOf(frame);
  if (!isFramedShape(shape) || (frame !== null && !f) || !keptIn(await rowsOf(clipId)).now.some((v) => v.id === id)) return false;
  if (f) await put(clipId, "cam", shape, id, f);
  else await db.execute(sql`delete from clip_framing where clip_id = ${clipId} and kind = 'cam' and shape = ${shape} and view = ${id}`);
  return true;
}

/** Each camera of a clip framed once: on, off, or on for some accounts only, like the others (server/clipFraming.ts). Off: clips are made as before, and what's kept stays. POST /api/admin/clip-thumbs { views }. */
export const VIEWS_SWITCH = "clip-views";
export const viewsState = () => stateOf(VIEWS_SWITCH);

/** The places to draw with: past an edge only while that's on for them, like any place they saved. */
export async function placesNow(rows: FramingRow[], email: string | null | undefined): Promise<Places> {
  const places = placesIn(rows);
  for (const [shape, by] of Object.entries(places) as [FramedShape, Record<string, Frame>][]) for (const [id, f] of Object.entries(by)) by[id] = (await drawnNow({ [shape]: { speaker: [[f]] } }, email))[shape]!.speaker![0][0];
  return places;
}

export function registerCameraViews(app: Express, requireAgent: RequestHandler): void {
  const idOf = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
  const trouble = (what: string, e: unknown) => console.error(`[clip cameras] ${what}:`, (e as Error).message.slice(0, 160));

  /** ?clipId= or ?recordingId= (a clip not made before): is it on for them, and the cameras and places we have. */
  app.get("/api/agent/clip-cameras", requireAgent, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const clip = idOf(req.query.clipId) ? await storage.getClip(idOf(req.query.clipId)) : undefined, rec = clip || !idOf(req.query.recordingId) ? undefined : await storage.getRecording(idOf(req.query.recordingId)), email = clip?.email ?? rec?.email;
      if (!(await onFor(VIEWS_SWITCH, email))) return res.json({ on: false });
      const rows = clip ? await rowsOf(clip.id) : [], had = keptIn(rows), places = await placesNow(rows, email);
      res.json({ on: true, closer: had.closer === true, known: [...had.now, ...had.gone].map(({ id, print }) => ({ id, print })), places });
    } catch (e) { trouble("read", e); res.status(502).json({ message: "Couldn't read that." }); }
  });

  /** After the clip is in: { clipId } or { recordingId, startSec, endSec }, cameras, closer. */
  app.post("/api/agent/clip-cameras", requireAgent, async (req, res) => {
    try {
      const b = req.body ?? {}, clip = idOf(b.clipId) ? await storage.getClip(idOf(b.clipId)) : idOf(b.recordingId) ? clipAt(await storage.listClips(idOf(b.recordingId)), b.startSec, b.endSec) : undefined;
      if (!clip) return res.status(404).json({ message: "No such clip." });
      const kept = await saveCameras(clip.id, b.cameras, b.closer === true);
      if (!kept) return res.status(409).json({ message: "Those cameras couldn't be matched, so nothing was changed." });
      res.json({ ok: true, cameras: kept.map((v) => v.id) });
    } catch (e) { trouble("keep", e); res.status(502).json({ message: "Couldn't keep that." }); }
  });
}
