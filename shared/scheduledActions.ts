// What the icons on a scheduled recording do (client/src/components/ScheduledActions.tsx), kept here so tests can run it.
export type ScheduledRow = {
  key: string; showId: number | null; title: string; guest: string; at: string; tz: string;
  state: "scheduled" | "missed"; setupId: string | null; inviteId: number | null; where: "studio" | "zoom" | "booking";
  /** Every invitation and booking-page booking this row stands for. */
  inviteIds: number[]; bookingIds: number[];
  /** The guest's own page to move a booking, and a Zoom row's meeting link. "" when there is none. */
  moveUrl: string; zoomLink: string;
};

/** What a row's Delete does, in plain words (shown in the confirm). Only what will really happen is listed. */
export function deleteLines(r: ScheduledRow): string[] {
  const who = r.guest || "Your guest";
  return [
    ...(r.bookingIds.length ? [`${who} gets an email that it's cancelled.`] : []),
    ...(r.inviteIds.length ? ["The invitation comes off your Guest calendar."] : []),
    ...(r.setupId ? ["Your studio stays; only its time is cleared."] : []),
    "Your recordings and episodes aren't touched.",
  ];
}

/** Where the Invite or Reschedule icon goes. Invite: Guests with the form filled in. Reschedule: the booking's move page,
 *  else that guest on Guest calendar. */
export function inviteHref(r: ScheduledRow): { label: "Invite" | "Reschedule"; href: string; newTab: boolean } {
  if (r.bookingIds.length && r.moveUrl) return { label: "Reschedule", href: r.moveUrl, newTab: true };
  if (r.inviteIds.length) return { label: "Reschedule", href: `/host/dashboard/guest-calendar?guest=invite-${r.inviteId ?? r.inviteIds[0]}`, newTab: false };
  if (r.bookingIds.length) return { label: "Reschedule", href: `/host/dashboard/guest-calendar?guest=booking-${r.bookingIds[0]}`, newTab: false };
  const q = new URLSearchParams({ newInvite: "1", ...(r.showId ? { show: String(r.showId) } : {}), when: r.at });
  return { label: "Invite", href: `/host/dashboard/guests?${q.toString()}`, newTab: false };
}
