// When this studio is on (Andrew, 28 Nov: "Yes, build it" to studio-schedule-mockup): a small "Schedule" link under the
// studio's name opens a popover: Live or Recording, a date, time and time zone, or one of the creator's own events.
// Saved, the link becomes the time ("Live Tue, Dec 1 · 7:00 pm CT"), and the studio is Up next on the Studios page.
// It only stores the time: nothing starts on its own.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { partsInZone, scheduleLabel, scheduleTime, zonedToUtc, type ScheduleKind } from "@shared/studioSchedule";

const KEY = "/api/host/my-studio/setups";
type Card = { id: string; name: string; active?: boolean; auto?: boolean; scheduledAt: string | null; tz: string | null; kind: ScheduleKind | null; eventId: number | null };
type Ev = { id: number; name: string; startAtUtc: string };

const ZONES: [string, string][] = [
  ["America/New_York", "Eastern Time (New York)"],
  ["America/Chicago", "Central Time (Chicago)"],
  ["America/Denver", "Mountain Time (Denver)"],
  ["America/Phoenix", "Arizona (Phoenix)"],
  ["America/Los_Angeles", "Pacific Time (Los Angeles)"],
  ["America/Anchorage", "Alaska (Anchorage)"],
  ["Pacific/Honolulu", "Hawaii (Honolulu)"],
];
const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York"; } catch { return "America/New_York"; } };
const say = (e: unknown) => { const m = e instanceof Error ? e.message : String(e); return m.replace(/^\d{3}:\s*/, "").replace(/^\{"message":"(.*)"\}$/, "$1") || "That didn't save. Try again."; };

/** "Dec 1", where the bar has no room for the time; the popover shows it. */
const shortDay = (at: string | null, tz: string | null) => scheduleTime(at, tz).replace(/^\w+, /, "").replace(/ · .*$/, "");

