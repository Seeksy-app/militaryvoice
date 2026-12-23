import { useRadioSwitch } from "@/lib/radioSwitch";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, CircleAlert, ChevronLeft, ChevronRight, Copy, Eye, FileText, Inbox, Loader2, MessageSquareText, PencilLine, Send, Trash2 } from "lucide-react";
import { Link, useSearch } from "wouter";
import { CAL_NAME, CalIcon } from "@/components/booking/bookingUi";
import type { BookingSetup } from "@shared/booking";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/room/Select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { CopyField } from "@/components/OwnEncoder";
import { WatchLinkCard } from "@/components/WatchLink";
import { otherLinkCopy } from "@shared/guestWhere";
import { canLookUp } from "@shared/guestBrief";
import { AskDialog, SQ, SaveTemplateDialog, TemplateMenu, WHERE, say, statusOf, type Asking, type InviteTemplate } from "@/components/InviteTemplates";
import { BriefAsk, BriefCard, useBriefAllowance, useStartBrief } from "@/components/GuestBrief";

type Invite = { id: number; briefId?: number | null; guestName: string; guestEmail: string; whenText: string; zoomLink: string; note: string; status: "invited" | "answered"; answers: Record<string, string> & { custom?: { q: string; a: string }[] }; hasPhoto: boolean; whenIso?: string; linkedinUrl?: string; invitedAt: string; answeredAt: string; usedRec: number; link: string; /** When the host opened their answers; "" = new to them. */ answersSeenAt?: string; /** Our last try at their email didn't go, so they haven't got it. */ notSent?: boolean };
/** An invitation saved before it's sent (Andrew, 21 Dec 2026: "the ability to save a draft invite"). Saved just as typed. */
type Draft = { id: number; showId: number | null; guestName: string; guestEmail: string; linkedin: string; where: Where | ""; bookingId: number | null; whenIso: string; zoomLink: string; linkLater: boolean; note: string; questions: string[]; includeBooking: boolean; /** It's on its way right now, from another tab. */ sending?: boolean; briefId: number | null; updatedAt: string };
const isNew = (g: Invite) => g.status === "answered" && g.answersSeenAt === "";
/** An ISO time as a datetime-local value, in this browser's time zone. */
const localInput = (iso: string) => { const d = new Date(iso); return iso && !isNaN(+d) ? new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : ""; };
const clean = (qs: string[]) => qs.map((q) => q.trim()).filter(Boolean);
/** The form as kept in this browser between visits. */
type Kept = { f: { guestName: string; guestEmail: string; linkedin: string; when: string; zoomLink: string; note: string }; questions: string[]; where: Where | ""; linkLater: boolean; bookIt: boolean; bookingId: number | null; forShow: number | null; noteOpen: boolean; qsOpen: boolean; using: { id: number; name: string; note: string; questions: string[] } | null; draft: { id: number; at: string } | null; base: string; showId: number | null; briefId: number | null };
const keptBody = (k: Kept) => ({ showId: k.showId, guestName: k.f.guestName, guestEmail: k.f.guestEmail, linkedin: k.f.linkedin, where: k.where, bookingId: k.bookingId, whenIso: k.f.when ? new Date(k.f.when).toISOString() : "", zoomLink: k.f.zoomLink, linkLater: k.linkLater, note: k.f.note, questions: clean(k.questions ?? []), includeBooking: k.bookIt, briefId: k.briefId });
/** "at 3:42 PM" today, "Dec 20 at 3:42 PM" before. */
const savedAt = (iso: string) => {
  const d = new Date(iso); if (isNaN(d.getTime())) return "";
  const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `at ${t}` : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} at ${t}`;
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const savedOn = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? "" : d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }); };

/** "name@gmail.om" and the like: a big mail provider with the wrong ending. Returns the fixed address, or "". */
const typoFix = (email: string) => {
  const m = email.trim().toLowerCase().match(/^([^@\s]+)@(gmail|yahoo|hotmail|outlook|icloud|aol|live|msn)\.([a-z]+)$/);
  return m && m[3] !== "com" ? `${m[1]}@${m[2]}.com` : "";
};

/** Where an invitation stands. Once its day has passed (or its photo is on a recording) it's Done, answered or not. */
type State = "unsent" | "waiting" | "answered" | "done";
const stateOf = (g: Invite): State => (g.usedRec > 0 || (g.whenIso && Date.parse(g.whenIso) < Date.now()) ? "done" : g.status === "answered" ? "answered" : g.notSent ? "unsent" : "waiting");
const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
/** "Wed, Dec 2 · 6:30 PM": short enough to never be cut off. */
const shortWhen = (g: Invite) => (g.whenIso ? new Date(g.whenIso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/, (\d+:\d+)/, " · $1").replace(/^(\w+), /, "$1, ") : g.whenText);
/** The "When" line the email carries, from the form's datetime-local value. */
const whenLabel = (v: string) => (v ? new Date(v).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "");
/** Where the interview is recorded or goes out live (Andrew, 25 Nov): our studio first, then Zoom, then the tools that stream in. */
type Where = "studio" | "zoom" | "streamyard" | "restream" | "obs" | "booth";
const OUTSIDE: Record<"streamyard" | "restream" | "obs", { name: string; link: string; steps: string }> = {
  streamyard: { name: "StreamYard", link: "StreamYard guest link", steps: "In StreamYard, open your broadcast, then Destinations → Add a destination → Custom RTMP. Paste these two and save." },
  restream: { name: "Restream", link: "Restream guest link", steps: "In Restream, open Channels → Add Channel → Custom RTMP. Paste these two and save." },
  obs: { name: "OBS", link: "Link your guest joins with", steps: "In OBS, open Settings → Stream and set Service to Custom. Paste these two." },
};
const isOutside = (w: Where | ""): w is keyof typeof OUTSIDE => w in OUTSIDE;
const headBtn = "inline-flex h-10 items-center gap-2 rounded-[6px] border border-border bg-card px-3.5 text-sm font-semibold shadow-sm hover:bg-muted";
const selCls = "h-9 w-full rounded-md border border-input bg-background pl-3 text-sm";

const STATUS: Record<State, { label: string; dot: string }> = {
  unsent: { label: "The email didn't go", dot: "bg-red-600" },
  waiting: { label: "Waiting for them", dot: "bg-amber-500" },
  answered: { label: "Answered", dot: "bg-emerald-500" },
  done: { label: "Done", dot: "bg-slate-400" },
};
function StatusTag({ st }: { st: State }) {
  // A dot and plain words, no pastel fill (Andrew, 25 Nov: picked A).
  const s = STATUS[st];
  return <span className="inline-flex basis-full items-center gap-2 text-sm font-medium text-foreground/80 sm:basis-auto sm:pr-1"><span className={`h-2 w-2 rounded-full ${s.dot}`} />{s.label}</span>;
}

/** One line that grows until all of it shows: a template fills in whole questions, and on a phone they were cut off. */
function GrowBox({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void } & Omit<React.ComponentProps<typeof Textarea>, "value" | "onChange">) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    let w = 0;
    const fit = () => { el.style.height = "auto"; el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`; };
    fit();
    const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; fit(); } });
    ro.observe(el); return () => ro.disconnect();
  }, [value]);
  return <Textarea ref={box} rows={1} value={value} onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} className="min-h-9 resize-none overflow-hidden py-1.5" {...rest} />;
}

/** Where the booking page and calendar are set up: Guests → Booking page (22 Dec; Integrations from 18 Dec). */
export const BOOKING_SETUP_HREF = "/host/dashboard/booking-page#calendar";

/**
 * One quiet line over the form: is the booking page on, is a calendar connected, and the way to its settings
 * (Andrew, 18 Dec: "I had a hard time finding the calendar settings ... add a link on the Invite page").
 */
function BookingLine({ setup }: { setup?: BookingSetup }) {
  if (!setup) return null;
  const cal = setup.calendar?.kind;
  const what = !setup.on ? <><b>Booking page off</b><span className="text-muted-foreground"> · guests can't pick a time yet</span></>
    : cal ? <><b>Booking page on</b><span className="text-muted-foreground"> · {CAL_NAME[cal]} connected</span></>
    : <><b>Booking page on</b><span className="text-muted-foreground"> · no calendar connected, so guests see all your hours</span></>;
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-border bg-card px-3.5 py-2.5 text-[13px]" data-testid="invite-booking-line">
      {cal && setup.on ? <CalIcon kind={cal} className="h-4 w-4 shrink-0" /> : <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1 [text-wrap:pretty]">{what}</span>
      <Link href={BOOKING_SETUP_HREF} className="ml-auto inline-flex items-center gap-0.5 whitespace-nowrap font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="invite-booking-settings">{!setup.on ? "Set it up" : cal ? "Settings" : "Connect a calendar"}<ChevronRight className="h-3.5 w-3.5" /></Link>
    </div>
  );
}

