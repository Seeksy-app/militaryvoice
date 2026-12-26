import { shrinkImage } from "@/lib/shrinkImage";
import { SendRecording } from "@/components/SendRecording";
import { BrandFit } from "@/components/BrandFit";
import { Select } from "@/components/room/Select";
import type { IconType } from "react-icons";
import { SiApplepodcasts, SiCastbox, SiDeezer, SiIheartradio, SiPlayerfm, SiPocketcasts, SiPodcastindex, SiSpotify, SiYoutubemusic } from "react-icons/si";
import { PhotoCropDialog } from "@/components/PhotoCropDialog";
import { FaAmazon } from "react-icons/fa";
import { BrandMark } from "@/components/BrandMark";
import { PodcastSetup, type SetupNext } from "@/components/PodcastSetup";
import { IntroOutroPanel } from "@/components/IntroOutroPanel";
import { SpellingList } from "@/components/SpellingList";
import { CommunityPlanned, DistributionTabs, EmbedPlayer, FeedCard, MvNetwork, NumbersGlance, StatusWord, type DistributionView } from "@/components/RssDistribution";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { AddToEventsButton, AddToEventsNudge } from "@/components/AddToEvents";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { AiVisibility } from "./AiVisibility";
import { apiRequest } from "@/lib/queryClient";
import { durationOf, uploadToStorage } from "@/lib/upload";
import { ScheduledRecordings, type ScheduledRow } from "@/components/ScheduledRecordings";
import { showPatchForTick, youtubeRow, youtubeTickStart } from "@/lib/youtubeTick";
import { PodcastListens } from "@/components/PodcastStats";
import type { HostedEpisodeRow, HostedShowRow, HostedSpotRow, PodcastStatsData, RecordingRow } from "@shared/schema";
import { fillFooter, FOOTER_TOKENS } from "@shared/footer";
import { scheduleOk } from "@shared/libraryPublish";
import { AlertCircle, BarChart3, Check, ChevronLeft, Copy, Download, ExternalLink, Film, ImagePlus, Link2, Loader2, Mic2, Pause, Pencil, Play, Plus, Podcast, Radio, Send, Sparkles, Trash2, Upload } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useMoveEpisode } from "@/components/MoveEpisode";
import { FixNameDialog } from "@/components/FixNameDialog";
import { ShowLimitDialog, openShowLimit, saidShowLimit, type ShowLimitSaid } from "@/components/ShowLimitDialog";
import { SpellCheck } from "lucide-react";

/**
 * Podcast: the show hosted on MilitaryVoices. A feed Apple, Spotify and every
 * app read; episodes from an audio file or a clean episode in the Library;
 * downloads counted the way sponsors count them. The numbers flow into the
 * Dashboard, Your analytics and the profile sponsors see.
 */

type Delivery = { apps: { app: string; got: boolean; checked: string }[] };
type Ep = HostedEpisodeRow & { /** The picture this list shows for it (server/episodePicture.ts); "" is the show's cover. */ picture?: string; downloads: number; live: boolean; hasVideo?: boolean; /** What the "Post associated clips?" box shows (a draft that came from a recording). */ clipPlan?: { clips: number; platforms: string[]; disabled?: "connect" | "none" | "over" } | null; ytLibrary?: string; /** The episode's video on YouTube, when there is one. */ ytUrl?: string; delivery?: Delivery | null; announcedAt?: string };
type Hosted = { show: HostedShowRow; feedUrl: string; missing: string[]; ownerConfirmed: boolean; production?: boolean; scheduled?: ScheduledRow[]; episodes: Ep[]; stats: { total: number; last30: number; series: { date: string; count: number }[]; apps: Record<string, number> }; reading?: string[] };
type Archived = { id: number; title: string; artworkUrl: string; archivedAt: string };
type Resp = { shows: Hosted[]; archived?: Archived[]; /** They have as many shows as their plan includes: what to say. */ showLimit?: ShowLimitSaid; categories: Record<string, string[]>; youtubeReady?: boolean; /** The accounts they can post clips to (connected on Social). */ clipAccounts?: string[] };

