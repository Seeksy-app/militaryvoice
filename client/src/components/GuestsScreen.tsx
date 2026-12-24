// Guests (Andrew, 18 Dec 2026: "Yes, build it" on the new nav). The three guest jobs that were tabs on Podcast, each its
// own page under Guests in the nav: Invite a guest, Find guests (was Book a guest) and Be a guest. They work with no
// podcast set up here too: the invite needs no show, and the finders don't. The booking page has its own page here,
// Booking page, next to Invite a guest (22 Dec, Andrew via PM: "Add Booking Page settings to under Guests"); it was in
// Integrations from 18 Dec. Guest calendar (24 Dec) is everyone they've invited or who booked, in one list.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { smartLinkShow } from "@/lib/showName";
import { GuestInvites } from "@/components/GuestInvites";
import { GuestCalendar } from "@/components/GuestCalendar";
import { BookingSetup } from "@/components/booking/BookingSetup";
import { GuestFinder, ShowFinder, INVITE_KEY } from "@/components/DiscoverPodcasts";

type Show = { id: number; title: string; category?: string | null; subcategory?: string | null };
type Resp = { shows: { show: Show }[] };

export type GuestsView = "invite" | "calendar" | "booking" | "find" | "be";

// Invite a guest and Guest calendar have their own headings; the two finders get the page's name (their cards say what each one does).
const TITLE: Record<GuestsView, string> = { invite: "", calendar: "", booking: "Booking page", find: "Find guests", be: "Be a guest" };

export function GuestsScreen({ view, onInvite }: { view: GuestsView; /** Find guests → Invite to my show: open Invite a guest. */ onInvite: () => void }) {
  const q = useQuery<Resp>({ queryKey: ["/api/host/hosting"], queryFn: async () => (await apiRequest("GET", "/api/host/hosting")).json() });
  const shows = (q.data?.shows ?? []).map((x) => x.show);
  const first = shows[0];
  // Invite a guest starts on their SmartLink's show when they have two or more (Riccoh, 21 Dec: it started on Devil Dawg).
  const profile = useQuery<{ podcastName?: string } | null>({ queryKey: ["/api/host/profile"], retry: false });
  const main = smartLinkShow(shows, profile.data?.podcastName);
  // Invite to my show (from Find guests, or a profile in Search profiles) leaves the person in the session: their name,
  // and their email if it was found. n refills the same person.
  const [prefill, setPrefill] = useState<{ name: string; email: string; n: number } | undefined>(undefined);
  useEffect(() => {
    if (view !== "invite") return;
    let p: { name?: string; email?: string } | null = null;
    try { p = JSON.parse(sessionStorage.getItem(INVITE_KEY) || "null"); sessionStorage.removeItem(INVITE_KEY); } catch { p = null; }
    if (p?.name) setPrefill((x) => ({ name: p!.name!, email: p!.email ?? "", n: (x?.n ?? 0) + 1 }));
  }, [view]);
  return (
    <section className="pb-24" data-testid={`guests-${view}`}>
      {TITLE[view] && <h1 className="mb-5 text-balance text-xl font-bold text-foreground">{TITLE[view]}</h1>}
      <div>
        {view === "invite" && <GuestInvites prefill={prefill} shows={shows.map((x) => ({ id: x.id, title: x.title }))} showId={main?.id} />}
        {view === "calendar" && <GuestCalendar />}
        {view === "booking" && (
          <>
            <p className="-mt-3 mb-4 max-w-2xl text-sm text-muted-foreground [text-wrap:pretty]">Guests pick a time you're free. Busy times in your calendar come off.</p>
            <div className="overflow-hidden rounded-2xl border border-border bg-card" id="calendar">
              <BookingSetup />
            </div>
          </>
        )}
        {view === "find" && <GuestFinder showTitle={first?.title ?? ""} onInvite={onInvite} />}
        {view === "be" && <ShowFinder topics={[first?.category, first?.subcategory].filter(Boolean) as string[]} />}
      </div>
    </section>
  );
}
