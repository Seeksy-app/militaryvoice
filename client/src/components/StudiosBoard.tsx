// The Studios page's body (Andrew, 28 Nov: "Yes, build it" to exports/studios-hybrid-mockup, folders later). On top,
// Up next: the soonest scheduled studio with its time, or Continue with the last edited one. Then Coming up (the other
// scheduled studios, hidden when there are none), Most recent, a full-width list newest edit first, and Choose from
// our templates (New studio in the header scrolls there) (Andrew, 29 Nov: "'Choose from our templates' at the bottom,
// and then up at the top, 'most recent'"). A host with no studios gets only the templates. Automatic "Before <date>" copies stay out of the list, under Restore an earlier version beside the templates. Each studio's actions are icons named on hover.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ScheduledActions, type ScheduledRow } from "@/components/ScheduledActions";
import { CalendarDays, Check, ChevronRight, Copy, History, Link2, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { boxesOf, type MiniBox } from "@/components/room/ScenesPanel";
import { bgCss, type Background, type Scene } from "@/components/room/look";
import { TEMPLATES, type TemplateId } from "@shared/studioTemplates";
import { scheduleLabel, scheduledLine, type ScheduleKind } from "@shared/studioSchedule";

const NAVY = "#053877";
const KEY = "/api/host/my-studio/setups";
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";

type Status = "draft" | "recorded" | "live";
type Card = {
  id: string; name: string; savedAt: string; usedAt: string; editedAt?: string; auto?: boolean; status: Status; active?: boolean;
  scenes: number; first?: Partial<Scene> | null; bg?: Background | null;
  /** When it's next on (Engineering's schedule, server/studioSetups.ts): the creator's own zone and live or recording. */
  scheduledAt?: string | null; tz?: string | null; kind?: ScheduleKind | null;
  /** Its latest recording (Engineering): the card shows a frame from it once the file is ready. */
  recordingId?: number | null;
  /** The photo of the guest it's for, or was recorded with (server/studioGuestPicture.ts); "" when there's none. */
  guestPicture?: string;
  /** Each time it was really used (Engineering): a Record, or a Go live (with or without its recording), newest first. */
  sessions?: Session[];
};
/** A line from the server (server/studioSessions.ts). sec: the recording's length once ready, else start to stop, else null. */
type Session = { kind: "recorded" | "live"; at: string; endedAt?: string; recordingId?: number; ready?: boolean; sec: number | null };
type Current = { name: string; usedAt: string; scenes: number; first: Partial<Scene> | null; bg?: Background | null };
/** `upcoming` is soonest first, past times dropped; `backups` are the "Before <date>" copies for Restore. */
type Setups = { current: Current | null; setups: Card[]; upcoming?: Card[]; backups?: Card[] };

/* ── Words ── */

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/**
 * A real date and time in the viewer's zone (Andrew, 29 Nov: "Add date/time stamp"; "2 h ago" / "yesterday" read
 * wrong just after midnight): "Edited today, 12:41 am", "Edited Nov 28, 10:14 pm".
 */
function edited(iso: string): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s?([AP])M$/, (_, x: string) => ` ${x.toLowerCase()}m`);
  const day = d.toDateString() === now.toDateString() ? "today" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
  return `Edited ${day}, ${time}`;
}
/** "Today, 2:40 pm", "Dec 18, 9:15 am": the same date and time words as Edited. */
const stamp = (iso: string) => edited(iso).replace(/^Edited t/, "T").replace(/^Edited /, "");
/** "18 min", "1 hr 4 min"; nothing under a minute or without a length. */
function length(sec?: number | null): string {
  const m = Math.round((sec ?? 0) / 60);
  if (m < 1) return "";
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`;
}
const upcoming = (c: Card) => !!c.scheduledAt && Date.parse(c.scheduledAt) > Date.now();
const editedOf = (c: Card) => c.editedAt || c.usedAt || c.savedAt;

/* ── Small pieces ── */

type PillKey = Status | "live-now" | "recording-now";
// A solid dot and solid text in the status's colour, no tinted pill (Andrew, 29 Nov: "never use pastel colors and
// generic pills"; "Yes" to status mark A). Red, pulsing, only while on air now.
const MARK: Record<PillKey, { label: string; dot: string; ink: string }> = {
  "live-now": { label: "Live now", dot: "bg-[#d92d20] animate-pulse", ink: "text-[#b42318] dark:text-[#fda29b]" },
  "recording-now": { label: "Recording", dot: "bg-[#d92d20] animate-pulse", ink: "text-[#b42318] dark:text-[#fda29b]" },
  live: { label: "Aired live", dot: "bg-[#053877] dark:bg-[#8ab4f8]", ink: "text-[#053877] dark:text-[#c7d7f0]" },
  recorded: { label: "Recorded", dot: "bg-[#12805c] dark:bg-[#47cd89]", ink: "text-[#067647] dark:text-[#75e0a7]" },
  draft: { label: "Draft", dot: "bg-[#98a2b3] dark:bg-white/50", ink: "text-[#475467] dark:text-white/70" },
};
function Pill({ k }: { k: PillKey }) {
  const m = MARK[k];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold normal-case tracking-normal ${m.ink}`} data-testid="studio-status">
      <span className={`h-2 w-2 shrink-0 rounded-full ${m.dot}`} aria-hidden />{m.label}
    </span>
  );
}

