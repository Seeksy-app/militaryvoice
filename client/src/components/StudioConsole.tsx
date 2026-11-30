import { useEffect, useMemo, useRef, useState } from "react";
import { showClock } from "@shared/showClock";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { PlatformIcon, platformBackground } from "@/components/SocialIcons";
import type { PublicDestination, SocialPlatform } from "@shared/schema";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useProducerRoom, type ProducerFeed } from "@/hooks/use-producer-room";
import { Destinations } from "@/components/Destinations";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ProducerChat, useGreenRoomWaiting } from "@/components/ProducerDesk";
import { StudioHostBar, MichaelChat, useTeamUnread } from "@/components/StudioHostBar";
import { StageGrid, youtubeId, clockText, type StageTile } from "@/components/StageView";
import { MediaLibrary, type MediaItem } from "@/components/MediaLibrary";
import { SceneRail, SHOW_ZONE, type SceneSpec } from "@/components/SceneRail";
import { StagePreflight } from "@/components/StagePreflight";
import { StudioRail, Hint } from "@/components/StudioRail";
import { stageMetaFromStudio } from "@shared/stageMeta";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { STUDIO_STATUSES, LOGO_CORNERS, type StudioRow, type StudioParticipantRow, type RunItemRow, type SignupRow, type SceneRow } from "@shared/schema";
import { formatTimeInZone } from "@/lib/schedule";
import { NewVersionBar } from "@/components/NewVersionBar";
import { MonitorPlay, Users, Headphones, Mic, MicOff, Video, VideoOff, ArrowUp, ArrowDown, X, PlayCircle, Radio, Copy, AlertTriangle, Clock, Disc, Pause, Play, Square, Signal, Cable, Trash2, Check, Upload, Volume2, VolumeX, Film, Image as ImageIcon, Clapperboard, ListOrdered, Plus, Maximize2, Minimize2, LogOut, ChevronDown, Settings2, Timer, Loader2, Sparkles, MessagesSquare } from "lucide-react";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

interface Props {
  /** Limit to one event's studios (the event dashboard); omit for every studio. */
  eventId?: number;
  /**
   * "event": only the event's own studio is offered. "room": only rooms (the
   * one-off spaces), never an event studio. Omit for the old everything list.
   */
  kind?: "event" | "room";
  /** Pin the console to one studio/room; the picker is hidden and nothing can drift it. */
  fixedStudioId?: number;
  /** In a room: "Leave the room" takes you back to the list. */
  onLeave?: () => void;
  /** The studio host's page: the four big buttons across the top. */
  simple?: boolean;
  /** Who's looking (their own sign-in), so their hand-offs say "That's you". */
  viewerEmail?: string;
  /** A podcaster's own studio: no "We'll be right back" button. */
  personal?: boolean;
  adminGet: <T>(path: string) => Promise<T>;
  adminSend: (method: string, path: string, body?: unknown) => Promise<Response>;
  /**
   * "live" is the control surface you use on air — one frame, never scrolls.
   * "set" is everything you decide beforehand. They're separate tabs because
   * mid-show is the worst possible time to be scrolling for a button.
   */
  view: "live" | "set";
}

type Participant = StudioParticipantRow & { present: boolean; isHost?: boolean; photoUrl?: string };
interface StudioPayload {
  studio: StudioRow;
  participants: Participant[];
}


/** Live camera thumbnail for one participant, or their initials if they
 *  haven't published yet. Muted: the control room monitors on the stage feed,
 *  not by playing every green-room mic at once. */
const SOCIAL: SocialPlatform[] = ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"];
/** A destination's badge: the network's own mark when we have one, a signal icon otherwise. */
function DestIcon({ platform }: { platform: string }) {
  const p = platform.toLowerCase() as SocialPlatform;
  if (SOCIAL.includes(p)) {
    return (
      <span className="flex h-5 w-5 items-center justify-center rounded-full text-white" style={{ background: platformBackground(p) }} title={platform}>
        <PlatformIcon platform={p} className="h-3 w-3" />
      </span>
    );
  }
  return (
    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-white" title={platform}>
      <Signal className="h-3 w-3" />
    </span>
  );
}

function FeedThumb({ feed, initials, fill, photo }: { feed?: ProducerFeed; initials: string; fill?: boolean; photo?: string }) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !feed?.video) return;
    feed.video.attach(el);
    return () => {
      feed.video?.detach(el);
    };
  }, [feed?.video]);

  return (
    <div
      className={
        fill
          ? "absolute inset-0 overflow-hidden bg-[#053877]"
          : "relative h-11 w-[74px] shrink-0 overflow-hidden rounded-lg bg-[#053877]"
      }
    >
      {feed?.video ? (
        <video ref={ref} autoPlay playsInline muted className="h-full w-full object-contain" />
      ) : (
        photo ? (
          // Camera off: their picture rather than a black circle.
          <img src={photo} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-sm font-bold text-white">{initials}</div>
        )
      )}
    </div>
  );
}

/** One control on the live deck. Icon over label, so the row scans at a glance. */
/** A running break clock, in the producer's own bar, with the way out of it. */
function CountdownChip({ endsAt, label, onClear }: { endsAt: number; label: string; onClear: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const done = left <= 0;
  return (
    <span
      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
        done ? "bg-[#ED1C24] text-white" : "bg-[#F0A71F] text-[#1a1200]"
      }`}
      data-testid="chip-countdown"
    >
      <Timer className="h-4 w-4" />
      <span className="tabular-nums font-bold">{clockText(left)}</span>
      <span className="max-w-[10rem] truncate opacity-80">{done ? "clock at zero" : label}</span>
      <button
        type="button"
        onClick={onClear}
        className="rounded-full bg-black/20 px-2 py-0.5 text-[11px] font-semibold hover:bg-black/35"
        data-testid="button-clear-countdown"
      >
        Clear
      </button>
    </span>
  );
}

/**
 * Who is waiting, as faces, in the bar above the stage.
 *
 * The green room used to take the bottom half of the left rail — the same rail
 * the scenes live in. On a 146-scene marathon that is the wrong trade: a
 * producer looks at the rail constantly and at the waiting list occasionally.
 * Up here it costs one row, the face is the thing you recognise anyway, and
 * the whole rail goes to scenes.
 */
function GreenRoomStrip({
  people,
  feeds,
  stageFull,
  maxOnStage,
  roomConnected,
  onStage,
}: {
  people: Participant[];
  feeds: Map<string, ProducerFeed>;
  stageFull: boolean;
  maxOnStage: number;
  roomConnected: boolean;
  onStage: (id: number, state: "On stage" | "Green room") => void;
}) {
  // Empty is the normal state for most of a show, so it says so in a tooltip
  // rather than spending a pill on it.
  if (people.length === 0) {
    return (
      <span
        className="flex h-8 w-8 items-center justify-center rounded-lg text-white/35"
        title="Green room empty — nobody waiting to come on"
        data-testid="green-room-empty"
      >
        <Users className="h-4 w-4" />
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5" data-testid="green-room-strip">
      <span
        className="flex h-8 items-center gap-1 pl-1 text-[12px] font-bold tabular-nums text-white/55"
        title={`${people.length} guest${people.length === 1 ? "" : "s"} · ${people.filter((p) => p.state === "On stage").length} on stage`}
      >
        <Users className="h-4 w-4" /> {people.length}
      </span>
      <span className="flex items-center gap-1">
        {people.map((p) => {
          const name = p.displayName || "Unnamed";
          // Said in the tooltip rather than on screen: at a glance the ring is
          // enough, and the detail is there when the producer wants it.
          // Order matters, and it was wrong. Somebody who has not joined the
          // media room also reports cam=false, so the "camera not on yet"
          // branch caught them first and sent the producer looking for a
          // camera button on a page that never connected. Not being in the
          // room is the bigger fact and the one with a different fix, so it
          // is tested first.
          const inRoom = feeds.has(`p-${p.id}`);
          const trouble = roomConnected && !inRoom
            ? "hasn't joined the media room — ask them to reload their link"
            : !p.camReady && !p.micReady
              ? "camera not on yet"
              : "";
          const on = p.state === "On stage";
          return (
            <Popover key={p.id}>
              <span className="group relative">
              {/* Their name on hover, at once: the browser's own tooltip waits a second and sometimes never shows. */}
              <span className="pointer-events-none absolute left-1/2 top-full z-50 mt-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-black/90 px-2 py-1 text-[11px] font-semibold text-white shadow-lg group-hover:block">{name}</span>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  title={`${name} — ${on ? "on stage" : "off stage"}${trouble ? ` · ${trouble}` : ""}`}
                  className={`relative h-8 w-8 shrink-0 overflow-hidden rounded-full ring-2 transition-transform hover:scale-105 ${
                    on ? "ring-emerald-400" : "ring-[#ED1C24]"
                  }`}
                  data-testid={`green-room-avatar-${p.id}`}
                >
                  <FeedThumb feed={feeds.get(`p-${p.id}`)} initials={name.slice(0, 2).toUpperCase()} photo={p.photoUrl} fill />
                </button>
              </PopoverTrigger>
              </span>
              <PopoverContent align="start" className="w-60 p-3">
                <p className="truncate text-sm font-semibold">{name}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  {p.camReady ? <Video className="h-3 w-3 text-emerald-600" /> : <VideoOff className="h-3 w-3 text-destructive" />}
                  {p.micReady ? <Mic className="h-3 w-3 text-emerald-600" /> : <MicOff className="h-3 w-3 text-destructive" />}
                  {on ? "On stage" : trouble || "Off stage · ready to come on"}
                </p>
                {on ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3 w-full gap-1.5 rounded-full"
                    onClick={() => onStage(p.id, "Green room")}
                    data-testid={`button-live-down-${p.id}`}
                  >
                    <ArrowDown className="h-3 w-3" /> Take off stage
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="mt-3 w-full gap-1.5 rounded-full"
                    disabled={stageFull}
                    title={stageFull ? `Stage is full at ${maxOnStage}` : undefined}
                    onClick={() => onStage(p.id, "On stage")}
                    data-testid={`button-live-up-${p.id}`}
                  >
                    <ArrowUp className="h-3 w-3" /> Bring on stage
                  </Button>
                )}
              </PopoverContent>
            </Popover>
          );
        })}
      </span>
    </span>
  );
}

/**
 * The layouts under the programme, as Restream has them — the same six, in
 * the same order, on the same keys (Shift+1 to Shift+6). One press, on air.
 */
const LAYOUTS: { key: string; label: string; icon: React.ReactNode }[] = [
  { key: "showtime", label: "Showtime", icon: <span className="relative block h-full w-full"><span className="absolute left-[8%] top-[14%] h-[72%] w-[56%] rounded-[2px] bg-current" /><span className="absolute left-[52%] top-[30%] h-[44%] w-[34%] rounded-[2px] bg-current ring-2 ring-[#1b2140]" /></span> },
  { key: "contain", label: "Contain", icon: <span className="flex h-full w-full items-center gap-[3px] px-[8%]"><span className="h-[40%] flex-1 rounded-[2px] bg-current" /><span className="h-[40%] flex-1 rounded-[2px] bg-current" /></span> },
  { key: "cover", label: "Cover", icon: <span className="flex h-full w-full gap-[3px] px-[8%] py-[14%]"><span className="flex-1 rounded-[2px] bg-current" /><span className="flex-1 rounded-[2px] bg-current" /></span> },
  { key: "sidebar", label: "Sidebar", icon: <span className="flex h-full w-full gap-[3px] px-[8%] py-[14%]"><span className="flex-[3] rounded-[2px] bg-current" /><span className="flex-1 rounded-[2px] bg-current" /></span> },
  { key: "pip", label: "Picture-in-Picture", icon: <span className="relative block h-full w-full px-[8%] py-[14%]"><span className="block h-full w-full rounded-[2px] bg-current" /><span className="absolute bottom-[10%] right-[5%] h-[22%] w-[18%] rounded-[1px] bg-current ring-2 ring-[#1b2140]" /></span> },
  { key: "thumbnails", label: "Thumbnails", icon: <span className="flex h-full w-full items-center gap-[3px] px-[8%] py-[14%]"><span className="h-full flex-[5] rounded-[2px] bg-current" /><span className="h-[22%] flex-1 rounded-[1px] bg-current" /></span> },
  { key: "row3", label: "Three across", icon: <span className="flex h-full w-full items-center gap-[2px] px-[6%]"><span className="h-[36%] flex-1 rounded-[2px] bg-current" /><span className="h-[36%] flex-1 rounded-[2px] bg-current" /><span className="h-[36%] flex-1 rounded-[2px] bg-current" /></span> },
  { key: "ou1", label: "1 over 1", icon: <span className="flex h-full w-full flex-col items-center justify-center gap-[2px] py-[10%]"><span className="h-[42%] w-[40%] rounded-[1px] bg-current" /><span className="flex h-[30%] w-[40%] gap-[2px]"><span className="flex-1 rounded-[1px] bg-current" /></span></span> },
  { key: "ou2", label: "1 over 2", icon: <span className="flex h-full w-full flex-col items-center justify-center gap-[2px] py-[10%]"><span className="h-[42%] w-[40%] rounded-[1px] bg-current" /><span className="flex h-[30%] w-[60%] gap-[2px]"><span className="flex-1 rounded-[1px] bg-current" /><span className="flex-1 rounded-[1px] bg-current" /></span></span> },
  { key: "ou3", label: "1 over 3", icon: <span className="flex h-full w-full flex-col items-center justify-center gap-[2px] py-[10%]"><span className="h-[42%] w-[40%] rounded-[1px] bg-current" /><span className="flex h-[30%] w-[80%] gap-[2px]"><span className="flex-1 rounded-[1px] bg-current" /><span className="flex-1 rounded-[1px] bg-current" /><span className="flex-1 rounded-[1px] bg-current" /></span></span> },
  { key: "sq", label: "Squares (up to 10)", icon: <span className="flex h-full w-full flex-col items-center justify-center gap-[2px] py-[12%]"><span className="flex h-[38%] w-[56%] gap-[2px]"><span className="flex-1 rounded-[1px] bg-current" /><span className="flex-1 rounded-[1px] bg-current" /></span><span className="flex h-[38%] w-[80%] gap-[2px]"><span className="flex-1 rounded-[1px] bg-current" /><span className="flex-1 rounded-[1px] bg-current" /><span className="flex-1 rounded-[1px] bg-current" /></span></span> },
  { key: "grid4", label: "Four squares", icon: <span className="grid h-full w-full grid-cols-2 grid-rows-2 gap-[2px] px-[14%] py-[12%]"><span className="rounded-[1px] bg-current" /><span className="rounded-[1px] bg-current" /><span className="rounded-[1px] bg-current" /><span className="rounded-[1px] bg-current" /></span> },
];

function LayoutBar({ layout, onLayout }: { layout: string; onLayout: (v: string) => void }) {
  // Shift+1…6, as in Restream. e.code, because Shift turns the key into "!".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      const m = /^Digit([1-8])$/.exec(e.code);
      if (!m) return;
      e.preventDefault();
      onLayout(LAYOUTS[Number(m[1]) - 1].key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onLayout]);

  return (
    <div className="flex shrink-0 items-center justify-center gap-2 bg-black px-3 pb-3 pt-1" data-testid="layout-bar">
      {LAYOUTS.map((l, i) => (
        <Tooltip key={l.key}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`${l.label} (Shift ${i + 1})`}
              onClick={() => onLayout(l.key)}
              className={`h-10 w-[4.5rem] rounded-md border-2 bg-[#1b2140] transition-colors ${
                layout === l.key ? "border-[#3B82F6] text-white/80" : "border-transparent text-white/30 hover:text-white/60"
              }`}
              data-testid={`button-layout-${l.key}`}
            >
              {l.icon}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-center">
            <span className="block text-xs font-semibold">{l.label}</span>
            <span className="mt-0.5 block text-[11px] opacity-70">
              Press <kbd className="rounded bg-black/20 px-1 font-semibold">SHIFT</kbd> <kbd className="rounded bg-black/20 px-1 font-semibold">{i + 1}</kbd>
            </span>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/**
 * The hosts and co-hosts, on the right of the bar: a face each, ringed green
 * while they are on stage and red while they are off (during a guest's segment or
 * a sponsor video). Off means back in the green room, still connected, not on
 * the programme; one tap brings them back.
 */
function HostSeats({
  hosts,
  feeds,
  stageFull,
  onState,
}: {
  hosts: Participant[];
  feeds: Map<string, ProducerFeed>;
  stageFull: boolean;
  onState: (id: number, state: "On stage" | "Green room") => void;
}) {
  if (hosts.length === 0) return null;
  return (
    <span className="mr-1 flex items-center gap-1.5 border-r border-white/15 pr-3" data-testid="host-seats">
      <span className="hidden text-[10px] font-bold uppercase tracking-[0.14em] text-white/45 xl:block">{hosts.length > 1 ? "Hosts" : "Host"}</span>
      {hosts.map((p) => {
        const name = p.displayName || "Host";
        const on = p.state === "On stage";
        return (
          <Popover key={p.id}>
            <PopoverTrigger asChild>
              <button
                type="button"
                title={`${name}${p.displayTitle ? ` · ${p.displayTitle}` : ""} — ${on ? "on stage" : "off stage, no audio on air"}`}
                className={`relative h-9 w-9 shrink-0 overflow-hidden rounded-full ring-2 transition hover:scale-105 ${on ? "ring-emerald-400" : "ring-[#ED1C24]"}`}
                data-testid={`host-seat-${p.id}`}
              >
                <FeedThumb feed={feeds.get(`p-${p.id}`)} initials={name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()} photo={p.photoUrl} fill />
                {on ? (
                  <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#000741]" />
                ) : (
                  // Off stage: nothing of theirs reaches the broadcast, said on their face.
                  <span className="absolute inset-0 flex items-end justify-center bg-black/45 pb-0.5" aria-label="No audio on air" data-testid={`host-seat-muted-${p.id}`}>
                    <VolumeX className="h-3.5 w-3.5 text-white drop-shadow" />
                  </span>
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60 p-3">
              <p className="truncate text-sm font-semibold">{name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {p.displayTitle || "Host"} · {on ? "on stage" : "off stage, in the green room"}
              </p>
              <Button
                size="sm"
                variant={on ? "outline" : "default"}
                className="mt-3 w-full gap-1.5 rounded-full"
                disabled={!on && stageFull}
                onClick={() => onState(p.id, on ? "Green room" : "On stage")}
                data-testid={`button-host-seat-${p.id}`}
              >
                {on ? <><ArrowDown className="h-3 w-3" /> Step off stage</> : <><ArrowUp className="h-3 w-3" /> Bring on stage</>}
              </Button>
            </PopoverContent>
          </Popover>
        );
      })}
    </span>
  );
}

/**
 * One icon in the top bar. No word underneath — the bar is the thing that was
 * eating the room, and "No standby clip set" spelled out in 11px told a
 * producer nothing they could act on anyway. The tooltip says it in full.
 */
function BarButton({
  icon: Icon,
  label,
  onClick,
  active,
  amber,
  disabled,
  testId,
}: {
  icon: typeof Disc;
  label: string;
  onClick: () => void;
  active?: boolean;
  amber?: boolean;
  disabled?: boolean;
  testId: string;
}) {
  return (
    <Hint label={label} side="bottom">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={!!active}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-35 ${
          active
            ? amber
              ? "bg-[#F0A71F] text-[#1a1200]"
              : "bg-[#ED1C24] text-white"
            : "text-white/60 hover:bg-white/10 hover:text-white"
        }`}
        data-testid={testId}
      >
        <Icon className="h-4 w-4" />
      </button>
    </Hint>
  );
}

