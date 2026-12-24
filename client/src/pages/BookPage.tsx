import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clock, Globe, Video } from "lucide-react";
import { BOOKING_TITLE, type GuestBooking, type OpenSlots } from "@shared/booking";
import { partsInZone } from "@shared/studioSchedule";
import { detectLocalTimeZone } from "@/lib/schedule";
import { GuestAnswers, useGuestInvite } from "@/pages/GuestInvite";
import { CalIcon, HostFace, SelectBox, dateLabel, dayIn, field, link, navyBtn, quietBtn, timeIn, zoneName, zoneOptions } from "@/components/booking/bookingUi";

/**
 * A creator's booking page, militaryvoices.io/<handle>/book (Andrew approved the mockup, 29 Nov: "they all look good,
 * A everywhere"): who you're meeting on the left, the month and that day's times on the right, then name and email.
 * /<handle>/book/b/<token> is the guest's own booking: the confirmation, and where they move or cancel it.
 * ?invite=<token> (29 Nov): the guest came from the host's invitation, which has one call to action, Pick a time (Andrew: "if
 * we do two calls to action in the email, they'll probably forget to do the questions"). Their name is filled in, the booking
 * is tied to the invitation, and once it's booked the same page asks the invitation's questions and photo, then All set.
 */
const inviteParam = () => new URLSearchParams(window.location.search).get("invite") || null;

type Err = Error & { status?: number; body?: { message?: string; field?: string } };
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.message || "Something went wrong. Try again."), { status: r.status, body: j }) as Err;
  return j as T;
}
const shortZone = (tz: string) => zoneName(tz).match(/\(([^)]+)\)$/)?.[1] ?? "";
const monthOf = (date: string) => date.slice(0, 7);
const addMonths = (m: string, n: number) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };

function Shell({ children }: { children: ReactNode }) {
  // The extra room at the foot keeps the last line clear of the floating Ask Alex button.
  return (
    <div className="min-h-screen bg-[#f5f6f8] px-4 pb-24 pt-6 text-foreground dark:bg-background sm:px-8 sm:pt-12 lg:pb-12">
      {children}
      <p className="mt-8 text-center text-[12.5px] text-muted-foreground">Booking by <a href="/" className="font-semibold hover:underline">MilitaryVoices.io</a></p>
    </div>
  );
}
function Plain({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[560px] rounded-2xl border border-border bg-card p-6">
      <h1 className="text-xl font-bold tracking-tight text-[#000741] [text-wrap:balance] dark:text-white">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      {children}
    </div>
  );
}

/** Who you're meeting, how long, where, and the zone the times are in (with Change). */
function Host({ d, tz, setTz }: { d: OpenSlots; tz: string; setTz: (tz: string) => void }) {
  const [changing, setChanging] = useState(false);
  return (
    <div>
      <HostFace photo={d.photo} name={d.name} />
      <div className="mt-3">
        <p className="text-sm text-muted-foreground">{d.name}{d.show && d.show !== d.name ? <span className="block">{d.show}</span> : null}</p>
        <h1 className="text-xl font-bold tracking-tight text-[#000741] [text-wrap:balance] break-words dark:text-white">{d.title || BOOKING_TITLE}</h1>
      </div>
      <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
        <li className="flex items-center gap-2"><Clock className="h-4 w-4 shrink-0" />{d.length} minutes</li>
        <li className="flex items-start gap-2"><Video className="mt-0.5 h-4 w-4 shrink-0" />Virtual</li>
        <li className="flex flex-wrap items-center gap-x-2 gap-y-1.5"><Globe className="h-4 w-4 shrink-0" />{changing
          ? <SelectBox label="Your time zone" value={tz} set={(v) => { setTz(v); setChanging(false); }} options={zoneOptions(tz)} w="w-56 max-w-full" testid="book-tz" />
          : <>{zoneName(tz)} <button type="button" onClick={() => setChanging(true)} className={`text-[13px] ${link}`} data-testid="book-tz-change">Change</button></>}</li>
      </ul>
    </div>
  );
}

