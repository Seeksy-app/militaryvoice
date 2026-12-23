import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { platformLabel } from "@/components/SocialIcons";
import { BrandMark, type Brand } from "@/components/BrandMark";
import type { SocialPlatform } from "@shared/schema";
import { uploadToStorage } from "@/lib/upload";
import { videoFrame } from "@/lib/videoFrame";
import { isSocialLocked402, socialLocked, SOCIAL_UPGRADE_NOTE, type SocialTrial } from "@/components/SocialTrial";
import { UpgradeDialog } from "@/components/PostStudio";
import { postableTitle } from "@shared/episodeTitle";
import { scheduleOk } from "@shared/libraryPublish";
import { SAVED_UNSURE, type SavedPost, type SavedPostForm } from "@shared/savedPost";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { SAVED_POSTS, coverLink, useSavedPosts } from "@/lib/savedPosts";
import { AlertCircle, AlertTriangle, Bookmark, CalendarClock, Loader2, Send, Sparkles } from "lucide-react";

interface YouTubeSettings { privacyStatus: "public" | "unlisted" | "private"; tags: string; madeForKids: boolean; notifySubscribers: boolean }
const blankYt: YouTubeSettings = { privacyStatus: "public", tags: "", madeForKids: false, notifySubscribers: true };

const link = "font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]";

/** YouTube's own extras, folded into one line until they press Change. The title, description and thumbnail are the shared ones. */
function YouTubeExtras({ yt, onChange }: { yt: YouTubeSettings; onChange: (y: YouTubeSettings) => void }) {
  const [open, setOpen] = useState(false);
  const summary = [
    yt.privacyStatus[0].toUpperCase() + yt.privacyStatus.slice(1),
    yt.notifySubscribers ? "Notifies subscribers" : "No notification",
    ...(yt.madeForKids ? ["Made for kids"] : []),
  ].join(" · ");
  return (
    <div className="rounded-xl border border-border px-3 py-2.5" data-testid="youtube-fields">
      <div className="flex items-center gap-2.5 text-[13px]">
        <BrandMark brand="youtube" className="h-4 w-4" />
        <p className="min-w-0 flex-1"><span className="font-semibold text-foreground">YouTube</span> <span className="text-muted-foreground">· {summary}</span></p>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`shrink-0 text-[13px] ${link}`} data-testid="yt-change">{open ? "Done" : "Change"}</button>
      </div>
      {open && (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          <div>
            <p className="mb-1 text-xs font-semibold text-muted-foreground" id="yt-privacy">Visibility</p>
            <div role="radiogroup" aria-labelledby="yt-privacy" className="grid grid-cols-3 gap-1 rounded-lg bg-muted/70 p-1">
              {(["public", "unlisted", "private"] as const).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={yt.privacyStatus === v} onClick={() => onChange({ ...yt, privacyStatus: v })} className={`rounded-md px-2 py-1.5 text-[13px] font-semibold capitalize transition-colors ${yt.privacyStatus === v ? "bg-[#053877] text-white shadow-sm dark:bg-white dark:text-[#04102b]" : "text-muted-foreground hover:text-foreground"}`} data-testid={`yt-privacy-${v}`}>{v}</button>
              ))}
            </div>
          </div>
          <div>
            <Label htmlFor="yt-tags" className="text-xs">Tags</Label>
            <Input id="yt-tags" className="mt-1" value={yt.tags} onChange={(e) => onChange({ ...yt, tags: e.target.value })} placeholder="Comma-separated" data-testid="yt-tags" />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
            <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={yt.notifySubscribers} onCheckedChange={(v) => onChange({ ...yt, notifySubscribers: v === true })} /> Notify subscribers</label>
            <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={yt.madeForKids} onCheckedChange={(v) => onChange({ ...yt, madeForKids: v === true })} /> Made for kids</label>
          </div>
        </div>
      )}
    </div>
  );
}

/** The post's cover: what's being made, picked or uploaded. key is what's sent; preview is what they see. */
type Thumb = { /** The video and shape it was made for. */ for?: string; state: "busy" | "ready" | "failed"; own: boolean; /** The podcast cover, not a frame. */ cover: boolean; key: string; preview: string; frameKey: string; titled: string; note: string };
const blankThumb: Thumb = { state: "busy", own: false, cover: false, key: "", preview: "", frameKey: "", titled: "", note: "" };
// Where a cover set with the post shows (Upload-Post: thumbnail_url, cover_url for a Reel, TikTok's custom-cover capability).
const THUMB_PLATFORMS: SocialPlatform[] = ["youtube", "linkedin", "facebook", "x", "instagram"];
/** Where the picture shows, among the accounts this post goes to: "YouTube and LinkedIn, and as the Reel cover on Instagram". */
function thumbWhere(picked: SocialPlatform[]): string {
  const on = THUMB_PLATFORMS.filter((p) => p !== "instagram" && picked.includes(p)).map(platformLabel);
  const list = on.length > 1 ? `${on.slice(0, -1).join(", ")} and ${on[on.length - 1]}` : on.join("");
  if (!picked.includes("instagram")) return `It shows on ${list}.`;
  return list ? `It shows on ${list}, and as the Reel cover on Instagram.` : "It's the Reel cover on Instagram.";
}
/**
 * Pictures looked at in this visit, by video and shape: close the window by accident and the pick is still there
 * (PM, 23 Dec). Dropped once the post is sent.
 */
type KeptPick = { thumb: Thumb; seen: Thumb[]; step: number; frame: Pick<Thumb, "key" | "preview" | "frameKey" | "titled"> | null; hasCover: boolean | null; /** The clip's own picture at the time. */ poster: string };
const picks = new Map<string, KeptPick>();
const THUMB_DETAIL = "Instagram uses it as the Reel cover. TikTok uses it only where the account allows custom covers. Threads shows the video's first frame.";

/**
 * One row: the cover on the left, Another frame · Upload your own on the right (UI/UX, 23 Nov). A whole episode opens
 * on black and LinkedIn shows the first frame, so every video post carries a cover: a still from a good moment under
 * our title band (a clip: its titled opening frame), or their own picture. A whole episode whose show has cover art
 * starts on the podcast cover, the way an audio episode's video looks (Andrew, 23 Nov), with Use a frame beside it.
 */
