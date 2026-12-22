// The Library card's "Publish now" and "Schedule publish…" (Andrew via PM, 22 Dec 2026: "Under Library we aren't posting to
// social media; we are publishing the podcast. Post Now is the same as Publish, and should change the status under
// Podcast/Episode."). They publish this recording's PODCAST episode, through the same save the Podcast screen uses
// (PATCH /api/host/hosting/episodes/:id), so the feed, the show's website and the downloads behave as they do there.
// Not an episode yet: it is made in the show first (the same as "Add as an episode"), then published.
// Never ticks or sends YouTube: the save carries no YouTube choice. Social posting lives in Social → Create → Choose an episode.
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, CalendarClock, Loader2, Mic2, Send } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { publishBody, publishStateOf, scheduleOk, type EpisodeLike } from "@shared/libraryPublish";

export type ShowRef = { id: number; title: string };
type Asking = { recId: number; recTitle: string; show: ShowRef; epId: number | null; mode: "now" | "later" };
type InShow = { show: ShowRef; ep: EpisodeLike & { id: number; publishedAt?: string } } | null;

const say = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^\d+:\s*/, "").replace(/^\{"message":"(.*)"\}$/, "$1") || "That didn't work. Try again.";
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

/** The two menu items for one recording. One show: straight to the question. Two or more: pick the show first. */
export function PublishItems({ recId, recTitle, inShow, shows, onAsk }: { recId: number; recTitle: string; inShow: InShow; shows: ShowRef[]; onAsk: (a: Asking) => void }) {
  const st = publishStateOf(inShow?.ep);
  const ask = (show: ShowRef, mode: "now" | "later") => onAsk({ recId, recTitle, show, epId: inShow?.ep.id ?? null, mode });
  if (st === "live") {
    return <DropdownMenuItem disabled className="gap-2 data-[disabled]:opacity-100" data-testid={`publish-state-${recId}`}><Send className="h-4 w-4" /> Published <Check className="ml-auto h-4 w-4 shrink-0 text-emerald-600" /></DropdownMenuItem>;
  }
  if (st === "scheduled") {
    return <DropdownMenuItem disabled className="gap-2 data-[disabled]:opacity-100" data-testid={`publish-state-${recId}`}><CalendarClock className="h-4 w-4" /> <span className="min-w-0 truncate">Scheduled · {when(inShow?.ep.publishedAt)}</span></DropdownMenuItem>;
  }
  if (st === "post") {
    return <DropdownMenuItem disabled className="gap-2 data-[disabled]:opacity-100" data-testid={`publish-state-${recId}`}><Send className="h-4 w-4" /> In post-production</DropdownMenuItem>;
  }
  // Already an episode: its own show. Not one yet: the show to make it in.
  const target = inShow ? [inShow.show] : shows;
  if (!target.length) return null;
  const item = (mode: "now" | "later", icon: ReactNode, label: string) => target.length > 1 ? (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="gap-2" data-testid={`button-${mode === "now" ? "publish" : "schedule"}-recording-${recId}`}>{icon} {label} to</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-60">
        {target.map((x) => <DropdownMenuItem key={x.id} onSelect={() => ask(x, mode)} className="truncate">{x.title || "Untitled show"}</DropdownMenuItem>)}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  ) : (
    <DropdownMenuItem onSelect={() => ask(target[0], mode)} className="gap-2" data-testid={`button-${mode === "now" ? "publish" : "schedule"}-recording-${recId}`}>{icon} {label}</DropdownMenuItem>
  );
  return <>{item("now", <Send className="h-4 w-4" />, "Publish now")}{item("later", <CalendarClock className="h-4 w-4" />, "Schedule publish…")}</>;
}

/** The question (and the date for a schedule), and the doing. Render once per list. */
export function PublishDialog({ asking, onClose }: { asking: Asking | null; onClose: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [at, setAt] = useState("");
  const [busy, setBusy] = useState(false);
  if (!asking) return null;
  const later = asking.mode === "later";
  const ok = !later || scheduleOk(at);
  const go = async () => {
    if (busy || !ok) return;
    setBusy(true);
    let made = false;
    try {
      let epId = asking.epId;
      if (!epId) {
        epId = ((await (await apiRequest("POST", `/api/host/hosting/shows/${asking.show.id}/episodes`, { recordingId: asking.recId })).json()) as { id: number }).id;
        made = true;
      }
      const out = (await (await apiRequest("PATCH", `/api/host/hosting/episodes/${epId}`, publishBody(later ? new Date(at).toISOString() : null))).json()) as { audioKey?: string; audioUrl?: string; audioJob?: string };
      const waiting = !out.audioKey && !out.audioUrl && !!out.audioJob;
      toast(waiting
        ? { title: later ? "Scheduled" : "It goes out as soon as it's ready", description: "Its audio is being made: a few minutes. It joins your feed by itself; nothing else to do." }
        : { title: later ? "Scheduled" : "Published", description: later ? `It goes out ${when(new Date(at).toISOString())}. See it in Podcast → Episodes.` : "It's in your feed. The apps pick it up within the hour." });
      onClose(); setAt("");
    } catch (e) {
      toast({ title: "Couldn't publish it", description: say(e) + (made ? " It's saved as a draft in Podcast → Episodes." : ""), variant: "destructive" });
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["/api/host/hosting"] });
    }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) { onClose(); setAt(""); } }}>
      <DialogContent className="max-w-[440px]" data-testid="library-publish-dialog">
        <DialogHeader>
          <DialogTitle className="text-balance">{later ? "Schedule this episode to publish?" : "Publish this episode to your podcast now?"}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-1.5 text-left">
              <p className="flex items-start gap-2"><Mic2 className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0"><b className="text-foreground">{asking.recTitle || "This recording"}</b> in {asking.show.title || "your show"}</span></p>
              <p>{later ? "It shows as Scheduled in Podcast → Episodes, and goes into your feed at that time." : "It goes into your feed and your show's website, and shows as Live in Podcast → Episodes."}{asking.epId ? "" : " It becomes an episode in your show first."}</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        {later && (
          <div className="grid gap-1.5">
            <label htmlFor="lp-at" className="text-xs font-semibold text-muted-foreground">Day and time</label>
            <Input id="lp-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} data-testid="library-publish-at" />
            {at && !scheduleOk(at) && <p className="text-xs text-destructive">Pick a time that's still ahead.</p>}
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="rounded-full" onClick={() => { onClose(); setAt(""); }} disabled={busy} data-testid="library-publish-cancel">Cancel</Button>
          <Button className="rounded-full" onClick={() => void go()} disabled={busy || !ok} data-testid="library-publish-go">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : later ? "Schedule" : "Publish now"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export type { Asking };
