import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Share2, BarChart3, Link2 } from "lucide-react";
import { CreatorProfileSections, type Profile } from "@/components/CreatorProfileSections";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, resolveUploadUrl } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { KnowYourWorth } from "@/components/KnowYourWorth";
import { usePodcastSources, PodcastListens } from "@/components/PodcastStats";

/**
 * A podcaster's own analytics, in their dashboard: the same profile panel a
 * brand sees in Discovery, about them. Share, not "Add to list" — this is
 * theirs to send to a sponsor.
 */
interface Mine {
  none?: boolean;
  platform?: string;
  handle?: string;
  partial?: string;
  profile?: Profile;
  card?: { name: string; picture: string; verified?: { show: string } | null; branch?: string } | null;
}

const compact = (n: number | null | undefined) =>
  n == null ? "–" : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n);

export function MyAnalytics({ onConnect, socialSection, navLeft }: { onConnect: () => void; /** The social media analytics, shown as the first section under the name and photo. */ socialSection?: React.ReactNode; /** "On this page" on the left (the Your Discovery sheet and the Analytics page). */ navLeft?: boolean }) {
  const { toast } = useToast();
  const scroller = useRef<HTMLDivElement>(null);
  const q = useQuery<Mine>({
    queryKey: ["/api/host/my-analytics"],
    queryFn: async () => (await apiRequest("GET", "/api/host/my-analytics")).json(),
    staleTime: 10 * 60_000,
    retry: false,
  });
  // Their connected accounts (followers per platform) for Know your worth, and their own photo as the fallback picture.
  const podSources = usePodcastSources();
  const social = useQuery<{ accounts?: { platform: string; username?: string; followers?: number }[] }>({ queryKey: ["/api/host/social"], queryFn: async () => (await apiRequest("GET", "/api/host/social")).json(), staleTime: 5 * 60_000 });
  const mine = useQuery<{ photoUrl?: string }>({ queryKey: ["/api/host/profile"], queryFn: async () => (await apiRequest("GET", "/api/host/profile")).json(), staleTime: 5 * 60_000 });
  const [picFailed, setPicFailed] = useState<string[]>([]);

  if (q.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }
  // Without an account the index can read, the page keeps its shape: Social Media, then Discovery (with what to connect).
  // Straight on the page, like the full view (Andrew, 29 Nov: no page on a page).
  const frame = (discovery: React.ReactNode) => (
    <div data-testid="my-analytics">
      {socialSection && (
        <section className="pb-8" data-testid="my-analytics-social">
          <h2 className="mb-5 flex flex-wrap items-baseline gap-x-3"><span className="text-xl font-semibold tracking-tight">Social Media</span><span className="text-sm text-muted-foreground">how your posts are doing</span></h2>
          {socialSection}
        </section>
      )}
      <section className="border-t border-border py-8" data-testid="profile-group-title">
        <h2 className="flex flex-wrap items-baseline gap-x-3"><span className="text-xl font-semibold tracking-tight">Discovery</span><span className="text-sm text-muted-foreground">your reach and audience, the way a sponsor sees them</span></h2>
        <div className="mt-5">{discovery}</div>
      </section>
    </div>
  );
  // The index failing is not "you haven't connected": say so, and let them try again.
  if (q.error && !q.data?.none) {
    return frame(
      <div className="rounded-2xl border border-dashed border-border p-8 text-center" data-testid="my-analytics-error">
        <BarChart3 className="mx-auto h-8 w-8 text-[#053877]" />
        <p className="mt-3 font-semibold text-foreground">We couldn't read your account just now</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Your accounts are connected. The numbers didn't come back this time, so try again in a moment.</p>
        <Button variant="outline" className="mt-4 rounded-full" onClick={() => void q.refetch()}>Try again</Button>
      </div>,
    );
  }
  if (q.data?.none || !q.data?.profile) {
    const have = (social.data?.accounts ?? []).map((x) => x.platform);
    const names = Array.from(new Set(have)).map((x) => (x === "x" ? "X" : x === "linkedin" ? "LinkedIn" : x.charAt(0).toUpperCase() + x.slice(1)));
    return frame(
      <div className="rounded-2xl border border-dashed border-border p-8 text-center" data-testid="my-analytics-empty">
        <BarChart3 className="mx-auto h-8 w-8 text-[#053877]" />
        {have.length ? (
          <>
            <p className="mt-3 font-semibold text-foreground">Add an account we can read</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              You've connected {names.join(", ")}. Discovery reads Instagram, YouTube, TikTok or X, so connect one of those to see what a sponsor sees: real reach, audience quality, who's watching and where.
            </p>
          </>
        ) : (
          <>
            <p className="mt-3 font-semibold text-foreground">Connect the account you post from</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              We read your Instagram, YouTube, TikTok or X and show you what a sponsor sees: real reach, audience quality, who's watching and where.
            </p>
          </>
        )}
        <Button className="mt-4 gap-1.5 rounded-full" onClick={onConnect}><Link2 className="h-4 w-4" /> Connect accounts</Button>
      </div>,
    );
  }

  const d = q.data;
  const p = d.profile!;
  const id = p.identity;
  const share = async () => {
    const url = `${window.location.origin}/discover?creator=${encodeURIComponent(`${d.platform}:${d.handle}`)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link copied", description: "Send it to a sponsor — anyone can open it." });
    } catch {
      toast({ title: "Copy this link", description: url });
    }
  };

  const shareBtn = (
    <button type="button" onClick={() => void share()} aria-label="Share with a brand" className="inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-card text-sm font-semibold hover:border-[#98a2b3] sm:w-auto sm:px-3.5" data-testid="my-analytics-share">
      <Share2 className="h-4 w-4" /><span className="hidden sm:inline">Share with a brand</span>
    </button>
  );
  // The index's picture links expire after a day or so; when it won't load, their own MilitaryVoices photo stands in.
  const pictures = [id.picture, d.card?.picture, mine.data?.photoUrl].filter((u): u is string => !!u).map((u) => (u.startsWith("/api/") ? u : resolveUploadUrl(u)));
  const picture = pictures.find((u) => !picFailed.includes(u)) ?? "";
  const platformName = d.platform === "youtube" ? "YouTube" : d.platform === "tiktok" ? "TikTok" : d.platform === "x" ? "X" : "Instagram";
  // Who they are: the top of the page, Share on the right. Starts under the floated top bar on phones.
  const header = (
    <div className="flex items-start gap-4 pb-6 pt-1 max-lg:clear-both max-lg:pt-4 sm:gap-5" data-testid="my-analytics-header">
      {picture ? (
        <img key={picture} src={picture} alt="" onError={() => setPicFailed((f) => [...f, picture])} className="h-16 w-16 shrink-0 rounded-full object-cover ring-2 ring-[#F0A71F] ring-offset-2 ring-offset-background sm:h-20 sm:w-20" />
      ) : (
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#053877] text-2xl font-bold text-white ring-2 ring-[#F0A71F] ring-offset-2 ring-offset-background sm:h-20 sm:w-20">{(id.name || d.handle || "?").slice(0, 1).toUpperCase()}</span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <h1 className="text-balance text-2xl font-bold tracking-tight text-[#000741] dark:text-white sm:text-[28px]">{id.name || d.card?.name || d.handle}</h1>
          <BadgeCheck className="h-5 w-5 text-[#F0A71F]" />
        </div>
        <p className="mt-0.5 text-sm">
          <span className="text-[#2563eb] dark:text-[#8ab4f8]">@{d.handle}</span> <span className="whitespace-nowrap text-muted-foreground">· {platformName}</span> <span className="whitespace-nowrap"><span className="text-muted-foreground">· </span><b className="font-semibold">{compact(id.followers)}</b> <span className="text-muted-foreground">{d.platform === "youtube" ? "subscribers" : "followers"}</span></span>
        </p>
        {id.bio && <p className="mt-1.5 line-clamp-2 max-w-2xl text-sm text-muted-foreground">{id.bio}</p>}
        {d.card?.verified?.show && (
          <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#8a5a00] dark:text-[#F0A71F]"><BadgeCheck className="h-3.5 w-3.5" /> Verified on MilitaryVoices · {d.card.verified.show}</p>
        )}
        {d.partial && <p className="mt-2 text-xs text-muted-foreground">Your audience numbers are still being read. Check back later.</p>}
      </div>
      {shareBtn}
    </div>
  );

  // Every connected account, with the full audience data on the one the index read.
  // Typical views are the index's medians (Andrew, 29 Nov: medians, not averages): Reels on Instagram and TikTok,
  // long-form on YouTube. The index rarely has a Shorts median, so Shorts use the average (labelled "average"), and an
  // estimate only when neither is there.
  const yt = d.platform === "youtube";
  const main = { platform: d.platform ?? "", handle: d.handle, followers: id.followers ?? 0, medianViews: (yt ? p.content?.medianViewsLong : p.content?.reelsMedianViews) ?? null, shortsViews: yt ? p.content?.medianViewsShorts ?? null : null, shortsAvgViews: yt ? p.content?.avgViewsShorts ?? null : null };
  const others = (social.data?.accounts ?? []).filter((x) => x.platform !== main.platform && (x.followers ?? 0) > 0).map((x) => ({ platform: x.platform, handle: x.username, followers: x.followers ?? 0 }));
  // The podcast's own rate: downloads for a typical recent episode (the median of the last ten that have any).
  const pod = podSources.map((src) => {
    const counts = (src.data?.episodes ?? []).slice().sort((x, y) => y.published.localeCompare(x.published)).slice(0, 10).map((e) => e.count).filter((n) => n > 0).sort((x, y) => x - y);
    return counts.length ? { name: src.showName || "Your podcast", perEpisode: counts[Math.floor(counts.length / 2)] } : null;
  }).filter(Boolean).sort((x, y) => y!.perEpisode - x!.perEpisode)[0] ?? null;
  const worth = <KnowYourWorth accounts={[main, ...others]} podcast={pod} />;

  // Everything straight on the page and one page scroll (Andrew, 29 Nov: "everything should be on the page… scroll
  // down the page, not the insert"): who they are, Know your worth, Social Media, then the Discovery sections.
  return (
    <div data-testid="my-analytics">
      {header}
      <CreatorProfileSections
        profile={p}
        toolbar={null}
        header={worth}
        cardEngagement={null}
        scrollRoot={scroller}
        onOpenCreator={() => {}}
        similar={null}
        own
        flat={{ headerKey: "know-your-worth", headerTitle: "Know your worth", navLeft }}
        lead={socialSection ? { key: "social", title: "Social Media", sub: "how your posts are doing", body: <div data-testid="my-analytics-social">{socialSection}</div> } : undefined}
      />
    </div>
  );
}
