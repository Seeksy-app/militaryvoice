import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SocialPlatform } from "@shared/schema";
import { AlertCircle, BarChart3, Check, ChevronDown, Code2, Copy, ExternalLink, Podcast, Rss, Settings2, Share2, Star, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PlatformIcon, platformColor, platformLabel } from "@/components/SocialIcons";
import { useRadioSwitch } from "@/lib/radioSwitch";
import { apiRequest } from "@/lib/queryClient";

/**
 * Podcast → RSS & Distribution (Andrew's approved picture, 24 Dec 2026): the feed on top, then where the show goes.
 * The apps themselves, their steps and saved links stay in PodcastHosting.tsx (Directories). Everything here reads what is
 * really true today; what we don't have yet says "Planned" and has nothing to press.
 */

const NAVY = "bg-[#053877] text-white hover:bg-[#0a4a99]";

/** A plain status word with a dot: never a pill. */
export function StatusWord({ tone, children, title, testId }: { tone: "live" | "wait" | "off"; children: ReactNode; title?: string; testId?: string }) {
  return (
    <span className={`inline-flex items-start gap-1.5 text-xs font-medium ${tone === "live" ? "text-emerald-700 dark:text-emerald-400" : tone === "wait" ? "text-[#8a5a00] dark:text-[#F0A71F]" : "text-muted-foreground"}`} title={title} data-testid={testId}>
      <span className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${tone === "live" ? "bg-emerald-600" : tone === "wait" ? "bg-[#F0A71F]" : "bg-muted-foreground/60"}`} />
      <span className="[text-wrap:pretty]">{children}</span>
    </span>
  );
}

/** The show's own feed: its real address, Copy, and where each part of it is changed. */
export function FeedCard({ url, left, owner, copy, onManage }: { url: string; /** Things the apps still need. */ left: number; owner: ReactNode; copy: (t: string) => Promise<boolean>; onManage: (to: "details" | "publishing" | "move") => void }) {
  const [copied, setCopied] = useState(false);
  const press = () => { void copy(url).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }); };
  return (
    <div className="flex items-start gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm" data-testid="rss-feed-card">
      <span className="hidden h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-[#053877] text-white sm:flex"><Rss className="h-8 w-8" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Your RSS feed</p>
        <div className="mt-1.5 flex flex-col gap-2 md:flex-row md:items-center">
          <span className="min-w-0 flex-1 break-all rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm font-medium" data-testid="rss-feed-url">{url}</span>
          <div className="flex shrink-0 gap-2">
            <Button type="button" onClick={press} className={`h-9 flex-1 gap-1.5 rounded-lg md:flex-none ${NAVY}`} data-testid="rss-feed-copy">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy RSS"}</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button type="button" variant="outline" className="h-9 flex-1 gap-1.5 rounded-lg md:flex-none" data-testid="rss-feed-manage"><Settings2 className="h-4 w-4" /> Manage feed <ChevronDown className="h-3.5 w-3.5" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onManage("details")} data-testid="rss-manage-details">Show details</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onManage("publishing")} data-testid="rss-manage-publishing">Publishing</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onManage("move")} data-testid="rss-manage-move">Redirect</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="mt-1 flex flex-col gap-x-5 gap-y-1 md:flex-row md:items-center">
          {owner}
          <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium md:mt-2" data-testid="rss-feed-ready">
            {left ? <><AlertCircle className="h-3.5 w-3.5 text-[#b36b00] dark:text-[#F0A71F]" /> {left} {left === 1 ? "thing" : "things"} left before the apps take&nbsp;it</> : <><Check className="h-3.5 w-3.5 text-emerald-600" /> Ready for the apps</>}
          </span>
        </div>
      </div>
    </div>
  );
}

export type DistributionView = "platforms" | "social" | "embed" | "network" | "numbers";
const VIEWS: { key: DistributionView; label: string; icon: typeof Podcast }[] = [
  { key: "platforms", label: "Podcast platforms", icon: Podcast },
  { key: "social", label: "Social accounts", icon: Share2 },
  { key: "embed", label: "Embed player", icon: Code2 },
  { key: "network", label: "MilitaryVoices network", icon: Star },
  { key: "numbers", label: "Analytics", icon: BarChart3 },
];

export function DistributionTabs({ view, onView }: { view: DistributionView; onView: (v: DistributionView) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b-2 border-[#053877] pr-[18%] [mask-image:linear-gradient(to_right,black_82%,transparent)] [scrollbar-width:none] dark:border-[#0a4a99] xl:pr-0 xl:[mask-image:none]" role="tablist" aria-label="Where your show goes" data-testid="rss-views">
      {VIEWS.map(({ key, label, icon: I }) => (
        <button key={key} type="button" role="tab" aria-selected={view === key} onClick={(e) => { onView(key); e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); }} data-testid={`rss-view-${key}`}
          className={`inline-flex shrink-0 items-center gap-2 rounded-t-lg px-3 py-2 text-sm font-semibold transition-colors ${view === key ? "bg-[#053877] text-white dark:bg-[#0a4a99]" : "text-muted-foreground hover:text-foreground"}`}><I className="h-4 w-4" /> {label}</button>
      ))}
    </div>
  );
}

function Panel({ title, sub, action, children, testId }: { title: string; sub: string; action?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <div data-testid={testId}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0"><h2 className="text-lg font-bold tracking-tight">{title}</h2><p className="text-sm text-muted-foreground [text-wrap:pretty]">{sub}</p></div>
        {action}
      </div>
      {children}
    </div>
  );
}

function Row({ mark, name, status, action, testId }: { mark: ReactNode; name: string; status: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-border bg-card p-3" data-testid={testId}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-border">{mark}</span>
      <span className="min-w-0 flex-1"><span className="block break-words text-sm font-semibold">{name}</span>{status}</span>
      {action}
    </li>
  );
}

const openLink = (href: string, testId?: string) => <Button asChild size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 rounded-lg"><a href={href} target="_blank" rel="noreferrer" data-testid={testId}>Open <ExternalLink className="h-3 w-3" /></a></Button>;

/** The accounts connected on Social, as Social has them. Connecting and removing stay there. */
export function SocialAccounts() {
  const q = useQuery<{ accounts?: { platform: SocialPlatform; username?: string }[] }>({ queryKey: ["/api/host/social"], queryFn: async () => (await apiRequest("GET", "/api/host/social")).json(), staleTime: 5 * 60_000 });
  const list = q.data?.accounts ?? [];
  return (
    <Panel testId="rss-social" title="Social accounts" sub="Where your clips and videos post. You connect and manage them on Social." action={<Button asChild size="sm" variant={list.length || q.isLoading ? "outline" : "default"} className={`h-9 rounded-lg ${list.length || q.isLoading ? "" : NAVY}`}><a href="/host/dashboard/social" data-testid="rss-social-manage">{list.length || q.isLoading ? "Manage on Social" : "Connect accounts"}</a></Button>}>
      {q.isLoading ? null : q.isError ? <p className="text-sm text-muted-foreground">Your accounts didn't load. Open Social to see&nbsp;them.</p>
        : !list.length ? <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground" data-testid="rss-social-none">No accounts connected&nbsp;yet.</p>
        : <ul className="grid gap-3 lg:grid-cols-2">{list.map((a, i) => (
            <Row key={`${a.platform}-${i}`} testId={`rss-social-${a.platform}`} mark={<span style={{ color: platformColor(a.platform) }}><PlatformIcon platform={a.platform} className="h-5 w-5" /></span>} name={platformLabel(a.platform) ?? a.platform}
              status={<span className="flex flex-wrap items-center gap-x-2"><StatusWord tone="live">Connected</StatusWord>{a.username && <span className="break-all text-xs text-muted-foreground">{a.username}</span>}</span>} />
          ))}</ul>}
    </Panel>
  );
}

/** There is no podcast player to embed yet (only Radio had one), so this says so and offers what works today. */
export function EmbedPlayer({ page }: { page: string }) {
  return (
    <Panel testId="rss-embed" title="Embed player" sub="A player for your own website.">
      <div className="rounded-xl border border-border bg-card p-4 text-sm">
        <p className="font-semibold">Planned</p>
        <p className="mt-0.5 text-muted-foreground [text-wrap:pretty]">You can't add a player to your site yet. {page ? "For now, link to your show page: people can play every episode&nbsp;there.".replace("&nbsp;", "\u00a0") : "Once an episode is out, you can link to your show\u00a0page."}</p>
        {page && <div className="mt-3">{openLink(page, "rss-embed-page")}</div>}
      </div>
    </Panel>
  );
}

/** Where the show is on MilitaryVoices itself. Radio follows its own switch (off since 14 Dec 2026). */
export function MvNetwork({ page }: { page: string }) {
  const radio = useRadioSwitch();
  const bio = useQuery<{ url?: string; page?: { published?: boolean } } | null>({ queryKey: ["/api/host/bio"], queryFn: async () => (await apiRequest("GET", "/api/host/bio")).json() });
  const bioLive = !!bio.data?.page?.published && !!bio.data.url;
  const mark = <img src="/icons/mv-mark.png" alt="" className="h-10 w-10 rounded-xl object-cover" />;
  return (
    <Panel testId="rss-network" title="MilitaryVoices network" sub="Where your show is on MilitaryVoices.">
      <ul className="grid gap-3 lg:grid-cols-2">
        <Row testId="rss-network-page" mark={mark} name="Your show page" status={page ? <StatusWord tone="live">Live</StatusWord> : <StatusWord tone="off">When your first episode is out</StatusWord>} action={page ? openLink(page) : undefined} />
        {!bio.isLoading && <Row testId="rss-network-bio" mark={mark} name="Your Social Bio Link" status={bioLive ? <StatusWord tone="live">Live</StatusWord> : <StatusWord tone="off">Not published</StatusWord>} action={bioLive ? openLink(bio.data!.url!) : <Button asChild size="sm" className={`h-8 shrink-0 rounded-lg ${NAVY}`}><a href="/host/dashboard/page">Set it up</a></Button>} />}
        <Row testId="rss-network-radio" mark={mark} name="MilitaryVoices Radio" status={<StatusWord tone="off">{radio === "on" ? "Shows are booked on the Radio page" : "Not available right now"}</StatusWord>} action={radio === "on" ? openLink("/radio") : undefined} />
      </ul>
    </Panel>
  );
}

/** A look at the numbers our feed counts, for this show. The full page stays under Analytics. */
export function NumbersGlance({ stats, onOpen }: { stats: { total: number; last30: number; apps: Record<string, number> }; onOpen: () => void }) {
  const apps = Object.entries(stats.apps ?? {}).filter(([, n]) => n > 0).sort((a, b) => (a[0] === "Other" ? 1 : b[0] === "Other" ? -1 : b[1] - a[1])).slice(0, 6);
  return (
    <Panel testId="rss-numbers" title="Analytics" sub="Downloads from your MilitaryVoices feed. Spotify counts its own listeners, so they aren't&nbsp;here." action={<Button size="sm" variant="outline" onClick={onOpen} className="h-9 rounded-lg" data-testid="rss-numbers-open">See all analytics</Button>}>
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex gap-8">
          {([["Last 30 days", stats.last30], ["All time", stats.total]] as const).map(([l, n]) => <p key={l}><span className="block text-2xl font-bold tabular-nums tracking-tight">{n.toLocaleString()}</span><span className="text-xs text-muted-foreground">{l}</span></p>)}
        </div>
        {apps.length > 0 && <><p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">By app, last 30 days</p><ul className="mt-1 grid gap-x-8 text-sm lg:grid-cols-2">{apps.map(([a, n]) => <li key={a} className="flex items-center justify-between gap-3 py-1"><span>{a}</span><span className="font-semibold tabular-nums">{n.toLocaleString()}</span></li>)}</ul></>}
      </div>
    </Panel>
  );
}

/** A future idea, and says so. Nothing to press. */
export function CommunityPlanned() {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4" data-testid="rss-community">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#053877] text-[#F0A71F]"><Users className="h-5 w-5" /></span>
      <div className="min-w-0 text-sm">
        <p className="font-semibold">Reach the military community <span className="ml-1.5 whitespace-nowrap font-medium text-muted-foreground">Planned</span></p>
        <p className="mt-0.5 text-muted-foreground [text-wrap:pretty]">Ways to put your show in front of service members, veterans and military families. Not available&nbsp;yet.</p>
      </div>
    </div>
  );
}
