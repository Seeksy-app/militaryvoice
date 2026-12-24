// The pictures on Guest calendar for guests whose invitation has no photo (Andrew via PM, 24 Dec 2026: "add profile images"): the
// guest's photo saved for their recording, else the picture on their episode. Same account only, read only. Which one is whose is in
// server/guestPhotoMatch.ts. The page asks for these after its list, so a slow or failed look is initials, never a page that waits.
import { sql } from "drizzle-orm";
import type { GuestRow } from "../shared/guestCalendar.js";
import { db } from "./storage.js";
import { copyOf, ownEpisodeArt, recordingPictures } from "./episodePicture.js";
import { stillsOf } from "./guestStills.js";
import { choosePhotos, matchRows, wholeName, type Source } from "./guestPhotoMatch.js";

const rowsIn = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));
const MAX = 3000;
/** A "name" or "guestName" in saved JSON. Read in the database: next to it there can be a whole picture. */
const said = (field: string) => `"${field}":\\s*"((?:[^"\\\\]|\\\\.)*)"`;
const unquote = (v: string | null) => { if (!v) return ""; try { return String(JSON.parse(`"${v}"`)).trim(); } catch { return ""; } };

export async function guestPhotosFor(emailIn: string, rows: GuestRow[]): Promise<Record<string, string>> {
  const email = emailIn.trim().toLowerCase(), need = rows.filter((r) => !r.pick && !r.invite?.hasPhoto && wholeName(r.name));
  if (!email || !need.length) return {};
  const mine = sql`select id from recordings where lower(trim(email)) = ${email} order by id desc limit ${MAX}`;
  const [eps, shows, recs, names] = await Promise.all([
    db.execute(sql`select e.title, e.guest, e.recording_id as rec, e.artwork_url as art, e.published_at as out, e.created_at as made from hosted_episodes e join hosted_shows s on s.id = e.show_id
      where lower(trim(s.email)) = ${email} order by e.id desc limit ${MAX}`).then((r) => rowsIn<{ title: string; guest: string; rec: number | null; art: string; out: string; made: string }>(r)),
    db.execute(sql`select artwork_url as art from hosted_shows where lower(trim(email)) = ${email}`).then((r) => rowsIn<{ art: string }>(r)),
    db.execute(sql`select id, coalesce(egress_id, '') as egress, coalesce(started_at, '') as at, substring(coalesce(episode_edit, '') from ${said("guestName")}::text) as guest from recordings where id in (${mine})`)
      .then((r) => rowsIn<{ id: number; egress: string; at: string; guest: string | null }>(r)),
    db.execute(sql`select split_part(key, ':', 2) as id, substring(value from ${said("name")}::text) as name from site_settings
      where key in (select k || id from (${mine}) r cross join (values ('cardguest:'), ('recguest:')) as p(k))`).then((r) => rowsIn<{ id: string; name: string | null }>(r)),
  ]);
  const known = new Map(recs.map((r) => [Number(r.id), { id: Number(r.id), at: r.at, from: copyOf(r.egress), said: [unquote(r.guest)], tags: [] as string[] }]));
  for (const n of names) known.get(Number(n.id))?.said.push(unquote(n.name));
  for (const r of rows) if (r.invite?.usedRec) known.get(r.invite.usedRec)?.tags.push(r.invite.guestName);
  for (const [id, s] of Array.from((await stillsOf(Array.from(known.keys()))).entries())) known.get(id)?.tags.push(s.name);
  /** A recording with the ones it's a copy of: their names count, and the first of them is when it was recorded. */
  const line = (id: number) => { const l: NonNullable<ReturnType<typeof known.get>>[] = []; for (let r = known.get(id); r && l.length < 6 && !l.includes(r); r = known.get(r.from ?? 0)) l.push(r); return l; };
  const source = (rec: number | null, title: string, guest: string, art: string, at: string): Source => {
    const l = rec ? line(rec) : [], start = l[l.length - 1];
    return { rec: l.length ? rec : null, title, art, at: start?.at || at, first: start?.at ? start.id : 0, said: [guest, ...l.flatMap((r) => r.said)].filter(Boolean), tags: l.flatMap((r) => r.tags).filter(Boolean) };
  };
  const used = new Set(eps.map((e) => Number(e.rec)));
  const all = [
    ...eps.map((e) => source(Number(e.rec) || null, e.title, e.guest, ownEpisodeArt({ artworkUrl: e.art }), e.out || e.made)),
    ...Array.from(known.keys()).filter((id) => !used.has(id)).map((id) => source(id, "", "", "", "")).filter((s) => s.said.length),
  ];
  const look = new Set(matchRows(rows, all).flatMap((m) => m.list).flatMap((s) => (s.rec ? [s.rec] : [])));
  const pics = await recordingPictures(Array.from(look).map((id) => ({ id })));
  const got = choosePhotos(rows, all, new Map(Array.from(pics).map(([id, p]) => [id, p.url])), shows.map((s) => s.art).filter(Boolean));
  return Object.fromEntries(need.flatMap((r) => { const url = got.get(r.key); return url ? [[r.key, url]] : []; }));
}
