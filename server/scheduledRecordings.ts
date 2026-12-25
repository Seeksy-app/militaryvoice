// "Scheduled" on Podcast → Episodes (Andrew via PM, 21 Dec 2026: "when a podcast is scheduled, either by an invite or inside
// the studio, let's add this to the Podcast episodes as Scheduled, and also on the Studio card").
//
// No new table: the rows are read from what already holds a time.
//  - a studio session: a saved studio with a time (studioSetups.ts, a linked event's time winning);
//  - an invite with a time (guest_invites.when_iso), in their studio or on Zoom;
//  - a booking-page booking (bookings), when it isn't tied to an invite (one that is carries its time on the invite).
// One row per recording: an invite and a studio session that point at the same recording are one row (the studio's own,
// with the guest's name). Host only, read only. Never in the feed, the show website or the SmartLink.
//
// Rules: a row sits under its show (the session's own, the invite's, else the show the studio is named for; with two
// shows and no way to tell, under each). Once a recording of theirs starts near the time, the row goes (the draft
// episode the package makes replaces it). Past the time with nothing recorded it reads "Not recorded yet" for 24 hours,
// then drops off.
import { and, eq, gt, gte, ne } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { bookingPages, bookings, recordings } from "../shared/schema.js";
import { db, storage } from "./storage.js";
import { ownerShows, showFor, studioShow, type Show } from "./hostShows.js";
import { scheduledSetupsOf } from "./studioSetups.js";
import { liveHandleOf } from "./livePage.js";

export type ScheduledRow = {
  /** setup:<id> | invite:<id> | booking:<id> */
  key: string;
  /** The show it sits under; null when the host has several and nothing says which (the caller shows it under each). */
  showId: number | null;
  title: string;
  /** The guest's name when known, else "". */
  guest: string;
  /** ISO, UTC. */
  at: string;
  /** The zone to read it in (the session's own, else the booking page's, else Eastern). */
  tz: string;
  /** scheduled, or missed: past the time with nothing recorded, kept for 24 hours. */
  state: "scheduled" | "missed";
  /** Their studio's saved row, so a click can open that studio. */
  setupId: string | null;
  /** The invite, so a click without a studio can open it on Guests. */
  inviteId: number | null;
  where: "studio" | "zoom" | "booking";
  /** Every invitation this row stands for (the row's delete takes them all), and its booking-page bookings. */
  inviteIds: number[];
  bookingIds: number[];
  /** The guest's own page to move a booking (/<handle>/book/b/<token>), when there is a booking; else "". */
  moveUrl: string;
  /** A Zoom row's meeting link (https only), else "". */
  zoomLink: string;
  /** Internal: the first booking's token, turned into moveUrl by scheduledFor. Never sent. */
  bookingToken?: string;
};

export type SetupIn = { id: string; name: string; showId: number | null; scheduledAt: string; tz: string | null; /** Made for this guest (guestStudio.ts): theirs alone, never another guest's an hour away. */ guest?: { who: string[]; name: string } | null };
export type InviteIn = { id: number; guestName: string; whenIso: string; showId: number; studioSetup: string; zoomLink: string; usedRec?: number };
export type BookingIn = { id: number; guestName: string; start: string; inviteId: number; token?: string };
export type RecordingIn = { startedAt: string };
export type BuildIn = {
  now: number;
  shows: Show[];
  /** The show the host's profile and studio are named for, when that tells (else null). */
  nameShow: Show | null;
  /** The show their studio is set to, for a studio row with no show of its own. */
  studioShowId: number | null;
  setups: SetupIn[];
  invites: InviteIn[];
  bookings: BookingIn[];
  bookingTz: string;
  recordings: RecordingIn[];
};

const HOUR = 3600_000;
/** An invite with no studio belongs to a studio session scheduled within this long of it (the Next guest rule). */
const SAME_SESSION = HOUR;
/** A recording that started this far before, or this long after, the time counts as that recording. */
const BEFORE = 90 * 60_000;
const AFTER = 12 * HOUR;
/** A missed row stays this long. */
const KEEP_MISSED = 24 * HOUR;
const DEFAULT_TZ = "America/New_York";
const ROOM_LINK = "/my-studio/join/";
const MAX_ROWS = 30;