/** The host's own photo for their box in the thumbnails. */
type Own = { photo?: string };

/** Whole in any box, so a wide camera keeps its head. */
function Silhouette() {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMax meet" className="absolute inset-0 h-full w-full bg-[#3a4558]" aria-hidden>
      <circle cx="50" cy="40" r="17" fill="#5d6b82" /><path d="M14 100c4-24 18-36 36-36s32 12 36 36z" fill="#5d6b82" />
    </svg>
  );
}
const frame = { borderRadius: "1.6cqw", boxShadow: "0 0.6cqw 2cqw rgba(0,0,0,0.35)" } as const;

/**
 * The studio's first scene as a small picture in the creator's own look (Andrew's C+ note, 28 Nov: no letter boxes):
 * its background, the host's photo in their box and guests as silhouettes with name tags, and slides where the
 * media goes. Sized in container units, so it reads the same at 96px or 360px.
 */
/**
 * A studio that has been recorded wears a frame from its latest recording (Andrew, 30 Nov: "the thumbnails after a
 * recording is done need to show up in the studio library … easier for people to find which studio they want to open").
 * The same frame the Library card shows: the Ready file read at 8 s, no render and nothing stored. Until it loads, or
 * when there is none, the layout preview underneath shows.
 */
function RecordingFrame({ id, radius }: { id: number; radius: number }) {
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <video
      src={`/api/host/recordings/${id}/video#t=8`}
      preload="metadata"
      muted
      playsInline
      aria-hidden
      onLoadedData={() => setShown(true)}
      onError={() => setGone(true)}
      className={`absolute inset-0 h-full w-full bg-black object-cover transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`}
      style={{ borderRadius: radius }}
      data-testid="studio-recording-frame"
    />
  );
}

/** The guest's own photo over the studio's background, whole head and all (Andrew via PM, 24 Dec). What's under it shows until it loads, or if it can't. */
function GuestPicture({ src, bg, radius, onGone }: { src: string; bg: string; radius: number; onGone: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <span className={`absolute inset-0 flex justify-center overflow-hidden transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`} style={{ borderRadius: radius, background: bg }} data-testid="studio-guest-picture">
      <img src={src} alt="" loading="lazy" onLoad={() => setShown(true)} onError={onGone} className="aspect-square h-full object-cover object-top" />
    </span>
  );
}