const WD = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
function Month({ month, open, day, setDay, prev, next }: { month: string; open: Set<string>; day: string; setDay: (d: string) => void; prev?: () => void; next?: () => void }) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  return (
    <div data-testid="book-month">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[15px] font-semibold">{new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" })}</p>
        <div className="flex gap-1">
          <button type="button" onClick={prev} disabled={!prev} className="rounded-md p-1.5 text-foreground hover:bg-black/5 disabled:text-muted-foreground/40 disabled:hover:bg-transparent dark:hover:bg-white/10" aria-label="Last month" data-testid="book-prev"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" onClick={next} disabled={!next} className="rounded-md p-1.5 text-foreground hover:bg-black/5 disabled:text-muted-foreground/40 disabled:hover:bg-transparent dark:hover:bg-white/10" aria-label="Next month" data-testid="book-next"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WD.map((w) => <span key={w} className="py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{w}</span>)}
        {cells.map((d, i) => d === null ? <span key={i} /> : (
          <button key={d} type="button" disabled={!open.has(d)} onClick={() => setDay(d)} aria-pressed={d === day} aria-label={dateLabel(d)}
            className={`mx-auto flex h-10 w-10 items-center justify-center rounded-full text-sm tabular-nums ${d === day ? "bg-[#053877] font-bold text-white dark:bg-[#8ab4f8] dark:text-[#000741]" : open.has(d) ? "font-bold text-[#053877] hover:bg-[#053877]/[0.06] dark:text-[#8ab4f8] dark:hover:bg-white/10" : "text-muted-foreground/50"}`}
            data-testid={`book-day-${d}`}>{Number(d.slice(8))}</button>
        ))}
      </div>
    </div>
  );
}

