// Co-hosts in My Studio (Andrew, 22 Dec 2026: "we need to allow the host to add a co-host." "A co-host can see all of
// the studio functionality."). The plain rules; the server side is server/studioCohost.ts.

/** One co-host seat: the guest the host made co-host, and the key their browser uses for the host's studio routes. */
export type CohostSeat = { identity: string; name: string; key: string; at: string; used: string };

/** At most this many co-hosts in one studio at a time. */
export const MAX_COHOSTS = 4;
/** A seat nobody has used for this long is over (a weekly show makes its co-host again each week). */
export const COHOST_IDLE_MS = 12 * 3600_000;
/** How often a seat's "last used" time is written while it's in use. */
export const COHOST_TOUCH_MS = 5 * 60_000;

/** Only a guest can be made co-host: the host is always the host, and an extra camera is a camera. */
export const isGuestIdentity = (identity: string) => /^guest-[a-z0-9]+$/i.test(identity);

/** The header a co-host's browser sends: "<studioId>.<secret>". Null when it isn't one. */
export function parseCohostKey(raw: unknown): { studioId: number; key: string } | null {
  const m = /^(\d{1,9})\.([A-Za-z0-9_-]{20,64})$/.exec(String(raw ?? "").trim());
  return m ? { studioId: Number(m[1]), key: m[0] } : null;
}

/** The seats still good at nowMs. */
export const liveSeats = (seats: CohostSeat[], nowMs: number) =>
  seats.filter((s) => isGuestIdentity(s.identity) && nowMs - Date.parse(s.used || s.at) < COHOST_IDLE_MS);