/** Two names for one show? Case, a leading "The", apostrophes and spacing don't count (client/src/lib/showName.ts, the invite form). */
export const showKey = (t: string) => String(t ?? "").toLowerCase().replace(/['\u2018\u2019`]/g, "").replace(/^\s*the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
/** The first of their shows named by the first of `names` that matches one. */
export function showByName(shows: Show[], ...names: (string | null | undefined)[]): Show | null {
  for (const n of names) { const k = showKey(n ?? ""); const hit = k ? shows.find((x) => showKey(x.title) === k) : undefined; if (hit) return hit; }
  return null;
}
const ms = (iso: string) => Date.parse(iso);
const sane = (iso: string) => Number.isFinite(ms(iso));

/** Pure: the rows, from what was read. Tested in script/scheduled-recordings.test.ts. */
export function buildScheduled(i: BuildIn): ScheduledRow[] {
  const showIds = new Set(i.shows.map((s) => s.id));
  /** The first show id that's one of theirs, else the only show, else null (unknown). */
  const pick = (...ids: (number | null | undefined)[]): number | null => {
    const hit = ids.find((id) => !!id && showIds.has(id));
    if (hit) return hit;
    return i.shows.length === 1 ? i.shows[0].id : null;
  };
  const recorded = (at: number) => i.recordings.some((r) => { const t = ms(r.startedAt); return Number.isFinite(t) && t >= at - BEFORE && t <= at + AFTER; });
  const live = (at: number) => at > i.now ? "scheduled" as const : at > i.now - KEEP_MISSED ? "missed" as const : null;

  const out: ScheduledRow[] = [];
  const claimed = new Set<number>();

  // Studio sessions first: each takes the invite that is for it.
  for (const s of i.setups) {
    if (!sane(s.scheduledAt)) continue;
    const at = ms(s.scheduledAt);
    const state = live(at);
    if (!state || recorded(at)) { for (const v of i.invites) if (v.studioSetup === s.id) claimed.add(v.id); continue; }
    const mine = i.invites
      .filter((v) => v.whenIso && sane(v.whenIso) && (s.guest ? v.studioSetup === s.id || s.guest.who.includes(`i:${v.id}`) : v.studioSetup ? v.studioSetup === s.id : Math.abs(ms(v.whenIso) - at) <= SAME_SESSION))
      .sort((a, b) => Math.abs(ms(a.whenIso) - at) - Math.abs(ms(b.whenIso) - at));
    for (const v of mine) claimed.add(v.id);
    out.push({
      key: `setup:${s.id}`, showId: pick(s.showId, mine[0]?.showId, i.studioShowId), title: s.name, guest: mine[0]?.guestName || s.guest?.name || "",
      at: new Date(at).toISOString(), tz: s.tz || i.bookingTz || DEFAULT_TZ, state, setupId: s.id, inviteId: mine[0]?.id ?? null, where: "studio",
      inviteIds: mine.map((v) => v.id), bookingIds: [], moveUrl: "", zoomLink: "",
    });
  }

  // Invites that no studio session holds.
  for (const v of i.invites) {
    if (claimed.has(v.id) || !v.whenIso || !sane(v.whenIso) || v.usedRec) continue;
    // A Radio booth invite is a Radio show, not a recording of theirs.
    if (v.zoomLink.includes("/booth/")) continue;
    const at = ms(v.whenIso);
    const state = live(at);
    if (!state || recorded(at)) continue;
    out.push({
      key: `invite:${v.id}`, showId: pick(v.showId, i.studioShowId, i.nameShow?.id), title: v.guestName ? `Recording with ${v.guestName}` : "Recording", guest: v.guestName,
      at: new Date(at).toISOString(), tz: i.bookingTz || DEFAULT_TZ, state, setupId: null, inviteId: v.id, where: v.zoomLink.includes(ROOM_LINK) ? "studio" : "zoom",
      inviteIds: [v.id], bookingIds: [], moveUrl: "", zoomLink: !v.zoomLink.includes(ROOM_LINK) && /^https:\/\//i.test(v.zoomLink.trim()) ? v.zoomLink.trim() : "",
    });
  }

  // A booking tied to an invitation moves and cancels with that invitation's row.
  for (const b of i.bookings) {
    if (!b.inviteId) continue;
    const row = out.find((x) => x.inviteIds.includes(b.inviteId));
    if (row) { row.bookingIds.push(b.id); if (!row.bookingToken && b.token) row.bookingToken = b.token; }
  }

  // Booking-page bookings with no invite behind them (one with an invite already shows its time through the invite).
  for (const b of i.bookings) {
    if (b.inviteId || !sane(b.start)) continue;
    const at = ms(b.start);
    const state = live(at);
    if (!state || recorded(at)) continue;
    // A booking within an hour of a row above is that recording (the Next guest rule): it names the guest if the row has none.
    const own = i.setups.find((x) => x.guest?.who.includes(`b:${b.id}`));
    const same = (own && out.find((x) => x.setupId === own.id)) || out.find((x) => Math.abs(ms(x.at) - at) <= SAME_SESSION && (!x.guest || x.guest === b.guestName));
    if (same) { if (!same.guest) same.guest = b.guestName; same.bookingIds.push(b.id); if (!same.bookingToken && b.token) same.bookingToken = b.token; continue; }
    out.push({
      key: `booking:${b.id}`, showId: pick(i.studioShowId, i.nameShow?.id), title: b.guestName ? `Recording with ${b.guestName}` : "Recording", guest: b.guestName,
      at: new Date(at).toISOString(), tz: i.bookingTz || DEFAULT_TZ, state, setupId: null, inviteId: null, where: "booking",
      inviteIds: [], bookingIds: [b.id], moveUrl: "", zoomLink: "", bookingToken: b.token,
    });
  }

  // Soonest first; a missed one sits just under the coming ones, newest miss first.
  const coming = out.filter((x) => x.state === "scheduled").sort((a, b) => a.at.localeCompare(b.at));
  const missed = out.filter((x) => x.state === "missed").sort((a, b) => b.at.localeCompare(a.at));
  return [...coming, ...missed].slice(0, MAX_ROWS);
}

const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));

