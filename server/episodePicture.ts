// The one picture an episode has on every page (Andrew, 24 Dec 2026: "make sure that that guest photo is the thumbnail for all
// thumbnails all throughout the website, the mobile, social media bio link, even in the studio"). In this order:
//   own    what the podcaster set for the episode (an upload, or the image in a feed they moved in)
//   guest  the guest's own photo: the one on their Guest Card, the one the host picked for them on Guest calendar
//          (server/guestPhotoPicks.ts), the one the recording was sent in with, or from their invite answers;
//          when only the finished card was kept, the guest cut out of that card; and last, a picture of them we took from the video
//          ourselves (server/guestStills.ts, behind its own switch), once the names on it said which person is the guest
//   none   not in the answer: the page shows the show's cover, as before
// A frame we took from the video without looking at it is never used on a listener's page: half of them cut the guest off or showed
// the host. The podcaster's own screens keep the one they show today when there's nothing better (frames).
//
// Whose photo it is comes from the recording, never from a name in a title: an edited or cleaned copy says which recording it was
// made from (its egress id), and the photo has to be saved on one of those. Not sure: the cover.
//
// Worked out when a page loads. Nothing is written, and the podcast feed still sends only what is in artwork_url.
// The photo is served from /api/public/episode-art/<recording>-<code>.jpg: the code changes with the photo and can't be guessed.
import crypto from "node:crypto";
import type { Express } from "express";
import { sql, type SQL } from "drizzle-orm";
import sharp from "sharp";
import { db, schemaIsReady } from "./storage.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { SITE_ORIGIN } from "./origins.js";
import { guestOffCard } from "./guestCard.js";
import { stillsOf } from "./guestStills.js";
import { pickedGuestPhotos } from "./guestPhotoPicks.js";
import { sameName } from "../agent/guestNames.js";
import { FIT_TOLERANCE } from "../shared/pictureFit.js";

export type PictureFrom = "own" | "guest" | "still";
export type Picture = { url: string; from: PictureFrom };

/** What the podcaster set for this episode, or "" (also for a frame of ours: …episode-<id>-still-…, and the older …episode-<id>-<time>.jpg). */
export function ownEpisodeArt(e: { artworkUrl: string }): string {
  const u = e.artworkUrl || "";
  if (/\/podcast-art\/episode-\d+-own-/.test(u)) return u;
  return /\/podcast-art\/episode-\d+-(still-)?\d+\.jpg$/.test(u) ? "" : u;
}

/** The recording this one is a copy of: CLEAN_<id>, or CLEAN_EDIT_<id>_<time>. */
export const copyOf = (egressId: string | null | undefined): number | null => {
  const m = /^CLEAN_(?:EDIT_)?(\d+)(?:_|$)/.exec(egressId ?? "");
  return m ? Number(m[1]) : null;
};

/** An invite's time and the recording's start this close together are the same interview. */
const SAME_DAY_MS = 12 * 3600_000;
const NOT_NAME = new RegExp("[^\\p{L}\\p{N}]+", "gu");
const plain = (s: unknown) => String(s ?? "").normalize("NFKD").replace(NOT_NAME, "").toLowerCase();
type Invite = { photo: string; name: string; when: string };
export type Saved = {
  startedAt: string;
  /** Its last edit says the host was alone. */
  solo: boolean;
  /** The Guest Card saved on this recording. photo: a storage key, a picture's address, or the picture itself (data:). */
  card?: { name: string; photo: string };
  /** Who it was sent in with. */
  sent?: { name: string; photo: string };
  invites: Invite[];
  /** The guest its last edit names, and the finished card that edit made with their photo on it (a storage key). */
  made?: { name: string; card: string };
};

