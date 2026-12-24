// "Scheduled" rows at the top of Podcast → Episodes (Andrew via PM, 21 Dec 2026). A recording that is booked (an invite with
// a time, a booking, or a studio with a time) sits here until it's recorded; the episode draft then replaces it. Host only:
// nothing here is in the feed, the show website or the SmartLink. Server: server/scheduledRecordings.ts.
import { useState } from "react";
import { CalendarDays, Loader2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { scheduleTime, scheduledLine } from "@shared/studioSchedule";
import { ScheduledActions, type ScheduledRow } from "@/components/ScheduledActions";
import { AddToEventsButton } from "@/components/AddToEvents";

export type { ScheduledRow };

export function ScheduledRecordings({ rows }: { rows: ScheduledRow[] }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState("");
  if (!rows.length) return null;
  // A studio session opens that studio, the same as its card on the Studios page. Anything else opens that guest on Guest calendar.
  const open = async (r: ScheduledRow) => {
    if (busy) return;
    if (!r.setupId) { window.location.href = `/host/dashboard/guest-calendar${r.inviteId ? `?guest=invite-${r.inviteId}` : r.bookingIds[0] ? `?guest=booking-${r.bookingIds[0]}` : ""}`; return; }
    setBusy(r.key);
    try { await apiRequest("POST", `/api/host/my-studio/setups/${r.setupId}/use`); window.location.href = "/my-studio"; }
    catch (e) { toast({ title: "Couldn't open that studio", description: (e as Error).message, variant: "destructive" }); setBusy(""); }
  };
  return (
    <ul className="mb-1 divide-y divide-border border-b border-border" data-testid="hosting-scheduled">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-1 max-sm:gap-0.5">
          <button type="button" onClick={() => void open(r)} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left" data-testid={`hosting-scheduled-${r.key}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-[#053877] dark:text-[#8fb5e8]" aria-hidden><CalendarDays className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-balance text-sm font-medium sm:block sm:truncate">{r.title}</span>
              <span className="block text-xs text-muted-foreground">
                {r.state === "missed"
                  ? <><span className="font-semibold text-foreground">Not recorded yet</span> · <span className="whitespace-nowrap">{scheduleTime(r.at, r.tz)}</span></>
                  : <span className="font-semibold text-[#053877] dark:text-[#8fb5e8]">{
                      /* The day and the time each stay whole, but the time may drop to its own line, so on a phone it never runs
                         under the icons (PM, 22 Dec). */
                      scheduledLine(r.at, r.tz).split(" · ").map((part, i) => (
                        <span key={i}>{i > 0 ? " · " : ""}<span className="whitespace-nowrap">{part}</span></span>
                      ))}</span>}
                {r.guest && !r.title.includes(r.guest) ? ` · with ${r.guest}` : ""}
              </span>
            </span>
            {busy === r.key && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
          </button>
          {/* Add to Events (22 Dec): upcoming rows only (the server leaves out a missed one). Not on a phone, where a fourth
              icon runs over the time. */}
          <span className="contents max-sm:hidden"><AddToEventsButton source={`sched:${r.key}`} /></span>
          <ScheduledActions row={r} />
        </li>
      ))}
    </ul>
  );
}
