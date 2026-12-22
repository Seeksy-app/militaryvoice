// Add to Events (Andrew, 22 Dec 2026: "each podcast that is published … so we have a calendar"). The host chooses: an icon
// button on each published or scheduled episode and each Scheduled row (Podcast → Episodes), a short check of what goes on
// the calendar, then Add. Under the newest episode out this week, one quiet line asks once; "Not now" never asks again.
// Server: server/addToEvents.ts. What it makes is an ordinary "Just me" event, in My events to change or remove.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarPlus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { eventDay, eventTimes } from "@shared/eventTime";
import { showEventCta, occasionOf, type ShowEventDraft } from "@shared/episodeEvent";

const KEY = "/api/host/add-to-events";
const NAVY = "#053877";
type Data = { items: ShowEventDraft[]; nudge: number | null };
const say = (e: unknown) => ((e as Error).message ?? "").replace(/^\d+:\s*/, "").replace(/^\{"message":"|"\}$/g, "") || "Try again in a moment.";

export function useAddToEvents() {
  return useQuery<Data>({ queryKey: [KEY], staleTime: 30_000 });
}

/** The icon button for one episode (episode:<id>) or Scheduled row (sched:<key>). Nothing when it can't go on the calendar. */
export function AddToEventsButton({ source }: { source: string }) {
  const { data } = useAddToEvents();
  const [open, setOpen] = useState(false);
  const d = data?.items.find((x) => x.source === source);
  if (!d) return null;
  if (d.eventId) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <a href={d.pageUrl} target="_blank" rel="noreferrer" aria-label="On the Events calendar" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#067647] hover:bg-muted dark:text-[#47cd89]" data-testid={`events-on-${source}`}>
            <CalendarCheck className="h-[18px] w-[18px]" />
          </a>
        </TooltipTrigger>
        <TooltipContent>On the Events calendar</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={() => setOpen(true)} aria-label="Add to Events" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#053877] hover:bg-muted dark:text-[#8fb5e8]" data-testid={`events-add-${source}`}>
            <CalendarPlus className="h-[18px] w-[18px]" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Add to Events</TooltipContent>
      </Tooltip>
      {open && <AddToEventsDialog draft={d} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The one quiet line under the newest episode out this week that isn't on the calendar. */
export function AddToEventsNudge({ episodeId }: { episodeId: number }) {
  const { data } = useAddToEvents();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const d = data?.items.find((x) => x.source === `episode:${episodeId}`);
  if (gone || !d || d.eventId || data?.nudge !== episodeId) return null;
  const notNow = async () => {
    setGone(true);
    await apiRequest("POST", `${KEY}/not-now`, { episodeId }).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: [KEY] });
  };
  return (
    // A row of the episode list, right under its episode.
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pl-[52px] text-sm" data-testid={`events-nudge-${episodeId}`}>
      <CalendarPlus className="h-4 w-4 shrink-0 text-[#053877] dark:text-[#8fb5e8]" aria-hidden />
      <span className="text-foreground">Put this on the Events calendar?</span>
      <span className="flex items-center gap-1">
        <Button size="sm" variant="ghost" className="h-8 px-2.5 font-semibold text-[#053877] dark:text-[#8fb5e8]" onClick={() => setOpen(true)} data-testid="events-nudge-add">Add</Button>
        <Button size="sm" variant="ghost" className="h-8 px-2.5 text-muted-foreground" onClick={() => void notNow()} data-testid="events-nudge-not-now">Not now</Button>
      </span>
      {open && <AddToEventsDialog draft={d} onClose={() => setOpen(false)} />}
    </li>
  );
}

/** What goes on the calendar, checked before Add: the title and words are theirs to change; the time is the episode's or show's. */
function AddToEventsDialog({ draft, onClose }: { draft: ShowEventDraft; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState(draft.name);
  const [description, setDescription] = useState(draft.description);
  const [busy, setBusy] = useState(false);
  const tz = draft.timezone;
  const cta = showEventCta(occasionOf(draft.kind));
  const add = async () => {
    setBusy(true);
    try {
      await apiRequest("POST", KEY, { source: draft.source, name, description });
      await qc.invalidateQueries({ queryKey: [KEY] });
      void qc.invalidateQueries({ queryKey: ["/api/host/my-events"] });
      toast({ title: "It's on the Events calendar", description: "Change or remove it under My events." });
      onClose();
    } catch (e) {
      toast({ title: "Couldn't add it", description: say(e), variant: "destructive" });
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-lg" data-testid="events-dialog">
        <DialogHeader>
          <DialogTitle>Add to Events</DialogTitle>
          <DialogDescription className="text-pretty">It goes on the MilitaryVoices Events calendar, with a {cta} button for anyone who finds it there.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-4">
          {draft.imageUrl ? <img src={draft.imageUrl} alt="" className="h-20 w-20 shrink-0 rounded-lg border border-border object-cover" /> : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-[#000741] text-white"><CalendarPlus className="h-7 w-7" /></span>}
          <div className="min-w-0 text-sm">
            {draft.showName && <p className="font-semibold text-foreground">{draft.showName}</p>}
            <p className="mt-0.5 text-muted-foreground">{eventDay(draft.startAtUtc, tz)}</p>
            <p className="text-muted-foreground">{eventTimes(draft.startAtUtc, draft.endAtUtc, tz)} · Online</p>
          </div>
        </div>
        <label className="block text-sm font-medium">
          Title
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="mt-1.5" placeholder="Event title" data-testid="events-dialog-name" />
        </label>
        <label className="block text-sm font-medium">
          About it
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={4} className="mt-1.5" placeholder="A line or two about this one" data-testid="events-dialog-about" />
        </label>
        {draft.link && <p className="truncate text-xs text-muted-foreground">{cta} goes to <span className="text-foreground">{draft.link.replace(/^https?:\/\/(www\.)?/, "")}</span></p>}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void add()} disabled={busy || !name.trim()} className="gap-1.5 text-white hover:bg-[#0a4a99]" style={{ background: NAVY }} data-testid="events-dialog-add">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarPlus className="h-4 w-4" />} Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
