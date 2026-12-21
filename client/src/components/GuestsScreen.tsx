// Guests (Andrew, 18 Dec 2026: "Yes, build it" on the new nav). The three guest jobs that were tabs on Podcast, each its
// own page under Guests in the nav: Invite a guest, Find guests (was Book a guest) and Be a guest. They work with no
// podcast set up here too: the invite needs no show, and the finders don't. The booking page is set up in Integrations
// since 18 Dec (Andrew: "I had a hard time finding the calendar settings").
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { smartLinkShow } from "@/lib/showName";
import { GuestInvites } from "@/components/GuestInvites";
import { GuestFinder, ShowFinder, INVITE_KEY } from "@/components/DiscoverPodcasts";

type Show = { id: number; title: string; category?: string | null; subcategory?: string | null };
type Resp = { shows: { show: Show }[] };

export type GuestsView = "invite" | "find" | "be";

// Invite a guest has its own heading; the two finders get the page's name (their cards say what each one does).
const TITLE: Record<GuestsView, string> = { invite: "", find: "Find guests", be: "Be a guest" };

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
    <section className="pb-24 pt-6" data-testid={`guests-${view}`}>
      {TITLE[view] && <h1 className="mb-5 text-balance text-xl font-bold text-foreground">{TITLE[view]}</h1>}
      <div>
        {view === "invite" && <GuestInvites prefill={prefill} shows={shows.map((x) => ({ id: x.id, title: x.title }))} showId={main?.id} />}
        {view === "find" && <GuestFinder showTitle={first?.title ?? ""} onInvite={onInvite} />}
        {view === "be" && <ShowFinder topics={[first?.category, first?.subcategory].filter(Boolean) as string[]} />}
      </div>
    </section>
  );
}
