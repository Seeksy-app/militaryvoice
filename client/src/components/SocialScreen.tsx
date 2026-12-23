import { useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTip, XAxis, YAxis } from "recharts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { PostDialog, type PostTarget } from "@/components/PostDialog";
import { SAVED_POSTS, coverLink, useSavedPosts } from "@/lib/savedPosts";
import { SAVED_UNSURE, type SavedPost } from "@shared/savedPost";
import { SocialTrialLine, isSocialLocked402, socialLocked, useSocialUpgrade, type SocialTrial } from "@/components/SocialTrial";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { UploadRecording } from "@/components/UploadRecording";
import { PodcastEpisodeGrid, usePodcastEpisodes } from "@/components/PodcastEpisodes";
import { pickRecordingShow } from "@shared/recordingShow";
import { scheduleOk } from "@shared/libraryPublish";
import { uploadToStorage } from "@/lib/upload";
import { PlatformIcon, platformLabel, platformBackground } from "@/components/SocialIcons";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ClipRow, HostPostRow, PostMetrics, PostResult, RecordingRow, SocialPlatform } from "@shared/schema";
import { AlertTriangle, BarChart3, Bookmark, Heart, Lightbulb, MessageCircle, Mic, Podcast, Repeat2, TrendingDown, TrendingUp, Users, Eye, ChevronDown, Clapperboard, Download, Film, ImagePlus, Images as ImagesIcon, Upload, CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight, Clock, ExternalLink, Home, Link2, Loader2, Play, Plus, Send, Settings2, Share2, Sparkles, Target, Trash2, X, GripVertical } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { cardPoster, postPosters } from "@/lib/clipPoster";

/**
 * Social: the podcaster's own social desk, the way Later or Buffer lay it out.
 * Home is a dashboard for every channel, not a wall of clips: a box to post
 * anything (a photo, a video, a clip, an episode), the week's numbers, each
 * channel and when it was last fed, what's up next, how the last posts
 * landed, and Pōstify's unposted clips kept small to one side; the Calendar is the week at a glance, with open queue
 * slots to fill and posts to drag to another day. Clips and episodes live in
 * the Library; Create post picks from there. Posting runs through Upload-Post:
 * the next open slot in their queue by default, now, or a time they pick.
 */

type Queue = { settings: { timezone: string; slots: { hour: number; minute: number }[]; days_of_week: number[] } | null; slots: { datetime_utc: string; available: boolean; post_count: number; is_full: boolean }[]; next?: string };
/** off: networks switched off for this account (Facebook for Riccoh, 18 Dec), shown muted, never as a failure. */
/** A podcast episode post (a Library recording posted as a video): the show's own art for its picture, never the video's dark first frame (Andrew via PM, 22 Dec). */
type EpisodeLook = { art: string; show: string };
type Post = HostPostRow & { at: number; results_: PostResult[]; thumb: string; wide: boolean; off: string[]; ep: EpisodeLook | null };
/** A network that's switched off and didn't go live: muted "off", not red. */
const isOff = (p: Post, pl: string, r?: PostResult) => p.off.includes(pl) && !(r?.ok && r.url);

const DAY = 86400_000;
const fmtTime = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const fmtWhen = (t: number) => new Date(t).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
/**
 * A YouTube upload that YouTube's daily limit stopped: we send it again after the reset (shared/youtubeHold.ts), and
 * the post says so in plain words. A time already past reads as on its way.
 */
