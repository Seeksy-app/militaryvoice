import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** At their plan's number of shows (server/showLimit.ts writes the words). */
export type ShowLimitSaid = { message: string; button: "plans" | "contact" };
const EVT = "mv:show-limit";
export const openShowLimit = (l: ShowLimitSaid) => window.dispatchEvent(new CustomEvent<ShowLimitSaid>(EVT, { detail: l }));
/** The server said no because of the limit: opens the box and returns true, so the caller shows no error of its own. */
export function saidShowLimit(e: unknown): boolean {
  const l = (e as { body?: { showLimit?: ShowLimitSaid } } | undefined)?.body?.showLimit;
  if (!l?.message) return false;
  openShowLimit(l);
  return true;
}

export function ShowLimitDialog() {
  const [said, setSaid] = useState<ShowLimitSaid | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = (e: Event) => { setSaid((e as CustomEvent<ShowLimitSaid>).detail); setOpen(true); };
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  const btn = "h-10 rounded-full bg-[#053877] px-6 text-white hover:bg-[#0a4a99]";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md" data-testid="show-limit">
        <DialogHeader>
          <DialogTitle>Add a show</DialogTitle>
          <DialogDescription className="text-balance text-sm" data-testid="show-limit-message">{said?.message}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          {said?.button === "contact"
            ? <Button className={btn} onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent("mv:ask-alex", { detail: { question: "I'd like to add another show to my account." } })); }} data-testid="show-limit-contact">Contact us</Button>
            : <Button asChild className={btn}><Link href="/host/dashboard/billing" onClick={() => setOpen(false)} data-testid="show-limit-plans">See plans</Link></Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