function Thumb({ first, bg, radius, own, recordingId, guest }: { first: Partial<Scene> | null; bg?: Background | null; radius: number; own: Own; recordingId?: number | null; guest?: string }) {
  const [noGuest, setNoGuest] = useState("");
  const s = { id: "x", n: 1, name: "", layout: "side", stage: [], ...(first ?? {}) } as Scene;
  const custom = s.boxes?.filter((b) => b.kind !== "grid");
  const boxes: MiniBox[] = custom?.length
    ? custom.map((b, j) => ({ x: b.x, y: b.y, w: b.w, h: b.h, k: b.kind === "camera" ? "p" : "media", i: j }))
    : boxesOf(s, Math.max(1, s.people ?? 2));
  let n = 0;
  return (
    <span className="relative block aspect-video w-full overflow-hidden [container-type:inline-size]" style={{ borderRadius: radius, background: bgCss(bg ?? { kind: "color", value: "blue" }) }}>
      <span className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,15,40,0.2),rgba(5,15,40,0.5))]" />
      {boxes.map((b, j) => {
        const pos = { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` };
        if (b.k !== "p") {
          return (
            <span key={j} className="absolute flex flex-col justify-center bg-white" style={{ ...pos, ...frame, padding: "3cqw 4cqw", gap: "1.4cqw" }}>
              <span style={{ height: "2.4cqw", width: "60%", background: NAVY, borderRadius: 99 }} />
              <span style={{ height: "1.5cqw", width: "82%", background: "#d0d5dd", borderRadius: 99 }} />
              <span style={{ height: "1.5cqw", width: "70%", background: "#d0d5dd", borderRadius: 99 }} />
            </span>
          );
        }
        const you = n++ === 0;
        return (
          <span key={j} className="absolute overflow-hidden" style={{ ...pos, ...frame }}>
            {you && own.photo ? <img src={own.photo} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: "50% 22%" }} /> : <Silhouette />}
            <span className="absolute font-bold leading-none text-white" style={{ left: "5%", bottom: "6%", fontSize: "2.4cqw", background: "rgba(16,24,40,0.82)", borderLeft: "0.7cqw solid #F0A71F", padding: "0.9cqw 1.5cqw", borderRadius: "0.6cqw" }}>{you ? "You" : "Guest"}</span>
          </span>
        );
      })}
      {guest && noGuest !== guest ? <GuestPicture key={guest} src={guest} bg={bgCss(bg ?? { kind: "color", value: "blue" })} radius={radius} onGone={() => setNoGuest(guest)} />
        : recordingId ? <RecordingFrame id={recordingId} radius={radius} /> : null}
    </span>
  );
}

/** Two lines on phones (and on the big card), one at desk width. Balanced so no word hangs alone. */
const Title = ({ t, cls, two }: { t: string; cls: string; two?: boolean }) => (
  <span className={`block min-w-0 font-bold text-foreground [text-wrap:balance] ${two ? "line-clamp-2 leading-snug" : "line-clamp-2 leading-snug sm:line-clamp-1 sm:truncate"} ${cls}`}>{t}</span>
);

/** An icon button with its name on hover (Andrew, 29 Nov: "icons for all, with hover-over explainers"). */
function Act({ label, onClick, danger, disabled, small, testId, children }: { label: string; onClick: () => void; danger?: boolean; disabled?: boolean; small?: boolean; testId?: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" onClick={(e) => { e.stopPropagation(); if (!disabled) onClick(); }} onKeyDown={(e) => e.stopPropagation()} aria-label={label} aria-disabled={disabled || undefined}
          className={`flex ${small ? "h-7 w-7" : "h-9 w-9"} shrink-0 items-center justify-center rounded-lg text-muted-foreground ${disabled ? "cursor-not-allowed opacity-40" : danger ? "hover:bg-[#fef3f2] hover:text-[#b42318] dark:hover:bg-[rgba(217,45,32,0.15)] dark:hover:text-[#fda29b]" : "hover:bg-muted hover:text-foreground"}`} data-testid={testId}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2.5 py-1 text-xs font-semibold">{label}</TooltipContent>
    </Tooltip>
  );
}

// A long date breaks before the time, so it never pushes the row's icons off a phone (25 Dec).
const When = ({ c, big }: { c: Card; big?: boolean }) => {
  const [day, ...time] = scheduledLine(c.scheduledAt, c.tz).split(" · ");
  return (
    <span className={`inline-flex max-w-full items-start gap-1.5 font-semibold ${c.kind === "recording" ? "text-[#053877] dark:text-[#c7d7f0]" : "text-[#b42318] dark:text-[#fda29b]"} ${big ? "text-sm" : "text-[13px]"}`} title={scheduleLabel(c.scheduledAt, c.tz, c.kind)}>
      <CalendarDays className={`shrink-0 ${big ? "mt-0.5 h-4 w-4" : "mt-[3px] h-3.5 w-3.5"}`} aria-hidden />
      <span className="flex min-w-0 flex-wrap gap-x-1">
        <span className="whitespace-nowrap">{day}{time.length > 0 && " ·"}</span>
        {time.length > 0 && <span className="whitespace-nowrap">{time.join(" · ")}</span>}
      </span>
    </span>
  );
};

function Dialog({ title, line, onClose, children, testId }: { title: string; line?: string; onClose: () => void; children: ReactNode; testId?: string }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[rgba(12,17,29,0.55)] p-4" onClick={onClose}>
      <div role="dialog" aria-modal aria-label={title} className={`max-h-[calc(100dvh-32px)] w-full overflow-y-auto rounded-2xl bg-card p-5 text-foreground shadow-[0_24px_64px_rgba(0,0,0,0.35)] max-w-[460px]`} onClick={(e) => e.stopPropagation()} data-testid={testId}>
        <div className="mb-4 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-balance text-[19px] font-extrabold">{title}</h2>
            {line && <p className="text-[13px] text-muted-foreground">{line}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * What a studio was used for (Andrew via PM, 20 Dec: "if a studio is used multiple times, the podcaster can see when it
 * was used for a session"): each Record or Go live, newest first, with its length and its recording. Edits, tests and
 * practice runs never show. Three lines, then the rest on a tap. A studio never used shows "Not recorded yet"; one that
 * aired before the history was kept (21 Dec) says so, so it never argues with its own Aired live mark.
 */
function SessionList({ list, status, onAir }: { list?: Session[]; status: Status; onAir: boolean }) {
  const [all, setAll] = useState(false);
  if (!list?.length) return <span className="block text-[13px] text-muted-foreground" data-testid="studio-sessions-none">{status === "draft" ? "Not recorded yet" : "Earlier shows aren't listed"}</span>;
  const shown = all ? list : list.slice(0, 3);
  return (
    <span className="block" data-testid="studio-sessions">
      {shown.map((x, i) => {
        const m = MARK[x.kind];
        const len = length(x.sec);
        return (
          <span key={`${x.at}-${i}`} className="flex min-w-0 items-center gap-2 py-[3px] text-[13px]" data-testid="studio-session">
            <span className={`flex w-[84px] shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold ${m.ink}`}><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${m.dot}`} aria-hidden />{m.label}</span>
            <span className="min-w-0 truncate text-foreground/80">{stamp(x.at)}{len && <span className="text-muted-foreground">{"\u00a0"}·{"\u00a0"}{len}</span>}</span>
            {onAir && i === 0 && !x.endedAt ? <span className="ml-auto shrink-0 whitespace-nowrap pl-2 font-semibold text-[#b42318] dark:text-[#fda29b]">On now</span> : x.recordingId ? (!x.ready
              ? <span className="ml-auto shrink-0 whitespace-nowrap pl-2 text-muted-foreground">Getting ready</span>
              : <a href={`/api/host/recordings/${x.recordingId}/video`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="ml-auto shrink-0 whitespace-nowrap pl-2 font-semibold text-[#053877] hover:underline dark:text-[#c7d7f0]" data-testid="studio-session-watch">Watch</a>)
              : null}
          </span>
        );
      })}
      {list.length > 3 && (
        <button type="button" onClick={(e) => { e.stopPropagation(); setAll(!all); }} onKeyDown={(e) => e.stopPropagation()} className="mt-0.5 text-[13px] font-semibold text-[#053877] hover:underline dark:text-[#c7d7f0]" data-testid="studio-sessions-more">
          {all ? "Show fewer" : `Show ${plural(list.length - 3, "earlier session")}`}
        </button>
      )}
    </span>
  );
}

