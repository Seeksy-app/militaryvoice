import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarDays, ChevronDown, Clock, Copy, ExternalLink, Globe, ImagePlus, Loader2, Lock, Video } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";
import { BOOKING_TITLE, BOOKING_TITLE_MAX, DAYS, DAYS_AHEAD, GAPS, LENGTHS, NOTICE_HOURS, type BookingSetup as Setup, type CalendarKind, type Day, type WeekHours } from "@shared/booking";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { showGuide } from "@/components/Guide";
import { PhotoCropDialog } from "@/components/PhotoCropDialog";
import { SaveAsTemplate, TemplatesPicker, type Template } from "./BookingTemplates";
import { Box, CAL_NAME, CalIcon, HALF_HOURS, HostFace, Note, SelectBox, Radio, Seg, dayIn, field, hhmmLabel, link, navyBtn, quietBtn, timeIn, zoneName, zoneOptions } from "./bookingUi";

/**
 * The creator's booking page settings (Andrew approved the mockup, 29 Nov: "they all look good, A everywhere"): their
 * calendar (a read-only address, stored sealed), when they're free, the meeting, and who's booked. Since 18 Dec they're
 * the "Calendar & booking page" rows in Settings → Integrations (Andrew: "I had a hard time finding the calendar
 * settings. I would move that to settings under integrations"), each row with what's true now and one button that
 * opens its settings. Since 24 Dec the page and its hours are one row (Andrew: "combine Booking Page and Hours/Meetings
 * as one ... add option to change the title and image"), with On beside Edit. The page itself is militaryvoices.io/<handle>/book.
 */

const DAY_NAME: Record<Day, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
type Cal = "google" | "outlook" | "apple";
/** "Show me how": a redrawn copy of each provider's page (sample data only: you@example.com, the address dotted out),
 *  with the field to copy ringed in red. Sources in exports/booking-howto. */
