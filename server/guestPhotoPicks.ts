// The photo a host picks for a guest on Guest calendar (Andrew via PM, 24 Dec 2026: "add profile images"). It wins over the one the
// guest sends later, until the host changes it.
//   GET    /api/host/guest-calendar/photos/:key        the photo itself
//   POST   /api/host/guest-calendar/photos/:key        photo=<file>, over the last one
//   DELETE /api/host/guest-calendar/photos/:key        takes the photo off; with ?undo=1, brings back one we found ourselves
// :key is the guest's row, invite-12 or booking-5. Kept by the invitation or the booking, never by the day, so moving a booking keeps it.
import type { Express, Request, RequestHandler } from "express";
import crypto from "node:crypto";
import multer from "multer";
import sharp from "sharp";
import { sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { deleteRecordingObject, putRecordingObject, signedRecordingUrl } from "./recordingStorage.js";
import type { GuestCalendar, GuestPick } from "../shared/guestCalendar.js";

const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));

/** A guest's photo, from the guest or their host: the same size limit, and the same square with the face in it. */
export const guestPhotoFile = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });
export const guestPhotoSquare = (file: Buffer) => sharp(file).rotate().resize(1000, 1000, { fit: "cover", position: "attention" }).jpeg({ quality: 88 }).toBuffer();

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  return (ready ??= (async () => {
    await schemaIsReady();
    // who: "i:12" an invitation, "b:5" a booking that has none, as in guest_intros. photo_key '' = the host took our picture off.
    await db.execute(sql`CREATE TABLE IF NOT EXISTS guest_photos (
      owner_email TEXT NOT NULL, who TEXT NOT NULL, photo_key TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_email, who))`);
    await db.execute(sql`ALTER TABLE guest_photos ENABLE ROW LEVEL SECURITY`);
  })().catch((e) => { ready = null; throw e; }));
}

/** This host's picks, for the list. */
export async function guestPicksOf(owner: string): Promise<GuestPick[]> {
  await ensure();
  return rows(await db.execute(sql`select who, photo_key, updated_at from guest_photos where owner_email=${owner}`)).map((r) => ({ who: String(r.who), at: String(r.updated_at), hidden: !r.photo_key }));
}

const drop = async (gone: unknown) => { for (const r of rows(gone)) if (r.photo_key) await deleteRecordingObject(String(r.photo_key)).catch(() => undefined); };
/** The picks of guests who are gone: their invitation deleted, or their booking cancelled. */
export async function sweepGuestPicks(owner: string): Promise<void> {
  await ensure();
  await drop(await db.execute(sql`delete from guest_photos p where owner_email=${owner}
    and not exists (select 1 from guest_invites i where i.owner_email=p.owner_email and 'i:' || i.id = p.who)
    and not exists (select 1 from bookings b where lower(b.host_email)=p.owner_email and b.status='booked' and 'b:' || b.id = p.who) returning photo_key`));
}

/** For a recording's guest photo (episodePicture.ts): who each host picked a photo for, and when they're on, as those stand now. */
export async function pickedGuestPhotos(owners: string[]): Promise<{ owner: string; name: string; when: string; photo: string }[]> {
  const own = Array.from(new Set(owners.map((o) => o.trim().toLowerCase()).filter(Boolean)));
  if (!own.length) return [];
  await ensure();
  return rows(await db.execute(sql`select p.owner_email, p.photo_key, coalesce(i.guest_name, b.guest_name) as name,
      coalesce((select x.start from bookings x where x.invite_id=i.id and lower(x.host_email)=p.owner_email and x.status='booked' order by x.start desc limit 1), i.when_iso, b.start) as at
    from guest_photos p
    left join guest_invites i on i.owner_email=p.owner_email and 'i:' || i.id = p.who
    left join bookings b on lower(b.host_email)=p.owner_email and b.status='booked' and 'b:' || b.id = p.who
    where p.owner_email in (${sql.join(own.map((o) => sql`${o}`), sql`, `)}) and p.photo_key<>'' and (i.id is not null or b.id is not null)`))
    .map((r) => ({ owner: String(r.owner_email), name: String(r.name ?? ""), when: String(r.at ?? ""), photo: String(r.photo_key) }));
}