/** A photo that has to be cut out of a finished card first: this, then the card's storage key. */
const OFF_CARD = "card:";
/** The finished card in a recording's edit, when it has a guest's photo on it. */
export function madeCard(edit: string | null | undefined): { name: string; card: string } | undefined {
  try {
    const v = (JSON.parse(edit || "null") as { voiced?: { guestName?: unknown; guestPhoto?: unknown; cardKey?: unknown } } | null)?.voiced;
    if (!v || v.guestPhoto !== true || typeof v.guestName !== "string" || !v.guestName.trim()) return undefined;
    return typeof v.cardKey === "string" && /^show-assets\/vc-[\w-]+\.png$/.test(v.cardKey) ? { name: v.guestName.trim(), card: v.cardKey } : undefined;
  } catch { return undefined; }
}

/** The guest's photo on one recording, or "". An invite is matched to a recording by its time, so it only counts when that agrees or the host named the same guest. */
export function guestPhotoOn(r: Saved): string {
  if (r.card?.photo) return r.card.photo;
  if (r.solo) return "";
  const named = plain(r.card?.name || r.sent?.name);
  const start = Date.parse(r.startedAt);
  const agrees = (i: Invite) => {
    if (r.card?.name && plain(r.card.name) !== plain(i.name)) return false;
    const off = Math.abs(Date.parse(i.when) - start);
    return off <= SAME_DAY_MS || (!!named && !!r.card?.name && named === plain(i.name));
  };
  // Sent in by the host with the photo. One that came from an invite is held to the invite's own check.
  if (r.sent?.photo && (!r.card?.name || plain(r.card.name) === plain(r.sent.name))) {
    const from = r.invites.find((i) => i.photo === r.sent!.photo);
    if (!/\/gi-\d+-/.test(r.sent.photo) || (from && agrees(from))) return r.sent.photo;
  }
  const fits = r.invites.filter((i) => i.photo && agrees(i));
  if (new Set(fits.map((i) => i.photo)).size === 1) return fits[0].photo;
  // Last: off the card itself, unless the host has named somebody else since.
  return r.made && (!r.card?.name || plain(r.card.name) === plain(r.made.name)) ? OFF_CARD + r.made.card : "";
}

/** Begun this close to the time a guest was due, with nobody else due that day: that guest, though nothing on the recording names them. */
const ON_TIME_MS = 2 * 3600_000;
type Due = { name: string; when: string };
/**
 * The photo the host picked for this recording's guest, or "". A pick belongs to a guest and a time, not to a recording, so:
 * a guest the recording names: a pick under that name, the same day's first; a name written another way only counts on the same day.
 * Nobody named: only on time, and only when nobody else was due that day. Two different photos that fit: neither.
 */
export function pickedFor(o: { name: string; startedAt: string; picks: (Due & { photo: string })[]; due: Due[] }): string {
  const start = Date.parse(o.startedAt), within = (when: string, ms: number) => Math.abs(Date.parse(when) - start) <= ms;
  const one = (l: { photo: string }[]) => { const all = new Set(l.map((p) => p.photo)); return all.size === 1 ? l[0].photo : ""; };
  if (plain(o.name)) {
    const same = o.picks.filter((p) => plain(p.name) === plain(o.name) || (sameName(p.name, o.name) && within(p.when, SAME_DAY_MS))), day = same.filter((p) => within(p.when, SAME_DAY_MS));
    return one(day.length ? day : same);
  }
  const photo = one(o.picks.filter((p) => within(p.when, ON_TIME_MS)));
  const them = o.picks.find((p) => p.photo === photo && within(p.when, ON_TIME_MS));
  return them && !o.due.some((d) => within(d.when, SAME_DAY_MS) && plain(d.name) !== plain(them.name)) ? photo : "";
}

const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));
const listOf = (ids: (number | string)[]): SQL => sql.join(ids.map((i) => sql`${i}`), sql`, `);
const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0 && n < 2 ** 31;
const read = (raw: string | undefined): { name: string; photo: string } | undefined => {
  try {
    const v = JSON.parse(raw || "null") as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return undefined;
    const photo = [v.photo, v.photoKey].find((x): x is string => typeof x === "string" && !!x) ?? "";
    return { name: typeof v.name === "string" ? v.name.trim() : "", photo };
  } catch { return undefined; }
};