function DeckButton({
  icon: Icon,
  label,
  onClick,
  active,
  amber,
  testId,
}: {
  icon: typeof Disc;
  label: string;
  onClick: () => void;
  active?: boolean;
  amber?: boolean;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={!!active}
      // Icon above, word underneath, the way every conference deck does it.
      // Side-by-side at this size made a row of pills of different widths that
      // moved as their labels changed — "Mute stage" becoming "Stage muted"
      // shifted everything beside it, which is the last thing you want under
      // the hand of somebody cutting a live show.
      className={`flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none transition-colors ${
        active
          ? amber
            ? "bg-[#F0A71F] text-[#1a1200]"
            : "bg-[#ED1C24] text-white"
          : "text-white/70 hover:bg-white/10 hover:text-white"
      }`}
      data-testid={testId}
    >
      <Icon className="h-5 w-5" />
      <span className="w-full truncate text-center">{label}</span>
    </button>
  );
}

/**
 * Says when the rendered standby clip no longer matches the lineup.
 *
 * Everything else on the public side rebuilds itself from the database. The
 * clip cannot: it is an encoded file with the faces burnt into it, so a host
 * who signs up after it was made is simply absent from the card inviting
 * people to watch them. That happened for weeks with the last one, and nothing
 * in the product said so — you would find out by watching your own pre-show
 * and counting.
 */
function StandbyFreshness({ adminGet, eventId }: { adminGet: <T>(path: string) => Promise<T>; eventId?: number }) {
  const { data } = useQuery<{
    lineup: number;
    build: { shows?: number; builtAt?: string; music?: string } | null;
    stale: boolean;
  }>({
    queryKey: ["/api/admin/standby-build", eventId ?? 0],
    queryFn: () => adminGet(`/api/admin/standby-build?eventId=${eventId ?? ""}`),
    staleTime: 60_000,
  });
  if (!data?.build) return null;

  const { build, lineup, stale } = data;
  const built = build.builtAt ? new Date(build.builtAt).toLocaleDateString() : "";
  const cmd = "npx tsx scripts/build-standby.ts --music media/standby-bed.mp3 --upload";

  return (
    <div
      className={`mt-3 rounded-xl border p-3 text-xs ${
        stale ? "border-[#F0A71F]/60 bg-[#F0A71F]/10" : "border-border bg-muted/30"
      }`}
      data-testid="panel-standby-freshness"
    >
      {stale ? (
        <>
          <p className="font-semibold text-foreground">
            The pre-event card is showing {build.shows} shows — the lineup now has {lineup}.
          </p>
          <p className="mt-1 text-muted-foreground">
            The faces are rendered into the file, so it can't update itself. Rebuild and it goes live in about twenty
            seconds:
          </p>
          <code className="mt-2 block overflow-x-auto rounded bg-background px-2 py-1.5 font-mono text-[11px]">
            {cmd}
          </code>
        </>
      ) : (
        <p className="text-muted-foreground">
          Pre-event card is current — {build.shows} shows, built {built}
          {build.music ? ` · ${build.music}` : ""}.
        </p>
      )}
    </div>
  );
}