/** The guest's name for the card is theirs to type: an invitation from the host asks them, with the photo they want shown. */
export function GuestInvites({ prefill, shows = [], showId }: { prefill?: { name: string; email: string; n: number }; /** All their shows: two or more and the form asks which one it's for. */ shows?: { id: number; title: string }[]; /** The show they're working in, the picker's default. */ showId?: number } = {}) {
  // "For which show?" (Riccoh, 24 Nov 2026: two shows, and the invite went out under the wrong one). One show: nothing to pick.
  const many = shows.length > 1;
  const [forShow, setForShow] = useState<number | null>(null);
  const pickedShow = many ? forShow ?? (shows.some((x) => x.id === showId) ? showId! : shows[0].id) : null;
  const { toast } = useToast();
  const qc = useQueryClient();
  const list = useQuery<Invite[]>({ queryKey: ["/api/host/guest-invites"], queryFn: async () => (await apiRequest("GET", "/api/host/guest-invites")).json() });
  // People saved from the browser extension ("Add to my show"): one tap starts an invitation with their name filled in.
  const saved = useQuery<{ id: string; name: string; title: string; org: string; photoUrl: string; url: string }[]>({ queryKey: ["/api/host/captures"], queryFn: async () => (await apiRequest("GET", "/api/host/captures")).json() });
  const unsave = useMutation({ mutationFn: async (id: string) => apiRequest("DELETE", `/api/host/captures/${id}`), onSuccess: () => void qc.invalidateQueries({ queryKey: ["/api/host/captures"] }) });
  const [f, setF] = useState({ guestName: "", guestEmail: "", linkedin: "", when: "", zoomLink: "", note: "" });
  // Two sub-tabs (Andrew, 24 Nov): the form first, so a long list never buries it; the list with its own filter.
  const [sub, setSub] = useState<"new" | "list">("new");
  const [filter, setFilter] = useState<"all" | "drafts" | State>("all");
  const drafts = useQuery<Draft[]>({ queryKey: ["/api/host/guest-invite-drafts"], retry: false, queryFn: async () => (await apiRequest("GET", "/api/host/guest-invite-drafts")).json() });
  const draftRows = drafts.data ?? [];
  // One guest's answers by their address, /host/dashboard/guests?answers=<id>: the "See their answers" button in the email.
  // ?invite=<id> too: the first emails with that button went out with it (21 Dec).
  const [linked, setLinked] = useState<Invite | null>(null);
  const [lost, setLost] = useState(false);
  const all = [...(linked && !(list.data ?? []).some((g) => g.id === linked.id) ? [linked] : []), ...(list.data ?? [])];
  // Answers not opened yet lead the list, and stay put once they are (so a row never jumps away as it opens).
  const fresh = useRef(new Set<number>());
  all.forEach((g) => { if (isNew(g)) fresh.current.add(g.id); });
  const newOnes = all.filter(isNew);
  const count = (k: "all" | "drafts" | State) => (k === "all" ? all.length + draftRows.length : k === "drafts" ? draftRows.length : all.filter((g) => stateOf(g) === k).length);
  const shown = (filter === "all" ? all : all.filter((g) => stateOf(g) === filter));
  // First what needs them: an email that didn't go, then new answers.
  const lead = [...shown.filter((g) => stateOf(g) === "unsent"), ...shown.filter((g) => stateOf(g) !== "unsent" && fresh.current.has(g.id))];
  const rest = shown.filter((g) => !lead.includes(g));
  // On Zoom the guest needs the link from somewhere: pasted here, or the host sends it in an email of their own.
  const [linkLater, setLinkLater] = useState(false);
  const [needLink, setNeedLink] = useState(false);
  // Where it happens: on Zoom (paste a link), or in the host's own MilitaryVoices Radio booth (we make the guest's link).
  // Nothing picked to start (Andrew via PM, 29 Nov: "make Pick your Studio as the placeholder"); Send asks for it.
  const [where, setWhere] = useState<Where | "">("");
  const [needWhere, setNeedWhere] = useState(false);
  // Zoom and the host's own tools: the guest joins by a link the host pastes (or sends themselves).
  const byLink = where === "zoom" || isOutside(where);
  // Streaming in from StreamYard, Restream or OBS: the host's one stream key, from the same place as /stream-in.
  const streamIn = useQuery<{ configured: boolean; key: { url: string; streamKey: string } | null }>({ queryKey: ["/api/host/stream-in"], queryFn: async () => (await apiRequest("GET", "/api/host/stream-in")).json(), enabled: isOutside(where) });
  const getKey = useMutation({ mutationFn: async () => (await apiRequest("POST", "/api/host/stream-in")).json(), onSuccess: (j) => qc.setQueryData(["/api/host/stream-in"], j), onError: (e) => toast({ title: "Couldn't get your key", description: say(e), variant: "destructive" }) });
  const [bookingId, setBookingId] = useState<number | null>(null);
  const bookings = useQuery<{ id: number; show: string; startAtUtc: string; label: string }[]>({ queryKey: ["/api/host/guest-invites/bookings"], queryFn: async () => (await apiRequest("GET", "/api/host/guest-invites/bookings")).json() });
  // No Radio option while the station is on a break (14 Dec).
  const radioOn = useRadioSwitch() === "on";
  const coming = radioOn ? bookings.data ?? [] : [];
  const pickedBooking = where === "booth" ? bookingId ?? coming[0]?.id ?? null : null;
  const [open, setOpen] = useState<number | null>(null);
  const seen = useMutation({ mutationFn: async (id: number) => apiRequest("POST", `/api/host/guest-invites/${id}/answers-seen`) });
  const showAnswers = (g: Invite) => {
    setOpen(g.id);
    if (!isNew(g)) return;
    const at = new Date().toISOString();
    qc.setQueryData<Invite[]>(["/api/host/guest-invites"], (rows) => rows?.map((x) => (x.id === g.id ? { ...x, answersSeenAt: at } : x)));
    setLinked((x) => (x?.id === g.id ? { ...x, answersSeenAt: at } : x));
    seen.mutate(g.id);
  };
  const intoView = (id: string) => setTimeout(() => document.querySelector(`[data-testid='${id}']`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  const search = useSearch();
  useEffect(() => {
    const at = new URLSearchParams(search), id = Number(at.get("answers") || at.get("invite"));
    if (!id || !list.data) return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    setSub("list"); setFilter("all"); setLost(false);
    const here = list.data.find((g) => g.id === id);
    if (here) { showAnswers(here); intoView(`guest-invite-${id}`); return; }
    apiRequest("GET", `/api/host/guest-invites/${id}`).then((r) => r.json()).then((g: Invite) => { setLinked(g); showAnswers(g); intoView(`guest-invite-${id}`); }).catch(() => setLost(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, list.data]);
  const [fixing, setFixing] = useState<{ id: number; email: string } | null>(null);
  const resend = useMutation({
    mutationFn: async (v: { id: number; email: string }) => (await apiRequest("POST", `/api/host/guest-invites/${v.id}/resend`, { guestEmail: v.email })).json(),
    onSuccess: (_d, v) => { setFixing(null); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites"] }); toast({ title: "Sent again", description: `The invitation is on its way to ${v.email}.` }); },
    onError: (e) => { void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites"] }); toast({ title: "Couldn't send that", description: say(e), variant: "destructive" }); },
  });
  const [questions, setQuestions] = useState<string[]>([]);
  // The note and own questions open from their "+ Add…" links; the email preview starts open (Andrew, 26 Nov).
  const [noteOpen, setNoteOpen] = useState(false);
  const [qsOpen, setQsOpen] = useState(false);
  // Wide screens show the email beside the form; narrower ones open it from "Preview the email" (A, Andrew 18 Dec).
  const [preview, setPreview] = useState(false);
  const setup = useQuery<BookingSetup>({ queryKey: ["/api/host/booking"], queryFn: async () => (await apiRequest("GET", "/api/host/booking")).json(), retry: false });
  const sender = useQuery<{ slug: string; address: string; replyTo: string; fromShow?: boolean; who?: string; show?: string; studioLink?: string; booking?: { on: boolean; url: string } }>({ queryKey: ["/api/host/guest-invites/sender", pickedShow], queryFn: async () => (await apiRequest("GET", `/api/host/guest-invites/sender${pickedShow ? `?show=${pickedShow}` : ""}`)).json() });
  // "Include my booking page so they can pick a time" (Andrew approved the mockup, 29 Nov): ticked for them while their
  // booking page is on. Then there's no day or time to set, and the meeting link is optional (the booking confirmation
  // carries their meet link). Not for a Radio show, which has its own time. Booking off: the box shows, unticked and greyed.
  const [bookIt, setBookIt] = useState(true);
  const bookingOn = !!sender.data?.booking?.on;
  const withBooking = bookingOn && bookIt && where !== "booth";
  const [editSlug, setEditSlug] = useState<string | null>(null);
  const saveSlug = useMutation({
    mutationFn: async () => (await apiRequest("PUT", "/api/host/guest-invites/sender", { slug: editSlug })).json(),
    onSuccess: () => { setEditSlug(null); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites/sender"] }); toast({ title: "Saved", description: "Invitations come from that address now." }); },
    onError: (e) => toast({ title: "Couldn't use that", description: say(e), variant: "destructive" }),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  // From Invite to my show on a Find guests profile: their name (and email, if found) filled in, the form in view.
  useEffect(() => {
    if (!prefill?.name) return;
    setF((x) => ({ ...x, guestName: prefill.name, guestEmail: prefill.email || "" }));
    requestAnimationFrame(() => document.querySelector("[data-testid='guest-invite-form']")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.n]);
  // The guest brief (26 Nov): looked up on the form, it goes with the invite; not looked up, Send looks them up.
  const allowance = useBriefAllowance();
  const [brief, setBrief] = useState<{ id: number; name: string } | null>(null);
  const [briefErr, setBriefErr] = useState("");
  const [openBrief, setOpenBrief] = useState<number | null>(null);
  const startBrief = useStartBrief((v) => { setBriefErr(""); setBrief({ id: v.id, name: v.guestName }); }, setBriefErr);
  const afterSend = useStartBrief(() => {}, () => {});
  const briefOn = !!allowance.data?.on;
  const briefHere = brief && brief.name.toLowerCase() === f.guestName.trim().toLowerCase() ? brief : null;
  const lookUp = () => startBrief.mutate({ guestName: f.guestName.trim(), guestEmail: f.guestEmail.trim(), linkedin: f.linkedin.trim(), showId: pickedShow });
  // Templates and drafts (Andrew, 21 Dec). `using`: the template in the form, as it was filled in, so picking another one
  // only asks when the host has typed something of their own. `base`: the form as last saved or cleared.
  const [using, setUsing] = useState<{ id: number; name: string; note: string; questions: string[] } | null>(null);
  const [draft, setDraft] = useState<{ id: number; at: string } | null>(null);
  const [ask, setAsk] = useState<Asking | null>(null);
  const [naming, setNaming] = useState(false);
  const [late, setLate] = useState(false);
  const asked = clean(questions);
  const formNow = JSON.stringify([f, asked, where, linkLater, bookIt, pickedShow]);
  const [base, setBase] = useState("");
  const typed = !!(f.guestName.trim() || f.guestEmail.trim() || f.linkedin.trim() || f.when || f.zoomLink.trim() || f.note.trim() || asked.length || where);
  // Only a template in it, nothing of this guest's: nothing to lose.
  const onlyTemplate = !draft && !!using && !(f.guestName.trim() || f.guestEmail.trim() || f.linkedin.trim() || f.when || f.zoomLink.trim()) && f.note === using.note && JSON.stringify(asked) === JSON.stringify(using.questions);
  const dirty = typed && !onlyTemplate && formNow !== base;
  const passed = !!f.when && !withBooking && where !== "booth" && Date.parse(f.when) < Date.now();
  const reset = () => { setBrief(null); setBriefErr(""); setF({ guestName: "", guestEmail: "", linkedin: "", when: "", zoomLink: "", note: "" }); setQuestions([]); setNoteOpen(false); setQsOpen(false); setWhere(""); setNeedWhere(false); setLinkLater(false); setNeedLink(false); setLate(false); setBookIt(true); setUsing(null); setDraft(null); setBase(""); };
  const fields = { showId: pickedShow, where: where === "booth" ? "" : where, note: f.note, questions: asked, includeBooking: bookIt };
  const fillFrom = (t: InviteTemplate, keep: boolean) => {
    const mine = keep ? asked : [];
    const both = [...mine, ...t.questions.filter((q) => !mine.some((m) => m.toLowerCase() === q.trim().toLowerCase()))];
    const note = keep && f.note.trim() ? f.note : t.note;
    setQuestions(both.slice(0, 10)); setF((x) => ({ ...x, note })); setNoteOpen(false); setQsOpen(false);
    if (t.where) { setWhere(t.where as Where); setNeedWhere(false); setNeedLink(false); }
    if (t.showId && shows.some((x) => x.id === t.showId)) setForShow(t.showId);
    setBookIt(t.includeBooking);
    setUsing({ id: t.id, name: t.name, note, questions: both.slice(0, 10) });
    if (both.length > 10) toast({ title: "An invite holds 10 questions", description: `We left out the last ${both.length - 10 === 1 ? "one" : both.length - 10} from ${t.name}.` });
  };
  const useTemplate = (t: InviteTemplate) => {
    const ownQs = asked.length > 0 && JSON.stringify(asked) !== JSON.stringify(using?.questions ?? []);
    const ownNote = !!f.note.trim() && f.note !== (using?.note ?? "");
    if (!ownQs && !ownNote) return fillFrom(t, false);
    const what = ownQs && ownNote ? "note and questions" : ownQs ? "questions" : "note";
    setAsk({ title: `Keep the ${what} you typed?`, body: ownQs ? `We can add the ones from ${t.name} under yours.` : `${t.name} may have a note of its own.`, actions: [{ label: ownQs ? "Keep mine and add these" : "Keep mine", tone: "main", run: () => fillFrom(t, true) }, { label: "Use the template's instead", run: () => fillFrom(t, false) }] });
  };
  const draftBody = () => ({ showId: pickedShow, guestName: f.guestName, guestEmail: f.guestEmail, linkedin: f.linkedin, where, bookingId: pickedBooking, whenIso: f.when ? new Date(f.when).toISOString() : "", zoomLink: f.zoomLink, linkLater, note: f.note, questions: asked, includeBooking: bookIt, briefId: briefHere?.id ?? null });
  const saveDraft = useMutation({
    mutationFn: async (v: { snap: string; then?: () => void; quiet?: boolean }) => {
      const body = draftBody(), fresh = () => apiRequest("POST", "/api/host/guest-invite-drafts", body);
      // Sent or deleted in another tab meanwhile: what's typed here is saved as a new draft, never lost.
      const r = draft ? await apiRequest("PUT", `/api/host/guest-invite-drafts/${draft.id}`, body).catch((e) => { if (statusOf(e) === 404) return fresh(); throw e; }) : await fresh();
      return { d: (await r.json()) as Draft, v };
    },
    onSuccess: ({ d, v }) => {
      setDraft({ id: d.id, at: d.updatedAt }); setBase(v.snap); setAutoErr(""); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invite-drafts"] });
      if (!v.quiet) toast({ title: "Draft saved", description: "Find it under Drafts, at the top of this page." }); v.then?.();
    },
    onError: (e, v) => { if (v.quiet) setAutoErr(say(e)); else toast({ title: "Couldn't save your draft", description: say(e), variant: "destructive" }); },
  });
  /** Leaving a half-filled form for another one: save it, drop it, or stay. */
  const leaving = (go: () => void) => {
    if (!dirty) return go();
    setAsk({ title: "Save this invite first?", body: "You've typed things that aren't saved yet.", actions: [{ label: "Save as a draft", tone: "main", run: () => saveDraft.mutate({ snap: formNow, then: go }) }, { label: "Don't save", run: go }] });
  };
  const openDraft = (d: Draft) => leaving(() => {
    reset();
    const w = d.where === "booth" && !coming.some((b) => b.id === d.bookingId) ? "" : d.where;
    const next = { guestName: d.guestName, guestEmail: d.guestEmail, linkedin: d.linkedin, when: localInput(d.whenIso), zoomLink: d.zoomLink, note: d.note };
    const show = many ? (d.showId && shows.some((x) => x.id === d.showId) ? d.showId : pickedShow) : null;
    setF(next); setQuestions(d.questions); setWhere(w); setLinkLater(d.linkLater); setBookIt(d.includeBooking); setBookingId(d.bookingId); setForShow(show);
    if (d.briefId) setBrief({ id: d.briefId, name: d.guestName });
    setDraft({ id: d.id, at: d.updatedAt }); setBase(JSON.stringify([next, clean(d.questions), w, d.linkLater, d.includeBooking, show]));
    setSub("new"); intoView("guest-invite-new");
  });
  const delDraft = useMutation({ mutationFn: async (id: number) => apiRequest("DELETE", `/api/host/guest-invite-drafts/${id}`), onSuccess: (_r, id) => { if (draft?.id === id) reset(); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invite-drafts"] }); }, onError: (e) => toast({ title: "Couldn't delete that", description: say(e), variant: "destructive" }) });
  const send = useMutation({
    mutationFn: async () => {
      const whenIso = f.when && !withBooking ? new Date(f.when).toISOString() : "";
      const whenText = withBooking ? "" : whenLabel(f.when);
      return (await apiRequest("POST", "/api/host/guest-invites", { guestName: f.guestName, guestEmail: f.guestEmail, linkedin: f.linkedin.trim(), whenText, whenIso, zoomLink: byLink && (withBooking || !linkLater) ? f.zoomLink.trim() : "", linkLater: byLink && !withBooking && linkLater, ...(withBooking ? { includeBooking: true } : {}), note: f.note, ...(where === "booth" ? { where: "booth", bookingId: pickedBooking } : where === "studio" ? { where: "studio" } : isOutside(where) ? { where } : {}), questions: asked, ...(pickedShow ? { showId: pickedShow } : {}), ...(briefHere ? { briefId: briefHere.id } : {}), ...(draft ? { draftId: draft.id } : {}) })).json();
    },
    onSuccess: (sent: { id?: number }) => {
      if (!briefHere && briefOn && sent?.id && canLookUp(f.guestName, f.guestEmail, f.linkedin) && allowance.data?.left !== 0) afterSend.mutate({ guestName: f.guestName.trim(), guestEmail: f.guestEmail.trim(), linkedin: f.linkedin.trim(), showId: pickedShow, inviteId: sent.id });
      reset(); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites"] }); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invite-drafts"] }); toast({ title: "Invitation sent", description: "They'll get an email from you through MilitaryVoices.io. We email you their answers, and they stay under Your invitations." });
    },
    onError: (e) => {
      // It's saved without its email: go to it there. A second Send on the form would add this guest twice.
      const kept = (e as { body?: { invite?: Invite } }).body?.invite;
      if (statusOf(e) === 502 && kept?.id) {
        qc.setQueryData<Invite[]>(["/api/host/guest-invites"], (rows) => [kept, ...(rows ?? []).filter((x) => x.id !== kept.id)]); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites"] });
        reset(); setFilter("all"); setSub("list"); setFixing({ id: kept.id, email: kept.guestEmail }); intoView(`guest-invite-${kept.id}`);
        toast({ title: "The email didn't go", description: "Your invitation is saved. Check their email address, then press Send now.", variant: "destructive" }); return;
      }
      if (statusOf(e) === 409) { void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites"] }); void qc.invalidateQueries({ queryKey: ["/api/host/guest-invite-drafts"] }); } toast({ title: "Couldn't send that", description: say(e), variant: "destructive" }); },
  });
  const del = useMutation({ mutationFn: async (id: number) => apiRequest("DELETE", `/api/host/guest-invites/${id}`), onSuccess: () => void qc.invalidateQueries({ queryKey: ["/api/host/guest-invites"] }) });
  // Nothing typed here is ever lost (Riccoh, 21 Dec: eight questions gone when he left the page). Every change is kept
  // in this browser, for this account, and comes back on the next visit. Real work (words typed, not just a choice
  // picked) is also saved as one draft a few seconds after they stop typing: the first save makes it, later ones update
  // it, Send turns it into the invitation. Leaving the page saves it once more.
  const acct = useQuery<{ email?: string }>({ queryKey: ["/api/host/dashboard"], retry: false });
  const keepKey = acct.data?.email ? `mv-invite-form:${acct.data.email.toLowerCase()}` : "";
  const worth = !!(f.guestName.trim() || f.guestEmail.trim() || f.linkedin.trim() || f.zoomLink.trim() || f.note.trim() || asked.length);
  const [kept, setKept] = useState(false);
  useEffect(() => {
    if (!keepKey || kept) return;
    setKept(true);
    let k: Kept | null = null;
    try { k = JSON.parse(localStorage.getItem(keepKey) || "null"); } catch { k = null; }
    if (!k?.f) return;
    const fromFind = !!prefill?.name;
    // Opened from Invite to my show: that guest fills the form. Work kept from before goes to Drafts, if it isn't there yet.
    if (fromFind) { if (!k.draft) void apiRequest("POST", "/api/host/guest-invite-drafts", keptBody(k)).then(() => qc.invalidateQueries({ queryKey: ["/api/host/guest-invite-drafts"] })).catch(() => {}); return; }
    setF(k.f); setQuestions(k.questions ?? []); setWhere(k.where ?? ""); setLinkLater(!!k.linkLater); setBookIt(k.bookIt ?? true); setBookingId(k.bookingId ?? null);
    if (many && k.forShow && shows.some((x) => x.id === k!.forShow)) setForShow(k.forShow);
    setNoteOpen(!!k.noteOpen); setQsOpen(!!k.qsOpen); setUsing(k.using ?? null);
    if (k.draft) { setDraft(k.draft); setBase(k.base ?? ""); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keepKey]);
  useEffect(() => {
    if (!kept || !keepKey) return;
    try {
      if (!worth) localStorage.removeItem(keepKey);
      else localStorage.setItem(keepKey, JSON.stringify({ f, questions, where, linkLater, bookIt, bookingId, forShow, noteOpen, qsOpen, using, draft, base, showId: pickedShow, briefId: briefHere?.id ?? null } satisfies Kept));
    } catch { /* private mode or full: the draft on our side still has it */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept, keepKey, worth, formNow, questions, noteOpen, qsOpen, using, draft, base, bookingId]);
  // "Invite" on a Scheduled recording (Podcast → Episodes, Studios → Coming up): /host/dashboard/guests?newInvite=1&show=<id>&when=<iso>
  // opens the form for that show and time, in their studio. Waits for the kept form to come back first, then sets only these
  // three, so what they had typed stays.
  useEffect(() => {
    if (!kept) return;
    const at = new URLSearchParams(search);
    if (at.get("newInvite") !== "1") return;
    const show = Number(at.get("show")), when = at.get("when") ?? "";
    window.history.replaceState(window.history.state, "", window.location.pathname);
    setSub("new");
    if (many && shows.some((x) => x.id === show)) setForShow(show);
    if (Number.isFinite(Date.parse(when))) setF((x) => ({ ...x, when: localInput(new Date(when).toISOString()) }));
    // The time is fixed, so the guest isn't asked to pick one on the booking page.
    setWhere("studio"); setNeedWhere(false); setNeedLink(false); setBookIt(false);
    intoView("guest-invite-new");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept, search]);
  const [autoErr, setAutoErr] = useState("");
  useEffect(() => {
    if (!kept || !dirty || !worth || saveDraft.isPending || send.isPending) return;
    const t = setTimeout(() => saveDraft.mutate({ snap: formNow, quiet: true }), 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept, dirty, worth, formNow, saveDraft.isPending, send.isPending]);
  // Leaving (closing the tab, reloading, switching apps on a phone, another page here): the draft gets what's typed.
  // With no draft yet, the copy in this browser has it, and the next visit saves it.
  const flush = useRef(() => {});
  flush.current = () => { if (draft && dirty && worth && !send.isPending) void fetch(`/api/host/guest-invite-drafts/${draft.id}`, { method: "PUT", keepalive: true, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draftBody()) }).catch(() => {}); };
  useEffect(() => {
    const go = () => flush.current();
    const hid = () => { if (document.visibilityState === "hidden") go(); };
    window.addEventListener("pagehide", go); document.addEventListener("visibilitychange", hid);
    return () => { window.removeEventListener("pagehide", go); document.removeEventListener("visibilitychange", hid); go(); };
  }, []);
  const emailPreview = <InvitePreview who={sender.data?.who ?? "Your host"} show={sender.data?.show ?? ""} studioLink={sender.data?.studioLink ?? ""} guestName={f.guestName} when={withBooking ? "" : f.when} where={where} link={f.zoomLink.trim()} linkLater={linkLater && !withBooking} note={f.note} bookingUrl={withBooking ? sender.data?.booking?.url ?? "" : ""} />;
  const copy = async (link: string) => { try { await navigator.clipboard.writeText(link); toast({ title: "Link copied" }); } catch { toast({ title: link }); } };

  const inviteRow = (g: Invite) => { const st = stateOf(g); return (
    <li key={g.id} className="rounded-xl border border-border bg-card p-4" data-testid={`guest-invite-${g.id}`}>
      <div className="flex flex-wrap items-center gap-3">
        {g.hasPhoto ? <img src={`/api/host/guest-invites/${g.id}/photo`} alt="" className="h-12 w-12 rounded-full object-cover" /> : <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#053877]/10 text-sm font-bold text-[#053877] dark:bg-white/10 dark:text-white" aria-hidden>{initials(g.guestName)}</div>}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{g.guestName}</p>
          <p className="flex flex-wrap gap-x-1 text-xs text-muted-foreground"><span className="max-w-full truncate" title={g.guestEmail}>{g.guestEmail}</span>{g.whenIso || g.whenText ? <span className="whitespace-nowrap">· {st === "done" ? `Was on ${shortWhen(g)}` : shortWhen(g)}</span> : null}</p>
        </div>
        {/* On a phone the status and buttons take their own line under the name (24 Nov). */}
        <div className="flex w-full flex-wrap items-center gap-2 pl-[3.75rem] sm:w-auto sm:pl-0">
        {isNew(g) ? <span className="inline-flex basis-full items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400 sm:basis-auto sm:pr-1" data-testid={`invite-new-${g.id}`}><span className="h-2 w-2 rounded-full bg-emerald-500" />New answers</span> : <StatusTag st={st} />}
        {(st === "waiting" || st === "unsent") && <Button type="button" variant="outline" size="sm" className={st === "unsent" ? `${SQ} border-[#053877] bg-[#053877] text-white hover:bg-[#04295a] hover:text-white` : SQ} onClick={() => setFixing(fixing?.id === g.id ? null : { id: g.id, email: g.guestEmail })} data-testid={`guest-invite-resend-${g.id}`}>{st === "unsent" ? "Send it again" : "Fix email or resend"}</Button>}
        {g.briefId && <Button className={SQ} type="button" variant="outline" size="sm" onClick={() => setOpenBrief(openBrief === g.id ? null : g.id)} data-testid={`guest-invite-brief-${g.id}`}>{openBrief === g.id ? "Hide brief" : "Guest brief"}</Button>}
        {g.status === "answered" && <Button type="button" variant="outline" size="sm" className={isNew(g) ? "rounded-[6px] border-[#053877] bg-[#053877] text-white hover:bg-[#04295a] hover:text-white" : SQ} aria-expanded={open === g.id} onClick={() => (open === g.id ? setOpen(null) : showAnswers(g))} data-testid={`invite-answers-${g.id}`}>{open === g.id ? "Hide answers" : "See answers"}</Button>}
        {st !== "done" && <Button type="button" variant="ghost" size="sm" className="rounded-[6px] h-9 w-9 p-0" onClick={() => void copy(g.link)} aria-label="Copy their link"><Copy className="h-4 w-4" /></Button>}
        <Button type="button" variant="ghost" size="sm" className="rounded-[6px] h-9 w-9 p-0" onClick={() => setAsk({ title: "Delete this invitation?", body: g.status === "answered" ? `${g.guestName}'s answers go with it. You can't get them back.` : "Their link stops working.", actions: [{ label: "Delete invitation", tone: "danger", run: () => del.mutate(g.id) }, { label: "Keep it", run: () => {} }] })} aria-label="Delete this invitation"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>
      {fixing?.id === g.id && (
        <form className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); resend.mutate(fixing); }}>
          <Input type="email" value={fixing.email} onChange={(e) => setFixing({ id: g.id, email: e.target.value })} className="h-9 max-w-xs" aria-label="Their email" required />
          <Button className={SQ} type="submit" size="sm" disabled={resend.isPending}>{resend.isPending ? "Sending…" : stateOf(g) === "unsent" ? "Send now" : "Send it again"}</Button>
          {typoFix(fixing.email) && <span className="text-xs text-amber-800">Did you mean <button type="button" onClick={() => setFixing({ id: g.id, email: typoFix(fixing.email) })} className="font-semibold underline">{typoFix(fixing.email)}</button>?</span>}
        </form>
      )}
      {openBrief === g.id && g.briefId && <div className="mt-3 border-t border-border pt-3"><BriefCard id={g.briefId} onGone={() => setOpenBrief(null)} /></div>}
      {open === g.id && (
        <dl className="mt-3 space-y-3 border-t border-border pt-3 text-sm" data-testid={`invite-answers-open-${g.id}`}>
          {/* The host's own questions lead: those are the ones they typed and look for. */}
          {(g.answers.custom ?? []).filter((c) => c.q).map((c, i) => (
            <div key={`c${i}`} className="max-w-3xl"><dt className="font-semibold [text-wrap:pretty]">{c.q}</dt><dd className={`mt-0.5 whitespace-pre-line break-words ${c.a ? "" : "text-muted-foreground"}`}>{c.a || "They left this one empty."}</dd></div>
          ))}
          {([["title", "What they do"], ["bio", "Bio"], ["topics", "Topics"], ["links", "Where to find them"], ["avoid", "Rather not discuss"]] as const).filter(([k]) => g.answers[k]).map(([k, label]) => (
            <div key={k} className="max-w-3xl"><dt className="font-semibold">{label}</dt><dd className="mt-0.5 whitespace-pre-line break-words">{g.answers[k]}</dd></div>
          ))}
        </dl>
      )}
    </li>
  ); };

  return (
    <div className="space-y-6" data-testid="guest-invites">
      {/* Version A (Andrew, 18 Dec: "A, button + email beside"): the page's title with Sent invitations as a real button,
          in place of the small tab row and the step strip. */}
      {sub === "new" ? (
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
            <h1 className="text-2xl font-bold tracking-tight text-[#000741] dark:text-white">Invite a guest</h1>
            <p className="mt-0.5 text-sm text-muted-foreground [text-wrap:pretty]">{withBooking ? "We email them from you. They pick a time, answer a few questions, and join with one link. Their answers come to your email and to Your invitations." : "We email them from you. They answer a few questions, send their photo, and join with one link. Their answers come to your email and to Your invitations."}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {draftRows.length > 0 && <button type="button" onClick={() => { setFilter("drafts"); setSub("list"); }} className={headBtn} data-testid="invite-drafts"><PencilLine className="h-4 w-4 text-muted-foreground" />Drafts<span className="tabular-nums text-muted-foreground">{draftRows.length}</span></button>}
            <button type="button" onClick={() => { setFilter("all"); setSub("list"); }} className={headBtn} data-testid="invite-sub-list"><Inbox className="h-4 w-4 text-muted-foreground" />Your invitations{all.length > 0 && <span className="tabular-nums text-muted-foreground">{all.length}</span>}<ChevronRight className="h-4 w-4 text-muted-foreground" /></button>
          </div>
        </div>
      ) : (
        <div>
          <button type="button" onClick={() => setSub("new")} className="-ml-1 inline-flex items-center gap-0.5 text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="invite-sub-new"><ChevronLeft className="h-4 w-4" />Invite a guest</button>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#000741] dark:text-white">Your invitations</h1>
        </div>
      )}
      {sub === "new" && newOnes.length > 0 && (
        <button type="button" onClick={() => { setFilter("all"); setSub("list"); showAnswers(newOnes[0]); intoView(`guest-invite-${newOnes[0].id}`); }} className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-left text-sm shadow-sm hover:bg-muted" data-testid="invite-new-answers">
          <MessageSquareText className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <span className="min-w-0 flex-1 font-semibold [text-wrap:pretty]">{newOnes.length === 1 ? `${newOnes[0].guestName} answered your questions` : `${newOnes.length} guests answered your questions`}</span>
          <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap font-semibold text-[#053877] dark:text-[#8fb5e8]">See answers<ChevronRight className="h-4 w-4" /></span>
        </button>
      )}
      {sub === "new" && (saved.data?.length ?? 0) > 0 && (
        <div data-testid="guest-saved">
          <h3 className="text-lg font-semibold">Saved from your browser</h3>
          <p className="text-xs text-muted-foreground">People you added with the MilitaryVoices extension. Press Invite to start their invitation.</p>
          <ul className="mt-3 space-y-2">
            {(saved.data ?? []).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
                {c.photoUrl ? <img src={c.photoUrl} alt="" className="h-10 w-10 rounded-full object-cover" referrerPolicy="no-referrer" /> : <div className="h-10 w-10 rounded-full bg-muted" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{c.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{[c.title, c.org].filter(Boolean).join(" · ") || c.url}</p>
                </div>
                <Button className={SQ} type="button" size="sm" onClick={() => { setF((x) => ({ ...x, guestName: c.name, note: x.note || (c.url ? `Found you here: ${c.url}` : "") })); unsave.mutate(c.id); document.querySelector("[data-testid='guest-invite-form']")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>Invite</Button>
                <Button className={SQ} type="button" variant="ghost" size="sm" onClick={() => unsave.mutate(c.id)} aria-label={`Remove ${c.name}`}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sub === "list" && (
      <div data-testid="guest-invites-list">
        {/* Plain words with a line under the one that's on (no pills, Andrew), and Drafts with its count (21 Dec). */}
        <div className="flex gap-x-3.5 border-b border-border sm:gap-x-6" role="group" aria-label="Show">
          {/* Six don't fit a phone: there, an unsent one is simply first in the list. */}
          {([["all", "All"], ["unsent", "Not sent"], ["drafts", "Drafts"], ["waiting", "Waiting"], ["answered", "Answered"], ["done", "Done"]] as const).filter(([k]) => k !== "unsent" || filter === k || count(k) > 0).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k} className={`-mb-px h-10 items-center gap-1 whitespace-nowrap ${k === "unsent" ? "hidden sm:inline-flex" : "inline-flex"} border-b-2 text-[13px] font-semibold sm:gap-1.5 sm:text-sm ${filter === k ? "border-[#053877] text-[#053877] dark:border-[#8fb5e8] dark:text-[#8fb5e8]" : "border-transparent text-foreground/75 hover:text-foreground"}`} data-testid={`invite-filter-${k}`}>{l}<span className="font-medium tabular-nums text-muted-foreground">{count(k)}</span></button>
          ))}
        </div>
        {lost && <p className="mt-4 text-sm" role="status" data-testid="invite-lost">We couldn't find that guest's answers. The invitation may have been deleted, or it's in another account.</p>}
        {list.isError && <p className="mt-4 text-sm">We couldn't get your invitations. <button type="button" onClick={() => void list.refetch()} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]">Try again</button></p>}
        {drafts.isError && (filter === "all" || filter === "drafts") && <p className="mt-4 text-sm">We couldn't get your drafts. <button type="button" onClick={() => void drafts.refetch()} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]">Try again</button></p>}
        {filter !== "drafts" && lead.length > 0 && <ul className="mt-4 space-y-3">{lead.map(inviteRow)}</ul>}
        {(filter === "all" || filter === "drafts") && draftRows.length > 0 && (
          <ul className="mt-4 space-y-3">
            {draftRows.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[#98a2b3] bg-card p-4 dark:border-white/30" data-testid={`invite-draft-${d.id}`}>
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground" aria-hidden>{d.guestName.trim() ? <span className="text-sm font-bold">{initials(d.guestName)}</span> : <PencilLine className="h-4 w-4" />}</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{d.guestName.trim() || "No guest yet"}</p>
                  <p className="truncate text-xs text-muted-foreground">{[d.guestEmail.trim() || (d.guestName.trim() ? "No email yet" : ""), WHERE[d.where] ?? "", d.questions.length ? plural(d.questions.length, "question") : "", d.note.trim() ? "a note" : ""].filter(Boolean).join(" · ") || "Just started"}</p>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2 pl-[3.75rem] sm:w-auto sm:pl-0">
                  <span className="basis-full text-sm text-muted-foreground sm:basis-auto sm:pr-1">{d.sending ? "Sending now" : `Draft, saved ${savedOn(d.updatedAt)}`}</span>
                  <Button className={SQ} type="button" variant="outline" size="sm" disabled={d.sending} onClick={() => openDraft(d)} data-testid={`invite-draft-open-${d.id}`}>Finish and send</Button>
                  <Button type="button" variant="ghost" size="sm" className="rounded-[6px] h-9 w-9 p-0" onClick={() => setAsk({ title: "Delete this draft?", body: "You can't get it back.", actions: [{ label: "Delete draft", tone: "danger", run: () => delDraft.mutate(d.id) }, { label: "Keep it", run: () => {} }] })} aria-label="Delete this draft"><Trash2 className="h-4 w-4" /></Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {filter === "drafts" && !draftRows.length && !drafts.isError && !drafts.isLoading && <p className="mt-6 text-sm text-muted-foreground [text-wrap:pretty]" data-testid="invite-no-drafts">No drafts. Press <b className="text-foreground">Save draft</b> on an invite to finish it later.</p>}
        {filter !== "drafts" && !all.length && !draftRows.length && !list.isError && !list.isLoading && <p className="mt-6 text-sm text-muted-foreground">No invitations yet. <button type="button" onClick={() => setSub("new")} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]">Invite a guest</button></p>}
        {filter !== "all" && filter !== "drafts" && all.length > 0 && !shown.length && <p className="mt-6 text-sm text-muted-foreground">None here right now.</p>}
        {filter !== "drafts" && rest.length > 0 && <ul className="mt-3 space-y-3">{rest.map(inviteRow)}</ul>}
      </div>
      )}

      {sub === "new" && <>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]" data-testid="guest-invite-new">
      <div className="min-w-0 space-y-3">
      <BookingLine setup={setup.data} />
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
        {/* Outside the form, so Save in here never sends the invitation. */}
        <div className="mb-4 flex flex-col gap-x-4 gap-y-2.5 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <TemplateMenu using={using} onUse={useTemplate} onRenamed={(t) => setUsing((u) => (u?.id === t.id ? { ...u, name: t.name } : u))} onDeleted={(id) => setUsing((u) => (u?.id === id ? null : u))} />
          {draft && <p className="flex shrink-0 flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground" data-testid="invite-draft-line"><span>{dirty ? "Draft, with changes not saved" : `Draft, saved ${savedOn(draft.at)}`}</span><button type="button" onClick={() => leaving(reset)} className="font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="invite-start-new">Start a new invite</button></p>}
        </div>
        <form data-testid="guest-invite-form" className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 [&>*]:min-w-0" onSubmit={(e) => { e.preventDefault(); const fix = typoFix(f.guestEmail); if (!where) { setNeedWhere(true); document.getElementById("gi-f-where")?.focus(); return; } if (fix && window.confirm(`Is ${f.guestEmail} right? It looks like it should end in .com (${fix}).\n\nOK sends it to ${f.guestEmail}. Cancel lets you fix it.`) === false) return; if (passed) { setLate(true); document.getElementById("gi-f-when")?.focus(); return; } if (byLink && !withBooking && !f.zoomLink.trim() && !linkLater) { setNeedLink(true); document.getElementById("gi-f-zoom")?.focus(); return; } send.mutate(); }}>
          {many && (
            <div className="flex flex-col gap-1.5 sm:col-span-2" data-testid="invite-show">
              <Label htmlFor="gi-f-show">For which show?</Label>
              <Select id="gi-f-show" wrap="w-full sm:max-w-sm" value={pickedShow ?? ""} onChange={(e) => setForShow(Number(e.target.value))} className={selCls} data-testid="invite-show-select">
                {shows.map((x) => <option key={x.id} value={x.id}>{x.title || "Untitled show"}</option>)}
              </Select>
            </div>
          )}
          <div className="space-y-1.5"><Label htmlFor="gi-f-name">Guest's name</Label><Input id="gi-f-name" value={f.guestName} onChange={set("guestName")} maxLength={80} required /></div>
          <div className="space-y-1.5"><Label htmlFor="gi-f-email">Guest's email</Label><Input id="gi-f-email" type="email" value={f.guestEmail} onChange={set("guestEmail")} required />{typoFix(f.guestEmail) && <p className="text-xs text-amber-800">Did you mean <button type="button" onClick={() => setF((x) => ({ ...x, guestEmail: typoFix(x.guestEmail) }))} className="font-semibold underline">{typoFix(f.guestEmail)}</button>?</p>}</div>
          {/* Where and When describe the session, so they sit together (UI/UX, 26 Nov). */}
          <div className="flex flex-col gap-1.5" data-testid="invite-where">
            <Label htmlFor="gi-f-where">Where will you record or go live?</Label>
            <Select id="gi-f-where" wrap="w-full" value={where} onChange={(e) => { setWhere(e.target.value as Where); setNeedLink(false); setNeedWhere(false); }} className={`${selCls} ${where ? "" : "text-muted-foreground"}`} aria-invalid={needWhere} data-testid="invite-where-select">
              <option value="" disabled>Pick your studio</option>
              <option className="text-foreground" value="studio">MilitaryVoices Studio</option>
              <option className="text-foreground" value="zoom">Zoom</option>
              <option className="text-foreground" value="streamyard">StreamYard</option>
              <option className="text-foreground" value="restream">Restream</option>
              <option className="text-foreground" value="obs">OBS or another encoder</option>
              {coming.length > 0 && <option className="text-foreground" value="booth">My Radio show</option>}
            </Select>
            {needWhere && <p className="text-xs font-medium text-red-700" role="alert" data-testid="invite-need-where">Pick where you'll record.</p>}
          </div>
          {where === "booth" && coming.length > 0 ? (
            <div className="flex flex-col gap-1.5" data-testid="invite-booth">
              <Label htmlFor="gi-f-booking">Which show?</Label>
              <Select id="gi-f-booking" wrap="w-full" value={pickedBooking ?? ""} onChange={(e) => setBookingId(Number(e.target.value))} className={selCls}>
                {coming.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </Select>
            </div>
          ) : withBooking ? null : (
            <div className="flex flex-col gap-1.5"><Label htmlFor="gi-f-when">When is the interview?</Label><Input id="gi-f-when" type="datetime-local" value={f.when} onChange={(e) => { set("when")(e); setLate(false); }} aria-invalid={late && passed} />{passed && <p className={`text-xs font-medium ${late ? "text-red-700 dark:text-red-400" : "text-amber-800 dark:text-amber-300"}`} role={late ? "alert" : undefined} data-testid="invite-when-passed">That time has passed. Pick a new one.</p>}{byLink && !f.when && <p className="text-xs text-amber-800" data-testid="invite-when-nudge">Add the day and time so your guest knows when to join.</p>}</div>
          )}
          {where !== "booth" && (
            <label htmlFor="gi-f-book" className={`flex items-start gap-3 rounded-xl border border-border p-3.5 sm:col-span-2 ${bookingOn ? "cursor-pointer" : ""}`} data-testid="invite-booking">
              <Checkbox id="gi-f-book" checked={withBooking} disabled={!bookingOn} onCheckedChange={(v) => setBookIt(v === true)} className="mt-0.5 shrink-0" data-testid="invite-booking-box" />
              <span className="min-w-0">
                <span className={`block text-sm font-semibold ${bookingOn ? "" : "text-muted-foreground"}`}>Let them pick a time from your booking page</span>
                {bookingOn ? <>
                  <span className="mt-0.5 block break-all text-sm font-medium">{(sender.data?.booking?.url ?? "").replace(/^https?:\/\/(www\.)?/, "")}</span>
                  <span className="mt-1 block text-xs text-muted-foreground [text-wrap:pretty]">{where === "studio" ? "They pick a time you're free, and you meet in your MilitaryVoices Studio. No day or time to set here." : "They pick a time you're free. No day or time to set here."}</span>
                </> : (
                  <span className="mt-1 block text-xs text-muted-foreground [text-wrap:pretty]">Turn on your <Link href={BOOKING_SETUP_HREF} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]">booking page</Link> first. Until then, set the day and time here.</span>
                )}
              </span>
            </label>
          )}
          <div className="space-y-1.5" data-testid="invite-linkedin"><Label htmlFor="gi-f-li">LinkedIn <span className="font-medium text-muted-foreground">(optional)</span></Label><Input id="gi-f-li" value={f.linkedin} onChange={set("linkedin")} placeholder="linkedin.com/in/their-name" inputMode="url" /></div>
          {where === "studio" && <p className="self-center text-xs text-muted-foreground [text-wrap:pretty] sm:pt-6" data-testid="invite-studio-note">Your guest gets the link to your studio. No account needed.</p>}
          {where === "booth" && coming.length > 0 && <p className="self-center text-xs text-muted-foreground [text-wrap:pretty] sm:pt-6">Your guest gets a private link into your Radio show, with the time filled in. They open it on the day, allow their camera and microphone, and they're in. No account needed.</p>}
          {byLink && (
            <div className="space-y-1.5">
              <Label htmlFor="gi-f-zoom">{where === "zoom" ? "Zoom link" : OUTSIDE[where as keyof typeof OUTSIDE].link}{withBooking && <span className="ml-1 font-medium text-muted-foreground">(optional)</span>}</Label>
              <Input id="gi-f-zoom" value={linkLater && !withBooking ? "" : f.zoomLink} onChange={(e) => { set("zoomLink")(e); setNeedLink(false); }} placeholder={linkLater && !withBooking ? "You'll send it yourself" : where === "zoom" ? "Paste the link from Zoom" : "Paste the link your guest opens"} disabled={linkLater && !withBooking} aria-invalid={needLink} data-testid="invite-zoom-link" />
              {withBooking ? <p className="text-xs text-muted-foreground" data-testid="invite-link-optional">Leave it empty and their booking confirmation gives them a link to join you.</p> : <>
              <label htmlFor="gi-f-later" className="flex items-center gap-2 pt-1 text-sm" data-testid="invite-link-later">
                <Checkbox id="gi-f-later" checked={linkLater} onCheckedChange={(v) => { setLinkLater(v === true); setNeedLink(false); }} />
                I'll send {where === "zoom" ? "the Zoom link" : "the link"} in a separate email
              </label>
              {needLink
                ? <p className="text-xs font-medium text-red-700" role="alert" data-testid="invite-need-link">{where === "zoom" ? "Paste your Zoom link" : "Paste the link your guest opens"}, or check the box if you'll send it yourself.</p>
                : <p className="text-xs text-muted-foreground">{linkLater ? "We'll tell your guest the link is coming from you." : where === "zoom" ? "Make the meeting in Zoom and paste its link here." : `Your guest joins you in ${OUTSIDE[where as keyof typeof OUTSIDE].name} with this link.`}</p>}
              </>}
            </div>
          )}
          {briefOn && (briefHere
            ? <BriefCard id={briefHere.id} onGone={() => setBrief(null)} onAddQuestion={(q) => { setQsOpen(true); setQuestions((qs) => [...qs.filter((x) => x.trim()), q].slice(0, 10)); }} />
            : canLookUp(f.guestName, f.guestEmail, f.linkedin) && <BriefAsk name={f.guestName} left={allowance.data?.left ?? null} busy={startBrief.isPending} error={briefErr} onLookUp={lookUp} />)}
          {isOutside(where) && (
            <div className="space-y-3 rounded-xl border border-border/70 p-4 sm:col-span-2 [&>*]:max-w-2xl" data-testid="invite-stream-in">
              <div>
                <p className="text-sm font-semibold">Send it to your Library too</p>
                <p className="mt-0.5 text-xs text-muted-foreground [text-wrap:pretty]">Add MilitaryVoices to {OUTSIDE[where].name} once, and every show you make there also records into your Library, ready for clips.</p>
              </div>
              <p className="text-sm [text-wrap:pretty]">{OUTSIDE[where].steps}</p>
              {streamIn.data?.key ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <CopyField label="Server URL" value={streamIn.data.key.url} />
                  <CopyField label="Stream key" value={streamIn.data.key.streamKey} secret />
                </div>
              ) : streamIn.data && !streamIn.data.configured ? (
                <p className="text-sm text-muted-foreground">Streaming in isn't switched on yet. Your invitation still goes out.</p>
              ) : (
                <Button type="button" variant="outline" size="sm" className={SQ} disabled={getKey.isPending || streamIn.isLoading} onClick={() => getKey.mutate()} data-testid="invite-get-key">{getKey.isPending ? "Setting up…" : "Get my stream key"}</Button>
              )}
              <p className="text-xs text-muted-foreground">Already added it? You're set: the same key works every time. {where === "streamyard" && "StreamYard lists Custom RTMP on its paid plans. "}<a href="/stream-in" target="_blank" rel="noreferrer" className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]">Your stream key page</a></p>
            </div>
          )}
          {(noteOpen || f.note) && <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="gi-f-note">A note to your guest (optional)</Label><Textarea id="gi-f-note" value={f.note} onChange={set("note")} rows={3} maxLength={1200} placeholder="What the interview is about, how long it runs, what to have ready." autoFocus={noteOpen && !f.note} /></div>}
          {(qsOpen || questions.length > 0) && (
          <div className="space-y-3 rounded-xl border border-border/70 p-4 sm:col-span-2" data-testid="guest-invite-questions">
            <Label>Your own questions for the guest (optional)</Label>
            <p className="text-xs text-muted-foreground">We already ask their name, bio, topics, links and photo. Add anything else you want to know before the interview. Their answers come to your email and to <b className="font-semibold text-foreground">Your invitations</b>.</p>
            {questions.map((q, i) => (
              <div key={i} className="flex items-center gap-2">
                <GrowBox value={q} onChange={(v) => setQuestions((qs) => qs.map((x, j) => (j === i ? v : x)))} maxLength={300} placeholder="For example: What's the story you've never told on a podcast?" aria-label={`Question ${i + 1}`} autoFocus={i === questions.length - 1 && !q} />
                <Button className={SQ} type="button" variant="ghost" size="sm" onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} aria-label={`Remove question ${i + 1}`}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {questions.length < 10 && <Button type="button" variant="outline" size="sm" className={SQ} onClick={() => setQuestions((qs) => [...qs, ""])} data-testid="guest-invite-add-question">+ Add a question</Button>}
              {asked.length > 0 && (using && JSON.stringify(asked) === JSON.stringify(using.questions)
                ? <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="invite-questions-in-template"><Check className="h-4 w-4 text-emerald-600" />In your template {using.name}</span>
                : <button type="button" onClick={() => setNaming(true)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="invite-questions-template"><FileText className="h-4 w-4" />Save these questions as a template</button>)}
            </div>
          </div>
          )}
          {(!(noteOpen || f.note) || !(qsOpen || questions.length > 0)) && (
            <div className="flex flex-wrap gap-x-5 gap-y-2 sm:col-span-2">
              {!(noteOpen || f.note) && <button type="button" onClick={() => setNoteOpen(true)} className="text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="invite-add-note">+ Add a note</button>}
              {!(qsOpen || questions.length > 0) && <button type="button" onClick={() => { setQsOpen(true); setQuestions([""]); }} className="text-sm font-semibold text-[#053877] hover:underline dark:text-[#8fb5e8]" data-testid="invite-add-questions">+ Add your own questions</button>}
            </div>
          )}
          {/* Where people watch the show (25 Nov: "Yes, build it", the watch page for everyone): a studio or stream-in show plays there. */}
          {(where === "studio" || isOutside(where)) && <div className="sm:col-span-2"><WatchLinkCard note="send it to your guest so they can share it" testId="invite-watch" /></div>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-3 border-t border-border pt-4 sm:col-span-2">
            <Button type="submit" disabled={send.isPending || saveDraft.isPending || !f.guestName.trim() || !f.guestEmail.trim()} className="rounded-[6px] h-11 shrink-0 bg-[#F0A71F] px-6 text-[15px] font-bold text-[#1d1300] hover:bg-[#e09612]" data-testid="guest-invite-submit">{send.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Send invite</Button>
            <Button type="button" variant="outline" className="rounded-[6px] h-11 shrink-0 px-5 text-[15px] font-semibold" disabled={!typed || saveDraft.isPending || send.isPending || (!!draft && !dirty)} onClick={() => saveDraft.mutate({ snap: formNow })} data-testid="invite-save-draft">{saveDraft.isPending && !saveDraft.variables?.quiet ? "Saving…" : "Save draft"}</Button>
            <button type="button" onClick={() => setNaming(true)} disabled={!(where || f.note.trim() || asked.length)} className="inline-flex h-11 items-center gap-1.5 text-sm font-semibold sm:px-1 text-[#053877] hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline dark:text-[#8fb5e8]" data-testid="invite-save-template"><FileText className="h-4 w-4" />Save as template</button>
            {autoErr ? (
              <p className="flex basis-full items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300 [text-wrap:pretty]" data-testid="invite-saved-at"><CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" />{autoErr} Until then, what you typed stays in this browser.</p>
            ) : draft && (
              <p className="inline-flex basis-full items-center gap-1.5 text-xs text-muted-foreground sm:ml-auto sm:basis-auto" data-testid="invite-saved-at">{saveDraft.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />Saving…</> : <><Check className="h-3.5 w-3.5 text-emerald-600" />Saved {savedAt(draft.at)}</>}</p>
            )}
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1 text-xs text-muted-foreground" data-testid="invite-sender">
              {editSlug === null ? (
                <p className="[text-wrap:pretty]">From <b className="text-foreground">{sender.data?.address ?? "…"}</b>. Replies come to you. {!sender.data?.fromShow && <button type="button" onClick={() => setEditSlug(sender.data?.slug ?? "")} className="font-semibold text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]" data-testid="invite-sender-edit">Change</button>}</p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span>From</span>
                  <Input value={editSlug} onChange={(e) => setEditSlug(e.target.value.toLowerCase())} className="h-8 w-48" maxLength={30} data-testid="invite-sender-input" />
                  <span>@militaryvoices.ai</span>
                  <Button type="button" size="sm" className="rounded-[6px] h-8" disabled={saveSlug.isPending || editSlug.trim().length < 3} onClick={() => saveSlug.mutate()}>Save</Button>
                  <Button type="button" size="sm" variant="ghost" className="rounded-[6px] h-8" onClick={() => setEditSlug(null)}>Cancel</Button>
                </div>
              )}
            </div>
            <button type="button" onClick={() => setPreview((v) => !v)} className="inline-flex shrink-0 items-center gap-1.5 self-start text-sm font-semibold xl:hidden text-[#053877] hover:underline sm:self-auto dark:text-[#8fb5e8]" aria-expanded={preview} data-testid="invite-preview-toggle"><Eye className="h-4 w-4" />{preview ? "Hide the email" : "Preview the email"}</button>
          </div>
        </form>
      </div>
      {preview && <div className="xl:hidden">{emailPreview}</div>}
      </div>
      <div className="hidden xl:sticky xl:top-6 xl:block xl:self-start">{emailPreview}</div>
      </div>
      </>}
      <AskDialog ask={ask} onClose={() => setAsk(null)} />
      <SaveTemplateDialog open={naming} onClose={() => setNaming(false)} fields={fields} using={using} onSaved={(t) => setUsing({ id: t.id, name: t.name, note: f.note, questions: asked })} />
    </div>
  );
}

/**
 * The email the guest gets, drawn from what's in the form (Andrew, 26 Nov: "Show them what it will look like").
 * The words are sendInterviewInvite's in server/email.ts: change them there and here together.
 */
function InvitePreview({ who, show, studioLink, guestName, when, where, link, linkLater, note, bookingUrl = "" }: { who: string; show: string; studioLink: string; guestName: string; when: string; where: Where | ""; link: string; linkLater: boolean; note: string; bookingUrl?: string }) {
  const first = guestName.trim().split(/\s+/)[0] || "there";
  const whenText = whenLabel(when);
  const other = isOutside(where) ? otherLinkCopy(where, who) : null;
  const url = (u: string) => <span className="break-all text-[#053877] underline underline-offset-2 dark:text-[#8fb5e8]">{u}</span>;
  return (
    // A framed message (A, Andrew 18 Dec): who it's from and the subject, then the email's own body.
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm" data-testid="invite-preview">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <p className="text-[13px] font-semibold">The email they get</p>
        <span className="text-xs text-muted-foreground">Updates as you type</span>
      </div>
      <div className="px-4 py-3 text-[13px] leading-relaxed">
      <p className="text-xs text-muted-foreground"><b className="text-foreground">{who} via MilitaryVoices</b></p>
      <p className="text-xs text-muted-foreground [text-wrap:pretty]">{who} invites you to be a guest on {show || "their podcast"}</p>
      <div className="mt-3 rounded-xl bg-[#f6f8fb] p-4 dark:bg-white/5">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#B9770E]">You're invited</p>
      <p className="mt-0.5 text-[15px] font-bold [text-wrap:balance]">Hi {first}, you're invited to {show || "the podcast"}</p>
      <p className="mt-1.5">{who} would like you as a guest.</p>
      {/* With the booking page, Pick a time leads: the join link below is for the time they pick. */}
      {bookingUrl && <div data-testid="invite-preview-pick">
        <p className="mt-1">Pick a time that suits you on {who}'s calendar.</p>
        <span className="mt-2 inline-block rounded-full bg-[#F0A71F] px-4 py-1.5 text-xs font-semibold text-[#1a1200]">Pick a time</span>
        {/* Each guest's own link: the email sends /<handle>/book?invite=<their token> (Engineering, fcaa249e). */}
        <p className="mt-1 text-xs">{url(`${bookingUrl}?invite=…`)}</p>
        {/* One call to action (Andrew, 29 Nov: "if we do two calls to action in the email, they'll probably forget to do the
            questions"). The email's own words, in grey under the link (Engineering, fcaa249e). */}
        <p className="mt-1 mb-2 text-xs text-muted-foreground [text-wrap:pretty]">After you book, there are a few quick questions and a photo for your name card. It takes about five minutes.</p>
      </div>}
      {whenText && <p className="mt-1"><b>When:</b> {whenText}</p>}
      {where === "studio" && <>
        <p className="mt-1"><b>Your link to join:</b> {studioLink ? url(studioLink) : "your studio link"}</p>
        <p className="mt-1 text-foreground/80">Open it {bookingUrl && !whenText ? "at the time you pick" : "at the time"}, allow your camera and microphone, and you're in the studio with {who}. No account needed.</p>
      </>}
      {where === "booth" && <>
        <p className="mt-1"><b>Your link to join:</b> a private link into your Radio show</p>
        <p className="mt-1 text-foreground/80">Open it on the day, allow your camera and microphone, and you're on the Radio with {who}. No account needed. It's live on MilitaryVoices Radio.</p>
      </>}
      {where === "zoom" && (link ? <p className="mt-1"><b>Zoom:</b> {url(link)}</p> : linkLater ? <p className="mt-1"><b>Zoom:</b> {who} will send you the Zoom link in a separate email.</p> : null)}
      {other && (link ? <>
        <p className="mt-1"><b>{other.label}:</b> {url(link)}</p>
        {other.help && <p className="mt-1 text-foreground/80">{other.help}</p>}
      </> : linkLater ? <p className="mt-1"><b>{other.label}:</b> {other.later}</p> : null)}
      {note.trim() && <p className="mt-2.5 whitespace-pre-line">{note}</p>}
      {bookingUrl ? null : <>
        <p className="mt-2.5">To get ready, please answer a few quick questions and add the photo you'd like shown with your name. It takes about five minutes.</p>
        <span className="mt-2.5 inline-block rounded-full bg-[#053877] px-3.5 py-1.5 text-xs font-semibold text-white">Answer a few questions</span>
      </>}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">Sent for {who} through MilitaryVoices.io. Reply to this email to reach them.</p>
      </div>
    </div>
  );
}
