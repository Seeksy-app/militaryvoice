// Guest calendar (Andrew via PM, 24 Dec 2026: "who's coming up, who's in the past… Instead of Your Invitations, we'll just
// say Your Podcast Schedule. In there, you have all drafts, waiting, answered, completed"). One list of every guest: the
// invitations the host sent, the bookings made on their booking page, and the guests who've been on. Pure, so tests run it
// (script/guest-calendar.test.ts); server/guestCalendar.ts reads the rows.
//
// The same person from an invitation and a booking is one row:
//  - a booking made from an invitation's link is that invitation's;
//  - else the same guest (their email, or their full name), when the invitation has no time yet, or one within an hour.
// A booking that was cancelled is no row of its own. An invitation whose booking was cancelled is waiting for a time again.
import type { CalendarKind } from "./booking.js";
import type { ScheduledRow } from "./scheduledActions.js";

/** An invitation, as the host's screens read it (server/guestInvites.ts, inviteView). */
export type GuestInviteView = {
  id: number; guestName: string; guestEmail: string; whenText: string; whenIso: string; zoomLink: string; linkLater: boolean; includeBooking: boolean; note: string; linkedinUrl: string;
  status: "invited" | "answered"; answers: Record<string, string> & { custom?: { q: string; a: string }[] }; questions: string[];
  showId: number | null; hasPhoto: boolean; invitedAt: string; answeredAt: string; answersSeenAt: string; notSent: boolean; usedRec: number;
  briefId: number | null; link: string;
};
export type GuestBookingIn = { id: number; inviteId: number; guestName: string; guestEmail: string; start: string; end: string; note: string; token: string };

export type GuestTab = "waiting" | "answered" | "completed";
/** The host's word on a guest's photo (server/guestPhotoPicks.ts): their own pick, or hidden, when they took one of ours off. */
export type GuestPick = { who: string; at: string; hidden: boolean };
export type GuestRow = {
  /** invite-<id>, or booking-<id> for a booking with no invitation. It's the guest's address too: ?guest=<key>. */
  key: string;
  name: string;
  email: string;
  /** ISO, UTC; "" when there's no time yet. */
  at: string;
  tab: GuestTab;
  /** Under Past: the time has gone by, or a recording already used their answers. */
  past: boolean;
  /** The host's own words for the time, on an old invitation that has no real one. */
  whenText: string;
  invite: GuestInviteView | null;
  /** Bookings still on, that Delete cancels (never a past one: cancelling emails the guest). */
  bookingIds: number[];
  /** What they wrote when they booked. */
  note: string;
  /** What this guest is kept under: "i:12" the invitation, then "b:5" each booking, the newest first. */
  who: string[];
  pick: GuestPick | null;
  briefId: number | null;
  /** The same row as on Podcast → Episodes, for its actions (studio, reschedule, add to Events). null with no coming time. */
  sched: ScheduledRow | null;
};
/** GET /api/host/guest-calendar */
export type GuestCalendar = {
  /** Their booking page's zone, "" when they have none (the screen then uses the browser's). */
  tz: string;
  calendar: { kind: CalendarKind; error: string } | null;
  rows: GuestRow[];
};

const HOUR = 3600_000;
const ROOM_LINK = "/my-studio/join/";
const ms = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : 0; };
const mail = (v: string) => v.trim().toLowerCase();
const fullName = (v: string) => { const n = v.trim().toLowerCase().replace(/\s+/g, " "); return n.includes(" ") ? n : ""; };
const sameGuest = (a: { guestName: string; guestEmail: string }, b: { guestName: string; guestEmail: string }) =>
  (!!mail(a.guestEmail) && mail(a.guestEmail) === mail(b.guestEmail)) || (!!fullName(a.guestName) && fullName(a.guestName) === fullName(b.guestName));

