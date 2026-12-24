// What Invite a guest and Guest calendar share.
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import type { GuestCalendar as Data, GuestRow } from "@shared/guestCalendar";

export const GUEST_CALENDAR = "/host/dashboard/guest-calendar";
export const GUESTS_KEY = ["/api/host/guest-calendar"];
export const PHOTOS_KEY = ["/api/host/guest-calendar/photos"];
export function useGuestCalendar() {
  return useQuery<Data>({ queryKey: GUESTS_KEY, queryFn: async () => (await apiRequest("GET", GUESTS_KEY[0])).json() });
}

/** A guest's picture: the one the host picked, else the one on their invitation, else one we already have of them, from their recording or episode. "" for initials. */
export function useGuestPhoto(r: GuestRow): string {
  const own = !!r.pick || !!r.invite?.hasPhoto;
  const { data } = useQuery<Record<string, string>>({ queryKey: PHOTOS_KEY, queryFn: async () => (await apiRequest("GET", PHOTOS_KEY[0])).json(), enabled: !own, retry: false, staleTime: 5 * 60_000 });
  if (r.pick) return r.pick.hidden ? "" : `${PHOTOS_KEY[0]}/${r.key}?v=${encodeURIComponent(r.pick.at)}`;
  return own ? `/api/host/guest-invites/${r.invite!.id}/photo` : data?.[r.key] ?? "";
}

/** Where the booking page and calendar are set up: Guests → Booking page (22 Dec; Integrations from 18 Dec). */
export const BOOKING_SETUP_HREF = "/host/dashboard/booking-page#calendar";

/** Where the interview is recorded or goes out live (Andrew, 25 Nov): our studio first, then Zoom, then the tools that stream in. */
export type Where = "studio" | "zoom" | "streamyard" | "restream" | "obs" | "booth";
/** An invitation saved before it's sent (Andrew, 21 Dec 2026: "the ability to save a draft invite"). Saved just as typed. */
export type Draft = { id: number; showId: number | null; guestName: string; guestEmail: string; linkedin: string; where: Where | ""; bookingId: number | null; whenIso: string; zoomLink: string; linkLater: boolean; note: string; questions: string[]; includeBooking: boolean; /** It's on its way right now, from another tab. */ sending?: boolean; briefId: number | null; updatedAt: string };
/** "name@gmail.om" and the like: a big mail provider with the wrong ending. Returns the fixed address, or "". */
export const typoFix = (email: string) => {
  const m = email.trim().toLowerCase().match(/^([^@\s]+)@(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn)\.([a-z]+)$/);
  return m && m[3] !== "com" ? `${m[1]}@${m[2]}.com` : "";
};

export const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