/** The host's rows, read from the database. A failure to read any one source leaves it out; the list never breaks the page. */
export async function scheduledFor(emailIn: string): Promise<ScheduledRow[]> {
  const email = emailIn.trim().toLowerCase();
  const shows = await ownerShows(email);
  if (!shows.length) return [];
  const now = Date.now();
  const since = new Date(now - KEEP_MISSED - AFTER).toISOString();

  const sched = await scheduledSetupsOf(email).catch(() => null);
  const setups: SetupIn[] = (sched?.setups ?? []).map((x) => ({ id: x.id, name: x.name, showId: x.showId, scheduledAt: x.scheduledAt, tz: x.tz, guest: x.guest }));
  const profile = await storage.getProfileByEmail(email).catch(() => undefined);
  // The studio's show: the one picked, else matched by name (the studio's, then their SmartLink's show name, leniently).
  const studioShowId = sched ? (await studioShow(email, sched.studioId, sched.studioName).catch(() => null))?.id ?? showByName(shows, sched.studioName, profile?.podcastName)?.id ?? null : null;

  const invites: InviteIn[] = (await db.execute(sql`select id, guest_name, when_iso, show_id, studio_setup, zoom_link, used_rec from guest_invites where owner_email=${email} and when_iso <> '' and when_iso > ${since}`).then(rows).catch(() => []))
    .map((r) => ({ id: Number(r.id), guestName: String(r.guest_name ?? ""), whenIso: String(r.when_iso ?? ""), showId: Number(r.show_id ?? 0), studioSetup: String(r.studio_setup ?? ""), zoomLink: String(r.zoom_link ?? ""), usedRec: Number(r.used_rec ?? 0) }));

  const [page] = await db.select({ tz: bookingPages.tz }).from(bookingPages).where(eq(bookingPages.email, email)).limit(1).catch(() => []);
  const booked: BookingIn[] = (await db.select().from(bookings).where(and(eq(bookings.hostEmail, email), eq(bookings.status, "booked"), gt(bookings.end, since))).catch(() => []))
    .map((b) => ({ id: b.id, guestName: b.guestName, start: b.start, inviteId: b.inviteId, token: b.token }));

  const recs: RecordingIn[] = (await db.select({ startedAt: recordings.startedAt }).from(recordings)
    .where(and(eq(recordings.email, email), ne(recordings.status, "Failed"), eq(recordings.libraryHidden, false), gte(recordings.startedAt, since))).catch(() => []))
    .map((r) => ({ startedAt: r.startedAt }));

  const nameShow = showByName(shows, profile?.podcastName) ?? await showFor(email, "", profile?.podcastName).catch(() => null);

  const built = buildScheduled({ now, shows, nameShow, studioShowId, setups, invites, bookings: booked, bookingTz: page?.tz ?? "", recordings: recs });
  // The guest's own page to move a booking, from the host's live handle (booking.ts: /<handle>/book/b/<token>).
  const handle = built.some((r) => r.bookingToken) ? await liveHandleOf(email, false).catch(() => "") : "";
  return built.map(({ bookingToken, ...r }) => ({ ...r, moveUrl: handle && bookingToken ? `/${handle}/book/b/${bookingToken}` : "" }));
}