export function buildGuests(i: {
  now: number;
  invites: GuestInviteView[];
  /** Status "booked" only. */
  bookings: GuestBookingIn[];
  /** The rows on Podcast → Episodes (server/scheduledRecordings.ts), for a coming guest's actions. */
  scheduled: ScheduledRow[];
  /** The newest brief looked up for each guest's email: for a booking with no invitation to hold one. */
  briefs: { id: number; guestEmail: string }[];
  picks?: GuestPick[];
  /** The studios made for a guest (server/guestStudio.ts), by who each is for. */
  studios?: { id: string; who: string[] }[];
  /** The guest's own page to move a booking, from its token; "" when the host has no handle yet. */
  moveUrl: (token: string) => string;
  tz: string;
}): GuestRow[] {
  const over = (b: GuestBookingIn) => (ms(b.end) || ms(b.start) + HOUR) <= i.now;
  const mine = new Map<number, GuestBookingIn[]>(i.invites.map((v) => [v.id, []]));
  const loose: GuestBookingIn[] = [];
  for (const b of i.bookings) {
    if (!ms(b.start)) continue;
    if (!b.inviteId) loose.push(b);
    else if (mine.has(b.inviteId)) mine.get(b.inviteId)!.push(b);
    // Its invitation was deleted: the guest is still coming, so they still show. Once it's over, deleting it was the end of it.
    else if (!over(b)) loose.push(b);
  }
  // A booking made without the invitation's link, by the guest that invitation is for. Soonest coming first, so an
  // invitation with no time takes the guest's next one.
  const alone: GuestBookingIn[] = [];
  for (const b of [...loose].sort((x, y) => Number(over(x)) - Number(over(y)) || ms(x.start) - ms(y.start))) {
    const v = i.invites.filter((x) => sameGuest(x, b) && !mine.get(x.id)!.length && (ms(x.whenIso)
      ? Math.abs(ms(x.whenIso) - ms(b.start)) <= HOUR
      // No time on it: only for a booking still ahead when it was sent, so inviting someone back never lands on their last visit.
      : !x.usedRec && !x.whenText && ms(b.start) > ms(x.invitedAt)))
      .sort((x, y) => Number(!!ms(y.whenIso)) - Number(!!ms(x.whenIso)) || y.id - x.id)[0];
    if (v) mine.get(v.id)!.push(b); else alone.push(b);
  }

  const row = (invite: GuestInviteView | null, bs: GuestBookingIn[]): GuestRow => {
    // Booked twice from one link: the last one is the one that counts.
    const b = [...bs].sort((x, y) => ms(y.start) - ms(x.start))[0];
    const t = b ? ms(b.start) : ms(invite?.whenIso ?? "");
    const ended = t ? (b ? over(b) : t + HOUR <= i.now) : (invite?.usedRec ?? 0) > 0;
    const on = bs.filter((x) => !over(x));
    const key = invite ? `invite-${invite.id}` : `booking-${b!.id}`;
    const at = t ? new Date(t).toISOString() : "";
    const email = invite?.guestEmail || b?.guestEmail || "";
    const who = [...(invite ? [`i:${invite.id}`] : []), ...[...bs].sort((x, y) => ms(y.start) - ms(x.start)).map((x) => `b:${x.id}`)];
    const pick = who.map((w) => i.picks?.find((p) => p.who === w)).find(Boolean) ?? null;
    return {
      key, name: invite?.guestName || b?.guestName || "", email, at, past: ended,
      tab: ended ? "completed" : invite?.status === "answered" ? "answered" : "waiting",
      whenText: at ? "" : invite?.whenText ?? "", invite, bookingIds: on.map((x) => x.id), note: b?.note ?? "", who,
      // A photo the guest sent after the host took one off is a new one: it shows.
      pick: pick?.hidden && invite?.hasPhoto && invite.answeredAt > pick.at ? null : pick,
      briefId: invite?.briefId || (email && i.briefs.find((x) => mail(x.guestEmail) === mail(email))?.id) || null,
      sched: at && !ended ? schedOf(invite, on, at, key, who) : null,
    };
  };
  /** Their row on Podcast → Episodes when it has one (it knows the studio it's in), else the same thing made from what's here. */
  const schedOf = (v: GuestInviteView | null, on: GuestBookingIn[], at: string, key: string, who: string[]): ScheduledRow => {
    const same = i.scheduled.find((s) => (v && s.inviteIds.includes(v.id)) || on.some((b) => s.bookingIds.includes(b.id)));
    // "I'll send the Zoom link myself" is on Zoom with no link of ours to open. No link at all, on a booking, is their studio.
    const zoom = !!v && (v.zoomLink ? !v.zoomLink.includes(ROOM_LINK) : v.linkLater);
    const base: ScheduledRow = same ?? {
      key: key.replace("-", ":"), showId: v?.showId ?? null, title: "", guest: "", at, tz: i.tz, state: "scheduled", setupId: null, inviteId: v?.id ?? null,
      where: zoom ? "zoom" : v ? "studio" : "booking", inviteIds: [], bookingIds: [], moveUrl: "", zoomLink: zoom && /^https:\/\//i.test(v!.zoomLink) ? v!.zoomLink : "",
    };
    // Its actions are for this guest alone, whoever else is in that studio session.
    return { ...base, setupId: i.studios?.find((s) => s.who.some((w) => who.includes(w)))?.id ?? base.setupId, where: base.where === "zoom" && !zoom ? "booking" : base.where, inviteIds: v ? [v.id] : [], bookingIds: on.map((b) => b.id), moveUrl: on[0] ? i.moveUrl(on[0].token) : "" };
  };

  return sortGuests([...i.invites.map((v) => row(v, mine.get(v.id)!)), ...alone.map((b) => row(null, [b]))]);
}