type Pic = { src: string; w: number; h: number; alt: string; phone: [number, number] };
const CALS: Record<Cal, { label: string; placeholder: string; steps: ReactNode[]; pic: Pic }> = {
  google: {
    label: "Secret address in iCal format", placeholder: "https://calendar.google.com/…/private-…/basic.ics",
    steps: [<>On a computer, open <b>Google Calendar</b>, click the gear, then <b>Settings</b>.</>, <>On the left, under <b>Settings for my calendars</b>, click your calendar.</>, <>Click <b>Integrate calendar</b>.</>, <>Scroll to <b>Secret address in iCal format</b>, click the copy icon, and paste it here.</>],
    pic: { src: "/help/calendar/google.webp", w: 2200, h: 940, phone: [1640, 405], alt: "Google Calendar's Integrate calendar settings. Not the Public address in iCal format: copy the Secret address in iCal format with its copy icon." },
  },
  outlook: {
    label: "ICS link", placeholder: "https://outlook.office365.com/…/calendar.ics",
    steps: [<>In <b>Outlook on the web</b>, click the gear, then <b>Calendar › Shared calendars</b>.</>, <>Under <b>Publish a calendar</b>, pick your calendar and <b>Can view when I'm busy</b>, then click <b>Publish</b>.</>, <>Click the <b>ICS</b> link (not HTML), choose <b>Copy link</b>, and paste it here.</>],
    pic: { src: "/help/calendar/outlook.webp", w: 2200, h: 860, phone: [1380, 440], alt: "Outlook's Shared calendars settings. Not the HTML link: click the ICS link and choose Copy link." },
  },
  apple: {
    label: "Public calendar link", placeholder: "webcal://…",
    steps: [<>On <b>iCloud.com</b>, open <b>Calendar</b>.</>, <>Point at your calendar in the list and click the <b>ⓘ</b> beside it.</>, <>Turn on <b>Public Calendar</b>, click <b>Copy</b>, and paste the link here (it starts webcal://).</>],
    pic: { src: "/help/calendar/apple.webp", w: 2200, h: 700, phone: [930, 470], alt: "iCloud Calendar's calendar info: turn on Public Calendar and click Copy." },
  },
};

/** Addresses we can tell are the wrong one before asking the server (Andrew pasted Google's public one, 29 Nov). */
export function wrongAddress(address: string): { cal: Cal; text: string } | null {
  const a = address.trim().toLowerCase();
  if (a.includes("calendar.google.com") && a.includes("/public/")) return { cal: "google", text: "That's your public address. Copy the one under Secret address in iCal format, further down the same page. It has \"private\" in it." };
  if ((a.includes("outlook.") || a.includes("office365.com")) && a.includes("/owa/calendar/") && /\.html?(\?|#|$)/.test(a)) return { cal: "outlook", text: "That's the HTML link, for viewing in a browser. Copy the ICS link just under it. It ends in .ics." };
  return null;
}

const ago = (iso: string | null) => {
  if (!iso) return "not yet";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} ${m === 1 ? "minute" : "minutes"} ago` : m < 1440 ? `${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? "hour" : "hours"} ago` : `${Math.round(m / 1440)} days ago`;
};
const gapLabel = (n: number) => (n === 0 ? "No gap" : `${n} minutes`);
const noticeLabel = (n: number) => (n === 0 ? "Any time" : n < 24 ? `${n} ${n === 1 ? "hour" : "hours"} ahead` : `${n / 24} ${n === 24 ? "day" : "days"} ahead`);

/** A section of the page: a number, a heading, the body; hairlines between. */
function Part({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-6 gap-y-3 border-t border-border py-5 md:grid-cols-[11rem_minmax(0,1fr)]">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {sub && <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{sub}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** One row of the section, like the other Integrations rows; the line wraps on a phone instead of cutting off. */
function Row({ icon, name, line, right, below, children, testId }: { icon: ReactNode; name: ReactNode; line: ReactNode; right?: ReactNode; /** The controls go under the words on a phone. */ below?: boolean; children?: ReactNode; testId?: string }) {
  return (
    <div className="px-4 py-3.5 sm:px-5" data-testid={testId}>
      <div className={`flex items-center gap-3.5 ${below ? "flex-wrap sm:flex-nowrap" : ""}`}>
        <span className="flex w-10 shrink-0 justify-center sm:w-12">{icon}</span>
        <div className={`min-w-0 flex-1 ${below ? "basis-[calc(100%-3.5rem)] sm:basis-0" : ""}`}>
          <p className="text-sm font-semibold text-foreground">{name}</p>
          <div className="text-sm text-muted-foreground [text-wrap:pretty]">{line}</div>
        </div>
        {right && <div className={`shrink-0 ${below ? "w-full pl-[3.375rem] sm:w-auto sm:pl-0" : ""}`}>{right}</div>}
      </div>
      {children}
    </div>
  );
}
const calTile = (icon: ReactNode) => <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-white dark:bg-white/10">{icon}</span>;
const openBtn = "inline-flex h-8 items-center gap-1 rounded-full border border-input bg-background px-3.5 text-xs font-medium hover:bg-muted";
function OpenBtn({ open, label, onClick, testId }: { open: boolean; label: string; onClick: () => void; testId: string }) {
  return <button type="button" onClick={onClick} aria-expanded={open} className={openBtn} data-testid={testId}>{open ? "Close" : label}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} /></button>;
}
const SHORT: Record<Day, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
/** "Mon to Fri, 9:00 AM to 5:00 PM ET · 30 minutes · 15 minute gap": the saved hours in one line. */
function hoursLine(s: Setup): string {
  const on = DAYS.filter((d) => s.hours[d].on);
  if (!on.length) return "No hours set yet";
  const idx = on.map((d) => DAYS.indexOf(d));
  const run = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  const days = on.length === 1 ? SHORT[on[0]] : run ? `${SHORT[on[0]]} to ${SHORT[on[on.length - 1]]}` : on.map((d) => SHORT[d]).join(", ");
  const same = on.every((d) => s.hours[d].from === s.hours[on[0]].from && s.hours[d].to === s.hours[on[0]].to);
  const zone = zoneName(s.tz).match(/\(([^)]+)\)$/)?.[1] ?? "";
  const when = same ? `${days}, ${hhmmLabel(s.hours[on[0]].from)} to ${hhmmLabel(s.hours[on[0]].to)}${zone ? ` ${zone}` : ""}` : `${days}, hours by day`;
  return `${when} · ${s.length} minutes · ${s.gap === 0 ? "no gap" : `${s.gap} minute gap`}`;
}

type Draft = Pick<Setup, "title" | "imageUrl" | "tz" | "hours" | "length" | "gap" | "noticeHours" | "daysAhead">;
/** The form. The title box starts with the words guests see now; emptied, Save puts the default back. */
const draftOf = (s: Setup): Draft => ({ title: s.title || BOOKING_TITLE, imageUrl: s.imageUrl || "", tz: s.tz, hours: s.hours, length: s.length, gap: s.gap, noticeHours: s.noticeHours, daysAhead: s.daysAhead });

export function BookingSetup() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: s, isLoading, error } = useQuery<Setup>({ queryKey: ["/api/host/booking"], retry: false });
  const put = (v: Setup) => qc.setQueryData(["/api/host/booking"], v);

  const [draft, setDraft] = useState<Draft | null>(null);
  // A template picked into the form (29 Nov): its name, and the form as it was, for Undo. Save makes it live.
  const [applied, setApplied] = useState<{ name: string; before: Draft } | null>(null);
  useEffect(() => { if (s && !draft) setDraft(draftOf(s)); }, [s, draft]);
  const [editOpen, setEditOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const dirty = !!(s && draft && JSON.stringify(draftOf(s)) !== JSON.stringify(draft));

  const save = useMutation({
    mutationFn: async (body: Partial<Draft> & { on?: boolean }) => (await apiRequest("PUT", "/api/host/booking", body)).json() as Promise<Setup>,
    // On and Off send nothing but that: a half-made change stays in the form, unsaved.
    onSuccess: (v, body) => { put(v); if (body.on === undefined) { setDraft((d) => (d === body ? draftOf(v) : d)); setApplied(null); toast({ title: "Saved", description: "Guests see it on your booking page now." }); } },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });

  if (isLoading || !draft) return <div className="px-5 py-4 text-sm text-muted-foreground" data-testid="booking-setup">{error ? (error as Error).message : "Loading your booking page…"}</div>;
  if (!s) return null;
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...(d ?? draft), ...p }));
  const setDay = (d: Day, p: Partial<WeekHours[Day]>) => set({ hours: { ...draft.hours, [d]: { ...draft.hours[d], ...p } } });
  const saving = save.isPending && save.variables?.on === undefined;
  const pretty = s.url.replace(/^https?:\/\//, "");
  const pick = (t: Template) => { setApplied({ name: t.name, before: applied?.before ?? draft }); setDraft({ ...draft, hours: t.hours, length: t.length, gap: t.gap, noticeHours: t.noticeHours, daysAhead: t.daysAhead }); };
  const copy = () => { navigator.clipboard?.writeText(s.url).then(() => toast({ title: "Link copied" }), () => undefined); };

  const booked = s.upcoming.filter((b) => b.status === "booked");
  const next = booked[0];
  return (
    <div className="divide-y divide-border" data-testid="booking-setup">
      <Calendar s={s} onSet={put} />

      <Row
        testId="booking-page-row"
        below
        icon={<IconTile icon={CalendarCheck} />}
        name={s.on ? "Booking page is on" : "Booking page is off"}
        line={<>
          <span className="flex max-w-full items-center gap-1"><span className="min-w-0 [overflow-wrap:anywhere]" data-testid="booking-url">{pretty.split("/").map((x, i) => <Fragment key={i}>{i > 0 && <>/<wbr /></>}{x}</Fragment>)}</span>
            <button type="button" onClick={copy} className="shrink-0 rounded-md p-1 hover:bg-black/5 dark:hover:bg-white/10" aria-label="Copy link"><Copy className="h-3.5 w-3.5" /></button>
            <a href={s.url} target="_blank" rel="noreferrer" className="shrink-0 rounded-md p-1 hover:bg-black/5 dark:hover:bg-white/10" aria-label="Open your booking page"><ExternalLink className="h-3.5 w-3.5" /></a></span>
          <span className="block" data-testid="booking-hours-line">{hoursLine(s).split(" · ").map((x, i) => <Fragment key={i}>{i > 0 && " · "}<span className={i > 0 ? "whitespace-nowrap" : ""}>{x}</span></Fragment>)}</span>
        </>}
        right={<div className="flex items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold" data-testid="booking-on">
            <input type="checkbox" className="peer sr-only" checked={s.on} disabled={save.isPending} onChange={(e) => save.mutate({ on: e.target.checked }, { onSuccess: (v) => toast({ title: v.on ? "Your booking page is on" : "Your booking page is off", description: v.on ? pretty : "No one can book a time until you turn it back on." }) })} />
            <span className="rounded-[5px] peer-focus-visible:ring-2 peer-focus-visible:ring-[#053877]/40"><Box on={s.on} /></span>{s.on ? "On" : "Off"}
          </label>
          <OpenBtn open={editOpen} label="Edit" onClick={() => setEditOpen((v) => !v)} testId="booking-edit" />
        </div>}
      >
        {editOpen && <div className="mt-4">
        <Part title="Your page" sub="What guests see at the top.">
          <Look s={s} draft={draft} set={set} uploading={uploading} setUploading={setUploading} />
        </Part>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pb-4 pt-4" data-testid="booking-templates-row">
          <TemplatesPicker onPick={pick} />
          {applied ? (
            <p className="text-sm [text-wrap:pretty]" data-testid="booking-template-applied">Filled from <b>{applied.name}</b>. Save to make it live. <button type="button" onClick={() => { setDraft({ ...applied.before, title: draft.title, imageUrl: draft.imageUrl }); setApplied(null); }} className={link} data-testid="booking-template-undo">Undo</button></p>
          ) : <p className="text-[13px] text-muted-foreground [text-wrap:pretty]">Switch between saved hours and meeting settings.</p>}
        </div>

        <Part title="When you're free" sub="Your usual hours. Busy times in your calendar come off.">
          <ul className="space-y-1.5" data-testid="booking-hours">
            {DAYS.map((d) => {
              const h = draft.hours[d];
              return (
                <li key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <label className="flex w-32 cursor-pointer items-center gap-2.5 text-sm font-medium">
                    <input type="checkbox" className="sr-only" checked={h.on} onChange={(e) => setDay(d, { on: e.target.checked })} />
                    <Box on={h.on} />{DAY_NAME[d]}
                  </label>
                  {h.on ? (
                    <span className="flex items-center gap-2 text-sm text-muted-foreground">
                      <SelectBox label={`${DAY_NAME[d]} from`} value={h.from} set={(v) => setDay(d, { from: v })} options={HALF_HOURS.slice(0, 48).map((v) => ({ v, label: hhmmLabel(v) }))} w="w-[7.5rem]" />
                      to
                      <SelectBox label={`${DAY_NAME[d]} to`} value={h.to} set={(v) => setDay(d, { to: v })} options={HALF_HOURS.slice(1).map((v) => ({ v, label: hhmmLabel(v) }))} w="w-[7.5rem]" />
                    </span>
                  ) : <span className="text-sm text-muted-foreground">Not available</span>}
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
            <Globe className="h-3.5 w-3.5" />
            <SelectBox label="Your time zone" value={draft.tz} set={(tz) => set({ tz })} options={zoneOptions(draft.tz)} w="w-64 max-w-full" testid="booking-tz" />
            <span>Guests see times in their own zone.</span>
          </div>
        </Part>

        <Part title="The meeting">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><p className="mb-1.5 text-sm font-semibold">How long</p><Seg label="How long" items={LENGTHS} on={draft.length as (typeof LENGTHS)[number]} set={(length) => set({ length })} show={(v) => `${v} min`} /></div>
            <div><p className="mb-1.5 text-sm font-semibold">Gap between meetings</p><SelectBox label="Gap between meetings" value={draft.gap} set={(gap) => set({ gap })} options={GAPS.map((v) => ({ v, label: gapLabel(v) }))} w="w-44" /></div>
            <div><p className="mb-1.5 text-sm font-semibold">Book at least</p><SelectBox label="Book at least" value={draft.noticeHours} set={(noticeHours) => set({ noticeHours })} options={NOTICE_HOURS.map((v) => ({ v, label: noticeLabel(v) }))} w="w-44" /></div>
            <div><p className="mb-1.5 text-sm font-semibold">Book up to</p><SelectBox label="Book up to" value={draft.daysAhead} set={(daysAhead) => set({ daysAhead })} options={DAYS_AHEAD.map((v) => ({ v, label: `${v} days ahead` }))} w="w-44" /></div>
          </div>
          <p className="mt-4 flex items-start gap-2 text-sm"><Video className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />Meets in your Studio. The link goes in the invite, with reminders a day and an hour before.</p>
        </Part>

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
          <button type="button" onClick={() => save.mutate(draft)} disabled={!dirty || save.isPending || uploading} className={navyBtn} data-testid="booking-save">{saving ? "Saving…" : "Save"}</button>
          <SaveAsTemplate settings={{ hours: draft.hours, length: draft.length, gap: draft.gap, noticeHours: draft.noticeHours, daysAhead: draft.daysAhead }} />
          {dirty ? <Note>You have changes to save.</Note> : <Note>Put it on your Social Bio Link: add Book a meeting, then pick "My MilitaryVoices booking page".</Note>}
        </div>

        </div>}
      </Row>

      <Row
        testId="booking-upcoming"
        icon={<IconTile icon={CalendarDays} />}
        name="Coming up"
        line={next ? `${booked.length} booked. Next: ${dayIn(next.start, s.tz)}, ${timeIn(next.start, s.tz)}` : s.on ? "No one has booked yet. Share your link and the bookings show here." : "Bookings show here once your page is on."}
        right={booked.length > 0 ? <OpenBtn open={listOpen} label="See all" onClick={() => setListOpen((v) => !v)} testId="booking-see-all" /> : undefined}
      >
        {listOpen && booked.length > 0 && <Upcoming s={s} onSet={put} />}
      </Row>
    </div>
  );
}

/**
 * The page's own title and picture, with the top of the page as guests will see it. The picture is stored as soon as
 * it's cropped, but nothing changes for guests until Save. Neither touches their profile.
 */
function Look({ s, draft, set, uploading, setUploading }: { s: Setup; draft: Draft; set: (p: Partial<Draft>) => void; uploading: boolean; setUploading: (v: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const host = s.host ?? { name: "", show: "", photo: "" };
  const face = draft.imageUrl || host.photo;
  const done = () => { if (cropSrc) URL.revokeObjectURL(cropSrc); setCropSrc(null); if (input.current) input.current.value = ""; };
  const choose = (file: File) => {
    setErr("");
    const src = URL.createObjectURL(file), img = new Image();
    const no = (msg: string) => { URL.revokeObjectURL(src); setErr(msg); if (input.current) input.current.value = ""; };
    img.onload = () => (Math.min(img.naturalWidth, img.naturalHeight) < 120 ? no(`That picture is only ${img.naturalWidth} × ${img.naturalHeight}. Pick a bigger one.`) : setCropSrc(src));
    img.onerror = () => no("We couldn't read that picture. Try a JPG or PNG.");
    img.src = src;
  };
  const upload = async (blob: Blob) => {
    done(); setErr(""); setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", blob, "picture.jpg");
      const r = await fetch("/api/host/booking/image", { method: "POST", body: fd, credentials: "include" });
      const j = (await r.json().catch(() => ({}))) as { url?: string; message?: string };
      if (!r.ok || !j.url) throw new Error(j.message || "That picture didn't upload. Try again.");
      set({ imageUrl: j.url });
    } catch (e) { setErr((e as Error).message); } finally { setUploading(false); }
  };
  return (
    <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="space-y-5">
        <div>
          <label className="block text-sm font-semibold" htmlFor="booking-title">Title</label>
          <input id="booking-title" className={`${field} mt-1.5 max-w-md`} value={draft.title} maxLength={BOOKING_TITLE_MAX} placeholder={BOOKING_TITLE} onChange={(e) => set({ title: e.target.value })} data-testid="booking-title" />
          <p className="mt-1.5 text-[13px] text-muted-foreground [text-wrap:pretty]">Up to {BOOKING_TITLE_MAX} letters. Leave it empty for "{BOOKING_TITLE}".</p>
        </div>
        <div>
          <p className="text-sm font-semibold">Picture</p>
          <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) choose(f); }} data-testid="booking-image-input" />
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" onClick={() => input.current?.click()} disabled={uploading} className={quietBtn} data-testid="booking-image-upload">{uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}{uploading ? "Uploading…" : "Upload a picture"}</button>
            {draft.imageUrl && !uploading && <button type="button" onClick={() => { setErr(""); set({ imageUrl: "" }); }} className={`text-sm ${link}`} data-testid="booking-image-reset">{host.photo ? "Use my profile picture" : "Take it off"}</button>}
          </div>
          {err && <p className="mt-2 text-[13px] text-[#b42318] dark:text-[#fda29b]" role="alert" data-testid="booking-image-error">{err}</p>}
          <p className="mt-1.5 text-[13px] text-muted-foreground [text-wrap:pretty]">{draft.imageUrl ? "Only on your booking page. Your profile picture stays the same." : host.photo ? "Showing your profile picture." : "No picture yet, so guests see your initials."}</p>
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-[13px] text-muted-foreground">Preview</p>
        <div className="rounded-xl border border-border p-4" data-testid="booking-preview">
          <HostFace photo={face} name={host.name} />
          <p className="mt-3 text-sm text-muted-foreground">{host.name}{host.show && host.show !== host.name ? <span className="block">{host.show}</span> : null}</p>
          <p className="break-words text-xl font-bold tracking-tight text-[#000741] [text-wrap:balance] dark:text-white" data-testid="booking-preview-title">{draft.title.trim() || BOOKING_TITLE}</p>
          <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Clock className="h-4 w-4 shrink-0" />{draft.length} minutes</p>
          <p className="mt-1.5 flex items-center gap-2 text-sm text-muted-foreground"><Video className="h-4 w-4 shrink-0" />Virtual</p>
        </div>
      </div>
      <PhotoCropDialog kind="page" open={!!cropSrc} imageSrc={cropSrc} onCancel={done} onConfirm={(b) => void upload(b)} />
    </div>
  );
}

/** Their calendar: connected (name, last check, Disconnect), or Connect opens the pick-one-and-paste steps. */
function Calendar({ s, onSet }: { s: Setup; onSet: (v: Setup) => void }) {
  const { toast } = useToast();
  const [cal, setCal] = useState<Cal>("google");
  const [find, setFind] = useState(false);
  const [address, setAddress] = useState("");
  const [err, setErr] = useState("");
  // The Invite page's "Set it up" lands here (#calendar): open the steps straight away when nothing's connected.
  const [open, setOpen] = useState(() => !s.calendar && typeof window !== "undefined" && window.location.hash === "#calendar");
  const c = CALS[cal];
  const connect = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/host/booking/calendar", { address })).json() as Promise<Setup>,
    onSuccess: (v) => { onSet(v); setAddress(""); setErr(""); setFind(false); toast({ title: `${CAL_NAME[v.calendar?.kind ?? "ics"]} connected`, description: "We'll only look at when you're busy." }); },
    onError: (e: Error) => setErr(e.message),
  });
  const drop = useMutation({
    mutationFn: async () => (await apiRequest("DELETE", "/api/host/booking/calendar")).json() as Promise<Setup>,
    onSuccess: (v) => { onSet(v); toast({ title: "Calendar disconnected", description: "Guests now see all your usual hours." }); },
    onError: (e: Error) => toast({ title: "Not disconnected", description: e.message, variant: "destructive" }),
  });
  const where = () => {
    setFind(true);
    // On a phone the steps sit right above the box: a callout would cover them, so no pointer there.
    if (window.innerWidth >= 640) window.setTimeout(() => showGuide([{ title: "Paste it here", at: [{ sel: '[data-testid="cal-paste-row"]', text: `Follow the steps above in ${cal === "google" ? "Google Calendar" : cal === "outlook" ? "Outlook" : "Apple Calendar"}, then paste the address in this box.` }] }]), 200);
  };
  const k: CalendarKind | undefined = s.calendar?.kind;

  return (
    s.calendar && k ? (
      <Row
        testId="cal-connected"
        icon={calTile(<CalIcon kind={k} />)}
        name={CAL_NAME[k]}
        line={s.calendar.error
          ? <span className="text-[#b42318] dark:text-[#fda29b]">{s.calendar.error} We'll keep trying. If it keeps failing, disconnect and paste a new address.</span>
          : <>Connected. Busy times checked {ago(s.calendar.checkedAt)}.</>}
        right={<button type="button" onClick={() => drop.mutate()} disabled={drop.isPending} className="text-sm font-semibold text-[#667085] hover:text-[#b42318]" data-testid="cal-disconnect">Disconnect</button>}
      />
    ) : (
      <Row
        testId="cal-row"
        icon={calTile(<CalendarDays className="h-5 w-5 text-muted-foreground" />)}
        name="Your calendar"
        line="Google, Outlook or Apple. So no one books a time you're already busy."
        right={<OpenBtn open={open} label="Connect" onClick={() => setOpen((v) => !v)} testId="cal-open" />}
      >
        {open && <div className="mt-4">
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Which calendar">
            {(Object.keys(CALS) as Cal[]).map((x) => (
              <button key={x} type="button" role="radio" aria-checked={cal === x} onClick={() => { setCal(x); setErr(""); }}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold ${cal === x ? "border-[#053877] ring-1 ring-[#053877] dark:border-[#8ab4f8] dark:ring-[#8ab4f8]" : "border-[#d0d5dd] hover:border-[#98a2b3] dark:border-white/20"}`} data-testid={`cal-pick-${x}`}>
                <Radio on={cal === x} /><CalIcon kind={x} />{CAL_NAME[x]}
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-4">
            {find ? (
              <div className="space-y-3" data-testid="cal-how">
                <ol className="space-y-2 text-sm" data-testid="cal-steps">
                  {c.steps.map((st, i) => (
                    <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-1.5"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#053877] text-[11px] font-bold text-white">{i + 1}</span><span className="leading-snug">{st}</span></li>
                  ))}
                </ol>
                {/* On a phone, a close-up of just the field to copy; the whole page opens from the link below it. */}
                <a href={c.pic.src} target="_blank" rel="noreferrer" className="block w-full max-w-[760px] overflow-hidden rounded-lg border border-[#e4e7ec] bg-white dark:border-white/15" data-testid={`cal-pic-${cal}`}>
                  <picture>
                    <source media="(max-width: 639px)" srcSet={c.pic.src.replace(".webp", "-phone.webp")} width={c.pic.phone[0]} height={c.pic.phone[1]} />
                    <img src={c.pic.src} alt={c.pic.alt} width={c.pic.w} height={c.pic.h} className="block h-auto w-full" loading="lazy" />
                  </picture>
                </a>
                <p className="text-[12.5px] text-muted-foreground">A redrawn copy of {CAL_NAME[cal]}'s page, with sample details. Yours shows your own. <a href={c.pic.src} target="_blank" rel="noreferrer" className={`sm:hidden ${link}`}>See the whole page</a></p>
              </div>
            ) : (
              <button type="button" onClick={where} className={`text-[13px] ${link}`} data-testid="cal-where">Show me how in {CAL_NAME[cal]}</button>
            )}
            <form className="max-w-md" onSubmit={(e) => { e.preventDefault(); if (!address.trim()) return; const w = wrongAddress(address); if (w) { setCal(w.cal); setErr(w.text); setFind(true); return; } connect.mutate(); }}>
              <label className="block text-sm font-semibold" htmlFor="cal-url">{c.label}</label>
              <div className="mt-1.5 flex gap-2" data-testid="cal-paste-row">
                <input id="cal-url" className={field} placeholder={c.placeholder} spellCheck={false} autoComplete="off" value={address} onChange={(e) => { setAddress(e.target.value); setErr(""); }} aria-invalid={!!err} data-testid="cal-paste" />
                <button type="submit" disabled={!address.trim() || connect.isPending} className={navyBtn} data-testid="cal-connect">{connect.isPending ? "Checking…" : "Connect"}</button>
              </div>
              {err && <p className="mt-2 text-[13px] text-[#b42318] dark:text-[#fda29b]" role="alert" data-testid="cal-error">{err}</p>}
              <p className="mt-2 flex items-start gap-1.5 text-[13px] text-muted-foreground"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />Stored sealed: the address shows your events, so only our system reads it, and only for busy times.</p>
            </form>
          </div>
        </div>}
      </Row>
    )
  );
}

