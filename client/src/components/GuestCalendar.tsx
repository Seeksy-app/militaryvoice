// Guests → Guest calendar, "Your podcast schedule" (Andrew via PM, 24 Dec 2026). Every guest in one list: the ones invited,
// the ones who booked on the booking page, and the ones who've been on. It took the place of Your invitations (which showed
// only invitations) and of Coming up on Booking page. Clicking a guest opens one screen: their answers, then the guest
// brief, then an introduction. Host only. Server: server/guestCalendar.ts; the rules: shared/guestCalendar.ts.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CalendarDays, Camera, ChevronLeft, ChevronRight, Copy, Loader2, PencilLine, Trash2, UserPlus } from "lucide-react";
import { Link, useLocation, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, apiUpload } from "@/lib/queryClient";
import { shrinkImage } from "@/lib/shrinkImage";
import { CAL_NAME, CalIcon } from "@/components/booking/bookingUi";
import { BriefAsk, BriefCard, useBriefAllowance, useStartBrief } from "@/components/GuestBrief";
import { AskDialog, SQ, WHERE, say, type Asking } from "@/components/InviteTemplates";
import { RowIcon, StudioMark, useOpenStudio } from "@/components/ScheduledActions";
import { AddToEventsButton } from "@/components/AddToEvents";
import { INVITE_KEY } from "@/components/DiscoverPodcasts";
import { BOOKING_SETUP_HREF, GUEST_CALENDAR, GUESTS_KEY, PHOTOS_KEY, initials, typoFix, useGuestCalendar, useGuestPhoto, type Draft } from "@/lib/guests";
import { canLookUp } from "@shared/guestBrief";
import { deleteGuestLines, findGuest, isNewAnswer, type GuestCalendar as Data, type GuestRow, type GuestTab } from "@shared/guestCalendar";
import type { ScheduledRow } from "@shared/scheduledActions";
import { scheduleTime } from "@shared/studioSchedule";

const INVITE = "/host/dashboard/guests";
const DRAFTS = ["/api/host/guest-invite-drafts"];
const link = "font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]";
const navy = `${SQ} border-[#053877] bg-[#053877] text-white hover:bg-[#04295a] hover:text-white`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const zoneHere = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } };
const savedOn = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? "" : d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };

