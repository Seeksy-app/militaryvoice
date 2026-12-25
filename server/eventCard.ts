// The Events calendar shows a show's Guest Card (Andrew via PM, 25 Dec 2026: "we need to use the cards for Events").
// For a show's event (an episode, or a scheduled recording): the finished card saved on that recording; else one drawn
// now in the show's card style (its background and logo, the host's photo, and the guest's when one is saved). Never a
// frame from the video. Worked out when the picture is asked for: nothing is written, and no event changes.
//
// 404 means "keep the picture the page already has": a show with no card style, or an episode that has a picture but no
// saved guest photo, which is better left as it is.
import type { Express } from "express";
import { and, eq, like } from "drizzle-orm";
import { sql } from "drizzle-orm";
import sharp from "sharp";
import { db, storage, schemaIsReady } from "./storage.js";
import { events, hostedEpisodes, hostedShows, siteSettings, type VoicedPreset } from "../shared/schema.js";
import { showEventCta, onPublicCalendar } from "../shared/episodeEvent.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { renderStyledCard } from "./guestCard.js";
import { bytesOf, copyOf, lookUp } from "./episodePicture.js";
import { guestPicksOf } from "./guestPhotoPicks.js";
import { sameName } from "../agent/guestNames.js";

const norm = (e: string) => e.trim().toLowerCase();
const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));

type Edit = { status?: unknown; introKey?: unknown; cardMusicKey?: unknown; voiced?: { cardKey?: unknown; intro?: unknown; guestName?: unknown } };
/** The finished card an edit saved, and who it names. The voiced intro's (cardKey; before 18 Dec only introKey said it),
 *  or a Guest Card used as the intro. key is a storage key, or "". */
export function finishedCard(edit: string | null | undefined): { key: string; guest: string } {
  try {
    const v = JSON.parse(edit || "null") as Edit | null;
    const voiced = !!v?.voiced && v.status === "done" && v.voiced.intro !== false;
    const key = v?.voiced?.cardKey || (voiced || v?.cardMusicKey ? v?.introKey : "");
    const ok = typeof key === "string" && /^[\w-]+\/[\w./-]+\.png$/.test(key) && !key.includes("..");
    return { key: ok ? (key as string) : "", guest: typeof v?.voiced?.guestName === "string" ? v.voiced.guestName.trim() : "" };
  } catch { return { key: "", guest: "" }; }
}

/** A scheduled recording that doesn't say which recording it became: theirs, begun within a day and a half of the
 *  time, with a card that names that guest. Set up without an invitation, it has no guest's name: the event's title
 *  naming the card's guest in full does as well. */