/** Coming up, soonest first, then the ones with no time yet (an email that didn't go leads, then new answers, then the newest); then Past, newest first. */
export function sortGuests(rows: GuestRow[]): GuestRow[] {
  const need = (r: GuestRow) => (r.invite?.notSent ? 0 : isNewAnswer(r) ? 1 : 2);
  const last = (r: GuestRow) => r.at || r.invite?.answeredAt || r.invite?.invitedAt || "";
  const coming = rows.filter((r) => !r.past), past = rows.filter((r) => r.past);
  return [
    ...coming.filter((r) => r.at).sort((a, b) => a.at.localeCompare(b.at)),
    ...coming.filter((r) => !r.at).sort((a, b) => need(a) - need(b) || last(b).localeCompare(last(a))),
    ...past.sort((a, b) => last(b).localeCompare(last(a))),
  ];
}
/** Answers the host hasn't opened yet. */
export const isNewAnswer = (r: GuestRow) => r.invite?.status === "answered" && !r.invite.answersSeenAt;

/** What Delete does on this row, in plain words, or null when there's nothing to delete: a past booking with no invitation
 *  can only be cancelled, and that would email the guest about a day that's gone. */
export function deleteGuestLines(r: GuestRow): string[] | null {
  if (!r.invite && !r.bookingIds.length) return null;
  const who = r.name || "Your guest";
  return [
    ...(r.bookingIds.length ? [`${who} gets an email that it's cancelled.`] : []),
    ...(r.invite ? [r.invite.status === "answered" ? "Their answers go too. You can't get them back." : "The link in their invitation stops working."] : []),
    ...(r.past ? ["Your recordings and episodes aren't touched."] : []),
  ];
}
/** The guest an address names: ?guest=invite-7 or booking-50. A booking that joined an invitation opens that one row. */
export function findGuest(rows: GuestRow[], key: string): GuestRow | undefined {
  return rows.find((r) => r.key === key) ?? rows.find((r) => r.bookingIds.some((id) => key === `booking-${id}`));
}