/* ── Templates: the New studio picker, and the page itself before the first studio ── */

/** Which scene a template's card shows: the one its name promises ("Solo + slides" shows "Slides + me", not "Me"). */
const PICTURE: Partial<Record<TemplateId, number>> = { solo: 1 };
const SHORT: Record<TemplateId, string> = { interview: "You and a guest", solo: "You and slides", panel: "Three or more" };

export function TemplateGrid({ v3, bg, locked, own }: { v3: boolean; bg?: Background | null; locked: boolean; own: Own }) {
  const [busy, setBusy] = useState<TemplateId | "blank" | "">("");
  const [error, setError] = useState("");
  const open = async (id: TemplateId | "blank") => {
    setBusy(id); setError("");
    try { await apiRequest("POST", `${KEY}/fresh`, { template: id, v3 }); window.location.href = "/my-studio"; }
    catch (e) { setError(say(e)); setBusy(""); }
  };
  const why = locked ? "You're live or recording. Start a new studio after the show." : undefined;
  const tile = "flex flex-col justify-start rounded-[14px] bg-card p-1.5 text-left shadow-[inset_0_0_0_1px_hsl(var(--border))] hover:shadow-[inset_0_0_0_1px_#98a2b3] disabled:opacity-50";
  const spin = <span className="absolute inset-0 flex items-center justify-center bg-black/30"><Loader2 className="h-5 w-5 animate-spin text-white" /></span>;
  return (
    <div className="space-y-2" data-testid="studio-templates">
      {error && <p className="rounded-xl bg-[#fef3f2] px-4 py-2.5 text-sm font-medium text-[#b42318]" role="alert">{error}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-3.5">
        <button type="button" onClick={() => void open("blank")} disabled={locked || !!busy} title={why} className={tile} data-testid="studio-new-blank">
          <span className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-[10px]" style={{ background: bgCss(bg ?? { kind: "color", value: "blue" }) }}>
            <span className="absolute inset-0 bg-[rgba(5,15,40,0.55)]" />
            <span className="relative flex h-10 w-10 items-center justify-center rounded-full border border-dashed border-white/60 text-white"><Plus className="h-5 w-5" /></span>
            {busy === "blank" && spin}
          </span>
          <span className="block px-1.5 pb-1 pt-2">
            <span className="block text-[14px] font-bold">Blank</span>
            <span className="block text-xs text-muted-foreground">One empty scene</span>
          </span>
        </button>
        {TEMPLATES.map((t) => {
          const scenes = t.scenes(v3);
          return (
            <button key={t.id} type="button" onClick={() => void open(t.id)} disabled={locked || !!busy} title={why ?? t.line} className={tile} data-testid={`studio-new-${t.id}`}>
              <span className="relative block">
                <Thumb first={(scenes[PICTURE[t.id] ?? 0] ?? scenes[0]) as never} bg={bg} radius={10} own={own} />
                {busy === t.id && spin}
              </span>
              <span className="block px-1.5 pb-1 pt-2">
                <span className="block text-[14px] font-bold">{t.name}</span>
                <span className="block text-xs text-muted-foreground">{SHORT[t.id] ?? t.line}&nbsp;· {plural(scenes.length, "scene").replace(" ", "\u00a0")}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── The board ── */

const Section = ({ children }: { children: ReactNode }) => <h2 className="mb-2.5 text-[13px] font-bold text-muted-foreground">{children}</h2>;
const box = "overflow-hidden rounded-2xl border border-border bg-card";

export function StudiosBoard({ live, recording, v3, adding, onAdding, photo, invite }: { live: boolean; recording: boolean; v3: boolean; adding: boolean; onAdding: (on: boolean) => void; photo?: string; invite?: string }) {
  const q = useQuery<Setups>({ queryKey: [KEY, "list"], queryFn: async () => (await apiRequest("GET", KEY)).json(), retry: false, staleTime: 0 });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [renaming, setRenaming] = useState<Card | null>(null);
  const [deleting, setDeleting] = useState<Card | null>(null);
  const [restoring, setRestoring] = useState(false);
  // The invitation and booking behind a studio's time, for the icons on Coming up (the same rows as Podcast → Episodes).
  const rowsQ = useQuery<ScheduledRow[]>({ queryKey: ["/api/host/scheduled-recordings"], queryFn: async () => (await apiRequest("GET", "/api/host/scheduled-recordings")).json(), retry: false });
  const locked = live || recording;
  const own: Own = { photo };
  // New studio in the header takes you to the templates below the list, and the first one gets focus.
  const startRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!adding) return;
    startRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    startRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    onAdding(false);
  }, [adding, onAdding]);

  if (q.isLoading) return <div className="flex h-40 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const all = q.data?.setups ?? [];
  const backups = q.data?.backups ?? all.filter((x) => x.auto);
  // Newest edit first (the server sends them newest used first).
  const list = all.filter((x) => !x.auto).sort((a, b) => editedOf(b).localeCompare(editedOf(a)));
  const cur = q.data?.current ?? null;
  const bg = cur?.bg ?? list[0]?.bg ?? null;

  /** Coming up's row for a studio: the server's own row when it has one, else just the studio and its time. */
  const rowFor = (c: Card): ScheduledRow => (rowsQ.data ?? []).find((r) => r.setupId === c.id) ?? {
    key: `setup:${c.id}`, showId: null, title: c.name, guest: "", at: c.scheduledAt ?? "", tz: c.tz ?? "", state: "scheduled", setupId: c.id, inviteId: null, where: "studio",
    inviteIds: [], bookingIds: [], moveUrl: "", zoomLink: "",
  };

  const open = async (c: Card) => {
    if (!c.id || c.active) { window.location.href = "/my-studio"; return; }
    setBusy(c.id); setError("");
    try { await apiRequest("POST", `${KEY}/${c.id}/use`); window.location.href = "/my-studio"; }
    catch (e) { setError(say(e)); setBusy(""); }
  };
  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    try { await fn(); await q.refetch(); } catch (e) { setError(say(e)); }
  };
  const pill = (c: Card): PillKey => (c.active && live ? "live-now" : c.active && recording ? "recording-now" : c.status ?? "draft");
  const off = (c: Card) => locked && !c.active && !!c.id;
  const offWhy = "You're live or recording. Open another studio after the show.";

  // No studios yet (and nothing in the room): the templates are the page.
  if (!list.length && !cur?.scenes) {
    return (
      <section data-testid="saved-studios-empty">
        <Section>Start your first studio</Section>
        <TemplateGrid v3={v3} bg={bg} locked={locked} own={own} />
      </section>
    );
  }

  // On air: the studio in the room goes on top. Else the soonest scheduled one, else the last edited one. A room with
  // a look but no row yet (it gets one when they go in) shows as "Your studio" and opens straight in.
  const sched = (q.data?.upcoming ?? list.filter(upcoming).sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!))).filter(upcoming);
  const onAir = locked ? list.find((x) => x.active) : undefined;
  const top: Card = onAir ?? sched[0] ?? list[0] ?? { id: "", name: cur?.name && cur.name !== "Last time" ? cur.name : "Your studio", savedAt: "", usedAt: cur?.usedAt ?? "", auto: false, status: "draft", scenes: cur?.scenes ?? 0, first: cur?.first ?? null, bg: cur?.bg };
  const coming = sched.filter((x) => x.id !== top.id);
  const rest = list.filter((x) => x.id !== top.id && !coming.some((y) => y.id === x.id));
  const meta = (c: Card, phone: boolean) => [edited(editedOf(c)), !phone && c.scenes ? plural(c.scenes, "scene") : ""].filter(Boolean).join(" · ");

  // Each studio's actions as icons, named on hover (Andrew, 29 Nov: the ⋯ menu was cut off and hid them).
  const copyInvite = (k: string) => {
    if (!invite) return;
    void navigator.clipboard.writeText(invite).then(() => { setCopied(k); window.setTimeout(() => setCopied((x) => (x === k ? "" : x)), 2000); });
  };
  const Actions = ({ c }: { c: Card }) => {
    const k = c.id || "top";
    return (
      <span className="flex shrink-0 items-center gap-0.5">
        {c.id && <Act label="Duplicate" onClick={() => void act(() => apiRequest("POST", `${KEY}/${c.id}/duplicate`))} testId="setup-duplicate"><Copy className="h-[17px] w-[17px]" /></Act>}
        {invite && <Act label={copied === k ? "Guest link copied" : "Invite a guest (copies the link)"} onClick={() => copyInvite(k)} testId="setup-invite">{copied === k ? <Check className="h-[17px] w-[17px] text-[#027a48]" /> : <Link2 className="h-[17px] w-[17px]" />}</Act>}
        {c.id && <Act label="Delete" danger onClick={() => setDeleting(c)} testId="setup-delete"><Trash2 className="h-[17px] w-[17px]" /></Act>}
      </span>
    );
  };
  /** The name with its pencil (Andrew, 29 Nov: "Add a pencil to edit studio name"). */
  // The pencil rides on the name's last word, so it stays beside the name when it wraps.
  const Name = ({ c, cls }: { c: Card; cls: string; two?: boolean }) => (
    <span className={`block min-w-0 font-bold leading-snug text-foreground line-clamp-2 [text-wrap:balance] ${cls}`}>
      {c.name}
      {c.id && <>{"\u00a0"}<span className="inline-flex align-middle"><Act label="Rename" small onClick={() => setRenaming(c)} testId="setup-rename"><Pencil className="h-[15px] w-[15px]" /></Act></span></>}
    </span>
  );
  const rowProps = (c: Card) => ({
    role: "button" as const, tabIndex: off(c) ? -1 : 0, "aria-disabled": off(c) || undefined, title: off(c) ? offWhy : undefined,
    onClick: () => { if (!off(c) && !busy) void open(c); },
    onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); if (!off(c) && !busy) void open(c); } },
  });

  const scheduled = upcoming(top);
  const status = locked && top.active ? <Pill k={pill(top)} /> : null;
  return (
    <div className="grid grid-cols-1 gap-[22px] sm:gap-7" data-testid="saved-studios">
      {error && <p className="rounded-xl bg-[#fef3f2] px-4 py-2.5 text-sm font-medium text-[#b42318]" role="alert">{error}</p>}

      {/* 1. Up next, or Continue */}
      <div {...rowProps(top)} className={`${box} flex cursor-pointer flex-col gap-0 p-2.5 outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40 sm:flex-row sm:items-center sm:gap-5 sm:p-3 ${off(top) ? "cursor-not-allowed opacity-60" : "hover:border-[#c8d0dc] dark:hover:border-white/20"}`} data-testid="studio-up-next">
        <span className="block w-full shrink-0 sm:w-[360px]"><Thumb first={top.first ?? null} bg={top.bg} radius={12} own={own} recordingId={top.recordingId} guest={top.guestPicture} /></span>
        <span className="flex min-w-0 flex-1 flex-col items-start gap-3 px-1 pb-1 pt-3 sm:gap-4 sm:p-0 sm:pr-3">
          <span className="w-full min-w-0">
            <span className="flex items-center gap-2 whitespace-nowrap text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">{onAir ? "In your studio" : scheduled ? "Up next" : "Continue"}{status}</span>
            <span className="mt-0.5 block"><Name c={top} cls="text-[17px] sm:text-[21px]" two /></span>
            <span className={`mt-1.5 block text-[13px] text-muted-foreground ${scheduled && !onAir ? "" : "truncate"}`}>{scheduled && !onAir ? <When c={top} big /> : meta(top, false)}</span>
            {top.id && <span className="mt-2.5 block w-full max-w-[420px] border-t border-border pt-2"><SessionList list={top.sessions} status={top.status} onAir={locked && !!top.active} /></span>}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <span className="flex h-10 items-center gap-1 rounded-full px-4 text-[13.5px] font-bold text-white" style={{ background: NAVY }} data-testid="saved-studio-open">
              {busy === top.id && top.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Open<ChevronRight className="h-4 w-4" />
            </span>
            <span className="ml-1"><Actions c={top} /></span>
          </span>
        </span>
      </div>

      {/* 2. Coming up: the other scheduled studios */}
      {coming.length > 0 && (
        <section>
          <Section>Coming up</Section>
          <div className={box}>
            {coming.map((c) => (
              <div key={c.id} {...rowProps(c)} className={`flex cursor-pointer items-center gap-3 border-t border-border px-4 py-2.5 first:border-t-0 hover:bg-muted/50 ${off(c) ? "opacity-60" : ""}`} data-testid="studio-coming-up">
                <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                  <span className="block sm:w-[300px] sm:shrink-0"><When c={c} /></span>
                  <span className="mt-0.5 block min-w-0 sm:mt-0 sm:flex-1"><Title t={c.name} cls="text-[14px]" /></span>
                </span>
                {busy === c.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                <ScheduledActions row={rowFor(c)} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. Most recent: the rest, newest edit first */}
      {rest.length > 0 && (
        <section>
          <Section>Most recent</Section>
          <div className={box}>
            {rest.map((c) => (
              <div key={c.id} {...rowProps(c)} className={`cursor-pointer border-t border-border px-3 py-3 first:border-t-0 sm:px-4 ${off(c) ? "cursor-not-allowed opacity-60" : "hover:bg-muted/50"}`} data-testid="saved-studio">
              <div className="flex items-center gap-3 sm:gap-4">
                <span className="w-[112px] shrink-0 sm:w-[152px]"><Thumb first={c.first ?? null} bg={c.bg} radius={8} own={own} recordingId={c.recordingId} guest={c.guestPicture} /></span>
                <span className="min-w-0 flex-1">
                  <Name c={c} cls="text-[15px]" />
                  <span className="mt-0.5 block truncate text-[13px] text-muted-foreground"><span className="sm:hidden">{meta(c, true)}</span><span className="hidden sm:inline">{meta(c, false)}</span></span>
                  <span className="mt-1 flex items-center justify-between gap-2 sm:hidden"><Pill k={pill(c)} /><Actions c={c} /></span>
                </span>
                {busy === c.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                {/* On a wide page the sessions sit in the space between the name and the icons (Andrew, 21 Dec). Each line
                    names its own kind, so the status mark shows only when there are no lines. Narrower, they go below. */}
                <span className="hidden w-[380px] shrink-0 xl:block 2xl:w-[560px]"><span className="block max-w-[400px]">
                  {c.sessions?.length ? <SessionList list={c.sessions} status={c.status} onAir={locked && !!c.active} />
                    : <span className="flex items-center gap-2 text-[13px]"><span className={`flex w-[84px] shrink-0 items-center gap-1.5 whitespace-nowrap font-semibold ${MARK[pill(c)].ink}`}><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${MARK[pill(c)].dot}`} aria-hidden />{MARK[pill(c)].label}</span><SessionList list={c.sessions} status={c.status} onAir={false} /></span>}
                </span></span>
                <span className="hidden sm:block xl:hidden"><Pill k={pill(c)} /></span>
                <span className="hidden sm:block"><Actions c={c} /></span>
              </div>
              <span className="mt-2 block sm:ml-[168px] sm:mt-1 sm:max-w-[460px] xl:hidden"><SessionList list={c.sessions} status={c.status} onAir={locked && !!c.active} /></span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. Start a new one: the templates stay on the page (Andrew, 28 Nov: "blank, interview, solo, panel"). */}
      <section ref={startRef} className="scroll-mt-6" data-testid="studio-start-new">
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <h2 className="whitespace-nowrap text-[13px] font-bold text-muted-foreground">Choose from our templates</h2>
          {backups.length > 0 && (
            <button type="button" onClick={() => setRestoring(true)} className="flex shrink-0 items-center whitespace-nowrap gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold text-[#053877] hover:bg-muted dark:text-[#c7d7f0]" data-testid="setup-restore">
              <History className="h-4 w-4" aria-hidden /><span className="sm:hidden">Restore</span><span className="hidden sm:inline">Restore an earlier version</span>
            </button>
          )}
        </div>
        <TemplateGrid v3={v3} bg={bg} locked={locked} own={own} />
      </section>
      {restoring && (
        <Dialog title="Restore an earlier version" line="We keep a copy of your studio each time a template or another studio replaces it." onClose={() => setRestoring(false)} testId="studio-restore">
          <div className={box}>
            {backups.map((c) => (
              <div key={c.id} className="flex items-center gap-3 border-t border-border px-3 py-2.5 first:border-t-0">
                {c.first && <span className="w-[96px] shrink-0"><Thumb first={c.first} bg={c.bg} radius={6} own={own} /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{c.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[edited(c.savedAt), c.scenes ? plural(c.scenes, "scene") : ""].filter(Boolean).join(" · ")}</span>
                </span>
                <button type="button" onClick={() => void open(c)} disabled={locked || !!busy} title={locked ? offWhy : undefined} className="flex h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-[13px] font-bold text-white disabled:opacity-50" style={{ background: NAVY }} data-testid="setup-restore-open">
                  {busy === c.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Open
                </button>
              </div>
            ))}
          </div>
        </Dialog>
      )}
      {renaming && <Rename c={renaming} onClose={() => setRenaming(null)} onSaved={async () => { await q.refetch(); setRenaming(null); }} />}
      {deleting && (
        <Dialog title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)} testId="studio-delete">
          <p className="text-sm text-muted-foreground">This studio goes from your list for good. Its teleprompter notes go too. Your saved scripts stay, and your recordings stay in your Library.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setDeleting(null)} className="h-10 rounded-full border border-border bg-card px-4 text-sm font-semibold hover:bg-muted">Cancel</button>
            <button type="button" onClick={() => { const c = deleting; setDeleting(null); void act(() => apiRequest("DELETE", `${KEY}/${c.id}`)); }} className="h-10 rounded-full bg-[#d92d20] px-4 text-sm font-bold text-white" data-testid="setup-delete-go">Delete</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Rename({ c, onClose, onSaved }: { c: Card; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(/^Untitled studio( \d+)?$/.test(c.name) ? "" : c.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const save = async () => {
    const n = name.replace(/\s+/g, " ").trim();
    if (!n) { setError("Give it a name."); return; }
    setBusy(true); setError("");
    try { await apiRequest("PATCH", `${KEY}/${c.id}`, { name: n.slice(0, 60) }); await onSaved(); } catch (e) { setError(say(e)); setBusy(false); }
  };
  return (
    <Dialog title="Rename" onClose={onClose} testId="studio-rename">
      <label htmlFor="studio-name" className="block text-sm font-semibold">Name</label>
      <input id="studio-name" ref={input} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} maxLength={60} placeholder="e.g. Weekly interview" className="mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3.5 text-[15px] outline-none focus:border-[#053877] focus:ring-2 focus:ring-[#053877]/15" data-testid="setup-name" />
      {error && <p className="mt-2 text-sm font-medium text-[#b42318]">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-10 rounded-full border border-border bg-card px-4 text-sm font-semibold hover:bg-muted">Cancel</button>
        <button type="button" onClick={() => void save()} disabled={busy} className="flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-bold text-white disabled:opacity-60" style={{ background: NAVY }} data-testid="setup-name-save">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Rename</button>
      </div>
    </Dialog>
  );
}