const NEAR_MS = 36 * 3600_000;
/** One name written two ways, as far as a day and a half allows: "Ronnie" on the card, "Ronald" on the invitation. */
const sameGuest = (a: string, b: string): boolean => {
  const family = (n: string) => n.trim().toLowerCase().split(/\s+/).pop();
  return sameName(a, b) || (family(a) === family(b) && a.trim()[0]?.toLowerCase() === b.trim()[0]?.toLowerCase());
};
const plain = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9À-ɏ]+/g, " ").trim()} `;
const titled = (name: string, title: string) => plain(name).trim().includes(" ") && plain(title).includes(plain(name));
async function cardFromThen(email: string, startAtUtc: string, guest: string, title: string): Promise<string> {
  const at = Date.parse(startAtUtc);
  if (!Number.isFinite(at)) return "";
  const got = rowsIn<{ episode_edit: string }>(await db.execute(sql`select episode_edit from recordings where lower(trim(email)) = ${email}
    and started_at >= ${new Date(at - NEAR_MS).toISOString()} and started_at <= ${new Date(at + NEAR_MS).toISOString()}
    and coalesce(episode_edit, '') ~ '"voiced":' order by id desc limit 20`));
  for (const r of got) { const c = finishedCard(r.episode_edit); if (c.key && c.guest && ((guest && sameGuest(c.guest, guest)) || titled(c.guest, title))) return c.key; }
  return "";
}

type Source = { email: string; recId: number; guest: string; photo: string; episodePicture: boolean; scheduled?: boolean };

/** The recording and the ones it's a copy of, itself first. Never across accounts. */
async function line(recId: number, email: string) {
  const out: NonNullable<Awaited<ReturnType<typeof storage.getRecording>>>[] = [];
  for (let id: number | null = recId; id && out.length < 6; ) {
    const r: (typeof out)[number] | undefined = await storage.getRecording(id);
    if (!r || norm(r.email) !== email) break;
    out.push(r);
    id = copyOf(r.egressId);
  }
  return out;
}

/** What the event was made from (Add to Events keeps it under ev-src:<email>:<source>). */
async function sourceOf(eventId: number): Promise<Source | null> {
  const [s] = await db.select({ key: siteSettings.key }).from(siteSettings).where(and(like(siteSettings.key, "ev-src:%"), eq(siteSettings.value, String(eventId)))).limit(1);
  const m = /^ev-src:([^:]+):(episode|sched):(.+)$/.exec(s?.key ?? "");
  if (!m) return null;
  const [, email, kind, id] = m;
  if (kind === "episode") {
    const [e] = await db.select().from(hostedEpisodes).where(eq(hostedEpisodes.id, Number(id) || 0)).limit(1);
    const [show] = e ? await db.select().from(hostedShows).where(eq(hostedShows.id, e.showId)).limit(1) : [];
    if (!e || !show || norm(show.email) !== email) return null;
    return { email, recId: e.recordingId ?? 0, guest: e.guest ?? "", photo: "", episodePicture: !!e.artworkUrl };
  }
  // A scheduled recording: its invitation (by its own id, its studio's, or its booking's).
  const [what, ref] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  const booking = what === "booking" ? rowsIn<{ invite_id: number; guest_name: string }>(await db.execute(sql`select invite_id, guest_name from bookings where id = ${Number(ref) || 0} and lower(trim(host_email)) = ${email}`))[0] : undefined;
  const which = what === "invite" ? sql`id = ${Number(ref) || 0}` : what === "setup" ? sql`studio_setup = ${ref}` : sql`id = ${booking?.invite_id || 0}`;
  const [v] = rowsIn<{ id: number; guest_name: string; status: string; photo_key: string; used_rec: number }>(
    await db.execute(sql`select id, guest_name, status, photo_key, used_rec from guest_invites where lower(trim(owner_email)) = ${email} and ${which} order by id desc limit 1`).catch(() => []));
  const who = v ? `i:${v.id}` : booking ? `b:${Number(ref)}` : "";
  const pick = who ? (await guestPicksOf(email).catch(() => [])).find((p) => p.who === who) : undefined;
  const picked = pick && !pick.hidden ? rowsIn<{ photo_key: string }>(await db.execute(sql`select photo_key from guest_photos where owner_email = ${email} and who = ${who}`))[0]?.photo_key : "";
  return { email, recId: Number(v?.used_rec) || 0, guest: v?.guest_name || booking?.guest_name || "", photo: picked || (v?.status === "answered" ? v.photo_key : "") || "", episodePicture: false, scheduled: true };
}

async function fileOf(key: string): Promise<Buffer | null> {
  const url = /^https?:\/\//i.test(key) ? key : await signedRecordingUrl(key, 300);
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
}

/** The card for one event, 1280x720, or null. */
export async function eventCard(eventId: number): Promise<Buffer | null> {
  const [ev] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
  if (!ev || !ev.visible || ev.review !== "approved" || !onPublicCalendar(ev) || !showEventCta(ev.occasion)) return null;
  const src = await sourceOf(ev.id);
  if (!src) return null;
  const recs = src.recId ? await line(src.recId, src.email) : [];
  const saved = recs.map((r) => finishedCard(r.episodeEdit).key).find(Boolean) || (src.scheduled ? await cardFromThen(src.email, ev.startAtUtc, src.guest, ev.name) : "");
  const card = saved ? await fileOf(saved) : null;
  if (card) return card;
  // None saved: draw one in the show's own style.
  const preset = JSON.parse((await storage.getSetting(`voiced:${src.email}`)) || "null") as VoicedPreset | null;
  const profile = await storage.getProfileByEmail(src.email);
  if (!preset?.cardBgKey || !profile?.photoUrl) return null;
  const found = recs.length ? (await lookUp([recs[0].id], false)).found.get(recs[0].id) : undefined;
  let photo = found?.photo || src.photo, guest = src.guest.trim();
  for (const r of recs) {
    if (guest) break;
    for (const k of [`cardguest:${r.id}`, `recguest:${r.id}`]) {
      try { guest ||= String((JSON.parse((await storage.getSetting(k)) || "null") as { name?: string } | null)?.name ?? "").trim(); } catch { /* not saved */ }
    }
  }
  // No photo to put beside the host: a picture of the episode, on it now or already on the event, beats a host alone.
  if (!photo || !guest) { photo = ""; if (src.episodePicture || /\/episode-\d+-[\w-]+\.\w+$/.test(ev.imageUrl)) return null; }
  const [background, logo, host, them] = await Promise.all([
    fileOf(preset.cardBgKey), preset.logoKey ? fileOf(preset.logoKey) : null, fileOf(profile.photoUrl), photo ? bytesOf(photo) : null,
  ]);
  if (!background || !host) return null;
  return renderStyledCard({
    background, logo: logo ?? undefined, hostName: preset.hostFull || profile.hostName || "Host", hostPhoto: host,
    ...(them ? { guestName: guest, guestPhoto: them } : {}), footerLeft: preset.footerLeft,
  });
}

/** One drawing for a burst of askers, kept a while: an address with something tacked on gets past the CDN, not past this. */
const KEEP_MS = 10 * 60_000, KEEP_MAX = 60;
const kept = new Map<number, { at: number; jpg: Promise<Buffer | null> }>();
function cardJpg(id: number): Promise<Buffer | null> {
  const had = kept.get(id);
  if (had && Date.now() - had.at < KEEP_MS) return had.jpg;
  const jpg = eventCard(id).then((c) => (c ? sharp(c).jpeg({ quality: 86 }).toBuffer() : null));
  jpg.catch(() => kept.delete(id));
  kept.delete(id);
  if (kept.size >= KEEP_MAX) kept.delete(kept.keys().next().value!);
  kept.set(id, { at: Date.now(), jpg });
  return jpg;
}

export function registerEventCards(app: Express): void {
  app.get("/api/public/event-card/:file", async (req, res) => {
    const none = () => void res.status(404).setHeader("Cache-Control", "public, max-age=60, s-maxage=300").end();
    const m = /^(\d{1,9})\.jpg$/.exec(String(req.params.file ?? ""));
    if (!m) return none();
    try {
      await schemaIsReady();
      const jpg = await cardJpg(Number(m[1]));
      if (!jpg) return none();
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("Cache-Control", "public, max-age=600, s-maxage=3600, stale-while-revalidate=3600");
      res.end(jpg);
    } catch (e) { console.error("[event card] not sent:", (e as Error).message.slice(0, 200)); none(); }
  });
}