type Rec = { id: number; email: string; egress_id: string; started_at: string; solo: boolean; edit: string };
/** Each recording with the ones it's a copy of, itself first. Never across accounts. */
async function lines(ids: number[]): Promise<Map<number, Rec[]>> {
  const known = new Map<number, Rec>();
  let want = Array.from(new Set(ids.filter(whole)));
  for (let i = 0; i < 6 && want.length; i++) {
    // Solo is an edit that says so: a voiced intro with an empty guest name.
    for (const r of rowsIn<Rec>(await db.execute(sql`select id, lower(trim(email)) as email, coalesce(egress_id, '') as egress_id, coalesce(started_at, '') as started_at,
      coalesce(episode_edit, '') ~ '"voiced":' and coalesce(episode_edit, '') ~ '"guestName":""' as solo,
      case when coalesce(episode_edit, '') ~ '"cardKey":' then episode_edit else '' end as edit from recordings where id in (${listOf(want)})`))) known.set(Number(r.id), { ...r, id: Number(r.id) });
    want = Array.from(new Set(Array.from(known.values()).map((r) => copyOf(r.egress_id)).filter((p): p is number => whole(p) && !known.has(p))));
  }
  const out = new Map<number, Rec[]>();
  for (const id of ids) {
    const line: Rec[] = [];
    for (let r = known.get(id); r && line.length < 6 && !line.includes(r) && r.email === (line[0] ?? r).email; r = known.get(copyOf(r.egress_id) ?? 0)) line.push(r);
    if (line.length) out.set(id, line);
  }
  return out;
}

/** What the hosts of these recordings picked on Guest calendar, and everyone due with them, by account. Not read: as if there were none. */
async function picksOf(owners: string[]): Promise<Map<string, { picks: (Due & { photo: string })[]; due: Due[] }>> {
  const out = new Map<string, { picks: (Due & { photo: string })[]; due: Due[] }>();
  try {
    for (const p of await pickedGuestPhotos(owners)) { if (!out.has(p.owner)) out.set(p.owner, { picks: [], due: [] }); out.get(p.owner)!.picks.push(p); }
    if (!out.size) return out;
    const own = listOf(Array.from(out.keys()));
    for (const d of rowsIn<{ owner: string; name: string; at: string }>(await db.execute(sql`select lower(trim(owner_email)) as owner, guest_name as name, when_iso as at from guest_invites where lower(trim(owner_email)) in (${own}) and when_iso <> ''
      union all select lower(trim(host_email)), guest_name, start from bookings where lower(trim(host_email)) in (${own}) and status = 'booked'`))) out.get(d.owner)?.due.push({ name: d.name, when: d.at });
    return out;
  } catch (e) { console.error("[episode picture] picked photos not read:", String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200)); return new Map(); }
}

type Found = { on: number; photo: string };
/** The guest's photo for each of these recordings, and the recording it's saved on. */
const guestsOf = async (ids: number[]): Promise<Map<number, Found>> => (await lookUp(ids)).found;

/**
 * found: as above. open: the ones with no photo of a guest anywhere, where a guest may still be on the video: base, the recording
 * the others are copies of, and the guest's name when the podcaster gave one. Not one the host did alone, or with two names that disagree.
 */