export function registerGuestPicks(app: Express, requireHostSession: RequestHandler, calendarOf: (email: string) => Promise<GuestCalendar>) {
  const PATH = "/api/host/guest-calendar/photos/:key";
  const mine = (req: Request) => (getSessionEmail(req) ?? "").trim().toLowerCase();
  /** The guest's row, only ever this host's own. */
  const guest = async (req: Request) => (await calendarOf(mine(req))).rows.find((r) => r.key === String(req.params.key));
  const GONE = { message: "We can't find that guest any more." };
  const list = (who: string[]) => sql.join(who.map((w) => sql`${w}`), sql`, `);

  app.get(PATH, requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const r = await guest(req);
    const [p] = r?.pick && !r.pick.hidden ? rows(await db.execute(sql`select photo_key from guest_photos where owner_email=${mine(req)} and who in (${list(r.who)}) and photo_key<>'' order by updated_at desc limit 1`)) : [];
    if (!p) return res.status(404).end();
    res.redirect(await signedRecordingUrl(String(p.photo_key), 900));
  });

  app.post(PATH, requireHostSession, (req, res, next) => guestPhotoFile.single("photo")(req, res, (e: unknown) => {
    if (!e) return next();
    res.status(400).json({ message: (e as { code?: string }).code === "LIMIT_FILE_SIZE" ? "That photo is too big. Pick one under 12 MB." : "That photo couldn't be used. Try a JPG or PNG." });
  }), async (req, res) => {
    const file = (req as unknown as { file?: { buffer: Buffer } }).file;
    if (!file) return res.status(400).json({ message: "Pick a photo first." });
    const r = await guest(req), owner = mine(req);
    if (!r) return res.status(404).json(GONE);
    let jpg: Buffer;
    try { jpg = await guestPhotoSquare(file.buffer); } catch { return res.status(400).json({ message: "That photo couldn't be used. Try a JPG or PNG." }); }
    const key = `show-assets/gp-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.jpg`;
    try { await putRecordingObject(key, jpg, "image/jpeg"); } catch { return res.status(502).json({ message: "The photo didn't save. Try again in a moment." }); }
    await ensure();
    // One guest, one photo: a pick from before they were invited goes with the old one.
    const old = rows(await db.execute(sql`select photo_key from guest_photos where owner_email=${owner} and who in (${list(r.who)})`));
    await db.execute(sql`insert into guest_photos (owner_email, who, photo_key, updated_at) values (${owner}, ${r.who[0]}, ${key}, ${new Date().toISOString()})
      on conflict (owner_email, who) do update set photo_key=excluded.photo_key, updated_at=excluded.updated_at`);
    await db.execute(sql`delete from guest_photos where owner_email=${owner} and who in (${list(r.who)}) and who<>${r.who[0]}`);
    await drop(old);
    await sweepGuestPicks(owner).catch(() => undefined);
    res.json({ ok: true });
  });

  app.delete(PATH, requireHostSession, async (req, res) => {
    const r = await guest(req), owner = mine(req);
    if (!r) return res.status(404).json(GONE);
    await ensure();
    const picked = !!r.pick && !r.pick.hidden;
    await drop(await db.execute(sql`delete from guest_photos where owner_email=${owner} and who in (${list(r.who)}) returning photo_key`));
    // Theirs goes, and the next one we have takes its place. One of ours: say it isn't wanted, or it would come straight back.
    if (!picked && req.query.undo !== "1") await db.execute(sql`insert into guest_photos (owner_email, who, photo_key, updated_at) values (${owner}, ${r.who[0]}, '', ${new Date().toISOString()}) on conflict (owner_email, who) do nothing`);
    res.json({ ok: true });
  });
}