/** The month, that day's times and Next. Used to book, and to move a booking (`except` leaves its own time open). */
function Picker({ handle, tz, setTz, except, invite, onPicked, header }: { handle: string; tz: string; setTz: (tz: string) => void; except?: string; invite?: string | null; onPicked: (slot: string, d: OpenSlots) => void; header?: ReactNode }) {
  // ?day=YYYY-MM-DD from a SmartLink day tile opens on that day.
  const want = useMemo(() => { const v = new URLSearchParams(window.location.search).get("day") ?? ""; return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""; }, []);
  const [month, setMonth] = useState(want ? monthOf(want) : "");
  const [day, setDay] = useState(want);
  const [slot, setSlot] = useState("");
  const qs = new URLSearchParams({ tz, ...(month ? { month } : {}), ...(except ? { except } : {}), ...(invite ? { invite } : {}) }).toString();
  const { data: d, error } = useQuery<OpenSlots, Err>({ queryKey: [`/api/book/${handle}?${qs}`], queryFn: () => call<OpenSlots>("GET", `/api/book/${encodeURIComponent(handle)}?${qs}`), retry: false, placeholderData: (p) => p });
  // Open on the first month with a time, and on its first open day.
  useEffect(() => {
    if (!d) return;
    if (!month) { setMonth(d.firstOpen && monthOf(d.firstOpen) !== d.month ? monthOf(d.firstOpen) : d.month); return; }
    if (d.month !== month) return; // still the last month's times while this one loads
    if (!day || !d.days.some((x) => x.date === day)) { setDay(d.days[0]?.date ?? ""); setSlot(""); }
  }, [d, month, day]);

  // The tab reads the page's own title, when the host has written one (not while a guest is moving their booking).
  const own = !except && d?.title && d.title !== BOOKING_TITLE ? d.title : "";
  useEffect(() => { if (own) document.title = `${own} · MilitaryVoices.io`; }, [own]);

  if (error) return <Plain title={error.status === 404 ? "This booking page isn't on" : "We couldn't load the times"} body={error.status === 404 ? "The host hasn't turned it on yet, or the link is wrong." : error.message} />;
  if (!d) return <div className="mx-auto w-full max-w-[1000px] rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Finding open times…</div>;

  const open = new Set(d.days.map((x) => x.date));
  const today = partsInZone(new Date(), tz).date;
  const shown = month || d.month;
  const slots = d.days.find((x) => x.date === day)?.slots ?? [];
  const canPrev = shown > monthOf(today);
  const canNext = !d.bookedOut && shown < addMonths(monthOf(today), 3);
  return (
    <div className="mx-auto grid w-full max-w-[1000px] overflow-hidden rounded-2xl border border-border bg-card md:grid-cols-[17rem_minmax(0,1fr)]" data-testid="book-page">
      <div className="border-b border-border p-6 md:border-b-0 md:border-r"><Host d={d} tz={tz} setTz={(v) => { setTz(v); setDay(""); setSlot(""); }} /></div>
      <div className="p-6">
        {header}
        {d.invite?.booked ? (
          <div data-testid="book-already"><p className="text-[15px] font-semibold">You already have a time booked</p><p className="mt-1 text-sm text-muted-foreground [text-wrap:pretty]">To change it, use the link in your confirmation email.</p></div>
        ) : d.bookedOut ? (
          <div data-testid="book-out"><p className="text-[15px] font-semibold">No open times right now</p><p className="mt-1 text-sm text-muted-foreground">Every time is taken for now. Check back soon, or reach the host on their Social Bio Link.</p><a href={`/${d.handle}`} className={`mt-3 inline-block text-sm ${link}`}>Go to their Social Bio Link</a></div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_12rem]">
            <Month month={shown} open={open} day={day} setDay={(x) => { setDay(x); setSlot(""); }}
              prev={canPrev ? () => { setMonth(addMonths(shown, -1)); setDay(""); } : undefined}
              next={canNext ? () => { setMonth(addMonths(shown, 1)); setDay(""); } : undefined} />
            <div>
              {day ? (
                <>
                  <p className="mb-2 text-[15px] font-semibold">{dateLabel(day, { weekday: "short", month: "short", day: "numeric" })}</p>
                  <div className="grid grid-cols-2 gap-2 lg:max-h-[24.5rem] lg:grid-cols-1 lg:overflow-y-auto lg:pr-1" data-testid="book-times">
                    {slots.map((t) => (
                      <button key={t} type="button" onClick={() => setSlot(t)} aria-pressed={t === slot}
                        className={`h-10 rounded-lg border text-sm font-semibold tabular-nums ${t === slot ? "border-[#053877] bg-[#053877] text-white" : "border-[#d0d5dd] text-[#053877] hover:border-[#053877] dark:border-white/20 dark:text-[#8ab4f8]"}`}>{timeIn(t, tz)}</button>
                    ))}
                  </div>
                  {slot && <button type="button" onClick={() => onPicked(slot, d)} className={`${navyBtn} mt-3 w-full`} data-testid="book-next-step">Next</button>}
                </>
              ) : <p className="text-sm text-muted-foreground">No open times this month. Try the next one.</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Name, email and a line for the host; Book it. */
function Form({ d, slot, tz, back, onBooked, invite = null, guestName = "" }: { d: OpenSlots; slot: string; tz: string; back: (msg?: string) => void; onBooked: (b: GuestBooking) => void; invite?: string | null; guestName?: string }) {
  const [name, setName] = useState(guestName);
  useEffect(() => { if (guestName) setName((n) => n || guestName); }, [guestName]);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<{ field?: string; message: string } | null>(null);
  const end = new Date(Date.parse(slot) + d.length * 60_000).toISOString();
  const submit = async () => {
    setBusy(true); setBad(null);
    try {
      const r = await call<{ booking: GuestBooking }>("POST", `/api/book/${encodeURIComponent(d.handle)}`, { start: slot, name: name.trim(), email: email.trim(), note: note.trim(), tz, ...(invite ? { invite } : {}) });
      onBooked(r.booking);
    } catch (e) {
      const err = e as Err;
      if (err.status === 409) return back(err.message);
      setBad({ field: err.body?.field, message: err.message });
    } finally { setBusy(false); }
  };
  const fieldErr = (f: string) => bad?.field === f && <span className="mt-1 block text-[13px] font-normal text-[#b42318] dark:text-[#fda29b]" role="alert">{bad.message}</span>;
  return (
    <div className="mx-auto grid w-full max-w-[1000px] overflow-hidden rounded-2xl border border-border bg-card md:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="border-b border-border p-6 md:border-b-0 md:border-r"><Host d={d} tz={tz} setTz={() => undefined} /></div>
      <form className="max-w-md space-y-3 p-6" onSubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="book-form">
        <button type="button" onClick={() => back()} className="flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Pick another time</button>
        <p className="text-[15px] font-semibold">{dayIn(slot, tz)}, {timeIn(slot, tz)}–{timeIn(end, tz)} <span className="font-normal text-muted-foreground">{shortZone(tz)}</span></p>
        <label className="block text-sm font-semibold">Your name<input className={`${field} mt-1.5`} placeholder="Guest's name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} data-testid="book-name" />{fieldErr("name")}</label>
        <label className="block text-sm font-semibold">Your email<input className={`${field} mt-1.5`} type="email" placeholder="Guest's email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} data-testid="book-email" />{fieldErr("email")}</label>
        <label className="block text-sm font-semibold">What would you like to talk about? <span className="font-normal text-muted-foreground">Optional</span>
          <textarea className={`${field} mt-1.5 h-20 py-2`} placeholder="A line or two for the host" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} data-testid="book-note" /></label>
        {bad && !bad.field && <p className="text-[13px] text-[#b42318] dark:text-[#fda29b]" role="alert">{bad.message}</p>}
        <button type="submit" disabled={busy || !name.trim() || !email.trim()} className={`${navyBtn} w-full`} data-testid="book-submit">{busy ? "Booking…" : "Book it"}</button>
        <p className="text-[12.5px] text-muted-foreground">You'll both get an email invite for your calendar, with the Studio link.</p>
      </form>
    </div>
  );
}

/** /<handle>/book */
export default function BookPage({ handle }: { handle: string }) {
  const [, navigate] = useLocation();
  const [tz, setTz] = useState(() => detectLocalTimeZone());
  const [pick, setPick] = useState<{ slot: string; d: OpenSlots } | null>(null);
  const [taken, setTaken] = useState("");
  const qc = useQueryClient();
  // The server says whether the token is this host's invite (d.invite); anyone else's books as a plain booking.
  const invite = useMemo(inviteParam, []);
  useEffect(() => { document.title = "Book a time · MilitaryVoices.io"; }, []);
  return (
    <Shell>
      {pick ? (
        <Form d={pick.d} slot={pick.slot} tz={tz} back={(msg) => { setPick(null); if (msg) { setTaken(msg); void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`/api/book/${handle}`) }); } }}
          invite={pick.d.invite ? invite : null} guestName={pick.d.invite?.guestName ?? ""}
          onBooked={(b) => { qc.setQueryData([`/api/booking/${b.token}`], b); navigate(new URL(b.manageUrl, window.location.origin).pathname); }} />
      ) : (
        <Picker handle={handle} tz={tz} setTz={setTz} invite={invite} onPicked={(slot, d) => { setTaken(""); setPick({ slot, d }); }}
          header={taken ? <p className="mb-4 rounded-lg border border-[#b42318]/40 px-3 py-2 text-sm text-[#b42318] dark:text-[#fda29b]" role="alert" data-testid="book-taken">{taken}</p> : null} />
      )}
    </Shell>
  );
}