// Phone sweep (27 Nov): every button and link in the Podcast tab gets a 44px tap area without changing its look (as .tap-44).
const TAP44 = "[&_:is(button,a[href]):not(.absolute,.fixed,.sticky)]:relative [&_:is(button,a[href])]:before:absolute [&_:is(button,a[href])]:before:content-[''] [&_:is(button,a[href])]:before:[inset:min(0px,calc((100%_-_44px)/2))]";
const KEY = ["/api/host/hosting"];
const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
const hms = (sec: number) => { const s = Math.round(sec); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
const short = (app: string) => app.replace(/ Podcasts$/, "");
const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
const waiting = (d?: Delivery | null) => !!d && d.apps.some((a) => !a.got);
/** An app that hasn't looked in six hours (or ever) is slower than usual: the only case where the person might need to do something. */
const slowApp = (a: { got: boolean; checked: string }) => !a.got && (!a.checked || Date.now() - Date.parse(a.checked) > 6 * 3600_000);
const BIG_APPS = /Apple|Spotify/;
/** A new episode's trip to the apps, in plain words: it is in the feed, the apps pick it up by themselves, and only a slow one is flagged. */
function DeliveryChips({ ep }: { ep: Ep }) {
  const d = ep.delivery;
  if (!d || !d.apps.length) return null;
  const slow = d.apps.filter((a) => BIG_APPS.test(a.app) && slowApp(a));
  return (
    <span className="mt-1 flex flex-wrap gap-1" data-testid={`delivery-${ep.id}`}>
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${waiting(d) ? "bg-muted text-muted-foreground" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"}`}>
        <Check className="h-3 w-3" />{waiting(d) ? "In your feed · the apps pick it up within the hour" : "In every app"}
      </span>
      {slow.map((a) => <span key={a.app} className="inline-flex items-center gap-1 rounded-full bg-[#F0A71F]/20 px-2 py-0.5 text-[11px] font-semibold text-[#8a5a00] dark:text-[#F0A71F]">{short(a.app)} is slow to pick it up</span>)}
    </span>
  );
}
/** Show notes as the plain words a person would type: tags out, paragraphs kept, a link written as "text (address)". */
function htmlToText(html: string): string {
  if (!/<[a-z!/]/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walk = (n: Node): string => {
    if (n.nodeType === 3) return n.textContent ?? "";
    if (n.nodeType !== 1) return "";
    const el = n as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const inner = Array.from(el.childNodes).map(walk).join("");
    if (tag === "br") return "\n";
    if (tag === "li") return `• ${inner.trim()}\n`;
    if (tag === "a") { const href = el.getAttribute("href") ?? ""; const t = inner.trim(); return href && t && t !== href && !t.includes(href) ? `${t} (${href})` : inner; }
    if (/^(p|div|h[1-6]|ul|ol|blockquote)$/.test(tag)) return `${inner.trim()}\n\n`;
    return inner;
  };
  return walk(doc.body).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** The three words an episode goes through: In post-production (we are still working on it, or its audio isn't here yet), Final draft (ready for them to publish), Live. */
type Stage = "post" | "final" | "live" | "scheduled" | "failed";
const stageOf = (e: Ep): Stage =>
  e.status === "published" ? (e.live ? "live" : "scheduled")
  : e.audioJob === "failed" ? "failed"
  : e.stage === "post" || e.audioJob || !(e.audioKey || e.audioUrl) ? "post"
  : "final";
const STAGE: Record<Stage, { label: string; cls: string }> = {
  post: { label: "In post-production", cls: "bg-[#053877]/10 text-[#053877] dark:bg-[#8fb5e8]/15 dark:text-[#8fb5e8]" },
  final: { label: "Final draft", cls: "bg-[#F0A71F]/20 text-[#8a5a00] dark:text-[#F0A71F]" },
  live: { label: "Live", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  scheduled: { label: "Scheduled", cls: "bg-[#053877]/10 text-[#053877] dark:text-[#8fb5e8]" },
  failed: { label: "Audio failed", cls: "bg-destructive/10 text-destructive" },
};
const dateOf = (iso: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");

/** The dashboard's Episodes card leaves the one show with drafts here, so Podcast opens on its episodes. */
export const OPEN_SHOW_KEY = "mv:podcast-open-show";
/** ...and the tab to open it on (the Brands shortcut: Sponsors). */
export const OPEN_TAB_KEY = "mv:podcast-open-tab";

export function PodcastHosting() {
  return <><Hosting /><ShowLimitDialog /></>;
}
function Hosting() {
  const { toast } = useToast();
  const qc = useQueryClient();
  // The show they picked at sign-up (its feed is on their profile): shown first, with one press to move it here.
  const { data: profile } = useQuery<{ podcastName?: string; rssUrl?: string }>({ queryKey: ["/api/host/profile"], queryFn: async () => (await apiRequest("GET", "/api/host/profile")).json() });
  // Their real feed (an Apple link from sign-up resolved to the feed behind it), from Alex's intake.
  const { data: intake } = useQuery<{ known: { rss: string } }>({ queryKey: ["/api/host/podcast-intake"], queryFn: async () => (await apiRequest("GET", "/api/host/podcast-intake")).json() });
  const feedUrl = intake?.known.rss || profile?.rssUrl || "";
  // While an episode's audio is being made, check back every few seconds.
  const q = useQuery<Resp>({ queryKey: KEY, queryFn: async () => (await apiRequest("GET", "/api/host/hosting")).json(), refetchInterval: (qq) => { const sh = (qq.state.data as Resp | undefined)?.shows; return sh?.some((x) => x.episodes.some((e) => e.audioJob === "queued" || e.audioJob === "running")) ? 5000 : sh?.some((x) => x.episodes.some((e) => waiting(e.delivery))) ? 30_000 : false; } });
  const refresh = () => { void qc.invalidateQueries({ queryKey: KEY }); void qc.invalidateQueries({ queryKey: ["/api/host/podcast-stats"] }); };
  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/host/hosting/shows", {})).json(),
    onSuccess: (r: { id?: number }) => { refresh(); if (r?.id) { setOpenId(r.id); go("details"); } },
    onError: (e: Error) => saidShowLimit(e) || toast({ title: "Couldn't set that up", description: e.message, variant: "destructive" }),
  });
  // Which show is open (none: the grid of shows), and which of its tabs.
  const [cardDelete, setCardDelete] = useState<HostedShowRow | null>(null);
  const [openId, setOpenId] = useState<number | null>(() => { try { const v = Number(sessionStorage.getItem(OPEN_SHOW_KEY)) || null; sessionStorage.removeItem(OPEN_SHOW_KEY); return v; } catch { return null; } });
  // Podcast always opens on Episodes (not wherever they last wandered).
  // ...unless a link asks for a tab (?tab=directories, from Ask Alex's "Take me there").
  const [tab, setTab] = useState<PodTab>(() => {
    try {
      const u = new URL(window.location.href); let want = u.searchParams.get("tab");
      const kept = sessionStorage.getItem(OPEN_TAB_KEY);
      if (kept) { sessionStorage.removeItem(OPEN_TAB_KEY); want = kept; }
      // The tab reads RSS & Distribution since Dec 2026 (it was Directory, then ?tab=directories still opens it); ?tab=analytics (or OPEN_TAB_KEY) opens the podcast stats, their own page
      // (/host/dashboard/podcast-analytics) until then.
      if (want === "directory") want = "directories";
      if (!want) return "episodes";
      if (u.searchParams.has("tab")) { u.searchParams.delete("tab"); window.history.replaceState(null, "", u.pathname + u.search); }
      return (["episodes", "publishing", "intro", "sponsors", "move", "directories", "details", "analytics"] as const).find((x) => x === want) ?? "episodes";
    } catch { return "episodes"; }
  });
  const go = (t: PodTab) => setTab(t);
  // Which part of RSS & Distribution is showing; the apps first.
  const [where, setWhere] = useState<DistributionView>("platforms");
  // Their own stream key (Integrations → Live). The Stream in button shows only once they've made one (Andrew, 23 Nov:
  // "restream banner should not be on the podcast unless an RTMP key was created. it will only confuse people").
  const streamIn = useQuery<{ key: unknown | null }>({ queryKey: ["/api/host/stream-in"], queryFn: async () => (await apiRequest("GET", "/api/host/stream-in")).json(), staleTime: 60_000 });
  const hasStreamKey = !!streamIn.data?.key;
  // The field Show details opens on (from the checklist): the description, the name, the owner email.
  const [focus, setFocus] = useState<"" | "title" | "description" | "ownerEmail" | "signoff">("");
  const [adding, setAdding] = useState(false);
  const [newShow, setNewShow] = useState(false);
  // The setup screens stay up while a new show is made, even though the list now has one in it.
  const [inSetup, setInSetup] = useState(() => { try { const u = new URL(window.location.href); const on = u.searchParams.get("setup") === "1"; if (on) { u.searchParams.delete("setup"); window.history.replaceState(null, "", u.pathname + u.search); } return on; } catch { return false; } });
  const [editEp, setEditEp] = useState<Ep | null>(null);
  // Select mode on Episodes (Andrew, 24 Nov: "could he do a bulk move?"): tick episodes, then act on them all from the bar.
  // The bar is built to take more actions (Publish, Delete) later; Move is the only one today.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [bulkTo, setBulkTo] = useState<{ id: number; title: string } | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const endSelect = () => { setSelecting(false); setPicked([]); setBulkTo(null); };
  // An episode a sponsor spot is being added for (from that episode's page).
  const [spotFor, setSpotFor] = useState<number | null>(null);
  // From the Library ("Add as an episode"): ?ep=<id> opens that episode, ready for its words.
  const [wantEp, setWantEp] = useState<number | null>(() => { try { return Number(new URLSearchParams(window.location.search).get("ep")) || null; } catch { return null; } });
  useEffect(() => {
    if (!wantEp || !q.data) return;
    const host = q.data.shows.find((x) => x.episodes.some((e) => e.id === wantEp));
    const ep = host?.episodes.find((e) => e.id === wantEp);
    if (host && ep) { setOpenId(host.show.id); go("episodes"); setEditEp(ep); }
    setWantEp(null);
    try { const u = new URL(window.location.href); u.searchParams.delete("ep"); window.history.replaceState(null, "", u.pathname + u.search); } catch { /* fine */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantEp, q.data]);
  // At their plan's number already: "Add a show" says so, instead of asking the setup questions first. The same for a link
  // straight to setup, checked once: a show they've just made mustn't close the last setup screen.
  const addShow = () => (q.data?.showLimit ? openShowLimit(q.data.showLimit) : setInSetup(true));
  const checkedSetup = useRef(false);
  useEffect(() => {
    if (!q.data || checkedSetup.current) return;
    checkedSetup.current = true;
    if (inSetup && q.data.shows.length && q.data.showLimit) { setInSetup(false); openShowLimit(q.data.showLimit); }
  }, [q.data, inSetup]);

  if (q.isLoading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const shows = q.data?.shows ?? [];

  const finishSetup = (next: SetupNext, id: number | null) => {
    setInSetup(false);
    refresh();
    if (id) setOpenId(id);
    if (next === "rooms") { window.location.assign("/host/dashboard/studio"); return; }
    if (next === "zoom") { window.location.assign("/help/zoom"); return; }
    go("episodes");
    if (next === "upload") setAdding(true);
  };

  // Podcast stats with no show hosted here (a show on Buzzsprout or Spotify only): the stats on their own, as the old
  // Analytics page had them, so the Dashboard's Podcast stats and old links still reach them.
  if (!shows.length && !inSetup && tab === "analytics") {
    return (
      <section className={`mt-6 ${TAP44}`} data-testid="podcast-analytics">
        <h1 className="mb-4 text-xl font-bold text-foreground">Podcast analytics</h1>
        <PodcastListens bare onConnect={() => window.location.assign("/host/dashboard/integrations")} />
        <p className="mt-6 text-sm text-muted-foreground">
          Want us to host your show?{" "}
          <button type="button" onClick={() => go("episodes")} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]" data-testid="analytics-only-setup">Set up your podcast</button>
        </p>
      </section>
    );
  }

  if (!shows.length || inSetup) {
    return (
      <section className={`mt-2 ${TAP44}`} data-testid="podcast-hosting">
        {/* Their show first (the one from sign-up): one press to move it here. Then the way in: have one, or starting one. */}
        {feedUrl && !inSetup && <YourShowElsewhere name={profile?.podcastName ?? ""} rss={feedUrl} onMoved={refresh} />}
        <PodcastSetup initialFeed={shows.length ? "" : feedUrl} onImported={(id) => { refresh(); setInSetup(false); if (id) { setOpenId(id); go("episodes"); } }} onCreating={() => setInSetup(true)} onFinish={finishSetup} onBack={() => (shows.length ? setInSetup(false) : window.location.assign("/host/dashboard"))} backLabel={shows.length ? "Back" : "Skip — go to my dashboard"} />
      </section>
    );
  }

  // One show opens straight to it; more than one starts on the grid.
  const h = shows.find((x) => x.show.id === openId) ?? (shows.length === 1 ? shows[0] : undefined);
  const addShowDialog = (
    <Dialog open={newShow} onOpenChange={setNewShow}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a show</DialogTitle>
          <DialogDescription>Start a new one here, or move one you host somewhere else.</DialogDescription>
        </DialogHeader>
        <Button onClick={() => create.mutate(undefined, { onSuccess: () => setNewShow(false) })} disabled={create.isPending} className="h-11 gap-2 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-new-show">{create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Start a new show</Button>
        <ImportShow onDone={() => { setNewShow(false); refresh(); }} />
      </DialogContent>
    </Dialog>
  );

  if (!h) {
    return (
      <section className={`mt-2 ${TAP44}`} data-testid="podcast-hosting">
        <h1 className="text-2xl font-bold tracking-tight">Your shows</h1>
        <p className="mt-1 text-sm text-muted-foreground">Each one has its own feed for Apple, Spotify and every podcast app.</p>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 2xl:grid-cols-5" data-testid="hosting-shows">
          {shows.map((x) => {
            const live = x.episodes.filter((e) => e.live).length;
            // Drafts waiting (Andrew, 24 Nov: Riccoh's 27 imported drafts showed nowhere): the same count as the dashboard's Episodes card.
            const drafts = x.episodes.filter((e) => e.status === "draft").length;
            const xd = parseDirs(x.show.directories);
            const listed = DIRS.filter((d) => liveOn(x, xd, d.key)).length;
            return (
              <div key={x.show.id} className="relative">
              <button type="button" onClick={() => setOpenId(x.show.id)} className="group w-full overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#053877]/40 hover:shadow-md" data-testid={`hosting-show-${x.show.id}`}>
                <div className="aspect-square w-full bg-muted">{x.show.artworkUrl ? <img src={x.show.artworkUrl} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-muted-foreground"><Podcast className="h-10 w-10" /></span>}</div>
                <div className="p-3 sm:p-3.5">
                  <p className="line-clamp-2 text-balance text-sm font-semibold leading-snug group-hover:text-[#053877] dark:group-hover:text-[#8fb5e8]">{x.show.title || "Untitled show"}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{live} {live === 1 ? "episode" : "episodes"} out{drafts ? ` · ${drafts} to publish` : ""}{x.stats.last30 ? ` · ${compact(x.stats.last30)} ${x.stats.last30 === 1 ? "download" : "downloads"} this month` : ""}</p>
                  <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${drafts ? "bg-[#053877]/10 text-[#053877] dark:text-[#8fb5e8]" : listed ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : x.missing.length ? "bg-[#F0A71F]/20 text-[#8a5a00] dark:text-[#F0A71F]" : "bg-[#053877]/10 text-[#053877] dark:text-[#8fb5e8]"}`}>{drafts ? `${drafts} to publish` : listed ? `Listed on ${listed} ${listed === 1 ? "app" : "apps"}` : x.missing.length ? "Getting set up" : "Ready to list"}</span>
                </div>
              </button>
              {/* More (Andrew, 27 Nov): delete from here too, the same confirm as under Settings → Redirect. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={`More for ${x.show.title || "this show"}`} className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white shadow-sm backdrop-blur-sm transition-colors hover:bg-black/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid={`hosting-show-more-${x.show.id}`}><MoreHorizontal className="h-4 w-4" /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuItem onSelect={() => setCardDelete(x.show)} className="text-destructive focus:text-destructive" data-testid={`hosting-show-delete-${x.show.id}`}><Trash2 className="mr-2 h-4 w-4" /> Delete show</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              </div>
            );
          })}
          <button type="button" onClick={addShow} className="flex min-h-[12rem] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border text-muted-foreground transition-colors hover:border-[#053877]/40 hover:text-[#053877] dark:hover:text-[#8fb5e8]" data-testid="hosting-add-show">
            <Plus className="h-6 w-6" /><span className="text-sm font-semibold">Add a show</span>
          </button>
        </div>
        {addShowDialog}
        {cardDelete && <DeleteShowDialog show={cardDelete} open onClose={() => setCardDelete(null)} onDeleted={() => { setCardDelete(null); refresh(); }} fromCard />}
      </section>
    );
  }

  const s = h.show;
  const ready = h.missing.length === 0;
  // Each thing the apps need, one tap from where it's added.
  const fix = (m: string) => {
    if (/cover art/i.test(m)) return document.getElementById(`hosting-art-input-${s.id}`)?.click();
    if (/published episode/i.test(m)) { go("episodes"); return setAdding(true); }
    if (/confirm the owner/i.test(m)) {
      // Up to the owner email, and send the code from here: one click, then the box for the code is right there.
      document.getElementById("hosting-owner")?.scrollIntoView({ behavior: "smooth", block: "center" });
      const send = document.querySelector<HTMLButtonElement>('[data-testid="hosting-owner-send"]');
      if (send) send.click(); else document.querySelector<HTMLInputElement>('#hosting-owner input')?.focus();
      return;
    }
    setFocus(/description/i.test(m) ? "description" : /show name/i.test(m) ? "title" : /owner email/i.test(m) ? "ownerEmail" : "");
    go("details");
  };
  // Move the ticked episodes, all in one request (all or none). Drafts only: straight in. Any live: the confirm first.
  const bulkMove = async (to: { id: number; title: string }) => {
    const ids = picked.filter((id) => h.episodes.some((e) => e.id === id));
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      await apiRequest("POST", "/api/host/hosting/episodes/move", { ids, toShowId: to.id });
      toast({ title: `Moved ${ids.length} to ${to.title || "your other show"}`, description: h.episodes.some((e) => ids.includes(e.id) && e.live) ? "They're in that show's feed now. The apps pick them up within the hour." : undefined });
      endSelect();
      refresh();
    } catch (e) {
      toast({ title: "Couldn't move them", description: (e as Error).message.replace(/^\d+:\s*/, ""), variant: "destructive" });
    } finally { setBulkBusy(false); setBulkTo(null); }
  };
  const bulkLive = h.episodes.filter((e) => picked.includes(e.id) && e.live).length;
  // Scheduled: published with a time still to come. Their time stays; they go out in the new show (PM, 24 Nov).
  const bulkSched = h.episodes.filter((e) => picked.includes(e.id) && e.status === "published" && !e.live).length;
  const bulkN = picked.filter((id) => h.episodes.some((e) => e.id === id)).length;
  const bulkDialog = (
    <Dialog open={!!bulkTo} onOpenChange={(o) => { if (!o && !bulkBusy) setBulkTo(null); }}>
      <DialogContent className="max-w-md" data-testid="hosting-bulk-confirm">
        <DialogHeader>
          <DialogTitle className="text-balance">Move {bulkN} {bulkN === 1 ? "episode" : "episodes"} to {bulkTo?.title || "your other show"}?</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-1 text-sm text-foreground">
              {bulkLive > 0 && <p>{bulkLive} {bulkLive === 1 ? "is live and will leave" : "are live and will leave"} {s.title} in podcast apps.</p>}
              {bulkSched > 0 && <p>{bulkSched} scheduled will publish in {bulkTo?.title || "the other show"}.</p>}
            </div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => setBulkTo(null)} disabled={bulkBusy}>Cancel</Button>
          <Button onClick={() => bulkTo && void bulkMove(bulkTo)} disabled={bulkBusy} className="gap-1.5 bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-bulk-go">{bulkBusy && <Loader2 className="h-4 w-4 animate-spin" />} Move {bulkN}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  const inSettings = tab === "publishing" || tab === "details" || tab === "intro" || tab === "sponsors" || tab === "move";
  const tabBtn = (t: PodTab, label: ReactNode) => (
    <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(t)} className={`border-b-2 px-1 pb-2.5 text-sm font-semibold transition-colors ${tab === t ? "border-[#053877] text-foreground dark:border-[#8fb5e8]" : "border-transparent text-muted-foreground hover:text-foreground"}`} data-testid={`hosting-tab-${t}`}>{label}</button>
  );

  return (
    <section className={`mt-2 space-y-4 pb-24 ${TAP44}`} data-testid="podcast-hosting">
      {bulkDialog}
      {shows.length > 1 && <button type="button" onClick={() => { endSelect(); setOpenId(null); }} className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground" data-testid="hosting-all-shows"><ChevronLeft className="h-4 w-4" /> All shows</button>}
      {/* The show: its art, its name, its feed. */}
      <div className="flex flex-wrap items-start gap-5">
        <ArtworkButton show={s} onDone={refresh} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Your podcast</p>
          <h1 className="mt-0.5 text-balance text-2xl font-bold tracking-tight">{s.title}</h1>
          {/* On RSS & Distribution the owner email and the feed address are in the feed card, once. */}
          {tab !== "directories" && <div id="hosting-owner"><OwnerEmail h={h} onDone={refresh} /></div>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {tab !== "directories" && <FeedLink url={h.feedUrl} />}
            {!editEp && <button type="button" onClick={addShow} className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-dashed border-border px-3 text-xs font-semibold text-[#053877] hover:bg-[#053877]/5 dark:text-[#8fb5e8]" data-testid="hosting-add-show"><Plus className="h-3.5 w-3.5" /> Add a show</button>}
            {h.episodes.some((e) => e.live) && <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 rounded-full"><a href={`/podcast/${s.slug}`} target="_blank" rel="noreferrer" data-testid="hosting-public-page">Your show page <ExternalLink className="h-3 w-3" /></a></Button>}
          </div>
        </div>
      </div>

      {/* On a phone all four fit, a little smaller and closer together, and "to do" is a dot (PM, 24 Dec). On the narrowest ones the last runs off: a fade says there's more. */}
      <div className="flex justify-between gap-2.5 overflow-x-auto whitespace-nowrap border-b border-border [scrollbar-width:none] max-sm:[&>button]:px-0 max-sm:[&>button]:text-[13px] max-[359px]:pr-6 max-[359px]:[mask-image:linear-gradient(to_right,black_82%,transparent)] sm:justify-start sm:gap-6" role="tablist">
        {tabBtn("episodes", "Episodes")}
        {/* Settings sits next to Episodes, where it is found: the show's details, how episodes go out, and its sponsors. */}
        <button type="button" role="tab" aria-selected={inSettings} onClick={() => go(inSettings ? tab : "publishing")} className={`border-b-2 px-1 pb-2.5 text-sm font-semibold transition-colors ${inSettings ? "border-[#053877] text-foreground dark:border-[#8fb5e8]" : "border-transparent text-muted-foreground hover:text-foreground"}`} data-testid="hosting-tab-settings">Settings</button>
        {tabBtn("directories", ready ? "RSS & Distribution" : <>RSS & Distribution<span className="max-sm:sr-only"> · to do</span><span className="ml-1 inline-block h-1.5 w-1.5 -translate-y-1.5 rounded-full bg-[#F0A71F] sm:hidden" aria-hidden /></>)}
        {/* Podcast stats live here since 18 Dec 2026 (they were their own nav line, "Analytics", under Podcast). */}
        {tabBtn("analytics", "Analytics")}
      </div>

      {s.newFeedUrl && (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/[0.05] p-4 text-sm" data-testid="hosting-leaving">
          <span className="font-semibold">This show is moving to another host.</span> <span>The feed forwards apps to <span className="break-all font-mono text-xs">{s.newFeedUrl}</span>. <button type="button" onClick={() => go("move")} className="font-semibold text-primary hover:underline">Stop the move under Settings → Redirect</button>.</span>
        </div>
      )}

      {tab === "episodes" && editEp && (
        <EpisodePage ep={h.episodes.find((x) => x.id === editEp.id) ?? editEp} show={s} shows={shows.map((x) => x.show)} onMoved={(id) => { setOpenId(id); refresh(); }} youtubeReady={!!q.data?.youtubeReady} clipAccounts={q.data?.clipAccounts ?? []} production={!!h.production} onDirectories={() => { setEditEp(null); go("directories"); }} onBack={() => setEditEp(null)} onSaved={refresh} onAddSpot={(id) => { setSpotFor(id); setEditEp(null); go("sponsors"); }} onShowDetails={() => { setEditEp(null); setFocus("signoff"); go("details"); }} />
      )}
      {tab === "episodes" && !editEp && adding && (
        <NewEpisodePage show={s} onBack={() => setAdding(false)} onCreated={(e) => { refresh(); setAdding(false); setEditEp({ ...e, downloads: 0, live: false }); }} />
      )}
      {tab === "episodes" && !editEp && !adding && (
        <>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold"><Mic2 className="h-4 w-4 text-[#053877] dark:text-[#8fb5e8]" /> Episodes</h2>
                <p className="text-xs text-muted-foreground">{compact(h.stats.last30)} {h.stats.last30 === 1 ? "download" : "downloads"} in the last 30 days · {compact(h.stats.total)} in all</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* Recording somewhere else: their own stream key, and each live show lands in the Library (/stream-in). Only
                    for those who made a key; everyone else sets one up in Integrations → Live. */}
                {hasStreamKey && (
                  <Button asChild variant="outline" className="h-9 gap-1.5 rounded-lg" data-testid="hosting-stream-in">
                    <a href="/stream-in"><span className="inline-flex items-center gap-1"><BrandMark brand="streamyard" className="h-4 w-4" /><BrandMark brand="restream" className="h-4 w-4" /><BrandMark brand="obs" className="h-4 w-4" /></span> Stream in from StreamYard, Restream or OBS</a>
                  </Button>
                )}
                {shows.length > 1 && h.episodes.length > 0 && <Button variant="outline" onClick={() => (selecting ? endSelect() : setSelecting(true))} className="h-9 rounded-lg" data-testid="hosting-select">{selecting ? "Done" : "Select"}</Button>}
                <Button onClick={() => setAdding(true)} className="h-9 gap-1.5 rounded-lg bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-new-episode"><Plus className="h-4 w-4" /> New episode</Button>
              </div>
            </div>
            {selecting && (() => {
              const all = h.episodes.map((e) => e.id);
              const allOn = all.length > 0 && all.every((id) => picked.includes(id));
              const others = shows.filter((x) => x.show.id !== s.id);
              return (
                <div className="sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#053877]/30 bg-[#053877]/5 px-3 py-2 backdrop-blur dark:bg-[#053877]/20" data-testid="hosting-select-bar">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? [] : all)} className="h-4 w-4 accent-[#053877]" data-testid="hosting-select-all" /> Select all
                  </label>
                  <span className="text-sm text-muted-foreground">{picked.length} selected</span>
                  <span className="ml-auto flex flex-wrap items-center gap-2">
                    <Popover open={bulkOpen} onOpenChange={setBulkOpen}>
                      <PopoverTrigger asChild>
                        <Button size="sm" disabled={!picked.length || bulkBusy} className="h-8 gap-1 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-bulk-move">{bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Move {picked.length || ""} to ›</Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-64 p-1">
                        {others.map((x) => (
                          <button key={x.show.id} type="button" onClick={() => {
                            setBulkOpen(false);
                            // Live or scheduled ones get the confirm; drafts only move straight in.
                            const asks = h.episodes.filter((e) => picked.includes(e.id) && e.status === "published").length;
                            const to = { id: x.show.id, title: x.show.title };
                            if (asks) setBulkTo(to); else void bulkMove(to);
                          }} className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-muted" data-testid={`hosting-bulk-to-${x.show.id}`}>{x.show.title || "Untitled show"}</button>
                        ))}
                      </PopoverContent>
                    </Popover>
                    <Button size="sm" variant="ghost" className="h-8 rounded-full" onClick={endSelect}>Cancel</Button>
                  </span>
                </div>
              );
            })()}
            {/* Recordings booked by an invite, a booking or a studio time: here until recorded, then the draft takes their place. */}
            {!selecting && <ScheduledRecordings rows={h.scheduled ?? []} />}
            {h.episodes.length ? (
              <ul className="divide-y divide-border">
                {/* What still needs them (post-production, final drafts) first, newest first; then what is out. */}
                {[...h.episodes].sort((a, b) => Number(b.status === "draft") - Number(a.status === "draft") || (a.status === "draft" && b.status === "draft" ? (b.episodeNumber ?? 0) - (a.episodeNumber ?? 0) || b.createdAt.localeCompare(a.createdAt) : 0)).map((e) => (
                  <Fragment key={e.id}>
                  <li className={`flex items-center gap-3 py-2.5 ${selecting && picked.includes(e.id) ? "bg-[#053877]/5" : ""}`} data-testid={`hosting-episode-${e.id}`}>
                    {selecting && <input type="checkbox" checked={picked.includes(e.id)} onChange={() => setPicked((p) => (p.includes(e.id) ? p.filter((x) => x !== e.id) : [...p, e.id]))} aria-label={`Select ${e.title}`} className="h-4 w-4 shrink-0 accent-[#053877]" data-testid={`hosting-pick-${e.id}`} />}
                    <EpisodeArt ep={e} fallback={s.artworkUrl} onDone={refresh} />
                    {/* On a phone the badge moves under the title, which gets the width (8 Oct: "8. MCDP 1 Warfig…"). */}
                    <span className={`hidden shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:inline-flex sm:items-center sm:gap-1 ${STAGE[stageOf(e)].cls}`} data-testid={`hosting-stage-${e.id}`}>
                      {e.audioJob && e.audioJob !== "failed" && <Loader2 className="h-3 w-3 animate-spin" />}{STAGE[stageOf(e)].label}
                    </span>
                    <button type="button" onClick={() => (selecting ? setPicked((p) => (p.includes(e.id) ? p.filter((x) => x !== e.id) : [...p, e.id])) : setEditEp(e))} className="min-w-0 flex-1 text-left">
                      <span className="line-clamp-2 text-balance text-sm font-medium sm:line-clamp-none sm:block sm:truncate">{e.episodeNumber != null ? `${e.episodeNumber}. ` : ""}{e.title}</span>
                      <span className="block text-xs text-muted-foreground"><span className="font-semibold sm:hidden">{STAGE[stageOf(e)].label} · </span><span className="whitespace-nowrap">{e.publishedAt ? dateOf(e.publishedAt) : "Not published"}{e.durationSec ? ` · ${hms(e.durationSec)}` : ""}</span>{e.youtube ? " · on YouTube" : ""}</span>
                      <DeliveryChips ep={e} />
                    </button>
                    <span className="hidden w-24 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block"><b className="text-foreground">{compact(e.downloads)}</b> downloads</span>
                    {/* Add to Events (22 Dec): published or scheduled ones only; a check once it's on the calendar. */}
                    {!selecting && e.status === "published" && <AddToEventsButton source={`episode:${e.id}`} />}
                    {!selecting && <Button size="sm" variant="outline" className="h-8 shrink-0 rounded-full" onClick={() => setEditEp(e)}>{stageOf(e) === "final" ? "Publish" : stageOf(e) === "post" ? "Open" : "Edit"}</Button>}
                  </li>
                  {!selecting && e.status === "published" && <AddToEventsNudge episodeId={e.id} />}
                  </Fragment>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">No episodes yet. Add your first: upload the audio or the video, or use a recording from your Library.</p>
            )}
          </div>
        </>
      )}

      {/* Settings in plain words, one tab each (Andrew, 23 Nov: "Yes, build it"). */}
      {inSettings && (
        <div className="-mt-1 flex gap-5 overflow-x-auto whitespace-nowrap border-b border-border [scrollbar-width:none]" role="tablist" data-testid="hosting-settings-nav">
          {([["publishing", "Publishing"], ["details", "Show details"], ["intro", "Intro & outro"], ["sponsors", "Sponsors"], ["move", "Redirect"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k)} className={`border-b-2 px-0.5 pb-2 text-sm font-medium transition-colors ${tab === k ? "border-[#053877] font-semibold text-[#053877] dark:border-[#8fb5e8] dark:text-[#8fb5e8]" : "border-transparent text-muted-foreground hover:text-foreground"}`} data-testid={`hosting-settings-${k}`}>{l}</button>
          ))}
        </div>
      )}
      {tab === "intro" && <IntroOutroPanel />}
      {tab === "publishing" && <PublishingPanel key={s.id} h={h} youtubeReady={!!q.data?.youtubeReady} onSaved={refresh} />}
      {tab === "move" && <><MoveHost show={s} feedUrl={h.feedUrl} onSaved={refresh} /><DeleteShow show={s} onDeleted={() => { setOpenId(null); refresh(); }} /></>}
      {tab === "sponsors" && <SponsorsPanel key={`${s.id}-${spotFor ?? 0}`} h={h} onSaved={refresh} preset={spotFor} onPresetUsed={() => setSpotFor(null)} />}
      {inSettings && !!q.data?.archived?.length && <ArchivedShows list={q.data.archived} onBack={(id) => { refresh(); setOpenId(id); go("episodes"); }} />}

      {tab === "directories" && (
        <div className="space-y-4" data-testid="rss-distribution">
          <div className="border-l-4 border-[#F0A71F] pl-3">
            <h2 className="text-xl font-bold tracking-tight">RSS & Distribution</h2>
            <p className="text-sm text-muted-foreground">Your show. Wherever people listen.</p>
          </div>
          <AiVisibility key={s.id} showId={s.id} />
          <FeedCard key={s.id} url={h.feedUrl} left={h.missing.length} copy={copyText} onManage={go} owner={<div id="hosting-owner"><OwnerEmail h={h} onDone={refresh} /></div>} />
          {!ready ? (
            <div className="rounded-2xl border border-border border-l-4 border-l-[#F0A71F] bg-card p-3.5 shadow-sm" data-testid="hosting-missing">
              <p className="flex items-center gap-2 text-sm font-semibold"><AlertCircle className="h-4 w-4 text-[#b36b00]" /> First, what the apps need
                <a href="/help/podcast#ready" target="_blank" rel="noreferrer" className="flex h-5 w-5 items-center justify-center rounded-full border border-current text-[11px] font-bold text-[#b36b00] hover:bg-[#F0A71F]/20" title="How your show gets to Apple and Spotify" aria-label="How your show gets to Apple and Spotify">?</a>
              </p>
              <ul className="mt-2 space-y-1">
                {h.missing.map((m) => (
                  <li key={m}>
                    <button type="button" onClick={() => fix(m)} className="group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-foreground/85 transition-colors hover:bg-muted" data-testid="hosting-missing-item">
                      <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[#b36b00]/60" />
                      <span className="min-w-0 flex-1">{m}</span>
                      <span className="shrink-0 text-xs font-semibold text-[#8a5a00] dark:text-[#F0A71F]">{/confirm the owner/i.test(m) ? "Send me a code →" : "Add it →"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {/* A moved show is in the apps already, by its old feed: forwarding that feed moves them all here. */}
          {s.importedFrom && <MoveSubscribers h={h} onDone={refresh} />}
          <DistributionTabs view={where} onView={setWhere} />
          {where === "platforms" && <><Directories key={s.id} h={h} ready={ready} youtubeReady={!!q.data?.youtubeReady} onSaved={refresh} /><CommunityPlanned /></>}
          {where === "embed" && <EmbedPlayer page={h.episodes.some((e) => e.live) ? `/podcast/${s.slug}` : ""} />}
          {where === "network" && <MvNetwork page={h.episodes.some((e) => e.live) ? `/podcast/${s.slug}` : ""} />}
          {where === "numbers" && <NumbersGlance stats={h.stats} onOpen={() => go("analytics")} />}
        </div>
      )}

      {tab === "analytics" && <div data-testid="podcast-analytics"><PodcastListens bare onConnect={() => window.location.assign("/host/dashboard/integrations")} /></div>}

      {tab === "details" && <div className="space-y-4"><ShowForm key={s.id} show={s} focus={focus} categories={q.data?.categories ?? {}} onSaved={() => { refresh(); setFocus(""); }} /><SpellingList key={`sp-${s.id}`} showId={s.id} /></div>}

      {addShowDialog}
    </section>
  );
}

type PodTab = "episodes" | "publishing" | "intro" | "sponsors" | "move" | "directories" | "details" | "analytics";
type DirState = { state: "" | "submitted" | "live" | "rejected"; url: string; at?: string };
const parseDirs = (raw: string | null | undefined): Record<string, DirState> => { try { const v = raw ? JSON.parse(raw) : {}; return v && typeof v === "object" ? v : {}; } catch { return {}; } };

/**
 * The podcast apps, each listed once from the feed: where to go, the few steps there, and the
 * show's link once it's live (Apple's and Spotify's also fill the follow buttons everywhere).
 */
/** Where to search each app for the show, to find its page once it's approved. */
const FIND: Record<string, (t: string) => string> = {
  apple: (t) => `https://podcasts.apple.com/us/search?term=${encodeURIComponent(t)}`,
  spotify: (t) => `https://open.spotify.com/search/${encodeURIComponent(t)}/podcasts`,
  youtube: (t) => `https://music.youtube.com/search?q=${encodeURIComponent(t)}`,
  amazon: (t) => `https://music.amazon.com/search/${encodeURIComponent(t)}?filter=IsLibrary%7Cfalse&sc=none`,
  iheart: (t) => `https://www.iheart.com/search/?q=${encodeURIComponent(t)}`,
  pocketcasts: (t) => `https://pocketcasts.com/search?q=${encodeURIComponent(t)}`,
  podcastindex: (t) => `https://podcastindex.org/search?q=${encodeURIComponent(t)}&type=all`,
};
// "live": how long after the last step it shows up, said once, under the steps (Andrew via PM, 27 Nov: the steps and the line under them disagreed).
const DIRS: { key: string; name: string; reach: string; url: string; steps: string[]; link: string; auto?: boolean; live?: string; /** Where step 1's link goes, when that isn't the app itself. */ site?: string }[] = [
  { key: "apple", name: "Apple Podcasts", reach: "Apple Podcasts, and the apps that read Apple's list (Overcast, Castro)", url: "https://podcastsconnect.apple.com/my-podcasts/new-feed", steps: ["Sign in with your Apple ID.", "Choose to add a show with an RSS feed, and paste your feed.", "Submit. Apple reviews it and writes to your owner email."], link: "https://podcasts.apple.com/…", live: "usually in a day or two" },
  { key: "spotify", name: "Spotify", reach: "Spotify", url: "https://creators.spotify.com/", steps: ["Sign in to Spotify for Creators.", "Choose to add a podcast you already have on another host, and paste your feed.", "Spotify emails a code to your owner email: type it in."], link: "https://open.spotify.com/show/…", live: "usually within a few hours" },
  { key: "amazon", name: "Amazon Music & Audible", reach: "Amazon Music, Audible and Alexa", url: "https://podcasters.amazon.com/", steps: ["Sign in with an Amazon account.", "Add your podcast and paste your feed.", "Confirm with the code sent to your owner email."], link: "https://music.amazon.com/podcasts/…" },
  { key: "iheart", name: "iHeartRadio", reach: "iHeartRadio", url: "https://podcasters.iheart.com/", steps: ["Open iHeart's podcast submission page and sign in.", "Paste your feed and submit."], link: "https://www.iheart.com/podcast/…" },
  { key: "pocketcasts", name: "Pocket Casts", reach: "Pocket Casts", url: "https://pocketcasts.com/submit/", steps: ["Paste your feed and press Submit. No account needed."], link: "https://pca.st/…" },
  { key: "tunein", name: "TuneIn", reach: "TuneIn and the radios and smart speakers that use it", url: "https://help.tunein.com/contact/add-your-podcast-S19TR3Sdf", steps: ["Open TuneIn's form to add a podcast.", "Paste your feed, and your show's name, then send it.", "TuneIn reviews it and lists it."], link: "https://tunein.com/podcasts/…" },
  { key: "deezer", name: "Deezer", reach: "Deezer", url: "https://podcasters.deezer.com/", steps: ["Sign in to Deezer for Creators, or make a free account.", "Add a podcast and paste your feed.", "Confirm with the code Deezer emails to your owner email."], link: "https://www.deezer.com/show/…" },
  { key: "playerfm", name: "Player FM", reach: "Player FM", url: "https://player.fm/importer/feed", steps: ["Paste your feed and press Import. No account needed."], link: "https://player.fm/series/…" },
  { key: "castbox", name: "Castbox", reach: "Castbox", url: "https://castbox.fm/", steps: ["Open Castbox and search for your show. If it isn't there, choose Submit a podcast and paste your feed.", "Confirm with the code Castbox emails to your owner email."], link: "https://castbox.fm/channel/…" },
  { key: "podcastindex", name: "Podcast Index", reach: "Dozens of newer apps (Fountain, Podverse, Castamatic and more)", url: "https://podcastindex.org/add", steps: ["Paste your feed and press Submit. That's all."], link: "https://podcastindex.org/podcast/…" },
  { key: "youtube", name: "YouTube Music", reach: "YouTube and YouTube Music, as an audio podcast", url: "https://studio.youtube.com", steps: ["Open YouTube Studio on your channel.", "Create, then New podcast, then submit an RSS feed. Paste your feed.", "Confirm with the code YouTube emails to your owner email."], link: "https://music.youtube.com/playlist?list=…", site: "YouTube Studio" },
  { key: "listennotes", name: "Listen Notes", reach: "The podcast search engine. We list your show there for you once an episode is out.", url: "https://www.listennotes.com", steps: [], link: "https://www.listennotes.com/podcasts/…", auto: true },
];

/** TuneIn and Listen Notes have no mark in the icon set: drawn here, in their colours. */
const TuneInMark: IconType = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-5 6h10v2h-4v7h-2v-7H7V8Z" /></svg>
);
const ListenNotesMark: IconType = (props) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}><path d="M12 3a9 9 0 0 0-9 9v5a3 3 0 0 0 3 3h1v-7H5v-1a7 7 0 0 1 14 0v1h-2v7h1a3 3 0 0 0 3-3v-5a9 9 0 0 0-9-9Z" /></svg>
);
/** Each app's own mark, so it's recognisable at a glance (7 Oct). */
// The names each app reads the feed under (server appOf): seen in the last 14 days = it follows the new feed.
// Podverse, Fountain and TrueFans read through Podcast Index, so one of them fetching proves the Index has the show.
// YouTube: its own feed reader only ("YouTube"; old "Google / YouTube" rows were Google's crawlers and lit Frank's row, Podcasting 2 Dec).
const READS_AS: Record<string, string[]> = { apple: ["Apple Podcasts"], spotify: ["Spotify"], amazon: ["Amazon Music"], iheart: ["iHeartRadio"], pocketcasts: ["Pocket Casts"], castbox: ["Castbox"], youtube: ["YouTube"], playerfm: ["Player.Fm"], podcastindex: ["Podverse", "Fountain", "Truefans"] };
/** Live on an app: we have the show's page there, or (a moved show) the app read the new feed in the last 14 days. */
function liveOn(h: Hosted, dirs: Record<string, DirState>, key: string): boolean {
  if (dirs[key]?.state === "live" && dirs[key]?.url) return true;
  return !!h.show.importedFrom && !!READS_AS[key]?.some((a) => h.reading?.includes(a));
}
const DIR_ICON: Record<string, { icon: IconType; color: string }> = {
  apple: { icon: SiApplepodcasts, color: "#9933CC" },
  spotify: { icon: SiSpotify, color: "#1DB954" },
  youtube: { icon: SiYoutubemusic, color: "#FF0000" },
  amazon: { icon: FaAmazon, color: "#FF9900" },
  iheart: { icon: SiIheartradio, color: "#C6002B" },
  pocketcasts: { icon: SiPocketcasts, color: "#F43E37" },
  podcastindex: { icon: SiPodcastindex, color: "#F90000" },
  deezer: { icon: SiDeezer, color: "#A238FF" },
  playerfm: { icon: SiPlayerfm, color: "#C8102E" },
  castbox: { icon: SiCastbox, color: "#F65E3B" },
  tunein: { icon: TuneInMark, color: "#14D8CC" },
  listennotes: { icon: ListenNotesMark, color: "#2D6CDF" },
};

function Directories({ h, ready, youtubeReady, onSaved }: { h: Hosted; ready: boolean; youtubeReady: boolean; onSaved: () => void }) {
  const { toast } = useToast();
  const s = h.show;
  const moved = !!s.importedFrom;
  // A moved show: bring its cover art over and find its Apple listing, once.
  const looked = useRef(0);
  useEffect(() => {
    if (!moved || looked.current === s.id) return;
    looked.current = s.id;
    void apiRequest("POST", `/api/host/hosting/shows/${s.id}/listings`, {}).then(() => onSaved()).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moved, s.id]);
  const dirs = parseDirs(s.directories);
  // Apple's and Spotify's links may already be in from before.
  if (s.appleUrl && !dirs.apple?.url) dirs.apple = { state: "live", url: s.appleUrl };
  if (s.spotifyUrl && !dirs.spotify?.url) dirs.spotify = { state: "live", url: s.spotifyUrl };
  const [open, setOpen] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: async (next: Record<string, DirState>) => (await apiRequest("PATCH", `/api/host/hosting/shows/${s.id}`, { directories: next })).json(),
    onSuccess: onSaved,
    onError: (e: Error) => toast({ title: "Couldn't save that", description: e.message.replace(/^\d+:\s*/, ""), variant: "destructive" }),
  });
  const put = (key: string, v: DirState | null) => { const next = { ...dirs }; if (v) next[key] = v; else delete next[key]; save.mutate(next); };
  // "List it" drops the steps open, like the row (Andrew, 27 Nov: the buttons looked disabled and he'd have called support);
  // the app's own site opens from step 1's link, which also copies the feed and marks it submitted.
  const openSite = (d: (typeof DIRS)[number]) => {
    void navigator.clipboard.writeText(h.feedUrl).catch(() => {});
    if (!dirs[d.key]?.state) put(d.key, { state: "submitted", url: "", at: new Date().toISOString() });
    toast({ title: "Your feed is copied", description: `Paste it into ${d.name}.` });
  };
  // One "Live" (Andrew via PM, 21 Nov: "if it's live, why do we have to confirm it? ... Just say it's live"): live when we
  // have the show's page there, or when the app read the new feed in the last 14 days. Open when we have the page's link.
  const isLive = (key: string) => liveOn(h, dirs, key);
  const confirmed = (key: string) => dirs[key]?.state === "live" && !!dirs[key]?.url;
  const listed = DIRS.filter((d) => isLive(d.key)).length;
  /** One app, worked out once: what it says, in what tone, and whether its steps are open. */
  const about = (d: (typeof DIRS)[number]) => {
    const st = dirs[d.key], live = isLive(d.key);
    // A moved show whose old feed forwards: the app follows on its own, so the card is its status only (Andrew, 23 Nov).
    // Listing it by hand is inside the card, for the rare app that never had it.
    const quiet = moved && !!s.redirectOk && !st?.state && !live && !d.auto;
    const follows = s.redirectOk ? "Follows your forward" : "Waits for your old feed to forward";
    const word = live ? (confirmed(d.key) && moved && !s.redirectOk ? "Live, by your old feed" : "Live")
      : st?.state === "live" ? (moved ? follows : "Link needed")
      : d.auto && s.aiVoice ? "Doesn't take AI-voiced shows"
      : d.auto ? (st?.state === "submitted" ? "In review (up to 12 hours)" : st?.state === "rejected" ? "Not accepted" : "Listed for you when your first episode is out")
      : st?.state === "submitted" ? "Submitted" : moved ? follows : "Not listed";
    return { st, live, quiet, word, tone: live ? "live" as const : st?.state === "submitted" || st?.state === "live" ? "wait" as const : "off" as const };
  };
  /** The steps, the feed to paste and the box for the show's link: opens under its card. */
  const steps = (d: (typeof DIRS)[number]) => {
    const { st, live, quiet } = about(d);
    return (
      <div className="space-y-2 text-sm">
        {live && st?.url ? (
          <p className="text-xs text-foreground">This is your show's page on {d.name}. Its button is on your show page. To change it, paste another address and save.</p>
        ) : live ? (
          <p className="text-xs text-foreground">{d.name} gets your episodes from your new feed. <span className="text-muted-foreground">Optional: <a href={FIND[d.key]?.(s.title) ?? d.url} target="_blank" rel="noreferrer" className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]">find your show on {d.name}</a> and paste its address below to put a {d.name} button on your show page.</span></p>
        ) : <>
        {quiet && <p className="text-xs text-foreground">{d.name} follows your forward on its own. Not there after a week? List it once:</p>}
        {!ready && <p className="rounded-lg bg-[#F0A71F]/15 px-3 py-2 text-xs text-[#8a5a00] dark:text-[#F0A71F]" data-testid={`hosting-dir-notready-${d.key}`}>First finish what the apps need (above). {d.name} turns a show away without it.</p>}
        <ol className="list-decimal space-y-2 pl-5 text-foreground">{d.steps.map((x, i) => (
          <li key={x}>
            {x}
            {i === 0 && ready && <> <a href={d.url} target="_blank" rel="noreferrer" onClick={() => openSite(d)} className="inline-flex items-center gap-1 font-semibold text-[#053877] underline dark:text-[#8fb5e8]" data-testid={`hosting-dir-site-${d.key}`}>Open {d.site ?? d.name} <ExternalLink className="h-3 w-3" /></a></>}
            {/paste your feed/i.test(x) && <FeedCopy url={h.feedUrl} testId={`hosting-dir-feed-${d.key}`} />}
          </li>
        ))}</ol>
        <p className="text-xs text-foreground [text-wrap:pretty]">That's all: it goes live on its own once {d.name} approves it, {d.live ?? "usually within a few days"}. <span className="text-muted-foreground">Optional: <a href={FIND[d.key]?.(s.title) ?? d.url} target="_blank" rel="noreferrer" className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]">find your show on {d.name}</a> and paste its address below to put a {d.name} button on your show page.</span></p>
        </>}
        <form onSubmit={(e) => {
          e.preventDefault();
          const u = (links[d.key] ?? st?.url ?? "").trim();
          // Their own feed isn't the app's page for the show.
          if (/militaryvoices\.ai/i.test(u)) return toast({ title: "That's your feed", description: `Paste your show's page on ${d.name} (like ${d.link}).` });
          if (u && !/^https:\/\//.test(u)) return toast({ title: "Paste the whole link", description: `It starts with https:// (like ${d.link}).` });
          // Live means a confirmed page, so saving needs the link (PM, 21 Nov).
          if (!u) return toast({ title: "Paste your show's link", description: `Find your show on ${d.name} and paste its address (like ${d.link}).` });
          put(d.key, { state: "live", url: u, at: new Date().toISOString() });
          setOpen(null);
          setLinks((x) => { const n = { ...x }; delete n[d.key]; return n; });
          toast({ title: `${d.name}: live`, description: "Its button is on your show page now." });
        }} className="flex flex-wrap gap-2">
          <Input value={links[d.key] ?? st?.url ?? ""} onChange={(e) => setLinks((x) => ({ ...x, [d.key]: e.target.value }))} placeholder={`Your show on ${d.name}: ${d.link}`} className="h-9 min-w-0 flex-1 text-xs" data-testid={`hosting-dir-link-${d.key}`} />
          <Button type="submit" size="sm" variant="outline" className="h-9 rounded-lg" data-testid={`hosting-dir-live-${d.key}`}>Save link</Button>
          {st && <button type="button" onClick={() => { put(d.key, null); setOpen(null); }} className="text-xs font-semibold text-muted-foreground hover:text-foreground">Reset</button>}
        </form>
      </div>
    );
  };
  // Two to a line on a computer, one on a phone. The steps are the grid's next full line: "dense" puts the neighbour back
  // beside the card, so opening one never leaves a hole.
  const card = (d: { key: string; name: string; note?: string }, status: React.ReactNode, action: React.ReactNode, panel: React.ReactNode) => {
    const isOpen = open === d.key && !!panel;
    return (
      <Fragment key={d.key}>
        <li className={`flex items-center gap-3 rounded-xl border bg-card p-3 ${isOpen ? "border-[#053877] dark:border-[#8fb5e8]" : "border-border"}`} data-testid={`hosting-dir-${d.key}`}>
          {(() => { const I = DIR_ICON[d.key].icon; return <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-border"><I className="h-6 w-6" style={{ color: DIR_ICON[d.key].color }} /></span>; })()}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold leading-tight">{d.name}</span>
            {status}
            {d.note && <span className="block text-[11px] text-muted-foreground">{d.note}</span>}
          </span>
          {action}
        </li>
        {isOpen && <li className="min-w-0 rounded-xl border border-[#053877] bg-card p-4 dark:border-[#8fb5e8] xl:col-span-2" data-testid={`hosting-dir-panel-${d.key}`}>{panel}</li>}
      </Fragment>
    );
  };
  const toggle = (key: string) => setOpen(open === key ? null : key);
  const press = (key: string, label: string, strong: boolean, testid = `hosting-dir-list-${key}`) => (
    <Button size="sm" onClick={() => toggle(key)} aria-expanded={open === key} variant={strong && open !== key ? "default" : "outline"} className={`h-8 shrink-0 rounded-lg ${strong && open !== key ? "bg-[#053877] text-white hover:bg-[#0a4a99]" : ""}`} data-testid={testid}>{open === key ? "Close" : label}</Button>
  );
  const renderCard = (d: (typeof DIRS)[number]) => {
    const { st, live, quiet, word, tone } = about(d);
    // Live: View listing when we have the show's page; without it, a quiet way to add the link for the show page's button.
    const action = live ? (st?.url
        ? <span className="flex shrink-0 items-center gap-1">
            {!d.auto && <button type="button" onClick={() => toggle(d.key)} aria-expanded={open === d.key} aria-label={`Change the ${d.name} link`} title="Change the link" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" data-testid={`hosting-dir-edit-${d.key}`}><Pencil className="h-3.5 w-3.5" /></button>}
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 rounded-lg"><a href={st.url} target="_blank" rel="noreferrer" data-testid={`hosting-dir-open-${d.key}`}>View listing <ExternalLink className="h-3 w-3" /></a></Button>
          </span>
        : press(d.key, "Add link", false))
      : d.auto ? null
      : st?.state === "live" ? press(d.key, "Add link", true, `hosting-dir-confirm-${d.key}`)
      : st?.state === "submitted" ? press(d.key, "Steps", false)
      : moved ? press(d.key, quiet ? "Not there?" : "Not there? List it", false)
      : press(d.key, "List it", true);
    return card({ ...d, note: d.auto ? "Powered by Listen Notes" : undefined },
      <StatusWord tone={tone} testId={`hosting-dir-state-${d.key}`} title={live && !confirmed(d.key) ? `${d.name} gets your episodes from your new feed.` : undefined}>{word}</StatusWord>,
      action, d.auto ? null : steps(d));
  };
  // YouTube is one choice (Andrew, 2 Dec: "Build A"): the videos we post and the feed in YouTube Studio land on the same
  // channel, so doing both puts every episode there twice. Its card says which way it goes; the choice opens under it.
  const yt = DIRS.find((d) => d.key === "youtube")!;
  const ytAudio = s.youtubeMode === "audio", ytFeed = isLive("youtube") || !!dirs.youtube?.state;
  const ytTwice = !ytAudio && youtubeReady && ytFeed;
  const ytCard = card({ key: "youtube", name: "YouTube & YouTube Music" },
    ytAudio ? <StatusWord tone={about(yt).tone} testId="hosting-dir-state-youtube">{about(yt).word}</StatusWord>
      : <StatusWord tone={ytTwice ? "wait" : youtubeReady ? "live" : "off"} testId="hosting-dir-state-youtube">{ytTwice ? "Set up two ways: episodes can show twice" : youtubeReady ? "Channel connected" : "Not connected"}</StatusWord>,
    press("youtube", ytTwice ? "Fix it" : (ytAudio ? ytFeed : youtubeReady) ? "Manage" : "Set up", ytTwice || !(ytAudio ? ytFeed : youtubeReady)),
    <YouTubeCard h={h} youtubeReady={youtubeReady} feedThere={ytFeed} onSaved={onSaved} audioRow={steps(yt)} />);
  return (
    <div data-testid="hosting-directories">
      <h2 className="text-lg font-bold tracking-tight">Podcast platforms</h2>
      <p className="text-sm text-muted-foreground [text-wrap:pretty]">{moved ? (s.redirectOk ? "Your old feed forwards here, so each app moves over on its own." : "Your show is in these already, by your old feed. Forwarding it (above) moves each one here. List it only where it isn't yet.") : "List your show once in each. New episodes reach them on their own."}</p>
      {listed > 0 && <p className="mt-1 text-xs font-medium text-foreground" data-testid="hosting-dir-count">Live on {listed} of {DIRS.length} apps</p>}
      <ul className="mt-3 grid gap-3 [grid-auto-flow:dense] xl:grid-cols-2">
        {[...DIRS.slice(0, 2), yt, ...DIRS.slice(2).filter((d) => d.key !== "youtube")].map((d) => (d.key === "youtube" ? ytCard : renderCard(d)))}
      </ul>
    </div>
  );
}

/** "Post my videos" (youtubeMode "always") or "Audio only" ("audio", the feed in YouTube Studio); then only what that way needs. */
function YouTubeCard({ h, youtubeReady, feedThere, onSaved, audioRow }: { h: Hosted; youtubeReady: boolean; /** The feed is (being) set up in YouTube Studio. */ feedThere: boolean; onSaved: () => void; audioRow: React.ReactNode }) {
  const { toast } = useToast();
  const s = h.show;
  const saved = s.youtubeMode === "audio" ? "audio" : "video";
  const [mode, setModeState] = useState<"video" | "audio">(saved);
  useEffect(() => setModeState(saved), [s.id, saved]);
  const setMode = async (m: "video" | "audio") => {
    if (m === mode) return;
    setModeState(m);
    try { await apiRequest("PATCH", `/api/host/hosting/shows/${s.id}`, { youtubeMode: m === "audio" ? "audio" : "always" }); onSaved(); }
    catch (e) { setModeState(saved); toast({ title: "Didn't save", description: (e as Error).message, variant: "destructive" }); }
  };
  const opt = (k: "video" | "audio", title: string, sub: string) => (
    <button type="button" role="radio" aria-checked={mode === k} onClick={() => void setMode(k)} data-testid={`hosting-yt-pick-${k}`}
      className={`flex min-w-0 flex-1 items-start gap-2.5 rounded-xl border p-3 text-left ${mode === k ? "border-[#053877] ring-1 ring-[#053877] dark:border-[#8fb5e8] dark:ring-[#8fb5e8]" : "border-border hover:border-[#053877]/40"}`}>
      <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${mode === k ? "border-[#053877] bg-[#053877] dark:border-[#8fb5e8] dark:bg-[#8fb5e8]" : "border-[#98a2b3] bg-background"}`}>{mode === k && <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-[#0b1220]" />}</span>
      <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-muted-foreground [text-wrap:pretty]">{sub}</span></span>
    </button>
  );
  return (
    <div data-testid="hosting-youtube-section">
      <p className="pb-3 text-sm [text-wrap:pretty]">Pick one way. Doing both puts every episode on your channel&nbsp;twice.</p>
      <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup" aria-label="How your show goes on YouTube">
        {opt("video", "Post my videos", "We post each episode with video to your channel.")}
        {opt("audio", "Audio only", "YouTube makes your show from your feed. Set up once.")}
      </div>
      {mode === "video" ? (
        <div className="mt-3 border-t border-border pt-2" data-testid="hosting-yt-video">
          {youtubeReady
            ? <p className="py-1 text-xs text-muted-foreground [text-wrap:pretty]">They go to your YouTube channel{s.youtubePlaylistId ? <>, in your show's YouTube podcast. It shows in YouTube Music&nbsp;too.</> : <>, with their title, notes and&nbsp;picture.</>}</p>
            : <p className="py-1 text-sm">Connect your YouTube channel first. <a href="/host/dashboard/social" className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]" data-testid="hosting-yt-connect">Connect&nbsp;YouTube</a></p>}
          {feedThere && <p className="flex items-start gap-1.5 py-1 text-xs text-foreground [text-wrap:pretty]" data-testid="hosting-yt-twice"><AlertCircle className="mt-px h-3.5 w-3.5 shrink-0 text-[#b36b00] dark:text-[#F0A71F]" /><span>Your feed is set up in YouTube Studio too, so each episode can show twice. Remove that podcast in YouTube Studio, or pick Audio&nbsp;only.</span></p>}
          {h.episodes.some((e) => e.hasVideo)
            ? <YouTubeEpisodes h={h} ready={youtubeReady} onDone={onSaved} />
            : <p className="py-1 text-sm text-muted-foreground [text-wrap:pretty]">Episodes made from a video (an MP4 you upload, or a Library recording) show here. This show's are audio only so&nbsp;far.</p>}
        </div>
      ) : (
        <div className="mt-3 border-t border-border pt-3" data-testid="hosting-yt-audio">{audioRow}</div>
      )}
    </div>
  );
}

/** "Dec 16 at 8:30 am". */
const whenOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} at ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }).replace(/\s?([AP])M$/i, (_, x: string) => ` ${x.toLowerCase()}m`)}`;
};

/** Their episodes with video on their channel: one plain status each, and at most one thing to press (Andrew, 2 Dec: "Build A").
 *  No "Post again": it made a second copy (Podcasting, 2 Dec), and the server now refuses one with a 409. */
function YouTubeEpisodes({ h, ready, onDone }: { h: Hosted; ready: boolean; onDone: () => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState<number | null>(null);
  const always = h.show.youtubeMode === "always";
  const send = async (e: Ep, method: "POST" | "PATCH", path: string, body: object, done?: { title: string; description?: string }) => {
    setBusy(e.id);
    try {
      const r = await apiRequest(method, `/api/host/hosting/episodes/${e.id}${path}`, body);
      const out = method === "PATCH" ? ((await r.json()) as { youtubeError?: string }) : {};
      if (out.youtubeError) toast({ title: "Not posted", description: out.youtubeError, variant: "destructive" });
      else if (done) toast(done);
      onDone();
    } catch (err) {
      const msg = (err as Error).message;
      if ((err as { status?: number }).status === 409) { toast({ title: "Already on YouTube", description: msg }); onDone(); }
      else toast({ title: /Social screen/.test(msg) ? "Connect YouTube first" : "Not posted", description: msg, variant: /Social screen/.test(msg) ? undefined : "destructive" });
    } finally { setBusy(null); }
  };
  return (
    <ul className="divide-y divide-border" data-testid="hosting-youtube">
      {h.episodes.filter((e) => e.hasVideo).map((e) => {
        let yt: { at?: string; state?: string; error?: string } = {};
        try { yt = e.youtube ? JSON.parse(e.youtube) : {}; } catch { yt = {}; }
        const sent = yt.state === "sent" || (!yt.state && !!yt.at) || !!e.ytLibrary;
        const out = e.status === "published" && Date.parse(e.publishedAt) <= Date.now();
        const later = e.status === "published" && !out;
        // Out: posted now. Scheduled: asked for, so it goes up at its time with the 15-minute run.
        const post = () => void send(e, later ? "PATCH" : "POST", later ? "" : "/youtube", later ? { youtube: true } : {},
          later ? { title: `Goes to YouTube ${whenOf(e.publishedAt)}` } : { title: "On its way to YouTube", description: "It uploads in the next few minutes." });
        const skip = (on: boolean) => () => void send(e, "POST", "/youtube/skip", { skip: on });
        // The state and its one button come from youtubeRow (lib/youtubeTick.ts, tested); this only words them.
        const row = youtubeRow({ yt, sent, status: e.status, later, wanted: !!e.youtubeWanted, always });
        const status = {
          sent: `On YouTube since ${dateOf(yt.at ?? e.ytLibrary ?? "")}`,
          skipped: "Kept off YouTube",
          working: "Posting to YouTube now",
          later: `Posts ${whenOf(e.publishedAt)}`,
          soon: "Posting to YouTube in the next few minutes",
          failed: `Didn't post: ${yt.error || "try again"}`,
          "draft-always": "Goes up when you publish it",
          "draft-ask": "Not out yet. Check YouTube when you publish it.",
          none: "Not on YouTube",
        }[row.kind];
        let act: { label: string; run: () => void; quiet?: boolean; channel?: boolean; id: string } | { label: string; href: string } | null = null;
        if (row.action === "open") { if (e.ytUrl) act = { label: "Open", href: e.ytUrl }; }
        else if (row.action === "undo") act = { label: "Undo", run: skip(false), quiet: true, id: "undo" };
        else if (row.action === "skip") act = { label: "Don't post", run: skip(true), quiet: true, id: "skip" };
        else if (row.action === "retry") act = { label: "Try again", run: post, channel: true, id: "post" };
        else if (row.action === "post") act = { label: "Post it", run: post, channel: true, id: "post" };
        return (
          <li key={e.id} className="flex items-center gap-3 py-2.5" data-testid={`hosting-yt-row-${e.id}`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{e.title}</span>
              <span className={`block text-xs ${yt.state === "failed" && !sent ? "text-destructive" : "text-muted-foreground"}`}>{status}</span>
            </span>
            {act && <span className="shrink-0">{"href" in act
              ? <a href={act.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid={`hosting-yt-open-${e.id}`}>{act.label} <ExternalLink className="h-3.5 w-3.5" /></a>
              : <Button size="sm" variant={act.quiet ? "ghost" : "outline"} onClick={act.run} disabled={busy != null || (!!act.channel && !ready)} className={`h-8 gap-1.5 rounded-lg ${act.quiet ? "-mr-3 text-muted-foreground" : ""}`} data-testid={`hosting-yt-${act.id}-${e.id}`}>{busy === e.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{act.label}</Button>}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** The show they told us about at sign-up, hosted somewhere else: what it is, and moving it here in one press. */
export function YourShowElsewhere({ name, rss, onMoved }: { name: string; rss: string; onMoved: () => void }) {
  const { toast } = useToast();
  const found = useQuery<{ title: string; host: string; rss: string; image: string; apple: string; episodes: number }[]>({
    queryKey: ["/api/host/find-show", name],
    queryFn: async () => (await apiRequest("GET", `/api/host/find-show?q=${encodeURIComponent(name)}`)).json(),
    enabled: name.length > 1,
    staleTime: 3600_000,
  });
  const show = (found.data ?? []).find((x) => x.rss === rss);
  const move = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/host/hosting/import", { feedUrl: rss })).json() as Promise<{ episodes: number }>,
    onSuccess: (r) => { toast({ title: "Your show is here", description: `${r.episodes} episode${r.episodes === 1 ? "" : "s"} moved over. Next: forward your old feed so your subscribers follow.` }); onMoved(); },
    onError: (e: Error) => saidShowLimit(e) || toast({ title: "Couldn't move it", description: e.message.replace(/^\d+:\s*/, ""), variant: "destructive" }),
  });
  let host = "";
  try { host = new URL(rss).hostname.replace(/^(www|feeds?|rss)\./, ""); } catch { /* fine */ }
  // Already hosted here, on another account: importing would copy it under a second feed address. Moving between accounts is
  // admin-only (Andrew, 23 Nov: "Admin-only is fine"), so the card asks us instead, and we move it (Admin → contact → Move).
  const elsewhere = useQuery<{ elsewhere: boolean; title?: string; asked?: boolean }>({
    queryKey: ["/api/host/hosting/elsewhere", rss],
    queryFn: async () => (await apiRequest("GET", `/api/host/hosting/elsewhere?rss=${encodeURIComponent(rss)}`)).json(),
    staleTime: 60_000,
  });
  const ours = elsewhere.data?.elsewhere ?? /(^|\.)militaryvoices?\.ai$/i.test(host);
  const [asked, setAsked] = useState(false);
  const ask = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/host/hosting/ask-move", { rss })).json(),
    onSuccess: () => setAsked(true),
    onError: (e: Error) => toast({ title: "Not sent yet", description: e.message.replace(/^\d+:\s*/, ""), variant: "destructive" }),
  });
  const sent = asked || !!elsewhere.data?.asked;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-[#053877]/25 bg-[#053877]/[0.04] p-5 text-left" data-testid="hosting-yours">
      {show?.image ? <img src={show.image} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover shadow-sm" /> : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-[#053877] text-2xl font-bold text-white">{name.charAt(0)}</span>}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Your show</p>
        <p className="mt-0.5 text-lg font-semibold">{show?.title || name}</p>
        <p className="text-sm text-muted-foreground">{[show?.episodes ? `${show.episodes} episodes` : "", host && `hosted at ${host}`].filter(Boolean).join(" · ")}{show?.apple ? <> · <a href={show.apple} target="_blank" rel="noreferrer" className="hover:underline">on Apple Podcasts</a></> : null}</p>
        <p className="mt-1 text-sm">{!ours ? "It's on your card and Social Bio Link already. Host it here and your downloads are counted the way sponsors count them."
          : sent ? <span className="font-medium text-emerald-700 dark:text-emerald-400" data-testid="hosting-ask-sent">Sent. We'll move it with its feed, listings and downloads unchanged, and email you when it's done.</span>
          : "This show is hosted on another MilitaryVoices account. We'll move it to this one, with its feed, listings and downloads unchanged."}</p>
      </div>
      {ours && !sent && <Button onClick={() => ask.mutate()} disabled={ask.isPending || elsewhere.isLoading} className="h-10 gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-ask-move">{ask.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> Sending…</> : "Ask us to move it"}</Button>}
      {!ours && <Button onClick={() => move.mutate()} disabled={move.isPending} className="h-10 gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-move-yours">{move.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> Moving…</> : "Move it here"}</Button>}
    </div>
  );
}

/** Move a show here from its old host: its feed brings every episode, with their IDs, so no app plays one twice. */
function ImportShow({ onDone, initialUrl = "" }: { onDone: () => void; initialUrl?: string }) {
  const { toast } = useToast();
  const [url, setUrl] = useState(initialUrl);
  const go = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/host/hosting/import", { feedUrl: url.trim() })).json() as Promise<{ episodes: number }>,
    onSuccess: (r) => { toast({ title: "Your show is here", description: `${r.episodes} episode${r.episodes === 1 ? "" : "s"} moved over. Next: forward your old feed so your subscribers follow.` }); onDone(); },
    onError: (e: Error) => saidShowLimit(e) || toast({ title: "Couldn't move that show", description: e.message.replace(/^\d+:\s*/, ""), variant: "destructive" }),
  });
  return (
    <div className="mt-4 rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="hosting-import">
      <p className="font-semibold">Already hosted somewhere else? Move your show here</p>
      <p className="mt-0.5 text-sm text-muted-foreground">Paste your show's RSS feed. We bring every episode, its notes and its artwork. Your subscribers follow once your old host forwards the feed (we'll show you how).</p>
      <form onSubmit={(e) => { e.preventDefault(); go.mutate(); }} className="mt-3 flex flex-wrap gap-2">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://feeds.yourhost.com/your-show" className="h-10 min-w-0 flex-1" data-testid="hosting-import-url" />
        <Button type="submit" disabled={go.isPending || !/^https?:\/\//.test(url.trim())} className="h-10 gap-1.5 rounded-lg bg-[#053877] text-white hover:bg-[#0a4a99]">{go.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> Moving…</> : "Move my show"}</Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">It's in your old host's settings, often under Distribution or RSS. Buzzsprout, Libsyn, Transistor, Podbean, RSS.com, Spotify for Creators and the rest all have one.</p>
    </div>
  );
}

/** After a move: forward the old feed (a 301) so Apple, Spotify and every app move the subscribers, then check it took. */
function MoveSubscribers({ h, onDone }: { h: Hosted; onDone: () => void }) {
  const { toast } = useToast();
  const s = h.show;
  const check = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/host/hosting/shows/${s.id}/redirect-check`, {})).json() as Promise<{ ok: boolean; tagged: boolean; hops: { url: string; status: number }[] }>,
    onSuccess: (r) => {
      onDone();
      toast(r.ok ? { title: "Forwarding works", description: "Your old feed sends apps here. Subscribers move over as each app checks in, usually within a few days." } : r.tagged ? { title: "Almost", description: "Your old feed names the new address, but doesn't forward yet. Turn on the redirect (301) at your old host too." } : { title: "Not forwarding yet", description: `Your old feed still answers itself (${r.hops.map((x) => x.status).join(" → ") || "no answer"}). Turn on the redirect at your old host, then check again.`, variant: "destructive" });
    },
    onError: (e: Error) => toast({ title: "Couldn't check", description: e.message, variant: "destructive" }),
  });
  const { toast: t2 } = useToast();
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="hosting-move">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[16rem] flex-1">
          <p className="flex items-center gap-2 font-semibold">{s.redirectOk ? <><Check className="h-4 w-4 text-emerald-600" /> Your subscribers are following</> : "Bring your subscribers with you"}</p>
          {s.redirectOk ? (
            <p className="mt-1 text-sm text-muted-foreground">Your old feed forwards here{s.redirectCheckedAt ? ` (checked ${dateOf(s.redirectCheckedAt)})` : ""}. Keep your old host's account open for four weeks while every app catches up, then you can close it.</p>
          ) : (
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
              {/buzzsprout\.com/i.test(s.importedFrom ?? "")
                ? <li>In Buzzsprout, go to <b>Settings</b>, then <b>Podcast Settings</b>, then the <b>Redirect</b> tab.</li>
                : <li>At your old host, find <b>Redirect feed</b>, <b>301 redirect</b> or <b>Move to a new host</b> (usually in the show's settings, under RSS or Distribution).</li>}
              <li>Paste your new feed address: <button type="button" onClick={() => navigator.clipboard.writeText(h.feedUrl).then(() => t2({ title: "Copied" }))} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs hover:bg-muted/70">{h.feedUrl.replace(/^https:\/\//, "")} <Copy className="h-3 w-3" /></button></li>
              <li>Save, then press <b>Check the redirect</b>. Keep the old account open for four weeks while the apps catch up.</li>
            </ol>
          )}
          {!s.redirectOk && (
            <div className="mt-3 rounded-xl bg-[#F0A71F]/10 px-3 py-2.5 text-sm">
              <p className="font-semibold">Can't get into your old host?</p>
              <p className="mt-0.5 text-muted-foreground">Ask their support to turn on the redirect to your new feed; hosts do this even for paused or unpaid accounts. And if you own your Apple listing, you can change its feed address yourself in Apple Podcasts Connect (your show's information, RSS feed).</p>
            </div>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Old feed: <span className="break-all font-mono">{s.importedFrom}</span></p>
        </div>
        <Button variant="outline" onClick={() => check.mutate()} disabled={check.isPending} className="h-9 gap-1.5 rounded-full" data-testid="hosting-redirect-check">{check.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />} Check the redirect</Button>
      </div>
    </div>
  );
}

/** The owner email: Apple and Spotify send their confirmation there, so only a confirmed one goes in the feed. */
function OwnerEmail({ h, onDone }: { h: Hosted; onDone: () => void }) {
  const { toast } = useToast();
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const s = h.show;
  const send = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/host/hosting/shows/${s.id}/owner-email/send`, {})).json(),
    onSuccess: () => { setSent(true); toast({ title: "Code sent", description: `Check ${s.ownerEmail}.` }); },
    onError: (e: Error) => toast({ title: "Couldn't send it", description: e.message.replace(/^\d+:\s*/, ""), variant: "destructive" }),
  });
  const confirm = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/host/hosting/shows/${s.id}/owner-email/confirm`, { code })).json(),
    onSuccess: () => { setSent(false); setCode(""); toast({ title: "Email confirmed", description: "It's in your feed now." }); onDone(); },
    onError: (e: Error) => toast({ title: "Not confirmed", description: e.message.replace(/^\d+:\s*/, ""), variant: "destructive" }),
  });
  if (!s.ownerEmail) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" data-testid="hosting-owner">
      <span className="text-muted-foreground">Owner email</span>
      <span className="font-medium">{s.ownerEmail}</span>
      {h.ownerConfirmed ? (
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400"><Check className="h-3.5 w-3.5" /> Confirmed</span>
      ) : sent ? (
        <form onSubmit={(e) => { e.preventDefault(); confirm.mutate(); }} className="flex items-center gap-1.5">
          <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" placeholder="6-digit code" className="h-7 w-28 text-xs" autoFocus />
          <Button type="submit" size="sm" disabled={code.length !== 6 || confirm.isPending} className="h-7 rounded-full px-3 text-xs">Confirm</Button>
          <button type="button" onClick={() => send.mutate()} className="text-muted-foreground underline">Resend</button>
        </form>
      ) : (
        <>
          <span className="font-semibold text-[#8a5a00] dark:text-[#F0A71F]">Not confirmed</span>
          <button type="button" onClick={() => send.mutate()} disabled={send.isPending} className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]" data-testid="hosting-owner-send">{send.isPending ? "Sending…" : "Send me a code"}</button>
        </>
      )}
    </div>
  );
}

/** Copies text; falls back to a hidden textarea where the clipboard API is refused (an embedded browser, an older Safari). */
async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* fall back */ }
  try {
    const el = document.createElement("textarea");
    el.value = t; el.setAttribute("readonly", ""); el.style.position = "fixed"; el.style.opacity = "0";
    document.body.appendChild(el); el.select();
    const ok = document.execCommand("copy");
    el.remove();
    return ok;
  } catch { return false; }
}

/** The show's feed address inside a "paste your feed" step, with Copy (Andrew, 27 Nov: "we need to give them the URL"). */
function FeedCopy({ url, testId }: { url: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="mt-1 flex max-w-full items-center gap-2 rounded-lg border border-border bg-muted/50 py-1 pl-3 pr-1" data-testid={testId}>
      <span className="min-w-0 flex-1 truncate font-mono text-xs" title={url}>{url}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => { void copyText(url).then((ok) => { if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); } }); }} className="h-7 shrink-0 gap-1 rounded-md px-2 text-xs" data-testid={testId ? `${testId}-copy` : undefined}>
        {copied ? <><Check className="h-3 w-3" /> Copied</> : <><Copy className="h-3 w-3" /> Copy</>}
      </Button>
    </span>
  );
}

function FeedLink({ url }: { url: string }) {
  const { toast } = useToast();
  return (
    <button type="button" onClick={() => navigator.clipboard.writeText(url).then(() => toast({ title: "Feed address copied", description: "Paste it into Apple Podcasts Connect or Spotify for Creators." }))} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1.5 text-xs font-medium hover:bg-muted" title="Copy your RSS feed address" data-testid="hosting-feed">
      <Radio className="h-3.5 w-3.5 shrink-0 text-[#b36b00]" /> <span className="truncate">{url.replace(/^https:\/\//, "")}</span> <Copy className="h-3 w-3 shrink-0 text-muted-foreground" />
    </button>
  );
}

/** An episode's picture: the still from its video (made for it), or one they choose. */
function EpisodeArt({ ep, fallback, onDone }: { ep: Ep; fallback: string; onDone: () => void }) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const go = async (file: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await shrinkImage(file));
      const r = await fetch(`/api/host/hosting/episodes/${ep.id}/artwork`, { method: "POST", body: fd, credentials: "include" });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message || "Couldn't use that image.");
      onDone();
    } catch (e) {
      toast({ title: "Picture not changed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const src = ep.picture || fallback;
  return (
    <>
      <input ref={input} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => e.target.files?.[0] && void go(e.target.files[0])} />
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-muted" title="The episode's picture. Tap to change it." data-testid={`hosting-episode-art-${ep.id}`}>
        {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-muted-foreground"><ImagePlus className="h-4 w-4" /></span>}
        <span className={`absolute inset-0 flex items-center justify-center bg-black/50 text-[10px] font-semibold text-white transition-opacity ${busy ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Change"}</span>
      </button>
    </>
  );
}

function ArtworkButton({ show, onDone }: { show: HostedShowRow; onDone: () => void }) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  // Change cover opens a square crop first (Andrew, 23 Nov: "Change cover with a square crop"). Too small for Apple: said
  // before the crop, never blown up to fit.
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const closeCrop = () => { if (cropSrc) URL.revokeObjectURL(cropSrc); setCropSrc(null); if (input.current) input.current.value = ""; };
  const pick = async (file: File) => {
    let side = 0;
    try { const bmp = await createImageBitmap(file); side = Math.min(bmp.width, bmp.height); bmp.close(); } catch { side = -1; }
    if (side >= 0 && side < 1400) {
      if (input.current) input.current.value = "";
      return toast({ title: "That picture is too small", description: `It's ${side} pixels on its short side. Apple and Spotify ask for at least 1400 × 1400.`, variant: "destructive" });
    }
    if (side < 0) return void go(file); // a picture the browser can't read (HEIC): the server judges it
    setCropSrc(URL.createObjectURL(file));
  };
  const go = async (file: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await shrinkImage(file));
      const r = await fetch(`/api/host/hosting/shows/${show.id}/artwork`, { method: "POST", body: fd, credentials: "include" });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message || "Couldn't use that image.");
      onDone();
    } catch (e) {
      toast({ title: "Cover art not changed", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <>
      <input ref={input} id={`hosting-art-input-${show.id}`} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => e.target.files?.[0] && void pick(e.target.files[0])} />
      <PhotoCropDialog kind="cover" open={!!cropSrc} imageSrc={cropSrc} onCancel={closeCrop} onConfirm={(blob) => { closeCrop(); void go(new File([blob], "cover.jpg", { type: "image/jpeg" })); }} />
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className="group relative h-32 w-32 shrink-0 overflow-hidden rounded-2xl border border-border bg-muted" title="Cover art: square JPG or PNG, 1400 to 3000 pixels" data-testid="hosting-artwork">
        {show.artworkUrl ? <img src={show.artworkUrl} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground"><ImagePlus className="h-6 w-6" /> Cover art</span>}
        <span className={`absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-semibold text-white transition-opacity ${busy ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : "Change"}</span>
      </button>
    </>
  );
}

function ShowForm({ show, categories, onSaved, focus = "" }: { show: HostedShowRow; categories: Record<string, string[]>; onSaved: () => void; focus?: string }) {
  const { toast } = useToast();
  const [f, setF] = useState<Partial<HostedShowRow>>({});
  const v = { ...show, ...f };
  const set = (k: keyof HostedShowRow, val: unknown) => setF((x) => ({ ...x, [k]: val }));
  const save = useMutation({
    mutationFn: async () => (await apiRequest("PATCH", `/api/host/hosting/shows/${show.id}`, f)).json(),
    onSuccess: () => { onSaved(); setF({}); toast({ title: "Show details saved" }); },
    onError: (e: Error) => toast({ title: "Couldn't save", description: e.message, variant: "destructive" }),
  });
  const label = "block text-xs font-semibold text-muted-foreground";
  const dirty = Object.keys(f).length > 0;
  return (
    <div className="space-y-4" data-testid="hosting-details">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="text-base font-semibold">Show details</h2>
        <p className="mb-4 mt-0.5 text-sm text-muted-foreground">What Apple, Spotify and every podcast app show about your podcast.</p>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        {/* The cover, changed right here (a square crop first). */}
        <div className="mx-auto w-40 shrink-0 text-center sm:mx-0" data-testid="hosting-details-cover">
          <button type="button" onClick={() => document.getElementById(`hosting-art-input-${show.id}`)?.click()} className="block aspect-square w-40 overflow-hidden rounded-2xl border border-border bg-muted" aria-label="Change cover">
            {show.artworkUrl ? <img src={show.artworkUrl} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground"><ImagePlus className="h-7 w-7" /> No cover yet</span>}
          </button>
          <Button type="button" variant="outline" onClick={() => document.getElementById(`hosting-art-input-${show.id}`)?.click()} className="mt-2.5 h-9 w-full rounded-full font-semibold text-[#053877] dark:text-[#8fb5e8]" data-testid="hosting-change-cover">{show.artworkUrl ? "Change cover" : "Add a cover"}</Button>
          <p className="mt-1.5 text-xs leading-snug text-muted-foreground">Square, at least 1400&nbsp;×&nbsp;1400. We crop it for&nbsp;you.</p>
        </div>
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
          <label className={`${label} sm:col-span-2`}>Show name<Input autoFocus={focus === "title"} value={v.title} onChange={(e) => set("title", e.target.value)} className="mt-1 font-normal text-foreground" /></label>
          <label className={`${label} sm:col-span-2`}>Description<Textarea autoFocus={focus === "description"} value={v.description} onChange={(e) => set("description", e.target.value)} rows={9} className="mt-1 font-normal text-foreground" placeholder="What the show is about, who it's for, and who hosts it." /></label>
          <label className={`${label} sm:col-span-2`}>Host details (under every episode)
            <Textarea autoFocus={focus === "signoff"} value={v.episodeFooter ?? ""} onChange={(e) => set("episodeFooter", e.target.value)} rows={11} className="mt-1 font-normal text-foreground" placeholder={"Your name and title\nYour website and social links\nYour email"} data-testid="hosting-signoff" />
            <span className="mt-1 block font-normal">Added at the end of every episode's notes on Apple, Spotify and YouTube: who you are, your links, how to reach&nbsp;you. Don't add them to your notes as&nbsp;well.</span>
          </label>
          <label className={label}>Host or author<Input value={v.author} onChange={(e) => set("author", e.target.value)} className="mt-1 font-normal text-foreground" /></label>
          <label className={label}>Owner email<Input autoFocus={focus === "ownerEmail"} type="email" value={v.ownerEmail} onChange={(e) => set("ownerEmail", e.target.value)} className="mt-1 font-normal text-foreground" /></label>
          <label className={label}>Category
            <Select wrap="mt-1 w-full" value={v.category} onChange={(e) => { set("category", e.target.value); set("subcategory", ""); }} className="h-9 rounded-md border border-input bg-background pl-2.5 text-sm font-normal text-foreground">
              {Object.keys(categories).map((c) => <option key={c}>{c}</option>)}
            </Select>
          </label>
          <label className={label}>Subcategory
            <Select wrap="mt-1 w-full" value={v.subcategory} onChange={(e) => set("subcategory", e.target.value)} disabled={!(categories[v.category] ?? []).length} className="h-9 rounded-md border border-input bg-background pl-2.5 text-sm font-normal text-foreground disabled:opacity-50">
              <option value="">None</option>
              {(categories[v.category] ?? []).map((c) => <option key={c}>{c}</option>)}
            </Select>
          </label>
          <label className={label}>Website (optional)<Input value={v.website} onChange={(e) => set("website", e.target.value)} className="mt-1 font-normal text-foreground" placeholder="https://" /></label>
          <label className={label}>Copyright (optional)<Input value={v.copyright} onChange={(e) => set("copyright", e.target.value)} className="mt-1 font-normal text-foreground" placeholder={`© ${new Date().getFullYear()} ${v.author || v.title}`} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.explicit} onChange={(e) => set("explicit", e.target.checked)} /> Explicit language</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.showType === "serial"} onChange={(e) => set("showType", e.target.checked ? "serial" : "episodic")} /> Listen in order (a series)</label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={v.aiVoice} onChange={(e) => set("aiVoice", e.target.checked)} className="mt-1 font-normal text-foreground" data-testid="hosting-ai-voice" /><span>AI voices (a synthetic host or narrator)<span className="block text-xs text-muted-foreground">Listen Notes doesn't list AI-voiced shows, so we won't send this one there.</span></span></label>
        </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          {dirty && <Button variant="outline" onClick={() => setF({})}>Undo changes</Button>}
          <Button onClick={() => save.mutate()} disabled={save.isPending || !dirty} className="bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-details-save">{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Deleting the show, at the bottom of Settings → Redirect (Andrew, 23 Nov): a pop-up that says what goes and points to
 * moving first. It goes to Recently deleted for 15 days, so it can be put back.
 */
/** Archived shows (24 Nov 2026): put away by the team, nothing deleted, the feed still plays. One button brings each back. */
function ArchivedShows({ list, onBack }: { list: Archived[]; onBack: (id: number) => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(0);
  const back = async (a: Archived) => {
    setBusy(a.id);
    try {
      await apiRequest("PUT", `/api/host/hosting/shows/${a.id}/archive`, { archived: false });
      toast({ title: `${a.title || "Your show"} is back`, description: "It's on your dashboard and in your show lists again." });
      onBack(a.id);
    } catch (e) {
      if (!saidShowLimit(e)) toast({ title: "Couldn't bring it back", description: (e as Error).message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" });
    }
    setBusy(0);
  };
  return (
    <div className="mt-8 max-w-2xl rounded-xl border border-border p-4" data-testid="hosting-archived">
      <h3 className="text-sm font-semibold">Archived shows</h3>
      <p className="mt-0.5 text-xs text-muted-foreground">Put away, not deleted. Their episodes, clips and stats are kept, and their feeds still play in every app.</p>
      <ul className="mt-3 space-y-2">
        {list.map((a) => (
          <li key={a.id} className="flex items-center gap-3" data-testid={`archived-show-${a.id}`}>
            {a.artworkUrl ? <img src={a.artworkUrl} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" /> : <div className="h-10 w-10 shrink-0 rounded-md bg-muted" />}
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.title || "Untitled show"}</span>
            <Button size="sm" variant="outline" disabled={busy === a.id} onClick={() => void back(a)} data-testid={`unarchive-show-${a.id}`}>{busy === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Unarchive"}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DeleteShow({ show, onDeleted }: { show: HostedShowRow; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-6 flex justify-center" data-testid="hosting-delete-area">
      <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-red-700 hover:underline dark:text-red-400" data-testid="hosting-delete">Delete this show</button>
      <DeleteShowDialog show={show} open={open} onClose={() => setOpen(false)} onDeleted={onDeleted} />
    </div>
  );
}

/** The one delete confirm, from Settings → Redirect or a show card's ⋯ menu: type the name, 15 days in Recently deleted. */
function DeleteShowDialog({ show, open, onClose, onDeleted, fromCard }: { show: HostedShowRow; open: boolean; onClose: () => void; onDeleted: () => void; fromCard?: boolean }) {
  const { toast } = useToast();
  const [sure, setSure] = useState("");
  const del = useMutation({
    mutationFn: async () => (await apiRequest("DELETE", `/api/host/hosting/shows/${show.id}`, { confirm: sure })).json(),
    onSuccess: () => { setSure(""); onClose(); onDeleted(); toast({ title: "Show deleted", description: "Its feed has stopped. Put it back from Recently deleted within 15 days." }); },
    onError: (e: Error) => toast({ title: "Not deleted", description: e.message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" }),
  });
  const close = () => { setSure(""); onClose(); };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {show.title}?</DialogTitle>
          <DialogDescription>Are you sure? All of your episodes will be deleted, and your feed stops, so Apple, Spotify and the other apps lose the&nbsp;show.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {show.newFeedUrl
            ? <p className="rounded-lg bg-muted/60 px-3 py-2"><b>Your move is on.</b> Deleting stops the forward, so any app that hasn't followed yet loses the show. Wait until Apple and Spotify show your new&nbsp;host.</p>
            : <p className="rounded-lg bg-muted/60 px-3 py-2"><b>Moving to a new host?</b> Do that first {fromCard ? <>under the show's Settings → Redirect</> : <>with the steps above</>}: they copy every episode over and your subscribers come with you. Download your stats there too.</p>}
          <p>We keep it in Recently deleted for 15 days, in case you change your mind. Type the show's name to delete&nbsp;it.</p>
          <Input value={sure} onChange={(e) => setSure(e.target.value)} placeholder={show.title} data-testid="hosting-delete-confirm" />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={close}>Keep it</Button>
          <Button onClick={() => del.mutate()} disabled={del.isPending || sure.trim().toLowerCase() !== show.title.trim().toLowerCase()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" data-testid="hosting-delete-go">{del.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Delete this show</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Their downloads, every day since the first one, as a spreadsheet: before a move, since their new host counts from then on. */
async function downloadStats(title: string): Promise<boolean> {
  const r = (await (await apiRequest("GET", "/api/host/podcast-stats")).json()) as { sources: { source: string; showName: string; data: PodcastStatsData }[] };
  const d = r.sources.find((x) => x.source === "militaryvoices" && x.showName === title)?.data;
  if (!d) return false;
  const cell = (v: string | number) => (typeof v === "number" ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const apps = Object.keys(d.appDays ?? {}).sort();
  const lines = [
    ["Date", "Downloads", ...apps].map(cell).join(","),
    ...(d.series ?? []).map((x) => [x.date, x.count, ...apps.map((a) => d.appDays?.[a]?.[x.date] ?? 0)].map(cell).join(",")),
    "",
    ["Episode", "Published", "Downloads"].map(cell).join(","),
    ...d.episodes.map((e) => [e.title, e.published, e.count].map(cell).join(",")),
  ];
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${title.replace(/[^\w -]+/g, "").trim() || "podcast"} downloads.csv` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

/**
 * Moving the show to another host, as its own card with every step (Andrew, 23 Nov: "put a whole section down there,
 * move to another host, and leave 'Optional' out … make sure we have all the steps that are entailed in moving it over").
 * Saving the new host's feed address turns on the 301 and Apple's new-feed tag; clearing it stops the move.
 */
function MoveHost({ show, feedUrl, onSaved }: { show: HostedShowRow; feedUrl: string; onSaved: () => void }) {
  const { toast } = useToast();
  const [url, setUrl] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const moving = !!show.newFeedUrl;
  const valid = /^https?:\/\/\S+\.\S+/i.test(url.trim()) && !url.trim().startsWith(feedUrl);
  const save = useMutation({
    mutationFn: async (newFeedUrl: string) => (await apiRequest("PATCH", `/api/host/hosting/shows/${show.id}`, { newFeedUrl })).json(),
    onSuccess: (_d, newFeedUrl) => {
      setConfirm(false); setUrl(""); onSaved();
      toast(newFeedUrl ? { title: "Your feed is moving", description: "Every app is being sent to your new host. Keep this show here so the forward keeps working." } : { title: "Move stopped", description: "Your feed is here again, and the apps read it from MilitaryVoices." });
    },
    onError: (e: Error) => toast({ title: "Couldn't save that", description: e.message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" }),
  });
  const stats = async () => {
    setBusy(true);
    try { if (!(await downloadStats(show.title))) toast({ title: "No downloads yet", description: "There's nothing to save until the show has an episode out." }); }
    catch { toast({ title: "Couldn't get your stats", description: "Try again in a minute.", variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const statsBtn = (
    <Button type="button" variant="outline" size="sm" onClick={stats} disabled={busy} className="mt-2 h-8 gap-1.5 rounded-full text-xs" data-testid="move-stats">
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download your stats
    </Button>
  );
  const copyFeed = (
    <button type="button" onClick={() => navigator.clipboard.writeText(feedUrl).then(() => toast({ title: "Feed address copied", description: "Paste it into your new host's import." }))} className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted/50 px-3 py-1.5 text-xs font-medium hover:bg-muted" data-testid="move-copy-feed">
      <Radio className="h-3.5 w-3.5 shrink-0 text-[#b36b00]" /> <span className="truncate">{feedUrl.replace(/^https:\/\//, "")}</span> <Copy className="h-3 w-3 shrink-0 text-muted-foreground" />
    </button>
  );
  const steps: { body: React.ReactNode; extra?: React.ReactNode; done?: boolean }[] = [
    { body: <><b>Download your stats first.</b> After the move, your new host counts your downloads, not&nbsp;us.</>, extra: statsBtn },
    { body: <><b>At your new host, import your show</b> using this feed address. They copy your episodes&nbsp;over.</>, extra: copyFeed },
    { body: moving
        ? <><b>Your feed forwards to your new host.</b> Every podcast app is sent there, and your subscribers follow. <span className="text-muted-foreground">(A 301 redirect, plus Apple's new-feed&nbsp;tag.)</span></>
        : <><b>Paste your new host's feed address below</b> and press Move my feed. Every podcast app is sent there, and your subscribers follow. <span className="text-muted-foreground">(A 301 redirect, plus Apple's new-feed&nbsp;tag.)</span></>, done: moving },
    { body: <><b>Keep this show here, and don't delete&nbsp;it.</b> The forward only works while it's here. Apple and Spotify usually follow within a few&nbsp;days.</> },
    { body: <><b>Your Social Bio Link, Studio, clips and MilitaryVoices page stay&nbsp;yours.</b></> },
  ];
  return (
    <div id="move-host" className="scroll-mt-24 rounded-2xl border border-border bg-card p-5 shadow-sm" data-testid="move-host">
      <h3 className="text-base font-semibold text-foreground">Move to another host</h3>
      <p className="mt-0.5 text-sm text-muted-foreground">Your subscribers come with you. Here's the whole move, in&nbsp;order.</p>
      <ol className="mt-4 space-y-3.5">
        {steps.map((st, i) => (
          <li key={i} className="flex gap-3 text-sm leading-snug" data-testid={`move-step-${i + 1}`}>
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${st.done ? "bg-[#067647] text-white" : "bg-[#053877]/10 text-[#053877] dark:bg-white/10 dark:text-white"}`}>{st.done ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
            <div className="min-w-0 pt-0.5 [text-wrap:pretty]">{st.body}{st.extra && <div>{st.extra}</div>}</div>
          </li>
        ))}
      </ol>
      <div className="mt-5 border-t border-border pt-4">
        {moving ? (
          <div className="rounded-xl border border-[#abefc6] bg-[#ecfdf3] p-3.5 text-sm text-[#05603a] dark:border-[#067647]/50 dark:bg-[#067647]/15 dark:text-[#a6f4c5]" data-testid="move-on">
            <p className="font-semibold">The move is on.</p>
            <p className="mt-0.5">Every app is sent to <span className="break-all font-mono text-xs">{show.newFeedUrl}</span>. Keep this show here so the forward keeps&nbsp;working.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => save.mutate("")} disabled={save.isPending} className="mt-3 h-8 rounded-full bg-white text-xs text-foreground dark:bg-transparent" data-testid="move-stop">
              {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Stop the move
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); if (valid) setConfirm(true); }}>
            <label htmlFor="move-url" className="block text-xs font-semibold text-muted-foreground">Your new host's feed address</label>
            <div className="mt-1 flex flex-col gap-2 sm:flex-row">
              <Input id="move-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://feeds.newhost.com/your-show" inputMode="url" autoComplete="off" spellCheck={false} className="min-w-0 flex-1" data-testid="move-url" />
              <Button type="submit" disabled={!valid} className="shrink-0 bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="move-go">Move my feed</Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{url.trim() && url.trim().startsWith(feedUrl) ? "That's this feed. Paste the address from your new host." : "Leave it empty to stay here."}</p>
          </form>
        )}
      </div>
      <Dialog open={confirm} onOpenChange={(o) => !save.isPending && setConfirm(o)}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="[text-wrap:balance]">Move {show.title} to your new&nbsp;host?</DialogTitle>
            <DialogDescription className="[text-wrap:pretty]">Every podcast app will be sent to <span className="break-all font-mono text-xs text-foreground">{url.trim()}</span>, and your subscribers will follow. New downloads are counted there, not here. You can stop the move while this show is still&nbsp;here.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={save.isPending}>Not yet</Button>
            <Button onClick={() => save.mutate(url.trim())} disabled={save.isPending} className="bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="move-confirm">{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Move my feed</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** A new episode: the audio first (a file, or a clean episode from the Library), then its words. */
/** Now, as the value a date-and-time picker wants (their own clock), so it can't pick a time that has passed. */
const localNow = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000); return d.toISOString().slice(0, 16); };

/** One episode, a whole page (borrowed from the best of what hosts offer, then made plainer): the player, the words, when it goes out, where it is. */
/**
 * The show's intro and outro on their own, from the episode page (Andrew, 23 Nov 2026: "so he can just easily go into
 * one and click intro and outro and listen"). The player above already plays the whole episode with them on.
 */
function BookendListen({ show, ep, state }: { show: HostedShowRow; ep: Ep; state: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<"" | "intro" | "outro">("");
  useEffect(() => () => { audio.current?.pause(); }, []);
  const play = (kind: "intro" | "outro") => {
    if (playing === kind) { audio.current?.pause(); setPlaying(""); return; }
    audio.current?.pause();
    const a = new Audio(`/api/host/hosting/shows/${show.id}/bookend/${kind}?ep=${ep.id}`);
    a.onended = () => setPlaying("");
    audio.current = a; setPlaying(kind); void a.play().catch(() => setPlaying(""));
  };
  const btn = (kind: "intro" | "outro", label: string) => (
    <button type="button" onClick={() => play(kind)} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${playing === kind ? "border-[#053877] bg-[#053877] text-white" : "border-border text-[#053877] hover:border-[#053877]/50 dark:text-[#8fb5e8]"}`} data-testid={`episode-listen-${kind}`}>
      {playing === kind ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} {label}
    </button>
  );
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 px-3 py-2 text-xs" data-testid="episode-bookend-listen">
      <span className="text-muted-foreground">{state === "ready" ? "Plays with your intro and outro, as the apps hear it. Hear them on their own:" : state === "failed" ? "Your intro and outro couldn't be added yet. Hear them on their own:" : "Your intro and outro are being added (a few minutes). Hear them on their own:"}</span>
      {(ep.introKey || show.introKey) && btn("intro", ep.introKey ? "Intro (this episode's)" : "Intro")}
      {show.outroKey && btn("outro", "Outro")}
    </div>
  );
}

/**
 * The episode's video, above its audio (Andrew via PM, 24 Dec 2026). The address says whether there is one: `likely` (hasVideo)
 * is also true for an audio-only recording, so it only holds the space while we find out. The address lasts 6 hours, so an
 * error loads it once more, from where they were, before the video is taken away. The episode's picture (or the cover) shows until it
 * plays: Safari draws no first frame, so on an iPhone it was a black box (asking for one made Safari stall on jumps).
 */
function EpisodeVideo({ id, likely, picture }: { id: number; likely: boolean; picture?: string }) {
  const [state, setState] = useState<"asking" | "on" | "none">("asking");
  const v = useRef<HTMLVideoElement>(null), retried = useRef(0), resume = useRef<{ at: number; play: boolean } | null>(null);
  if (state === "none") return null;
  const failed = () => {
    const el = v.current;
    if (!el || Date.now() - retried.current < 60_000) return setState("none");
    retried.current = Date.now();
    resume.current = { at: el.currentTime, play: !el.paused };
    el.load();
  };
  const loaded = () => {
    const el = v.current;
    if (!el?.videoWidth) return setState("none"); // sound only, in a video file
    setState("on");
    const r = resume.current; resume.current = null;
    if (r?.at) el.currentTime = r.at;
    if (r?.play) void el.play().catch(() => {});
  };
  return (
    <video ref={v} controls playsInline preload="metadata" poster={picture || undefined} src={`/api/host/hosting/episodes/${id}/video`} onLoadedMetadata={loaded} onError={failed} aria-label="The episode's video"
      className={state === "on" || likely ? "mb-3 aspect-video max-h-[28rem] w-full rounded-xl bg-black object-contain" : "invisible h-0 w-full"} data-testid="hosting-ep-video" data-state={state} />
  );
}

/** One plays at a time: starting the video, the audio or a listen-first clip stops the others in the same card. */
const pauseOthers = (e: React.SyntheticEvent<HTMLElement>) => e.currentTarget.querySelectorAll<HTMLMediaElement>("audio,video").forEach((m) => { if (m !== e.target) m.pause(); });

function EpisodePage({ ep, show, shows, onMoved, youtubeReady, clipAccounts, production, onDirectories, onBack, onSaved, onAddSpot, onShowDetails }: { ep: Ep; show: HostedShowRow; /** All their shows, for Move to another show. */ shows: HostedShowRow[]; onMoved: (showId: number) => void; youtubeReady: boolean; clipAccounts: string[]; production: boolean; onDirectories?: () => void; onBack: () => void; onSaved: () => void; onAddSpot: (episodeId: number) => void; /** Settings → Show details, at the host details box. */ onShowDetails: () => void }) {
  const { toast } = useToast();
  const [f, setF] = useState<Record<string, unknown>>({});
  const [at, setAt] = useState("");
  // A date and time means "schedule it"; empty means it goes out the moment they press Publish.
  const when: "now" | "later" = at ? "later" : "now";
  const [writing, setWriting] = useState(false);
  const [yt, setYt] = useState<boolean | null>(null);
  // "Post associated clips?": off unless they tick it, for this episode only.
  const [clipsOn, setClipsOn] = useState(false);
  // Under the tick: where they go. Starts as the accounts they used on their last clip post; "Change" lets them pick.
  const [clipPicks, setClipPicks] = useState<string[] | null>(null);
  const [clipChange, setClipChange] = useState(false);
  const [pull, setPull] = useState<{ open: boolean; url: string; busy: boolean }>({ open: false, url: "", busy: false });
  const [pct, setPct] = useState<number | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const ytState = (() => { try { return ep.youtube ? (JSON.parse(ep.youtube) as { state?: string }).state ?? "" : ""; } catch { return ""; } })();
  // "Audio only" on YouTube: no video tick (one way, Andrew 2 Dec).
  const offerYt = ep.status === "draft" && !!ep.hasVideo && ytState !== "sent" && !ep.ytLibrary && show.youtubeMode !== "audio";
  // The YouTube tick starts from the show's saved choice (youtubeMode "always" = Post my videos in Directories; any other
  // show starts unticked). The tick is for THIS episode only: it never changes the show's mode (Andrew via PM, 20 Dec 2026,
  // after a tick had armed Riccoh's #338). Who can see it is the show's (youtubePrivacy), changed here.
  // Its clips (made from the same recording) that aren't posted yet: the creator decides here, every time.
  const clipPlan = ep.clipPlan ?? null;
  const offerClips = ep.status === "draft" && !!clipPlan && clipPlan.disabled !== "none" && clipPlan.clips > 0;
  const clipWhere = clipPicks ?? clipPlan?.platforms ?? [];
  const NET: Record<string, string> = { youtube: "YouTube", instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", linkedin: "LinkedIn", x: "X", threads: "Threads" };
  const netName = (p: string) => NET[p] ?? p;
  const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const ytOn = yt ?? youtubeTickStart({ youtubeReady, mode: show.youtubeMode, ytState });
  const [privacy, setPrivacy] = useState(show.youtubePrivacy || "public");
  const v = { ...ep, ...f } as Ep;
  const set = (k: string, val: unknown) => setF((x) => ({ ...x, [k]: val }));
  // People type notes in plain words: an imported episode's HTML is shown as text, and kept as it was unless they change it.
  const notesPlain = ep.notesFormat === "html" ? htmlToText(ep.description) : ep.description;
  const hasAudio = !!(ep.audioKey || ep.audioUrl);
  // A new draft's title and notes are written for them (server: autoWriteSweep); until then the notes box says so, and the page checks back.
  const autoPending = ep.status === "draft" && hasAudio && !notesPlain.trim() && (ep.autoWrite === "queued" || ep.autoWrite === "retry" || (ep.autoWrite === "" && ep.createdAt >= "2026-11-23T00:00:00.000Z"));
  useEffect(() => {
    if (!autoPending) return;
    const t = setInterval(onSaved, 20_000);
    return () => clearInterval(t);
  }, [autoPending, onSaved]);
  // An empty description box is filled with a suggestion (Andrew via PM, 24 Dec 2026): shown, never saved until they press
  // Save or Publish. The server decides what counts as empty (music credits we add aren't a description), so we ask each time
  // the page opens. It's shown only over the words it was asked for, and anything they type or bring in comes first.
  const [tip, setTip] = useState<{ over: string; text: string } | null>(null);
  const [tipWorking, setTipWorking] = useState(false);
  useEffect(() => {
    setTip(null); setTipWorking(false);
    if (!hasAudio || autoPending) return;
    let gone = false, timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + 10 * 60_000, over = notesPlain;
    const ask = async () => {
      const r = await apiRequest("POST", `/api/host/hosting/episodes/${ep.id}/suggest-description`).then((x) => x.json() as Promise<{ state: string; description?: string }>).catch((): { state: string; description?: string } => ({ state: "failed" }));
      if (gone) return;
      const more = r.state === "working" && Date.now() < until;
      setTipWorking(more);
      if (more) timer = setTimeout(() => void ask(), 10_000);
      else if (r.state === "done" && r.description?.trim()) setTip({ over, text: r.description.trim() });
    };
    void ask();
    return () => { gone = true; clearTimeout(timer); };
    // Once for each opening: not again when what they saved comes back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ep.id, hasAudio, autoPending]);
  const typed = typeof f.description === "string";
  const suggested = tip && !typed && notesPlain === tip.over ? tip.text : "";
  const dirty = Object.keys(f).length > 0 || !!suggested;
  // The show's intro and outro: on for episodes made after they were set, unless this one says otherwise.
  const bookendsOn = (v.bookends ?? "") === "on" || ((v.bookends ?? "") !== "off" && !!show.bookendsSince && ep.createdAt >= show.bookendsSince);
  const bookendState = (ep as Ep & { bookend?: { state?: string } }).bookend?.state ?? "";
  const label = "block text-xs font-semibold text-muted-foreground";
  // One save at a time: publishing can take a few seconds (it uploads to YouTube), and a second click while it did
  // sent it twice (Riccoh's #30, 7 Dec 2026).
  const [saving, setSaving] = useState(false);
  const save = async (status?: "published" | "draft") => {
    if (saving) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = { ...f };
      if (suggested && status !== "draft") { body.description = suggested; body.notesFormat = "text"; } // Unpublish isn't a Save
      if (status) body.status = status;
      if (status === "published" && when === "later" && at) body.publishedAt = new Date(at).toISOString();
      if (status === "published" && ep.status !== "published" && when === "now") body.publishedAt = new Date().toISOString();
      if (status === "published" && offerClips && !clipPlan?.disabled) { body.postClips = clipsOn; if (clipsOn && clipPicks?.length) body.clipPlatforms = clipPicks; }
      if (status === "published" && offerYt && youtubeReady) {
        body.youtube = ytOn;
        // Only who can see it is saved on the show, before the episode goes (it's posted with the show's privacy). The
        // mode is never written here: ticking is for this one episode, unticking leaves just this one off.
        const showPatch = showPatchForTick({ ytOn, privacy, showPrivacy: show.youtubePrivacy });
        if (Object.keys(showPatch).length) await apiRequest("PATCH", `/api/host/hosting/shows/${show.id}`, showPatch);
      }
      const out = (await (await apiRequest("PATCH", `/api/host/hosting/episodes/${ep.id}`, body)).json()) as Ep & { youtubeError?: string };
      if (out.youtubeError) toast({ title: "Published, but not on YouTube", description: out.youtubeError, variant: "destructive" });
      onSaved();
      setF({});
      const waiting = status === "published" && !out.audioKey && !out.audioUrl && !!out.audioJob;
      toast(waiting
        ? { title: when === "later" && at ? "Scheduled" : "It goes out as soon as it's ready", description: "Its audio is being made: a few minutes. It joins your feed by itself; nothing else to do." }
        : { title: status === "published" ? (when === "later" && at ? "Scheduled" : "Published") : status === "draft" ? "Unpublished" : "Saved", description: status === "published" ? "It's in your feed. The apps pick it up within the hour." : undefined });
    } catch (e) {
      toast({ title: "Couldn't save", description: (e as Error).message.replace(/^\d+:\s*/, ""), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };
  const mover = useMoveEpisode(onMoved);
  const [moveOpen, setMoveOpen] = useState(false);
  const [fixOpen, setFixOpen] = useState(false);
  const remove = async () => {
    if (!window.confirm(`Delete "${ep.title}"?\n\nIt leaves your feed and your show page right away. Apple Podcasts, Spotify and the other apps drop it the next time they check (usually within hours).${ytState === "sent" || ep.ytLibrary ? "\n\nIt stays on YouTube until you remove it there." : ""}\n\nWe keep a copy for 15 days in Recently deleted, in case you change your mind. After that it's gone for good.`)) return;
    await apiRequest("DELETE", `/api/host/hosting/episodes/${ep.id}`);
    onSaved();
    onBack();
  };
  const addAudio = async (file: File) => {
    if (!/^audio\/|^video\/mp4/.test(file.type)) return toast({ title: "That file won't play as an episode", description: "Choose an MP3 or M4A, or an MP4 video.", variant: "destructive" });
    try {
      setPct(0);
      const dur = await durationOf(file).catch(() => 0);
      const key = await uploadToStorage(file, setPct);
      await apiRequest("PATCH", `/api/host/hosting/episodes/${ep.id}`, { audioKey: key, mime: file.type === "audio/mp3" ? "audio/mpeg" : file.type, sizeBytes: file.size, durationSec: Math.round(dur) });
      onSaved();
      toast({ title: "Audio added" });
    } catch (e) {
      toast({ title: "Couldn't upload that", description: (e as Error).message, variant: "destructive" });
    } finally {
      setPct(null);
      if (fileIn.current) fileIn.current.value = "";
    }
  };
  const pullNow = async (url?: string) => {
    setPull((p) => ({ ...p, busy: true }));
    try {
      const r = (await (await apiRequest("POST", `/api/host/hosting/episodes/${ep.id}/pull-from-feed`, { url: url || undefined })).json()) as { found: boolean; title?: string; notes?: string };
      if (!r.found) { toast({ title: "Couldn't find this episode in that feed", description: "Check the feed address, or that the episode is still there." }); return; }
      setF((x) => ({ ...x, title: r.title ?? v.title, description: r.notes ?? "", notesFormat: "text" }));
      setPull({ open: false, url: "", busy: false });
      toast({ title: "Pulled from the feed", description: "The title and notes are filled in. Check them, then press Save." });
    } catch (e) {
      toast({ title: "Couldn't read that feed", description: (e as Error).message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" });
    } finally {
      setPull((p) => ({ ...p, busy: false }));
    }
  };
  // "Write it for me": the worker listens to the episode, then a title and notes are drafted. First asks start the
  // listening; the page asks again every few seconds until it's ready, then fills the boxes (nothing is saved until Save).
  const writeIt = async (again = false) => {
    if (!again && ((typeof f.description === "string" ? f.description : notesPlain).trim() && !window.confirm("This replaces the notes you have now (until you press Save). Go on?"))) return;
    setWriting(true);
    try {
      for (let i = 0; i < 90; i++) {
        const r = (await (await apiRequest("POST", `/api/host/hosting/episodes/${ep.id}/write`, { again: again && i === 0 })).json()) as { state: string; title?: string; description?: string; message?: string };
        if (r.state === "done") {
          const placeholder = !v.title.trim() || /[_]|\.(mp3|m4a|mp4|wav)$|^new episode$/i.test(v.title.trim());
          setF((x) => ({ ...x, description: r.description ?? "", notesFormat: "text", ...(placeholder || window.confirm(`Use this title too?\n\n${r.title}`) ? { title: r.title ?? v.title } : {}) }));
          toast({ title: "Written", description: "Read it over and change anything you like, then press Save." });
          return;
        }
        if (r.state === "failed") { toast({ title: "Couldn't write it", description: r.message, variant: "destructive" }); return; }
        if (i === 0) toast({ title: "Listening to your episode", description: "This takes a few minutes. You can keep working; it fills in here when it's ready." });
        await new Promise((res) => setTimeout(res, 8000));
      }
      toast({ title: "Still listening", description: "It's taking longer than usual. Press Write it for me again in a few minutes." });
    } catch (e) {
      toast({ title: "Couldn't write it", description: (e as Error).message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" });
    } finally { setWriting(false); }
  };
  const removeAudio = async () => {
    if (!window.confirm("Take this audio off the episode? You can then upload a new file. Your title and notes stay.")) return;
    try { await apiRequest("PATCH", `/api/host/hosting/episodes/${ep.id}`, { removeAudio: true }); onSaved(); toast({ title: "Audio removed", description: "Choose the new file below." }); }
    catch (e) { toast({ title: "Couldn't remove it", description: (e as Error).message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" }); }
  };
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); toast({ title: `${what} copied` }); } catch { toast({ title: what, description: text }); } };
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const stage = stageOf(ep);
  const statusLine = ep.live ? `Live since ${dateOf(ep.publishedAt)}` : ep.status === "published" ? `Goes out ${dateOf(ep.publishedAt)}` : stage === "post" ? "We're still working on this one. It isn't in your feed." : "Ready for you to publish. It isn't in your feed yet.";
  const setStage = async (st: "post" | "final") => {
    try {
      await apiRequest("PATCH", `/api/host/hosting/episodes/${ep.id}`, { stage: st });
      onSaved();
      toast(st === "final" ? { title: show.autoPublish ? "Final draft: it's going out" : "Final draft", description: show.autoPublish ? "Your show publishes by itself (Settings → Publishing), so it's going out now." : "Press Publish when you're happy with it." } : { title: "Back in post-production" });
    } catch (e) { toast({ title: "Couldn't change that", description: (e as Error).message.replace(/^\d+:\s*/, ""), variant: "destructive" }); }
  };
  return (
    <div className="space-y-4" data-testid="episode-page">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground" data-testid="episode-back"><ChevronLeft className="h-4 w-4" /> All episodes</button>
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm" onPlayCapture={pauseOthers} data-testid="episode-player">
            {(hasAudio || !!ep.recordingId) && <EpisodeVideo key={ep.id} id={ep.id} likely={!!ep.hasVideo} picture={ep.picture || show.artworkUrl} />}
            {hasAudio ? (
              <audio key={ep.id} controls preload="none" src={`/e/${ep.id}.mp3?preview=1`} className="w-full" data-testid="hosting-ep-player" />
            ) : ep.audioJob && ep.audioJob !== "failed" ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Its audio is being made. You can play it here in a few minutes.</p>
            ) : (
              <>
                <input ref={fileIn} type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,video/mp4,.mp3,.m4a,.mp4" className="hidden" onChange={(e) => e.target.files?.[0] && void addAudio(e.target.files[0])} />
                <button type="button" onClick={() => fileIn.current?.click()} disabled={pct !== null} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const x = e.dataTransfer.files?.[0]; if (x) void addAudio(x); }} className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border text-sm hover:border-[#053877]/50 hover:bg-muted/40 disabled:opacity-60" data-testid="episode-add-audio">
                  {pct === null ? <><Upload className="h-5 w-5 text-[#053877]" /><span className="font-semibold">{ep.audioJob === "failed" ? "Its audio couldn't be made. Add the file again" : "Add the audio: drag the file here or choose it"}</span><span className="text-xs text-muted-foreground">MP3 or M4A, or an MP4 video</span></> : <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Uploading… {Math.round(pct)}%</span>}
                </button>
              </>
            )}
            {hasAudio && bookendsOn && !!(ep.introKey || show.introKey || show.outroKey) && <BookendListen show={show} ep={ep} state={bookendState} />}
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span><b className="tabular-nums">{compact(ep.downloads)}</b> <span className="text-muted-foreground">downloads</span></span>
              {ep.durationSec > 0 && <span><b className="tabular-nums">{hms(ep.durationSec)}</b> <span className="text-muted-foreground">long</span></span>}
              <span className="text-pretty text-muted-foreground">{statusLine}</span>
              {hasAudio && ep.status === "draft" && !ep.audioJob && <button type="button" onClick={() => void removeAudio()} className="ml-auto text-xs font-semibold text-muted-foreground underline hover:text-foreground" data-testid="episode-remove-audio">Remove this audio and upload a new one</button>}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm" data-testid="episode-details">
            <label className={label}>Title<Input value={v.title} onChange={(e) => set("title", e.target.value)} className="mt-1 h-11 text-base font-semibold" placeholder="Episode title" data-testid="hosting-ep-title" /></label>
            <div className="mt-4 flex flex-wrap items-end gap-4">
              <div><span className={label}>Picture</span><div className="mt-1"><EpisodeArt ep={ep} fallback={show.artworkUrl} onDone={onSaved} /></div></div>
              <label className={label}>Episode<Input type="number" min={0} value={v.episodeNumber ?? ""} onChange={(e) => set("episodeNumber", e.target.value === "" ? null : Number(e.target.value))} className="mt-1 w-24" /></label>
              <label className={label}>Season<Input type="number" min={0} value={v.season ?? ""} onChange={(e) => set("season", e.target.value === "" ? null : Number(e.target.value))} className="mt-1 w-24" /></label>
              <label className={label}>Type
                <Select wrap="mt-1" value={v.episodeType} onChange={(e) => set("episodeType", e.target.value)} className="h-9 rounded-md border border-input bg-background pl-2.5 text-sm text-foreground">
                  <option value="full">Full episode</option><option value="trailer">Trailer</option><option value="bonus">Bonus</option>
                </Select>
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={v.explicit} onChange={(e) => set("explicit", e.target.checked)} /> Explicit</label>
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className={label}>Description (show notes)</span>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button type="button" onClick={() => void writeIt()} disabled={writing || !hasAudio} title={hasAudio ? "We listen to the episode and write the title and notes" : undefined} className="inline-flex items-center gap-1 text-xs font-semibold text-[#053877] hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline disabled:opacity-80 dark:text-[#8fb5e8]" data-testid="episode-write">
                  {writing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} {writing ? "Listening…" : hasAudio ? "Write it for me" : ep.audioJob && ep.audioJob !== "failed" ? "Write it for me: ready when the audio is done" : "Write it for me: add the audio first"}
                </button>
                {show.importedFrom && !ep.recordingId && (
                  <button type="button" onClick={() => void pullNow()} disabled={pull.busy} className="inline-flex items-center gap-1 text-xs font-semibold text-[#053877] hover:underline disabled:opacity-60 dark:text-[#8fb5e8]" data-testid="episode-pull">
                    {pull.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radio className="h-3.5 w-3.5" />} Pull from your old feed
                  </button>
                )}
              </span>
            </div>
            <div className="relative">
              <Textarea value={typed ? (f.description as string) : suggested || notesPlain} onChange={(e) => setF((x) => ({ ...x, description: e.target.value, notesFormat: "text" }))} readOnly={writing || autoPending} rows={12} placeholder="What it's about, who's on it, and any links you mention." data-testid="hosting-ep-notes" />
              {(writing || autoPending) && (
                // The "listening" state sits in the box itself, so it's plain that something is happening (Andrew, 23 Nov).
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-md bg-card/90 px-6 text-center" data-testid="episode-writing">
                  <Loader2 className="h-7 w-7 animate-spin text-[#053877] dark:text-[#8fb5e8]" />
                  <p className="text-base font-semibold">{writing ? "Listening to your episode…" : "Writing your title and notes…"}</p>
                  <p className="max-w-sm text-sm text-muted-foreground">This takes a few minutes. The title and notes appear here when they're ready. You can keep working.</p>
                </div>
              )}
            </div>
            {suggested ? (
              <p className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted-foreground" data-testid="episode-suggested">
                <span className="text-pretty">We wrote this from your episode. It isn't saved&nbsp;yet.</span>
                <button type="button" onClick={() => void save()} disabled={saving} className="font-semibold text-[#053877] hover:underline disabled:opacity-60 dark:text-[#8fb5e8]" data-testid="episode-suggested-save">Save</button>
                <button type="button" onClick={() => setTip(null)} disabled={saving} className="font-semibold text-[#053877] hover:underline disabled:opacity-60 dark:text-[#8fb5e8]" data-testid="episode-suggested-clear">Clear</button>
              </p>
            ) : tipWorking && !typed && !writing && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="episode-suggesting"><Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> <span className="text-pretty">Listening to your episode to suggest a description. You can type your own&nbsp;now.</span></p>
            )}
            {/* No Guest box: the notes say who is on it, written from the episode (Andrew, 23 Nov). */}
            {false && (show.introKey || show.outroKey) && hasAudio && (
              <div className="mt-3 rounded-xl border border-border px-3 py-2.5 text-sm" data-testid="hosting-ep-bookends">
                <label className="flex items-center gap-2"><input type="checkbox" checked={bookendsOn} onChange={(e) => set("bookends", e.target.checked ? "on" : "off")} /> Add your intro{show.outroKey ? " and outro" : ""} to this episode</label>
                <p className="mt-1 text-xs text-muted-foreground">{!bookendsOn ? "Plays as you uploaded it." : bookendState === "ready" ? "Added. The apps play it with your intro and outro." : bookendState === "failed" ? "Couldn't add them. Save again to retry." : "Being added now: a few minutes. Until then the apps play it as it is."}</p>
              </div>
            )}
            {hasAudio && (
              <label className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border px-3 py-2.5 text-sm" data-testid="hosting-ep-spots"><input type="checkbox" checked={!(v.spotsOff as boolean)} onChange={(e) => set("spotsOff", !e.target.checked)} /><span className="min-w-[10rem] flex-1 text-balance">Play your sponsor spots on this episode</span><button type="button" onClick={() => onAddSpot(ep.id)} className="ml-auto text-balance text-xs font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="episode-add-spot">+ Add a sponsor or shout-out to this episode</button></label>
            )}
            {/* The show's host details (Settings → Show details, episodeFooter) go under every episode's notes in the feed
                unless footerOff. Shown here, ticked, so nobody types them into the notes as well (Andrew, 23 Nov: "otherwise
                … it'll be on there twice"). */}
            {(show.episodeFooter ?? "").trim() ? (
              <div className="mt-3 rounded-xl border border-border px-3 py-2.5 text-sm" data-testid="hosting-ep-footer">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={!(v.footerOff as boolean)} onChange={(e) => set("footerOff", !e.target.checked)} data-testid="hosting-ep-footer-on" /> Host details automatically display</label>
                  <button type="button" onClick={onShowDetails} className="ml-auto text-xs font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="hosting-ep-footer-edit">Edit in Settings → Show details</button>
                </div>
                {(v.footerOff as boolean)
                  ? <p className="mt-1 text-xs text-muted-foreground">Not added to this episode.</p>
                  : <p className="mt-2 line-clamp-4 whitespace-pre-line text-xs text-muted-foreground">{fillFooter(show.episodeFooter, { title: v.title, number: v.episodeNumber, season: v.season, guest: (v.guest as string) ?? "" })}</p>}
              </div>
            ) : (
              <p className="mt-3 rounded-xl border border-dashed border-border px-3 py-2.5 text-sm text-muted-foreground" data-testid="hosting-ep-footer-none">
                Add your host details once in{" "}
                <button type="button" onClick={onShowDetails} className="font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="hosting-ep-footer-add">Settings → Show details</button>{" "}
                and they'll display on every&nbsp;episode.
              </p>
            )}
          </div>
        </div>
        <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-2xl border border-border bg-card shadow-sm">
            <div className={`rounded-t-2xl px-4 py-3 text-sm font-semibold ${stage === "live" ? "bg-emerald-600 text-white" : stage === "scheduled" ? "bg-[#053877] text-white" : stage === "final" ? "bg-[#F0A71F] text-[#3a2600]" : stage === "failed" ? "bg-destructive text-white" : "bg-[#053877]/10 text-[#053877] dark:text-[#8fb5e8]"}`} data-testid="episode-stage">{stage === "live" ? "Live" : STAGE[stage].label}</div>
            <div className="space-y-3 p-4 text-sm">
              <p className="text-pretty text-muted-foreground">{statusLine}</p>
              {ep.delivery && ep.delivery.apps.length > 0 && (() => {
                const d = ep.delivery!;
                const big = d.apps.filter((a) => BIG_APPS.test(a.app));
                const rest = d.apps.filter((a) => !BIG_APPS.test(a.app));
                return (
                  <div className="space-y-2 rounded-xl bg-muted/50 px-3 py-2.5" data-testid="episode-delivery">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground"><Check className="h-3.5 w-3.5 text-emerald-600" /> It's in your feed</p>
                    <p className="text-xs text-muted-foreground">{waiting(d) ? "Apple, Spotify and the other apps pick it up on their own, usually within an hour. There's nothing you need to do, and you can leave this page: it keeps going without you." : "Every app that reads your feed has it."}</p>
                    {ep.announcedAt && <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="episode-announced"><Check className="h-3 w-3 text-emerald-600" /> Announced to the apps {new Date(ep.announcedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p>}
                    {big.map((a) => (
                      <div key={a.app} className="text-xs">
                        <p className="flex items-center justify-between gap-2"><span className="font-medium">{a.app}</span>
                          {a.got ? <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400"><Check className="h-3 w-3" /> Has it</span> : slowApp(a) ? <span className="font-semibold text-[#8a5a00] dark:text-[#F0A71F]">Slower than usual</span> : <span className="text-muted-foreground">Will pick it up soon</span>}
                        </p>
                        {!a.got && slowApp(a) && (
                          <p className="mt-0.5 text-muted-foreground">{a.checked ? `${short(a.app)} hasn't looked at your feed for a while.` : `${short(a.app)} hasn't looked at your feed yet.`} {onDirectories && <button type="button" onClick={onDirectories} className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]">See what to do</button>}</p>
                        )}
                      </div>
                    ))}
                    {rest.length > 0 && <p className="text-[11px] text-muted-foreground">{rest.filter((a) => a.got).length} of {rest.length} other apps already have it.</p>}
                  </div>
                );
              })()}
              {ep.status === "draft" && stage === "post" && (
                <>
                  <p className="rounded-xl bg-[#053877]/[0.06] px-3 py-2.5 text-xs text-foreground/80">Your original recording is in your Library. We're editing this one: intro and outro, clean-up, the notes. When it's done it becomes a <b>Final draft</b> and you can publish it.</p>
                  <Button onClick={() => void setStage("final")} disabled={!hasAudio || !!ep.audioJob} className="w-full bg-[#F0A71F] text-[#3a2600] hover:bg-[#d9941a]" data-testid="episode-mark-final">Mark as final draft</Button>
                  {!hasAudio && !ep.audioJob && <p className="text-xs text-muted-foreground">Add the audio first.</p>}
                  <Button variant="outline" onClick={() => void save()} disabled={!dirty || saving} className="w-full">Save changes</Button>
                </>
              )}
              {ep.status === "draft" && stage !== "post" && (
                <>
                  <label className={label}>Schedule it for later (optional)
                    <Input type="datetime-local" value={at} min={localNow()} onChange={(e) => setAt(e.target.value)} className="mt-1 h-9" data-testid="hosting-schedule" />
                    <span className="mt-1 block text-[11px] font-normal">{at && !scheduleOk(at) ? <span className="font-medium text-[#b42318] dark:text-[#ff8a7a]" data-testid="hosting-schedule-past">Pick a time that's still ahead. </span> : at ? `Goes out ${new Date(at).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} (${Intl.DateTimeFormat().resolvedOptions().timeZone}). ` : "Leave it empty to publish right away. "}{at && <button type="button" onClick={() => setAt("")} className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]">Clear</button>}</span>
                  </label>
                  {ep.ytLibrary && <p className="rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground">Already on YouTube: you posted it from your Library on {dateOf(ep.ytLibrary)}.</p>}
                  {/* Where it goes: every podcast app always; their YouTube channel when it has video, ticked from the show's choice. */}
                  <div className="rounded-xl border border-border p-3" data-testid="hosting-goes-to">
                    <p className="text-xs font-semibold text-muted-foreground">It goes to</p>
                    <ul className="mt-2 space-y-2 text-sm">
                      <li className="flex items-center gap-2"><input type="checkbox" checked disabled aria-label="Every podcast app" className="h-4 w-4" /> <span title="Every podcast app">Apple, Spotify and&nbsp;more</span></li>
                      {offerYt && (youtubeReady ? (
                        <li className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-2"><input type="checkbox" checked={ytOn} onChange={(e) => setYt(e.target.checked)} className="h-4 w-4" data-testid="hosting-publish-yt" /> Your YouTube channel</label>
                          <Select small wrap="ml-auto" value={privacy} disabled={!ytOn} onChange={(e) => setPrivacy(e.target.value)} aria-label="Who can see it on YouTube" className="h-8 rounded-md border border-input bg-background pl-2 text-xs disabled:opacity-50" data-testid="hosting-publish-yt-privacy">
                            <option value="public">Public</option>
                            <option value="unlisted">Unlisted</option>
                            <option value="private">Private</option>
                          </Select>
                          {!ytOn && <p className="w-full text-[11px] leading-4 text-muted-foreground">Check YouTube to post this one there&nbsp;too.</p>}
                        </li>
                      ) : (
                        <li className="text-xs text-muted-foreground">Your YouTube channel too? <a href="/host/dashboard/social" className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]">Connect YouTube</a> first.</li>
                      ))}
                      {offerClips && clipPlan && (!clipPlan.disabled ? (
                        <li>
                          <label className="flex items-center gap-2"><input type="checkbox" checked={clipsOn} onChange={(e) => setClipsOn(e.target.checked)} className="h-4 w-4" data-testid="hosting-publish-clips" /> Post associated clips?</label>
                          <p className="ml-6 mt-0.5 text-[11px] leading-4 text-muted-foreground">{clipsOn
                            ? <>Posts to {andList(clipWhere.map(netName))} once the episode is&nbsp;out. {clipPlan.clips === 1 ? "The clip goes" : `The ${clipPlan.clips} clips go`} on your posting queue, one at a&nbsp;time. {clipAccounts.length > 1 && <button type="button" onClick={() => setClipChange((x) => !x)} className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]" data-testid="hosting-clips-change">Change</button>}</>
                            : <>Left unchecked, nothing posts. You can schedule or post {clipPlan.clips === 1 ? "it" : "them"} yourself in&nbsp;Social.</>}</p>
                          {clipsOn && clipChange && (
                            <div className="ml-6 mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs" data-testid="hosting-clips-accounts">
                              {clipAccounts.map((a) => (
                                <label key={a} className="flex items-center gap-1.5"><input type="checkbox" className="h-3.5 w-3.5" checked={clipWhere.includes(a)} onChange={(e) => setClipPicks(e.target.checked ? [...clipWhere, a] : clipWhere.length > 1 ? clipWhere.filter((x) => x !== a) : clipWhere)} /> {netName(a)}</label>
                              ))}
                            </div>
                          )}
                        </li>
                      ) : clipPlan.disabled === "connect" ? (
                        <li className="text-xs text-muted-foreground">Post its {clipPlan.clips === 1 ? "clip" : "clips"} too? <a href="/host/dashboard/social" className="font-semibold text-[#053877] underline dark:text-[#8fb5e8]">Connect your accounts</a> first.</li>
                      ) : (
                        <li className="text-xs text-muted-foreground">Post associated clips? Your free posting is&nbsp;over.</li>
                      ))}
                    </ul>
                  </div>
                  {suggested && <p className="text-pretty text-xs text-muted-foreground" data-testid="episode-publish-suggested">Publishing includes the description we&nbsp;suggested.</p>}
                  <Button onClick={() => void save("published")} disabled={saving || !v.title.trim() || (!!at && !scheduleOk(at)) || (!hasAudio && !ep.audioJob && !ep.recordingId)} className="w-full gap-1.5 bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="hosting-publish">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {saving ? (when === "later" ? "Scheduling…" : "Publishing…") : when === "later" ? "Schedule it" : "Publish now"}</Button>
                  {!hasAudio && !ep.audioJob && !ep.recordingId && <p className="text-xs text-muted-foreground">Add the audio first, then you can publish.</p>}
                  <Button variant="outline" onClick={() => void save()} disabled={!dirty || saving} className="w-full">Save draft</Button>
                  {production && <button type="button" onClick={() => void setStage("post")} className="w-full text-center text-xs font-semibold text-muted-foreground hover:text-foreground" data-testid="episode-back-to-post">Send back to post-production</button>}
                </>
              )}
              {ep.status !== "draft" && (
                <>
                  <Button onClick={() => void save()} disabled={!dirty || saving} className="w-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="episode-save">Save changes</Button>
                  <Button variant="outline" onClick={() => void save("draft")} disabled={saving} className="w-full">Unpublish</Button>
                </>
              )}
            </div>
          </div>
          <div className="space-y-1 rounded-2xl border border-border bg-card p-2 shadow-sm">
            {ep.live && <a href={`/podcast/${show.slug}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-muted"><ExternalLink className="h-4 w-4 text-muted-foreground" /> Open your show's page</a>}
            {hasAudio && <button type="button" onClick={() => void copy(`${origin}/e/${ep.id}.mp3`, "Audio link")} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted" data-testid="episode-copy-audio"><Copy className="h-4 w-4 text-muted-foreground" /> Copy the direct link to the audio</button>}
            {/* Fix a misspelled name (Andrew via PM, 18 Dec: "Yes, build them"): speech-to-text spells a guest a few ways; one
                window puts it right everywhere in the episode. Only for an episode made from a recording, which it works on. */}
            {ep.recordingId && (
              <button type="button" onClick={() => setFixOpen(true)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted" data-testid="episode-fix-name"><SpellCheck className="h-4 w-4 text-muted-foreground" /> Fix a misspelled name</button>
            )}
            {ep.recordingId && <FixNameDialog recordingId={ep.recordingId} guest={v.guest || ""} published={ep.live} open={fixOpen} onOpenChange={setFixOpen} onFixed={onSaved} />}
            {/* Move to another show (Andrew, 24 Nov): the same as the Library's "Move episode to". */}
            {shows.length > 1 && (
              <Popover open={moveOpen} onOpenChange={setMoveOpen}>
                <PopoverTrigger asChild>
                  <button type="button" disabled={mover.busy} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted" data-testid="episode-move"><Podcast className="h-4 w-4 text-muted-foreground" /> Move to another show</button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-64 p-1">
                  {shows.map((x) => x.id === show.id ? (
                    <div key={x.id} className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm"><span className="truncate">{x.title || "Untitled show"}</span><Check className="h-4 w-4 shrink-0 text-emerald-600" /></div>
                  ) : (
                    <button key={x.id} type="button" onClick={() => { setMoveOpen(false); mover.move({ epId: ep.id, title: ep.title, live: ep.live, from: show.title, to: { id: x.id, title: x.title } }); }} className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-muted" data-testid={`episode-move-to-${x.id}`}>{x.title || "Untitled show"}</button>
                  ))}
                </PopoverContent>
              </Popover>
            )}
            {mover.dialog}
            <button type="button" onClick={() => void remove()} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-red-700 hover:bg-destructive/10 dark:text-red-400" data-testid="episode-delete"><Trash2 className="h-4 w-4" /> Delete this episode</button>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** How the show's episodes go out. (The intro and outro are done in post-production for now, so they are not here; the host details are in Show details.) */
/** One answer in a two-way question: a card with a dot, its name, and one line under it. */
function Choice({ on, title, sub, badge, disabled, onPick, testid }: { on: boolean; title: string; sub: string; badge?: React.ReactNode; disabled?: boolean; onPick: () => void; testid: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onPick} className={`flex w-full items-start gap-3 rounded-xl border-[1.5px] p-3.5 text-left transition-colors disabled:opacity-60 ${on ? "border-[#053877] bg-[#053877]/[0.04] dark:border-[#8fb5e8] dark:bg-white/5" : "border-border hover:border-[#053877]/40"}`} data-testid={testid}>
      <span className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-[#053877] dark:border-[#8fb5e8]" : "border-muted-foreground/50"}`}>{on && <span className="h-2 w-2 rounded-full bg-[#053877] dark:bg-[#8fb5e8]" />}</span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">{title}{typeof badge === "string" ? <span className="rounded-full bg-[#F0A71F]/20 px-2 py-px text-[11px] font-semibold text-[#8a5a00] dark:text-[#F0A71F]">{badge}</span> : badge}</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{sub}</span>
      </span>
    </button>
  );
}

/**
 * "Recommended", with the reason on hover (a computer) or tap (a phone): Andrew, 23 Nov 2026, "for the first few, until
 * he gets comfortable with auto, he can change anytime".
 */
function RecommendedNote() {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <span onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)} className="cursor-help rounded-full bg-[#F0A71F]/20 px-2 py-px text-[11px] font-semibold text-[#8a5a00] underline decoration-dotted underline-offset-2 dark:text-[#F0A71F]" data-testid="hosting-publish-recommended">Recommended</span>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64 rounded-xl border-0 bg-[#04102b] px-3 py-2.5 text-xs leading-snug text-white" onOpenAutoFocus={(e) => e.preventDefault()}>
        Recommended for your first few episodes, until you're comfortable with auto. You can change it&nbsp;anytime.
      </PopoverContent>
    </Popover>
  );
}

/**
 * Publishing: one question (Andrew, 23 Nov 2026: "Yes, build both"). Self-publish or Auto-publish (autoPublish), and
 * publishing goes everywhere at once: every podcast app, and YouTube when the episode has video. Whether a video goes
 * to YouTube, and who can see it there, is in the publish box on each episode (youtubeMode, youtubePrivacy: the same
 * fields, remembered from there). The clip layout lives in Pōstify only ("Yes, Pōstify only").
 */
function PublishingPanel({ h, youtubeReady, onSaved }: { h: Hosted; youtubeReady: boolean; onSaved: () => void }) {
  const { toast } = useToast();
  const show = h.show;
  const [busy, setBusy] = useState(false);
  const patch = async (body: Record<string, unknown>, done: { title: string; description?: string }) => {
    setBusy(true);
    try { await apiRequest("PATCH", `/api/host/hosting/shows/${show.id}`, body); onSaved(); toast(done); }
    catch (e) { toast({ title: "Couldn't change that", description: (e as Error).message, variant: "destructive" }); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm" role="radiogroup" aria-label="When an episode is ready" data-testid="hosting-publishing">
      <h2 className="text-base font-semibold">When an episode is&nbsp;ready <span className="whitespace-nowrap font-normal text-muted-foreground">(audio and video)</span></h2>
      <p className="mt-0.5 text-sm text-muted-foreground">Ready means it's marked Final draft, by you or by our&nbsp;team.</p>
      <div className="mt-3.5 grid gap-3 sm:grid-cols-2" data-testid="hosting-autopublish">
        <Choice on={!show.autoPublish} disabled={busy} onPick={() => show.autoPublish && void patch({ autoPublish: false }, { title: "Self-publish", description: "You press Publish on each episode." })} title="Self-publish" badge={<RecommendedNote />} sub="You press Publish." testid="hosting-publish-hand" />
        <Choice on={!!show.autoPublish} disabled={busy} onPick={() => !show.autoPublish && void patch({ autoPublish: true }, { title: "Auto-publish", description: "Each episode goes out as soon as it's marked Final draft." })} title="Auto-publish" sub="It goes out as soon as it's ready." testid="hosting-publish-auto" />
      </div>
      <p className="mt-4 flex items-start gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
        <Send className="mt-0.5 h-4 w-4 shrink-0 text-[#053877] dark:text-[#8fb5e8]" />
        <span>Publishing sends it everywhere at once: Apple, Spotify, every podcast app, and YouTube when the episode has&nbsp;video.{!youtubeReady && <> <a href="/host/dashboard/social" className="font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]">Connect YouTube</a> for&nbsp;that.</>}</span>
      </p>
    </div>
  );
}

type SpotRow = HostedSpotRow & { state: "live" | "scheduled" | "ended" | "paused"; delivered: number; delivered30: number };
type SpotsResp = { spots: SpotRow[]; voices: { key: string; name: string }[] };

/** A sponsor's message before or after the episodes. The episode itself is never changed; a spot can be paused, dated or swapped any time. */
function SponsorsPanel({ h, onSaved, preset = null, onPresetUsed }: { h: Hosted; onSaved: () => void; preset?: number | null; onPresetUsed?: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const show = h.show;
  const KEY = ["/api/host/hosting/spots", show.id];
  const q = useQuery<SpotsResp>({ queryKey: KEY, queryFn: async () => (await apiRequest("GET", `/api/host/hosting/shows/${show.id}/spots`)).json(), refetchInterval: 30_000 });
  const blank = { sponsor: "", kind: "pre" as "pre" | "mid" | "post", mode: "write" as "write" | "upload", script: "", voice: "brian", startsOn: "", endsOn: "", target: "future" as string, at: "" };
  const [adding, setAdding] = useState(preset != null);
  const [f, setF] = useState(preset != null ? { ...blank, target: `ep:${preset}` } : blank);
  const player = useRef<HTMLAudioElement>(null);
  const [rec, setRec] = useState<{ key: string; sec: number; url: string; name: string } | null>(null);
  const [busy, setBusy] = useState<"" | "record" | "upload" | "save">("");
  const [pct, setPct] = useState<number | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((x) => ({ ...x, [k]: v }));
  const msg = (e: unknown) => (e as Error).message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "");
  const reload = () => { void qc.invalidateQueries({ queryKey: KEY }); onSaved(); };
  const record = async () => {
    setBusy("record");
    try { const r = (await (await apiRequest("POST", `/api/host/hosting/shows/${show.id}/spots/generate`, { text: f.script, voice: f.voice })).json()) as { key: string; durationSec: number; url: string }; setRec({ key: r.key, sec: r.durationSec, url: r.url, name: `${f.sponsor || "Sponsor"} spot` }); }
    catch (e) { toast({ title: "Couldn't record that", description: msg(e), variant: "destructive" }); } finally { setBusy(""); }
  };
  const upload = async (file: File) => {
    if (!/^audio\//.test(file.type)) return toast({ title: "That isn't an audio file", description: "Choose an MP3, M4A or WAV.", variant: "destructive" });
    setBusy("upload");
    try { setPct(0); const dur = await durationOf(file).catch(() => 0); const k = await uploadToStorage(file, setPct); setRec({ key: k, sec: Math.round(dur), url: URL.createObjectURL(file), name: file.name.replace(/\.[a-z0-9]+$/i, "") }); }
    catch (e) { toast({ title: "Couldn't upload that", description: msg(e), variant: "destructive" }); } finally { setBusy(""); setPct(null); if (fileIn.current) fileIn.current.value = ""; }
  };
  const epId = f.target.startsWith("ep:") ? Number(f.target.slice(3)) : 0;
  const parseAt = (t: string) => { const m = t.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$|^(\d+)$/); if (!m) return 0; return m[4] ? Number(m[4]) : (Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])); };
  const atSec = parseAt(f.at);
  const save = async () => {
    if (!rec) return;
    setBusy("save");
    try {
      await apiRequest("POST", `/api/host/hosting/shows/${show.id}/spots`, { sponsor: f.sponsor, kind: f.kind, key: rec.key, name: rec.name, durationSec: rec.sec, script: f.mode === "write" ? f.script : "", voice: f.mode === "write" ? f.voice : "", startsOn: f.startsOn, endsOn: f.endsOn, scope: epId ? "future" : f.target, episodeId: epId || undefined, atSec: f.kind === "mid" ? atSec : 0 });
      toast({ title: "Sponsor spot added", description: "It's being put on your episodes now: a few minutes. The originals are kept." });
      setAdding(false); setF(blank); setRec(null); onPresetUsed?.(); reload();
    } catch (e) { toast({ title: "Couldn't save it", description: msg(e), variant: "destructive" }); } finally { setBusy(""); }
  };
  const patch = async (id: number, body: Record<string, unknown>) => { try { await apiRequest("PATCH", `/api/host/hosting/spots/${id}`, body); reload(); } catch (e) { toast({ title: "Couldn't change it", description: msg(e), variant: "destructive" }); } };
  const remove = async (sp: SpotRow) => {
    if (!window.confirm(`Take ${sp.sponsor}'s spot off your episodes? It stops playing, and your sponsor's numbers stay in your records.`)) return;
    await apiRequest("DELETE", `/api/host/hosting/spots/${sp.id}`); reload();
  };
  const eps = h.episodes.slice().sort((a, b) => (b.episodeNumber ?? 0) - (a.episodeNumber ?? 0) || b.id - a.id);
  const working = h.episodes.filter((e) => (e as Ep & { bookend?: { state?: string } }).bookend?.state === "working").length;
  const label = "block text-xs font-semibold text-muted-foreground";
  const pill = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-semibold ${on ? "border-[#053877] bg-[#053877] text-white" : "border-border hover:bg-muted"}`;
  const STATE: Record<SpotRow["state"], string> = { live: "bg-emerald-600 text-white", scheduled: "bg-[#F0A71F] text-[#3a2600]", ended: "bg-muted text-muted-foreground", paused: "bg-muted text-muted-foreground" };
  const scopeText = (c: string) => (c === "all" ? "Every episode, old and new" : c === "full" ? "Every full episode (not trailers or bonuses)" : "Episodes from now on");
  const canRecord = f.script.trim().length >= 10;
  return (
    <div className="space-y-4" data-testid="hosting-sponsors">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-xl">
            <h2 className="text-sm font-semibold">Sponsor spots</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Play a sponsor's message before or after your episodes. Record it here from a few words, or upload one. Your own audio is never changed, and you can pause, date or swap a spot any time.</p>
          </div>
          {!adding && <Button onClick={() => setAdding(true)} className="gap-1.5 bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="spot-add"><Plus className="h-4 w-4" /> Add a sponsor spot</Button>}
        </div>
        {working > 0 && <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Putting it on {working} episode{working === 1 ? "" : "s"} now. The originals are kept.</p>}
      </div>

      {adding && (
        <div className="space-y-4 rounded-2xl border border-[#053877]/30 bg-card p-5 shadow-sm" data-testid="spot-form">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>Sponsor<Input value={f.sponsor} onChange={(e) => set("sponsor", e.target.value)} className="mt-1" placeholder="Who is it for?" data-testid="spot-sponsor" /></label>
            <div>
              <span className={label}>Plays</span>
              <div className="mt-1 flex flex-wrap gap-2">
                <button type="button" className={pill(f.kind === "pre")} onClick={() => set("kind", "pre")} data-testid="spot-kind-pre">Before the episode</button>
                <button type="button" className={pill(f.kind === "mid")} onClick={() => { set("kind", "mid"); if (!epId && eps[0]) set("target", `ep:${eps[0].id}`); }} data-testid="spot-kind-mid">In the middle</button>
                <button type="button" className={pill(f.kind === "post")} onClick={() => set("kind", "post")} data-testid="spot-kind-post">After the episode</button>
              </div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>On which episodes
              <Select wrap="mt-1 w-full" value={f.target} onChange={(e) => set("target", e.target.value)} className="h-9 rounded-md border border-input bg-background pl-2.5 text-sm text-foreground" data-testid="spot-target">
                {f.kind !== "mid" && <><option value="future">New episodes from now on</option><option value="all">Every episode</option><option value="full">Every full episode (no trailers or bonuses)</option></>}
                <optgroup label="Just one episode">
                  {eps.map((e) => <option key={e.id} value={`ep:${e.id}`}>{e.episodeNumber != null ? `${e.episodeNumber}. ` : ""}{e.title.slice(0, 70)}</option>)}
                </optgroup>
              </Select>
            </label>
            {f.kind === "mid" && (
              <label className={label}>At this point in the episode
                <Input value={f.at} onChange={(e) => set("at", e.target.value)} className="mt-1" placeholder="12:30" data-testid="spot-at" />
              </label>
            )}
          </div>
          {f.kind === "mid" && epId > 0 && (
            <div className="rounded-xl border border-border bg-muted/30 p-3" data-testid="spot-midpoint">
              <p className="mb-2 text-xs text-muted-foreground">Play the episode here, and press the button where the spot should go. The episode picks up again right after it.</p>
              <audio ref={player} key={epId} controls preload="metadata" src={`/e/${epId}.mp3?preview=1&original=1`} className="w-full" />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" className="h-8 rounded-full" onClick={() => { const t = Math.round(player.current?.currentTime ?? 0); set("at", `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`); }} data-testid="spot-use-time">Use this time</Button>
                <span className="text-xs text-muted-foreground">{atSec ? `The spot plays at ${hms(atSec)}.` : "Type a time, like 12:30, or use the player."}</span>
              </div>
            </div>
          )}
          <div>
            <span className={label}>The spot</span>
            <div className="mt-1 flex gap-2">
              <button type="button" className={pill(f.mode === "write")} onClick={() => { set("mode", "write"); setRec(null); }}>Write it, we record it</button>
              <button type="button" className={pill(f.mode === "upload")} onClick={() => { set("mode", "upload"); setRec(null); }}>Upload a recording</button>
            </div>
            {f.mode === "write" ? (
              <div className="mt-3 space-y-3">
                <Textarea value={f.script} onChange={(e) => { set("script", e.target.value); setRec(null); }} rows={4} maxLength={1500} placeholder="This episode is brought to you by… Say what they do and where to go. About 60 words is 30 seconds." data-testid="spot-script" />
                <div className="flex flex-wrap items-end gap-3">
                  <label className={label}>Voice
                    <Select wrap="mt-1" value={f.voice} onChange={(e) => { set("voice", e.target.value); setRec(null); }} className="h-9 rounded-md border border-input bg-background pl-2.5 text-sm text-foreground" data-testid="spot-voice">
                      {(q.data?.voices ?? [{ key: "brian", name: "Brian" }]).map((v) => <option key={v.key} value={v.key}>{v.name}</option>)}
                    </Select>
                  </label>
                  <Button variant="outline" className="h-9 rounded-full" disabled={!canRecord || busy === "record"} onClick={() => void record()} data-testid="spot-record">{busy === "record" ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Recording…</> : rec ? "Record it again" : "Hear it"}</Button>
                </div>
              </div>
            ) : (
              <div className="mt-3">
                <input ref={fileIn} type="file" accept="audio/*,.mp3,.m4a,.wav" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
                <button type="button" onClick={() => fileIn.current?.click()} disabled={busy === "upload"} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const x = e.dataTransfer.files?.[0]; if (x) void upload(x); }} className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border text-sm hover:border-[#053877]/50 hover:bg-muted/40 disabled:opacity-60" data-testid="spot-upload">
                  {busy === "upload" ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Uploading… {Math.round(pct ?? 0)}%</span> : <><Upload className="h-5 w-5 text-[#053877]" /><span className="font-semibold">{rec ? "Choose a different file" : "Drag the recording here or choose it"}</span><span className="text-xs text-muted-foreground">Up to 5 minutes</span></>}
                </button>
              </div>
            )}
            {rec && <div className="mt-3"><audio controls src={rec.url} className="w-full" data-testid="spot-preview" /><p className="mt-1 text-xs text-muted-foreground">{rec.name} · {hms(rec.sec)}</p></div>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>Starts (optional)<Input type="date" value={f.startsOn} onChange={(e) => set("startsOn", e.target.value)} className="mt-1" /></label>
            <label className={label}>Ends (optional)<Input type="date" value={f.endsOn} onChange={(e) => set("endsOn", e.target.value)} className="mt-1" /></label>
          </div>
          {f.kind !== "mid" && !epId && f.target !== "future" && <p className="text-xs text-muted-foreground">Older episodes get a new copy with the spot on; the originals are kept. This takes a few minutes per episode.</p>}
          <div className="flex gap-2">
            <Button onClick={() => void save()} disabled={!rec || !f.sponsor.trim() || busy === "save" || (f.kind === "mid" && (!epId || atSec < 5))} className="bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="spot-save">{busy === "save" ? "Saving…" : "Add this spot"}</Button>
            <Button variant="ghost" onClick={() => { setAdding(false); setF(blank); setRec(null); }}>Cancel</Button>
          </div>
        </div>
      )}

      {q.isLoading ? null : (q.data?.spots ?? []).length ? (
        <ul className="space-y-3">
          {(q.data?.spots ?? []).map((sp) => (
            <li key={sp.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm" data-testid={`spot-${sp.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${STATE[sp.state]}`}>{sp.state}</span>
                <span className="text-sm font-semibold">{sp.sponsor}</span>
                <span className="text-xs text-muted-foreground">{sp.kind === "pre" ? "Before the episode" : sp.kind === "post" ? "After the episode" : `At ${hms(sp.atSec)}`} · {hms(sp.audioSec)}</span>
                <span className="ml-auto flex gap-1">
                  <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={() => void patch(sp.id, { active: !sp.active })}>{sp.active ? "Pause" : "Turn on"}</Button>
                  <Button size="sm" variant="ghost" className="h-8 rounded-full text-muted-foreground" onClick={() => void remove(sp)} aria-label={`Remove ${sp.sponsor}'s spot`}><Trash2 className="h-4 w-4" /></Button>
                </span>
              </div>
              <audio controls preload="none" src={`/api/host/hosting/spots/${sp.id}/audio`} className="mt-2 w-full" />
              <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2 text-xs text-muted-foreground">
                <span><b className="text-base tabular-nums text-foreground">{compact(sp.delivered)}</b> plays delivered · <b className="tabular-nums text-foreground">{compact(sp.delivered30)}</b> in the last 30 days</span>
                <span>{sp.episodeId ? (() => { const e = eps.find((x) => x.id === sp.episodeId); return e ? `Just episode ${e.episodeNumber ?? ""} ${e.title.slice(0, 40)}`.replace("  ", " ") : "Just one episode"; })() : scopeText(sp.scope)}</span>
                <label className="flex items-center gap-1">Starts <Input type="date" defaultValue={sp.startsOn} onBlur={(e) => e.target.value !== sp.startsOn && void patch(sp.id, { startsOn: e.target.value })} className="h-7 w-36 text-xs" /></label>
                <label className="flex items-center gap-1">Ends <Input type="date" defaultValue={sp.endsOn} onBlur={(e) => e.target.value !== sp.endsOn && void patch(sp.id, { endsOn: e.target.value })} className="h-7 w-36 text-xs" /></label>
              </div>
            </li>
          ))}
        </ul>
      ) : !adding ? (
        <div className="rounded-2xl border border-dashed border-border p-8 text-center">
          <p className="font-semibold">No sponsor spots yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Add one, and it plays before or after your episodes. You'll see how many plays each sponsor got, so you can show them.</p>
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">One spot plays in each place at a time: the newest live one. Plays are counted from your feed, once per listener per episode per day.</p>
      <BrandFit />
    </div>
  );
}

/** One of the show's two bookends: its file, a player, and replace or remove. */
function BookendCard({ show, kind, onSaved }: { show: HostedShowRow; kind: "intro" | "outro"; onSaved: () => void }) {
  const { toast } = useToast();
  const key = kind === "intro" ? show.introKey : show.outroKey;
  const name = kind === "intro" ? show.introName : show.outroName;
  const sec = kind === "intro" ? show.introSec : show.outroSec;
  const [pct, setPct] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const put = async (file: File) => {
    if (!/^audio\//.test(file.type)) return toast({ title: "That isn't an audio file", description: "Choose an MP3, M4A or WAV.", variant: "destructive" });
    try {
      setPct(0);
      const dur = await durationOf(file).catch(() => 0);
      const k = await uploadToStorage(file, setPct);
      await apiRequest("PUT", `/api/host/hosting/shows/${show.id}/bookends`, { kind, key: k, name: file.name.replace(/\.[a-z0-9]+$/i, ""), durationSec: Math.round(dur) });
      onSaved();
      toast({ title: `Your ${kind} is set`, description: "New episodes get it automatically." });
    } catch (e) {
      toast({ title: "Couldn't use that", description: (e as Error).message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" });
    } finally {
      setPct(null);
      if (input.current) input.current.value = "";
    }
  };
  const clear = async () => {
    if (!window.confirm(`Take your ${kind} off? New episodes won't get it.`)) return;
    await apiRequest("PUT", `/api/host/hosting/shows/${show.id}/bookends`, { kind, clear: true });
    onSaved();
  };
  return (
    <div className="rounded-xl border border-border p-4" data-testid={`bookend-${kind}`}>
      <p className="text-sm font-semibold capitalize">{kind}</p>
      <input ref={input} type="file" accept="audio/*,.mp3,.m4a,.wav" className="hidden" onChange={(e) => e.target.files?.[0] && void put(e.target.files[0])} />
      {key ? (
        <>
          <p className="mt-1 truncate text-xs text-muted-foreground">{name || "Your file"}{sec ? ` · ${hms(sec)}` : ""}</p>
          <audio controls preload="none" src={`/api/host/hosting/shows/${show.id}/bookend/${kind}`} className="mt-2 w-full" />
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="outline" className="h-8 rounded-full" disabled={pct !== null} onClick={() => input.current?.click()}>{pct === null ? "Replace" : `Uploading ${Math.round(pct)}%`}</Button>
            <Button size="sm" variant="ghost" className="h-8 rounded-full text-muted-foreground" onClick={() => void clear()}>Remove</Button>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={pct !== null} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const x = e.dataTransfer.files?.[0]; if (x) void put(x); }} className="mt-2 flex h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border text-sm hover:border-[#053877]/50 hover:bg-muted/40 disabled:opacity-60" data-testid={`bookend-${kind}-add`}>
          {pct === null ? <><Upload className="h-5 w-5 text-[#053877]" /><span className="font-semibold">Add your {kind}</span><span className="text-xs text-muted-foreground">Drag a file here or choose one (up to 5 minutes)</span></> : <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Uploading… {Math.round(pct)}%</span>}
        </button>
      )}
    </div>
  );
}

/** A new episode: drop the file, or skip and add it later, or bring one in from an RSS feed or your Library. */
function NewEpisodePage({ show, onBack, onCreated }: { show: HostedShowRow; onBack: () => void; onCreated: (e: HostedEpisodeRow) => void }) {
  const { toast } = useToast();
  const [pct, setPct] = useState<number | null>(null);
  const [more, setMore] = useState<"" | "rss" | "library" | "link">("");
  const [over, setOver] = useState(false);
  const [feed, setFeed] = useState(show.importedFrom ?? "");
  const [found, setFound] = useState<{ url: string; show: string; episodes: { guid: string; title: string; published: string; durationSec: number; have: boolean }[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const recs = useQuery<RecordingRow[]>({ queryKey: ["/api/host/recordings"], queryFn: async () => (await apiRequest("GET", "/api/host/recordings")).json(), enabled: more === "library" });
  const hasClean = (r: RecordingRow) => { try { const c = r.clean ? JSON.parse(r.clean) : null; return c?.status === "done" && !!c.audioKey; } catch { return false; } };
  const usable = (recs.data ?? []).filter((r) => r.status === "Ready" && r.url);
  const make = async (body: Record<string, unknown>) => {
    const e = (await (await apiRequest("POST", `/api/host/hosting/shows/${show.id}/episodes`, body)).json()) as HostedEpisodeRow;
    onCreated(e);
  };
  const fail = (title: string) => (e: Error) => toast({ title, description: e.message.replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, ""), variant: "destructive" });
  const upload = async (file: File) => {
    if (!/^audio\/|^video\/mp4/.test(file.type)) return toast({ title: "That file won't play as an episode", description: "Choose an MP3 or M4A, or an MP4 video.", variant: "destructive" });
    try {
      setPct(0);
      const dur = await durationOf(file).catch(() => 0);
      const key = await uploadToStorage(file, setPct);
      await make({ audioKey: key, mime: file.type === "audio/mp3" ? "audio/mpeg" : file.type, sizeBytes: file.size, durationSec: Math.round(dur), title: file.name.replace(/\.[a-z0-9]+$/i, "") });
    } catch (e) {
      fail("Couldn't upload that")(e as Error);
    } finally {
      setPct(null);
      if (input.current) input.current.value = "";
    }
  };
  const later = async () => { setBusy("later"); try { await make({ later: true }); } catch (e) { fail("Couldn't start it")(e as Error); } finally { setBusy(null); } };
  const find = async () => {
    setBusy("find");
    try { setFound((await (await apiRequest("GET", `/api/host/hosting/shows/${show.id}/feed-episodes?url=${encodeURIComponent(feed.trim())}`)).json())); } catch (e) { fail("Couldn't read that feed")(e as Error); } finally { setBusy(null); }
  };
  const importOne = async (guid: string) => { setBusy(guid); try { await make({ fromFeed: { url: found?.url, guid } }); } catch (e) { fail("Couldn't bring that in")(e as Error); } finally { setBusy(null); } };
  const useRec = async (id: number) => { setBusy(`rec${id}`); try { await make({ recordingId: id }); } catch (e) { fail("Couldn't use that")(e as Error); } finally { setBusy(null); } };
  return (
    <div className="space-y-4" data-testid="new-episode-page">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ChevronLeft className="h-4 w-4" /> All episodes</button>
      <h2 className="text-2xl font-bold tracking-tight">New episode</h2>
      <input ref={input} type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,video/mp4,.mp3,.m4a,.mp4" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const x = e.dataTransfer.files?.[0]; if (x && pct === null) void upload(x); }}
        className={`flex min-h-[18rem] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 text-center transition-colors ${over ? "border-[#053877] bg-[#053877]/5" : "border-border bg-card"}`} data-testid="new-episode-drop"
      >
        {pct === null ? (
          <>
            <p className="text-2xl font-bold tracking-tight sm:text-3xl">Drag your audio or video here or <button type="button" onClick={() => input.current?.click()} className="underline decoration-2 underline-offset-4 hover:text-[#053877]" data-testid="new-episode-choose">choose a file</button></p>
            <p className="mt-2 text-sm text-muted-foreground">MP3 or M4A, or an MP4 video (the one you put on YouTube).</p>
            <button type="button" onClick={() => void later()} disabled={busy === "later"} className="mt-5 text-sm font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-60" data-testid="new-episode-later">{busy === "later" ? "Starting…" : "Skip and upload later"}</button>
          </>
        ) : (
          <div className="w-full max-w-sm">
            <p className="flex items-center justify-center gap-2 text-lg font-semibold"><Loader2 className="h-5 w-5 animate-spin" /> Uploading… {Math.round(pct)}%</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[#053877] transition-all" style={{ width: `${pct}%` }} /></div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {([["rss", "Import from an RSS feed", Radio], ["library", "From your Library", Film], ["link", "Send us a recording", Link2]] as const).map(([k, l, I]) => (
          <button key={k} type="button" onClick={() => setMore(more === k ? "" : k)} className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold ${more === k ? "border-[#053877] bg-[#053877] text-white" : "border-border bg-card hover:bg-muted"}`} data-testid={`new-episode-${k}`}><I className="h-4 w-4" /> {l}</button>
        ))}
      </div>
      {more === "rss" && (
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm" data-testid="new-episode-rss">
          <p className="mb-2 text-sm text-muted-foreground">Bring one episode over from a feed: its title, its notes and its audio.</p>
          <div className="flex gap-2">
            <Input value={feed} onChange={(e) => setFeed(e.target.value)} placeholder="Your RSS feed address, or your Apple Podcasts link" className="h-9" data-testid="new-episode-feed" />
            <Button className="h-9 rounded-full" onClick={() => void find()} disabled={busy === "find" || !feed.trim()}>{busy === "find" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Find episodes"}</Button>
          </div>
          {found && (
            <ul className="mt-3 max-h-80 divide-y divide-border overflow-y-auto">
              {found.episodes.length ? found.episodes.map((x) => (
                <li key={x.guid} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{x.title}</span><span className="block text-xs text-muted-foreground">{x.published ? dateOf(x.published) : ""}{x.durationSec ? ` · ${hms(x.durationSec)}` : ""}</span></span>
                  {x.have ? <span className="text-xs font-semibold text-muted-foreground">Already here</span> : <Button size="sm" variant="outline" className="h-8 rounded-full" disabled={busy !== null} onClick={() => void importOne(x.guid)}>{busy === x.guid ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Bring it in"}</Button>}
                </li>
              )) : <li className="py-6 text-center text-sm text-muted-foreground">No episodes in that feed.</li>}
            </ul>
          )}
        </div>
      )}
      {/* Zoom, Dropbox or Drive: the team brings it into the Library (Engineering, 27 Nov). */}
      {more === "link" && (
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm" data-testid="new-episode-link">
          <p className="mb-2 text-sm text-muted-foreground [text-wrap:pretty]">Recorded on Zoom, or saved in Dropbox or Google Drive? Paste the share link and we'll bring it into your Library.</p>
          <SendRecording showId={show.id} bare />
        </div>
      )}
      {more === "library" && (
        <div className="max-h-80 overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-sm" data-testid="new-episode-library">
          {recs.isLoading ? <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" /> : usable.length ? (
            <ul className="divide-y divide-border">
              {usable.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.title || "Untitled"}</span>
                    <span className="block text-xs text-muted-foreground">{hasClean(r) ? "Clean audio: ums and long pauses already out" : "We'll turn the video into audio (a minute or two)"}</span>
                  </span>
                  <Button size="sm" variant="outline" className="h-8 rounded-full" disabled={busy !== null} onClick={() => void useRec(r.id)}>{busy === `rec${r.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Use this"}</Button>
                </li>
              ))}
            </ul>
          ) : <p className="py-8 text-center text-sm text-muted-foreground">Nothing in your Library yet. Upload the audio instead.</p>}
        </div>
      )}
    </div>
  );
}