export function StudioConsole({ adminGet, adminSend, view, eventId, kind, fixedStudioId, onLeave, simple = false, viewerEmail, personal = false }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  // Eastern, like the cards on air: a producer in Pacific read 9:55 next to
  // "Up next 1:00 PM ET" and thought a show had gone missing.
  const zone = SHOW_ZONE;
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [fallbackLabel, setFallbackLabel] = useState<string | null>(null);

  // Which room we're looking at. Remembered per browser so a refresh mid-show
  // doesn't drop you back into the wrong studio. The console only uses it once it is
  // one of this event's studios (studioId below).
  const [pickedId, setPickedId] = useState<number | null>(() => {
    if (fixedStudioId) return fixedStudioId;
    const v = Number(localStorage.getItem("mv_admin_studio"));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const [renaming, setRenaming] = useState<string | null>(null);
  // Setup is a form you scroll. Live is a control surface that must never
  // scroll — once you're on air you can't go hunting for a button.
  const isLive = view === "live";
  // The destinations form, from the To menu (the event studio has no Set view to find it in).
  const [destDialog, setDestDialog] = useState(false);
  // Go live counts down 5 to 1 first, so the room is ready when the red light comes on.
  const [goCount, setGoCount] = useState<number | null>(null);
  const goRun = useRef<(() => void) | null>(null);
  const goLiveIn5 = (run: () => void) => { goRun.current = run; setGoCount(5); };
  useEffect(() => {
    if (goCount === null) return;
    if (goCount === 0) { const run = goRun.current; goRun.current = null; setGoCount(null); run?.(); return; }
    const t = setTimeout(() => setGoCount((n) => (n === null ? null : n - 1)), 1000);
    return () => clearTimeout(t);
  }, [goCount]);
  // After the show: the recording goes up to the cloud, then shows in Recordings & clips.
  const [savingSince, setSavingSince] = useState<number | null>(null);
  const savedRecs = useQuery<{ id: number; studioId: number; status: string; startedAt: string; endedAt: string | null }[]>({
    queryKey: ["/api/admin/recordings", "saving", eventId ?? 0],
    queryFn: () => adminGet(`/api/admin/recordings${eventId ? `?eventId=${eventId}` : ""}`),
    enabled: savingSince !== null,
    refetchInterval: savingSince !== null ? 10_000 : false,
  });
  const scenesLocked = useQuery<{ locked: boolean }>({
    queryKey: ["/api/admin/scenes/lock"],
    queryFn: () => adminGet("/api/admin/scenes/lock"),
  });
  const standbyLoops = useQuery<{ current: string; loops: { label: string; url: string }[] }>({
    queryKey: ["/api/admin/studio/standby-loops", fixedStudioId ?? eventId ?? 0],
    queryFn: () => adminGet(`/api/admin/studio/standby-loops${fixedStudioId ? `?studioId=${fixedStudioId}` : ""}`),
    enabled: view === "live" && kind !== "room",
    staleTime: 60_000,
  });
  // The stage monitor is a rule, not a button. You want to hear the show; you
  // never want to hear it while you are the one making it, because that is
  // your own voice back at you half a second late. So it follows where you
  // are, and the Listen toggle that used to get this wrong is gone.

  /**
   * Another console open in this browser, publishing.
   *
   * Two studio tabs both live on the same microphone is a feedback loop: your
   * voice goes into one room, comes out of the other tab's speakers, and back
   * into the mic. It sounds like the room is broken and the cause is invisible
   * — nothing on either screen mentions the other tab. A BroadcastChannel is
   * enough to notice, because the tabs are in the same browser by definition.
   */
  const [otherConsole, setOtherConsole] = useState<string>("");

  const [mediaPicker, setMediaPicker] = useState<null | "image" | "video" | "all" | "presentations">(null);
  const [sceneName, setSceneName] = useState("");
  const [presName, setPresName] = useState("");
  const [presFiles, setPresFiles] = useState<FileList | null>(null);
  const [presUploading, setPresUploading] = useState(false);
  const [presSlideIdx, setPresSlideIdx] = useState<Record<number, number>>({});
  const [stageMuted, setStageMuted] = useState(false);
  // The studio takes the whole window by default. Site nav, the logo, the
  // sign-in, the dashboard heading and the tabs are all noise when you're
  // running a show, and the padding around them was costing the stage width.
  const [focus, setFocus] = useState(view === "live");

  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocus(false);
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [focus]);

  const { data: studios, isFetched: studiosFetched } = useQuery<(StudioRow & { isPrimary: boolean; eventName?: string })[]>({
    // Every studio, whatever event it belongs to — a rehearsal room shows up
    // next to the live one.
    queryKey: ["/api/admin/studios", eventId ?? "all"],
    queryFn: () => adminGet(eventId ? `/api/admin/studios?eventId=${eventId}` : "/api/admin/studios?all=1"),
  });
  const visibleStudios = (studios ?? []).filter((x) => (kind === "event" ? x.isPrimary : kind === "room" ? !x.isPrimary : true));
  // The studio this console runs: its fixed one, or the remembered pick only when it belongs to the
  // event in the address. A studio remembered from another event is never sent (PM, 30 Nov).
  const studioId: number | null = fixedStudioId ?? (pickedId && visibleStudios.some((x) => x.id === pickedId) ? pickedId : null);
  // Nothing about the studio is asked until we know which one it is.
  const studioReady = !!fixedStudioId || studiosFetched;

  const pick = (id: number | null) => {
    if (fixedStudioId) return;
    setPickedId(id);
    if (id) localStorage.setItem("mv_admin_studio", String(id));
    else localStorage.removeItem("mv_admin_studio");
    queryClient.removeQueries({ queryKey: ["/api/admin/studio"] });
  };

  // Every call names its studio, or its event when no studio is picked; never "whatever is featured".
  const q = studioId ? `?studioId=${studioId}` : eventId ? `?eventId=${eventId}` : "";
  // The run of show belongs to the event; a room without one asks by its studio.
  const rosQ = eventId ? `?eventId=${eventId}` : studioId ? `?studioId=${studioId}` : "";
  const rosKey = eventId ?? `s${studioId ?? 0}`;

  const studioQ = useQuery<StudioPayload>({
    queryKey: ["/api/admin/studio", studioId],
    queryFn: () => adminGet<StudioPayload>(`/api/admin/studio${q}`),
    enabled: studioReady,
    refetchInterval: 4000,
  });
  const { data } = studioQ;
  // Once the console must name its event, a call without one answers this: show the picker instead.
  const mustPick = studioQ.error?.message === "Pick an event.";
  const { data: runItems } = useQuery<RunItemRow[]>({
    queryKey: ["/api/admin/run-of-show", rosKey],
    queryFn: () => adminGet<RunItemRow[]>(`/api/admin/run-of-show${rosQ}`),
    enabled: studioReady,
  });

  // Live pictures for the green room, when the event has a media layer.
  const [onCamera, setOnCamera] = useState(false);
  const {
    status: roomStatus,
    feeds,
    camOn,
    micOn,
    toggleCam,
    toggleMic,
    selfKey,
    level,
    micTrack,
    devices,
    activeDevice,
    switchDevice,
  } = useProducerRoom({ enabled: isLive, adminSend, studioId, publish: onCamera, displayName: "Host" });

  const studio = data?.studio;

  /**
   * Paused: the standby card is up and the stage is muted.
   *
   * Not a state of its own — it is the two things a producer does by hand when
   * they need to hold, and reading it back off those two flags means nothing
   * can disagree with reality. A separate "paused" column could say paused
   * while the stage was live, which is the one mistake worth designing out.
   */
  const paused = Boolean(studio?.fallbackPlaying) && stageMuted;
  // Pressed here, standby shows on the monitor even in rehearsal. Without
  // this the off-air monitor kept showing the taken scene, so the button
  // looked dead while the clip was in fact rolling for the audience.
  const [standbyRolled, setStandbyRolled] = useState(false);
  useEffect(() => {
    if (!studio?.fallbackPlaying) setStandbyRolled(false);
  }, [studio?.fallbackPlaying]);
  const present = (data?.participants ?? []).filter((p) => p.present);
  const onStage = present.filter((p) => p.state === "On stage");
  // The bar always shows everyone in the room, on stage or off — green ring
  // on stage, red off. Hosts and co-hosts sit on the right (they run the
  // show); guests on the left.
  const hostSeats = present.filter((p) => p.isHost);
  const guests = present.filter((p) => !p.isHost);
  /**
   * The producer's own participant row.
   *
   * Turning your camera on publishes you into the room but leaves you in the
   * green room like anybody else, and the only way onto the stage was pressing
   * On beside your own name in a list you are not looking at — so a producer
   * could go live, record for seven minutes and capture nothing but the idle
   * card, with their camera on the whole time.
   */
  const me = selfKey ? present.find((p) => p.clientKey === selfKey) : undefined;
  const meOnStage = me?.state === "On stage";

  /**
   * Hearing yourself, the way a mixer does it.
   *
   * The stage monitor is a network round trip — up to LiveKit, mixed, back
   * down — so your own voice arrives about a second late. Delayed like that it
   * does not read as monitoring, it disrupts your speech, and the instinct is
   * to call the room broken. This plays the microphone straight back on the
   * machine it came from: no server, no mix, just the local audio path.
   *
   * Off by default and headphones-only on purpose. Through speakers it is a
   * loop, which is the exact problem it exists to solve.
   */
  const [hearSelf, setHearSelf] = useState(false);
  const gateRaf = useRef(0);
  useEffect(() => {
    if (!hearSelf || !micTrack || !micOn) return;
    // Web Audio, not an <audio> element. An element buffers for smooth
    // playback, which is right for a stream off the network and wrong for
    // your own voice — the buffer is pure added delay on a path that has
    // nowhere to go. Routing the source straight at the destination, with
    // interactive latency asked for explicitly, is the shortest path the
    // browser offers.
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext({ latencyHint: "interactive" });
      const src = ctx.createMediaStreamSource(new MediaStream([micTrack]));

      // Gated, the way a mixer's monitor is. Monitoring plays whatever the
      // microphone hears, and between words that is the room — a fan, a
      // keyboard, the street. Opening only while you are actually speaking
      // leaves your voice and drops the rest, which is the difference between
      // a monitor you can leave on and one you switch off in irritation.
      const gate = ctx.createGain();
      gate.gain.value = 0;
      const watch = ctx.createAnalyser();
      watch.fftSize = 512;
      src.connect(watch);
      src.connect(gate);
      gate.connect(ctx.destination);

      const buf = new Uint8Array(watch.frequencyBinCount);
      let raf = 0;
      const OPEN = 0.05; // below this is room tone, not speech
      const tick = () => {
        watch.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
        const speaking = peak / 64 > OPEN;
        // Quick to open so no syllable is clipped, slow to close so the tail
        // of a word is not chopped off.
        const now = ctx!.currentTime;
        gate.gain.cancelScheduledValues(now);
        gate.gain.setTargetAtTime(speaking ? 1 : 0, now, speaking ? 0.01 : 0.12);
        raf = requestAnimationFrame(tick);
      };
      tick();
      gateRaf.current = raf;
      // Moving off an <audio> element for latency cost the speaker routing
      // with it: a bare AudioContext plays to the system default and ignores
      // the device you picked. So the monitor came out of the laptop while
      // the picker said Bluetooth. setSinkId puts it back where you asked.
      const out = activeDevice["audiooutput"];
      const withSink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
      if (out && typeof withSink.setSinkId === "function") void withSink.setSinkId(out).catch(() => {});
      void ctx.resume().catch(() => {});
    } catch {
      /* no audio context — the toggle simply does nothing */
    }
    return () => {
      cancelAnimationFrame(gateRaf.current);
      void ctx?.close().catch(() => {});
    };
  }, [hearSelf, micTrack, micOn, activeDevice]);
  const stale = (data?.participants ?? []).filter((p) => !p.present);

  // What the control room should be doing right now, and next.
  const { current, next } = useMemo(() => {
    const timed = (runItems ?? []).filter((r) => r.startAtUtc).sort((a, b) => a.startAtUtc.localeCompare(b.startAtUtc));
    const now = Date.now();
    let cur: RunItemRow | undefined;
    let nxt: RunItemRow | undefined;
    for (const r of timed) {
      const t = new Date(r.startAtUtc).getTime();
      if (t <= now) cur = r;
      else {
        nxt = r;
        break;
      }
    }
    return { current: cur, next: nxt };
  }, [runItems]);

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["/api/admin/studio", studioId] });
  }

  const patchStudio = useMutation({
    mutationFn: async (patch: Record<string, unknown>) => adminSend("PATCH", "/api/admin/studio", { ...patch, studioId }),
    onSuccess: () => {
      refresh();
      // The picker reads names from its own query; a rename has to reach it too.
      queryClient.invalidateQueries({ queryKey: ["/api/admin/studios"] });
    },
    onError: (e: Error) => toast({ title: "Couldn't update the studio", description: e.message, variant: "destructive" }),
  });

  // Stable, so the Shift+1…6 listener isn't torn down on every poll.
  const patchRef = useRef<(v: Record<string, unknown>) => void>(() => {});
  patchRef.current = (v) => patchLook(v);

  /**
   * "You made changes — save them to the scene?"
   *
   * A scene carries its own look (layout and background), and taking it puts
   * that look up. Changing the look while a scene is on air changes only what
   * is up now; this remembers the change so the producer can keep it on the
   * scene or put it back, and warns before the tab is closed on it.
   */
  type Look = { stageLayout: string; backgroundUrl: string; backgroundVisible: boolean };
  const [lookDirty, setLookDirty] = useState<{ sceneId: number; before: Look; after: Look } | null>(null);
  function patchLook(pch: Record<string, unknown>) {
    const touches = ["stageLayout", "backgroundUrl", "backgroundVisible"].some((k) => k in pch);
    const sceneId = studio?.currentSceneId ?? 0;
    if (touches && sceneId && studio) {
      const now: Look = { stageLayout: studio.stageLayout, backgroundUrl: studio.backgroundUrl, backgroundVisible: studio.backgroundVisible };
      setLookDirty((d) => {
        const before = d && d.sceneId === sceneId ? d.before : now;
        const base = d && d.sceneId === sceneId ? d.after : now;
        const after = { ...base, ...(pch as Partial<Look>) };
        const same = after.stageLayout === before.stageLayout && after.backgroundVisible === before.backgroundVisible && (!after.backgroundVisible || after.backgroundUrl === before.backgroundUrl);
        return same ? null : { sceneId, before, after };
      });
    }
    patchStudio.mutate(pch);
  }
  // Asked only on the way out: "You made changes — save them?" A bar during
  // the show was noise; the question matters when the host is leaving.
  const [leaveAsk, setLeaveAsk] = useState(false);
  function leaveNow() {
    setLeaveAsk(false);
    setFocus(false);
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    onLeave?.();
  }
  function saveLook() {
    if (!lookDirty) return;
    const a = lookDirty.after;
    patchScene.mutate({ id: lookDirty.sceneId, patch: { stageLayout: a.stageLayout, backgroundUrl: a.backgroundVisible ? a.backgroundUrl : "none" } });
    setLookDirty(null);
  }
  useEffect(() => {
    if (!lookDirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [lookDirty]);
  const setLayout = useMemo(() => (v: string) => patchRef.current({ stageLayout: v }), []);

  const setState = useMutation({
    mutationFn: async ({ id, state }: { id: number; state: string }) =>
      adminSend("PATCH", `/api/admin/studio/participants/${id}`, { state, studioId }),
    onSuccess: () => refresh(),
    onError: (e: Error) => toast({ title: "Couldn't move them", description: e.message, variant: "destructive" }),
  });

  // "Put me on stage" from the big bar: turn the camera on, wait until you're
  // in the room, then step onto the stage. One press, whatever state you're in.
  const [wantStage, setWantStage] = useState(false);
  useEffect(() => {
    if (!wantStage || !me) return;
    if (!camOn) void toggleCam();
    setState.mutate({ id: me.id, state: "On stage" });
    setWantStage(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantStage, me?.id]);
  const toggleMeOnStage = () => {
    if (meOnStage && me) { setState.mutate({ id: me.id, state: "Green room" }); return; }
    if (!onCamera) setOnCamera(true);
    setWantStage(true);
  };

  const setTitle = useMutation({
    mutationFn: async ({ id, displayTitle }: { id: number; displayTitle: string }) =>
      adminSend("PATCH", `/api/admin/studio/participants/${id}/title`, { displayTitle }),
    onSuccess: () => refresh(),
  });

  const [editingTitle, setEditingTitle] = useState<number | null>(null);
  const [titleDraft, setTitleDraft] = useState("");

  const { data: feeds2 } = useQuery<
    { id: number; ownerEmail: string; displayName: string; url: string; keyHint: string; status: string }[]
  >({
    queryKey: ["/api/admin/ingress"],
    queryFn: () => adminGet("/api/admin/ingress"),
    refetchInterval: 15000,
  });

  const dropIngress = useMutation({
    mutationFn: async (id: number) => adminSend("DELETE", `/api/admin/ingress/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/ingress"] }),
    onError: (e: Error) => toast({ title: "Couldn't remove that feed", description: e.message, variant: "destructive" }),
  });

  // Shares a cache key with <Destinations>, so this is free.
  const { data: scenes } = useQuery<SceneRow[]>({
    queryKey: ["/api/admin/scenes", studioId],
    queryFn: () => adminGet(`/api/admin/scenes${q}`),
    enabled: studioReady,
    // More than one console runs the day (Michael's, a studio host's): a
    // scene added or removed in one reaches the others within half a minute.
    refetchInterval: 30_000,
  });

  type PresSlide = { id: number; slideIndex: number; url: string };
  type Presentation = { id: number; name: string; createdAt: string; slides: PresSlide[] };
  const { data: presData = [], refetch: refetchPres } = useQuery<Presentation[]>({
    queryKey: ["/api/admin/studio/presentations", studioId],
    queryFn: () => adminGet(`/api/admin/studio/presentations?studioId=${studioId}`),
    enabled: !!studioId,
  });

  const putOnStage = useMutation({
    mutationFn: async (body: Record<string, unknown>) =>
      adminSend("POST", "/api/admin/studio/media", { ...body, studioId }),
    onSuccess: () => refresh(),
  });

  async function uploadPresentation(e: React.FormEvent) {
    e.preventDefault();
    if (!presFiles || presFiles.length === 0 || !studioId) return;
    setPresUploading(true);
    try {
      const fd = new FormData();
      fd.append("studioId", String(studioId));
      fd.append("name", presName.trim() || "Presentation");
      for (const f of Array.from(presFiles)) fd.append("slides", f);
      const res = await fetch("/api/admin/studio/presentations", { method: "POST", body: fd, credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      setPresName(""); setPresFiles(null); refetchPres();
      toast({ title: "Presentation uploaded" });
    } catch (err) {
      toast({ title: "Upload failed", description: (err as Error).message, variant: "destructive" });
    } finally { setPresUploading(false); }
  }

  const deletePresentation = useMutation({
    mutationFn: async (id: number) => adminSend("DELETE", `/api/admin/studio/presentations/${id}`),
    onSuccess: () => refetchPres(),
  });

  const afterTake = (r: { missing?: string | null }) => {
    refresh();
    if (r?.missing) {
      toast({
        title: `${r.missing} isn't in the green room`,
        description: "The scene is up, but nobody matching that booking has arrived. Bring them on by hand when they do.",
      });
    }
  };
  const muteStage = useMutation({
    mutationFn: async (muted: boolean) => adminSend("POST", "/api/admin/studio/mute-stage", { muted, studioId }),
    onSuccess: (_r, muted) => {
      setStageMuted(muted);
      refresh();
    },
    onError: (e: Error) => toast({ title: "Couldn't mute the stage", description: e.message, variant: "destructive" }),
  });

  const applyScene = useMutation({
    mutationFn: async (id: number) => (await adminSend("POST", `/api/admin/scenes/${id}/apply`, { studioId })).json(),
    // A scene off the agenda moves people too, so it gets the same warning a
    // taken row does when the podcaster hasn't turned up.
    onSuccess: afterTake,
    onError: (e: Error) => {
      // Removed from another console since this list loaded: refresh it rather than leave a dead card.
      if (/not found/i.test(e.message)) {
        void queryClient.invalidateQueries({ queryKey: ["/api/admin/scenes", studioId] });
        toast({ title: "That scene was removed", description: "The list has been refreshed. Press Next again." });
        return;
      }
      toast({ title: "Couldn't take that scene", description: e.message, variant: "destructive" });
    },
  });

  const invalidateScenes = () => queryClient.invalidateQueries({ queryKey: ["/api/admin/scenes", studioId] });

  const saveScene = useMutation({
    mutationFn: async (name: string) => adminSend("POST", "/api/admin/scenes", { name, studioId, capture: true }),
    onSuccess: invalidateScenes,
    onError: (e: Error) => toast({ title: "Couldn't save that scene", description: e.message, variant: "destructive" }),
  });

  const addScene = useMutation({
    mutationFn: async (spec: SceneSpec) => adminSend("POST", "/api/admin/scenes", { ...spec, studioId }),
    onSuccess: invalidateScenes,
    onError: (e: Error) => toast({ title: "Couldn't add that scene", description: e.message, variant: "destructive" }),
  });

  const patchScene = useMutation({
    mutationFn: async ({ id, patch }: { id: number; patch: Partial<SceneSpec> }) =>
      adminSend("PATCH", `/api/admin/scenes/${id}`, patch),
    onSuccess: invalidateScenes,
    onError: (e: Error) => toast({ title: "Couldn't change that scene", description: e.message, variant: "destructive" }),
  });

  const reorderScenes = useMutation({
    mutationFn: async (ids: number[]) => adminSend("POST", "/api/admin/scenes/reorder", { ids, studioId }),
    onSuccess: invalidateScenes,
    onError: (e: Error) => toast({ title: "Couldn't reorder those", description: e.message, variant: "destructive" }),
  });

  const dropScene = useMutation({
    mutationFn: async (id: number) => adminSend("DELETE", `/api/admin/scenes/${id}`),
    onSuccess: invalidateScenes,
  });

  const clearCountdown = useMutation({
    mutationFn: async () => adminSend("POST", "/api/admin/studio/countdown/clear", { studioId }),
    onSuccess: () => refresh(),
  });

  // The lower third the scene on air carries, shown in the rail so a producer
  // can see where the name bar came from before they overwrite it.
  // Time left before the next scene is due, on the same clock the green
  // room and Alex read, so everybody at the desk sees one number.
  // The signed-in studio manager, for the avatar at the right of the bar.
  const { data: desks } = useQuery<Record<number, { name: string; photoUrl: string; email: string; role?: "cohost" | "producer" }>>({
    queryKey: ["/api/admin/run-of-show/desks", rosKey],
    queryFn: () => adminGet(`/api/admin/run-of-show/desks${rosQ}`),
    enabled: studioReady,
    staleTime: 60_000,
  });
  const { data: me0 } = useQuery<{ email?: string; displayName: string; title: string; photoUrl: string; studioHost?: boolean }>({
    queryKey: ["/api/admin/me"],
    queryFn: () => adminGet("/api/admin/me"),
    staleTime: 10 * 60_000,
  });
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(id); }, []);
  const timeLeft = useMemo(() => {
    if (!studio?.currentSceneId) return null;
    const clock = showClock((scenes ?? []).map((sc) => ({ id: sc.id, name: sc.name, startAtUtc: sc.startAtUtc })), studio.currentSceneId, studio.currentSceneTakenAtUtc ?? "", tick);
    if (!clock || !Number.isFinite(clock.windowSeconds)) return null;
    // In rehearsal the next scene is days away; a clock reading 18018:35 is
    // noise. It shows on air, or once the scene is inside three hours.
    // (Worked out here, not from \`broadcasting\` below: reading that before
    // its line threw on every render once a scene was taken, and blanked the studio.)
    const onAir = kind !== "room" && (Boolean(studio?.broadcastEgressId) || studio?.status === "Live");
    if (!onAir && clock.windowSeconds > 3 * 3600) return null;
    // A show given a new end time counts down to that instead.
    const until = (studio as { clockUntil?: { sceneId: number; at: string; label: string } | null } | undefined)?.clockUntil;
    if (until && until.sceneId === studio.currentSceneId) return { remaining: Math.round((Date.parse(until.at) - tick) / 1000), label: until.label, mode: "next" as const };
    return { remaining: clock.windowSeconds, label: clock.nextSceneName, mode: "next" as const };
  }, [studio, scenes, studio?.currentSceneId, studio?.currentSceneTakenAtUtc, studio?.broadcastEgressId, studio?.status, kind, tick]);
  const fmtLeft = (secs: number) => { const a = Math.abs(secs); const m = Math.floor(a / 60); const sN = a % 60; return `${m}:${String(sN).padStart(2, "0")}`; };

  const currentSceneBanner = useMemo(() => {
    const sc = (scenes ?? []).find((x) => x.id === studio?.currentSceneId);
    return sc?.bannerTitle ? { name: sc.name, title: sc.bannerTitle } : null;
  }, [scenes, studio?.currentSceneId]);

  // The uploads podcasters already sent us, offered when building a media scene.
  const { data: mediaItems } = useQuery<MediaItem[]>({
    queryKey: ["/api/admin/media"],
    queryFn: () => adminGet<MediaItem[]>("/api/admin/media"),
  });

  const generateScenes = useMutation({
    mutationFn: async () => (await adminSend("POST", "/api/admin/scenes/generate", { studioId })).json() as Promise<{ created: number; total: number }>,
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/scenes", studioId] });
      toast({ title: `Generated ${r.created} scene${r.created !== 1 ? "s" : ""}`, description: `${r.total} items on the agenda.` });
    },
    onError: (e: Error) => toast({ title: "Couldn't generate scenes", description: e.message, variant: "destructive" }),
  });

  const { data: dests } = useQuery<PublicDestination[]>({
    queryKey: ["/api/admin/destinations"],
    queryFn: () => adminGet("/api/admin/destinations"),
  });

  const { data: signups } = useQuery<SignupRow[]>({
    queryKey: ["/api/admin/signups"],
    queryFn: () => adminGet<SignupRow[]>("/api/admin/signups"),
  });

  const broadcast = useMutation({
    mutationFn: async (action: "start" | "stop") => adminSend("POST", "/api/admin/studio/broadcast", { action, studioId }),
    onSuccess: () => {
      refresh();
      queryClient.invalidateQueries({ queryKey: ["/api/admin/destinations"] });
    },
    onError: (e: Error) => toast({ title: "Broadcast didn't change", description: e.message, variant: "destructive" }),
  });

  const toggleDest = useMutation({
    mutationFn: async (d: { id: number; enabled: boolean }) => adminSend("PATCH", `/api/admin/destinations/${d.id}`, { enabled: d.enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/destinations"] }),
    onError: (e: Error) => toast({ title: "Couldn't change that destination", description: e.message, variant: "destructive" }),
  });
  const toggleChannel = useMutation({
    mutationFn: async (v: { id: number; enabled: boolean }) => adminSend("PATCH", `/api/admin/youtube-accounts/${v.id}`, { enabled: v.enabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/destinations"] }),
  });

  const record = useMutation({
    mutationFn: async (body: { action: "start" | "stop"; signupId?: number }) =>
      adminSend("POST", "/api/admin/studio/record", { ...body, studioId }),
    onSuccess: () => refresh(),
    onError: (e: Error) => toast({ title: "Recording didn't change", description: e.message, variant: "destructive" }),
  });

  const makeStudio = useMutation({
    mutationFn: async (name: string) => adminSend("POST", "/api/admin/studios", { name }),
    onSuccess: async (res) => {
      const created = (await res.json()) as StudioRow;
      queryClient.invalidateQueries({ queryKey: ["/api/admin/studios"] });
      pick(created.id);
    },
    onError: (e: Error) => toast({ title: "Couldn't make that studio", description: e.message, variant: "destructive" }),
  });

  const removeStudio = useMutation({
    mutationFn: async (id: number) => adminSend("DELETE", `/api/admin/studios/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/studios"] });
      pick(null);
    },
    onError: (e: Error) => toast({ title: "Couldn't remove it", description: e.message, variant: "destructive" }),
  });

  const drop = useMutation({
    mutationFn: async (id: number) => adminSend("DELETE", `/api/admin/studio/participants/${id}`),
    onSuccess: () => refresh(),
  });

  const isRoom = kind === "room";
  const live = !isRoom && studio?.status === "Live";
  const recording = Boolean(studio?.recordingEgressId);
  // "Live" without external destinations has no egress at all — the audience
  // watches on our page — so the button has to read the status, not the egress.
  // Rooms never stream: whatever status a room carries, it is only ever recording.
  const broadcasting = !isRoom && (Boolean(studio?.broadcastEgressId) || studio?.status === "Live");
  const stageFull = !!studio && onStage.length >= studio.maxOnStage;
  // A cleared countdown is an empty string; anything unparseable is treated the
  // same, so a bad value can't wedge a clock on the air.
  const countdownEndsRaw = studio?.countdownEndsAtUtc ? Date.parse(studio.countdownEndsAtUtc) : NaN;
  const countdownEnds = Number.isFinite(countdownEndsRaw) ? countdownEndsRaw : null;
  /**
   * The standby clip is played by a <video> tag on the broadcast, so it has to
   * be an actual media file. A YouTube or Vimeo *page* link looks right and
   * plays as a black screen — which is the worst possible thing to discover
   * during the emergency you queued it up for.
   */
  function standbyProblem(url: string): string | null {
    const v = url.trim();
    if (!v) return null;
    if (youtubeId(v)) return null; // played as an embed
    if (!/^https?:\/\//i.test(v)) return "That needs to be a full https:// link.";
    if (/^https?:\/\/(www\.)?(vimeo\.com|twitch\.tv|facebook\.com|drive\.google\.com|dropbox\.com)/i.test(v)) {
      return "That's a page link we can't play. Upload the clip instead, or use a YouTube link.";
    }
    if (!/\.(mp4|m4v|mov|webm|m3u8|mp3|m4a)(\?|$)/i.test(v)) {
      return "That doesn't look like a media file. Upload the clip instead — it's the only way to be sure it rolls.";
    }
    return null;
  }

  const standbyFileRef = useRef<HTMLInputElement | null>(null);
  const [standbyBusy, setStandbyBusy] = useState(false);
  const logoFileRef = useRef<HTMLInputElement | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);

  async function uploadLogo(file: File) {
    setLogoBusy(true);
    try {
      const form = new FormData();
      form.append("logo", file);
      if (studioId) form.append("studioId", String(studioId));
      const res = await fetch("/api/admin/studio/logo", { method: "POST", body: form, credentials: "include" });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as any)?.message ?? "Upload failed");
      refresh();
      toast({ title: "Logo is on the frame", description: "Switch it off any time from the live bar." });
    } catch (err) {
      toast({ title: "Couldn't upload that", description: (err as Error).message, variant: "destructive" });
    } finally {
      setLogoBusy(false);
    }
  }

  /** slot "pre" is the card shown until the event's start time passes. */
  async function uploadStandby(file: File, slot: "main" | "pre" = "main") {
    setStandbyBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("label", file.name.replace(/\.[^.]+$/, ""));
      form.append("slot", slot);
      if (studioId) form.append("studioId", String(studioId));
      const res = await fetch("/api/admin/studio/standby", { method: "POST", body: form, credentials: "include" });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as any)?.message ?? "Upload failed");
      refresh();
      toast({
        title: slot === "pre" ? "Pre-event card ready" : "Standby clip ready",
        description: slot === "pre" ? `${file.name} — plays until the event starts` : file.name,
      });
    } catch (err) {
      toast({ title: "Couldn't upload that", description: (err as Error).message, variant: "destructive" });
    } finally {
      setStandbyBusy(false);
    }
  }

  function commitRename() {
    const next = (renaming ?? "").trim();
    if (next && next !== currentStudio?.name) patchStudio.mutate({ name: next });
    setRenaming(null);
  }

  // Keep the selection inside what this surface is allowed to show. A remembered studio from
  // another event is dropped: the first of this event's studios, or none.
  useEffect(() => {
    if (fixedStudioId || !(kind || eventId) || !studios) return;
    if (studioId) return;
    if (visibleStudios.length) pick(visibleStudios[0].id);
    else if (pickedId) pick(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, eventId, studioId, pickedId, studios]);
  const currentStudio = visibleStudios.find((x) => x.id === (studioId ?? visibleStudios[0]?.id));
  const isPrimary = currentStudio?.isPrimary !== false;
  /**
   * Links to this studio, not to whichever one the site happens to feature.
   *
   * The studioId was only appended for non-primary studios, on the assumption
   * that a primary studio is the one /watch shows. That is only true of the
   * featured event: open the primary studio of any other event, press Watch
   * page, and you land on the marathon — a different event, live, with none of
   * your test on it. Always naming the studio removes the assumption.
   */
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const studioQuery = currentStudio ? `?studioId=${currentStudio.id}` : "";
  const watchUrl = `${origin}/watch${studioQuery}`;
  const joinUrl = `${origin}/studio${studioQuery}`;

  function Tile({ p, stage }: { p: Participant; stage: boolean }) {
    return (
      <div
        className={`flex items-center gap-3 rounded-xl border p-3 ${
          stage ? "border-[#ED1C24]/50 bg-[#ED1C24]/5" : "border-border bg-background"
        }`}
        data-testid={`studio-participant-${p.id}`}
      >
        <FeedThumb feed={feeds.get(`p-${p.id}`)} initials={(p.displayName || "?").slice(0, 2).toUpperCase()} photo={p.photoUrl} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{p.displayName || "Unnamed"}</div>
          {editingTitle === p.id ? (
            <form
              className="mt-1 flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                setTitle.mutate({ id: p.id, displayTitle: titleDraft });
                setEditingTitle(null);
              }}
            >
              <input
                autoFocus
                className="h-6 flex-1 rounded border bg-background px-1.5 text-xs min-w-0"
                placeholder="Lower third title…"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => { setTitle.mutate({ id: p.id, displayTitle: titleDraft }); setEditingTitle(null); }}
              />
            </form>
          ) : (
            <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
              {p.camReady ? <Video className="h-3 w-3 text-emerald-600" /> : <VideoOff className="h-3 w-3 text-destructive" />}
              {p.micReady ? <Mic className="h-3 w-3 text-emerald-600" /> : <MicOff className="h-3 w-3 text-destructive" />}
              <button
                className="truncate hover:text-foreground transition-colors text-left"
                title="Set lower third title"
                onClick={() => { setEditingTitle(p.id); setTitleDraft(p.displayTitle || ""); }}
              >
                {p.displayTitle || <span className="italic opacity-60">+ lower third</span>}
              </button>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {stage ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1 rounded-full px-2.5 text-xs"
              onClick={() => setState.mutate({ id: p.id, state: "Green room" })}
              data-testid={`button-studio-down-${p.id}`}
            >
              <ArrowDown className="h-3 w-3" /> Off
            </Button>
          ) : (
            <Button
              size="sm"
              className="h-8 gap-1 rounded-full px-2.5 text-xs"
              disabled={stageFull}
              title={stageFull ? `Stage is full at ${studio?.maxOnStage}` : "Bring them on stage"}
              onClick={() => setState.mutate({ id: p.id, state: "On stage" })}
              data-testid={`button-studio-up-${p.id}`}
            >
              <ArrowUp className="h-3 w-3" /> On
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-destructive"
            onClick={() => { if (window.confirm(`Remove ${p.displayName || "this person"} from the studio? They'll be disconnected; they can rejoin from their link.`)) drop.mutate(p.id); }}
            aria-label="Remove from studio"
            title="Remove from the studio"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    );
  }
  // What the producer should do next. A control room is a sequence, not a
  // wall of equal-weight panels, so the console says where you are in it.
  // The programme monitor: exactly the people the audience can see, drawn from
  // the same subscription that powers the green-room thumbnails.
  const monitorTiles: StageTile[] = Array.from(feeds.values())
    .filter((f) => f.state === "On stage")
    // Never your own microphone back at you: that is a network round trip
    // late, and it reads as an echo. Your picture stays; your sound does not.
    .map((f) => ({ identity: f.identity, name: f.name, displayTitle: f.displayTitle, photoUrl: f.photoUrl, host: f.host, video: f.video, audio: me && f.identity === `p-${me.id}` ? null : f.audio, speaking: f.speaking }))
    .sort((a, b) => a.identity.localeCompare(b.identity));

  // The hand-off to a co-host runs itself: every few seconds on air, ask the
  // server whether a segment's time is up with a co-host waiting at the desk.
  // It takes the thank-you slide when the stage goes quiet, holds while
  // someone is still talking, and past three minutes over says so here.
  const stageSpeaking = monitorTiles.some((t) => t.speaking);
  const speakingRef = useRef(stageSpeaking);
  speakingRef.current = stageSpeaking;
  // The green room chat, for admins only (Michael's desk); studio hosts run the stage, not the chat.
  // Bumped to open Michael's chat in the right rail, from the yellow pill or the big button.
  const [chatOpen, setChatOpen] = useState(0);
  const deskWaiting = useGreenRoomWaiting(eventId, Boolean(me0) && !me0?.studioHost && !isRoom);
  // A studio host's unread messages from the team; the first one opens the chat by itself.
  const teamUnread = useTeamUnread(studioId ?? undefined, Boolean(me0?.studioHost) && !isRoom);
  const firstTeam = useRef(false);
  useEffect(() => {
    if (teamUnread.first && !firstTeam.current) { firstTeam.current = true; setChatOpen((n) => n + 1); }
  }, [teamUnread.first]);
  const [autoNote, setAutoNote] = useState<{ action: string; why: string; deskName: string; at?: string; label?: string } | null>(null);
  useEffect(() => {
    if (!broadcasting) { setAutoNote(null); return; }
    let stop = false;
    const tick = async () => {
      try {
        // Per studio (Engineering, 27 Nov): a LIVE stage studio ticks its own run of show; Radio and the Marathon studio
        // get the same studio the server picked before.
        const r = await adminSend("POST", "/api/admin/studio/auto-tick", { stageSpeaking: speakingRef.current, studioId, eventId });
        const j = (await r.json()) as { action: string; why?: string; deskName?: string; at?: string; label?: string };
        if (stop) return;
        setAutoNote(j.action === "none" ? null : { action: j.action, why: j.why ?? "", deskName: j.deskName ?? "", at: j.at, label: j.label });
        if (j.action === "take") void queryClient.invalidateQueries();
      } catch {
        // A missed beat is fine; the next one asks again.
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 5000);
    return () => { stop = true; clearInterval(id); };
  }, [broadcasting, adminSend, queryClient, studioId, eventId]);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("mv-studio-console");
    const label = currentStudio?.name ?? "another studio";
    let lastSeen = 0;

    ch.onmessage = (e) => {
      const m = e.data as { studioId?: number; publishing?: boolean; name?: string };
      if (!m?.publishing || m.studioId === studioId) return;
      lastSeen = Date.now();
      setOtherConsole(m.name || "another studio");
    };
    const beat = setInterval(() => {
      if (onCamera && micOn) ch.postMessage({ studioId, publishing: true, name: label });
      // Stop warning once the other tab has gone quiet for a few beats.
      if (lastSeen && Date.now() - lastSeen > 9000) setOtherConsole("");
    }, 3000);
    if (onCamera && micOn) ch.postMessage({ studioId, publishing: true, name: label });

    return () => {
      clearInterval(beat);
      ch.close();
    };
  }, [studioId, onCamera, micOn, currentStudio?.name]);

  // Presence is what keeps the host in the room lists; without a heartbeat
  // they'd vanish after twenty-five seconds like anyone who closed their laptop.
  useEffect(() => {
    if (!onCamera || !selfKey) return;
    const beat = () =>
      fetch("/api/studio/heartbeat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ clientKey: selfKey, camReady: camOn, micReady: micOn, studioId }),
      }).catch(() => {});
    void beat();
    const id = setInterval(beat, 8000);
    return () => clearInterval(id);
  }, [onCamera, selfKey, camOn, micOn, studioId]);

  const houseDestRows = (dests ?? []).filter((d) => d.kind !== "channel" && !d.signupId);
  const channelRows = (dests ?? []).filter((d) => d.kind === "channel");
  const anyDestRows = houseDestRows.length > 0 || channelRows.length > 0;
  const houseDests = houseDestRows.filter((d) => d.enabled).length;
  const steps = [
    { n: 1, label: "Get people in", done: present.length > 0, hint: "Send them the join link." },
    { n: 2, label: "Put someone on stage", done: onStage.length > 0, hint: "Press On beside a name in the green room." },
    {
      n: 3,
      label: "Add somewhere else (optional)",
      done: houseDests > 0,
      hint: "Your own watch page always carries it. Add YouTube, X or Twitch to go out there too.",
    },
    { n: 4, label: "Go out live", done: broadcasting, hint: "Opens the watch page and pushes to every destination." },
  ];
  // Step 3 is optional, so it never blocks the prompt — it only shows as the
  // next thing to do once everything required is done.
  const step = steps.find((x) => !x.done && x.n !== 3) ?? steps.find((x) => !x.done);

  if (mustPick) {
    return (
      <div className="mx-auto mt-10 max-w-md rounded-xl border border-border bg-card p-5 text-center" data-testid="studio-pick-event">
        <p className="text-base font-bold">Pick an event first</p>
        <p className="mt-1 text-sm text-muted-foreground">The console runs one event's studio at a time.</p>
        <a href="/admin/studio" className="mt-4 inline-flex h-9 items-center rounded-lg bg-[#053877] px-4 text-sm font-bold text-white hover:bg-[#042c5e]">Pick an event</a>
      </div>
    );
  }

  return (
    <Card
      className={
        focus
          ? "fixed inset-0 z-[60] flex flex-col overflow-hidden rounded-none border-0 bg-[#04102b]"
          : "overflow-hidden"
      }
    >
      <NewVersionBar busy={recording || broadcasting} />
      {/* 5, 4, 3, 2, 1: the room sees it coming. Cancel stops it before anything goes out. */}
      {goCount !== null && goCount > 0 && (
        <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-black/70 text-white" data-testid="golive-countdown">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/70">Going live in</p>
          <p key={goCount} className="mt-2 animate-in zoom-in-50 fade-in text-[9rem] font-bold leading-none tabular-nums" style={HEADLINE_FONT}>{goCount}</p>
          <Button variant="outline" className="mt-8 rounded-full border-white/40 bg-transparent text-white hover:bg-white/10" onClick={() => { goRun.current = null; setGoCount(null); }} data-testid="golive-cancel">
            Cancel
          </Button>
        </div>
      )}

      {/* The big Put me on stage / Next / Message strip is the Marathon desk's. A creator's own studio has no desk: Go on stage is in the control bar below. */}
      {simple && kind !== "room" && !personal && (() => {
        const list = scenes ?? [];
        const at = list.findIndex((x) => x.id === studio?.currentSceneId);
        const next = at >= 0 ? list[at + 1] : list[0];
        return (
          <StudioHostBar
            meOnStage={meOnStage}
            stageBusy={wantStage || setState.isPending}
            onStage={toggleMeOnStage}
            nextName={next?.name ?? ""}
            nextBusy={applyScene.isPending}
            onNext={() => next && applyScene.mutate(next.id)}
            covered={Boolean(studio?.brbOn)}
            onCover={() => patchStudio.mutate({ brbOn: true })}
            onUncover={() => patchStudio.mutate({ brbOn: false })}
            studioId={studioId ?? undefined}
            onChat={() => setChatOpen((n) => n + 1)}
            chatWaiting={deskWaiting}
            canCover={!personal}
          />
        );
      })()}

      {/* After the show: the recording's way to the cloud, then a link to it. */}
      {savingSince !== null && (() => {
        const mine = (savedRecs.data ?? []).filter((r) => r.studioId === studioId && Date.parse(r.endedAt || r.startedAt) >= savingSince - 10 * 60_000);
        const ready = mine.length > 0 && mine.every((r) => r.status !== "Recording");
        const failed = mine.some((r) => r.status === "Failed");
        return (
          <div className="fixed bottom-24 left-1/2 z-[70] flex w-[min(92vw,34rem)] -translate-x-1/2 items-start gap-3 rounded-2xl border border-white/15 bg-[#000741] p-4 text-sm text-white shadow-2xl" data-testid="recording-saving">
            {ready ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> : <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#F0A71F]" />}
            <div className="min-w-0 flex-1">
              {failed ? (
                <p>The recording didn't save. The details are in <a href="/admin/clips" className="font-semibold text-[#F0A71F] hover:underline">Recordings &amp; clips</a>.</p>
              ) : ready ? (
                <p>Your recording is in the cloud. <a href="/admin/clips" className="font-semibold text-[#F0A71F] hover:underline">Open Recordings &amp; clips →</a> Clips follow in a few minutes.</p>
              ) : (
                <p>Saving your recording to the cloud. It'll be in <span className="font-semibold">Recordings &amp; clips</span> shortly, and the clips follow from there.</p>
              )}
            </div>
            <button type="button" onClick={() => setSavingSince(null)} className="rounded p-0.5 text-white/60 hover:text-white" aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
        );
      })()}

      {/* ---------------------------------------------------- the control bar */}
      <div
        className={`relative bg-[#000741] text-white ${isLive ? "px-4 py-2" : "px-5 py-4"} ${
          broadcasting ? "border-t-[3px] border-[#ED1C24]" : ""
        }`}
      >
        <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3">
          {focus && (
              <Button
                variant="ghost"
                size="sm"
                className="h-9 gap-1.5 rounded-full px-3 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                onClick={() => {
                  // Unsaved changes to a scene's look: ask before going.
                  if (lookDirty) { setLeaveAsk(true); return; }
                  leaveNow();
                }}
                data-testid="button-studio-exit-focus"
              >
                <LogOut className="h-3.5 w-3.5" /> {onLeave ? "Leave the room" : "Leave the studio"}
              </Button>
            )}
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={`flex shrink-0 items-center justify-center rounded-xl bg-white/10 ${
                isLive ? "h-8 w-8" : "h-9 w-9"
              }`}
            >
              <MonitorPlay className="h-4.5 w-4.5 text-[#F0A71F]" />
            </div>
            <div className="min-w-0">
              {renaming === null ? (
                <button
                  type="button"
                  className={`-mx-1 block truncate rounded px-1 font-bold leading-tight hover:bg-white/10 ${
                    isLive ? "text-[15px]" : "text-lg"
                  }`}
                  style={HEADLINE_FONT}
                  title="Rename this studio"
                  onClick={() => setRenaming(currentStudio?.name ?? "")}
                  data-testid="button-rename-studio"
                >
                  {currentStudio?.name ?? "Studio"}
                </button>
              ) : (
                <Input
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-8 w-52 border-white/25 bg-white/10 text-base text-white"
                  value={renaming}
                  onChange={(e) => setRenaming(e.target.value)}
                  onBlur={() => commitRename()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename();
                    }
                    if (e.key === "Escape") setRenaming(null);
                  }}
                  data-testid="input-studio-name"
                />
              )}
              <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-white/55">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    roomStatus === "connected"
                      ? "bg-emerald-400"
                      : roomStatus === "error"
                        ? "bg-[#ED1C24]"
                        : "bg-white/35"
                  }`}
                />
                {roomStatus === "connected"
                  ? "Camera and sound connected"
                  : roomStatus === "connecting"
                    ? "Connecting…"
                    : roomStatus === "error"
                      ? "Can't reach the media room"
                      : "Media layer off"}
              </div>
            </div>
          </div>

          {/* What used to be two full-width strips under this bar: a standby
              button, a logo button, the countdown and the green room. They
              cost about 70px of stage for four controls, and the two with
              words under them ("No standby clip set", "Logo off") were the two
              nobody could read anyway. Icons, in the bar, with tooltips. */}
          {isLive && (
            <div className="flex shrink-0 items-center gap-0.5">
              {countdownEnds !== null && (
                <CountdownChip
                  endsAt={countdownEnds}
                  label={studio?.countdownLabel ?? ""}
                  onClear={() => clearCountdown.mutate()}
                />
              )}
              <span className="mx-1 h-6 w-px bg-white/15" aria-hidden="true" />
              <GreenRoomStrip
                people={guests}
                feeds={feeds}
                stageFull={stageFull}
                maxOnStage={studio?.maxOnStage ?? 5}
                roomConnected={roomStatus === "connected"}
                onStage={(id, state) => setState.mutate({ id, state })}
              />
            </div>
          )}

          {(broadcasting || (isRoom && recording)) && (
            <span className="inline-flex items-center gap-2 rounded-full bg-[#ED1C24] px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em]">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> {broadcasting ? "On air" : "Recording"}
            </span>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {/* The event studio stands alone; rooms pick among rooms. Only the
                legacy everything-view still offers "new" here. */}
            {!fixedStudioId && (kind !== "event" || visibleStudios.length > 1) && (
              <Select
                value={String(currentStudio?.id ?? "")}
                onValueChange={(v) => (v === "new" ? makeStudio.mutate("New studio") : pick(Number(v)))}
              >
                <SelectTrigger
                  className="h-9 w-[200px] border-white/20 bg-white/10 text-white hover:bg-white/15"
                  data-testid="select-studio"
                >
                  <SelectValue placeholder={kind === "room" ? "Room" : "Studio"} />
                </SelectTrigger>
                <SelectContent>
                  {visibleStudios.map((st) => (
                    <SelectItem key={st.id} value={String(st.id)}>
                      {st.name}
                      {!kind && st.isPrimary ? " · event studio" : ""}
                    </SelectItem>
                  ))}
                  {!kind && <SelectItem value="new">+ New studio…</SelectItem>}
                </SelectContent>
              </Select>
            )}


            {!isPrimary && currentStudio && (
              <Button
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-white/50 hover:bg-white/10 hover:text-[#ED1C24]"
                title="Remove this studio"
                onClick={() => removeStudio.mutate(currentStudio.id)}
                data-testid="button-delete-studio"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}

            <HostSeats
              hosts={hostSeats}
              feeds={feeds}
              stageFull={stageFull}
              onState={(id, state) => setState.mutate({ id, state })}
            />
            {timeLeft && (
              <div
                className={`flex h-9 items-center gap-2 rounded-full px-3 text-xs font-semibold tabular-nums ${
                  timeLeft.remaining < 0 ? "bg-[#ED1C24] text-white" : timeLeft.remaining <= 30 ? "bg-[#ED1C24]/20 text-[#ff6b6b] ring-1 ring-[#ED1C24]/60" : timeLeft.remaining <= 120 ? "bg-[#F0A71F]/20 text-[#F0A71F] ring-1 ring-[#F0A71F]/60" : "bg-white/10 text-white/90 ring-1 ring-white/15"
                }`}
                title={timeLeft.mode === "next" ? `Until ${timeLeft.label}` : `Left in ${timeLeft.label}`}
                data-testid="studio-time-left"
              >
                <Clock className={`h-3.5 w-3.5 ${timeLeft.remaining <= 30 && timeLeft.remaining >= 0 ? "animate-pulse" : ""}`} />
                <span className="text-base font-bold leading-none">{timeLeft.remaining < 0 ? `+${fmtLeft(timeLeft.remaining)}` : fmtLeft(timeLeft.remaining)}</span>
                <span className="hidden max-w-[12rem] truncate font-medium opacity-80 sm:inline">{timeLeft.remaining < 0 ? `over · ${timeLeft.label}` : `until ${timeLeft.label}`}</span>
              </div>
            )}
            {/* No pill for Michael's chat: one door, the big card, and the producer works it from the green room. */}
            {(autoNote?.action === "wait-done" || autoNote?.action === "ask-done") && (
              <button
                type="button"
                onClick={() => {
                  adminSend("POST", "/api/admin/studio/done", { studioId })
                    .then(() => { setAutoNote(null); void queryClient.invalidateQueries(); })
                    .catch((e: Error) => toast({ title: "Couldn't move on", description: e.message, variant: "destructive" }));
                }}
                className="flex h-9 max-w-[24rem] items-center gap-2 rounded-full bg-white/10 px-3 text-xs font-semibold text-white/85 ring-1 ring-white/15 hover:bg-white/15"
                title={autoNote.action === "ask-done" ? autoNote.why : `${autoNote.why}. Press when they've finished to take the next scene.`}
                data-testid={autoNote.action === "ask-done" ? "studio-ask-done" : "studio-wait-done"}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                {/* A LIVE session at time: asked, never cut on the clock (Packet B, 27 Nov). */}
                {/* A file part that played to its end (run of show v2) says so: "Clip finished · next part →". */}
                <span className="truncate">{autoNote.action === "ask-done" ? autoNote.label || "Are they done? →" : `Waiting for "We're done" · they're done →`}</span>
              </button>
            )}
            {autoNote && autoNote.action !== "take" && autoNote.action !== "wait-done" && autoNote.action !== "ask-done" && (
              <div
                className={`flex h-9 max-w-[22rem] items-center gap-2 rounded-full px-3 text-xs font-semibold ${autoNote.action === "escalate" ? "bg-[#ED1C24] text-white" : autoNote.action === "hold" ? "bg-[#F0A71F]/20 text-[#F0A71F] ring-1 ring-[#F0A71F]/60" : "bg-white/10 text-white/80 ring-1 ring-white/15"}`}
                title={autoNote.why}
                data-testid="studio-auto-handoff"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {autoNote.action === "escalate"
                    ? "Over time: take the thank-you slide when you're ready"
                    : autoNote.action === "hold"
                      ? "Holding the thank-you slide: still talking"
                      : `Thank-you slide${autoNote.at ? ` at ${new Date(autoNote.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}${autoNote.deskName ? ` · ${autoNote.deskName.split(" ")[0]} at the desk` : ""}`}
                </span>
              </div>
            )}
            {isLive && (
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-white/60 hover:bg-white/10 hover:text-white"
              title={focus ? "Leave full screen (Esc)" : "Full screen"}
              onClick={() => {
                const next = !focus;
                setFocus(next);
                // Real fullscreen too where the browser allows it; the overlay
                // stands on its own if it refuses.
                if (next) void document.documentElement.requestFullscreen?.().catch(() => {});
                else if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
              }}
              data-testid="button-studio-fullscreen"
            >
              {focus ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </Button>
            )}


            {isLive && (
              <>
                <span className="mx-1 hidden h-7 w-px bg-white/15 sm:block" />

                {/* Where the stream goes. Icons for what's on; tap to switch any on or off. */}
                {/* Only when there is somewhere else to send it. With no
                    external destinations this said "To our watch page" and
                    opened an empty list — a control whose only state is its
                    default. */}
                {!isRoom && anyDestRows && (
                  <Popover>
                    <Tooltip>
                    <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 text-xs font-medium text-white/85 hover:bg-white/15"
                        aria-label="Where the live stream goes"
                        data-testid="button-destinations"
                      >
                        <span className="text-white/55">To</span>
                        {houseDestRows.filter((d) => d.enabled).length === 0 ? (
                          <span>our watch page</span>
                        ) : (
                          <span className="flex items-center gap-1">
                            {houseDestRows
                              .filter((d) => d.enabled)
                              .map((d) => (
                                <DestIcon key={d.id} platform={d.platform} />
                              ))}
                          </span>
                        )}
                        {channelRows.filter((d) => d.enabled).length > 0 && (
                          <span className="rounded-full bg-white/15 px-1.5 text-[10px] font-semibold" title="Podcaster channels on for their segment">+{channelRows.filter((d) => d.enabled).length}</span>
                        )}
                        <ChevronDown className="h-3 w-3 text-white/60" />
                      </button>
                    </PopoverTrigger>
                    </TooltipTrigger>
                    {/* The whole answer on hover: where it goes now, and how many podcasters' channels are on. */}
                    <TooltipContent side="bottom" className="max-w-xs text-xs">
                      {(() => {
                        const now = houseDestRows.filter((d) => d.enabled && !(d as { opensLabel?: string }).opensLabel).map((d) => d.label || d.platform);
                        const later = houseDestRows.filter((d) => d.enabled && (d as { opensLabel?: string }).opensLabel).length;
                        const on = channelRows.filter((d) => d.enabled).length;
                        return `Going to: our watch page${now.length ? `, ${now.join(", ")}` : ""}${later ? ` (+${later} whole-show channel${later === 1 ? "" : "s"} from Oct 5)` : ""} · ${on} of ${channelRows.length} podcaster channels on (each opens at their slot)`;
                      })()}
                    </TooltipContent>
                    </Tooltip>
                    <PopoverContent align="end" className="w-80 p-3">
                      <p className="text-sm font-semibold">Streaming to</p>
                      <p className="text-xs text-muted-foreground">Our watch page is always on. Switch the others on or off here.</p>
                      <div className="mt-3 flex flex-col gap-2">
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Whole show</p>
                        {houseDestRows.length === 0 && (
                          <p className="text-xs text-muted-foreground">No whole-show destinations yet.</p>
                        )}
                        <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 self-start rounded-full text-xs" onClick={() => setDestDialog(true)} data-testid="button-open-destinations">
                          <Plus className="h-3 w-3" /> Add a destination
                        </Button>
                        {houseDestRows.map((d) => (
                          <label key={d.id} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-sm">
                            <DestIcon platform={d.platform} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{d.label || d.platform}</span>
                              {(d as { opensLabel?: string }).opensLabel && <span className="block truncate text-[11px] text-muted-foreground">{(d as { opensLabel?: string }).opensLabel}</span>}
                            </span>
                            {d.live && <span className="text-[11px] font-semibold text-[#ED1C24]">live</span>}
                            <Switch checked={d.enabled} onCheckedChange={(v) => toggleDest.mutate({ id: d.id, enabled: v })} />
                          </label>
                        ))}
                        {channelRows.length > 0 && (
                          <>
                            <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Their segment only</p>
                            <p className="-mt-1 text-[11px] text-muted-foreground">On: their slot also goes to their own channel, from 15 minutes before it. Nothing reaches them before then, tests included. Off: our watch page only.</p>
                            {channelRows.map((d) => (
                              <label key={d.id} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-sm" data-testid={`dest-channel-${-d.id}`}>
                                <DestIcon platform={d.platform} />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate">{d.label.replace(" · their segment", "")}</span>
                                  <span className="block truncate text-[11px] text-muted-foreground">{d.podcastName?.trim() || d.hostName} · {(d as { opensLabel?: string }).opensLabel ?? d.slotLabel}</span>
                                </span>
                                <Switch checked={d.enabled} onCheckedChange={(v) => toggleChannel.mutate({ id: -d.id, enabled: v })} />
                              </label>
                            ))}
                          </>
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>
                )}
                <Dialog open={destDialog} onOpenChange={setDestDialog}>
                  <DialogContent className="max-h-[85vh] w-[min(96vw,60rem)] max-w-none overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle>Where it goes</DialogTitle>
                      <DialogDescription>Our watch page is always on. Add YouTube from a connected channel (no stream key), or any stream key.</DialogDescription>
                    </DialogHeader>
                    <Destinations adminGet={adminGet} adminSend={adminSend} broadcasting={broadcasting} signups={signups ?? []} />
                  </DialogContent>
                </Dialog>

                {/* One control, and its colour is the answer to "are we on".
                    Red means the button will put you on air; green means you
                    already are. It used to be red either way, with the state
                    hiding in a separate pill — so the most consequential fact
                    on the screen was the one thing it didn't say loudly. */}
                {broadcasting || recording ? (
                  <div className="flex items-center">
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        size="sm"
                        className={`h-9 gap-2 rounded-l-full rounded-r-none border-r px-4 font-semibold text-white ${
                          paused
                            ? "border-[#1a1200]/20 bg-[#F0A71F] text-[#1a1200] shadow-[0_6px_20px_rgba(240,167,31,0.4)] hover:bg-[#f5b944]"
                            : "border-white/20 bg-emerald-600 shadow-[0_6px_20px_rgba(5,150,105,0.4)] hover:bg-emerald-700"
                        }`}
                        disabled={broadcast.isPending || record.isPending}
                        data-testid="button-end-all"
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${paused ? "bg-[#1a1200]" : "animate-pulse bg-white"}`}
                        />
                        {paused
                          ? "Paused"
                          : broadcasting && recording
                            ? "Live · recording"
                            : broadcasting
                              ? "Live"
                              : "Recording"}
                        <Square className="h-3.5 w-3.5 opacity-80" />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          {broadcasting ? "End the broadcast?" : "Stop recording?"}
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                          <div className="space-y-2">
                            {broadcasting && (
                              <p>
                                The watch page and every connected destination stop immediately. Anyone watching sees
                                the stream end.
                              </p>
                            )}
                            {recording && (
                              <p>
                                The recording is closed and saved. It appears in Recordings within a few minutes, and
                                the clipper picks it up from there.
                              </p>
                            )}
                            {/* The bit people get wrong: starting again is a
                                new stream, not a resumption, and every viewer
                                has to reconnect. */}
                            <p className="font-medium text-foreground">
                              Going live again starts a fresh stream — viewers have to reload, and a new recording
                              begins. This can't be undone.
                            </p>
                          </div>
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel data-testid="button-end-cancel">Stay on air</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          onClick={() => {
                            if (recording) { record.mutate({ action: "stop" }); setSavingSince(Date.now()); }
                            if (broadcasting) broadcast.mutate("stop");
                          }}
                          data-testid="button-end-confirm"
                        >
                          {broadcasting ? "End the broadcast" : "Stop recording"}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                  {/* Pause beside End, because holding is the thing you
                      actually need mid-show and ending almost never is. It
                      keeps the stream up and the recording running — the
                      segment stays one file — and puts the standby card on
                      with the stage muted. Reversible, so it asks nothing. */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="sm"
                        aria-label="Pause or hold"
                        className={`h-9 rounded-l-none rounded-r-full px-2.5 font-semibold text-white ${
                          paused
                            ? "bg-[#F0A71F] text-[#1a1200] hover:bg-[#f5b944]"
                            : "bg-emerald-600 hover:bg-emerald-700"
                        }`}
                        disabled={patchStudio.isPending || muteStage.isPending}
                        data-testid="button-live-options"
                      >
                        <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                      <DropdownMenuItem
                        onClick={() => {
                          setStandbyRolled(!paused);
                          patchStudio.mutate({ fallbackPlaying: !paused });
                          muteStage.mutate(!paused);
                        }}
                        disabled={!studio?.fallbackVideoUrl && !paused}
                        data-testid="menu-pause"
                      >
                        {paused ? <Play className="mr-2 h-4 w-4" /> : <Pause className="mr-2 h-4 w-4" />}
                        <span>
                          <span className="block font-semibold">{paused ? "Back on air" : "Pause"}</span>
                          <span className="block text-xs text-muted-foreground">
                            {paused
                              ? "Drop the standby card and unmute the stage"
                              : studio?.fallbackVideoUrl
                                ? "Standby card up, stage muted — stream and recording keep running"
                                : "Set a standby clip first"}
                          </span>
                        </span>
                      </DropdownMenuItem>
                      {recording && broadcasting && (
                        <DropdownMenuItem onClick={() => record.mutate({ action: "stop" })} data-testid="menu-stop-recording">
                          <Disc className="mr-2 h-4 w-4" />
                          <span>
                            <span className="block font-semibold">Stop recording</span>
                            <span className="block text-xs text-muted-foreground">Stay live, close the file</span>
                          </span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  </div>
                ) : isRoom ? (
                  <Button
                    size="sm"
                    className="h-9 gap-1.5 rounded-full bg-[#ED1C24] px-4 font-semibold text-white shadow-[0_6px_20px_rgba(237,28,36,0.45)] hover:bg-[#c81820]"
                    disabled={record.isPending}
                    onClick={() => record.mutate({ action: "start" })}
                    data-testid="button-broadcast-toggle"
                  >
                    <Disc className="h-3.5 w-3.5" /> Start recording
                  </Button>
                ) : (
                  /* Go live goes live. It used to open a menu of three
                     options, so the button everybody reaches for did nothing
                     visible and the actual action was a second click most
                     people never made. The common case — out to the watch page
                     and keep a recording — is now the button itself, and the
                     chevron beside it holds the other two. */
                  <div className="flex items-center">
                    <Button
                      size="sm"
                      className="h-9 gap-1.5 rounded-l-full rounded-r-none border-r border-white/20 bg-[#ED1C24] px-4 font-semibold text-white shadow-[0_6px_20px_rgba(237,28,36,0.45)] hover:bg-[#c81820]"
                      disabled={broadcast.isPending || record.isPending}
                      onClick={() => goLiveIn5(() => {
                        broadcast.mutate("start");
                        record.mutate({ action: "start", signupId: current?.signupId ?? undefined });
                      })}
                      data-testid="button-broadcast-toggle"
                    >
                      <Signal className="h-3.5 w-3.5" />
                      {broadcast.isPending || record.isPending ? "Going live…" : "Go live"}
                    </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="sm"
                        aria-label="Other ways to go live"
                        className="h-9 rounded-l-none rounded-r-full bg-[#ED1C24] px-2.5 font-semibold text-white shadow-[0_6px_20px_rgba(237,28,36,0.45)] hover:bg-[#c81820]"
                        disabled={broadcast.isPending || record.isPending}
                        data-testid="button-broadcast-options"
                      >
                        <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72">
                      <DropdownMenuItem onClick={() => goLiveIn5(() => { broadcast.mutate("start"); record.mutate({ action: "start", signupId: current?.signupId ?? undefined }); })} data-testid="menu-go-live-record">
                        <Signal className="mr-2 h-4 w-4 text-[#ED1C24]" />
                        <span>
                          <span className="block font-semibold">Live stream + record <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Go live</span></span>
                          <span className="block text-xs text-muted-foreground">Out to every destination, and the file is saved</span>
                        </span>
                      </DropdownMenuItem>
                      {/* No "live stream only": every live show is recorded to our own cloud, so we never
                          depend on YouTube's copy (a 28-minute test went out with no file of ours). */}
                      <DropdownMenuItem onClick={() => record.mutate({ action: "start", signupId: current?.signupId ?? undefined })} data-testid="menu-record">
                        <Disc className="mr-2 h-4 w-4" />
                        <span>
                          <span className="block font-semibold">Record only</span>
                          <span className="block text-xs text-muted-foreground">Nothing goes out; the file is saved</span>
                        </span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  </div>
                )}
              </>
            )}

            {/* Who is at this desk: with Michael watching from a second
                machine, the bar says which seat this one is. */}
            {me0 && !hostSeats.some((h) => h.displayName.trim().toLowerCase() === me0.displayName.trim().toLowerCase()) && (
              <span className="ml-1 flex items-center gap-2 border-l border-white/15 pl-3" title={`${me0.displayName}${me0.title ? ` · ${me0.title}` : ""}`} data-testid="studio-manager">
                {me0.photoUrl ? (
                  <img src={me0.photoUrl} alt="" className="h-8 w-8 rounded-full object-cover ring-2 ring-[#F0A71F]/70" />
                ) : (
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0A71F]/20 text-xs font-bold text-[#F0A71F] ring-2 ring-[#F0A71F]/40">{me0.displayName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>
                )}
                <span className="hidden text-left leading-tight lg:block">
                  <span className="block text-xs font-semibold text-white">{me0.displayName}</span>
                  <span className="block text-[10px] text-white/55">{me0.title || "Studio host"}</span>
                </span>
              </span>
            )}
          </div>
        </div>

        {/* ------------------------------------------------ where you are in it */}
        {!isLive && (
        <div className="relative mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-white/10 pt-3">
          {steps.map((x, i) => {
            const isNow = step?.n === x.n;
            return (
              <div key={x.n} className="flex items-center gap-2">
                <div
                  className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-3 ${
                    isNow ? "bg-[#F0A71F] text-[#1a1200]" : x.done ? "text-white/70" : "text-white/35"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                      isNow ? "bg-[#1a1200] text-[#F0A71F]" : x.done ? "bg-emerald-500/25 text-emerald-300" : "bg-white/10"
                    }`}
                  >
                    {x.done ? <Check className="h-3 w-3" /> : x.n}
                  </span>
                  <span className="text-xs font-semibold">{x.label}</span>
                </div>
                {i < steps.length - 1 && <span className="h-px w-3 bg-white/15" aria-hidden="true" />}
              </div>
            );
          })}
        </div>
        )}
      </div>

      {/* --------------------------------------------------- what to do next */}
      {!isLive && step && (
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-[#F0A71F]/10 px-5 py-3">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#F0A71F] text-xs font-bold text-[#1a1200]">
            {step.n}
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">{step.label}.</span>{" "}
            <span className="text-muted-foreground">{step.hint}</span>
          </p>
          {step.n === 1 && (
            <Button
              size="sm"
              className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]"
              onClick={() =>
                navigator.clipboard.writeText(joinUrl).then(
                  () => toast({ title: "Join link copied", description: joinUrl }),
                  () => {},
                )
              }
              data-testid="button-copy-join"
            >
              <Copy className="h-3.5 w-3.5" /> Copy the join link
            </Button>
          )}
        </div>
      )}

      {/* ------------------------------------------------- the live surface */}
      {isLive && (
        <div
          className={`flex flex-col bg-[#04102b] ${
            focus ? "min-h-0 flex-1" : "h-[calc(100vh-15rem)] min-h-[520px]"
          }`}
        >
          <div className="flex min-h-0 flex-1">
            {/* green room, down the left, where a producer's eye already is */}
            <aside className="flex w-[300px] shrink-0 flex-col border-r border-white/10">
              {/* The rail is the show. One press cuts: its media on the stage,
                  its podcaster on, everyone else off. The dot by each face says
                  whether that person has actually arrived. */}
              {/* Every studio gets a rail, not just the event's own: a one-off
                  room is exactly where a countdown and a sponsor card earn
                  their keep. The agenda entries in the menu fold away when
                  there's no agenda behind them. */}
              <div className="flex min-h-0 flex-1 flex-col">
                  {/* A LIVE stage studio only: play each transition and break video once before the show (L8). */}
                  {studioId ? <StagePreflight studioId={studioId} /> : null}
                  <SceneRail
                    livePreview={onStage.length ? (
                      <div className={`grid h-full w-full gap-0.5 ${onStage.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                        {onStage.slice(0, 4).map((p) => (
                          <div key={p.id} className="relative overflow-hidden">
                            <FeedThumb feed={feeds.get(`p-${p.id}`)} initials={(p.displayName || "?").slice(0, 2).toUpperCase()} photo={p.photoUrl} fill />
                          </div>
                        ))}
                      </div>
                    ) : undefined}
                    scenes={scenes ?? []}
                    currentSceneId={studio?.currentSceneId ?? 0}
                    zone={zone}
                    runItems={runItems ?? []}
                    signups={signups ?? []}
                    desks={desks}
                    meEmail={viewerEmail || me0?.email}
                    presentNames={present.map((p) => p.displayName || "")}
                    people={present.filter((p) => p.email && !p.clientKey.startsWith("admin:")).map((p) => ({ email: p.email, name: p.displayName || p.email }))}
                    media={mediaItems ?? []}
                    searchable
                    busy={applyScene.isPending}
                    locked={scenesLocked.data?.locked !== false}
                    onApply={(id) => applyScene.mutate(id)}
                    onAdd={(spec) => (scenesLocked.data?.locked !== false ? toast({ title: "Scenes are locked for the show", description: "Nothing can be moved, added or deleted today." }) : addScene.mutate(spec))}
                    onPatch={(id, patch) => patchScene.mutate({ id, patch })}
                    onDelete={(id) => (scenesLocked.data?.locked !== false ? toast({ title: "Scenes are locked for the show", description: "Nothing can be moved, added or deleted today." }) : dropScene.mutate(id))}
                    onReorder={(ids) => reorderScenes.mutate(ids)}
                    onGenerate={() => generateScenes.mutate()}
                  />
              </div>
              {/* On stage stays — it is the thing a producer has to be able to
                  undo in one press. The green room moved to the bar above the
                  stage, which gives the whole rail to the scenes. */}
              {onStage.length > 0 && (
                <div className="shrink-0 border-t border-white/10 px-3 py-2.5">
                  <div className="mb-2 text-[12px] font-bold uppercase tracking-[0.14em] text-white/55">
                    On stage · {onStage.length}/{studio?.maxOnStage ?? 5}
                  </div>
                  <div className="space-y-1.5">
                    {onStage.map((p) => (
                      <div key={p.id} className="flex items-center gap-2 rounded-lg bg-[#ED1C24]/15 px-2 py-1.5">
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-white">
                          {p.displayName || "Unnamed"}
                          {roomStatus === "connected" && !feeds.has(`p-${p.id}`) && (
                            <span className="block truncate text-[11px] font-normal text-[#F0A71F]" title="They're on the page but not in the media room. Ask them to reload the link.">
                              {p.camReady ? "Not in the room — ask them to reload" : "Camera not on yet"}
                            </span>
                          )}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 gap-1 rounded-full px-2 text-[12px] text-white/70 hover:bg-white/10 hover:text-white"
                          onClick={() => setState.mutate({ id: p.id, state: "Green room" })}
                          data-testid={`button-live-down-${p.id}`}
                        >
                          <ArrowDown className="h-3 w-3" /> Off
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>

            {/* The programme as the audience gets it — a 16:9 frame, as big as
                the space allows — with the layouts underneath, like Restream. */}
            <div className="flex min-w-0 flex-1 flex-col bg-black">
            <div className="relative flex min-h-0 flex-1 items-center justify-center p-3 [container-type:size]">
            <div className="relative overflow-hidden rounded-lg ring-1 ring-white/10" style={{ width: "min(100%, calc(100cqh * 16 / 9))", aspectRatio: "16 / 9" }}>
              <StageGrid
                tiles={monitorTiles}
                // The monitor has to be the programme, not an approximation of
                // it: whatever the audience gets, the producer sees. Built by
                // the same function that builds the room's metadata, because
                // the hand-copied version of this object silently fell behind
                // and the rail's graphics reached air without ever reaching
                // the screen the producer was watching.
                meta={{
                  ...(studio ? stageMetaFromStudio(studio) : {}),
                  eventName: currentStudio?.name,
                  // Off air, the monitor rehearses: a taken scene shows here
                  // exactly as it would on air — the file rolls, the cameras
                  // grid — while the audience still sees standby. On air the
                  // monitor is the programme and standby outranks everything.
                  // Unless the producer rolled standby from this console: then it shows.
                  ...(!broadcasting && studio?.currentSceneId && !standbyRolled ? { fallbackPlaying: false } : {}),
                }}
                // Never muted. This carries other people's microphones and
                // nothing else — StageView builds its tiles from
                // room.remoteParticipants, so your own voice cannot be in it.
                //
                // Gating it on whether you were on stage was a mistake that
                // cost a live test: the producer went on stage, the monitor
                // muted, and they could no longer hear their guest. The echo
                // this was meant to prevent came from the self-preview and the
                // Hear me toggle, both of which are fixed at the source.
                muted={false}
                idleTitle={currentStudio?.name}
                onReorder={(ids) => patchStudio.mutate({ stageOrder: ids.join(",") })}
                // A scene set to "Switch to next scene" moves on when its clip
                // ends. The server checks the scene is still the one on air,
                // so a second console hearing the same end changes nothing.
                onMediaEnded={() => {
                  const id = studio?.currentSceneId;
                  if (id) void adminSend("POST", `/api/admin/scenes/${id}/ended`).then(() => refresh()).catch(() => {});
                }}
              />
              {recording && (
                <span className="pointer-events-none absolute right-4 top-4 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-[12px] font-semibold text-white">
                  <Disc className="h-3 w-3 text-[#ED1C24]" /> Recording
                </span>
              )}
              {!broadcasting && studio?.currentSceneId ? (
                <span className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-full bg-[#F0A71F] px-3 py-1.5 text-[12px] font-semibold text-[#1a1200]" data-testid="badge-rehearsal">
                  Rehearsal · only you see this
                </span>
              ) : null}
            </div>
            </div>
            <LayoutBar layout={studio?.stageLayout || "contain"} onLayout={setLayout} />
            <AlertDialog open={leaveAsk} onOpenChange={setLeaveAsk}>
              <AlertDialogContent data-testid="dialog-leave-unsaved">
                <AlertDialogHeader>
                  <AlertDialogTitle>You made some changes. Do you want to save them?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {(() => {
                      const sc = (scenes ?? []).find((x) => x.id === lookDirty?.sceneId);
                      return `The layout and background you set on ${sc ? `"${sc.name}"` : "this scene"} go with the scene, so taking it again puts them back up.`;
                    })()}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel data-testid="button-leave-stay">Stay</AlertDialogCancel>
                  <Button variant="outline" onClick={() => { setLookDirty(null); leaveNow(); }} data-testid="button-leave-discard">Don't save</Button>
                  <AlertDialogAction onClick={() => { saveLook(); leaveNow(); }} data-testid="button-leave-save">Save and leave</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            </div>

            {/* The graphics rail. It takes its width out of the stage rather
                than floating over it, so the picture the producer is judging
                is never partly covered by the panel they opened to change it. */}
            <StudioRail
              studio={studio ?? null}
              media={mediaItems ?? []}
              sceneBanner={currentSceneBanner}
              patch={(pch) => patchLook(pch as Record<string, unknown>)}
              uploadLogo={uploadLogo}
              logoBusy={logoBusy}
              adminGet={adminGet}
              adminSend={adminSend}
              studioId={studioId}
              chat={!isRoom && me0 ? (me0.studioHost ? <MichaelChat studioId={studioId ?? undefined} panel /> : <div className="rounded-lg bg-background p-2.5 text-foreground"><ProducerChat eventId={eventId} /></div>) : undefined}
              chatOpen={chatOpen}
              chatWaiting={deskWaiting}
              onMediaChanged={() => {
                refresh();
                // The rail's own list comes from the library, so an upload
                // has to reload that too or it never shows up.
                queryClient.invalidateQueries({ queryKey: ["/api/admin/media"] });
              }}
            />
          </div>

          {otherConsole && onCamera && micOn && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0A71F]/40 bg-[#F0A71F]/15 px-4 py-2 text-sm">
              <span className="flex items-center gap-2 text-white">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#F0A71F]" />
                Your microphone is also live in <span className="font-semibold">{otherConsole}</span> in another tab.
                That's what echoes.
              </span>
              <Button
                size="sm"
                className="h-7 shrink-0 rounded-full bg-[#F0A71F] text-xs font-semibold text-[#1a1200] hover:bg-[#f5b944]"
                onClick={() => void toggleMic()}
                data-testid="button-fix-feedback"
              >
                Mute me here
              </Button>
            </div>
          )}

          {/* the deck: share/mute on the left, YOU in the middle, volume on the right */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-10 border-t border-white/10 bg-[#000741] px-4 py-3">
            {/* The programme's own audio, on the left. Putting things on the
                stage moved to the + in the middle and to the Media panel in
                the rail — a deck button per source does not survive contact
                with a fourth source. */}
            {/* Mute stage and Listen used to sit here. Listen monitors the
                stage, and when the producer is the stage it plays their own
                voice back half a second late — every time, read as a fault in
                the room. The level meter answers "is my mic on" without
                putting sound in anyone's ears, so the monitor went with it. */}
            <div />

            {/* Zoom-style cam + mic toggles — always visible, first click joins the room */}
            {/* Your own camera and mic, the way every conference app draws
                them: the same stacked icon as the rest of the deck, red only
                on the slash. Two filled red blocks read as an error state
                rather than as "off", which is the normal way to sit in a
                studio before you are called up. */}
            <div className="flex items-center gap-1" data-testid="deck-you">
              <button
                type="button"
                onClick={() => { if (!onCamera) setOnCamera(true); void toggleCam(); }}
                title={onCamera && camOn ? "Turn your camera off" : "Turn your camera on"}
                aria-label={onCamera && camOn ? "Turn your camera off" : "Turn your camera on"}
                className="flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                data-testid="button-deck-cam"
              >
                {onCamera && camOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5 text-[#ED1C24]" />}
                <span className="w-full truncate text-center">{onCamera && camOn ? "Camera" : "Camera off"}</span>
              </button>
              <button
                type="button"
                onClick={() => { if (!onCamera) setOnCamera(true); void toggleMic(); }}
                title={onCamera && micOn ? "Mute yourself" : "Unmute yourself"}
                aria-label={onCamera && micOn ? "Mute yourself" : "Unmute yourself"}
                className="flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                data-testid="button-deck-mic"
              >
                {onCamera && micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5 text-[#ED1C24]" />}
                <span className="w-full truncate text-center">{onCamera && micOn ? "Mic" : "Muted"}</span>
              </button>

              {/* Are you actually making a sound?
                  Without this the only way to answer that is Listen, which
                  plays the stage back — and when you are the stage, that is
                  your own voice half a second late. It reads as a fault, and
                  it is the reason a producer ends up debugging an echo
                  instead of checking a microphone. Bars move, mic works. */}
              <span
                className="flex h-9 items-end gap-[3px] self-center px-1"
                title={onCamera && micOn ? "Your microphone level" : "Unmute to see your level"}
                aria-label="Microphone level"
                data-testid="deck-mic-level"
              >
                {Array.from({ length: 7 }).map((_, i) => {
                  const lit = onCamera && micOn && level * 7 > i;
                  return (
                    <span
                      key={i}
                      className={`w-[3px] rounded-full transition-[height,background-color] duration-75 ${
                        lit ? "bg-[#F0A71F]" : "bg-white/20"
                      }`}
                      style={{ height: `${6 + i * 3}px` }}
                    />
                  );
                })}
              </span>

              <button
                type="button"
                onClick={() => setHearSelf((v) => !v)}
                title={hearSelf ? "Stop hearing yourself" : "Hear yourself in your headphones (no delay)"}
                aria-label="Hear yourself"
                aria-pressed={hearSelf}
                className={`flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none transition-colors hover:bg-white/10 ${
                  hearSelf ? "text-[#F0A71F]" : "text-white/70 hover:text-white"
                }`}
                data-testid="button-deck-hear-self"
              >
                {hearSelf ? <Headphones className="h-5 w-5" /> : <Headphones className="h-5 w-5 opacity-60" />}
                <span className="w-full truncate text-center">{hearSelf ? "Hearing" : "Hear me"}</span>
              </button>

              {/* Onto the stage, from where you are. */}
              {onCamera && me && (
                <button
                  type="button"
                  // Going on stage turns the camera on. Going on with it off
                  // puts a black rectangle on the broadcast, which is never
                  // what anybody means by "put me on" — and it is exactly what
                  // happened: a minute of stage time recorded with no picture.
                  onClick={() => {
                    if (!meOnStage && !camOn) void toggleCam();
                    setState.mutate({ id: me.id, state: meOnStage ? "Green room" : "On stage" });
                  }}
                  disabled={setState.isPending}
                  title={meOnStage ? "Take yourself off the stage" : "Put yourself on the stage"}
                  className={`ml-1 flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none transition-colors ${
                    meOnStage ? "bg-[#ED1C24] text-white" : "bg-white/10 text-white hover:bg-white/20"
                  }`}
                  data-testid="button-deck-self-stage"
                >
                  <Radio className="h-5 w-5" />
                  <span className="w-full truncate text-center">{meOnStage ? "On stage" : "Go on stage"}</span>
                </button>
              )}

              {/* Add a source. Everything that can be put on the stage lives
                  behind one button, the way it does in every conference deck,
                  so the bar stays the same width as sources are added. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title="Put something on the stage"
                    className="ml-1 flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                    data-testid="button-deck-add"
                  >
                    <Plus className="h-5 w-5" />
                    <span className="w-full truncate text-center">Add</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center" side="top">
                  <DropdownMenuItem onSelect={() => setMediaPicker("image")} data-testid="menu-add-image">
                    <ImageIcon className="mr-2 h-4 w-4" /> Image
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMediaPicker("video")} data-testid="menu-add-video">
                    <Film className="mr-2 h-4 w-4" /> Video
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMediaPicker("presentations")} data-testid="menu-add-presentation">
                    <Clapperboard className="mr-2 h-4 w-4" /> Presentation
                  </DropdownMenuItem>
                  {studio?.stageMediaPlaying && (
                    <DropdownMenuItem
                      onSelect={() => putOnStage.mutate({ action: "stop" })}
                      data-testid="menu-add-clear"
                    >
                      <Square className="mr-2 h-4 w-4" /> Back to the cameras
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* "You're live": Alex's voice in the ears of everyone on stage, and a
                  green flash on their screen. Never on air. The guests' go signal. */}
              {isLive && !isRoom && (
                <button
                  type="button"
                  title="Tell the people on stage they're live (they hear it, viewers don't)"
                  onClick={() => {
                    adminSend("POST", "/api/admin/studio/notice", { text: "You're live! Go, go, go!", to: "stage", cue: "live" })
                      .then(() => toast({ title: "Cue sent", description: "Everyone on stage hears \"You're live and ready to go.\"" }))
                      .catch((e: Error) => toast({ title: "Couldn't send the cue", description: e.message, variant: "destructive" }));
                  }}
                  className="flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-emerald-300 transition-colors hover:bg-emerald-500/15 hover:text-emerald-200"
                  data-testid="button-deck-cue-live"
                >
                  <Radio className="h-5 w-5" />
                  <span className="w-full truncate text-center">Cue: live</span>
                </button>
              )}

              {/* A pop-up, Zoom-style: to everyone, the stage, the green room
                  or one person. It covers the top of their screen with a sound
                  until they press Got it — chat alone was missed all day. */}
              {!isRoom && <PopupComposer adminSend={adminSend} studioId={studioId ?? undefined} people={present.filter((p) => p.email && !p.clientKey.startsWith("admin:")).map((p) => ({ email: p.email, name: p.displayName, state: p.state }))} />}

              {/* Standby, down here with the other show controls rather than up
                  beside the destinations and End stream: roll or stop it, and
                  pick which clip it plays. */}
              {isLive && !isRoom && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title={studio?.fallbackPlaying ? "Standby clip is rolling" : "Standby clip"}
                      className={`flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none transition-colors ${studio?.fallbackPlaying ? "bg-[#F0A71F] text-[#1a1200]" : "text-white/70 hover:bg-white/10 hover:text-white"}`}
                      data-testid="button-deck-standby"
                    >
                      <PlayCircle className="h-5 w-5" />
                      <span className="w-full truncate text-center">{studio?.fallbackPlaying ? "Standby on" : "Standby"}</span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="center" side="top" className="w-64">
                    <DropdownMenuItem
                      disabled={!studio?.fallbackVideoUrl}
                      onSelect={() => {
                        const next = !studio?.fallbackPlaying;
                        setStandbyRolled(next);
                        patchStudio.mutate({ fallbackPlaying: next });
                      }}
                      className="gap-2 font-semibold"
                      data-testid="menu-standby-toggle"
                    >
                      <PlayCircle className="h-4 w-4" />
                      {studio?.fallbackPlaying ? `Stop ${studio?.fallbackLabel || "the standby clip"}` : studio?.fallbackVideoUrl ? `Roll it: ${studio?.fallbackLabel || "standby"}` : "Pick a standby clip below"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    {/* Picking one plays it. It used to only tick it for later,
                        so a press on "Tonight's lineup" looked like Standby
                        doing nothing (6 Oct AAR). */}
                    <DropdownMenuLabel className="text-xs text-muted-foreground">Play now</DropdownMenuLabel>
                    {(standbyLoops.data?.loops ?? []).map((l) => (
                      <DropdownMenuItem
                        key={l.url}
                        onSelect={() => {
                          setStandbyRolled(true);
                          patchStudio.mutate({ fallbackVideoUrl: l.url, fallbackLabel: l.label, fallbackPlaying: true });
                        }}
                        data-testid="menu-standby-loop"
                      >
                        <Check className={`mr-2 h-3.5 w-3.5 ${studio?.fallbackVideoUrl === l.url ? "opacity-100" : "opacity-0"}`} />
                        {l.label}
                      </DropdownMenuItem>
                    ))}
                    {standbyLoops.data && standbyLoops.data.loops.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No loops yet.</p>}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {/* A host's messages from the team, with how many they haven't read. */}
              {me0?.studioHost && !isRoom && (
                <button
                  type="button"
                  title="Messages from the team"
                  onClick={() => { setChatOpen((n) => n + 1); teamUnread.markSeen(); }}
                  className="relative flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                  data-testid="button-deck-chat"
                >
                  <MessagesSquare className="h-5 w-5" />
                  <span className="w-full truncate text-center">Chat</span>
                  {teamUnread.count > 0 && (
                    <span className="absolute right-3 top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ED1C24] px-1.5 text-[11px] font-bold text-white" data-testid="badge-team-unread">{teamUnread.count}</span>
                  )}
                </button>
              )}

              {/* The handful of settings you might actually change mid-show.
                  Everything else stays on the Set tab, where there is room to
                  read it. */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    title="Studio settings"
                    className="flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                    data-testid="button-deck-settings"
                  >
                    <Settings2 className="h-5 w-5" />
                    <span className="w-full truncate text-center">Settings</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="center" side="top" className="w-72 space-y-3">
                  {/* The event planner's two choices (6 Oct AAR): how the show
                      moves between scenes, and what taking a scene does to the
                      people on stage. A scene can override either. */}
                  <div>
                    <Label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Moving between scenes</Label>
                    <Select value={studio?.transitionMode ?? "auto"} onValueChange={(v) => patchStudio.mutate({ transitionMode: v })}>
                      <SelectTrigger className="mt-1 h-9" data-testid="select-deck-transition"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">SI-Auto: on "We're done" or when a clip ends</SelectItem>
                        <SelectItem value="manual">Manual: only when you press</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-[11px] text-muted-foreground">Never on the clock while someone live is on stage.</p>
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">When a scene is taken</Label>
                    <Select value={studio?.stageOnTake ?? "smart"} onValueChange={(v) => patchStudio.mutate({ stageOnTake: v })}>
                      <SelectTrigger className="mt-1 h-9" data-testid="select-deck-stage-on-take"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="smart">Smart: a show brings its own people</SelectItem>
                        <SelectItem value="keep">Keep everyone on stage</SelectItem>
                        <SelectItem value="clear">Clear the stage</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-[11px] text-muted-foreground">A scene's own people always come on with it.</p>
                  </div>
                  <div className="border-t border-border" />
                  {/* Which microphone, speaker and camera. The browser used to
                      pick silently, so every audio problem started as a guess:
                      wrong device, wrong output, or a real fault, and no way
                      to tell them apart from the outside. */}
                  {([
                    ["audioinput", "Microphone"],
                    ["audiooutput", "Speaker"],
                    ["videoinput", "Camera"],
                  ] as const).map(([kind, label]) => {
                    const list = devices.filter((d) => d.kind === kind);
                    if (!list.length) return null;
                    return (
                      <div key={kind}>
                        <Label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                          {label}
                        </Label>
                        <Select
                          value={activeDevice[kind] ?? list[0]?.deviceId}
                          onValueChange={(v) => void switchDevice(kind, v)}
                        >
                          <SelectTrigger className="mt-1 h-9" data-testid={`select-device-${kind}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {list.map((d, i) => (
                              <SelectItem key={d.deviceId} value={d.deviceId}>
                                {d.label || `${label} ${i + 1}`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    );
                  })}
                  <div className="border-t border-border pt-3">
                    <Label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      People on stage at once
                    </Label>
                    <Select
                      value={String(studio?.maxOnStage ?? 5)}
                      onValueChange={(v) => patchStudio.mutate({ maxOnStage: Number(v) })}
                    >
                      <SelectTrigger className="mt-1 h-9" data-testid="select-deck-max-on-stage">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      Studio status
                    </Label>
                    <Select
                      value={studio?.status ?? "Offline"}
                      onValueChange={(v) => patchStudio.mutate({ status: v })}
                    >
                      <SelectTrigger className="mt-1 h-9" data-testid="select-deck-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STUDIO_STATUSES.map((st) => (
                          <SelectItem key={st} value={st}>
                            {st}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </PopoverContent>
              </Popover>
            </div>

            {/* Where other people are, on the right — they open a tab rather
                than changing what is on air, so they do not belong next to
                the controls that do. */}
            <div className="flex items-center justify-end gap-1">
              <a href={joinUrl} target="_blank" rel="noreferrer" title="Open the green room" data-testid="link-deck-green-room">
                <span className="flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                  <Users className="h-5 w-5" />
                  <span className="w-full truncate text-center">Green room</span>
                </span>
              </a>
              <a href={watchUrl} target="_blank" rel="noreferrer" title="Open the watch page" data-testid="link-deck-watch">
                <span className="flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                  <Radio className="h-5 w-5" />
                  <span className="w-full truncate text-center">Watch page</span>
                </span>
              </a>
            </div>
          </div>
        </div>
      )}

      <Dialog open={mediaPicker !== null} onOpenChange={(o) => !o && setMediaPicker(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Put something on the stage</DialogTitle>
            <DialogDescription>
              This replaces the cameras on air until you stop it. The standby clip still overrides everything.
            </DialogDescription>
          </DialogHeader>

          {/* Tab bar */}
          <div className="flex gap-1 rounded-lg bg-muted p-1 shrink-0">
            {([["media", "Media Library"], ["presentations", "Presentations"]] as const).map(([tab, label]) => (
              <button
                key={tab}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${mediaPicker === tab || (tab === "media" && mediaPicker !== "presentations") ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => setMediaPicker(tab === "media" ? "all" : "presentations")}
              >{label}</button>
            ))}
          </div>

          {mediaPicker === "presentations" ? (
            <div className="flex flex-col gap-4 overflow-y-auto">
              {/* Upload form */}
              <form onSubmit={uploadPresentation} className="flex flex-col gap-2 rounded-xl border border-dashed p-4">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Upload slide images</p>
                <input
                  className="text-sm"
                  type="text"
                  placeholder="Presentation name"
                  value={presName}
                  onChange={(e) => setPresName(e.target.value)}
                />
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="text-sm"
                  onChange={(e) => setPresFiles(e.target.files)}
                />
                <Button type="submit" size="sm" disabled={presUploading || !presFiles?.length} className="self-start gap-1.5">
                  {presUploading ? "Uploading…" : `Upload ${presFiles?.length ?? 0} slide${(presFiles?.length ?? 0) !== 1 ? "s" : ""}`}
                </Button>
              </form>
              {/* Presentation list */}
              {presData.map((pres) => {
                const cur = presSlideIdx[pres.id] ?? 0;
                const slide = pres.slides[cur];
                return (
                  <div key={pres.id} className="rounded-xl border p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-sm truncate">{pres.name}</p>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-xs text-muted-foreground">{cur + 1}/{pres.slides.length}</span>
                        <Button size="icon" variant="ghost" className="h-7 w-7" disabled={cur === 0} onClick={() => setPresSlideIdx((s) => ({ ...s, [pres.id]: cur - 1 }))}>‹</Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" disabled={cur >= pres.slides.length - 1} onClick={() => setPresSlideIdx((s) => ({ ...s, [pres.id]: cur + 1 }))}>›</Button>
                        <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" disabled={!slide} onClick={() => slide && putOnStage.mutate({ action: "play", url: slide.url, kind: "image", label: `${pres.name} · Slide ${cur + 1}` })}>
                          On stage
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => deletePresentation.mutate(pres.id)}>×</Button>
                      </div>
                    </div>
                    {slide && <img src={slide.url} alt={`Slide ${cur + 1}`} className="w-full rounded-lg object-contain max-h-40 bg-black" />}
                    {/* Slide strip */}
                    <div className="flex gap-1 overflow-x-auto pb-1">
                      {pres.slides.map((s, i) => (
                        <button key={s.id} onClick={() => setPresSlideIdx((p) => ({ ...p, [pres.id]: i }))}
                          className={`shrink-0 rounded border-2 ${i === cur ? "border-primary" : "border-transparent"}`}
                        >
                          <img src={s.url} alt={`Slide ${i + 1}`} className="h-12 w-20 object-contain rounded bg-black" />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {presData.length === 0 && !presUploading && (
                <p className="text-sm text-muted-foreground text-center py-4">No presentations yet. Upload slide images above.</p>
              )}
            </div>
          ) : (
            <MediaLibrary
              adminGet={adminGet}
              adminSend={adminSend}
              studioId={studioId}
              playingUrl={studio?.stageMediaUrl ?? ""}
              isPlaying={Boolean(studio?.stageMediaPlaying)}
              onChanged={refresh}
              only={mediaPicker === "all" || mediaPicker === null ? undefined : (mediaPicker as "image" | "video")}
              compact
            />
          )}
        </DialogContent>
      </Dialog>

      {!isLive && (
      <CardContent className="flex flex-col gap-6 pt-6">
        {studio?.fallbackPlaying && (
          <div
            className={`flex items-start gap-3 rounded-xl border-2 p-4 ${
              broadcasting ? "border-[#ED1C24] bg-[#ED1C24]/10" : "border-[#F0A71F] bg-[#F0A71F]/10"
            }`}
          >
            <AlertTriangle
              className={`mt-0.5 h-5 w-5 shrink-0 ${broadcasting ? "text-[#ED1C24]" : "text-[#F0A71F]"}`}
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold">
                {broadcasting ? "Standby video is on the air." : "Standby is armed, but nothing is going out."}
              </p>
              <p className="mt-0.5 break-words text-sm text-muted-foreground">
                {studio.fallbackLabel || studio.fallbackVideoUrl}.{" "}
                {broadcasting
                  ? "Everyone in the green room has been told to hold."
                  : "It will be the first thing the audience sees the moment you go out live."}
              </p>
              {standbyProblem(studio.fallbackVideoUrl) && (
                <p className="mt-2 text-sm font-medium text-[#ED1C24]">
                  {standbyProblem(studio.fallbackVideoUrl)}
                </p>
              )}
            </div>
          </div>
        )}

        {isPrimary && (current || next) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["On air now", current],
              ["Up next", next],
            ].map(([label, item]) => (
              <div
                key={label as string}
                className={`rounded-xl border p-4 ${
                  label === "On air now" ? "border-[#053877]/25 bg-[#053877]/5" : "border-border bg-muted/30"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <Clock className="h-3 w-3 text-primary" /> {label as string}
                </div>
                {item ? (
                  <>
                    <div className="mt-1 text-sm font-semibold">{(item as RunItemRow).title}</div>
                    <div className="mt-0.5 tabular-nums text-xs text-muted-foreground">
                      {formatTimeInZone(new Date((item as RunItemRow).startAtUtc), zone)} ET
                      {(item as RunItemRow).durationMinutes ? ` · ${(item as RunItemRow).durationMinutes}m` : ""}
                    </div>
                    {(item as RunItemRow).notes && (
                      <p className="mt-1.5 whitespace-pre-line text-xs text-muted-foreground">
                        {(item as RunItemRow).notes}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">Nothing scheduled.</p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Capacity is the one thing about the room you decide beforehand. */}
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-muted/25 p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
            <Radio className="h-3.5 w-3.5 text-primary" /> Stage size
          </div>
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            How many people can be on air at once. The producer can't exceed this mid-show.
          </p>
          <Select
            value={String(studio?.maxOnStage ?? 5)}
            onValueChange={(v) => patchStudio.mutate({ maxOnStage: Number(v) })}
          >
            <SelectTrigger className="h-9 w-[112px] text-sm" data-testid="select-studio-capacity">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[2, 3, 4, 5, 6, 8].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  Max {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* ------------------------------------------------------------ output */}
        <section>
          <h3 className="mb-3 text-sm font-bold uppercase tracking-[0.12em]" style={HEADLINE_FONT}>
            Where it goes
          </h3>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-[#053877]/30 bg-[#053877]/5 p-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#053877] text-white">
                <Radio className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">Our own watch page · always on</div>
                <p className="text-xs text-muted-foreground">
                  The audience watches here with no delay. Everything below is in addition to this, never instead of it.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  onClick={() =>
                    navigator.clipboard.writeText(watchUrl).then(
                      () => toast({ title: "Watch link copied", description: watchUrl }),
                      () => {},
                    )
                  }
                  data-testid="button-copy-watch"
                >
                  {watchUrl.replace(/^https?:\/\//, "")} <Copy className="h-3 w-3" />
                </button>
                <a
                  href={watchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
                  data-testid="link-open-watch"
                >
                  Open
                </a>
              </div>
            </div>

            <Destinations
              adminGet={adminGet}
              adminSend={adminSend}
              broadcasting={broadcasting}
              signups={signups ?? []}
            />

            <div className="grid gap-4">
              <div className="rounded-2xl border border-border bg-muted/25 p-4">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <PlayCircle className="h-3.5 w-3.5 text-[#F0A71F]" /> Standby video
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  One button rolls this if something goes wrong. Keep something here at all times.
                </p>

                {studio?.fallbackVideoUrl ? (
                  <div className="mt-3 flex items-center gap-3 rounded-xl border border-border bg-background p-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#053877] text-white">
                      <PlayCircle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">
                        {studio.fallbackLabel || "Standby clip"}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {youtubeId(studio.fallbackVideoUrl) ? "YouTube video" : studio.fallbackVideoUrl}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      onClick={() => patchStudio.mutate({ fallbackVideoUrl: "", fallbackLabel: "" })}
                      aria-label="Remove the standby clip"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                    Nothing queued. If the show falls over, the audience sees a holding card.
                  </p>
                )}

                <StandbyFreshness adminGet={adminGet} eventId={eventId} />

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    ref={standbyFileRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadStandby(f);
                      e.target.value = "";
                    }}
                    data-testid="input-standby-file"
                  />
                  <Button
                    size="sm"
                    className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]"
                    disabled={standbyBusy}
                    onClick={() => standbyFileRef.current?.click()}
                    data-testid="button-standby-upload"
                  >
                    <Upload className="h-3.5 w-3.5" /> {standbyBusy ? "Uploading…" : "Upload a clip"}
                  </Button>
                  <span className="text-xs text-muted-foreground">or paste a YouTube link</span>
                </div>

                <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_140px]">
                  <Input
                    placeholder="https://youtu.be/…"
                    value={fallbackUrl ?? studio?.fallbackVideoUrl ?? ""}
                    onChange={(e) => setFallbackUrl(e.target.value)}
                    data-testid="input-studio-fallback-url"
                  />
                  <Input
                    placeholder="Sponsor reel"
                    value={fallbackLabel ?? studio?.fallbackLabel ?? ""}
                    onChange={(e) => setFallbackLabel(e.target.value)}
                    data-testid="input-studio-fallback-label"
                  />
                </div>
                {standbyProblem(fallbackUrl ?? studio?.fallbackVideoUrl ?? "") && (
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-[#ED1C24]">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    {standbyProblem(fallbackUrl ?? studio?.fallbackVideoUrl ?? "")}
                  </p>
                )}
                {youtubeId(fallbackUrl ?? studio?.fallbackVideoUrl ?? "") && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    YouTube plays, but whether it carries sound is the browser's call. For a real emergency, upload the
                    file.
                  </p>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 rounded-full"
                  disabled={fallbackUrl === null && fallbackLabel === null}
                  onClick={() => {
                    patchStudio.mutate({
                      fallbackVideoUrl: fallbackUrl ?? studio?.fallbackVideoUrl ?? "",
                      fallbackLabel: fallbackLabel ?? studio?.fallbackLabel ?? "",
                    });
                    setFallbackUrl(null);
                    setFallbackLabel(null);
                  }}
                  data-testid="button-studio-save-fallback"
                >
                  Save the link
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                <Clapperboard className="h-3.5 w-3.5 text-primary" /> Scenes
              </div>
              <p className="mb-3 mt-1 text-xs text-muted-foreground">
                Scenes are built and reordered on the rail in the Live tab, where you actually use them. This is the
                other way in: set the stage how you want it, then save that exact state under a name.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {(scenes ?? []).map((sc) => (
                  <span
                    key={sc.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background py-1 pl-3 pr-1 text-xs font-medium"
                  >
                    {sc.name}
                    <button
                      type="button"
                      className="rounded-full p-1 text-muted-foreground hover:text-destructive"
                      onClick={() => dropScene.mutate(sc.id)}
                      aria-label={`Remove ${sc.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (sceneName.trim()) {
                      saveScene.mutate(sceneName.trim());
                      setSceneName("");
                    }
                  }}
                >
                  <Input
                    className="h-8 w-40 text-xs"
                    placeholder="Name this scene"
                    value={sceneName}
                    onChange={(e) => setSceneName(e.target.value)}
                    data-testid="input-scene-name"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 rounded-full text-xs"
                    disabled={!sceneName.trim() || saveScene.isPending}
                    data-testid="button-scene-save"
                  >
                    <Plus className="h-3 w-3" /> Save the stage
                  </Button>
                </form>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                <ImageIcon className="h-3.5 w-3.5 text-primary" /> Graphics
              </div>
              <p className="mb-3 mt-1 text-xs text-muted-foreground">
                A logo in the corner of the frame, above every scene — cameras, clips and the break clock alike. It
                reaches the recording and every destination, because it's burned into the picture, not laid over the
                player. PNG or SVG with a transparent background sits best.
              </p>

              <div className="flex flex-wrap items-start gap-4">
                <div
                  className="relative flex h-24 w-40 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border"
                  style={{ background: "linear-gradient(135deg,#0a1628 0%,#1a2a4a 100%)" }}
                >
                  {studio?.logoUrl ? (
                    <img
                      src={studio.logoUrl}
                      alt=""
                      className={`absolute max-h-[38%] max-w-[38%] object-contain transition-opacity ${
                        studio.logoVisible ? "opacity-100" : "opacity-25"
                      } ${
                        studio.logoCorner === "top-left"
                          ? "left-2 top-2"
                          : studio.logoCorner === "bottom-left"
                            ? "bottom-2 left-2"
                            : studio.logoCorner === "bottom-right"
                              ? "bottom-2 right-2"
                              : "right-2 top-2"
                      }`}
                      data-testid="img-logo-preview"
                    />
                  ) : (
                    <span className="text-[11px] text-white/40">No logo yet</span>
                  )}
                </div>

                <div className="flex min-w-[15rem] flex-1 flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={logoFileRef}
                      type="file"
                      accept="image/png,image/svg+xml,image/webp,image/jpeg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadLogo(f);
                        e.target.value = "";
                      }}
                      data-testid="input-studio-logo"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1.5 rounded-full text-xs"
                      disabled={logoBusy}
                      onClick={() => logoFileRef.current?.click()}
                      data-testid="button-upload-logo"
                    >
                      <Upload className="h-3.5 w-3.5" /> {logoBusy ? "Uploading…" : studio?.logoUrl ? "Replace" : "Upload a logo"}
                    </Button>
                    {studio?.logoUrl && (
                      <label className="flex items-center gap-2 text-xs font-medium">
                        <Switch
                          checked={Boolean(studio.logoVisible)}
                          onCheckedChange={(v) => patchStudio.mutate({ logoVisible: v })}
                          data-testid="switch-logo-visible"
                        />
                        {studio.logoVisible ? "On air" : "Hidden"}
                      </label>
                    )}
                  </div>

                  {studio?.logoUrl && (
                    <>
                      <div>
                        <Label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                          Corner
                        </Label>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {LOGO_CORNERS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => patchStudio.mutate({ logoCorner: c })}
                              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                                (studio.logoCorner || "top-right") === c
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "border-border hover:bg-muted"
                              }`}
                              data-testid={`button-logo-corner-${c}`}
                            >
                              {c.replace("-", " ")}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <Label
                          htmlFor="logo-size"
                          className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground"
                        >
                          Size — {studio.logoSize || 96}px on a 1280-wide frame
                        </Label>
                        <input
                          id="logo-size"
                          type="range"
                          min={40}
                          max={320}
                          step={8}
                          value={studio.logoSize || 96}
                          onChange={(e) => patchStudio.mutate({ logoSize: Number(e.target.value) })}
                          className="mt-1.5 w-full accent-[#F0A71F]"
                          data-testid="input-logo-size"
                        />
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Scales with the frame, so it looks the same on the stream as it does here.
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                <Film className="h-3.5 w-3.5 text-primary" /> Media you can put on the stage
              </div>
              <p className="mb-3 mt-1 text-xs text-muted-foreground">
                Intros, outros and sponsor reels the podcasters uploaded, ready to roll on air.
              </p>
              <MediaLibrary
                adminGet={adminGet}
                adminSend={adminSend}
                studioId={studioId}
                playingUrl={studio?.stageMediaUrl ?? ""}
                isPlaying={Boolean(studio?.stageMediaPlaying)}
                onChanged={refresh}
              />
            </div>

            {(feeds2 ?? []).length > 0 && (
              <div className="rounded-2xl border border-border bg-muted/25 p-4">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  <Cable className="h-3.5 w-3.5 text-primary" /> Their own encoders
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  These podcasters push in from their own software. They arrive in the green room like anyone else.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  {(feeds2 ?? []).map((f) => (
                    <div
                      key={f.id}
                      className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-3"
                      data-testid={`ingress-${f.id}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{f.displayName || f.ownerEmail}</div>
                        <div className="truncate font-mono text-xs text-muted-foreground">key {f.keyHint}</div>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {f.status === "2" ? "Receiving" : f.status === "1" ? "Waiting for their stream" : "Set up"}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() => dropIngress.mutate(f.id)}
                        aria-label="Remove this feed"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </CardContent>
      )}
    </Card>
  );
}

/** The console's pop-up sender: who, what, send. */
function PopupComposer({ studioId, people, adminSend }: { studioId?: number; people: { email: string; name: string; state: string }[]; adminSend: Props["adminSend"] }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await adminSend("POST", "/api/admin/studio/notice", { studioId, to, text });
      toast({ title: "Pop-up sent", description: to === "" ? "Everyone in the studio sees it." : to === "stage" ? "Everyone on stage sees it." : to === "greenroom" ? "Everyone in the green room sees it." : `${people.find((p) => p.email === to)?.name ?? to} sees it.` });
      setText("");
      setOpen(false);
    } catch (e) {
      toast({ title: "Couldn't send the pop-up", description: (e as Error).message, variant: "destructive" });
    }
    setBusy(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" title="Send a pop-up message" className="flex w-[4.75rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium leading-none text-[#F0A71F] transition-colors hover:bg-[#F0A71F]/15" data-testid="button-deck-popup">
          <MessagesSquare className="h-5 w-5" />
          <span className="w-full truncate text-center">Pop-up</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" side="top" className="w-80 space-y-3">
        <div>
          <Label className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">To</Label>
          <Select value={to || "everyone"} onValueChange={(v) => setTo(v === "everyone" ? "" : v)}>
            <SelectTrigger className="mt-1 h-9" data-testid="select-popup-to"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="everyone">Everyone</SelectItem>
              <SelectItem value="stage">Everyone on stage</SelectItem>
              <SelectItem value="greenroom">Everyone in the green room</SelectItem>
              {people.map((p) => (
                <SelectItem key={p.email} value={p.email}>{p.name} · {p.state === "On stage" ? "on stage" : "green room"}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Textarea rows={3} maxLength={400} value={text} onChange={(e) => setText(e.target.value)} placeholder="You're on in 2 minutes." data-testid="input-popup-text" />
        <Button className="w-full" disabled={busy || !text.trim()} onClick={() => void send()} data-testid="button-popup-send">
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Send pop-up
        </Button>
      </PopoverContent>
    </Popover>
  );
}
