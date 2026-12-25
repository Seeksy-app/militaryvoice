// The three icons on a scheduled recording (Andrew via PM, 22 Dec 2026: "add icons to the podcast rows: Invite/Reschedule, Studio,
// Delete and redirect accordingly", and the same on the Studios page's Coming up). One component for both places, so they can't
// drift. Nothing here is a new flow: each icon goes to a place that already exists, and Delete uses the three existing ways
// to take a time away (cancel the booking, remove the invitation, clear the studio's time).
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, createLucideIcon, Loader2, Trash2, UserPlus, Video } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { deleteLines, inviteHref, type ScheduledRow } from "@shared/scheduledActions";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export type { ScheduledRow };

/** An icon button with its name on hover; the same look as the icons on a studio's card. */
export function RowIcon({ label, onClick, danger, busy, testId, children }: { label: string; onClick: () => void; danger?: boolean; busy?: boolean; testId?: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" onClick={(e) => { e.stopPropagation(); if (!busy) onClick(); }} onKeyDown={(e) => e.stopPropagation()} aria-label={label} data-testid={testId}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground max-sm:h-8 max-sm:w-8 ${danger ? "hover:bg-[#fef3f2] hover:text-[#b42318] dark:hover:bg-[rgba(217,45,32,0.15)] dark:hover:text-[#fda29b]" : "hover:bg-muted hover:text-foreground"} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40`}>
          {busy ? <Loader2 className="h-[17px] w-[17px] animate-spin" /> : children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2.5 py-1 text-xs font-semibold">{label}</TooltipContent>
    </Tooltip>
  );
}

/** Every list a scheduled recording shows on. */
const LISTS = [["/api/host/hosting"], ["/api/host/scheduled-recordings"], ["/api/host/my-studio/setups"], ["/api/host/guest-invites"], ["/api/host/guest-calendar"], ["/api/host/booking"], ["/api/host/add-to-events"]];
const gone = (e: unknown) => /^404\b|isn't there any more|No such/i.test(e instanceof Error ? e.message : String(e));

/** Opens where a scheduled recording happens. A studio session opens that studio (the same as its card on the Studios page).
 *  A coming guest with no studio yet gets "Build studio" (Andrew via PM, 24 Dec 2026): one press makes it, they stay on the
 *  page, and the same button then opens it. A Zoom row opens its Zoom link; shown is false when it has none. Guest calendar too. */
export function useOpenStudio(row: ScheduledRow) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  // The one just built, until the list comes back with it.
  const [made, setMade] = useState<{ key: string; id: string } | null>(null);
  const setupId = row.setupId || (made?.key === row.key ? made.id : null);
  const build = row.where !== "zoom" && !setupId && row.state === "scheduled" && !!(row.inviteIds.length || row.bookingIds.length);
  const make = async () => {
    setBusy(true);
    try {
      const r = (await (await apiRequest("POST", "/api/host/guest-studio", { inviteId: row.inviteIds[0] ?? null, bookingId: row.bookingIds[0] ?? null })).json()) as { setupId: string };
      if (!r.setupId) throw new Error("");
      setMade({ key: row.key, id: r.setupId });
      toast({ title: "Studio built", description: "Press Open studio when you're ready. It's on your Studios page too." });
      for (const k of LISTS) void qc.invalidateQueries({ queryKey: k });
    } catch (e) {
      toast({ title: "Couldn't build the studio", description: (e as { body?: { message?: string } }).body?.message || "Please press Build studio again.", variant: "destructive" });
    } finally { setBusy(false); }
  };
  const open = async () => {
    if (build) return make();
    if (row.where === "zoom") { if (row.zoomLink) window.open(row.zoomLink, "_blank", "noopener"); return; }
    if (!setupId) { window.location.href = "/my-studio"; return; }
    setBusy(true);
    try { await apiRequest("POST", `/api/host/my-studio/setups/${setupId}/use`); window.location.href = "/my-studio"; }
    catch (e) { toast({ title: "Couldn't open that studio", description: (e as Error).message, variant: "destructive" }); setBusy(false); }
  };
  return { open, busy, shown: !(row.where === "zoom" && !row.zoomLink), build, label: row.where === "zoom" ? "Open the Zoom link" : build ? "Build studio" : "Open studio" };
}

/** The studio's icon: with a plus while there's no studio to open yet. */
const VideoPlus = createLucideIcon("VideoPlus", [
  ["path", { d: "m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5", key: "lens" }],
  ["rect", { x: "2", y: "6", width: "14", height: "12", rx: "2", key: "body" }],
  ["path", { d: "M9 9.5v5M6.5 12h5", key: "plus" }],
]);
export const StudioMark = ({ build, className }: { build: boolean; className: string }) => (build ? <VideoPlus className={className} /> : <Video className={className} />);

export function ScheduledActions({ row, onChanged }: { row: ScheduledRow; onChanged?: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const studio = useOpenStudio(row);
  const [asking, setAsking] = useState(false);
  const inv = inviteHref(row);

  const goInvite = () => { if (inv.newTab) window.open(inv.href, "_blank", "noopener"); else window.location.href = inv.href; };
  const del = async () => {
    setAsking(false); setDeleting(true);
    try {
      for (const id of row.bookingIds) await apiRequest("POST", `/api/host/booking/${id}/cancel`, {}).catch((e) => { if (!gone(e)) throw e; });
      for (const id of row.inviteIds) await apiRequest("DELETE", `/api/host/guest-invites/${id}`).catch((e) => { if (!gone(e)) throw e; });
      if (row.setupId) await apiRequest("DELETE", `/api/host/my-studio/setups/${row.setupId}/schedule`).catch((e) => { if (!gone(e)) throw e; });
      toast({ title: "Deleted", description: "It's off your scheduled list." });
    } catch (e) {
      toast({ title: "Couldn't finish deleting that", description: (e as Error).message, variant: "destructive" });
    } finally {
      setDeleting(false);
      for (const k of LISTS) void qc.invalidateQueries({ queryKey: k });
      onChanged?.();
    }
  };

  return (
    <span className="flex shrink-0 items-center gap-0.5" data-testid={`scheduled-actions-${row.key}`}>
      <RowIcon label={inv.label} onClick={goInvite} testId="scheduled-invite">{inv.label === "Invite" ? <UserPlus className="h-[17px] w-[17px]" /> : <CalendarClock className="h-[17px] w-[17px]" />}</RowIcon>
      {studio.shown && <RowIcon label={studio.label} onClick={() => void studio.open()} busy={studio.busy} testId="scheduled-studio"><StudioMark build={studio.build} className="h-[17px] w-[17px]" /></RowIcon>}
      <RowIcon label="Delete" danger onClick={() => setAsking(true)} busy={deleting} testId="scheduled-delete"><Trash2 className="h-[17px] w-[17px]" /></RowIcon>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()} data-testid="scheduled-delete-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-balance">Delete this scheduled recording?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-1.5 text-left">{deleteLines(row).map((l) => <p key={l}>{l}</p>)}</div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="scheduled-delete-no">Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => void del()} className="bg-[#d92d20] text-white hover:bg-[#b42318]" data-testid="scheduled-delete-yes">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </span>
  );
}
