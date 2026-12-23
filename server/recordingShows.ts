import { and, eq, inArray } from "drizzle-orm";
import { recordings } from "../shared/schema.js";
import { recordingTitle } from "../shared/recordingShow.js";
import { studioShow, studioTitle } from "./hostShows.js";
import { db, storage } from "./storage.js";
import { siteSettings, type PersonalStudioRow } from "../shared/schema.js";

// A recording made in a named studio takes that studio's name (Andrew, 23 Dec: "The Studio Name, under Show needs to save
// and transfer once the recording is done. The name now defaults to Warriors Voice"). Its name used to be the show's, and
// with two or more shows that's how the rest of the site knew which show it's for, so the show is kept beside it.
const KEY = "recording-show:";

/** The show a recording was made for, when its host has more than one: [] when it wasn't kept. */
export async function keptShow(recordingId: number): Promise<number[]> {
  const id = Number(await storage.getSetting(KEY + recordingId).catch(() => null));
  return id > 0 ? [id] : [];
}
/** The same for all of theirs, by recording id. */
export async function keptShows(email: string): Promise<Record<number, number>> {
  const ids = (await db.select({ id: recordings.id }).from(recordings).where(eq(recordings.email, email.trim().toLowerCase()))).map((r) => r.id);
  if (!ids.length) return {};
  const rows = await db.select().from(siteSettings).where(inArray(siteSettings.key, ids.map((id) => KEY + id)));
  return Object.fromEntries(rows.map((r) => [Number(r.key.slice(KEY.length)), Number(r.value)]));
}

/** Called once, as a recording starts, with the name its studio has then. Only over the name we gave it ourselves. */
export async function nameRecording(s: PersonalStudioRow, recordingId: number, studioName: string): Promise<void> {
  const [rec] = await db.select({ title: recordings.title, email: recordings.email }).from(recordings).where(eq(recordings.id, recordingId)).limit(1);
  if (!rec || rec.email.trim().toLowerCase() !== s.ownerEmail.trim().toLowerCase()) return;
  const title = recordingTitle(rec.title, [await studioTitle(s.ownerEmail, s.id, s.name), s.name], studioName);
  if (!title) return;
  const show = await studioShow(s.ownerEmail, s.id, s.name).catch(() => null);
  if (show) await storage.setSetting(KEY + recordingId, String(show.id));
  await db.update(recordings).set({ title }).where(and(eq(recordings.id, recordingId), eq(recordings.title, rec.title)));
}
