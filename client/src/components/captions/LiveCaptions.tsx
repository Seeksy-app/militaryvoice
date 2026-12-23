import { useEffect, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RoomEvent, type Room } from "livekit-client";
import { isCaptionSender } from "@shared/captionSender";
import { Captions as CaptionsIcon, Check, Download, FileText, Loader2, Settings } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";

/**
 * Live closed captions (Andrew via PM, 30 Nov: "Yes, build it"): the CC button and the player menu on the watch page,
 * the host's Captions popover in Studio, and "Captions ready" after the show. The words come from the captioning agent
 * on the room's "captions" data topic ({ type: "caption", speaker, text, final }); `speaker` is the person's display
 * name, and a line with none reads as Host or Guest. Nothing here knows which speech engine made them.
 */
export type CaptionLine = { speaker: string; text: string; final?: boolean; role?: "host" | "guest" | null };
export type CaptionSize = "s" | "m" | "l";

/** The person's name when the room knows it, otherwise "Host" or "Guest", otherwise nothing. */
export const speakerLabel = (c: CaptionLine) => c.speaker?.trim() || (c.role === "host" ? "Host" : c.role === "guest" ? "Guest" : "");

/** One message on the room's "captions" topic, or null when it isn't one. */
export function readCaption(payload: Uint8Array, topic?: string): CaptionLine | null | undefined {
  if (topic && topic !== "captions") return undefined;
  try {
    const m = JSON.parse(new TextDecoder().decode(payload)) as { type?: string; speaker?: string; text?: string; final?: boolean; role?: string };
    if (m.type !== "caption") return undefined;
    const text = (m.text ?? "").trim();
    return text ? { speaker: m.speaker ?? "", text, final: m.final, role: m.role === "host" || m.role === "guest" ? m.role : null } : null;
  } catch {
    return undefined; // anything unparseable on this topic isn't ours
  }
}

/** Whether a "captions" message came from the room's captioner (UI/UX, 23 Dec). A guest could post on the topic too,
 *  so a line from anyone the page can see who isn't the captioner is dropped (shared/captionSender.ts). A line with no
 *  sender is kept: the captioner joins hidden, and LiveKit hands the page no participant for a hidden sender. Only the
 *  server makes hidden seats (captions-<id>, booth-captions, the listener); guests and viewers are never hidden. */
export function fromCaptioner(sender: { identity?: string; isAgent?: boolean } | null | undefined, roomName: string): boolean {
  if (!sender) return true;
  return isCaptionSender({ identity: sender.identity, isAgent: sender.isAgent }, roomName);
}

/** The latest line heard in a room the page is already in (Studio's own LiveKit room). */
export function useRoomCaption(room: Room | undefined) {
  const [line, setLine] = useState<CaptionLine | null>(null);
  useEffect(() => {
    if (!room) return;
    const on = (payload: Uint8Array, p?: { identity?: string; isAgent?: boolean }, _k?: unknown, topic?: string) => {
      const c = readCaption(payload, topic);
      if (c === undefined || !fromCaptioner(p, room.name)) return;
      if (c) setLine(c);
    };
    room.on(RoomEvent.DataReceived, on);
    return () => { room.off(RoomEvent.DataReceived, on); };
  }, [room]);
  return line;
}

/** A narrow player shows the newest sentence, never a cut-off "…". */
const rolled = (text: string, narrow: boolean) => {
  if (!narrow || text.length <= 60) return text;
  const parts = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts[parts.length - 1] ?? text;
};

/** Watched with a ResizeObserver, not the window: an embed or the side-by-side layout is narrow on a wide screen. */
function useNarrow(ref: RefObject<HTMLElement>, below = 520) {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < below));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, below]);
  return narrow;
}