/** Who's booked, soonest first, each with Cancel (the guest gets the email). */
function Upcoming({ s, onSet }: { s: Setup; onSet: (v: Setup) => void }) {
  const { toast } = useToast();
  const [asking, setAsking] = useState<number | null>(null);
  const cancel = useMutation({
    mutationFn: async (id: number) => (await apiRequest("POST", `/api/host/booking/${id}/cancel`, {})).json() as Promise<Setup>,
    onSuccess: (v) => { onSet(v); setAsking(null); toast({ title: "Canceled", description: "We let your guest know." }); },
    onError: (e: Error) => toast({ title: "Not canceled", description: e.message, variant: "destructive" }),
  });
  const list = s.upcoming.filter((b) => b.status === "booked");
  return (
    <div className="mt-3" data-testid="booking-list">
      {(
        <ul className="divide-y divide-border border-t border-border">
          {list.map((b) => (
            <li key={b.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3" data-testid={`booking-row-${b.id}`}>
              <div className="w-full text-sm sm:w-56 sm:shrink-0">
                <p className="font-semibold">{dayIn(b.start, s.tz)}</p>
                <p className="tabular-nums text-muted-foreground">{timeIn(b.start, s.tz)}–{timeIn(b.end, s.tz)} {zoneName(s.tz).match(/\(([^)]+)\)$/)?.[1] ?? ""}</p>
              </div>
              <div className="min-w-0 flex-1 basis-48 text-sm">
                <p className="font-semibold">{b.guestName}</p>
                <a href={`mailto:${b.guestEmail}`} className="break-all text-muted-foreground hover:underline">{b.guestEmail}</a>
                {b.note && <p className="mt-1 whitespace-pre-line text-foreground/85">{b.note}</p>}
              </div>
              {asking === b.id ? (
                <span className="flex items-center gap-2 text-sm">
                  <button type="button" onClick={() => cancel.mutate(b.id)} disabled={cancel.isPending} className="inline-flex h-9 items-center rounded-lg bg-[#b42318] px-3 font-bold text-white" data-testid={`booking-cancel-yes-${b.id}`}>Cancel it</button>
                  <button type="button" onClick={() => setAsking(null)} className="h-9 px-2 font-semibold text-muted-foreground">Keep it</button>
                </span>
              ) : (
                <button type="button" onClick={() => setAsking(b.id)} className="text-sm font-semibold text-[#667085] hover:text-[#b42318]" data-testid={`booking-cancel-${b.id}`}>Cancel</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