/** Where a guest stands: a dot and plain words, no tinted pill. */
function statusOfGuest(r: GuestRow): { words: string; dot: string; strong?: boolean } {
  if (r.past) return { words: "Completed", dot: "bg-slate-400" };
  if (r.invite?.notSent) return { words: "Email didn't go", dot: "bg-red-600" };
  if (isNewAnswer(r)) return { words: "New answers", dot: "bg-emerald-500", strong: true };
  if (r.tab === "answered") return { words: "Answered", dot: "bg-emerald-500" };
  return { words: "Waiting", dot: "bg-amber-500" };
}
function Status({ r }: { r: GuestRow }) {
  const s = statusOfGuest(r);
  return <span className={`inline-flex items-center gap-2 whitespace-nowrap text-[13px] ${s.strong ? "font-bold text-emerald-700 dark:text-emerald-400" : "font-medium text-foreground/80"}`} data-testid={`guest-status-${r.key}`}><span className={`h-2 w-2 shrink-0 rounded-full ${s.dot}`} aria-hidden />{s.words}</span>;
}
/** The guest's circle, and the button that adds or changes their photo. The host's own pick stays until they change it. */
function Face({ r, size = "h-11 w-11 text-sm" }: { r: GuestRow; size?: string }) {
  // The name is right beside it, so it has no alt text of its own. One that doesn't load is initials, never a broken picture.
  const url = useGuestPhoto(r), [bad, setBad] = useState("");
  const { toast } = useToast();
  const qc = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const at = `${PHOTOS_KEY[0]}/${r.key}`;
  const save = useMutation({
    mutationFn: async (v: File | "remove" | "undo") => {
      if (typeof v === "string") return void (await apiRequest("DELETE", v === "undo" ? `${at}?undo=1` : at));
      const fd = new FormData(); fd.append("photo", await shrinkImage(v));
      await apiUpload("POST", at, fd);
    },
    onSuccess: async (_d, v) => {
      // The list first: its new photo and the message come together.
      await Promise.all([qc.invalidateQueries({ queryKey: GUESTS_KEY }), qc.invalidateQueries({ queryKey: PHOTOS_KEY })]);
      setBad("");
      if (v === "undo") return;
      const ours = v === "remove" && !r.pick;
      toast({ title: v === "remove" ? "Photo removed" : "Photo saved", ...(ours && { description: "Only on this page. Nothing else changed.", action: <ToastAction altText="Put the photo back" onClick={() => save.mutate("undo")}>Undo</ToastAction> }) });
    },
    onError: (e, v) => toast({ title: v === "remove" ? "Couldn't remove that photo" : v === "undo" ? "Couldn't put that photo back" : "Couldn't save that photo", description: say(e), variant: "destructive" }),
  });
  const pick = () => file.current?.click(), who = r.name || r.email, shown = !!url && url !== bad;
  const face = shown
    ? <img src={url} alt="" onError={() => setBad(url)} className={`${size} shrink-0 rounded-full object-cover`} data-testid={`guest-photo-${r.key}`} />
    : <span className={`${size} flex shrink-0 items-center justify-center rounded-full bg-[#053877]/10 font-bold text-[#053877] dark:bg-white/10 dark:text-white`} aria-hidden>{initials(r.name)}</span>;
  const circle = (
    <button type="button" onClick={shown ? undefined : pick} disabled={save.isPending} aria-label={shown ? `Photo of ${who}. Change or remove it.` : `Add a photo of ${who}`} title={shown ? undefined : "Add a photo"} data-testid={`guest-face-${r.key}`}
      className="group/face relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/60 focus-visible:ring-offset-2 dark:focus-visible:ring-[#8fb5e8]">
      {face}
      {/* On a phone there's no hover, so the camera is always there. */}
      <span className={`absolute -bottom-0.5 -right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-border bg-card text-[#053877] transition-opacity dark:text-[#8fb5e8] [@media(hover:hover)]:sm:opacity-0 group-hover/face:!opacity-100 group-focus-visible/face:!opacity-100 group-data-[state=open]/face:!opacity-100 ${save.isPending ? "!opacity-100" : ""}`} aria-hidden>
        {save.isPending ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Camera className="h-2.5 w-2.5" />}
      </span>
    </button>
  );
  return (
    <>
      {shown ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{circle}</DropdownMenuTrigger>
          <DropdownMenuContent align="start" className={SQ}>
            <DropdownMenuItem onSelect={pick} data-testid="guest-photo-change"><Camera className="h-4 w-4" />Change photo</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => save.mutate("remove")} data-testid="guest-photo-remove"><Trash2 className="h-4 w-4" />Remove</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : circle}
      <input ref={file} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) save.mutate(f); }} data-testid={`guest-photo-file-${r.key}`} />
    </>
  );
}
/** "Wed, Dec 30 · 11:00 am CT", in their booking page's zone. */
const whenOf = (r: GuestRow, tz: string) => (r.at ? scheduleTime(r.at, tz) : r.whenText);

function StudioIcon({ row }: { row: ScheduledRow }) {
  const s = useOpenStudio(row);
  return s.shown ? <RowIcon label={s.label} onClick={() => void s.open()} busy={s.busy} testId="guest-studio"><StudioMark build={s.build} className="h-[17px] w-[17px]" /></RowIcon> : null;
}
function StudioButton({ row }: { row: ScheduledRow }) {
  const s = useOpenStudio(row);
  return s.shown ? <Button type="button" size="sm" variant="outline" className={navy} disabled={s.busy} onClick={() => void s.open()} data-testid="guest-open-studio">{s.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <StudioMark build={s.build} className="h-4 w-4" />}{row.where === "zoom" ? "Open Zoom" : s.build ? (s.busy ? "Building…" : "Build studio") : "Open studio"}</Button> : null;
}

/** Take a guest off the list: a coming booking is cancelled (the guest is told), and their invitation goes. */
function useDeleteGuest(setAsk: (a: Asking | null) => void, after?: () => void) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: async (r: GuestRow) => {
      const gone = (e: unknown) => { if (!/^404\b|isn't there any more|No such/i.test((e as Error).message)) throw e; };
      for (const id of r.bookingIds) await apiRequest("POST", `/api/host/booking/${id}/cancel`, {}).catch(gone);
      if (r.invite) await apiRequest("DELETE", `/api/host/guest-invites/${r.invite.id}`).catch(gone);
    },
    onSuccess: () => { toast({ title: "Deleted", description: "They're off your schedule." }); after?.(); },
    onError: (e) => toast({ title: "Couldn't finish deleting that", description: say(e), variant: "destructive" }),
    onSettled: () => { for (const k of ["/api/host/guest-calendar", "/api/host/guest-invites", "/api/host/booking", "/api/host/hosting", "/api/host/scheduled-recordings"]) void qc.invalidateQueries({ queryKey: [k] }); },
  });
  const ask = (r: GuestRow) => {
    const lines = deleteGuestLines(r);
    if (lines) setAsk({ title: r.past ? "Delete this guest?" : r.bookingIds.length ? "Cancel and delete this guest?" : "Delete this invitation?", body: lines.join(" "), actions: [{ label: "Delete", tone: "danger", run: () => del.mutate(r) }, { label: "Keep it", run: () => {} }] });
  };
  return { ask, busy: del.isPending ? del.variables?.key : undefined };
}

