import { useState } from "react";
import { Art3D } from "@/components/ui/icon-tile";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CalendarPlus, Radio, Share2 } from "lucide-react";
import { DxShare } from "@/components/DxShare";
import { apiRequest } from "@/lib/queryClient";
import { useRadioSwitch } from "@/lib/radioSwitch";
import { Pencil } from "lucide-react";

// MilitaryVoices Radio on someone's own dashboard: the times they booked,
// with the calendar buttons, so a booking made on /radio/book is in
// their account too. Nothing shows when they have none.

export type DxCal = { google: string; outlook: string; ics: string };
type Booking = { id: number; startAtUtc: string; endAtUtc: string; show: string; host: string; photo: string; about?: string; calendar: DxCal; vod?: { format: string } | null };

const ET = "America/New_York";
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: ET, hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "long", month: "short", day: "numeric" });

export function CalendarButtons({ cal }: { cal: DxCal }) {
  const b = "inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3.5 text-sm font-semibold hover:bg-muted";
  return (
    <div className="flex flex-wrap gap-2">
      <a className={b} href={cal.google} target="_blank" rel="noreferrer"><CalendarPlus className="h-4 w-4" /> Google</a>
      <a className={b} href={cal.outlook} target="_blank" rel="noreferrer"><CalendarPlus className="h-4 w-4" /> Outlook</a>
      <a className={b} href={cal.ics}><CalendarPlus className="h-4 w-4" /> Apple / other</a>
    </div>
  );
}

/** What they'll do on air: shown, and editable from their account until they're on. */
export function EditTopic({ id, about }: { id: number; about: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(about);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await apiRequest("PATCH", `/api/dx/booking/${id}`, { about: text });
      await qc.invalidateQueries({ queryKey: ["/api/dx/mine"] });
      setEditing(false);
      toast({ title: "Saved" });
    } catch (e) { toast({ title: "Couldn't save that", description: (e as Error).message, variant: "destructive" }); } finally { setBusy(false); }
  };
  if (!editing) {
    return (
      <p className="flex w-full items-start gap-2 text-sm" data-testid={`dx-topic-${id}`}>
        <span className="min-w-0 flex-1"><span className="font-semibold">Show Description:</span> {about || <span className="text-muted-foreground">not set yet</span>}</span>
        <button type="button" onClick={() => { setText(about); setEditing(true); }} className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#053877] hover:underline dark:text-[#F0A71F]"><Pencil className="h-3.5 w-3.5" /> Edit</button>
      </p>
    );
  }
  return (
    <div className="w-full space-y-2">
      <Textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="What your show or this episode is about" />
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || !text.trim()} onClick={() => void save()}>Save</Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
      </div>
    </div>
  );
}

/**
 * The Dashboard's "Coming up" (28 Oct): their Radio times as quiet rows, and
 * whatever else is booked (`extra`, an event row) under them. Nothing at all
 * when there's nothing coming.
 */
export function DxTimes({ extra }: { extra?: React.ReactNode } = {}) {
  const [open, setOpen] = useState<{ id: number; what: "share" | "cal" } | null>(null);
  const { data } = useQuery<{ bookings: Booking[] }>({ queryKey: ["/api/dx/mine"], queryFn: async () => (await apiRequest("GET", "/api/dx/mine")).json(), retry: false });
  const off = useRadioSwitch() === "off";
  // A time that has finished is gone from Coming up (Andrew, 17 Nov): only what is still ahead, or on right now.
  const bookings = (data?.bookings ?? []).filter((b) => Date.parse(b.endAtUtc) > Date.now());
  if (!bookings.length && !extra) return null;
  const pill = "inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-semibold hover:bg-muted";
  const toggle = (id: number, what: "share" | "cal") => setOpen((o) => (o?.id === id && o.what === what ? null : { id, what }));
  return (
    <section className="mt-8" data-testid="dashboard-dx-times">
      <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground"><Art3D name="calendar" size={28} />Coming up</h2>
      <ul className="mt-3 overflow-hidden rounded-2xl border border-border bg-card">
        {/* On a break (14 Dec): one plain line in place of their times, with nothing to share or add to a calendar. */}
        {off && bookings.length > 0 ? (
          <li className="flex items-center gap-3 border-b border-border px-4 py-3 text-sm font-medium text-foreground last:border-b-0" data-testid="dx-times-break"><Art3D name="radio" size={24} /> MilitaryVoices Radio is taking a&nbsp;break.</li>
        ) : bookings.map((b) => (
          <li key={b.id} className="border-b border-border px-4 py-3 last:border-b-0">
            <div className="flex flex-wrap items-center gap-3">
              <Art3D name="radio" size={24} />
              <span className="min-w-0 flex-1 text-sm"><span className="font-medium text-foreground">MilitaryVoices Radio</span> <span className="text-muted-foreground">· {day(b.startAtUtc)} · {time(b.startAtUtc)}–{time(b.endAtUtc)} ET</span></span>
              <span className="flex gap-2">
                <button type="button" onClick={() => toggle(b.id, "share")} className={pill}><Share2 className="h-3.5 w-3.5" /> Share</button>
                <button type="button" onClick={() => toggle(b.id, "cal")} className={pill}><CalendarPlus className="h-3.5 w-3.5" /> Add to calendar</button>
              </span>
            </div>
            <div className="mt-1.5 pl-7 text-muted-foreground"><EditTopic id={b.id} about={b.about ?? ""} /></div>
            {open?.id === b.id && <div className="mt-3 rounded-xl bg-muted/40 p-3">{open.what === "share" ? <DxShare b={b} /> : <CalendarButtons cal={b.calendar} />}</div>}
          </li>
        ))}
        {extra}
      </ul>
    </section>
  );
}
