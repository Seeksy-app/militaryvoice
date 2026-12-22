// The editor's Intro and Outro tiles (Andrew via PM, 18 Dec 2026: "just do it"). A show with a voiced intro and outro
// (Podcast → Settings → Intro & outro) opens every episode with both filled, made the way the worker makes them: the
// show's voice and music, words for this episode's guest and topic. A click (never a hover, so a phone works) opens one
// menu: Play, Same as last episode, Upload a video, Make a new one with AI (Settings, the one place voice and music
// change), Remove. Nothing here calls the voice or writes words: the worker does that when the episode is saved.
import { useRef, useState } from "react";
import { Check, Film, Loader2, Mic, Play, Plus, Sparkles, Trash2, Upload, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { durationOf, uploadToStorage } from "@/lib/upload";

/** An intro or outro: an uploaded video (key in storage), a guest card (.png), or the show's voiced one (VOICED). */
export type Bookend = { key: string; name: string; dur?: number; /** This session's own copy of an upload, to play it. */ url?: string };
export const VOICED = "voiced";
export const isVoiced = (b: Bookend | null | undefined) => b?.key === VOICED;

/** GET /api/host/recordings/:id/voiced (Podcasting, 18 Dec): this episode's voiced intro and outro. */
export type VoicedInfo = {
  on: boolean;
  status?: "none" | "queued" | "running" | "done" | "failed";
  cardUrl?: string;
  guestName?: string;
  introText?: string;
  voiceName?: string;
  musicName?: string;
  musicUrl?: string;
  outroName?: string;
  /** The show's outro audio; outroVideoUrl is the made outro once the worker has run (null before). */
  outroUrl?: string | null;
  outroVideoUrl?: string | null;
  outroSec?: number | null;
  introUrl?: string | null;
  introSec?: number | null;
  error?: string;
  /** A show whose intro is made for it by hand (Frank's, 18 Dec): the last episode's own intro and the show's outro,
   *  as audio (signed, 10 minutes). They go on the hosted episode, never into the Library edit. on is false for these
   *  until the show has a voiced preset; then the voiced tiles take over. */
  hand?: { introUrl?: string | null; introName?: string; outroUrl?: string | null; outroName?: string; outroSec?: number | null; episodeId?: number } | null;
};

/** Where the voice and the music are set. */
export const VOICED_SETTINGS = "/host/dashboard/podcast?tab=intro";

const hms = (sec: number) => {
  const t = Math.max(0, Math.round(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/** The tile's words for the voiced one: "Matilda + your music", "Your closing theme". */
export function voicedBookend(label: "Intro" | "Outro", v: VoicedInfo): Bookend {
  return label === "Intro"
    ? { key: VOICED, name: `${v.voiceName || "Your voice"} + your music`, dur: v.introSec ?? undefined }
    : { key: VOICED, name: v.outroName || "Your closing theme", dur: v.outroSec ?? undefined };
}

export const SAME_LAST = "Same as last episode";
/** A hand-made show's own intro or outro: added to the hosted episode by the team, so the edit sends nothing for it. */
export const HAND = "hand";
export const isHand = (b: Bookend | null | undefined) => b?.key === HAND;

/** A hand-made show's last intro (or its outro), as a tile: "Same as last episode", playable. */
export function handBookend(label: "Intro" | "Outro", h: NonNullable<VoicedInfo["hand"]>): Bookend | null {
  const url = label === "Intro" ? h.introUrl : h.outroUrl;
  if (!url) return null;
  return { key: HAND, name: SAME_LAST, dur: label === "Outro" ? h.outroSec ?? undefined : undefined, url };
}

export function BookendTile({ label, value, onChange, voiced, last, aiOk = true, off = false }: {
  label: "Intro" | "Outro";
  value: Bookend | null;
  onChange: (v: Bookend | null) => void;
  /** The show's voiced intro and outro, when it has them. */
  voiced?: VoicedInfo | null;
  /** What the last episode had (an upload remembered on this device), for "Same as last episode". */
  last?: Bookend | null;
  /** Off for a show whose intros are made by hand for it: Settings wouldn't make them. */
  aiOk?: boolean;
  /** Taken off this episode on purpose: the empty tile offers the show's own back in one press ("Add your intro"). */
  off?: boolean;
}) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const lower = label.toLowerCase();
  const go = async (file: File) => {
    if (!file.type.startsWith("video/")) return toast({ title: "That isn't a video", variant: "destructive" });
    if (file.size > 500 * 1024 ** 2) return toast({ title: "Keep it under 500MB", description: `An ${lower} is usually a few seconds.`, variant: "destructive" });
    try {
      setPct(0);
      const dur = await durationOf(file).catch(() => 0);
      const storageKey = await uploadToStorage(file, setPct);
      onChange({ key: storageKey, name: file.name.replace(/\.[a-z0-9]+$/i, ""), dur: dur || undefined, url: URL.createObjectURL(file) });
    } catch (e) {
      toast({ title: "Couldn't upload that", description: (e as Error).message, variant: "destructive" });
    } finally {
      setPct(null);
      if (input.current) input.current.value = "";
    }
  };

  // "Same as last episode": the show's voiced one when it has it, else the upload this device remembers.
  const v = voiced?.on ? voiced : null;
  const hasVoicedEnd = !!v && (label === "Intro" || !!(v.outroName || v.outroUrl));
  const same: Bookend | null = hasVoicedEnd ? voicedBookend(label, v!) : last && last.key !== VOICED ? last : null;
  const isSame = !!value && !!same && value.key === same.key;
  const voicedNow = isVoiced(value);
  const canPlay = voicedNow ? !!v : !!value?.url;
  const wide = voicedNow || value?.name === SAME_LAST;
  const box = `relative mb-1 flex h-14 shrink-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg px-1.5 text-center ${wide ? "w-24 sm:w-36" : "w-24 sm:w-28"}`;

  return (
    <>
      <input ref={input} type="file" accept="video/*" className="hidden" onChange={(e) => e.target.files?.[0] && void go(e.target.files[0])} />
      {!value && off && same && pct === null ? (
        // Removed by mistake? One press puts the show's own back (22 Dec: a stray tap is never permanent).
        <button type="button" onClick={() => onChange(same)} className={`${box} border-2 border-dashed border-[#053877]/40 text-[#053877] transition-colors hover:border-[#053877] hover:bg-[#053877]/[0.06] dark:text-[#8fb5e8]`} aria-label={`Add your ${lower} back to this episode`} data-testid={`bookend-${lower}-restore`}>
          <Plus className="h-4 w-4" />
          <span className="text-xs font-semibold">Add your {lower}</span>
        </button>
      ) : (
      <div className="relative shrink-0">
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={pct !== null}>
          {value ? (
            <button type="button" className={`${box} border-2 border-[#053877] bg-[#053877] text-white hover:bg-[#042b5c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0A71F]`} aria-label={`${label}: ${value.name}. Change it`} data-testid={`bookend-${lower}`}>
              <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[#F0A71F]">
                {voicedNow ? <Mic className="h-3 w-3" /> : <Film className="h-3 w-3" />} {label}
              </span>
              {/* On a phone the tile is narrow: the voice alone ("Matilda"), "+ your music" from sm up. */}
              <span className="w-full truncate text-[11px] font-medium" data-testid={`bookend-${lower}-name`}>
                {voicedNow && label === "Intro" && / \+ your music$/.test(value.name)
                  ? <>{value.name.replace(/ \+ your music$/, "")}<span className="hidden sm:inline"> + your music</span></>
                  : value.name === SAME_LAST ? <><span className="hidden sm:inline">Same as last episode</span><span className="sm:hidden">Last episode</span></>
                  : value.name === "Your closing theme" ? <>Your <span className="hidden sm:inline">closing </span>theme</> : value.name}
              </span>
              {value.dur ? <span className="text-[10px] tabular-nums text-white/70">{hms(value.dur)}</span> : null}
            </button>
          ) : (
            <button type="button" className={`${box} border-2 border-dashed border-border text-muted-foreground transition-colors hover:border-[#053877]/50 hover:bg-[#053877]/[0.04] hover:text-foreground`} data-testid={`bookend-${lower}-add`}>
              {pct === null ? <Plus className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
              <span className="text-xs font-semibold">{pct === null ? label : `${pct}%`}</span>
            </button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align={label === "Intro" ? "start" : "end"} className="w-60" data-testid={`bookend-${lower}-menu`}>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {label === "Intro" ? "Plays before the episode" : "Plays after the episode"}
          </DropdownMenuLabel>
          {value && canPlay && (
            <DropdownMenuItem onSelect={() => setPlaying(true)} data-testid={`bookend-${lower}-play`}>
              <Play className="mr-2 h-4 w-4" /> Play
            </DropdownMenuItem>
          )}
          {same && (
            <DropdownMenuItem onSelect={() => !isSame && onChange(same)} data-testid={`bookend-${lower}-same`}>
              <Check className={`mr-2 h-4 w-4 ${isSame ? "text-[#053877] dark:text-[#8fb5e8]" : "opacity-0"}`} /> Same as last episode
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => input.current?.click()} data-testid={`bookend-${lower}-upload`}>
            <Upload className="mr-2 h-4 w-4" /> Upload a video
          </DropdownMenuItem>
          {aiOk && (
            <DropdownMenuItem onSelect={() => { window.location.href = VOICED_SETTINGS; }} data-testid={`bookend-${lower}-ai`}>
              <Sparkles className="mr-2 h-4 w-4" /> {v ? "Make a new one with AI" : "Make one with AI"}
            </DropdownMenuItem>
          )}
          {value && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onChange(null)} className="text-destructive focus:text-destructive" data-testid={`bookend-${lower}-remove`}>
                <Trash2 className="mr-2 h-4 w-4" /> Remove
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {value && (
        // Always showing (a phone has no hover), a 24px target in the tile's top right. White: the tile is navy.
        <button type="button" onClick={() => onChange(null)} className="absolute right-0 top-0 flex h-6 w-6 items-center justify-center rounded-tr-lg text-white/90 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F0A71F]" aria-label={`Remove the ${lower} from this episode`} data-testid={`bookend-${lower}-x`}>
          <X className="h-3.5 w-3.5" strokeWidth={2.5} />
        </button>
      )}
      </div>
      )}
      {playing && value && <BookendPlayer label={label} value={value} voiced={v} onClose={() => setPlaying(false)} />}
    </>
  );
}

/** Play: the made intro or outro when there is one; before the worker has made it, the card with the music under it. */
function BookendPlayer({ label, value, voiced, onClose }: { label: "Intro" | "Outro"; value: Bookend; voiced: VoicedInfo | null; onClose: () => void }) {
  const lower = label.toLowerCase();
  const made = isVoiced(value) ? (label === "Intro" ? voiced?.introUrl : voiced?.outroVideoUrl || voiced?.outroUrl) : value.url;
  const waiting = isVoiced(value) && label === "Intro" && !voiced?.introUrl;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl" data-testid={`bookend-${lower}-player`}>
        <DialogHeader>
          <DialogTitle>Your {lower}</DialogTitle>
          <DialogDescription>
            {waiting
              ? `${voiced?.voiceName || "Your voice"} reads it over your music when you save the episode. Here's your card and music until then.`
              : `${value.name}, as it plays ${label === "Intro" ? "before" : "after"} the episode.`}
          </DialogDescription>
        </DialogHeader>
        {waiting ? (
          <div className="space-y-2">
            {voiced?.cardUrl && <img src={voiced.cardUrl} alt={`Your ${lower} card`} className="w-full rounded-lg border border-border" />}
            {voiced?.musicUrl && <audio src={voiced.musicUrl} controls autoPlay className="w-full" data-testid={`bookend-${lower}-music`} />}
            {voiced?.introText && <p className="text-sm text-muted-foreground">"{voiced.introText}"</p>}
          </div>
        ) : made ? (
          /\.(mp3|m4a|wav|aac)(\?|$)/i.test(made)
            ? <audio src={made} controls autoPlay className="w-full" />
            : <video src={made} controls autoPlay playsInline className="aspect-video w-full rounded-lg bg-black" />
        ) : (
          <p className="text-sm text-muted-foreground">This {lower} plays in the saved episode.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