type Tab = "all" | "drafts" | GuestTab;
const TABS: [Tab, string][] = [["all", "All"], ["drafts", "Drafts"], ["waiting", "Waiting"], ["answered", "Answered"], ["completed", "Completed"]];

const useDrafts = () => useQuery<Draft[]>({ queryKey: DRAFTS, retry: false, queryFn: async () => (await apiRequest("GET", DRAFTS[0])).json() });
/** Questions started for a guest who only booked: one person, so it's on their row, not a second one (it's still under Drafts). */
const draftFor = (r: GuestRow, drafts: Draft[]) => (r.invite || r.past ? undefined : drafts.find((d) => d.guestEmail.trim().toLowerCase() === r.email.trim().toLowerCase()));

/** Questions for a guest who only booked: the invite form with them and the time filled in, or the questions already started.
 *  Their name and email go through this browser, never the address. */
function SendQuestions({ r, draft, className = "" }: { r: GuestRow; draft?: Draft; className?: string }) {
  const [, navigate] = useLocation();
  const go = () => {
    if (draft) return navigate(`${INVITE}?draft=${draft.id}`);
    try { sessionStorage.setItem(INVITE_KEY, JSON.stringify({ name: r.name, email: r.email })); } catch { /* private mode: the form opens empty */ }
    navigate(`${INVITE}?${new URLSearchParams({ newInvite: "1", when: r.at }).toString()}`);
  };
  return <Button type="button" size="sm" variant="outline" className={`${SQ} ${className}`} disabled={draft?.sending} onClick={go} data-testid={`guest-send-questions-${r.key}`}>{draft ? "Finish questions" : "Send questions"}</Button>;
}

