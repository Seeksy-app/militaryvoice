// The picture a clip shows before it plays (Andrew, 23 Dec 2026). The page joins it from frames of the clip and uploads it; here
// we keep it, and send it back with the clip list as a link that never runs out. Nothing is made again and the clip's video
// isn't touched. The rules (what an edit does to a saved picture) are in shared/clipPicture.ts.
import crypto from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { postCoverUrl } from "./postCovers.js";
import { viewsOf } from "./clipViews.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { badThumbFrames, framingOf, saveThumbFraming } from "./clipFraming.js";
import type { ByShape } from "../shared/clipFraming.js";
import { clipPictures, clips, type ClipRow } from "../shared/schema.js";
import type { ClipView, Shows } from "../shared/clipView.js";
import { PICTURE_KEY, PICTURE_SHAPES, pictureFile, pictureLook, pictureMoments, picturesFor, type ClipPictures, type PictureShape } from "../shared/clipPicture.js";

/** What a saved picture is compared with: the clip as its own row has it, never the list's copy. */
export const lookOf = (c: ClipRow) => crypto.createHash("sha256").update(pictureLook(c)).digest("hex").slice(0, 32);
const shapeOf = (v: unknown) => PICTURE_SHAPES.find((s) => s === v);
const me = (req: Request) => (getSessionEmail(req) ?? "").trim().toLowerCase();

/** view: what a clip of two or three people shows now (pair: which two of three); missing on every other clip. views: what each shape shows, only when they aren't the same (then there's no view). framing: only when they set it themselves. */
export type ListedClip = ClipRow & { view?: ClipView; views?: Shows["views"]; pair?: Shows["pair"]; framing?: ByShape };
export type PicturedClip = ListedClip & { poster: ClipPictures["poster"]; posterUrls: Partial<Record<PictureShape, string>> };
/** The clip list as the page wants it. A problem reading pictures never costs them the list: those clips come back plain. */
export async function withPictures(rowsIn: ClipRow[]): Promise<(ListedClip | PicturedClip)[]> {
  if (!rowsIn.length) return rowsIn;
  const views = await viewsOf(rowsIn);
  const framed = await framingOf(rowsIn.map((c) => c.id)).catch((e) => { console.error("[clip framing] list:", (e as Error).message); return new Map<number, ByShape>(); });
  const list: ListedClip[] = rowsIn.map((c) => { const s = views.get(c.id), framing = framed.get(c.id); return { ...c, ...(s?.view ? { view: s.view } : s ? { views: s.views } : {}), ...(s?.pair ? { pair: s.pair } : {}), ...(framing ? { framing } : {}) }; });
  try {
    await schemaIsReady();
    const rows = await db.select().from(clipPictures).where(inArray(clipPictures.clipId, list.map((c) => c.id)));
    // The list shows the show's name for a clip with no subtitle, but a picture is saved against the clip's own: compare that,
    // or a picture just saved on one of those reads as out of date.
    const ids = Array.from(new Set(rows.map((r) => r.clipId)));
    const own = new Map(ids.length ? (await db.select({ id: clips.id, subtitle: clips.subtitle }).from(clips).where(inArray(clips.id, ids))).map((x) => [x.id, x.subtitle] as const) : []);
    return await Promise.all(list.map(async (c) => {
      const { poster, posterKeys } = picturesFor(c, rows, lookOf({ ...c, subtitle: own.get(c.id) ?? c.subtitle }));
      const posterUrls: PicturedClip["posterUrls"] = {};
      for (const s of PICTURE_SHAPES) if (posterKeys[s]) posterUrls[s] = await postCoverUrl(posterKeys[s]!);
      return { ...c, poster, posterUrls };
    }));
  } catch (e) {
    console.error("[clip pictures] list:", (e as Error).message);
    return list;
  }
}

/** The picture a clip's post goes out with when we book it for them: theirs, else ours. undefined: none, or it couldn't be read. */
export async function clipCover(c: ClipRow, shape: PictureShape): Promise<string | undefined> {
  const [x] = await withPictures([c]);
  return x && "posterUrls" in x ? x.posterUrls[shape] : undefined;
}

/** Whether what they uploaded really is there, and a picture. */
async function isPicture(key: string): Promise<boolean> {
  const r = await fetch(await signedRecordingUrl(key, 300), { signal: AbortSignal.timeout(8000) });
  await r.body?.cancel().catch(() => {});
  return r.ok && /^image\/(jpeg|png|webp)/.test(r.headers.get("content-type") ?? "");
}

export function registerClipPictures(app: Express, requireHostSession: RequestHandler): void {
  /** Their clip, or undefined: someone else's reads the same as none. */
  const mine = async (req: Request) => {
    const id = Number(req.params.id);
    const c = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await storage.getClip(id) : undefined;
    return c && me(req) && c.email.trim().toLowerCase() === me(req) ? c : undefined;
  };

  app.post("/api/host/clips/:id/poster", requireHostSession, async (req, res) => {
    const c = await mine(req);
    if (!c) return res.status(404).json({ message: "That clip isn't in your Library anymore." });
    const shape = shapeOf(req.body?.shape), key = String(req.body?.key ?? ""), at = pictureMoments(req.body?.at, c);
    if (!shape || !pictureFile(c, shape)) return res.status(400).json({ message: "This clip doesn't have that shape." });
    if (!PICTURE_KEY.test(key)) return res.status(400).json({ message: "Upload the picture first." });
    if (!at) return res.status(400).json({ message: "Pick a moment in the clip." });
    if (badThumbFrames(req.body)) return res.status(400).json({ message: "That framing couldn't be read. Try again." });
    // Being remade: a picture from the old video would show the old words.
    if (c.editStatus === "queued" || c.editStatus === "running") return res.status(409).json({ message: "This clip is being updated. Pick its picture when it's done." });
    try {
      if (!(await isPicture(key))) return res.status(400).json({ message: "That picture didn't upload. Try again." });
      await schemaIsReady();
      const row = { key, at: JSON.stringify(at), startSec: c.startSec, look: lookOf(c), updatedAt: new Date().toISOString() };
      await db.insert(clipPictures).values({ clipId: c.id, shape, by: "host", ...row })
        .onConflictDoUpdate({ target: [clipPictures.clipId, clipPictures.shape, clipPictures.by], set: row });
      await saveThumbFraming(c.id, shape, req.body);
      res.json({ ok: true, url: await postCoverUrl(key) });
    } catch (e) {
      console.error("[clip pictures] save:", (e as Error).message);
      res.status(502).json({ message: "Couldn't save that picture. Try again in a minute." });
    }
  });

  /** "Go back to our pick": only theirs goes. The file stays, because a post already booked may be using it. */
  app.delete("/api/host/clips/:id/poster", requireHostSession, async (req, res) => {
    const c = await mine(req);
    if (!c) return res.status(404).json({ message: "That clip isn't in your Library anymore." });
    const shape = shapeOf(req.query.shape);
    if (!shape) return res.status(400).json({ message: "Which shape?" });
    try {
      await schemaIsReady();
      await db.delete(clipPictures).where(and(eq(clipPictures.clipId, c.id), eq(clipPictures.shape, shape), eq(clipPictures.by, "host")));
      await saveThumbFraming(c.id, shape, {});
      res.json({ ok: true });
    } catch (e) {
      console.error("[clip pictures] remove:", (e as Error).message);
      res.status(502).json({ message: "Couldn't change that. Try again in a minute." });
    }
  });
}