const holdLine = (r: PostResult) => {
  const at = Date.parse(r.retryAt ?? "");
  if (!Number.isFinite(at) || at <= Date.now()) return "Sending to YouTube now.";
  return `Waiting on YouTube's daily limit. Goes out ${new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.`;
};
/** The held YouTube result of a post, if it has one. */
const held = (p: { results_: PostResult[] }) => p.results_.find((x) => x.waiting);
/** Monday 00:00 of the week `t` is in. */
const weekStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** A datetime-local value for a time. */
const local = (t: number) => { const d = new Date(t); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

/** What Create post opens on. Images: their saved pictures (16 Dec 2026), with the caption kept beside each. */
type PickKind = "clips" | "episodes" | "images" | "upload";
type SavedImage = { id: string; storageKey: string; title: string; caption: string; url: string };

/** Three doors on one desk: Social (post, and what's queued), Calendar (the week), Analytics (how the posts did). */
export function SocialScreen({ view = "social" }: { view?: "social" | "calendar" | "analytics" }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [target, setTarget] = useState<PostTarget | null>(null);
  const [targetAt, setTargetAt] = useState<string | undefined>(undefined);
  const [picking, setPicking] = useState<string | null>(null); // Create post, optionally for a slot (datetime-local)
  const [pickKind, setPickKind] = useState<PickKind>("clips");
  const [dropped, setDropped] = useState<File | null>(null);
  // Read by create(), which the nav's + Create post calls from an effect.
  const lockedRef = useRef(false);
  const upgradeRef = useRef<() => void>(() => {});
  const create = (k: PickKind, file?: File) => { if (lockedRef.current) return upgradeRef.current(); setPickKind(k); setDropped(file ?? null); setPicking(""); };
  // + Create post from the nav: arrive with it started (or start it here, if Social is already open).
  useEffect(() => {
    const go = (k: unknown) => { if (k === "clips" || k === "episodes" || k === "images" || k === "upload") create(k); };
    try { const k = sessionStorage.getItem("mv_social_create"); if (k) { sessionStorage.removeItem("mv_social_create"); go(k); } } catch { /* fine */ }
    const on = (e: Event) => { try { sessionStorage.removeItem("mv_social_create"); } catch { /* fine */ } go((e as CustomEvent).detail); };
    window.addEventListener("mv-social-create", on);
    return () => window.removeEventListener("mv-social-create", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [open, setOpen] = useState<Post | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [viewing, setViewing] = useState<{ src: string; title: string } | null>(null);
  const [removing, setRemoving] = useState<Post | null>(null);
  const [removingSaved, setRemovingSaved] = useState<SavedPost | null>(null);

  const social = useQuery<{ configured: boolean; accounts: { platform: SocialPlatform; username?: string; followers?: number }[]; trial?: SocialTrial; facebookOff?: boolean }>({ queryKey: ["/api/host/social"], queryFn: async () => (await apiRequest("GET", "/api/host/social")).json() });
  // Growth's 30 days of free posting (Andrew, 21 Nov): once over, making a post opens the plans. Moving or deleting what's queued stays open.
  const upgrade = useSocialUpgrade();
  const locked = socialLocked(social.data?.trial);
  lockedRef.current = locked;
  upgradeRef.current = upgrade.open;
  const onLocked = () => { void qc.invalidateQueries({ queryKey: ["/api/host/social"] }); upgrade.open(); };
  const clips = useQuery<ClipRow[]>({ queryKey: ["/api/host/clips"], queryFn: async () => (await apiRequest("GET", "/api/host/clips")).json() });
  const recs = useQuery<RecordingRow[]>({ queryKey: ["/api/host/recordings"], queryFn: async () => (await apiRequest("GET", "/api/host/recordings")).json() });
  const postsQ = useQuery<HostPostRow[]>({ queryKey: ["/api/host/posts"], queryFn: async () => (await apiRequest("GET", "/api/host/posts")).json(), refetchInterval: 60_000 });
  // Kept for later with Save in the post window (23 Dec). Never among the posts: not sent, not counted, and its clip is still ready to post.
  const savedQ = useSavedPosts(view !== "analytics");
  const saved = savedQ.data ?? [];
  // Podcast episodes that go live later (Podcasting's route): read-only markers on the Calendar, never posts (Andrew via PM, 26 Nov).
  const launches = useQuery<EpisodeLaunch[]>({
    queryKey: ["/api/host/episodes/upcoming"],
    queryFn: async () => { try { const j = await (await apiRequest("GET", "/api/host/episodes/upcoming")).json(); return Array.isArray(j?.episodes) ? j.episodes : []; } catch { return []; } },
    enabled: view === "calendar", retry: false, staleTime: 5 * 60_000,
  });
  // Their shows and episodes: the picture on an episode post is its own art, else its show's cover (the calendar, the lists, the post sheet).
  const hosting = useQuery<{ shows: { show: { id: number; title: string; artworkUrl: string } }[] }>({ queryKey: ["/api/host/hosting"], queryFn: async () => (await apiRequest("GET", "/api/host/hosting")).json(), staleTime: 60_000, retry: false });
  const podEps = usePodcastEpisodes();
  // Two or more shows: a recording is named after its studio, so its show is kept beside it.
  const recShows = useQuery<{ shows: Record<number, number> }>({ queryKey: ["/api/host/my-studio/recording-shows"], queryFn: async () => (await apiRequest("GET", "/api/host/my-studio/recording-shows")).json(), staleTime: 60_000, retry: false, enabled: (hosting.data?.shows.length ?? 0) > 1 });
  const queue = useQuery<Queue>({ queryKey: ["/api/host/social/queue"], queryFn: async () => (await apiRequest("GET", "/api/host/social/queue")).json(), retry: false });

  const accounts = social.data?.accounts ?? [];
  const fbOff = social.data?.facebookOff === true;
  const connected = Array.from(new Set(accounts.map((a) => a.platform)));
  const clipList = useMemo(() => [...(clips.data ?? [])].filter((c) => c.verticalUrl || c.squareUrl || c.url).sort((a, b) => b.id - a.id), [clips.data]);
  const episodes = (recs.data ?? []).filter((r) => r.status === "Ready");
  // A cancelled post isn't anywhere: not Up next, not Recently posted (it showed as "Posted" on its old, later date:
  // Riccoh's Social Home, 24 Nov 2026), not the calendar, and its clip is free to post again.
  const episodeLook = useMemo(() => {
    const shows = (hosting.data?.shows ?? []).map((s) => ({ id: s.show.id, title: s.show.title, art: s.show.artworkUrl || "" }));
    return (recordingId: number): EpisodeLook => {
      const ep = (podEps.data ?? []).find((e) => e.recordingId === recordingId);
      if (ep) return { art: ep.art || shows.find((s) => s.id === ep.showId)?.art || "", show: ep.show };
      const rec = (recs.data ?? []).find((r) => r.id === recordingId);
      const show = rec ? pickRecordingShow(shows, [recShows.data?.shows[rec.id] ?? 0], rec.title) : null;
      return { art: show?.art ?? "", show: show?.title ?? "" };
    };
  }, [hosting.data, podEps.data, recs.data, recShows.data]);
  const posts: Post[] = useMemo(() => (postsQ.data ?? []).filter((p) => p.status !== "cancelled").map((p) => {
    const clip = p.kind === "clip" ? clipList.find((c) => c.id === p.refId) : undefined;
    let results_: PostResult[] = [];
    try { results_ = p.results ? JSON.parse(p.results) : []; } catch { results_ = []; }
    return {
      ...p,
      at: Date.parse(p.scheduledAt || p.createdAt),
      results_,
      thumb: postThumb(p, clip),
      wide: p.kind === "recording" || p.shape === "wide",
      off: fbOff ? ["facebook"] : [],
      ep: p.kind === "recording" ? episodeLook(p.refId) : null,
    };
  }), [postsQ.data, clipList, fbOff, episodeLook]);
  const now = Date.now();
  const upcoming = posts.filter((p) => p.status === "scheduled" && p.at > now).sort((a, b) => a.at - b.at);
  const gone = posts.filter((p) => !(p.status === "scheduled" && p.at > now) && p.status !== "sending").sort((a, b) => b.at - a.at);
  // Each clip's standing: waiting in the queue, or out.
  const usedClips = new Map<number, "Scheduled" | "Posted">();
  const usedEpisodes = new Map<number, "Scheduled" | "Posted">();
  for (const p of posts) {
    const used = p.kind === "clip" ? usedClips : p.kind === "recording" ? usedEpisodes : null;
    if (used && p.status !== "failed") used.set(p.refId, used.get(p.refId) === "Posted" || !(p.status === "scheduled" && p.at > Date.now()) ? "Posted" : "Scheduled");
  }
  const ready = clipList.filter((c) => !usedClips.has(c.id));

  // A posting goal for the week, as Buffer does it: small, visible, theirs.
  const [goal, setGoal] = useState(() => { try { return Number(localStorage.getItem("mv_post_goal")) || 5; } catch { return 5; } });
  const wk = weekStart(now);
  const thisWeek = posts.filter((p) => p.status !== "failed" && p.at >= wk && p.at < wk + 7 * DAY).length;

  const refresh = () => { void qc.invalidateQueries({ queryKey: ["/api/host/posts"] }); void qc.invalidateQueries({ queryKey: ["/api/host/social/queue"] }); };
  const shapesOf = (c: ClipRow) => ([["vertical", c.verticalUrl], ["square", c.squareUrl], ["wide", c.url]] as const).filter(([, u]) => u).map(([s]) => s);
  const postClip = (c: ClipRow, at?: string, saved?: SavedPost) => { setTargetAt(at); setTarget({ saved, kind: "clip", id: c.id, title: c.title, caption: c.caption, shapes: [...shapesOf(c)], posters: postPosters(c) }); };
  const postEpisode = (r: RecordingRow, at?: string, saved?: SavedPost) => { setTargetAt(at); setTarget({ saved, kind: "recording", id: r.id, title: r.title, clipsFrom: Number(r.egressId.match(/^CLEAN_(?:EDIT_)?(\d+)/)?.[1]) || r.id }); };
  // A saved post: what it's of, its picture, and the way back into the post window. No open: its clip or episode was deleted.
  const savedRow = (s: SavedPost): { s: SavedPost; what: string; look: React.ReactNode; open?: () => void } => {
    const box = "block h-12 w-12 shrink-0 overflow-hidden rounded-sm bg-muted";
    const still = (key: string) => <span className={box}><img src={coverLink(key)} alt="" loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} /></span>;
    if (s.kind === "photo") return { s, what: "Picture", look: still(s.mediaKey), open: () => { setTargetAt(undefined); setTarget({ saved: s, kind: "photo", id: 0, title: s.title, storageKey: s.mediaKey, preview: coverLink(s.mediaKey), caption: s.description }); } };
    if (s.kind === "clip") {
      const c = clipList.find((x) => x.id === s.refId);
      const url = c && ((s.shape === "square" ? c.squareUrl : s.shape === "wide" ? c.url : c.verticalUrl) || c.verticalUrl || c.squareUrl || c.url);
      return { s, what: "Clip", look: s.thumb ? still(s.thumb.key) : <span className={box}>{url && <video src={`${url}#t=1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />}</span>, open: c && (() => postClip(c, undefined, s)) };
    }
    const r = episodes.find((x) => x.id === s.refId);
    return { s, what: "Episode", look: s.thumb ? still(s.thumb.key) : <EpisodeArt id={s.id} ep={episodeLook(s.refId)} className="h-12 w-12" />, open: r && (() => postEpisode(r, undefined, s)) };
  };

  const move = useMutation({
    mutationFn: async (v: { id: number; at: number }) => (await apiRequest("PATCH", `/api/host/posts/${v.id}`, { scheduledAt: new Date(v.at).toISOString() })).json(),
    onSuccess: () => { refresh(); toast({ title: "Moved" }); },
    onError: (e: Error) => toast({ title: "Couldn't move it", description: e.message, variant: "destructive" }),
  });
  const cancel = useMutation({
    mutationFn: async (id: number) => (await apiRequest("DELETE", `/api/host/posts/${id}`)).json(),
    onSuccess: () => { refresh(); setOpen(null); toast({ title: "Canceled", description: "It won't go out. The clip is back in Ready to post." }); },
    onError: (e: Error) => toast({ title: "Couldn't cancel it", description: e.message, variant: "destructive" }),
  });

  const noAccounts = social.isSuccess && connected.length === 0;
  const [over, setOver] = useState(false);
  const weekDays = Array.from({ length: 7 }, (_, i) => wk + i * DAY);
  const inWeek = (t: number) => t >= wk && t < wk + 7 * DAY;
  const openSlots = (queue.data?.slots ?? []).filter((x) => x.available && x.post_count === 0).map((x) => Date.parse(x.datetime_utc)).filter((t) => t > now && inWeek(t));
  const later = upcoming.filter((p) => p.at >= wk + 7 * DAY).length;
  // One they saved to finish later is left for them: Fill my week would send it with its first words.
  const fillable = savedQ.isLoading ? [] : ready.filter((c) => !saved.some((s) => s.kind === "clip" && s.refId === c.id));
  const fillN = Math.min(openSlots.length, fillable.length);
  // Fill my week: the newest ready clips, one to each open slot, every connected channel.
  const fill = useMutation({
    mutationFn: async () => {
      const times: number[] = [];
      for (const c of fillable.slice(0, fillN)) {
        const r = (await (await apiRequest("POST", `/api/host/clips/${c.id}/publish`, { platforms: connected, title: c.title, description: c.caption ?? "", shape: shapesOf(c)[0], queue: true })).json()) as { scheduledAt?: string };
        if (r.scheduledAt) times.push(Date.parse(r.scheduledAt));
      }
      return times;
    },
    onSuccess: (times) => { refresh(); toast({ title: `Your week is set: ${times.length} clip${times.length === 1 ? "" : "s"} queued`, description: times.length ? times.map((t) => fmtWhen(t)).join(" · ") : undefined }); },
    onError: (e: Error) => { refresh(); if (isSocialLocked402(e)) return onLocked(); toast({ title: "Couldn't fill all of it", description: e.message, variant: "destructive" }); },
  });
  const followersTotal = accounts.reduce((n, x) => n + (x.followers ?? 0), 0);
  const week7 = useQuery<Analytics>({ queryKey: ["/api/host/social/analytics", 7], queryFn: async () => (await apiRequest("GET", "/api/host/social/analytics?days=7")).json(), enabled: connected.length > 0, retry: false });
  const reach7 = trend(week7.data?.views?.per_day);

  return (
    <section className="mt-2" data-testid="social-screen">
      {/* Header: one line of what matters, and the channels as small marks. */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        {view === "analytics" ? null : <h1 className="text-xl font-bold text-foreground">{view === "calendar" ? "Calendar" : "Social media post"}</h1>}
        {accounts.length > 0 && (
          <span className="text-sm text-muted-foreground" data-testid="social-summary">
            <b className="font-semibold tabular-nums text-foreground">{compact(followersTotal)}</b> followers
            {reach7 && <> · <b className="font-semibold tabular-nums text-foreground">{compact(reach7.last)}</b> views this week</>}
          </span>
        )}
        {view !== "analytics" && <SocialTrialLine trial={social.data?.trial} onUpgrade={upgrade.open} className="basis-full sm:basis-auto" />}
        {/* The channels in their own brand colours, then a real button to add or change them (Andrew, 17 Dec). */}
        <span className="ml-auto flex flex-wrap items-center justify-end gap-2" data-testid="social-channels">
          {accounts.map((a, i) => (
            <Tip key={`${a.platform}-${i}`} text={`${platformLabel(a.platform)}${a.username ? ` · @${a.username.replace(/^@/, "")}` : ""}${typeof a.followers === "number" ? ` · ${compact(a.followers)} followers` : ""}`}>
              <span style={{ background: platformBackground(a.platform) }} className="flex h-9 w-9 items-center justify-center rounded-full text-white shadow-sm ring-1 ring-black/5 dark:ring-white/25"><PlatformIcon platform={a.platform} className="h-[18px] w-[18px]" /></span>
            </Tip>
          ))}
          <a href="/host/dashboard/integrations" onClick={(e) => { if (locked && !accounts.length) { e.preventDefault(); upgrade.open(); } }} className="ml-1 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-[#053877] bg-card px-4 text-sm font-semibold text-[#053877] hover:bg-[#053877] hover:text-white dark:border-white dark:text-white dark:hover:bg-white dark:hover:text-[#053877]" data-testid="social-manage-accounts"><Link2 className="h-4 w-4" /> {accounts.length ? "Manage accounts" : "Connect accounts"}</a>
        </span>
      </div>

      {/* The two views, and on the same line the queue's times and the way to make a post. */}
      <div className="mb-4 flex items-end gap-1 border-b border-border" role="tablist">
        {/* + Create first: what to post from. Then the calendar (where you land) and how it's doing. */}
        <DropdownMenu open={locked ? false : undefined}>
          <DropdownMenuTrigger asChild onClick={() => { if (locked) upgrade.open(); }}>
            <button type="button" disabled={noAccounts && !locked} className="mb-1.5 mr-2 inline-flex items-center gap-1.5 rounded-full bg-[#053877] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#0a4a99] disabled:opacity-50" data-testid="social-create"><Plus className="h-4 w-4" /> Create <ChevronDown className="h-3.5 w-3.5 opacity-80" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 rounded-xl p-1.5">
            <DropdownMenuItem onSelect={() => create("upload")} className="gap-3 rounded-lg px-3 py-2.5 text-sm" data-testid="social-create-upload"><Upload className="h-5 w-5" /> Upload new</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => create("clips")} className="gap-3 rounded-lg px-3 py-2.5 text-sm" data-testid="social-create-clip"><Clapperboard className="h-5 w-5" /> Choose a clip</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => create("episodes")} className="gap-3 rounded-lg px-3 py-2.5 text-sm" data-testid="social-create-episode"><Film className="h-5 w-5" /> Choose an episode</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => create("images")} className="gap-3 rounded-lg px-3 py-2.5 text-sm" data-testid="social-create-image"><ImagesIcon className="h-5 w-5" /> Choose an image</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="mb-1.5 ml-auto flex shrink-0 items-center gap-2">
          {view !== "analytics" && fillN > 0 && (
            <Button onClick={() => (locked ? upgrade.open() : fill.mutate())} disabled={fill.isPending || noAccounts} className="h-9 gap-1.5 rounded-full bg-[#F0A71F] font-semibold text-[#1a1200] hover:bg-[#f5b94a]" data-testid="social-fill-week">
              {fill.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Fill my week<span className="hidden sm:inline">&nbsp;with {fillN} clip{fillN === 1 ? "" : "s"}</span>
            </Button>
          )}
          {view !== "analytics" && <Tip text="Your posting plan: your weekly goal, and the days and times posts go out">
            <button type="button" onClick={() => setQueueOpen(true)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card hover:bg-muted" aria-label="Queue times" data-testid="social-queue-settings"><Settings2 className="h-4 w-4" /></button>
          </Tip>}
        </div>
      </div>

      {noAccounts && (
        <div className="mb-4 rounded-2xl border border-dashed border-border bg-card p-6 text-center">
          <p className="text-sm font-semibold">Connect your accounts to start posting</p>
          <p className="mt-1 text-sm text-muted-foreground">Instagram, YouTube, TikTok, Facebook, LinkedIn, X and more.</p>
          {locked ? <Button className="mt-3 rounded-full" onClick={upgrade.open}>See plans</Button> : <Button asChild className="mt-3 rounded-full"><a href="/host/dashboard/integrations">Connect accounts</a></Button>}
        </div>
      )}

      {view === "analytics" ? (
        <Analytics clips={clipList} episodeLook={episodeLook} onOpen={(id) => { const p = posts.find((x) => x.id === id); if (p) setOpen(p); }} />
      ) : view === "social" ? (
        <div className="grid gap-4 lg:grid-cols-2" data-testid="social-home">
          {saved.length > 0 && (
            <div className="min-w-0 lg:col-span-2" data-testid="social-saved">
              <Card title="Saved" icon={Bookmark} note={`${saved.length} to finish`}>
                <ul className="divide-y divide-border">{saved.map((s) => <SavedRow key={s.id} {...savedRow(s)} known={s.kind === "photo" || (s.kind === "clip" ? clips.isSuccess : recs.isSuccess)} onOpen={(go) => (locked ? upgrade.open() : go())} onRemove={() => setRemovingSaved(s)} />)}</ul>
              </Card>
            </div>
          )}
          <Card title="Up next" icon={CalendarClock} note={upcoming.length ? `${upcoming.length} queued` : undefined}>
            {upcoming.length ? (
              <ul className="divide-y divide-border">{upcoming.slice(0, 6).map((p) => <PostRow key={p.id} p={p} compactRow onOpen={() => setOpen(p)} onRemove={() => setRemoving(p)} />)}</ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing queued. Press Create to post a clip or an episode.</p>
            )}
            <a href="/host/dashboard/calendar" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="social-see-calendar"><CalendarDays className="h-4 w-4" /> See the calendar</a>
          </Card>
          <Card title="Ready to post" icon={Clapperboard} note={ready.length ? `${ready.length} clip${ready.length === 1 ? "" : "s"}` : undefined}>
            {ready.length ? (
              <ul className="divide-y divide-border">
                {ready.slice(0, 6).map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.title || "Untitled clip"}</span>
                    <Button size="sm" variant="outline" className="h-8 rounded-full" disabled={noAccounts} onClick={() => postClip(c)} data-testid={`social-post-clip-${c.id}`}>Post</Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No clips waiting. Make some in Pōstify and they show up here.</p>
            )}
          </Card>
          <div className="lg:col-span-2">
            <Card title="Recently posted" icon={Check}>
              {gone.length ? (
                <ul className="divide-y divide-border">{gone.slice(0, 8).map((p) => <PostRow key={p.id} p={p} onOpen={() => setOpen(p)} />)}</ul>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing posted yet. Your first post will show up here, with where it went.</p>
              )}
            </Card>
          </div>
        </div>
      ) : (
        <Calendar
          posts={posts}
          launches={(launches.data ?? []).map((e) => ({ ...e, t: Number(e.at) })).filter((e) => Number.isFinite(e.t) && e.t > 0)}
          onRemove={setRemoving}
          slots={(queue.data?.slots ?? []).filter((s) => s.available && s.post_count === 0).map((s) => Date.parse(s.datetime_utc))}
          onOpen={setOpen}
          onSlot={(t) => { if (locked) return upgrade.open(); setPickKind("clips"); setPicking(local(t)); }}
          onMove={(p, t) => {
            if (t < Date.now() + 60_000) return toast({ title: "That's in the past", description: "Drop it on today or a later day.", variant: "destructive" });
            move.mutate({ id: p.id, at: t });
          }}
        />
      )}

      {/* Create post: choose from the Library. */}
      <Dialog open={picking !== null} onOpenChange={(v) => !v && setPicking(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Create post</DialogTitle>
            <DialogDescription>{picking ? `For ${fmtWhen(new Date(picking).getTime())}. ` : ""}Pick a clip, an episode or an image, or upload something new.</DialogDescription>
          </DialogHeader>
          <LibraryPicker
            initial={pickKind}
            initialFile={dropped}
            clips={clipList}
            episodes={episodes}
            used={usedClips}
            usedEpisodes={usedEpisodes}
            onClip={(c) => { const at = picking || undefined; setPicking(null); postClip(c, at); }}
            onEpisode={(r) => { const at = picking || undefined; setPicking(null); postEpisode(r, at); }}
            onPhoto={(ph) => { const at = picking || undefined; setPicking(null); setTargetAt(at); setTarget({ kind: "photo", id: 0, title: ph.title, storageKey: ph.storageKey, preview: ph.preview, caption: ph.caption }); }}
            onVideo={async (id) => {
              const at = picking || undefined;
              // Filed in the Library: read its title back, then post it like any episode.
              const list = (await (await apiRequest("GET", "/api/host/recordings")).json()) as RecordingRow[];
              void qc.invalidateQueries({ queryKey: ["/api/host/recordings"] });
              setPicking(null);
              setTargetAt(at);
              setTarget({ kind: "recording", id, title: list.find((r) => r.id === id)?.title || "New video" });
            }}
          />
        </DialogContent>
      </Dialog>

      {/* One post: where it went, and (while it's waiting) move or cancel. */}
      <PostDetail p={open} onClose={() => setOpen(null)} onMove={(p, t) => { move.mutate({ id: p.id, at: t }); setOpen(null); }} onCancel={(p) => cancel.mutate(p.id)} busy={move.isPending || cancel.isPending} />

      <ConfirmDelete
        open={!!removing}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`Delete "${removing?.title || "this post"}" from the queue?`}
        description={removing ? `It was going out ${fmtWhen(removing.at)}. It won't post, and the clip goes back to Ready to post.` : ""}
        url={`/api/host/posts/${removing?.id}`}
        onDeleted={() => { setRemoving(null); setOpen(null); void qc.invalidateQueries({ queryKey: ["/api/host/social/queue"] }); }}
      />

      <ConfirmDelete
        open={!!removingSaved}
        onOpenChange={(v) => !v && setRemovingSaved(null)}
        title={`Delete the saved post "${removingSaved?.title || "Untitled"}"?`}
        description={`Only this saved copy goes away. ${removingSaved?.kind === "recording" ? "The episode" : removingSaved?.kind === "photo" ? "The picture" : "The clip"} stays.`}
        url={`${SAVED_POSTS}/${removingSaved?.id}`}
        onDeleted={() => { setRemovingSaved(null); void qc.invalidateQueries({ queryKey: [SAVED_POSTS] }); }}
      />

      <QueueDialog open={queueOpen} onClose={() => setQueueOpen(false)} settings={queue.data?.settings ?? null} onSaved={refresh} onLocked={() => { setQueueOpen(false); onLocked(); }} goal={goal} setGoal={(g) => { setGoal(g); try { localStorage.setItem("mv_post_goal", String(g)); } catch { /* this visit */ } }} />

      <Dialog open={!!viewing} onOpenChange={(v) => !v && setViewing(null)}>
        <DialogContent className="max-w-md p-3">
          <DialogTitle className="line-clamp-2 pr-8 text-sm">{viewing?.title}</DialogTitle>
          {viewing && <video src={viewing.src} controls autoPlay playsInline className="max-h-[75vh] w-full rounded-lg bg-black object-contain" />}
        </DialogContent>
      </Dialog>
      <PostDialog target={target} at={targetAt} onClose={() => { setTarget(null); setTargetAt(undefined); }} />
      {upgrade.dialog}
    </section>
  );
}

function compact(n: number) {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K` : String(n);
}

function Tip({ text, children }: { text: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" className="max-w-[16rem] text-xs">{text}</TooltipContent>
    </Tooltip>
  );
}

function Card({ title, icon: I, note, children }: { title: string; icon: typeof Home; note?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><I className="h-4 w-4 text-[#053877] dark:text-[#8fb5e8]" /> {title}</h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </div>
  );
}

/**
 * What a post's little picture is: the photo, the clip in the shape posted, the episode's video, or the file a
 * go-to-market post (one we post for them) carries in media_key. Those had none and drew a black square (24 Nov 2026).
 */
function postThumb(p: { id: number; kind: string; refId: number; shape: string; mediaKey?: string }, clip?: { url: string; verticalUrl: string; squareUrl: string }): string {
  if (p.kind === "photo") return `/api/host/posts/${p.id}/media`;
  if (clip) return (p.shape === "square" ? clip.squareUrl : p.shape === "wide" ? clip.url : clip.verticalUrl) || clip.verticalUrl || clip.squareUrl || clip.url;
  if (p.kind === "recording") return `/api/host/recordings/${p.refId}/video`;
  if (p.kind === "gtm" && p.mediaKey && /^https:\/\//.test(p.mediaKey)) return p.mediaKey;
  return "";
}
/** A still picture (a photo post, or a go-to-market image) rather than a video. */
const isStill = (p: { kind: string; shape: string }) => p.kind === "photo" || (p.kind === "gtm" && p.shape === "image");

/** An episode's picture is square (its show's art), so the portrait sizes the video thumbnails use become squares. */
const EP_SQUARE: Record<string, string> = { "h-12 w-9": "h-12 w-12", "h-9 w-7": "h-9 w-9", "h-28 w-20": "h-28 w-28", "h-11 w-8": "h-11 w-11" };
/** The gold brand edge on a podcast episode post, as a left border (the week's card, the list's picture). */
const EP_EDGE = "border-l-[3px] border-l-[#F0A71F]";

/** The show's art over a navy tile with the podcast mark: a picture that won't load, or a show with no art, still reads as an episode, never a blank box. */
function EpisodeArt({ id, ep, className, edge = false }: { id: number; ep: EpisodeLook; className: string; edge?: boolean }) {
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-[#053877] text-white ${edge ? `${EP_EDGE} rounded-l-none rounded-r-md` : "rounded-md"} ${EP_SQUARE[className] ?? className}`} data-testid={`social-episode-art-${id}`}>
      <Podcast className="h-1/2 w-1/2" aria-hidden />
      {ep.art && <img src={ep.art} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
    </span>
  );
}

function Thumb({ p, className = "h-12 w-9", edge = false }: { p: Post; className?: string; edge?: boolean }) {
  if (p.ep) return <EpisodeArt id={p.id} ep={p.ep} className={className} edge={edge} />;
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-md bg-black ${p.wide ? "w-16" : ""} ${className}`}>
      {p.thumb && (isStill(p) ? <img src={p.thumb} alt="" className="h-full w-full object-cover" /> : <video src={`${p.thumb}#t=1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />)}
    </span>
  );
}

/** Where a post went: each platform, lit and linked when it's live, red when it failed. */
function Outcomes({ p }: { p: Post }) {
  const list = p.platforms.split(",").filter(Boolean) as SocialPlatform[];
  return (
    <span className="flex flex-wrap items-center gap-1">
      {list.map((pl) => {
        const r = p.results_.find((x) => x.platform === pl);
        const cls = "inline-flex h-6 w-6 items-center justify-center rounded-full border";
        const badge = "inline-flex h-6 w-6 items-center justify-center rounded-full text-white ring-1 ring-white/25";
        if (r?.ok && r.url) return <a key={pl} href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={`See it on ${platformLabel(pl)}`} style={{ background: platformBackground(pl) }} className={`${badge} transition-transform hover:scale-110`}><PlatformIcon platform={pl} className="h-3 w-3" /></a>;
        // Taken down there after it went out (7 Dec 2026): plain and muted, no link to a video that's gone.
        if (isOff(p, pl, r)) return <span key={pl} title={`${platformLabel(pl)}: off`} className={`${cls} border-border text-muted-foreground opacity-60`} data-testid={`social-outcome-off-${pl}`}><PlatformIcon platform={pl} className="h-3 w-3" /></span>;
        if (r?.removed) return <span key={pl} title={`${platformLabel(pl)}: removed`} className={`${cls} border-border text-muted-foreground opacity-60`}><PlatformIcon platform={pl} className="h-3 w-3" /></span>;
        if (r?.waiting) return <span key={pl} title={`${platformLabel(pl)}: ${holdLine(r)}`} className={`${cls} border-dashed border-muted-foreground/60 text-muted-foreground`} data-testid={`social-outcome-waiting-${pl}`}><PlatformIcon platform={pl} className="h-3 w-3" /></span>;
        if (r && !r.ok) return <span key={pl} title={`${platformLabel(pl)}: ${r.error || "didn't go out"}`} className={`${cls} border-red-400 text-red-600`}><PlatformIcon platform={pl} className="h-3 w-3" /></span>;
        return <span key={pl} title={r?.inbox ? `${platformLabel(pl)}: in your drafts, publish it from the app` : platformLabel(pl)} style={{ background: platformBackground(pl) }} className={`${badge} opacity-70`}><PlatformIcon platform={pl} className="h-3 w-3" /></span>;
      })}
    </span>
  );
}

function PostRow({ p, onOpen, onRemove, compactRow }: { p: Post; onOpen: () => void; onRemove?: () => void; compactRow?: boolean }) {
  const failed = p.status === "failed";
  return (
    <li className="group flex items-center gap-1">
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left hover:bg-muted/40" data-testid={`social-post-row-${p.id}`}>
        <Thumb p={p} edge />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{p.title || "Untitled"}</span>
          <span className={`block text-xs ${failed ? "text-destructive" : "text-muted-foreground"}`}>
            {p.ep && <><Podcast className="mr-1 inline h-3 w-3 text-[#8a5a00] dark:text-[#F0A71F]" aria-hidden />Episode · </>}{failed ? <><AlertTriangle className="mr-1 inline h-3 w-3" />{p.error || "Didn't go out"}</> : held(p) ? <span data-testid={`social-held-${p.id}`}><Clock className="mr-1 inline h-3 w-3" aria-hidden />{holdLine(held(p)!)}</span> : p.status === "scheduled" && p.at > Date.now() ? fmtWhen(p.at) : `Posted ${fmtWhen(p.at)}`}
          </span>
        </span>
        {!compactRow && <Outcomes p={p} />}
        {compactRow && <span className="flex gap-1">{(p.platforms.split(",").filter(Boolean) as SocialPlatform[]).map((pl) => p.off.includes(pl)
          ? <span key={pl} title={`${platformLabel(pl)}: off`} className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border text-muted-foreground opacity-60"><PlatformIcon platform={pl} className="h-3 w-3" /></span>
          : <span key={pl} title={platformLabel(pl)} style={{ background: platformBackground(pl) }} className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white ring-1 ring-white/25"><PlatformIcon platform={pl} className="h-3 w-3" /></span>)}</span>}
      </button>
      {onRemove && (
        <Tip text="Delete from the queue">
          <button type="button" onClick={onRemove} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-destructive dark:hover:bg-red-950" aria-label="Delete from the queue" data-testid={`social-remove-${p.id}`}><Trash2 className="h-4 w-4" /></button>
        </Tip>
      )}
    </li>
  );
}

/** One saved post: press it to finish it. known: we've read their clips and episodes, so "deleted" is really so. */
function SavedRow({ s, what, look, open, known, onOpen, onRemove }: { s: SavedPost; what: string; look: React.ReactNode; open?: () => void; known: boolean; onOpen: (go: () => void) => void; onRemove: () => void }) {
  const gone = !open && known;
  const when = new Date(s.updatedAt || s.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <li className="flex items-center gap-1">
      <button type="button" disabled={!open} onClick={() => open && onOpen(open)} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left enabled:hover:bg-muted/40" data-testid={`social-saved-row-${s.id}`}>
        {look}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{s.title.trim() || "Untitled"}</span>
          <span className={`block text-pretty text-xs ${s.unsure ? "font-medium text-foreground" : "text-muted-foreground"}`}>
            {gone ? `${what} deleted. You can delete this too.` : s.unsure ? <><AlertTriangle className="mr-1 inline h-3 w-3 text-[#b07800] dark:text-[#F0A71F]" aria-hidden />{SAVED_UNSURE}</> : `${what} · Saved ${when}`}
          </span>
        </span>
        <span className="hidden gap-1 sm:flex">{(s.platforms as SocialPlatform[]).map((pl) => <span key={pl} title={platformLabel(pl)} style={{ background: platformBackground(pl) }} className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white ring-1 ring-white/25"><PlatformIcon platform={pl} className="h-3 w-3" /></span>)}</span>
        {open && <span className="shrink-0 px-1 text-[13px] font-semibold text-[#053877] dark:text-[#8fb5e8]">Open</span>}
      </button>
      <Tip text="Delete this saved post">
        <button type="button" onClick={onRemove} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-destructive dark:hover:bg-red-950" aria-label="Delete this saved post" data-testid={`social-saved-remove-${s.id}`}><Trash2 className="h-4 w-4" /></button>
      </Tip>
    </li>
  );
}

/** The week: seven days, each with its posts and its open queue slots. Drag a waiting post to another day. */
type EpisodeLaunch = { id: number; showId: number; showTitle: string; number: number | null; title: string; at: number; cover: string };

function Calendar({ posts, launches = [], slots, onOpen, onSlot, onMove, onRemove }: { posts: Post[]; launches?: (EpisodeLaunch & { t: number })[]; slots: number[]; onOpen: (p: Post) => void; onSlot: (t: number) => void; onMove: (p: Post, t: number) => void; onRemove: (p: Post) => void }) {
  const [start, setStart] = useState(() => weekStart(Date.now()));
  const [dragging, setDragging] = useState<Post | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => start + i * DAY);
  const label = `${new Date(start).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${new Date(start + 6 * DAY).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  const movable = (p: Post) => p.status === "scheduled" && p.at > Date.now() && !!p.jobId;
  return (
    <div className="rounded-2xl border border-border bg-card p-3 shadow-sm" data-testid="social-calendar">
      <div className="mb-3 flex items-center gap-2">
        <button type="button" onClick={() => setStart(start - 7 * DAY)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border hover:bg-muted" aria-label="Last week"><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" onClick={() => setStart(weekStart(Date.now()))} className="h-8 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted">Today</button>
        <button type="button" onClick={() => setStart(start + 7 * DAY)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border hover:bg-muted" aria-label="Next week"><ChevronRight className="h-4 w-4" /></button>
        <span className="ml-1 text-sm font-semibold">{label}</span>
        <span className="ml-auto hidden text-xs text-muted-foreground sm:inline">Drag a scheduled post to another day. Click an open slot to fill it.</span>
      </div>
      <div className="grid grid-cols-[repeat(7,minmax(7.5rem,1fr))] gap-1.5 overflow-x-auto pb-1">
        {days.map((d) => {
          const today = sameDay(d, Date.now());
          const past = d + DAY <= Date.now();
          const items = posts.filter((p) => p.status !== "sending" && sameDay(p.at, d)).sort((a, b) => a.at - b.at);
          const open = slots.filter((t) => sameDay(t, d)).sort((a, b) => a - b);
          const eps = launches.filter((e) => sameDay(e.t, d));
          return (
            <div
              key={d}
              onDragOver={(e) => { if (dragging && !past) { e.preventDefault(); setOver(d); } }}
              onDragLeave={() => setOver((o) => (o === d ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                if (!dragging) return;
                const t = new Date(dragging.at);
                const nd = new Date(d);
                nd.setHours(t.getHours(), t.getMinutes(), 0, 0);
                if (!sameDay(nd.getTime(), dragging.at)) onMove(dragging, nd.getTime());
                setDragging(null);
              }}
              className={`flex min-h-[22rem] min-w-[7.5rem] flex-col gap-1.5 rounded-xl border p-1.5 transition-colors ${over === d ? "border-[#F0A71F] bg-[#F0A71F]/10" : today ? "border-[#053877]/40 bg-[#053877]/[0.03]" : "border-border"} ${past ? "opacity-70" : ""}`}
              data-testid={`social-day-${new Date(d).getDay()}`}
            >
              <p className={`px-1 text-xs font-semibold ${today ? "text-[#053877] dark:text-[#8fb5e8]" : "text-muted-foreground"}`}>
                {new Date(d).toLocaleDateString(undefined, { weekday: "short" })} <span className="tabular-nums">{new Date(d).getDate()}</span>
              </p>
              {[...items.map((p) => ({ t: p.at, p, e: null as (EpisodeLaunch & { t: number }) | null })), ...open.map((t) => ({ t, p: null as Post | null, e: null as (EpisodeLaunch & { t: number }) | null })), ...eps.map((e) => ({ t: e.t, p: null as Post | null, e }))].sort((a, b) => a.t - b.t).map(({ t, p, e }) =>
                e ? (
                  <a key={`e${e.id}`} href={`/host/dashboard/podcast?ep=${e.id}`} className="flex w-full items-center gap-1.5 rounded-lg border border-[#F0A71F]/70 bg-[#F0A71F]/10 p-1 text-left text-[11px] leading-tight hover:bg-[#F0A71F]/20" title={`${e.showTitle}: goes live ${fmtTime(e.t)}`} data-testid={`social-cal-episode-${e.id}`}>
                    {e.cover ? <img src={e.cover} alt="" className="h-7 w-7 shrink-0 rounded object-cover" loading="lazy" /> : <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#F0A71F]/25 text-[#8a5a00] dark:text-[#F0A71F]"><Mic className="h-3.5 w-3.5" /></span>}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 font-semibold tabular-nums"><Mic className="h-3 w-3 shrink-0 text-[#b07800] dark:text-[#F0A71F]" />{fmtTime(e.t)}</span>
                      <span className="block font-medium text-[#8a5a00] dark:text-[#F0A71F]">Episode goes live</span>
                      <span className="line-clamp-2">{e.number ? `#${e.number} ` : ""}{e.title || "Untitled"}</span>
                    </span>
                  </a>
                ) : p ? (
                  <div key={`p${p.id}`} className="group/item relative">
                  <button
                    type="button"
                    draggable={movable(p)}
                    onDragStart={() => setDragging(p)}
                    onDragEnd={() => { setDragging(null); setOver(null); }}
                    onClick={() => onOpen(p)}
                    className={`flex w-full items-center gap-1.5 rounded-lg border p-1 text-left text-[11px] leading-tight ${p.status === "failed" ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40" : p.status === "scheduled" && p.at > Date.now() ? "border-[#053877]/30 bg-[#053877]/[0.06]" : "border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/30"} ${p.ep ? `${EP_EDGE} rounded-l-none` : ""} ${movable(p) ? "cursor-grab active:cursor-grabbing" : ""}`}
                    data-testid={`social-cal-post-${p.id}`}
                  >
                    <Thumb p={p} className="h-9 w-7" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 font-semibold tabular-nums">{fmtTime(p.at)}{p.ep && <Podcast className="h-3 w-3 shrink-0 text-[#8a5a00] dark:text-[#F0A71F]" aria-label="Podcast episode" />}</span>
                      <span className="line-clamp-2">{p.title || "Untitled"}</span>
                    </span>
                    {/* A post that can move to another day shows its grip, always (Andrew, 18 Dec). */}
                    {movable(p) && <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground/60" aria-hidden data-testid={`social-cal-grip-${p.id}`} />}
                  </button>
                  {p.status === "scheduled" && p.at > Date.now() && (
                    <button type="button" onClick={() => onRemove(p)} className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-sm hover:text-destructive group-hover/item:flex" aria-label="Delete from the queue" title="Delete from the queue" data-testid={`social-cal-remove-${p.id}`}><X className="h-3 w-3" /></button>
                  )}
                  </div>
                ) : (
                  <button key={`s${t}`} type="button" onClick={() => onSlot(t)} className="flex w-full items-center gap-1 rounded-lg border border-dashed border-border px-1.5 py-1.5 text-[11px] text-muted-foreground hover:border-[#053877]/50 hover:text-foreground" data-testid="social-open-slot">
                    <Plus className="h-3 w-3" /> <span className="tabular-nums">{fmtTime(t)}</span> open
                  </button>
                ),
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Posted or Scheduled, under the title: on top of the video, Safari paints the video over it as you scroll. */
function UsedTag({ state }: { state?: "Scheduled" | "Posted" }) {
  if (!state) return null;
  return <span className={`mx-2 mt-2 inline-flex w-fit items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white ${state === "Scheduled" ? "bg-[#053877]" : "bg-emerald-500"}`}><Check className="h-2.5 w-2.5" /> {state}</span>;
}

function LibraryPicker({ initial = "clips", initialFile = null, clips, episodes, used, usedEpisodes, onClip, onEpisode, onPhoto, onVideo }: { initial?: PickKind; initialFile?: File | null; clips: ClipRow[]; episodes: RecordingRow[]; used: Map<number, "Scheduled" | "Posted">; usedEpisodes: Map<number, "Scheduled" | "Posted">; onClip: (c: ClipRow) => void; onEpisode: (r: RecordingRow) => void; onPhoto: (p: { storageKey: string; preview: string; title: string; caption?: string }) => void; onVideo: (id: number) => void }) {
  const [kind, setKind] = useState<PickKind>(initial);
  const { toast } = useToast();
  const qc = useQueryClient();
  const [pct, setPct] = useState<number | null>(null);
  const images = useQuery<SavedImage[]>({ queryKey: ["/api/host/social-images"], queryFn: async () => (await apiRequest("GET", "/api/host/social-images")).json() });
  const imageList = images.data ?? [];
  const [removing, setRemoving] = useState<SavedImage | null>(null);
  const photo = async (file: File) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return toast({ title: "A JPG, PNG or WebP, please", variant: "destructive" });
    if (file.size > 8 * 1024 ** 2) return toast({ title: "Keep it under 8MB", description: "Instagram and others turn larger pictures down.", variant: "destructive" });
    try {
      setPct(0);
      const storageKey = await uploadToStorage(file, setPct);
      const title = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
      // Kept in Images too, so it's there to post again. Never holds up this post.
      void apiRequest("POST", "/api/host/social-images", { storageKey, title }).then(() => qc.invalidateQueries({ queryKey: ["/api/host/social-images"] })).catch(() => {});
      onPhoto({ storageKey, preview: URL.createObjectURL(file), title });
    } catch (e) {
      toast({ title: "Couldn't upload that", description: (e as Error).message, variant: "destructive" });
    } finally {
      setPct(null);
    }
  };
  // A picture dropped on Social's box uploads here straight away (a video goes to the video box below).
  const droppedPhoto = useRef<File | null>(null);
  useEffect(() => {
    if (initialFile && initialFile.type.startsWith("image/") && droppedPhoto.current !== initialFile) { droppedPhoto.current = initialFile; void photo(initialFile); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);
  return (
    <div>
      <div className="mb-3 inline-flex rounded-full border border-border p-0.5 text-xs">
        {(["clips", "episodes", "images", "upload"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-full px-3 py-1 font-semibold ${kind === k ? "bg-[#053877] text-white" : "text-muted-foreground hover:text-foreground"}`} data-testid={`social-pick-tab-${k}`}>{k === "upload" ? "Upload new" : k === "clips" ? "Clips" : k === "images" ? "Images" : "Episodes"}{k !== "upload" && <span className="ml-1 opacity-70">{k === "clips" ? clips.length : k === "images" ? imageList.length : episodes.length}</span>}</button>
        ))}
      </div>
      {kind === "images" ? (
        imageList.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
            {imageList.map((m) => (
              <div key={m.id} className="group relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-border hover:border-[#053877]/50">
                <button type="button" onClick={() => onPhoto({ storageKey: m.storageKey, preview: m.url, title: m.title, caption: m.caption })} className="flex min-w-0 flex-col text-left" data-testid={`social-pick-image-${m.id}`}>
                  <span className="relative block aspect-square bg-muted"><img src={m.url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-contain" /></span>
                  <span className="line-clamp-2 px-2 pt-2 text-xs font-semibold leading-snug">{m.title}</span>
                </button>
                {/* The original file, full size. A plain link (not a script) so iPhone Safari offers to save it. */}
                <a href={`/api/host/social-images/${m.id}/download`} download className="mt-auto inline-flex items-center gap-1 self-start px-2 pb-2 pt-1 text-xs font-semibold text-[#053877] hover:underline" data-testid={`social-download-image-${m.id}`}><Download className="h-3.5 w-3.5" /> Download</a>
                <button type="button" onClick={() => setRemoving(m)} aria-label={`Remove ${m.title}`} className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white opacity-0 transition-opacity hover:bg-black/80 focus:opacity-100 group-hover:opacity-100" data-testid={`social-remove-image-${m.id}`}><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">{images.isLoading ? "Loading your images…" : "No images yet. A picture you upload to post is kept here, ready to post again."}</p>
      ) : kind === "upload" ? (
        // Something new to post: a picture for this post, or a video (kept in the Library, where Pōstify can clip it too).
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`flex min-h-[12rem] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border p-6 text-center transition-colors hover:border-[#053877]/50 ${pct !== null ? "pointer-events-none opacity-70" : ""}`} data-testid="social-upload-photo">
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && void photo(e.target.files[0])} />
            <IconTile icon={pct === null ? ImagePlus : Loader2} spin={pct !== null} />
            <span className="text-sm font-semibold">{pct === null ? "A picture" : `Uploading ${pct}%`}</span>
            <span className="text-xs text-muted-foreground">JPG, PNG or WebP. Posts to everything but YouTube.</span>
          </label>
          <div className="min-h-[12rem]" data-testid="social-upload-video">
            <UploadRecording tall title="A video" note="Drop it here or click. It's saved to your Library too, so Pōstify can clip it." onDone={onVideo} initialFile={initialFile && !initialFile.type.startsWith("image/") ? initialFile : null} />
          </div>
        </div>
      ) : kind === "clips" ? (
        clips.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
            {clips.map((c) => (
              <button key={c.id} type="button" onClick={() => onClip(c)} className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border text-left hover:border-[#053877]/50" data-testid={`social-pick-clip-${c.id}`}>
                <span className="relative block aspect-[4/5] bg-black">
                  {cardPoster(c) ? <img src={cardPoster(c)} alt="" className="h-full w-full object-cover" /> : <video src={`${c.verticalUrl || c.squareUrl || c.url}#t=1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />}
                </span>
                <UsedTag state={used.get(c.id)} />
                <span className="line-clamp-2 p-2 text-xs font-semibold leading-snug">{c.title}</span>
              </button>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">No clips yet. Pōstify an episode to make some.</p>
      ) : (
        <>
        {episodes.length > 0 && <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {episodes.map((r) => (
            <button key={r.id} type="button" onClick={() => onEpisode(r)} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border text-left hover:border-[#053877]/50" data-testid={`social-pick-episode-${r.id}`}>
              <span className="relative block aspect-video bg-black"><video src={`/api/host/recordings/${r.id}/video#t=8`} preload="metadata" muted playsInline className="h-full w-full object-cover" /></span>
              <UsedTag state={usedEpisodes.get(r.id)} />
              <span className="line-clamp-2 p-2 text-xs font-semibold leading-snug">{r.title || "Session"}</span>
            </button>
          ))}
        </div>}
        <h3 className="mb-2 mt-5 text-sm font-bold">From your podcast</h3>
        <PodcastEpisodeGrid testid="social-pick-podcast" onPick={(rec) => onEpisode(rec)} />
        </>
      )}
      <ConfirmDelete
        open={!!removing}
        onOpenChange={(v) => !v && setRemoving(null)}
        title={`Remove "${removing?.title || "this image"}" from Images?`}
        description="Any post you made with it keeps it."
        url={removing ? `/api/host/social-images/${removing.id}` : ""}
        onDeleted={() => void qc.invalidateQueries({ queryKey: ["/api/host/social-images"] })}
      />
    </div>
  );
}

/** An app's refusal in plain words; the ones we know, said simply. */
function plainError(pl: string, raw: string): string {
  if (pl === "instagram" && /not ready for publishing|container status/i.test(raw)) return "Instagram couldn't finish processing it. It takes videos up to 15 minutes, so post one of the clips there instead.";
  if (/rate.?limit|too many/i.test(raw)) return `${platformLabel(pl as SocialPlatform)} asked us to slow down. Try again in an hour.`;
  const first = (raw || "It was refused.").split(/(?<=\.)\s/)[0];
  return first.length > 160 ? `${first.slice(0, 157)}…` : first;
}

function PostDetail({ p, onClose, onMove, onCancel, busy }: { p: Post | null; onClose: () => void; onMove: (p: Post, t: number) => void; onCancel: (p: Post) => void; busy: boolean }) {
  const [when, setWhen] = useState("");
  const waiting = !!p && p.status === "scheduled" && p.at > Date.now();
  return (
    <Dialog open={!!p} onOpenChange={(v) => { if (!v) { onClose(); setWhen(""); } }}>
      <DialogContent className="sm:max-w-md [&>*]:min-w-0">
        {p && (
          <>
            <DialogHeader className="min-w-0">
              <DialogTitle className="break-words pr-6">{p.title || "Untitled"}</DialogTitle>
              <DialogDescription>{waiting ? `Goes out ${fmtWhen(p.at)}` : p.status === "failed" ? "Didn't go out" : `Posted ${fmtWhen(p.at)}`}</DialogDescription>
            </DialogHeader>
            <div className="flex gap-3">
              <Thumb p={p} className="h-28 w-20" />
              <div className="min-w-0 flex-1 space-y-2 text-sm">
                {p.ep && <p className="flex items-center gap-1.5 text-xs font-semibold text-[#8a5a00] dark:text-[#F0A71F]" data-testid="social-detail-episode"><Podcast className="h-3.5 w-3.5 shrink-0" aria-hidden />Podcast episode{p.ep.show ? ` · ${p.ep.show}` : ""}</p>}
                {p.description && <p className="line-clamp-4 text-muted-foreground">{p.description}</p>}
                <div className="space-y-1">
                  {(p.platforms.split(",").filter(Boolean) as SocialPlatform[]).map((pl) => {
                    const r = p.results_.find((x) => x.platform === pl);
                    return (
                      <div key={pl} className="text-xs">
                        <p className="flex items-center gap-2">
                          <PlatformIcon platform={pl} className="h-3.5 w-3.5" /> {platformLabel(pl)}
                          {isOff(p, pl, r) ? <span className="ml-auto text-muted-foreground">Off</span>
                            : r?.removed ? <span className="ml-auto text-muted-foreground">Removed</span>
                            : r?.ok && r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline dark:text-emerald-400">Live <ExternalLink className="h-3 w-3" /></a>
                            : r?.waiting ? <span className="ml-auto font-semibold text-muted-foreground">Waiting</span>
                            : r && !r.ok ? <span className="ml-auto font-semibold text-destructive">Didn't post</span>
                            : r?.inbox ? <span className="ml-auto text-amber-600">In drafts</span>
                            : <span className="ml-auto text-muted-foreground">{waiting ? "Waiting" : "Checking…"}</span>}
                        </p>
                        {r?.waiting && <p className="mt-0.5 break-words pl-5 text-muted-foreground" data-testid="social-detail-held">{holdLine(r)}</p>}
                        {r && !r.ok && !r.waiting && !r.removed && !isOff(p, pl, r) && <p className="mt-0.5 break-words pl-5 text-destructive/90">{plainError(pl, r.error)}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            {waiting && (
              p.jobId ? (
                <div className="space-y-2 rounded-xl border border-border p-3">
                  <p className="text-xs font-semibold">Move it</p>
                  <div className="flex gap-2">
                    <Input type="datetime-local" value={when || local(p.at)} onChange={(e) => setWhen(e.target.value)} className="h-9" data-testid="social-move-when" />
                    <Button size="sm" disabled={busy || !scheduleOk(when)} onClick={() => scheduleOk(when) && onMove(p, new Date(when).getTime())} className="h-9" data-testid="social-move-save">Move</Button>
                  </div>
                  {when && !scheduleOk(when) && <p className="text-xs font-medium text-[#b42318] dark:text-[#ff8a7a]" data-testid="social-move-past">Pick a time that's still ahead.</p>}
                </div>
              ) : <p className="text-xs text-muted-foreground">Scheduled before the calendar could move posts: cancel and post again to change it.</p>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              {waiting ? (
                <Button variant="ghost" className="gap-1.5 text-destructive hover:text-destructive" disabled={busy} onClick={() => onCancel(p)} data-testid="social-cancel"><Trash2 className="h-4 w-4" /> Delete from queue</Button>
              ) : <span />}
              <Button variant="outline" onClick={onClose}><X className="h-4 w-4" /> Close</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The queue's times: which days, and what times of day, posts go out. */
function QueueDialog({ open, onClose, settings, onSaved, onLocked, goal, setGoal }: { open: boolean; onClose: () => void; settings: Queue["settings"]; onSaved: () => void; onLocked: () => void; goal: number; setGoal: (g: number) => void }) {
  const { toast } = useToast();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const pad = (n: number) => String(n).padStart(2, "0");
  const [days, setDays] = useState<number[]>([]);
  const [times, setTimes] = useState<string[]>([]);
  const [seeded, setSeeded] = useState(false);
  if (open && !seeded) {
    setDays(settings?.days_of_week ?? [0, 1, 2, 3, 4]);
    setTimes((settings?.slots ?? [{ hour: 9, minute: 0 }, { hour: 12, minute: 0 }, { hour: 17, minute: 0 }]).map((s) => `${pad(s.hour)}:${pad(s.minute)}`));
    setSeeded(true);
  }
  if (!open && seeded) setSeeded(false);
  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/host/social/queue", { days, timezone: tz, slots: times.filter(Boolean).map((t) => ({ hour: Number(t.split(":")[0]), minute: Number(t.split(":")[1]) })) })).json(),
    onSuccess: () => { onSaved(); onClose(); toast({ title: "Queue times saved" }); },
    onError: (e: Error) => (isSocialLocked402(e) ? onLocked() : toast({ title: "Couldn't save that", description: e.message, variant: "destructive" })),
  });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Your posting plan</DialogTitle>
          <DialogDescription>When your queue posts. Add to queue puts each post in the next open time.{settings?.timezone && settings.timezone !== tz ? ` Saving sets the time zone to ${tz}.` : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <p className="mb-1.5 text-sm font-medium">Your goal</p>
            <div className="flex flex-wrap gap-1.5">
              {[3, 5, 7, 14].map((g) => (
                <button key={g} type="button" onClick={() => setGoal(g)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${goal === g ? "border-[#053877] bg-[#053877] text-white" : "border-border hover:border-[#053877]/40"}`} data-testid={`queue-goal-${g}`}>{g} a week</button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Fill my week queues clips until you reach it.</p>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium">Days</p>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((d, i) => (
                <button key={d} type="button" onClick={() => setDays((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort()))} className={`rounded-full border px-3 py-1 text-xs font-semibold ${days.includes(i) ? "border-[#053877] bg-[#053877] text-white" : "border-border hover:border-[#053877]/40"}`} data-testid={`queue-day-${i}`}>{d}</button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium">Times <span className="font-normal text-muted-foreground">({tz})</span></p>
            <div className="space-y-1.5">
              {times.map((t, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input type="time" value={t} onChange={(e) => setTimes((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))} className="h-9 w-36" data-testid={`queue-time-${i}`} />
                  <button type="button" onClick={() => setTimes((cur) => cur.filter((_, j) => j !== i))} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Remove this time"><X className="h-4 w-4" /></button>
                </div>
              ))}
              {times.length < 12 && <button type="button" onClick={() => setTimes((cur) => [...cur, "12:00"])} className="inline-flex items-center gap-1 text-xs font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]"><Plus className="h-3 w-3" /> Add a time</button>}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !days.length || !times.filter(Boolean).length} data-testid="queue-save">{save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Analytics = {
  days: number; connected: boolean; start?: string; end?: string;
  views?: { total_impressions?: number; per_platform?: Record<string, number>; per_day?: Record<string, number>; error?: string };
  engagement?: { metrics?: Record<string, number>; per_platform?: Record<string, Record<string, number>>; per_day?: Record<string, Record<string, number>>; error?: string };
  posts?: { id: number; kind: string; refId: number; shape: string; title: string; at: string; platforms: string; results: string; metrics: string; metricsAt: string }[];
};

/** Latest of a day-keyed series and its change since the first day. Upload-Post's daily numbers are running totals, so they're read, not added up. */
function trend(series?: Record<string, number>) {
  const days = Object.keys(series ?? {}).sort();
  if (!days.length) return null;
  const first = series![days[0]] ?? 0, last = series![days[days.length - 1]] ?? 0;
  return { last, change: last - first, pct: first > 0 ? ((last - first) / first) * 100 : null };
}

/** One tab of Analytics' range and chart switches: plain text, a solid underline on the chosen one. */
const tabCls = (on: boolean) => `-mb-px border-b-2 pb-2 text-[13px] font-semibold transition-colors ${on ? "border-[#053877] text-foreground dark:border-[#8ab4f8]" : "border-transparent text-muted-foreground hover:text-foreground"}`;

/**
 * Analytics: how the accounts are growing and which posts carried it, the way
 * Later and Buffer lead: headline numbers with their change, one chart, where
 * the reach comes from, the posts ranked, and plain-English tips once there's
 * enough to go on.
 */
function Analytics({ clips, episodeLook, onOpen }: { clips: ClipRow[]; episodeLook: (recordingId: number) => EpisodeLook; onOpen: (id: number) => void }) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [metric, setMetric] = useState<"reach" | "followers" | "likes">("reach");
  const q = useQuery<Analytics>({ queryKey: ["/api/host/social/analytics", days], queryFn: async () => (await apiRequest("GET", `/api/host/social/analytics?days=${days}`)).json() });
  const a = q.data;
  const pd = a?.engagement?.per_day ?? {};
  const series = metric === "reach" ? a?.views?.per_day : pd[metric];
  const chart = Object.keys(series ?? {}).sort().map((d) => ({ d, v: series![d] }));
  const reach = trend(a?.views?.per_day);
  const followers = trend(pd.followers);
  const engagementDay: Record<string, number> = {};
  for (const k of ["likes", "comments", "shares"]) for (const [d, v] of Object.entries(pd[k] ?? {})) engagementDay[d] = (engagementDay[d] ?? 0) + (v ?? 0);
  const engagement = trend(engagementDay);
  const share = Object.entries(a?.views?.per_platform ?? {}).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
  const shareTotal = share.reduce((n, [, v]) => n + v, 0);

  const posts = (a?.posts ?? []).map((p) => {
    let m: PostMetrics = {};
    try { m = p.metrics ? JSON.parse(p.metrics) : {}; } catch { m = {}; }
    const sum = (k: "views" | "likes" | "comments" | "shares") => Object.values(m).reduce((n, v) => n + (v[k] ?? 0), 0);
    const clip = p.kind === "clip" ? clips.find((c) => c.id === p.refId) : undefined;
    return { ...p, m, views: sum("views"), likes: sum("likes"), comments: sum("comments"), shares: sum("shares"), measured: Object.keys(m).length > 0, len: clip ? clip.endSec - clip.startSec : 0, thumb: postThumb({ ...p, shape: clip ? "vertical" : p.shape }, clip) };
  }).sort((x, y) => y.views - x.views || y.likes - x.likes);
  const measured = posts.filter((p) => p.measured);

  // Tips, from their own posts once there are a few with numbers.
  const tips: string[] = [];
  if (measured.length >= 3) {
    const byPlatform: Record<string, number[]> = {};
    for (const p of measured) for (const [pl, v] of Object.entries(p.m)) (byPlatform[pl] ??= []).push(v.views ?? 0);
    const avg = (xs: number[]) => xs.reduce((a2, b) => a2 + b, 0) / Math.max(1, xs.length);
    const best = Object.entries(byPlatform).map(([pl, xs]) => [pl, avg(xs)] as const).sort((x, y) => y[1] - x[1]);
    if (best.length > 1 && best[0][1] > 0) tips.push(`${platformLabel(best[0][0] as SocialPlatform)} is where your posts get seen most: about ${compact(Math.round(best[0][1]))} views each.`);
    const byDay: Record<number, number[]> = {};
    for (const p of measured) (byDay[new Date(p.at).getDay()] ??= []).push(p.views);
    const bestDay = Object.entries(byDay).filter(([, xs]) => xs.length >= 2).map(([d, xs]) => [Number(d), avg(xs)] as const).sort((x, y) => y[1] - x[1])[0];
    if (bestDay) tips.push(`Your ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][bestDay[0]]} posts do best. Put your strongest clip there.`);
    const short = measured.filter((p) => p.len > 0 && p.len < 45), long = measured.filter((p) => p.len >= 45);
    if (short.length >= 2 && long.length >= 2) {
      const s2 = avg(short.map((p) => p.views)), l2 = avg(long.map((p) => p.views));
      if (s2 > l2 * 1.2) tips.push(`Clips under 45 seconds get ${Math.round((s2 / Math.max(1, l2) - 1) * 100)}% more views than longer ones.`);
      else if (l2 > s2 * 1.2) tips.push(`Your longer clips (45 seconds and up) get ${Math.round((l2 / Math.max(1, s2) - 1) * 100)}% more views: your audience stays for the story.`);
    }
  }

  if (q.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (!a?.connected) return <p className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">Connect your accounts and your numbers show here.</p>;

  const kpi = (label: string, I: typeof Home, t: ReturnType<typeof trend>, hint: string) => (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><I className="h-3.5 w-3.5" /> {label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{t ? compact(t.last) : "—"}</p>
      {t && t.change !== 0 ? (
        <p className={`mt-0.5 flex items-center gap-1 text-xs font-semibold ${t.change > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600"}`}>
          {t.change > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {t.change > 0 ? "+" : ""}{label === "Followers" ? compact(t.change) : t.pct !== null ? `${Math.round(t.pct)}%` : compact(t.change)} <span className="font-normal text-muted-foreground">in {days} days</span>
        </p>
      ) : <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <div className="flex flex-col gap-4" data-testid="social-analytics">
      {/* Plain text tabs with a solid navy underline, no pills or tints (Andrew, 29 Nov, picked A). */}
      <div className="flex items-center gap-5 border-b border-border" role="tablist" aria-label="Range">
        {([7, 30, 90] as const).map((d) => (
          <button key={d} type="button" role="tab" aria-selected={days === d} onClick={() => setDays(d)} className={tabCls(days === d)} data-testid={`analytics-days-${d}`}>{d} days</button>
        ))}
        {q.isFetching && <Loader2 className="ml-1 h-3.5 w-3.5 animate-spin text-muted-foreground" />}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {kpi("Reach & views", Eye, reach, "People who saw your posts")}
        {kpi("Followers", Users, followers, "Across your accounts")}
        {kpi("Engagement", Heart, engagement, "Likes, comments and shares")}
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"><Send className="h-3.5 w-3.5" /> Posts</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{posts.length}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Sent from here in {days} days</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-5 border-b border-border" role="tablist" aria-label="Chart">
            {([["reach", "Reach & views"], ["followers", "Followers"], ["likes", "Likes"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={metric === k} onClick={() => setMetric(k)} className={tabCls(metric === k)} data-testid={`analytics-metric-${k}`}>{l}</button>
            ))}
          </div>
          {chart.length > 1 ? (
            <div className="h-56 text-[#053877] dark:text-[#8ab4f8]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-border" />
                  <XAxis dataKey="d" tickFormatter={(d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis tickFormatter={(v: number) => compact(v)} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={40} domain={["auto", "auto"]} />
                  <ChartTip formatter={(v: number) => v.toLocaleString()} labelFormatter={(d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} />
                  <Area type="monotone" dataKey="v" stroke="currentColor" strokeWidth={2} fill="none" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="py-10 text-center text-sm text-muted-foreground">A chart appears after a couple of days of numbers.</p>}
        </div>

        <div className="flex flex-col gap-4">
          <Card title="Where your reach comes from" icon={Repeat2}>
            {share.length ? (
              <div className="space-y-2.5">
                {share.map(([pl, v]) => (
                  <div key={pl}>
                    <div className="mb-1 flex items-center justify-between text-xs"><span className="flex items-center gap-1.5 font-medium"><PlatformIcon platform={pl as SocialPlatform} className="h-3.5 w-3.5" /> {platformLabel(pl as SocialPlatform)}</span><span className="tabular-nums text-muted-foreground">{Math.round((v / shareTotal) * 100)}%</span></div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[#053877]" style={{ width: `${(v / shareTotal) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-muted-foreground">Nothing yet for this range.</p>}
          </Card>
          <Card title="Tips" icon={Lightbulb}>
            {tips.length ? <ul className="list-disc space-y-1.5 pl-4 text-sm">{tips.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="text-sm text-muted-foreground">Tips appear once a few of your posts from here have numbers: which platform, day and clip length work best for you.</p>}
          </Card>
        </div>
      </div>

      <Card title="Your posts" icon={TrendingUp} note={posts.length ? "Best first" : undefined}>
        {posts.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-2 font-medium">Post</th><th className="pb-2 text-right font-medium"><Eye className="ml-auto h-3.5 w-3.5" aria-label="Views" /></th><th className="pb-2 text-right font-medium"><Heart className="ml-auto h-3.5 w-3.5" aria-label="Likes" /></th><th className="pb-2 text-right font-medium"><MessageCircle className="ml-auto h-3.5 w-3.5" aria-label="Comments" /></th><th className="pb-2 text-right font-medium"><Repeat2 className="ml-auto h-3.5 w-3.5" aria-label="Shares" /></th></tr></thead>
              <tbody className="divide-y divide-border">
                {posts.map((p) => (
                  <tr key={p.id} onClick={() => onOpen(p.id)} className="cursor-pointer hover:bg-muted/40" data-testid={`analytics-post-${p.id}`}>
                    <td className="py-2 pr-3">
                      <span className="flex items-center gap-3">
                        {p.kind === "recording" ? <EpisodeArt id={p.id} ep={episodeLook(p.refId)} className="h-11 w-8" /> : <span className="block h-11 w-8 shrink-0 overflow-hidden rounded bg-black">{p.thumb && (isStill(p) ? <img src={p.thumb} alt="" className="h-full w-full object-cover" /> : <video src={`${p.thumb}#t=1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />)}</span>}
                        <span className="min-w-0">
                          <span className="block max-w-[22rem] truncate font-medium">{p.title || "Untitled"}</span>
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">{fmtWhen(Date.parse(p.at))} {(p.platforms.split(",").filter(Boolean) as SocialPlatform[]).map((pl) => <PlatformIcon key={pl} platform={pl} className="h-3 w-3" />)}</span>
                        </span>
                      </span>
                    </td>
                    {p.measured ? (["views", "likes", "comments", "shares"] as const).map((k) => <td key={k} className="py-2 text-right tabular-nums">{compact(p[k])}</td>) : <td colSpan={4} className="py-2 text-right text-xs text-muted-foreground">Numbers come in a few hours after it's out</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-muted-foreground">Nothing posted from here in the last {days} days.</p>}
      </Card>
    </div>
  );
}