function ThumbnailRow({ thumb, seen, shape, where, onAnother, onUseFrame, onCover, onUpload, onPick, onBroken }: { thumb: Thumb; /** Every picture tried in this visit, to go back to. */ seen: Thumb[]; /** A clip's shape; an episode is 16:9. */ shape?: "vertical" | "square" | "wide"; where: string; onAnother: () => void; onUseFrame: () => void; /** Only when their show has cover art. */ onCover?: () => void; onUpload: (f: File) => void; onPick: (t: Thumb) => void; onBroken: () => void }) {
  const [big, setBig] = useState(false);
  const box = shape === "vertical" ? "aspect-[9/16] h-[54px] sm:h-[63px]" : shape === "square" ? "aspect-square h-[54px] sm:h-[63px]" : "h-[54px] w-[96px] sm:h-[63px] sm:w-[112px]";
  // As big as the window allows, at the shape that posts.
  const large = shape === "vertical" ? "aspect-[9/16] h-[min(56vh,34rem)]" : shape === "square" ? "aspect-square w-[min(100%,56vh)]" : "aspect-video w-full";
  const small = shape === "vertical" ? "aspect-[9/16] h-16" : shape === "square" ? "aspect-square h-14" : "aspect-video h-12";
  const failed = thumb.state === "failed" && !thumb.own;
  const upload = (testid: string) => (
    <label className={`cursor-pointer ${link}`} data-testid={testid}>
      <input type="file" accept="image/jpeg,image/png" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onUpload(f); }} />
      Upload your own
    </label>
  );
  return (
    <div className="mt-3.5" data-testid="post-thumbnail">
      <p className="mb-1.5 text-[13px] font-semibold">Thumbnail</p>
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => setBig(true)} aria-label="See the thumbnail large" className={`${box} shrink-0 cursor-zoom-in overflow-hidden rounded-sm border border-black/10 hover:border-[#053877] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0A71F] dark:border-white/10`} aria-live="polite" data-testid="thumb-open">
          {thumb.state === "busy" ? (
            <span className="block h-full w-full animate-pulse bg-muted" aria-busy="true" aria-label="Making the thumbnail" />
          ) : failed || !thumb.preview ? (
            <span className="flex h-full w-full items-center justify-center bg-muted/60 text-[11px] font-medium text-muted-foreground">No frame</span>
          ) : (
            <img src={thumb.preview} alt="Thumbnail preview" className="h-full w-full object-cover" onError={onBroken} data-testid="post-thumbnail-img" />
          )}
        </button>
        {/* w-0: the note mustn't widen the dialog on a phone (its text would set the min width). */}
        <div className="w-0 min-w-0 flex-1">
          <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] leading-snug">
            {!failed && (
              <>
                <button type="button" onClick={() => setBig(true)} className={link} data-testid="thumb-see">See it large</button>
                <button type="button" onClick={thumb.own || thumb.cover ? onUseFrame : onAnother} className={link} data-testid={thumb.own || thumb.cover ? "thumb-use-frame" : "thumb-another"}>{thumb.own || thumb.cover ? "Use a frame" : "Another frame"}</button>
              </>
            )}
            {onCover && !thumb.cover && (
              <button type="button" onClick={onCover} className={link} data-testid="thumb-cover">Podcast cover</button>
            )}
            {upload("thumb-upload")}
          </p>
          {thumb.note ? (
            <p className="mt-0.5 text-xs font-medium text-destructive" role="alert">{thumb.note}</p>
          ) : failed ? null : (
            <p className="mt-0.5 text-pretty text-xs leading-snug text-muted-foreground" title={THUMB_DETAIL} data-testid="thumb-where">This picture goes out with your post. {where}</p>
          )}
        </div>
      </div>
      <Dialog open={big} onOpenChange={setBig}>
        <DialogContent className="max-h-[94vh] max-w-2xl gap-3 overflow-y-auto" data-testid="thumb-large">
          <DialogHeader>
            <DialogTitle>Your thumbnail</DialogTitle>
            <DialogDescription>This picture goes out with your post.</DialogDescription>
          </DialogHeader>
          <div className={`${large} mx-auto overflow-hidden rounded-sm bg-muted`} aria-live="polite">
            {thumb.state === "busy" ? (
              <div className="flex h-full w-full animate-pulse items-center justify-center text-sm text-muted-foreground" aria-busy="true">Getting the picture…</div>
            ) : failed || !thumb.preview ? (
              <div className="flex h-full w-full items-center justify-center text-sm text-muted-foreground">No picture yet</div>
            ) : (
              <img src={thumb.preview} alt="The thumbnail, as it will post" className="h-full w-full object-cover" onError={onBroken} data-testid="thumb-large-img" />
            )}
          </div>
          {thumb.note && <p className="text-xs font-medium text-destructive" role="alert">{thumb.note}</p>}
          {seen.length > 1 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Pictures you've looked at. Press one to use it.</p>
              <div className="flex gap-2 overflow-x-auto p-0.5" data-testid="thumb-seen">
                {seen.map((t, i) => {
                  const on = thumb.state === "ready" && t.key === thumb.key;
                  return (
                    <button key={t.key} type="button" aria-pressed={on} aria-label={`Picture ${i + 1}`} onClick={() => onPick(t)} className={`${small} shrink-0 overflow-hidden rounded-sm border-2 ${on ? "border-[#F0A71F]" : "border-transparent hover:border-[#053877]/40"}`} data-testid={`thumb-seen-${i}`}>
                      <img src={t.preview} alt="" className="h-full w-full object-cover" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" onClick={onAnother} className="h-9 rounded-sm border border-border px-3 text-sm font-semibold hover:bg-muted" data-testid="thumb-large-another">Another frame</button>
            {onCover && !thumb.cover && <button type="button" onClick={onCover} className={`text-sm ${link}`} data-testid="thumb-large-cover">Podcast cover</button>}
            <span className="text-sm">{upload("thumb-large-upload")}</span>
            <button type="button" onClick={() => setBig(false)} disabled={thumb.state === "busy"} className="ml-auto h-9 rounded-sm bg-[#053877] px-4 text-sm font-semibold text-white hover:bg-[#0a4a99] disabled:opacity-50" data-testid="thumb-use">Use this picture</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** What's being posted: a whole recording from the Library, or one clip in one shape. saved: a post kept for later, opened again. */
export type PostTarget = { saved?: SavedPost } & (
  /** A whole episode: YouTube, and LinkedIn when it fits. clipsFrom: the episode its clips hang off (an edited copy's original). */
  | { kind: "recording"; id: number; title: string; clipsFrom?: number }
  | { kind: "clip"; id: number; title: string; caption?: string; shapes: ("vertical" | "square" | "wide")[]; /** The clip's own picture for each shape: what its post starts on. */ posters?: Partial<Record<"vertical" | "square" | "wide", { key: string; url: string }>> }
  /** A picture: uploaded for this post, or picked from Social's Images (caption: the one saved with it). */
  | { kind: "photo"; id: 0; title: string; storageKey: string; preview: string; caption?: string }
);

const SHAPE_LABEL = { vertical: "Vertical 9:16", square: "Square 1:1", wide: "Wide 16:9" } as const;

/** A datetime-local value an hour from now, on the quarter hour. */
function inAnHour(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "today 7:15 pm", "tomorrow 9:30 am", "Mon 9:30 am" this week, "Tue 2 Dec, 6:00 pm" after that. */
function shortWhen(d: Date): string {
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(" AM", " am").replace(" PM", " pm");
  const dayDiff = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  const day = dayDiff === 0 ? "today" : dayDiff === 1 ? "tomorrow" : d.toLocaleDateString("en-US", { weekday: "short" });
  const soon = d.getTime() - Date.now() < 6 * 24 * 3600 * 1000;
  return soon ? `${day} ${time}` : `${day} ${d.getDate()} ${d.toLocaleDateString("en-US", { month: "short" })}, ${time}`;
}

/** "YouTube and LinkedIn", "YouTube, Instagram and TikTok", "5 accounts". */
function names(ps: SocialPlatform[]): string {
  const l = ps.map(platformLabel);
  if (l.length > 3) return `${l.length} accounts`;
  return l.length <= 1 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
}

/**
 * What a failed post says, in plain words. Upload-Post's "Username not associated with any profile" means the link to
 * their accounts is gone (30 Nov), which they fix by connecting again; anything else is our server's own sentence.
 */
function plainPostError(msg: string): { text: string; reconnect: boolean } {
  if (/not associated with any profile|profile (not found|does not exist)|reconnect/i.test(msg)) {
    return { text: "Your social accounts need connecting again. Press Connect, link them, then post.", reconnect: true };
  }
  const m = msg.trim().replace(/^\d{3}:\s*/, "");
  return { text: m && m.length < 200 && !/[{}<>]/.test(m) ? `Couldn't post that. ${m.replace(/\.?$/, ".")}` : "Couldn't post that. Try again in a minute.", reconnect: false };
}

type Account = { platform: SocialPlatform; username?: string; displayName?: string };
/** One place it can go: ready to tick, or shown greyed with why and the way forward. */
type Dest = { platform: SocialPlatform; who: string; what: string; blocked?: { why?: string; cta: string; title?: string; href: string } };

/**
 * Post it: where it goes first (a card per account, with who it posts as), then one title and one description, then
 * when, and a button that says what will happen (Andrew, 22 Nov: the YouTube tick and the LinkedIn tick were "not
 * really easy to understand"). One dialog for the Library, Pōstify and the Social page. Scheduled posts are held by
 * Upload-Post and go out then.
 */
export function PostDialog({ target, onClose, at, schedule = false }: { target: PostTarget | null; onClose: () => void; /** A time already chosen (an open slot on the calendar): datetime-local. */ at?: string; /** Opened from "Schedule…": the date and time are what's asked first. */ schedule?: boolean }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const social = useQuery<{ configured: boolean; accounts: Account[]; trial?: SocialTrial; /** Their Upload-Post profile is gone: connect again. */ reconnect?: boolean }>({
    queryKey: ["/api/host/social"],
    queryFn: async () => (await apiRequest("GET", "/api/host/social")).json(),
    enabled: !!target,
  });
  const queue = useQuery<{ slots: { datetime_utc: string; available: boolean; is_full: boolean }[]; next?: string }>({
    queryKey: ["/api/host/social/queue"],
    queryFn: async () => (await apiRequest("GET", "/api/host/social/queue")).json(),
    enabled: !!target,
    retry: false,
  });
  const nextSlot = (() => {
    const s = queue.data?.slots?.find((x) => x.available && !x.is_full)?.datetime_utc || queue.data?.next || "";
    const d = s ? new Date(s) : null;
    return d && !Number.isNaN(d.getTime()) && d.getTime() > Date.now() ? d : null;
  })();

  const accounts = social.data?.accounts ?? [];
  const account = (p: SocialPlatform) => accounts.find((a) => a.platform === p);
  const whoOf = (a?: Account) => (a ? a.displayName || (a.username && !/^\d+$/.test(a.username) ? `@${a.username}` : "") || "Your account" : "");
  // A whole episode goes to YouTube, and to LinkedIn when it fits (Andrew, 22 Nov: "it should also have LinkedIn there
  // as well"; LinkedIn takes up to 30 minutes); the other apps get the clips the creator picks.
  const episode = target?.kind === "recording";
  const info = useQuery<{ seconds: number; linkedin: { ok: boolean; why: string } }>({
    queryKey: ["/api/host/recordings", target?.id, "post-info"],
    queryFn: async () => (await apiRequest("GET", `/api/host/recordings/${target?.id}/post-info`)).json(),
    enabled: episode,
  });
  const clipsHref = target?.kind === "recording" ? `/host/dashboard/postify?rec=${target.clipsFrom ?? target.id}` : "/host/dashboard/postify";
  const connectHref = "/host/dashboard/integrations";

  const [shape, setShape] = useState<"vertical" | "square" | "wide">("vertical");
  const dests: Dest[] = (() => {
    if (!target) return [];
    if (episode) {
      const yt = account("youtube");
      const li = account("linkedin");
      const why = info.data?.linkedin.why ?? "";
      return [
        { platform: "youtube", who: whoOf(yt) || "Not connected", what: "Whole episode, new video", blocked: yt ? undefined : { cta: "Connect YouTube →", href: connectHref } },
        { platform: "linkedin", who: whoOf(li) || "Not connected", what: "Whole episode, video post", blocked: !li ? { cta: "Connect LinkedIn →", href: connectHref } : why ? { why: /5 GB/.test(why) ? "Over 5 GB" : "Over 30 min", cta: "Post a clip →", title: why, href: clipsHref } : undefined },
      ];
    }
    // A clip or a picture: the shape sits under the cards, so each card is just the account.
    const what = "";
    // YouTube takes video only: a picture goes everywhere else.
    return Array.from(new Set(accounts.map((a) => a.platform)))
      .filter((p) => target.kind !== "photo" || p !== "youtube")
      .map((p) => ({ platform: p, who: whoOf(account(p)), what }));
  })();
  const platforms = dests.filter((d) => !d.blocked).map((d) => d.platform);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  // Different words for LinkedIn: only when they ask (a whole episode going to both).
  const [liOwn, setLiOwn] = useState(false);
  const [liText, setLiText] = useState("");
  const [picked, setPicked] = useState<SocialPlatform[]>([]);
  const [drafting, setDrafting] = useState(false);
  // When: the next open slot in their queue (the usual), now, a time they pick, or not yet: kept to finish later
  // (Andrew, 23 Dec: "we need to add a 'Save' option").
  const [mode, setMode] = useState<"queue" | "now" | "later" | "save">("queue");
  const later = mode === "later";
  const saving = mode === "save";
  // The saved post this window is working on: the one it was opened with, or one they opened from the line at the top.
  const [opened, setOpened] = useState<SavedPost | null>(null);
  const from = target?.saved ?? opened;
  // It turned out to be posted or deleted elsewhere: from here on this copy is a post of its own.
  const [fromGone, setFromGone] = useState(false);
  const savedId = from && !fromGone ? from.id : 0;
  // It may have gone out already (we never heard back): said at the top, and posting it again is then their call.
  const [unsure, setUnsure] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const savedPosts = useSavedPosts(!!target);
  const already = !target || from ? undefined : (savedPosts.data ?? []).find((s) => s.kind === target.kind && s.refId === target.id && s.mediaKey === (target.kind === "photo" ? target.storageKey : ""));
  const [yt, setYt] = useState<YouTubeSettings>(blankYt);
  const [when, setWhen] = useState(inAnHour);
  // Looked at again as the minutes pass, so a time that was ahead when they picked it doesn't go by unnoticed (UI/UX, 23 Dec).
  const [, tick] = useState(0);
  const watching = !!target && later;
  useEffect(() => { if (!watching) return; const t = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(t); }, [watching]);
  const ahead = scheduleOk(when);
  // A whole episode opens on black, and LinkedIn shows the first frame: a still from a good moment is picked, put under
  // our title band and uploaded while they write, and goes with the post as its cover (Andrew, 23 Nov). They can step to
  // another frame or upload their own; the Post button never waits on it for long.
  const [thumb, setThumb] = useState<Thumb>(blankThumb);
  const thumbRef = useRef(thumb);
  thumbRef.current = thumb;
  const titleRef = useRef(title);
  titleRef.current = title;
  const thumbRun = useRef(0); // the newest grab wins; older ones drop their result
  const thumbStep = useRef(0);
  const thumbTimer = useRef<number | undefined>(undefined);
  const thumbPending = useRef<Promise<void> | null>(null);
  const lastFrame = useRef<Pick<Thumb, "key" | "preview" | "frameKey" | "titled"> | null>(null);
  const [seen, setSeen] = useState<Thumb[]>([]);
  const videoSrc = useRef<{ for: string; url: string } | null>(null);
  // Whether their show has cover art to offer (null: not asked yet). A whole episode starts on it when it does.
  const [hasCover, setHasCover] = useState<boolean | null>(null);
  // Post pressed while the cover's still being made: the button says so, and a post that went without one says that after.
  const [finishing, setFinishing] = useState(false);
  const wentWithout = useRef(false);
  const pickKey = (savedAs: number) => (target && target.kind !== "photo" ? `${target.kind}-${target.id}-${target.kind === "clip" ? shape : ""}${savedAs ? `-saved${savedAs}` : ""}` : "");
  const thumbFor = pickKey(from?.id ?? 0);
  // They chose or uploaded the picture themselves, so Save waits for it. The one we make on our own can be made again.
  const chose = useRef(false);

  // Fresh each time a different thing is opened.
  const key = target ? `${target.kind}-${target.id}-${target.kind === "photo" ? target.storageKey : ""}${from ? `-saved${from.id}` : ""}` : "";
  const keyRef = useRef(key);
  keyRef.current = key;
  useEffect(() => { if (!target) setOpened(null); }, [!target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!target) return;
    setFromGone(false);
    setUnsure(from?.unsure ?? false);
    // A saved post opens the way it was left, word for word, with nothing drafted over it.
    if (from) {
      setTitle(from.title);
      setDescription(from.description);
      setLiOwn(from.liOwn);
      setLiText(from.liText);
      setShape(target.kind === "clip" ? target.shapes.find((s) => s === from.shape) ?? target.shapes[0] ?? "vertical" : "vertical");
      setMode("save");
      setWhen(inAnHour());
      setYt(from.youtube);
      return;
    }
    setTitle(target.kind === "recording" ? postableTitle(target.title) : target.title);
    setDescription(target.kind === "clip" || target.kind === "photo" ? target.caption ?? "" : "");
    setLiOwn(false);
    setLiText("");
    setShape(target.kind === "clip" ? target.shapes[0] ?? "vertical" : "vertical");
    setMode(at || schedule ? "later" : "queue");
    setWhen(at || inAnHour());
    setYt(blankYt);
    // A whole episode: its description drafted straight away, chapters and all, for them to edit.
    if (target.kind === "recording") void draft(target.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, schedule]);
  // Every account that can take it, or the ones a saved post had checked (less any no longer connected).
  useEffect(() => setPicked(from ? platforms.filter((p) => from.platforms.includes(p)) : platforms), [platforms.join(","), key]); // eslint-disable-line react-hooks/exhaustive-deps
  // A fresh cover for each video opened (and each clip shape): the first good moment, under the title as it opens.
  useEffect(() => {
    window.clearTimeout(thumbTimer.current);
    if (!target || target.kind === "photo") return;
    chose.current = false;
    const kept = picks.get(thumbFor);
    const poster = target.kind === "clip" ? target.posters?.[shape] : undefined;
    // The picture a saved post was kept with (it belongs to the shape it was saved in), beside any looked at this visit.
    if (from?.thumb && (target.kind !== "clip" || shape === from.shape)) {
      const s: Thumb = { ...from.thumb, for: thumbFor, state: "ready", preview: coverLink(from.thumb.key), note: "" };
      thumbRun.current += 1;
      thumbPending.current = null;
      thumbStep.current = kept?.step ?? 0;
      lastFrame.current = s.own || s.cover ? kept?.frame ?? null : { key: s.key, preview: s.preview, frameKey: s.frameKey, titled: s.titled };
      setHasCover(s.cover ? true : kept?.hasCover ?? null);
      setSeen(kept?.seen ?? []);
      setThumb(s);
      return;
    }
    // Opened again in the same visit: the picture they'd settled on.
    // (Not if the clip's own picture was changed since: that's the newer choice.)
    if (kept && kept.poster === (poster?.key ?? "")) {
      thumbRun.current += 1;
      thumbPending.current = null;
      thumbStep.current = kept.step;
      lastFrame.current = kept.frame;
      setHasCover(kept.hasCover);
      setSeen(kept.seen);
      setThumb({ ...kept.thumb, note: "" });
      return;
    }
    setSeen([]);
    thumbStep.current = 0;
    lastFrame.current = null;
    setThumb(blankThumb);
    if (target.kind === "recording") pickCover(from ? from.title.trim() : postableTitle(target.title), true);
    else if (poster) {
      thumbRun.current += 1;
      thumbPending.current = null;
      thumbStep.current = -1; // "Another frame" starts at the first good moment
      setThumb({ ...blankThumb, key: poster.key, preview: poster.url, for: thumbFor, state: "ready", own: true });
    } else grab(0, "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thumbFor]);

  // Each finished picture joins the ones to compare, and is kept for this visit.
  useEffect(() => {
    if (!thumbFor || thumb.state !== "ready" || !thumb.key || thumb.for !== thumbFor) return;
    const next = seen.some((t) => t.key === thumb.key) ? seen : [...seen, thumb].slice(-12);
    if (next !== seen) setSeen(next);
    picks.set(thumbFor, { thumb, seen: next, step: thumbStep.current, frame: lastFrame.current, hasCover, poster: (target?.kind === "clip" && target.posters?.[shape]?.key) || "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thumb, thumbFor, hasCover]);

  /** One they've already looked at, picked again. Whatever's still being made is dropped. */
  function pickSeen(t: Thumb) {
    thumbRun.current += 1;
    window.clearTimeout(thumbTimer.current);
    if (!t.own && !t.cover) lastFrame.current = { key: t.key, preview: t.preview, frameKey: t.frameKey, titled: t.titled };
    setThumb({ ...t, state: "ready", note: "" });
  }

  /** A kept picture's link ran out (they're signed for a short while): the same picture, made again once. */
  const remade = useRef("");
  function remake() {
    const t = thumbRef.current;
    // A clip's picture is a plain frame: there's no title on it to make again.
    if (t.state !== "ready" || t.own || remade.current === t.key || target?.kind === "clip") return;
    remade.current = t.key;
    setSeen((l) => l.filter((x) => x.key !== t.key));
    if (t.cover) return pickCover(titleRef.current.trim());
    if (t.frameKey) return band(t.frameKey, titleRef.current.trim());
  }
  function band(frameKey: string, titleNow: string) {
    const run = ++thumbRun.current, forThis = thumbFor;
    setThumb((x) => ({ ...x, state: "busy" }));
    thumbPending.current = (async () => {
      const r = await apiRequest("POST", "/api/host/thumbnails/compose", { frameKey, title: titleNow, recordingId: target?.kind === "recording" ? target.id : undefined }).then((x) => x.json() as Promise<{ key: string; url?: string }>).catch(() => null);
      if (run !== thumbRun.current) return;
      if (!r?.key) return void grab(thumbStep.current, titleNow);
      const next = { key: r.key, preview: r.url || "", frameKey, titled: titleNow };
      lastFrame.current = next;
      setThumb((x) => ({ ...x, ...next, for: forThis, state: "ready", own: false, cover: false }));
    })();
  }

  /** A link to the video this post sends, for reading frames out of (episode: the recording; clip: the shape picked). */
  async function videoUrl(): Promise<string> {
    if (videoSrc.current?.for === thumbFor) return videoSrc.current.url;
    if (!target || target.kind === "photo") return "";
    const path = target.kind === "clip" ? `/api/host/clips/${target.id}/video?shape=${shape}` : `/api/host/recordings/${target.id}/video?json=1`;
    const { url } = (await (await apiRequest("GET", path)).json()) as { url: string };
    videoSrc.current = { for: thumbFor, url };
    return url;
  }

  /** The cover from the step-th good moment: the frame uploaded, then (an episode) put under the title band. */
  function grab(step: number, titleNow: string) {
    const run = ++thumbRun.current, forThis = thumbFor;
    const clip = target?.kind === "clip";
    setThumb((t) => ({ ...t, state: "busy", own: false, note: "" }));
    thumbPending.current = (async () => {
      try {
        const blob = await videoFrame(await videoUrl(), { start: step, clip });
        if (!blob) throw new Error("no frame");
        const frameKey = await uploadToStorage(new File([blob], "thumbnail.jpg", { type: "image/jpeg" }), () => {});
        if (run !== thumbRun.current) return;
        let next = { key: frameKey, preview: URL.createObjectURL(blob), frameKey, titled: "" };
        if (!clip && titleNow) {
          // The title band; the plain frame if it can't be made (sent tries the band again).
          const r = await apiRequest("POST", "/api/host/thumbnails/compose", { frameKey, title: titleNow, recordingId: target?.kind === "recording" ? target.id : undefined }).then((x) => x.json() as Promise<{ key: string; url?: string }>).catch(() => null);
          if (r?.key) next = { key: r.key, preview: r.url || next.preview, frameKey, titled: titleNow };
        }
        if (run !== thumbRun.current) return;
        lastFrame.current = next;
        setThumb((t) => ({ ...t, ...next, for: forThis, state: "ready", own: false, cover: false }));
      } catch {
        if (run === thumbRun.current) setThumb((t) => ({ ...t, state: "failed", own: false, cover: false, key: "", preview: "" }));
      }
    })();
  }

  /** The podcast cover in the audio-episode look, under the title as it stands. First: falls back to a frame when their show has no art. */
  function pickCover(titleNow: string, first = false) {
    const run = ++thumbRun.current, forThis = thumbFor;
    window.clearTimeout(thumbTimer.current);
    setThumb((t) => ({ ...t, state: "busy", own: false, note: "" }));
    thumbPending.current = (async () => {
      const res = await apiRequest("POST", "/api/host/thumbnails/compose", { cover: true, title: titleNow, recordingId: target?.kind === "recording" ? target.id : undefined }).catch((e: Error) => e);
      if (run !== thumbRun.current) return;
      if (res instanceof Error) {
        // 404: no cover art on their show. Anything else: a frame rather than nothing.
        if ((res as Error & { status?: number }).status === 404) setHasCover(false);
        if (first) return void grab(0, titleNow);
        return void (lastFrame.current ? setThumb((t) => ({ ...t, ...lastFrame.current!, state: "ready", own: false, cover: false, note: "Couldn't make that. Try again?" })) : grab(thumbStep.current, titleNow));
      }
      const r = (await res.json().catch(() => null)) as { key: string; url?: string } | null;
      if (run !== thumbRun.current) return;
      if (!r?.key) return void grab(thumbStep.current, titleNow);
      setHasCover(true);
      setThumb((t) => ({ ...t, key: r.key, preview: r.url || "", frameKey: "", titled: titleNow, for: forThis, state: "ready", own: false, cover: true, note: "" }));
    })();
  }

  /** Another frame: steps along the good moments; quick presses settle on the last one before anything is fetched. */
  function anotherFrame() {
    thumbStep.current += 1;
    thumbRun.current += 1; // whatever's in flight is stale now
    setThumb((t) => ({ ...t, state: "busy", own: false, note: "" }));
    window.clearTimeout(thumbTimer.current);
    thumbTimer.current = window.setTimeout(() => grab(thumbStep.current, titleRef.current.trim()), 350);
  }

  function backToFrame() {
    if (lastFrame.current) setThumb((t) => ({ ...t, ...lastFrame.current!, state: "ready", own: false, cover: false, note: "" }));
    else grab(thumbStep.current, titleRef.current.trim());
  }

  function uploadOwn(file: File) {
    // Only said when a file breaks it (UI/UX, 23 Nov).
    if (!/^image\/(jpeg|png)$/.test(file.type)) return setThumb((t) => ({ ...t, note: "A JPG or PNG, 1280×720, under 2 MB" }));
    if (file.size > 2 * 1024 ** 2) return setThumb((t) => ({ ...t, note: "1280×720, under 2 MB" }));
    const run = ++thumbRun.current, forThis = thumbFor;
    window.clearTimeout(thumbTimer.current);
    setThumb((t) => ({ ...t, frameKey: "", titled: "", state: "busy", own: true, cover: false, key: "", preview: URL.createObjectURL(file), note: "" }));
    thumbPending.current = uploadToStorage(file, () => {})
      .then((k) => { if (run === thumbRun.current) setThumb((t) => ({ ...t, key: k, for: forThis, state: "ready" })); })
      .catch(() => {
        if (run !== thumbRun.current) return;
        if (lastFrame.current) setThumb((t) => ({ ...t, ...lastFrame.current!, state: "ready", own: false, cover: false, note: "Couldn't upload that. Try again?" }));
        else setThumb((t) => ({ ...t, state: "failed", own: false, preview: "", note: "Couldn't upload that. Try again?" }));
      });
  }

  async function draft(id: number, onlyIfEmpty = false) {
    setDrafting(true);
    try {
      const forThis = keyRef.current;
      const d = (await (await apiRequest("GET", `/api/host/recordings/${id}/youtube-draft`)).json()) as { description: string; tags: string[] };
      // They've opened something else meanwhile (their saved post, say): these words aren't for it.
      if (keyRef.current !== forThis) return;
      // The title stays theirs (Frank, 22 Nov: a drafted title silently overrode it).
      setDescription((cur) => (onlyIfEmpty && cur.trim() ? cur : d.description));
      setYt((y) => ({ ...y, tags: y.tags || d.tags.join(", ") }));
    } catch (e) {
      if (!onlyIfEmpty) toast({ title: "Couldn't draft that", description: (e as Error).message, variant: "destructive" });
    } finally {
      setDrafting(false);
    }
  }

  const has = (p: SocialPlatform) => picked.includes(p);
  const both = episode && has("youtube") && has("linkedin");
  // Instagram and TikTok take 2,200 characters; LinkedIn 3,000; YouTube 5,000.
  const limit = !episode ? 2200 : has("linkedin") && !liOwn ? 3000 : 5000;
  const tooLong = description.length > limit || (liOwn && liText.length > 3000);

  /** The picture once it's made, waiting 15 seconds at most. Watched rather than awaited: one job can hand over to another. */
  async function thumbSettled(): Promise<Thumb> {
    const end = Date.now() + 15_000;
    while (thumbRef.current.state === "busy" && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
    return thumbRef.current;
  }
  const savedChanged = () => void qc.invalidateQueries({ queryKey: [SAVED_POSTS] });

  // A failed post is said inside the window, solid and in plain words, right above the button (Andrew, 30 Nov: "I can't
  // read that error": the toast sat under the window's dimmed backdrop).
  const [postErr, setPostErr] = useState<{ text: string; reconnect: boolean } | null>(null);
  useEffect(() => setPostErr(null), [key]);
  const send = useMutation({
    mutationFn: async () => {
      setPostErr(null);
      if (!target) return null;
      const words = description.trim();
      // The cover: waited on for a few seconds at most if it's still being made (a post never waits long on it).
      wentWithout.current = false;
      const waited = target.kind !== "photo" && thumbRef.current.state === "busy" && !!thumbPending.current;
      if (waited) {
        setFinishing(true);
        await thumbSettled();
        setFinishing(false);
      }
      const th = thumbRef.current;
      let thumbnailKey = target.kind !== "photo" && th.state === "ready" ? th.key : "";
      // A title edited since the band was made: the band again with the title they settled on.
      if (thumbnailKey && !th.own && target.kind === "recording" && (th.frameKey || th.cover) && th.titled !== title.trim()) {
        thumbnailKey = await apiRequest("POST", "/api/host/thumbnails/compose", th.cover ? { cover: true, title: title.trim(), recordingId: target?.kind === "recording" ? target.id : undefined } : { frameKey: th.frameKey, title: title.trim(), recordingId: target?.kind === "recording" ? target.id : undefined }).then((r) => r.json() as Promise<{ key: string }>).then((r) => r.key || thumbnailKey).catch(() => thumbnailKey);
      }
      wentWithout.current = waited && !thumbnailKey;
      const body = {
        // The saved post this came from: it becomes this post, and its saved copy goes.
        ...(savedId ? { savedId, unsureOk: unsure } : {}),
        ...(thumbnailKey ? { thumbnailKey } : {}),
        platforms: picked,
        title: title.trim(),
        // The shared words go everywhere; LinkedIn's own, when they wrote some, go to LinkedIn and YouTube keeps the shared ones.
        description: both && liOwn && liText.trim() ? liText.trim() : words,
        ...(target.kind === "clip" ? { shape } : {}),
        ...(later ? { scheduledAt: new Date(when).toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}),
        ...(mode === "queue" ? { queue: true } : {}),
        ...(has("youtube") ? { youtube: { ...yt, title: title.trim(), description: words, tags: yt.tags.split(",").map((t) => t.trim()).filter(Boolean) } } : {}),
      };
      if (target.kind === "photo") return (await apiRequest("POST", "/api/host/posts/photo", { ...body, storageKey: target.storageKey })).json();
      return (await apiRequest("POST", `/api/host/${target.kind === "clip" ? "clips" : "recordings"}/${target.id}/publish`, body)).json();
    },
    onSuccess: (r: { scheduledAt?: string } | null) => {
      void qc.invalidateQueries({ queryKey: ["/api/host/posts"] });
      void qc.invalidateQueries({ queryKey: ["/api/host/social/queue"] });
      savedChanged();
      const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      toast(
        mode !== "now" && r?.scheduledAt
          ? { title: mode === "queue" ? "In your queue" : "Scheduled", description: `It goes out ${fmt(r.scheduledAt)}. It's on your Social calendar.` }
          : { title: "On its way", description: "Handed to your accounts. A long video can take a few minutes to appear." },
      );
      picks.delete(thumbFor);
      if (wentWithout.current) toast({ title: "Posted without a thumbnail.", description: has("youtube") ? "You can add one on YouTube." : undefined });
      onClose();
    },
    onError: (e: Error) => {
      // The free 30 days ran out while it was open: the plans, not an error.
      if (isSocialLocked402(e)) { void qc.invalidateQueries({ queryKey: ["/api/host/social"] }); setUpgrade(true); onClose(); return; }
      const said = (e as Error & { body?: { savedUnsure?: boolean; savedGone?: boolean } }).body;
      if (savedId) savedChanged();
      // About the saved post itself, already in plain words.
      if (said?.savedUnsure || said?.savedGone) {
        if (said.savedUnsure) setUnsure(true); else setFromGone(true);
        void qc.invalidateQueries({ queryKey: ["/api/host/posts"] });
        setPostErr({ text: e.message, reconnect: false });
        return;
      }
      const err = plainPostError(e.message);
      setPostErr(err);
      // The server says their link is gone (409 reconnect): read the accounts again, so the window shows the one way back.
      if (err.reconnect) void qc.invalidateQueries({ queryKey: ["/api/host/social"] });
    },
  });
  /** Save: everything in the window, finished or not. Nothing goes to any account. */
  const save = useMutation({
    mutationFn: async () => {
      setPostErr(null);
      if (!target) return null;
      let th = thumbRef.current;
      if (target.kind !== "photo" && th.state === "busy" && chose.current) {
        setFinishing(true);
        th = await thumbSettled();
        setFinishing(false);
        // Say so rather than save it without the picture they chose.
        if (th.state !== "ready" || th.note) throw new Error("Your picture isn't ready yet. Try again in a minute.");
      }
      const form: SavedPostForm = {
        platforms: picked, shape: target.kind === "clip" ? shape : "", title, description, liOwn, liText, youtube: yt,
        thumb: target.kind !== "photo" && th.state === "ready" && th.key ? { key: th.key, frameKey: th.frameKey, titled: th.titled, own: th.own, cover: th.cover } : null,
      };
      const body = { ...form, kind: target.kind, refId: target.id, mediaKey: target.kind === "photo" ? target.storageKey : "" };
      const make = async () => (await apiRequest("POST", SAVED_POSTS, body)).json() as Promise<SavedPost>;
      if (!savedId) return make();
      // Deleted or posted from another device meanwhile: kept again as a new one, so nothing typed here is lost.
      return apiRequest("PUT", `${SAVED_POSTS}/${savedId}`, body).then((r) => r.json() as Promise<SavedPost>).catch((e: Error & { status?: number }) => { if (e.status === 404) return make(); throw e; });
    },
    onSuccess: (s) => {
      // The pictures looked at stay with the saved post, for the rest of this visit.
      const kept = picks.get(thumbFor);
      picks.delete(thumbFor);
      if (kept && s) picks.set(pickKey(s.id), kept);
      savedChanged();
      toast({ title: "Saved", description: "It's under Saved on your Social media post page. Nothing was posted." });
      onClose();
    },
    onError: (e: Error) => {
      const m = e.message.trim();
      setPostErr({ text: `Couldn't save that. ${m && m.length < 200 && !/^\d{3}:|[{}<>]|fetch/i.test(m) ? m.replace(/\.?$/, ".") : "Try again in a minute."}`, reconnect: false });
    },
  });
  // Connect = the same as Integrations → Social media → "Connect accounts": makes their profile again and opens the link page.
  const connect = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/host/social/connect", { returnTo: window.location.pathname })).json() as Promise<{ url: string }>,
    onSuccess: ({ url }) => { window.location.href = url; },
    onError: () => setPostErr((e) => (e?.reconnect ? { text: "Couldn't open the connection page. Try again in a minute.", reconnect: true } : e)),
  });
  // Growth's 30 days of free posting are over: Post opens the plans instead (Andrew, 21 Nov).
  const [upgrade, setUpgrade] = useState(false);
  const locked = !!target && socialLocked(social.data?.trial);

  if (locked || upgrade) {
    return <UpgradeDialog open onOpenChange={(o) => { if (!o) { setUpgrade(false); if (target) onClose(); } }} note={SOCIAL_UPGRADE_NOTE} />;
  }

  const loading = social.isLoading || (episode && info.isLoading);
  const reconnect = social.data?.reconnect === true;
  const pickedTime = new Date(when);
  // The button says what happens (Andrew, 22 Nov).
  const action =
    saving ? "Save"
    : mode === "now" ? `Post to ${names(picked) || "your accounts"} now`
    : later ? `Schedule for ${shortWhen(pickedTime) || "that time"}`
    : nextSlot ? `Schedule for ${shortWhen(nextSlot)}`
    : "Add to your queue";
  const heading = episode ? "Post this episode" : target?.kind === "photo" ? "Post this picture" : "Post this clip";
  // The form only shows with somewhere to post to; without it there's nothing on screen to save.
  const formShown = episode ? platforms.length > 0 : dests.length > 0;
  const busy = send.isPending || save.isPending;
  const minutes = episode && info.data?.seconds ? `${Math.max(1, Math.round(info.data.seconds / 60))} min` : "";

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-32px)] gap-0 overflow-y-auto p-0 focus:outline-none focus-visible:ring-0 sm:max-w-[600px]" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}>
        <div className="px-5 pb-1 pt-5 sm:px-6">
          <DialogHeader className="mb-3.5 space-y-0.5 pr-6 text-left">
            <DialogTitle className="text-xl">{heading}</DialogTitle>
            <p className="truncate text-[13px] text-muted-foreground" data-testid="post-subject">{[target?.title ? (episode ? postableTitle(target.title) : target.title) : "", minutes].filter(Boolean).join(" · ")}</p>
            <DialogDescription className="sr-only">Pick where it goes, check the words, and choose when. Nothing goes out until you press the button.</DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : reconnect ? (
            // Their link to Upload-Post is gone (Social, 30 Nov): one plain line and the way back, no stale accounts to tick.
            <div className="mb-5 flex items-center gap-3 rounded-xl border border-border px-4 py-3.5" data-testid="post-reconnect">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">Your social accounts need connecting again</p>
                {connect.isError && <p role="alert" className="mt-0.5 text-[13px] font-medium text-[#b42318] dark:text-[#ff8a80]">Couldn't open the connection page. Try again in a minute.</p>}
              </div>
              <Button onClick={() => connect.mutate()} disabled={connect.isPending} className="shrink-0 gap-1.5 rounded-full" data-testid="post-reconnect-connect">{connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Connect</Button>
            </div>
          ) : !episode && dests.length === 0 ? (
            <div className="mb-4 rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              Connect Instagram, YouTube, TikTok, LinkedIn or Facebook first, and they'll show up here.
              <Button asChild className="mt-3 w-full rounded-full"><a href={connectHref}>Connect your accounts</a></Button>
            </div>
          ) : (
            <div className="flex flex-col">
              {already && (
                <p className="mb-3 text-[13px] text-muted-foreground" data-testid="post-already-saved">
                  You saved {episode ? "this episode" : target?.kind === "photo" ? "this picture" : "this clip"} to finish later. <button type="button" onClick={() => setOpened(already)} className={`whitespace-nowrap ${link}`} data-testid="post-open-saved">Open it</button>
                </p>
              )}
              {unsure && postErr?.text !== SAVED_UNSURE && (
                <p className="mb-3 flex items-start gap-2 text-[13px] font-medium text-foreground" data-testid="post-unsure">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#b07800] dark:text-[#F0A71F]" aria-hidden /> <span className="text-pretty">{SAVED_UNSURE}</span>
                </p>
              )}
              {target?.kind === "photo" && <img src={target.preview} alt="" className="mb-4 max-h-48 w-full rounded-xl bg-muted object-contain" />}

              <div className="mb-1.5 flex items-baseline justify-between gap-3">
                <p className="text-[13px] font-semibold text-foreground">Where it goes</p>
                {platforms.length > 1 && <p className="text-xs text-muted-foreground">Uncheck one to skip it</p>}
              </div>
              {/* Compact tiles, three to a row (Andrew, 30 Nov: "make the 'Where it goes' smaller… rows of three"), so When
                  sits in view without scrolling. Phone: the icon and tick on top, the name and account under them. */}
              <div className="grid grid-cols-3 gap-2" data-testid="post-destinations">
                {dests.map((d) => {
                  const on = !d.blocked && has(d.platform);
                  const tile = "relative flex min-w-0 flex-col gap-1.5 rounded-xl border-[1.5px] p-2 sm:flex-row sm:items-center sm:gap-2 sm:px-2.5";
                  const inner = (
                    <>
                      <BrandMark brand={d.platform as Brand} tile className="h-4 w-4" tileClassName="h-7 w-7 shrink-0 rounded-[7px]" />
                      <span className="min-w-0 flex-1 sm:pr-6">
                        <span className={`block truncate text-[13px] font-semibold leading-tight ${d.blocked ? "text-muted-foreground" : "text-foreground"}`}>{platformLabel(d.platform)}</span>
                        {d.blocked
                          ? <span className="block truncate text-xs font-semibold leading-tight text-[#053877] dark:text-[#8fb5e8]">{d.blocked.cta}</span>
                          : <span className="block truncate text-xs leading-tight text-muted-foreground">{d.who}</span>}
                      </span>
                    </>
                  );
                  const tip = d.blocked ? [d.blocked.why, d.blocked.title].filter(Boolean).join(": ") || undefined : [d.who, d.what].filter(Boolean).join(" · ") || undefined;
                  return d.blocked ? (
                    <a key={d.platform} href={d.blocked.href} title={tip} className={`${tile} border-dashed border-border bg-muted/40 hover:border-[#053877]/40`} data-testid={`dest-${d.platform}-blocked`}>
                      {inner}
                      <span className="absolute right-2 top-2 h-5 w-5 rounded-[6px] border-[1.5px] border-border sm:top-1/2 sm:-translate-y-1/2" aria-hidden />
                    </a>
                  ) : (
                    <label key={d.platform} title={tip} className={`${tile} cursor-pointer transition-colors ${on ? "border-[#053877] dark:border-[#8fb5e8]" : "border-border hover:border-[#053877]/40"}`} data-testid={`dest-${d.platform}`}>
                      {inner}
                      <Checkbox
                        checked={on}
                        onCheckedChange={(v) => setPicked((cur) => (v ? [...cur, d.platform] : cur.filter((x) => x !== d.platform)))}
                        className="absolute right-2 top-2 h-5 w-5 rounded-[6px] sm:top-1/2 sm:-translate-y-1/2"
                        aria-label={`Post to ${platformLabel(d.platform)}`}
                        data-testid={`checkbox-publish-${d.platform}`}
                      />
                    </label>
                  );
                })}
              </div>
              {episode && (
                <p className="mx-0.5 mt-2 text-[13px] text-muted-foreground" data-testid="episode-youtube-only">
                  Instagram, TikTok and Facebook take short clips. <a href={clipsHref} className={`whitespace-nowrap ${link}`} data-testid="episode-choose-clips">Choose clips →</a>
                </p>
              )}

              {/* When, right under where it goes (Andrew, 30 Nov: "Pick a time" got lost at the very bottom). */}
              {(episode ? platforms.length > 0 : true) && (
                <div className="mt-3.5">
                  <p className="mb-1.5 text-[13px] font-semibold">When</p>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1 sm:grid-cols-4" role="radiogroup" aria-label="When">
                    {([
                      { v: "queue", l: "Next open slot", s: nextSlot ? shortWhen(nextSlot) : "" },
                      { v: "now", l: "Now", s: "" },
                      { v: "later", l: "Pick a time", s: later ? shortWhen(pickedTime) : "" },
                      { v: "save", l: "Save", s: "Finish it later" },
                    ] as const).map((o) => (
                      <button
                        key={o.v}
                        type="button"
                        role="radio"
                        aria-checked={mode === o.v}
                        onClick={() => setMode(o.v)}
                        className={`flex min-h-[44px] flex-col items-center justify-center rounded-[9px] px-1.5 py-1.5 text-center text-[13px] font-semibold leading-tight ${mode === o.v ? "bg-[#053877] text-white shadow-sm dark:bg-white dark:text-[#04102b]" : "text-foreground/80 hover:text-foreground"}`}
                        data-testid={`post-when-${o.v}`}
                      >
                        {o.l}
                        {o.s && <span className={`mt-0.5 text-[11px] font-medium ${mode === o.v ? "text-white/80 dark:text-[#04102b]/70" : "text-muted-foreground"}`}>{o.s}</span>}
                      </button>
                    ))}
                  </div>
                  {later && <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-2 h-9 w-auto" data-testid="input-post-when" />}
                  {later && when && !ahead && <p className="mx-0.5 mt-1.5 text-[13px] font-medium text-[#b42318] dark:text-[#ff8a7a]" role="alert" data-testid="post-when-past">Pick a time that's still ahead.</p>}
                  {saving && <p className="mx-0.5 mt-2 text-pretty text-[13px] text-muted-foreground" data-testid="post-save-note">We keep it under Saved on your Social media post page.</p>}
                </div>
              )}

              {target?.kind === "clip" && target.shapes.length > 1 && (
                <div className="mt-3.5">
                  <p className="text-[13px] font-semibold">Which shape</p>
                  <div className="mt-1.5 grid gap-1 rounded-xl bg-muted/70 p-1" style={{ gridTemplateColumns: `repeat(${target.shapes.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label="Which shape">
                    {target.shapes.map((s) => (
                      <button key={s} type="button" role="radio" aria-checked={shape === s} onClick={() => setShape(s)} className={`min-h-[36px] rounded-[9px] px-1.5 text-[13px] font-semibold ${shape === s ? "bg-[#053877] text-white shadow-sm dark:bg-white dark:text-[#04102b]" : "text-foreground/80 hover:text-foreground"}`} data-testid={`post-shape-${s}`}>{SHAPE_LABEL[s]}</button>
                    ))}
                  </div>
                </div>
              )}

              {(episode ? platforms.length > 0 : true) && (
                <>
                  <div className="mt-3.5">
                    <div className="mb-1 flex items-baseline justify-between"><Label htmlFor="post-title" className="text-[13px] font-semibold">Title</Label><span className="text-xs tabular-nums text-muted-foreground">{title.length}/100</span></div>
                    <Input id="post-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} data-testid="input-publish-title" />
                  </div>

                  <div className="mt-3.5">
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <Label htmlFor="post-description" className="text-[13px] font-semibold">{episode ? "Description" : "Caption"}</Label>
                      {target?.kind === "recording" && (
                        <button type="button" onClick={() => void draft(target.id)} disabled={drafting} className={`inline-flex items-center gap-1 text-xs disabled:opacity-60 ${link}`} data-testid="yt-draft">
                          {drafting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />} {description ? "Draft again" : "Draft it for me"}
                        </button>
                      )}
                    </div>
                    <Textarea
                      id="post-description"
                      className="min-h-[84px] font-[inherit] text-[13.5px] leading-relaxed"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={drafting ? "Drafting from the episode…" : episode ? "What it's about, who's on it. Chapters (0:00 Welcome…) become clickable on YouTube." : "The words that go with it: what it's about, who's on it, a link, #hashtags"}
                      data-testid="input-publish-description"
                    />
                    <div className="mt-1 flex items-center justify-between gap-3 text-xs">
                      {both && !liOwn ? (
                        <button type="button" onClick={() => { setLiOwn(true); setLiText(""); }} className={`whitespace-nowrap text-left ${link}`} data-testid="li-own">+ Different words for LinkedIn</button>
                      ) : <span />}
                      <span className={`whitespace-nowrap tabular-nums ${description.length > limit ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
                        {both && !liOwn && <span className="hidden sm:inline">Goes on both · </span>}{description.length}/{limit.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {both && liOwn && (
                    <div className="mt-3">
                      <div className="mb-1 flex items-baseline justify-between gap-3">
                        <Label htmlFor="post-li" className="text-[13px] font-semibold">Words for LinkedIn</Label>
                        <button type="button" onClick={() => { setLiOwn(false); setLiText(""); }} className={`text-xs ${link}`} data-testid="li-same">Use the same as YouTube</button>
                      </div>
                      <Textarea id="post-li" className="min-h-[76px] font-[inherit] text-[13.5px]" value={liText} onChange={(e) => setLiText(e.target.value)} placeholder="What LinkedIn sees with the video" data-testid="input-publish-linkedin" />
                      <p className={`mt-1 text-right text-xs tabular-nums ${liText.length > 3000 ? "font-semibold text-destructive" : "text-muted-foreground"}`}>{liText.length}/3,000</p>
                    </div>
                  )}

                  {target && target.kind !== "photo" && picked.some((p) => THUMB_PLATFORMS.includes(p)) && (
                    <ThumbnailRow thumb={thumb} seen={seen} where={thumbWhere(picked)} onPick={pickSeen} onBroken={remake} shape={target.kind === "clip" ? shape : undefined} onAnother={() => { chose.current = true; anotherFrame(); }} onUseFrame={() => { chose.current = true; backToFrame(); }} onCover={target.kind === "recording" && hasCover !== false ? () => { chose.current = true; pickCover(titleRef.current.trim()); } : undefined} onUpload={(f) => { chose.current = true; uploadOwn(f); }} />
                  )}

                  {has("youtube") && <div className="mt-3.5 pb-4"><YouTubeExtras key={key} yt={yt} onChange={setYt} /></div>}
                  {!has("youtube") && <div className="pb-4" />}
                </>
              )}
            </div>
          )}
        </div>

        {!reconnect && <div className="sticky bottom-0 border-t border-border bg-background px-5 py-3.5 sm:px-6">
          {postErr && (
            <div role="alert" className="mb-3 flex items-start gap-2.5 rounded-lg bg-[#b42318] px-3 py-2.5 text-[13.5px] font-medium leading-snug text-white" data-testid="post-error">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p className="min-w-0 flex-1 text-pretty">{postErr.text}</p>
              {postErr.reconnect && <button type="button" onClick={() => connect.mutate()} disabled={connect.isPending} className="shrink-0 rounded-md bg-white px-2.5 py-1 text-[13px] font-bold text-[#b42318] hover:bg-white/90" data-testid="post-error-connect">Connect</button>}
            </div>
          )}
          <div className="flex items-center gap-2.5">
            {savedId > 0 && <button type="button" onClick={() => setDeleting(true)} disabled={busy} className="shrink-0 whitespace-nowrap text-[13px] font-semibold text-destructive hover:underline disabled:opacity-50" data-testid="post-delete-saved">Delete</button>}
            <p className="mr-auto hidden text-xs text-muted-foreground sm:block">{saving ? "Nothing goes out when you save." : "Nothing goes out until you press the button."}</p>
            {/* Save takes it half finished: no accounts, no title and long words are all fine until it's posted. */}
            <Button onClick={() => (saving ? save.mutate() : later && !scheduleOk(when) ? tick((n) => n + 1) : send.mutate())} disabled={loading || reconnect || busy || !formShown || (!saving && (picked.length === 0 || !title.trim() || tooLong || (later && !ahead)))} className="flex-1 gap-2 rounded-full sm:flex-none" data-testid="button-publish-confirm">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : saving ? <Bookmark className="h-4 w-4" /> : mode === "now" ? <Send className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}
              {finishing ? "Finishing the thumbnail…" : action}
            </Button>
          </div>
        </div>}
        <ConfirmDelete
          open={deleting}
          onOpenChange={setDeleting}
          title="Delete this saved post?"
          description={`Only this saved copy goes away. ${episode ? "The episode" : target?.kind === "photo" ? "The picture" : "The clip"} stays.`}
          url={`${SAVED_POSTS}/${savedId}`}
          onDeleted={() => { picks.delete(thumbFor); savedChanged(); onClose(); }}
        />
      </DialogContent>
    </Dialog>
  );
}