/** One quiet line on top: which calendar is connected, or the one button that connects it (Booking page does it). */
function CalendarLine({ data }: { data: Data }) {
  const c = data.calendar;
  return (
    <div className="flex min-h-[46px] flex-wrap items-center gap-x-2.5 gap-y-2 rounded-[10px] border border-border bg-card px-3.5 py-2 text-[13px]" data-testid="guest-calendar-line">
      {c ? <CalIcon kind={c.kind} className="h-4 w-4 shrink-0" /> : <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1 [text-wrap:pretty]">
        {!c ? <><b>No calendar connected.</b><span className="text-muted-foreground max-sm:hidden"> Connect it so guests only see times you're free.</span></>
          : c.error ? <><b>We can't read {c.kind === "ics" ? "your calendar" : CAL_NAME[c.kind]} right now.</b><span className="text-muted-foreground"> Your schedule here is fine.</span></>
          : <><b>{CAL_NAME[c.kind]} connected.</b><span className="text-muted-foreground max-sm:hidden"> Guests only see times you're free.</span></>}
      </span>
      {c ? <Link href="/host/dashboard/booking-page" className={`inline-flex items-center gap-0.5 whitespace-nowrap ${link}`} data-testid="guest-calendar-settings">{c.error ? "Fix it" : "Booking page"}<ChevronRight className="h-3.5 w-3.5" /></Link>
        : <Link href={BOOKING_SETUP_HREF} className={`inline-flex h-8 items-center whitespace-nowrap border px-3 text-[13px] font-semibold ${navy}`} data-testid="guest-calendar-connect">Connect your calendar</Link>}
    </div>
  );
}

export function GuestCalendar() {
  const q = useGuestCalendar();
  const drafts = useDrafts();
  const at = new URLSearchParams(useSearch());
  const guest = at.get("guest") ?? "";
  const asked = at.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(TABS.some(([k]) => k === asked) ? asked! : "all");
  const [, navigate] = useLocation();
  const [ask, setAsk] = useState<Asking | null>(null);
  const del = useDeleteGuest(setAsk);
  const { toast } = useToast();
  const qc = useQueryClient();
  const delDraft = useMutation({ mutationFn: async (id: number) => apiRequest("DELETE", `${DRAFTS[0]}/${id}`), onSuccess: () => void qc.invalidateQueries({ queryKey: DRAFTS }), onError: (e) => toast({ title: "Couldn't delete that", description: say(e), variant: "destructive" }) });
  // A guest opens at the top of their own screen, and the list comes back where it was read from: the top.
  useEffect(() => { window.scrollTo({ top: 0 }); }, [guest]);

  const rows = q.data?.rows ?? [], tz = q.data?.tz || zoneHere();
  if (guest && q.data) return <GuestPage r={findGuest(rows, guest)} tz={tz} fix={at.get("fix") === "1"} />;

  const draftRows = drafts.data ?? [];
  const theirs = new Set(rows.map((r) => draftFor(r, draftRows)?.id)), loose = draftRows.filter((d) => !theirs.has(d.id));
  const count = (k: Tab) => (k === "all" ? rows.length + loose.length : k === "drafts" ? draftRows.length : rows.filter((r) => r.tab === k).length);
  const shown = tab === "all" ? rows : rows.filter((r) => r.tab === tab);
  const showDrafts = tab === "all" ? loose : tab === "drafts" ? draftRows : [];
  // A draft with a day ahead sits among the guests by its day; the rest go last, with the guests who have no time yet.
  const ahead = (d: Draft) => Date.parse(d.whenIso) > Date.now();
  const coming: { at: string; row?: GuestRow; draft?: Draft }[] = [
    ...[...shown.filter((r) => !r.past && r.at).map((row) => ({ at: row.at, row })), ...showDrafts.filter(ahead).map((draft) => ({ at: draft.whenIso, draft }))].sort((a, b) => a.at.localeCompare(b.at)),
    ...shown.filter((r) => !r.past && !r.at).map((row) => ({ at: "", row })), ...showDrafts.filter((d) => !ahead(d)).map((draft) => ({ at: "", draft })),
  ];
  const past = shown.filter((r) => r.past);
  const open = (r: GuestRow) => navigate(`${GUEST_CALENDAR}?guest=${r.key}`);

  const guestRow = (r: GuestRow) => {
    const when = whenOf(r, tz);
    return (
      <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3 sm:flex-nowrap sm:px-4" data-testid={`guest-row-${r.key}`}>
        <span className="flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-0">
        <Face r={r} />
        <button type="button" onClick={() => open(r)} className="group flex min-w-0 flex-1 items-center gap-3 rounded-[6px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/40" data-testid={`guest-open-${r.key}`}>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate font-semibold group-hover:underline">{r.name || r.email}</span><span className="shrink-0 sm:hidden"><Status r={r} /></span></span>
            <span className={`block text-[13px] [text-wrap:balance] ${r.at && !r.past ? "font-semibold text-[#053877] dark:text-[#8fb5e8]" : "text-muted-foreground"}`}>{when || "No time picked yet"}</span>
          </span>
          <span className="hidden sm:inline-flex"><Status r={r} /></span>
        </button>
        </span>
        {/* On a phone the buttons take their own line under the name. */}
        <span className="flex w-full items-center gap-1.5 empty:hidden sm:w-auto sm:pl-1">
          {r.invite?.notSent && !r.past && <Button type="button" size="sm" variant="outline" className={navy} onClick={() => navigate(`${GUEST_CALENDAR}?guest=${r.key}&fix=1`)} data-testid={`guest-resend-${r.key}`}>Send it again</Button>}
          {r.invite?.status === "answered" && <Button type="button" size="sm" variant="outline" className={`${isNewAnswer(r) ? navy : SQ} max-sm:px-2.5`} onClick={() => open(r)} data-testid={`guest-answers-${r.key}`}>See answers</Button>}
          {!r.invite && !r.past && <SendQuestions r={r} draft={draftFor(r, draftRows)} className="max-sm:px-2.5" />}
          {r.briefId && <Button type="button" size="sm" variant="outline" className={`${SQ} max-sm:px-2.5`} onClick={() => navigate(`${GUEST_CALENDAR}?guest=${r.key}#brief`)} data-testid={`guest-brief-${r.key}`}>Guest brief</Button>}
          <span className="ml-auto flex items-center sm:w-[9rem] sm:justify-end">
            {r.sched?.moveUrl && <RowIcon label="Reschedule" onClick={() => window.open(r.sched!.moveUrl, "_blank", "noopener")} testId="guest-reschedule"><CalendarClock className="h-[17px] w-[17px]" /></RowIcon>}
            {r.sched && <span className="contents max-sm:hidden"><AddToEventsButton source={`sched:${r.sched.key}`} /></span>}
            {r.sched && <StudioIcon row={r.sched} />}
            {deleteGuestLines(r) && <RowIcon label="Delete" danger onClick={() => del.ask(r)} busy={del.busy === r.key} testId="guest-delete"><Trash2 className="h-[17px] w-[17px]" /></RowIcon>}
          </span>
        </span>
      </li>
    );
  };
  const draftRow = (d: Draft) => (
    <li key={`draft-${d.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3 sm:flex-nowrap sm:px-4" data-testid={`invite-draft-${d.id}`}>
      <span className="flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-0">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-dashed border-[#98a2b3] text-sm font-bold text-muted-foreground" aria-hidden>{d.guestName.trim() ? initials(d.guestName) : <PencilLine className="h-4 w-4" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{d.guestName.trim() || "No guest yet"}</span>
          <span className="block truncate text-[13px] text-muted-foreground">{[ahead(d) ? scheduleTime(d.whenIso, tz) : "", WHERE[d.where] ?? "", d.questions.length ? plural(d.questions.length, "question") : "", d.note.trim() ? "a note" : ""].filter(Boolean).join(" · ") || "Just started"}</span>
        </span>
        <span className="hidden whitespace-nowrap text-[13px] text-muted-foreground sm:inline">{d.sending ? "Sending now" : `Draft, saved ${savedOn(d.updatedAt)}`}</span>
      </span>
      <span className="flex w-full items-center gap-1.5 sm:w-auto sm:pl-1">
        <span className="mr-auto whitespace-nowrap text-[13px] text-muted-foreground sm:hidden">{d.sending ? "Sending now" : `Draft, ${savedOn(d.updatedAt)}`}</span>
        <Button className={SQ} type="button" variant="outline" size="sm" disabled={d.sending} onClick={() => navigate(`${INVITE}?draft=${d.id}`)} data-testid={`invite-draft-open-${d.id}`}>Finish and send</Button>
        <RowIcon label="Delete" danger onClick={() => setAsk({ title: "Delete this draft?", body: "You can't get it back.", actions: [{ label: "Delete draft", tone: "danger", run: () => delDraft.mutate(d.id) }, { label: "Keep it", run: () => {} }] })}><Trash2 className="h-[17px] w-[17px]" /></RowIcon>
      </span>
    </li>
  );
  const part = (title: string, items: ReactNode[], id: string) => items.length > 0 && (
    <section className="mt-5" data-testid={`guest-part-${id}`}>
      <h2 className="mb-2 text-[15px] font-bold">{title}</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-[10px] border border-border bg-card">{items}</ul>
    </section>
  );

  return (
    <div data-testid="guest-calendar">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#000741] dark:text-white">Your podcast schedule</h1>
          <p className="mt-0.5 text-sm text-muted-foreground [text-wrap:pretty]">Everyone you've invited and everyone who booked a time.</p>
        </div>
        <Link href={INVITE} className={`inline-flex h-10 items-center gap-2 ${SQ} bg-[#F0A71F] px-4 text-sm font-bold text-[#1d1300] hover:bg-[#e09612]`} data-testid="guest-calendar-invite"><UserPlus className="h-4 w-4" />Invite a guest</Link>
      </div>
      {q.data && <div className="mt-4"><CalendarLine data={q.data} /></div>}
      <div className="mt-4 flex gap-x-3 border-b border-border sm:gap-x-6" role="group" aria-label="Show">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} aria-pressed={tab === k} className={`-mb-px inline-flex h-10 items-center gap-1 whitespace-nowrap border-b-2 text-[13px] font-semibold sm:gap-1.5 sm:text-sm ${tab === k ? "border-[#053877] text-[#053877] dark:border-[#8fb5e8] dark:text-[#8fb5e8]" : "border-transparent text-foreground/75 hover:text-foreground"}`} data-testid={`guest-tab-${k}`}>{l}<span className="font-medium tabular-nums text-muted-foreground">{q.data ? count(k) : ""}</span></button>
        ))}
      </div>
      {q.isLoading && <p className="mt-6 text-sm text-muted-foreground">Loading your schedule…</p>}
      {q.isError && <p className="mt-6 text-sm">We couldn't get your schedule. <button type="button" onClick={() => void q.refetch()} className={link}>Try again</button></p>}
      {drafts.isError && (tab === "all" || tab === "drafts") && <p className="mt-6 text-sm">We couldn't get your drafts. <button type="button" onClick={() => void drafts.refetch()} className={link}>Try again</button></p>}
      {part("Coming up", coming.map((x) => (x.row ? guestRow(x.row) : draftRow(x.draft!))), "coming")}
      {part("Past", past.map(guestRow), "past")}
      {q.data && !drafts.isLoading && !drafts.isError && !coming.length && !past.length && (
        <p className="mt-6 text-sm text-muted-foreground [text-wrap:pretty]" data-testid="guest-none">{tab === "all" ? <>No guests yet. <Link href={INVITE} className={link}>Invite a guest</Link>, or share your <Link href="/host/dashboard/booking-page" className={link}>booking page</Link>.</> : tab === "drafts" ? <>No drafts. Press <b className="text-foreground">Save draft</b> on an invite to finish it later.</> : "None here right now."}</p>
      )}
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

// ── One guest ────────────────────────────────────────────────────────────────────────────────────────────────────

function Card({ title, id, right, children }: { title: string; id: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 rounded-[10px] border border-border bg-card p-4 sm:p-5" data-testid={`guest-card-${id}`}>
      <div className="flex items-center justify-between gap-3"><h2 className="text-[15px] font-bold">{title}</h2>{right}</div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function GuestPage({ r, tz, fix }: { r: GuestRow | undefined; tz: string; fix: boolean }) {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [ask, setAsk] = useState<Asking | null>(null);
  const del = useDeleteGuest(setAsk, () => navigate(GUEST_CALENDAR));
  const [email, setEmail] = useState<string | null>(null);
  const myDrafts = useDrafts().data ?? [];
  const seen = useMutation({ mutationFn: async (id: number) => apiRequest("POST", `/api/host/guest-invites/${id}/answers-seen`) });
  const resend = useMutation({
    mutationFn: async (v: { id: number; email: string }) => apiRequest("POST", `/api/host/guest-invites/${v.id}/resend`, { guestEmail: v.email }),
    onSuccess: (_d, v) => { setEmail(null); toast({ title: "Sent again", description: `The invitation is on its way to ${v.email}.` }); },
    onError: (e) => toast({ title: "Couldn't send that", description: say(e), variant: "destructive" }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: GUESTS_KEY }); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites"] }); },
  });
  const v = r?.invite ?? null;
  const started = r && draftFor(r, myDrafts);
  const fresh = !!r && isNewAnswer(r);
  // Opening it is reading it. The list knows at once.
  useEffect(() => {
    if (!v || !fresh) return;
    const now = new Date().toISOString();
    qc.setQueryData<Data>(GUESTS_KEY, (d) => d && { ...d, rows: d.rows.map((x) => (x.invite?.id === v.id ? { ...x, invite: { ...x.invite, answersSeenAt: now } } : x)) });
    seen.mutate(v.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v?.id, fresh]);
  useEffect(() => { if (fix && v) setEmail(v.guestEmail); }, [fix, v?.id]);
  useEffect(() => {
    if (window.location.hash !== "#brief") return;
    const t = setTimeout(() => document.getElementById("brief")?.scrollIntoView({ block: "start" }), 80);
    return () => clearTimeout(t);
  }, [r?.key]);

  const back = <Link href={GUEST_CALENDAR} className={`-ml-1 inline-flex items-center gap-0.5 text-sm ${link}`} data-testid="guest-back"><ChevronLeft className="h-4 w-4" />Guest calendar</Link>;
  if (!r) return <div>{back}<p className="mt-4 text-sm" role="status" data-testid="invite-lost">We couldn't find that guest. The invitation may have been deleted, or it's in another account.</p></div>;

  const copy = async () => { try { await navigator.clipboard.writeText(v!.link); toast({ title: "Link copied" }); } catch { toast({ title: v!.link }); } };
  const a = v?.answers ?? {};
  const own = (v?.answers.custom ?? []).filter((c) => c.q);
  const about = ([["title", "What they do"], ["bio", "Bio"], ["topics", "Topics"], ["links", "Where to find them"], ["avoid", "Rather not discuss"]] as const).filter(([k]) => a[k]);
  return (
    <div className="max-w-4xl" data-testid="guest-page">
      {back}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-full items-center gap-4 sm:basis-0">
        <Face r={r} size="h-14 w-14 text-base sm:h-16 sm:w-16" />
        <div className="min-w-0 flex-1">
          <h1 className="text-balance text-2xl font-bold tracking-tight text-[#000741] dark:text-white">{r.name || r.email}</h1>
          <p className={`text-sm ${r.at && !r.past ? "font-semibold text-[#053877] dark:text-[#8fb5e8]" : "text-muted-foreground"}`}>{whenOf(r, tz) || "No time picked yet"}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5"><Status r={r} /><a href={`mailto:${r.email}`} className="break-all text-[13px] text-muted-foreground hover:underline" data-testid="guest-email">{r.email}</a></p>
        </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
          {r.sched && <StudioButton row={r.sched} />}
          {r.sched?.moveUrl && <Button type="button" size="sm" variant="outline" className={SQ} onClick={() => window.open(r.sched!.moveUrl, "_blank", "noopener")} data-testid="guest-page-reschedule"><CalendarClock className="h-4 w-4" />Reschedule</Button>}
          {r.sched && <AddToEventsButton source={`sched:${r.sched.key}`} />}
          {v && !r.past && <RowIcon label="Copy their link" onClick={() => void copy()} testId="guest-copy"><Copy className="h-[17px] w-[17px]" /></RowIcon>}
          {deleteGuestLines(r) && <RowIcon label="Delete" danger onClick={() => del.ask(r)} busy={del.busy === r.key} testId="guest-page-delete"><Trash2 className="h-[17px] w-[17px]" /></RowIcon>}
        </div>
      </div>

      <div className="mt-5 space-y-4">
        <Card title="Their answers" id="answers">
          {v?.status === "answered" ? (
            <dl className="space-y-3.5 text-sm" data-testid={`invite-answers-open-${v.id}`}>
              {/* The host's own questions lead: those are the ones they typed and look for. */}
              {own.map((c, i) => <div key={i} className="max-w-3xl"><dt className="font-semibold [text-wrap:pretty]">{c.q}</dt><dd className={`mt-0.5 whitespace-pre-line break-words [text-wrap:pretty] ${c.a ? "" : "text-muted-foreground"}`}>{c.a || "They left this one empty."}</dd></div>)}
              {about.map(([k, label]) => <div key={k} className="max-w-3xl"><dt className="font-semibold">{label}</dt><dd className="mt-0.5 whitespace-pre-line break-words [text-wrap:pretty]">{a[k]}</dd></div>)}
              {!own.length && !about.length && <p className="text-muted-foreground">They sent their photo and left the rest empty.</p>}
            </dl>
          ) : r.past ? <p className="text-sm text-muted-foreground">{v ? "They never answered your questions." : "They booked a time. No questions were sent."}</p>
            : v ? (
              <div className="text-sm">
                <p className="[text-wrap:pretty]">{v.notSent ? "The email didn't go, so they haven't seen your invitation. Check the address and send it again." : "Nothing yet. We'll email you when they answer."}</p>
                {email === null ? <Button type="button" size="sm" variant="outline" className={`mt-3 ${v.notSent ? navy : SQ}`} onClick={() => setEmail(v.guestEmail)} data-testid="guest-fix">{v.notSent ? "Send it again" : "Fix email or resend"}</Button> : (
                  <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); resend.mutate({ id: v.id, email }); }}>
                    <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-9 max-w-xs" aria-label="Their email" required />
                    <Button className={navy} type="submit" size="sm" disabled={resend.isPending}>{resend.isPending ? "Sending…" : v.notSent ? "Send now" : "Send it again"}</Button>
                    {typoFix(email) && <span className="text-xs text-amber-800 dark:text-amber-300">Did you mean <button type="button" onClick={() => setEmail(typoFix(email))} className="font-semibold underline">{typoFix(email)}</button>?</span>}
                  </form>
                )}
              </div>
            ) : (
              <div className="text-sm">
                <p className="[text-wrap:pretty]">They booked on your booking page, so they haven't had any questions yet.</p>
                <SendQuestions r={r} draft={started} className="mt-3" />
              </div>
            )}
          {r.note && <div className="mt-3.5 max-w-3xl text-sm" data-testid="guest-booking-note"><p className="font-semibold">What they wrote when they booked</p><p className="mt-0.5 whitespace-pre-line break-words [text-wrap:pretty]">{r.note}</p></div>}
        </Card>
        <BriefPart r={r} />
        <IntroPart r={r} setAsk={setAsk} />
      </div>
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}

/** The guest brief: the one they have, or the way to look them up. */
function BriefPart({ r }: { r: GuestRow }) {
  const qc = useQueryClient();
  const allowance = useBriefAllowance();
  const [mine, setMine] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [li, setLi] = useState(r.invite?.linkedinUrl ?? "");
  const start = useStartBrief((b) => { setErr(""); setMine(b.id); void qc.invalidateQueries({ queryKey: GUESTS_KEY }); }, setErr);
  const id = mine ?? r.briefId;
  if (id) return <div id="brief" className="scroll-mt-24"><BriefCard id={id} onGone={() => { setMine(null); void qc.invalidateQueries({ queryKey: GUESTS_KEY }); }} /></div>;
  if (!allowance.data?.on) return null;
  // Their answers may hold it; else the host adds it. A personal email alone can't tell two people of one name apart.
  const ready = canLookUp(r.name, r.email, li);
  const go = () => start.mutate({ guestName: r.name, guestEmail: r.email, linkedin: li.trim(), showId: r.invite?.showId ?? null, ...(r.invite ? { inviteId: r.invite.id } : {}) });
  return (
    <div id="brief" className="scroll-mt-24 space-y-2">
      <BriefAsk name={r.name} left={allowance.data.left} busy={start.isPending} error={err} onLookUp={() => (ready ? go() : setErr(/\s/.test(r.name.trim()) ? "Add their LinkedIn below, so we look up the right person." : "We need their first and last name to look them up."))} />
      {!canLookUp(r.name, r.email, r.invite?.linkedinUrl ?? "") && /\s/.test(r.name.trim()) && <Input value={li} onChange={(e) => { setLi(e.target.value); setErr(""); }} placeholder="linkedin.com/in/their-name" aria-label="Their LinkedIn" className="h-9 max-w-sm" data-testid="guest-linkedin" />}
    </div>
  );
}

type Intro = { on: boolean; text: string; updatedAt: string };
/** "Write my introduction" (Engineering's /api/host/guest-intro). Nothing shows until that route is there and switched on. */
function IntroPart({ r, setAsk }: { r: GuestRow; setAsk: (a: Asking) => void }) {
  const qc = useQueryClient();
  // One id is enough, and the invitation leads: an introduction belongs to it. Both would be refused when they booked with another email.
  const inviteId = r.invite?.id ?? 0, bookingId = inviteId ? 0 : r.bookingIds[0] ?? 0;
  const ids = { ...(inviteId ? { inviteId } : {}), ...(bookingId ? { bookingId } : {}) };
  const key = ["/api/host/guest-intro", inviteId, bookingId];
  const q = useQuery<Intro>({ queryKey: key, enabled: !!(inviteId || bookingId), retry: false, staleTime: 60_000, queryFn: async () => (await apiRequest("GET", `/api/host/guest-intro?${new URLSearchParams({ ...(inviteId ? { invite: String(inviteId) } : {}), ...(bookingId ? { booking: String(bookingId) } : {}) })}`)).json() });
  const [editing, setEditing] = useState<string | null>(null);
  const put = (d: Intro) => { qc.setQueryData(key, d); setEditing(null); write.reset(); save.reset(); };
  const write = useMutation({ mutationFn: async () => (await apiRequest("POST", "/api/host/guest-intro", ids)).json() as Promise<Intro>, onSuccess: put });
  const save = useMutation({ mutationFn: async (text: string) => (await apiRequest("PUT", "/api/host/guest-intro", { ...ids, text })).json() as Promise<Intro>, onSuccess: put });
  if (q.isError || q.data?.on !== true) return null;
  const text = q.data.text ?? "", err = write.error ?? save.error;
  const again = () => setAsk({ title: "Write a new introduction?", body: "It takes the place of the one here, with any changes you made.", actions: [{ label: "Write a new one", tone: "main", run: () => write.mutate() }, { label: "Keep this one", run: () => {} }] });
  return (
    <Card title="Your introduction" id="intro" right={text && editing === null && !write.isPending ? <span className="flex gap-4 text-[13px]"><button type="button" className={link} onClick={() => setEditing(text)} data-testid="intro-edit">Edit</button><button type="button" className={link} onClick={again} data-testid="intro-again">Write a new one</button></span> : undefined}>
      {editing !== null ? (
        <div>
          {/* The box is as tall as its words, so none of them are cut off on a phone (PM, 24 Dec): the hidden copy behind it sets the
              height, which never makes the page jump while they type. 16px on a phone, or an iPhone zooms in on the box. */}
          <div className="grid grid-cols-1 [&>*]:col-start-1 [&>*]:row-start-1">
            <div aria-hidden className="invisible min-h-[136px] whitespace-pre-wrap border px-3 py-2 text-base [overflow-wrap:break-word] md:text-sm">{`${editing}\n`}</div>
            <Textarea value={editing} onChange={(e) => setEditing(e.target.value)} rows={1} maxLength={4000} className="h-full resize-none overflow-hidden" aria-label="Your introduction" data-testid="intro-text" />
          </div>
          <div className="mt-2 flex justify-end gap-2"><Button type="button" size="sm" variant="outline" className={SQ} onClick={() => setEditing(null)}>Cancel</Button><Button type="button" size="sm" variant="outline" className={navy} disabled={save.isPending} onClick={() => save.mutate(editing)} data-testid="intro-save">{save.isPending ? "Saving…" : "Save"}</Button></div>
        </div>
      ) : text && !write.isPending ? <p className="max-w-3xl whitespace-pre-line break-words text-sm leading-relaxed" data-testid="intro-words">{text}</p> : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="min-w-0 flex-1 basis-56 text-sm text-muted-foreground [text-wrap:pretty]">A few lines to read out at the start, from their answers and the guest brief.</p>
          <Button type="button" size="sm" variant="outline" className={navy} disabled={write.isPending} onClick={() => write.mutate()} data-testid="intro-write">{write.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{write.isPending ? "Writing…" : "Write my introduction"}</Button>
        </div>
      )}
      {err && <p className="mt-2 text-[13px] text-red-700 dark:text-red-400" role="alert">{say(err)}</p>}
    </Card>
  );
}
