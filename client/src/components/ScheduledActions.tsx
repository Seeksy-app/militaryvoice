// The three icons on a scheduled recording (Andrew via PM, 22 Dec 2026: "add icons to the podcast rows: Invite/Reschedule, Studio,
// Delete and redirect accordingly", and the same on the Studios page's Coming up). One component for both places, so they can't
// drift. Nothing here is a new flow: each icon goes to a place that already exists, and Delete uses the three existing ways
// to take a time away (cancel the booking, remove the invitation, clear the studio's time).
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2, Trash2, UserPlus, Video } from "lucide-react";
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

const gone = (e: unknown) => /^404\b|isn't there any more|No such/i.test(e instanceof Error ? e.message : String(e));

/** Opens where a scheduled recording happens. A studio session opens that studio (the same as its card on the Studios page);
 *  anything else opens their studio. A Zoom row opens its Zoom link; shown is false when it has none. Guest calendar too. */
export function useOpenStudio(row: ScheduledRow) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    if (row.where === "zoom") { if (row.zoomLink) window.open(row.zoomLink, "_blank", "noopener"); return; }
    if (!row.setupId) { window.location.href = "/my-studio"; return; }
    setBusy(true);
    try { await apiRequest("POST", `/api/host/my-studio/setups/${row.setupId}/use`); window.location.href = "/my-studio"; }
    catch (e) { toast({ title: "Couldn't open that studio", description: (e as Error).message, variant: "destructive" }); setBusy(false); }
  };
  return { open, busy, shown: !(row.where === "zoom" && !row.zoomLink), label: row.where === "zoom" ? "Open the Zoom link" : "Open the studio" };
}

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
      for (const k of [["/api/host/hosting"], ["/api/host/scheduled-recordings"], ["/api/host/my-studio/setups"], ["/api/host/guest-invites"], ["/api/host/guest-calendar"], ["/api/host/booking"]]) void qc.invalidateQueries({ queryKey: k });
      onChanged?.();
    }
  };

  return (
    <span className="flex shrink-0 items-center gap-0.5" data-testid={`scheduled-actions-${row.key}`}>
      <RowIcon label={inv.label} onClick={goInvite} testId="scheduled-invite">{inv.label === "Invite" ? <UserPlus className="h-[17px] w-[17px]" /> : <CalendarClock className="h-[17px] w-[17px]" />}</RowIcon>
      {studio.shown && <RowIcon label={studio.label} onClick={() => void studio.open()} busy={studio.busy} testId="scheduled-studio"><Video className="h-[17px] w-[17px]" /></RowIcon>}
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