export async function lookUp(ids: number[], stills = true): Promise<{ found: Map<number, Found>; open: Map<number, { base: number; name: string }> }> {
  const out = new Map<number, Found>(), open = new Map<number, { base: number; name: string }>();
  const line = await lines(ids), all = Array.from(new Set(Array.from(line.values()).flat().map((r) => r.id)));
  if (!all.length) return { found: out, open };
  const [settings, invites, taken, picked] = await Promise.all([
    db.execute(sql`select key, value from site_settings where key in (${listOf(all.flatMap((id) => [`cardguest:${id}`, `recguest:${id}`]))})`),
    // The table is made the first time somebody invites a guest.
    db.execute(sql`select used_rec, lower(trim(owner_email)) as owner, guest_name, case when status = 'answered' then photo_key else '' end as photo_key, when_iso from guest_invites where used_rec in (${listOf(all)})`).catch(() => []),
    stills ? stillsOf(all) : new Map<number, { key: string; name: string }>(),
    picksOf(Array.from(new Set(Array.from(line.values()).map((r) => r[0].email)))),
  ]);
  const saved = new Map(rowsIn<{ key: string; value: string }>(settings).map((s) => [s.key, s.value]));
  const asked = rowsIn<{ used_rec: number; owner: string; guest_name: string; photo_key: string; when_iso: string }>(invites);
  for (const [id, recs] of Array.from(line.entries())) {
    let guest = "", said = "", ask = true, unsure = false, alone = false;
    for (const r of recs) {
      const card = read(saved.get(`cardguest:${r.id}`)), sent = read(saved.get(`recguest:${r.id}`)), made = madeCard(r.edit), name = plain(card?.name || made?.name || sent?.name);
      // The copy names one guest and the recording behind it another: not sure, so neither.
      if (guest && name && guest !== name) { ask = false; unsure = true; break; }
      guest ||= name;
      said ||= card?.name || made?.name || sent?.name || "";
      const photo = guestPhotoOn({
        startedAt: r.started_at, solo: r.solo, card, sent, made,
        invites: asked.filter((i) => Number(i.used_rec) === r.id && i.owner === r.email).map((i) => ({ photo: i.photo_key, name: i.guest_name, when: i.when_iso })),
      });
      if (photo) out.set(id, { on: r.id, photo });
      if (photo || r.solo) { ask = false; alone = !photo; break; }
    }
    // The host's pick from Guest calendar comes next after a photo on the Guest Card, so it goes before anything else found above.
    const base = recs[recs.length - 1], theirs = picked.get(base.email);
    if (theirs && !unsure && !alone && !recs.some((r) => read(saved.get(`cardguest:${r.id}`))?.photo)) {
      const from = asked.filter((i) => Number(i.used_rec) === base.id && i.owner === base.email && plain(i.guest_name) && Math.abs(Date.parse(i.when_iso) - Date.parse(base.started_at)) <= SAME_DAY_MS);
      const invited = new Set(from.map((i) => plain(i.guest_name))).size === 1 ? from[0].guest_name : "";
      const photo = pickedFor({ name: said || invited, startedAt: base.started_at, ...theirs });
      if (photo) { out.set(id, { on: id, photo }); ask = false; }
    }
    if (!ask) continue;
    open.set(id, { base: recs[recs.length - 1].id, name: said });
    // Named by the host since we looked, and it's somebody else: not them.
    const still = recs.find((r) => { const s = taken.get(r.id); return !!s && (!said || !s.name || sameName(said, s.name)); });
    if (still) out.set(id, { on: still.id, photo: taken.get(still.id)!.key });
  }
  return { found: out, open };
}

/** The number at the front goes up when the picture is drawn differently, so an address kept for a day is never the old drawing. */
const code = (rec: number, photo: string) => crypto.createHmac("sha256", `${process.env.SESSION_SECRET ?? "mv"}:episode-art`).update(`2:${rec}:${photo}`).digest("hex").slice(0, 24);
const addressOf = (g: { on: number; photo: string }) => `${SITE_ORIGIN}/api/public/episode-art/${g.on}-${code(g.on, g.photo)}.jpg`;

/** For a list of recordings (the studio's Most recent). One that isn't in the answer has no guest picture. A failed look is no picture, never a failed page. */
export async function recordingPictures(recs: { id: number }[]): Promise<Map<number, Picture>> {
  const out = new Map<number, Picture>();
  if (!recs.length) return out;
  try {
    await schemaIsReady();
    for (const [id, g] of Array.from((await guestsOf(recs.map((r) => r.id))).entries())) out.set(id, { url: addressOf(g), from: "guest" });
  } catch (e) { console.error("[episode picture] not looked up:", String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200)); }
  return out;
}

