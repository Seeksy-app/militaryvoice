/**
 * An admin puts a finished clip's corrected videos in place: the same clip with only the show's name in its title band
 * changed (Andrew, 24 Dec 2026: Devil Dawg Double Dare became Warriors' Voice). The clip isn't cut or captioned again. The
 * videos are made outside and sent up; the thumbnails are done here, and only where the old band is really in the picture.
 * The old files stay, so undo puts everything back. Nothing is posted and nobody is told. A dry run unless dryRun is false.
 *   POST /api/admin/clips/:id/band-swap { from, to }                      what would change, and `seen`
 *   POST /api/admin/clips/:id/band-swap/upload { shapes }                 where to send each new video
 *   POST /api/admin/clips/:id/band-swap { from, to, seen, files, dryRun: false }
 *   POST /api/admin/clips/:id/band-swap/undo { dryRun }
 */
import crypto from "node:crypto";
import sharp from "sharp";
import type { Express, RequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import { db, schemaIsReady, inTransaction } from "./storage.js";
import { clipPictures, clips, type ClipRow } from "../shared/schema.js";
import { titleBand, BAND_H, BAND_W } from "../agent/clipBand.js";
import { lookOf } from "./clipPictures.js";
import { readSetting, writeSetting } from "./settingClaim.js";
import { signedAssetUpload } from "./photoStorage.js";
import { putRecordingObject, signedRecordingUrl } from "./recordingStorage.js";

const SHAPES = ["vertical", "square"] as const;
type Shape = (typeof SHAPES)[number];
type Text = Pick<ClipRow, "subtitle" | "editSubtitle" | "verticalUrl" | "squareUrl">;
type Pic = { id: number; key: string; look: string };
type Log = { at: string; before: Text; after: Text; pictures: { before: Pic; after: Pic }[] };
const key = (id: number) => `clip-band-swap:${id}`;
const field = (s: Shape) => (s === "vertical" ? "verticalUrl" : "squareUrl") as "verticalUrl" | "squareUrl";
const textOf = (c: ClipRow): Text => ({ subtitle: c.subtitle, editSubtitle: c.editSubtitle, verticalUrl: c.verticalUrl, squareUrl: c.squareUrl });
/** Everything on the clip as it was read: a clip someone touched since is left alone. */
export const seenOf = (c: ClipRow) => crypto.createHash("sha256").update(JSON.stringify(Object.entries(c).sort(([a], [b]) => (a < b ? -1 : 1)))).digest("hex").slice(0, 24);

/** The clip's words with the new name, or why not. */
export function renamed(c: ClipRow, from: unknown, to: unknown): { subtitle: string; editSubtitle: string } | string {
  if (typeof from !== "string" || typeof to !== "string" || !from.trim() || !to.trim() || to.length > 80) return "Give the old name (from) and the new one (to).";
  if (c.editStatus) return "That clip is being changed now.";
  if (!c.subtitle.includes(from)) return "The old name isn't on that clip.";
  return { subtitle: c.subtitle.replace(from, () => to), editSubtitle: c.editSubtitle.replace(from, () => to) };
}

/** The picture with the new band, or null when the old band isn't at the top of it (a picture of their own). */
export async function swapBand(jpg: Buffer, title: string, was: string, now: string): Promise<Buffer | null> {
  const { width = 0, height = 0 } = await sharp(jpg).metadata(), h = Math.round((width * BAND_H) / BAND_W);
  if (width < 200 || h >= height) return null;
  const band = async (sub: string) => sharp(await titleBand(title, BAND_W, BAND_H, sub.toUpperCase())).resize(width, h, { fit: "fill" }).removeAlpha().png().toBuffer();
  const raw = (b: Buffer) => sharp(b).resize(540, 110, { fit: "fill" }).removeAlpha().greyscale().raw().toBuffer(), next = await band(now);
  const [there, old, fresh] = await Promise.all([raw(await sharp(jpg).extract({ left: 0, top: 0, width, height: h }).png().toBuffer()), raw(await band(was)), raw(next)]);
  // The whole band, and then only where the name is: it's too small a part of the band to show in the first.
  let off = 0, spot = 0, n = 0;
  for (let i = 0; i < old.length; i++) {
    const d = Math.abs(old[i] - there[i]);
    off += d;
    if (Math.abs(old[i] - fresh[i]) > 40) { spot += d; n++; }
  }
  // The clip maker can draw it a pixel off from here (clip 544, 24 Dec: 10 and 27). Another name there: 80 or more.
  if (off / old.length > 14 || !n || spot / n > 45) return null;
  return sharp(jpg).composite([{ input: next, left: 0, top: 0 }]).jpeg({ quality: 90 }).toBuffer();
}

export function registerClipBandSwap(app: Express, requireAdmin: RequestHandler, io = { upload: signedAssetUpload, put: putRecordingObject, link: (k: string) => signedRecordingUrl(k, 600) }) {
  const admin: RequestHandler = (req, res, next) => ((req as any).studioHost || (req as any).eventAdmin ? res.status(403).json({ message: "Admins only." }) : next());
  const find = async (raw: unknown) => {
    await schemaIsReady();
    const id = Number(raw);
    return Number.isSafeInteger(id) && id > 0 && id < 2 ** 31 ? (await db.select().from(clips).where(eq(clips.id, id)).limit(1))[0] : undefined;
  };
  const shapesOf = (c: ClipRow) => SHAPES.filter((s) => c[field(s)]);

  app.post("/api/admin/clips/:id/band-swap/upload", requireAdmin, admin, async (req, res) => {
    const c = await find(req.params.id);
    if (!c) return res.status(404).json({ message: "No such clip." });
    const out: Partial<Record<Shape, { uploadUrl: string; publicUrl: string }>> = {};
    for (const s of shapesOf(c)) out[s] = await io.upload(`clips/${crypto.randomBytes(12).toString("hex")}-band-${c.id}-${s}.mp4`);
    res.json({ files: out });
  });

  app.post("/api/admin/clips/:id/band-swap", requireAdmin, admin, async (req, res) => {
    const c = await find(req.params.id), b = req.body ?? {};
    if (!c) return res.status(404).json({ message: "No such clip." });
    const words = renamed(c, b.from, b.to);
    if (typeof words === "string") return res.status(409).json({ message: `${words} Nothing was changed.` });
    const shapes = shapesOf(c), pics = await db.select().from(clipPictures).where(eq(clipPictures.clipId, c.id));
    const plan = { clipId: c.id, seen: seenOf(c), title: c.title, was: c.subtitle, now: words.subtitle, files: Object.fromEntries(shapes.map((s) => [s, c[field(s)]])), editAt: c.editAt, pictures: pics.map((p) => ({ shape: p.shape, by: p.by })) };
    if (b.dryRun !== false) return res.json({ dryRun: true, ...plan });
    if (b.seen !== plan.seen) return res.status(409).json({ message: "That clip changed since you looked. Nothing was changed." });
    // Every video it has, and only files this step gave an address for, in the place its videos are kept.
    const after: Text = { ...textOf(c), ...words };
    for (const s of shapes) {
      const url = String(b.files?.[s] ?? ""), base = c[field(s)].split("/show-assets/")[0];
      if (!url.startsWith(`${base}/show-assets/clips/`) || !new RegExp(`/clips/[0-9a-f]{24}-band-${c.id}-${s}\\.mp4$`).test(url)) return res.status(400).json({ message: `The new ${s} video isn't one made for this clip. Nothing was changed.` });
      const head = await fetch(url, { method: "HEAD" }).catch(() => null);
      if (!head?.ok || !(Number(head.headers.get("content-length")) > 10_000)) return res.status(409).json({ message: `The new ${s} video isn't there yet. Nothing was changed.` });
      after[field(s)] = url;
    }
    const look = lookOf({ ...c, ...after }), wasLook = lookOf(c), pictures: Log["pictures"] = [], own: string[] = [];
    for (const p of pics) {
      if (p.look !== wasLook) continue; // Out of date already: it isn't shown.
      let k = p.key;
      if (p.shape !== "wide") {
        const got = await fetch(/^https?:/i.test(p.key) ? p.key : await io.link(p.key));
        if (!got.ok) return res.status(502).json({ message: "A thumbnail couldn't be opened. Nothing was changed." });
        const jpg = await swapBand(Buffer.from(await got.arrayBuffer()), c.title, c.subtitle, words.subtitle);
        if (jpg) { k = `show-assets/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-clip-${c.id}-${p.shape}.jpg`; await io.put(k, jpg, "image/jpeg"); }
        else own.push(p.shape);
      }
      pictures.push({ before: { id: p.id, key: p.key, look: p.look }, after: { id: p.id, key: k, look } });
    }
    const at = new Date().toISOString();
    const ok = await inTransaction(async (tx) => {
      const [held] = (await tx.select().from(clips).where(eq(clips.id, c.id)).for("update")) as ClipRow[];
      if (!held || seenOf(held) !== plan.seen) return false;
      const rows = (await tx.select().from(clipPictures).where(eq(clipPictures.clipId, c.id)).for("update")) as typeof pics;
      if (rows.length !== pics.length || rows.some((r) => !pics.some((p) => p.id === r.id && p.key === r.key && p.look === r.look))) return false;
      await tx.update(clips).set(after).where(eq(clips.id, c.id));
      for (const p of pictures) await tx.update(clipPictures).set({ key: p.after.key, look: p.after.look }).where(eq(clipPictures.id, p.after.id));
      await writeSetting(tx, key(c.id), JSON.stringify({ at, before: textOf(c), after, pictures } satisfies Log));
      return true;
    });
    if (!ok) return res.status(409).json({ message: "That clip changed just now. Nothing was changed." });
    res.json({ done: true, ...plan, files: Object.fromEntries(shapes.map((s) => [s, after[field(s)]])), thumbnails: pictures.filter((p) => p.before.key !== p.after.key).length, ownPictures: own });
  });

  app.post("/api/admin/clips/:id/band-swap/undo", requireAdmin, admin, async (req, res) => {
    const c = await find(req.params.id), dry = req.body?.dryRun !== false;
    if (!c) return res.status(404).json({ message: "No such clip." });
    const out = await inTransaction(async (tx): Promise<{ status: number; body: object }> => {
      const no = (status: number, message: string) => ({ status, body: { message: `${message} Nothing was changed.` } });
      let log: Log | null = null;
      try { log = JSON.parse((await readSetting(tx, key(c.id), true)) || "null"); } catch { log = null; }
      if (!log) return no(404, "That clip's band wasn't swapped here.");
      const [held] = (await tx.select().from(clips).where(eq(clips.id, c.id)).for("update")) as ClipRow[];
      if (!held || held.editStatus || JSON.stringify(textOf(held)) !== JSON.stringify(log.after)) return no(409, "That clip changed since.");
      if (dry) return { status: 200, body: { dryRun: true, clipId: c.id, back: log.before.subtitle } };
      await tx.update(clips).set(log.before).where(eq(clips.id, c.id));
      // A thumbnail they changed since is theirs: it stays.
      for (const p of log.pictures) await tx.update(clipPictures).set({ key: p.before.key, look: p.before.look }).where(and(eq(clipPictures.id, p.after.id), eq(clipPictures.key, p.after.key), eq(clipPictures.look, p.after.look)));
      await writeSetting(tx, key(c.id), "");
      return { status: 200, body: { undone: true, clipId: c.id, back: log.before.subtitle } };
    });
    res.status(out.status).json(out.body);
  });
}