/** Red dot for Live, hollow red ring for Recording, as on the Studios page. */
const Dot = ({ kind }: { kind: ScheduleKind | null }) =>
  kind === "recording" ? <span className="h-[9px] w-[9px] shrink-0 rounded-full border-2 border-[#d92d20] bg-white" aria-hidden /> : <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-[#d92d20]" aria-hidden />;

export function ScheduleControl({ lead }: { /** Shown before it, only when it shows. */ lead?: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery<{ setups: Card[] }>({ queryKey: [KEY, "header"], queryFn: async () => (await apiRequest("GET", KEY)).json(), retry: false, staleTime: 30_000 });
  const me = q.data?.setups?.find((x) => x.active && !x.auto);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  if (!me) return null;
  const upcoming = !!me.scheduledAt && Date.parse(me.scheduledAt) > Date.now();
  return (
    <>{lead}<span ref={box} className="relative inline-flex shrink-0">
      {upcoming ? (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={scheduleLabel(me.scheduledAt, me.tz, me.kind)} title={scheduleLabel(me.scheduledAt, me.tz, me.kind)} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full py-px font-semibold text-[#053877] hover:bg-[#e1eaf7] max-sm:h-11 max-sm:w-11 max-sm:justify-center max-sm:rounded-xl sm:bg-[#eff4fb] sm:px-2" data-testid="studio-schedule-chip">
          {/* As much as the bar has room for: a phone gets the calendar at full tap size, then "Jan 20", then the whole thing. Its name is always whole. */}
          <CalendarClock className="h-5 w-5 sm:hidden" aria-hidden />
          <span className="hidden items-center gap-1.5 sm:inline-flex">
            <Dot kind={me.kind} />
            <span className="min-[1400px]:hidden">{shortDay(me.scheduledAt, me.tz)}</span>
            <span className="hidden min-[1400px]:inline">{scheduleLabel(me.scheduledAt, me.tz, me.kind)}</span>
          </span>
        </button>
      ) : (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label="Schedule" title="Schedule" className={`inline-flex items-center gap-1.5 rounded-md py-px font-semibold text-[#053877] hover:bg-[#eff4fb] max-sm:h-11 max-sm:w-11 max-sm:justify-center max-sm:rounded-xl sm:-ml-1.5 sm:px-1.5 ${open ? "bg-[#eff4fb]" : ""}`} data-testid="studio-schedule">
          <CalendarClock className="h-5 w-5 sm:h-3.5 sm:w-3.5" aria-hidden /><span className="hidden lg:inline">Schedule</span>
        </button>
      )}
      {open && <SchedulePopover card={me} onDone={() => { setOpen(false); void qc.invalidateQueries({ queryKey: [KEY] }); }} />}
    </span></>
  );
}

function SchedulePopover({ card, onDone }: { card: Card; onDone: () => void }) {
  const evs = useQuery<{ events: Ev[] }>({ queryKey: ["/api/host/my-studio/schedulable-events"], queryFn: async () => (await apiRequest("GET", "/api/host/my-studio/schedulable-events")).json(), retry: false, staleTime: 60_000 });
  const events = evs.data?.events ?? [];
  const has = !!card.scheduledAt && Date.parse(card.scheduledAt) > Date.now();
  const startZone = card.tz || browserZone();
  const start = useMemo(() => {
    if (has) return partsInZone(new Date(card.scheduledAt!), startZone);
    // Nothing set yet: tomorrow at 7:00 pm in their zone.
    const p = partsInZone(new Date(Date.now() + 86_400_000), startZone);
    return { date: p.date, time: "19:00" };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<"time" | "event">(card.eventId ? "event" : "time");
  const [kind, setKind] = useState<ScheduleKind>(card.kind ?? "live");
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [tz, setTz] = useState(startZone);
  const [eventId, setEventId] = useState<number | null>(card.eventId);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const zones = ZONES.some(([z]) => z === tz) ? ZONES : [[tz, tz.replace(/_/g, " ")] as [string, string], ...ZONES];
  const pickedEvent = eventId ?? events[0]?.id ?? null;

  const save = async () => {
    setError("");
    let body: Record<string, unknown>;
    if (mode === "event") {
      if (!pickedEvent) { setError("Pick one of your events."); return; }
      body = { eventId: pickedEvent, kind, tz };
    } else {
      const at = zonedToUtc(date, time, tz);
      if (!at) { setError("Pick a date and time."); return; }
      body = { at, tz, kind };
    }
    setBusy("save");
    try { await apiRequest("PUT", `${KEY}/${card.id}/schedule`, body); onDone(); }
    catch (e) { setError(say(e)); setBusy(""); }
  };
  const clear = async () => {
    setError(""); setBusy("clear");
    try { await apiRequest("DELETE", `${KEY}/${card.id}/schedule`); onDone(); }
    catch (e) { setError(say(e)); setBusy(""); }
  };

  const field = "h-[38px] w-full rounded-lg border border-[#d0d5dd] bg-white px-2.5 text-[13px] text-[#101828] [color-scheme:light] focus:border-[#053877] focus:outline-none focus:ring-2 focus:ring-[#053877]/15";
  const label = "mb-1 block text-xs font-semibold text-[#344054]";
  return (
    <div role="dialog" aria-label="Schedule this studio" className="fixed inset-x-4 top-[72px] z-50 rounded-[14px] border border-[#e4e7ec] bg-white p-4 text-left text-[#101828] shadow-[0_16px_40px_rgba(16,24,40,0.16)] sm:absolute sm:inset-x-auto sm:left-0 sm:top-[calc(100%+8px)] sm:w-[340px]" data-testid="studio-schedule-popover">
      <p className="text-[15px] font-bold">When is this studio on?</p>
      <p className="mb-3 mt-0.5 text-xs text-[#667085] [text-wrap:balance]">{mode === "event" ? "It takes the event's time, and moves if the event does." : "It shows as Up next on your Studios page."}</p>
      <div className="mb-3 flex rounded-[10px] bg-[#f2f4f7] p-[3px]" role="radiogroup" aria-label="Live or recording">
        {(["live", "recording"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`flex-1 rounded-lg py-1.5 text-[13px] font-semibold ${kind === k ? "bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.08)]" : "text-[#475467]"}`} data-testid={`studio-schedule-${k}`}>{k === "live" ? "Live" : "Recording"}</button>
        ))}
      </div>
      {mode === "time" ? (
        <>
          <div className="mb-2.5 flex gap-2">
            <label className="min-w-0 flex-[1.2]"><span className={label}>Date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} data-testid="studio-schedule-date" /></label>
            <label className="min-w-0 flex-1"><span className={label}>Time</span><input type="time" value={time} onChange={(e) => setTime(e.target.value)} step={300} className={field} data-testid="studio-schedule-time" /></label>
          </div>
          <label className="mb-2.5 block"><span className={label}>Time zone</span>
            <select value={tz} onChange={(e) => setTz(e.target.value)} className={field} data-testid="studio-schedule-tz">{zones.map(([z, n]) => <option key={z} value={z}>{n}</option>)}</select>
          </label>
          {events.length > 0 && <button type="button" onClick={() => setMode("event")} className="mb-3 text-xs font-semibold text-[#053877] hover:underline">Use one of my events instead</button>}
        </>
      ) : (
        <>
          <span className={label}>Your events</span>
          <div className="mb-2.5 max-h-[180px] overflow-y-auto rounded-lg border border-[#d0d5dd]" role="radiogroup" aria-label="Your events">
            {events.map((ev) => (
              <button key={ev.id} type="button" role="radio" aria-checked={pickedEvent === ev.id} onClick={() => setEventId(ev.id)} className={`flex w-full items-center justify-between gap-2 border-b border-[#f2f4f7] px-2.5 py-2 text-left text-[13px] last:border-b-0 ${pickedEvent === ev.id ? "bg-[#eff4fb] font-semibold" : "hover:bg-[#f9fafb]"}`}>
                <span className="min-w-0 truncate">{ev.name}</span><span className="shrink-0 text-[11px] font-normal text-[#667085]">{scheduleTime(ev.startAtUtc, tz).replace(/^\w+, /, "")}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setMode("time")} className="mb-3 text-xs font-semibold text-[#053877] hover:underline">Pick a time instead</button>
        </>
      )}
      {error && <p className="mb-2 text-xs font-medium text-[#b42318]" role="alert">{error}</p>}
      <div className="flex items-center gap-2 border-t border-[#f2f4f7] pt-3">
        {has && <button type="button" onClick={clear} disabled={!!busy} className="mr-auto text-[13px] font-semibold text-[#b42318] hover:underline disabled:opacity-60" data-testid="studio-schedule-clear">{busy === "clear" ? "Clearing…" : "Clear"}</button>}
        <button type="button" onClick={onDone} disabled={!!busy} className={`${has ? "" : "mr-auto"} h-9 rounded-full border border-[#d0d5dd] bg-white px-4 text-[13px] font-bold text-[#344054] hover:bg-[#f9fafb]`}>Cancel</button>
        <button type="button" onClick={save} disabled={!!busy} className="flex h-9 items-center gap-1.5 rounded-full bg-[#053877] px-4 text-[13px] font-bold text-white hover:bg-[#042c5e] disabled:opacity-60" data-testid="studio-schedule-save">{busy === "save" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Save</button>
      </div>
      <p className="mt-2.5 text-[11.5px] text-[#667085] [text-wrap:balance]">Nothing starts on its own. You press Record or Go live when you're ready.</p>
    </div>
  );
}