/**
 * For a list of episodes, by episode id. One that isn't in the answer shows the show's cover.
 * frames: only for the podcaster's own signed-in screens (PM, 24 Dec 2026): with no picture of their own and no guest photo, the
 * frame from the video they see there today stays, so no row turns into the cover. Never for a page a listener can open.
 */
export async function episodePictures(eps: { id: number; recordingId: number | null; artworkUrl: string }[], frames = false): Promise<Map<number, Picture>> {
  const out = new Map<number, Picture>(), rest: { id: number; rec: number }[] = [];
  for (const e of eps) {
    const own = ownEpisodeArt(e);
    if (own) out.set(e.id, { url: own, from: "own" });
    else if (e.recordingId) rest.push({ id: e.id, rec: e.recordingId });
  }
  const got = await recordingPictures(rest.map((r) => ({ id: r.rec })));
  for (const r of rest) { const p = got.get(r.rec); if (p) out.set(r.id, p); }
  if (frames) for (const e of eps) if (!out.has(e.id) && e.artworkUrl) out.set(e.id, { url: e.artworkUrl, from: "still" });
  return out;
}

/**
 * Square, with nobody cut: a tall photo loses its foot, never its top. A wide one is shown whole on a soft copy of itself: what a
 * podcaster saves as the guest's photo can be a poster or a book cover, and cutting its sides took half of one guest's face
 * (24 Dec 2026). The same rule as the websites' (shared/pictureFit.ts).
 */
export async function squarePhoto(buf: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(buf).rotate().flatten({ background: "#ffffff" }).toBuffer({ resolveWithObject: true });
  const wide = info.width > info.height * (1 + FIT_TOLERANCE);
  const side = Math.min(1400, Math.max(400, wide ? info.width : Math.min(info.width, info.height)));
  if (!wide) return sharp(data).resize(side, side, { fit: "cover", position: info.height >= info.width ? "top" : "centre" }).jpeg({ quality: 88 }).toBuffer();
  const whole = await sharp(data).resize(side, side, { fit: "inside" }).png().toBuffer();
  const soft = await sharp(await sharp(data).resize(100, 100, { fit: "cover" }).blur(6).png().toBuffer()).resize(side, side).modulate({ brightness: 0.75 }).png().toBuffer();
  return sharp(soft).composite([{ input: whole, gravity: "centre" }]).jpeg({ quality: 88 }).toBuffer();
}

const MAX = 25 * 1024 * 1024;
export async function bytesOf(photo: string): Promise<Buffer | null> {
  if (photo.startsWith(OFF_CARD)) { const card = await bytesOf(photo.slice(OFF_CARD.length)); return card ? guestOffCard(card) : null; }
  const inline = /^data:image\/[\w.+-]+;base64,/.exec(photo);
  if (inline) return Buffer.from(photo.slice(inline[0].length), "base64");
  // Only our own storage: an address somebody typed is never fetched from here.
  if (!/^[\w-]+\/[\w./-]+$/.test(photo) || photo.includes("..")) return null;
  const r = await fetch(await signedRecordingUrl(photo, 300), { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length <= MAX ? buf : null;
}

export function registerEpisodePictures(app: Express): void {
  app.get("/api/public/episode-art/:file", async (req, res) => {
    const none = () => void res.status(404).setHeader("Cache-Control", "no-store").end();
    const m = /^(\d{1,9})-([0-9a-f]{24})\.jpg$/.exec(String(req.params.file ?? ""));
    if (!m) return none();
    try {
      await schemaIsReady();
      const g = (await guestsOf([Number(m[1])])).get(Number(m[1]));
      if (!g || g.on !== Number(m[1]) || code(g.on, g.photo) !== m[2]) return none();
      const buf = await bytesOf(g.photo);
      if (!buf) return none();
      const jpg = await squarePhoto(buf);
      res.setHeader("Content-Type", "image/jpeg");
      // A day: a photo that's changed has another address, and one that's taken off is gone the next day.
      res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
      res.end(jpg);
    } catch (e) { console.error("[episode picture] not sent:", (e as Error).message.slice(0, 200)); none(); }
  });
}
