import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

/**
 * After Stop, the Record button's place says the file is being saved (Andrew, 30 Nov: "we should show an animation of
 * saving, so it gives me an indication that it's saving"). It reads the real thing, never a timer: the recording's own
 * row in the Library, which the egress_ended webhook turns from "Recording" to "Ready" (or "Failed").
 *
 * Saving → "Saved to your Library · Open" for a few seconds → Record again. Failed, or still saving after about three
 * minutes: Record comes back and a plain line says what happened.
 */
type Row = { id: number; status: string; startedAt: string };
const LATE_MS = 3 * 60_000;
const SAVED_MS = 6_000;
export const LIBRARY_HREF = "/host/dashboard/library";

/** The recording that started at `since` (the row is written the moment Record is pressed). */
function rowFor(list: Row[] | undefined, since: string): Row | null {
  const t = Date.parse(since);
  if (!list?.length || !Number.isFinite(t)) return null;
  let best: Row | null = null;
  let gap = 120_000;
  for (const r of list) {
    const d = Math.abs(Date.parse(r.startedAt) - t);
    if (Number.isFinite(d) && d <= gap) { best = r; gap = d; }
  }
  return best;
}

export function SavingRecording({ since, stoppedAt, onDone }: { since: string; stoppedAt: number; onDone: () => void }) {
  const { toast } = useToast();
  const [late, setLate] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const list = useQuery<Row[]>({ queryKey: ["/api/host/recordings"], refetchInterval: savedAt ? false : 3000, refetchIntervalInBackground: true });
  const row = rowFor(list.data, since);
  const status = row?.status ?? "Recording";

  useEffect(() => {
    if (status === "Ready" && savedAt == null) setSavedAt(Date.now());
    if (status === "Failed") {
      toast({ title: "That recording didn't save", description: "The recorder stopped without a file. Anything you record next saves as usual.", variant: "destructive" });
      onDone();
    }
  }, [status, savedAt, toast, onDone]);

  // Saved: the line stays a few seconds, then Record is back.
  useEffect(() => {
    if (savedAt == null) return;
    const t = setTimeout(onDone, SAVED_MS);
    return () => clearTimeout(t);
  }, [savedAt, onDone]);

  // Still saving after about three minutes: say so, and give Record back.
  useEffect(() => {
    if (savedAt != null) return;
    const t = setTimeout(() => setLate(true), Math.max(0, stoppedAt + LATE_MS - Date.now()));
    return () => clearTimeout(t);
  }, [stoppedAt, savedAt]);
  useEffect(() => {
    if (!late) return;
    toast({ title: "Still saving", description: "It'll appear in your Library when it's ready." });
    onDone();
  }, [late, toast, onDone]);

  const box = "flex h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-[#d0d5dd] bg-white px-3.5 text-sm font-bold text-[#344054]";
  if (savedAt != null) {
    return (
      <div className={box} role="status" data-testid="my-studio-saved">
        <Check className="h-4 w-4 text-[#067647]" strokeWidth={3} aria-hidden />
        <span className="hidden sm:inline">Saved to your Library</span><span className="sm:hidden">Saved</span>
        <a href={LIBRARY_HREF} className="ml-0.5 font-bold text-[#053877] underline-offset-2 hover:underline" data-testid="my-studio-saved-open">Open</a>
      </div>
    );
  }
  return (
    <div className={`${box} relative overflow-hidden`} role="status" aria-live="polite" data-testid="my-studio-saving">
      <Loader2 className="h-4 w-4 animate-spin text-[#053877]" aria-hidden />
      <span className="hidden sm:inline">Saving your recording…</span><span className="sm:hidden">Saving…</span>
      {/* A thin bar moving along the bottom edge: it's working, not stuck. */}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden" aria-hidden>
        <span className="absolute inset-y-0 w-1/3 rounded-full bg-[#053877] motion-safe:animate-[mv-saving_1.4s_ease-in-out_infinite]" />
      </span>
      <style>{"@keyframes mv-saving{0%{left:-33%}100%{left:100%}}"}</style>
    </div>
  );
}