/** The viewer's own choice, kept on this browser only. Captions start on. */
export function useCaptionPrefs() {
  const read = <T,>(k: string, d: T, ok: (v: string) => boolean): T => { try { const v = localStorage.getItem(k); return v !== null && ok(v) ? (v as T) : d; } catch { return d; } };
  const [on, setOnState] = useState(() => read("mv-cc", "1", (v) => v === "0" || v === "1") === "1");
  const [size, setSizeState] = useState<CaptionSize>(() => read<CaptionSize>("mv-cc-size", "m", (v) => v === "s" || v === "m" || v === "l"));
  const setOn = (v: boolean) => { setOnState(v); try { localStorage.setItem("mv-cc", v ? "1" : "0"); } catch { /* private window */ } };
  const setSize = (v: CaptionSize) => { setSizeState(v); try { localStorage.setItem("mv-cc-size", v); } catch { /* private window */ } };
  return { on, setOn, size, setSize };
}

/** Two lines at most, white on a dark band, the speaker first in gold. Sits above the player's own controls. */
export function CaptionBand({ caption, size = "m", low }: { caption: CaptionLine | null; size?: CaptionSize; low?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(box);
  const who = caption ? speakerLabel(caption) : "";
  const px = narrow ? { s: 12, m: 14, l: 17 }[size] : { s: 16, m: 20, l: 26 }[size];
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 z-10" aria-live="off">
      {caption?.text && (
        <div className="absolute inset-x-0 flex justify-center px-[6%]" style={{ bottom: low ? "6%" : "calc(3.25rem + 3%)" }}>
          <p className="line-clamp-2 w-fit max-w-[44em] rounded-md bg-black/80 px-[0.6em] py-[0.25em] text-center font-medium leading-snug text-white" style={{ fontSize: px }} data-testid="cc-band">
            {who && <span className="font-bold text-[#F0A71F]">{who}: </span>}
            {rolled(caption.text, narrow)}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The player's controls, bottom right of the stage: CC (white when on), and the settings menu with Captions On/Off and
 * text size. On a phone the menu opens as a sheet from the bottom of the screen; the player is too small to hold it.
 */
export function PlayerCaptionControls({ on, setOn, size, setSize }: { on: boolean; setOn: (v: boolean) => void; size: CaptionSize; setSize: (s: CaptionSize) => void }) {
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [phone, setPhone] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  useEffect(() => { const r = () => setPhone(window.innerWidth < 640); window.addEventListener("resize", r); return () => window.removeEventListener("resize", r); }, []);
  useEffect(() => {
    if (!menu) return;
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [menu]);
  // "c" turns captions on and off, as on YouTube, unless someone is typing (Alex's chat sits beside the player).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "c" || e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      setOn(!on);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [on, setOn]);
  const icon = "flex h-9 w-9 items-center justify-center rounded-lg text-white hover:bg-white/15";
  return (
    <div ref={box} className="absolute bottom-2 right-3 z-20 flex items-center gap-1" data-testid="cc-controls">
      <button type="button" onClick={() => setOn(!on)} aria-pressed={on} aria-label="Captions" title="Captions (c)"
        className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-bold ${on ? "bg-white text-[#04102b]" : "bg-black/40 text-white ring-1 ring-inset ring-white/40 hover:bg-black/60"}`} data-testid="cc-button">
        <CaptionsIcon className="h-5 w-5" /><span className="hidden sm:inline">CC</span>
      </button>
      <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Player settings" className={`${icon} ${menu ? "bg-white/15" : "bg-black/40"}`} data-testid="cc-gear">
        <Settings className="h-5 w-5" />
      </button>
      {menu && (
        <div role="dialog" aria-label="Player settings" data-testid="cc-menu"
          className={phone ? "fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-white/15 bg-[#0b1426] px-5 pb-8 pt-4 text-[15px] text-white shadow-2xl"
            : "absolute bottom-12 right-0 w-64 rounded-xl border border-white/15 bg-[#0b1426] p-3 text-sm text-white shadow-2xl"}>
          {phone && <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/30" />}
          <p className="pb-2 text-xs font-semibold text-white/60">Captions</p>
          <div className="flex gap-5">
            {([["On", true], ["Off", false]] as const).map(([t, v]) => (
              <label key={t} className="flex cursor-pointer items-center gap-2 py-1">
                <input type="radio" name="mv-cc" checked={on === v} onChange={() => setOn(v)} className="h-4 w-4 accent-[#F0A71F]" />{t}
              </label>
            ))}
          </div>
          <p className="pb-2 pt-3 text-xs font-semibold text-white/60">Text size</p>
          <div className="grid grid-cols-3 overflow-hidden rounded-lg border border-white/20" role="radiogroup" aria-label="Caption text size">
            {(["s", "m", "l"] as CaptionSize[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={size === k} onClick={() => setSize(k)} style={{ fontSize: { s: 12, m: 14, l: 16 }[k] }}
                className={`py-1.5 font-semibold [&+&]:border-l [&+&]:border-white/20 ${size === k ? "bg-white text-[#04102b]" : "text-white/80 hover:bg-white/10"}`}>{k.toUpperCase()}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A real check control: a box that fills navy with a tick. */
function CheckRow({ on, onChange, label, help, disabled, testid }: { on: boolean; onChange: (v: boolean) => void; label: string; help?: string; disabled?: boolean; testid: string }) {
  return (
    <label className={`flex items-start gap-3 py-2 ${disabled ? "opacity-60" : "cursor-pointer"}`} data-testid={testid}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[#053877]" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[#101828]">{label}</span>
        {help && <span className="mt-0.5 block text-[13px] leading-snug text-[#667085] [text-wrap:pretty]">{help}</span>}
      </span>
    </label>
  );
}

/** `on`: the host's Live captions switch (23 Dec, off by default; each minute is a speech-to-text cost). */
export type StudioCaptionSettings = { on?: boolean; watch: boolean; burn: boolean };

/** The host's on/off: a real switch, greyed with the reason while it can't change (a co-host, or during a show). */
function CaptionsSwitch({ on, onChange, locked, saving }: { on: boolean; onChange: (v: boolean) => void; locked?: string; saving?: boolean }) {
  const off = !!locked || !!saving;
  return (
    <div className={`flex items-start justify-between gap-4 border-b border-[#eaecf0] pb-3 ${locked ? "opacity-60" : ""}`} data-testid="cc-switch-row">
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[#101828]" id="cc-switch-label">Live captions</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-[#667085] [text-wrap:pretty]" data-testid="cc-switch-line">
          {locked || (on ? "Ready for your next show." : "Turn them on before you record or go live.")}
        </span>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby="cc-switch-label" disabled={off} onClick={() => onChange(!on)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed ${on ? "bg-[#053877]" : "bg-[#d0d5dd]"}`} data-testid="cc-switch">
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
}

/**
 * The host's one Captions control in the Studio header: two checks and the last line as it's heard. Never touches
 * the scene. `onChange` saves; the parent owns the request (Engineering's per-studio settings).
 */
export function StudioCaptionsButton({ settings, onChange, last, saving, error, locked, tight, crowded }: {
  settings: StudioCaptionSettings; onChange: (s: StudioCaptionSettings) => void; last?: CaptionLine | null; saving?: boolean; error?: string; locked?: string; /** Recording or live: the bar holds more, so the word waits for a wider screen, and a phone leaves the button out (it can't change then). */ tight?: boolean; /** Many destinations beside it: the word waits longer. */ crowded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  // With the host's switch (when the server has it), the two checks only count while it's on.
  const hasSwitch = typeof settings.on === "boolean";
  const running = hasSwitch ? !!settings.on : true;
  const on = running && (settings.watch || settings.burn);
  const who = last ? speakerLabel(last) : "";
  return (
    <div ref={box} className={`relative ${tight ? "hidden md:block" : ""}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={on ? "Captions, on" : "Captions"} title="Captions"
        className={`flex h-[42px] items-center gap-2 rounded-xl border bg-white px-3 text-sm font-semibold text-[#344054] hover:bg-[#f9fafb] ${open ? "border-[#053877]" : "border-[#d0d5dd]"}`} data-testid="cc-header">
        <CaptionsIcon className={`h-[18px] w-[18px] ${on ? "text-[#053877]" : ""}`} />
        <span className={crowded ? "hidden min-[1600px]:inline" : tight ? "hidden min-[1400px]:inline" : "hidden xl:inline"}>Captions</span>
        {on && <span className="h-2 w-2 rounded-full bg-[#12805c]" aria-hidden />}
      </button>
      {open && (
        <div className="fixed inset-x-4 top-[72px] z-40 rounded-2xl border border-[#e4e7ec] bg-white p-4 shadow-[0_12px_32px_-12px_rgba(16,24,40,0.35)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[50px] sm:w-[22rem]" data-testid="cc-popover">
          <p className="text-[15px] font-bold text-[#101828]">Captions</p>
          <p className="mb-3 text-[13px] text-[#667085]">Words appear as people talk. Scenes stay as they are.</p>
          {hasSwitch && <CaptionsSwitch on={!!settings.on} locked={locked} saving={saving} onChange={(v) => onChange({ ...settings, on: v })} />}
          <div className={hasSwitch ? "pt-1" : ""}>
          <CheckRow on={settings.watch} disabled={saving || !running} onChange={(v) => onChange({ ...settings, watch: v })} label="Show captions on the watch page" testid="cc-watch" />
          <CheckRow on={settings.burn} disabled={saving || !running} onChange={(v) => onChange({ ...settings, burn: v })} label="Put captions in the stream"
            help="Burns them into the video, so they show on YouTube and Facebook too. Viewers can't turn them off there." testid="cc-burn" />
          </div>
          {error && <p className="py-1 text-[13px] font-medium text-[#b42318]" role="alert">{error}</p>}
          <div className="mt-2 rounded-xl border border-[#e4e7ec] bg-[#f9fafb] p-3" data-testid="cc-preview">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#667085]">
              <span className={`h-2 w-2 rounded-full ${on ? "bg-[#12805c]" : "bg-[#98a2b3]"}`} />
              {!on ? "Captions off" : last?.text ? "Listening · last line" : "Listening · nobody's talking yet"}
            </p>
            {on && last?.text && <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-[#101828]">{who && <b>{who}: </b>}{rolled(last.text, true)}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

const SETTINGS = "/api/host/my-studio/captions";
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "That didn't save. Try again.";

/**
 * The header button wired to the host's studio settings (Engineering: GET/PATCH /api/host/my-studio/captions,
 * { watch, burn }). Hidden until the server answers, so it never shows before captions exist there.
 */
export function StudioCaptions({ room, locked, tight, crowded }: { room?: Room; locked?: string; tight?: boolean; crowded?: boolean }) {
  const qc = useQueryClient();
  const q = useQuery<StudioCaptionSettings>({ queryKey: [SETTINGS], retry: false, staleTime: 60_000, queryFn: async () => (await apiRequest("GET", SETTINGS)).json() });
  const last = useRoomCaption(room);
  const save = useMutation({
    mutationFn: async (s: Partial<StudioCaptionSettings>) => (await apiRequest("PATCH", SETTINGS, s)).json() as Promise<StudioCaptionSettings>,
    onSuccess: (s) => qc.setQueryData([SETTINGS], s),
  });
  if (!q.data || typeof q.data.watch !== "boolean") return null;
  const now = save.isPending && save.variables ? { ...q.data, ...save.variables } : q.data;
  return (
    <StudioCaptionsButton settings={now} last={last} saving={save.isPending} error={save.error ? say(save.error) : undefined} locked={locked} tight={tight} crowded={crowded}
      onChange={(s) => save.mutate(s.on !== q.data!.on ? { on: s.on } : s.watch !== q.data!.watch ? { watch: s.watch } : { burn: s.burn })} />
  );
}

export type TimedLine = { startMs: number; speaker: string; text: string };
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, "0")).join(":");
};

/** After the show, beside the recording: the captions are ready, used on their own, with the .srt to take away. */
export function CaptionsReadyCard({ srtUrl, speakers }: { srtUrl: string; speakers: string[] }) {
  return (
    <div className="rounded-2xl border border-[#e4e7ec] bg-white p-4" data-testid="cc-ready">
      <p className="flex items-center gap-2 text-[15px] font-bold text-[#101828]">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#12805c] text-white"><Check className="h-3.5 w-3.5" /></span>Captions ready
      </p>
      <p className="mt-1.5 text-[13px] leading-snug text-[#667085] [text-wrap:pretty]">Your clips and the episode page use them on their own. Nothing to set up.</p>
      <a href={srtUrl} download className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#d0d5dd] bg-white text-sm font-semibold text-[#344054] hover:bg-[#f9fafb]" data-testid="cc-srt">
        <Download className="h-4 w-4" />Download .srt
      </a>
      {speakers.length > 0 && (
        <p className="mt-3 flex items-start gap-1.5 text-[13px] text-[#667085]">
          <FileText className="mt-px h-4 w-4 shrink-0" />{speakers.length} {speakers.length === 1 ? "speaker" : "speakers"}: {speakers.join(", ")}
        </p>
      )}
    </div>
  );
}

/** The timed captions under the recording. Times are from the start of the recording. */
export function CaptionsList({ lines, heading = "Captions" }: { lines: TimedLine[]; heading?: string | null }) {
  if (!lines.length) return null;
  return (
    <div className="rounded-2xl border border-[#e4e7ec] bg-white p-4 sm:p-5" data-testid="cc-list">
      {heading && <p className="text-sm font-bold text-[#101828]">{heading}</p>}
      <ul className={`${heading ? "mt-2" : "-my-1"} divide-y divide-[#eaecf0]`}>
        {lines.map((l, i) => (
          <li key={`${l.startMs}-${i}`} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 py-2.5 text-sm">
            <span className="tabular-nums text-[#667085]">{clock(l.startMs)}</span>
            <p className="leading-snug text-[#101828]">{l.speaker && <b>{l.speaker}: </b>}{l.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

type RecordingCaptions = { srtUrl: string; vttUrl?: string; speakers: string[]; lines: (TimedLine & { endMs?: number })[] };

/**
 * A recording's captions, from its ⋯ menu in the Library (Engineering: GET /api/host/recordings/:id/captions;
 * 404 when it has none). The Library has no page per recording, so the card and the list open here.
 */
export function RecordingCaptionsDialog({ recordingId, title, onClose }: { recordingId: number | null; title: string; onClose: () => void }) {
  // While the window fades out the parent has already cleared the id: keep showing the recording it opened for, so
  // the closing frames don't flash "No captions" under a blank title.
  const last = useRef<{ id: number; title: string } | null>(null);
  if (recordingId != null) last.current = { id: recordingId, title };
  const shown = last.current;
  const q = useQuery<RecordingCaptions>({
    queryKey: ["/api/host/recordings", shown?.id ?? null, "captions"], enabled: shown != null, retry: false, staleTime: 300_000,
    queryFn: async () => (await apiRequest("GET", `/api/host/recordings/${shown!.id}/captions`)).json(),
  });
  return (
    <Dialog open={recordingId != null} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto" data-testid="cc-dialog">
        <DialogHeader>
          <DialogTitle className="text-balance">Captions</DialogTitle>
          <DialogDescription className="truncate">{shown?.title ?? title}</DialogDescription>
        </DialogHeader>
        {q.isLoading ? (
          <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading the captions…</p>
        ) : q.data && Array.isArray(q.data.lines) ? (
          <div className="space-y-4">
            <CaptionsReadyCard srtUrl={q.data.srtUrl} speakers={Array.isArray(q.data.speakers) ? q.data.speakers : []} />
            <CaptionsList lines={q.data.lines} heading={null} />
          </div>
        ) : (
          <p className="py-6 text-sm text-muted-foreground" role="alert">{q.error ? say(q.error).replace("That didn't save. Try again.", "We couldn't load the captions. Try again in a minute.") : "No captions for this recording."}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