/** /<handle>/book/b/<token>: the confirmation, and where the guest moves or cancels it. */
export function BookingManage({ handle, token }: { handle: string; token: string }) {
  const qc = useQueryClient();
  const key = [`/api/booking/${token}`];
  const { data: b, error } = useQuery<GuestBooking, Err>({ queryKey: key, queryFn: () => call<GuestBooking>("GET", `/api/booking/${encodeURIComponent(token)}`), retry: false });
  const [mode, setMode] = useState<"view" | "move" | "cancel">("view");
  const [tz, setTz] = useState(() => detectLocalTimeZone());
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fresh = useMemo(() => new URLSearchParams(window.location.search).get("moved") === "1", []);
  // Booked from the host's invitation: its questions and photo come here, straight after booking, then All set.
  const q = b?.questions && !b.questions.done ? b.questions : null;
  const inv = useGuestInvite(q?.token ?? null);
  const [answered, setAnswered] = useState(false);
  useEffect(() => { document.title = "Your booking · MilitaryVoices.io"; }, []);

  if (error) return <Shell><Plain title="We couldn't find that booking" body="The link may be wrong. Check the email we sent you." ><a href={`/${handle}/book`} className={`mt-4 inline-block text-sm ${link}`}>Book a new time</a></Plain></Shell>;
  if (!b || (q && inv.isLoading)) return <Shell><div className="mx-auto w-full max-w-[560px] rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading your booking…</div></Shell>;

  const move = async (slot: string) => {
    setBusy(true); setMsg("");
    try { const v = await call<GuestBooking>("POST", `/api/booking/${encodeURIComponent(token)}/reschedule`, { start: slot, tz }); qc.setQueryData(key, v); setMode("view"); setMsg("Moved. We emailed you and the host the new time."); }
    catch (e) { setMsg((e as Err).message); void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`/api/book/${b.handle}`) }); }
    finally { setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true); setMsg("");
    try { const v = await call<GuestBooking>("POST", `/api/booking/${encodeURIComponent(token)}/cancel`, {}); qc.setQueryData(key, v); setMode("view"); }
    catch (e) { setMsg((e as Err).message); }
    finally { setBusy(false); }
  };

  if (mode === "move") return (
    <Shell>
      <Picker handle={b.handle} tz={tz} setTz={setTz} except={token} onPicked={(slot) => void move(slot)}
        header={<div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1"><button type="button" onClick={() => { setMode("view"); setMsg(""); }} className="flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Keep {timeIn(b.start, tz)} on {dayIn(b.start, tz)}</button>{busy && <span className="text-sm text-muted-foreground">Moving…</span>}{msg && <span className="text-sm text-[#b42318] dark:text-[#fda29b]" role="alert">{msg}</span>}</div>} />
    </Shell>
  );

  const cancelled = b.status === "cancelled";
  const past = Date.parse(b.end) < Date.now();
  if (q && inv.data && !inv.data.answered && !answered && !cancelled && !past) return (
    <Shell>
      <div className="mx-auto w-full max-w-[560px] space-y-4" data-testid="book-questions-step">
        <div className="rounded-2xl border border-border bg-card p-6">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#067647] text-white"><Check className="h-5 w-5" strokeWidth={3} /></span>
          <h1 className="mt-3 text-xl font-bold tracking-tight text-[#000741] [text-wrap:balance] dark:text-white">You're booked for {dayIn(b.start, tz)}, {timeIn(b.start, tz)} {shortZone(tz)}</h1>
          <p className="mt-1 text-sm text-muted-foreground [text-wrap:pretty]">One last step: a few quick questions and the photo you'd like shown with your name (about five minutes).</p>
        </div>
        <GuestAnswers token={q.token} invite={inv.data} intro={false} onDone={() => { setAnswered(true); window.scrollTo({ top: 0 }); }} className="rounded-2xl border border-border bg-white p-6" />
      </div>
    </Shell>
  );
  return (
    <Shell>
      <div className="mx-auto w-full max-w-[560px] rounded-2xl border border-border bg-card p-6" data-testid="book-confirm">
        {cancelled ? (
          <>
            <h1 className="text-xl font-bold tracking-tight text-[#000741] [text-wrap:balance] dark:text-white">This meeting is canceled</h1>
            <p className="mt-1 text-sm text-muted-foreground">{dayIn(b.start, tz)}, {timeIn(b.start, tz)} with {b.hostName}. We let you both know.</p>
            <Link href={`/${b.handle}/book`} className={`${navyBtn} mt-5`}>Book a new time</Link>
          </>
        ) : (
          <>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#067647] text-white"><Check className="h-5 w-5" strokeWidth={3} /></span>
            <h1 className="mt-3 text-xl font-bold tracking-tight text-[#000741] [text-wrap:balance] dark:text-white" data-testid={answered ? "book-all-set" : undefined}>{answered ? "All set" : `You're booked with ${b.hostName}`}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{msg || (answered ? `${b.hostName} has your answers and your photo. We emailed the invite to you and to the host.` : fresh ? "Moved. We emailed you and the host the new time." : "We emailed the invite to you and to the host.")}</p>
            <dl className="mt-5 space-y-2.5 border-t border-border pt-5 text-sm">
              <div className="flex gap-3"><dt className="w-20 shrink-0 text-muted-foreground">When</dt><dd className="font-semibold">{dayIn(b.start, tz)}, {timeIn(b.start, tz)}–{timeIn(b.end, tz)} {shortZone(tz)}</dd></div>
              <div className="flex gap-3"><dt className="w-20 shrink-0 text-muted-foreground">Where</dt><dd className="min-w-0 break-words"><span className="font-semibold">Virtual</span><br /><a href={b.meetUrl} className="break-all text-[#053877] hover:underline dark:text-[#8ab4f8]">{b.meetUrl.replace(/^https?:\/\//, "")}</a><br /><span className="text-muted-foreground">Opens in your browser. Nothing to install.</span></dd></div>
              <div className="flex gap-3"><dt className="w-20 shrink-0 text-muted-foreground">Reminders</dt><dd>A day before and an hour before, by email.</dd></div>
            </dl>
            <p className="mt-5 text-sm font-semibold">Add it to your calendar</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={b.calendar.google} target="_blank" rel="noreferrer" className={quietBtn}><CalIcon kind="google" className="h-4 w-4" />Google</a>
              <a href={b.calendar.outlook} target="_blank" rel="noreferrer" className={quietBtn}><CalIcon kind="outlook" className="h-4 w-4" />Outlook</a>
              <a href={b.calendar.ics} className={quietBtn}><CalIcon kind="apple" className="h-4 w-4" />Apple</a>
            </div>
            {!past && (mode === "cancel" ? (
              <div className="mt-5 border-t border-border pt-4" data-testid="book-cancel-ask">
                <p className="text-sm font-semibold">Cancel this meeting?</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">We'll email you and the host.</p>
                <div className="mt-3 flex items-center gap-2">
                  <button type="button" onClick={() => void cancel()} disabled={busy} className="inline-flex h-10 items-center rounded-lg bg-[#b42318] px-4 text-sm font-bold text-white" data-testid="book-cancel-yes">{busy ? "Canceling…" : "Cancel it"}</button>
                  <button type="button" onClick={() => setMode("view")} className="h-10 px-2 text-sm font-semibold text-muted-foreground">Keep it</button>
                </div>
              </div>
            ) : (
              <p className="mt-5 border-t border-border pt-4 text-[13px] text-muted-foreground">Need to change it? <button type="button" onClick={() => { setMsg(""); setMode("move"); }} className={link} data-testid="book-move">Pick another time</button> or <button type="button" onClick={() => setMode("cancel")} className={link} data-testid="book-cancel">cancel</button>. The links are in your email too.</p>
            ))}
          </>
        )}
      </div>
    </Shell>
  );
}
