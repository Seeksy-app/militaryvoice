import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Turnstile, useTurnstileSiteKey } from "@/components/Turnstile";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, apiUpload } from "@/lib/queryClient";
import { Bot, Check, CircleAlert, Clapperboard, Clock, Loader2, Mic, Share2 } from "lucide-react";
import { CalendarButtons, EditTopic } from "@/components/DxTimes";
import { DxShare } from "@/components/DxShare";
import { useTheme } from "@/lib/theme";
import { isRadioTest } from "@shared/radio";

// MilitaryVoices Radio: a live channel, weekdays 7 am to
// 10 pm Eastern. Pick a time, choose 30 or 60 minutes, book it here (an
// emailed code signs them in, so it lands in their account), then add it to
// their calendar. Server: server/digitalExperience.ts.

type Slot = { index: number; startAtUtc: string; past: boolean; taken: { id: number; show: string; host: string; photo: string; first: boolean; span: number } | null };
type Day = { eventId: number; name: string; startAtUtc: string; slotMinutes: number; onAirMinutes: number; bufferMinutes: number; closed: boolean; slots: Slot[] };
type Cal = { google: string; outlook: string; ics: string };
type Vod = { format: "live" | "recorded"; state: "none" | "checking" | "ready" | "refused"; fileName: string; durationSec: number; maxSec: number; reason: string; changesCloseAtUtc: string };
type Booking = { id: number; eventId: number; day: string; slotIndex: number; span: number; show: string; host: string; photo: string; about?: string; startAtUtc: string; endAtUtc: string; calendar: Cal; vod?: Vod | null };
type Mine = { email: string; profile: { hostName: string; phone: string; photoUrl: string; podcastName: string; link: string } | null; bookings: Booking[] };

const ET = "America/New_York";
const time = (iso: string, tz = ET) => new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "long", month: "short", day: "numeric" });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: ET, weekday: "short", month: "short", day: "numeric" });
const plus = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
const localZone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ET; } })();
const sameClock = (iso: string) => time(iso) === time(iso, localZone);
/** The hour in Eastern, 0–23. */
const etHour = (iso: string) => Number(new Date(iso).toLocaleString("en-US", { timeZone: ET, hour: "numeric", hourCycle: "h23" })) % 24;
/**
 * The day in three parts that read top to bottom (Andrew, 10 Dec: the rows of five read as columns, so he thought only six
 * times were offered).
 */
const PARTS = [{ name: "Morning", from: 0, to: 12 }, { name: "Afternoon", from: 12, to: 17 }, { name: "Evening", from: 17, to: 24 }] as const;

function BookDialog({ day, slot, onClose, onBooked }: { day: Day; slot: Slot; onClose: () => void; onBooked: () => void }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const siteKey = useTurnstileSiteKey();
  const next = day.slots[slot.index + 1];
  const hourOk = !!next && !next.taken && !next.past;
  const [span, setSpan] = useState<1 | 2>(1);
  // Live from the browser, or a recorded episode they upload in their booth after booking (Andrew, 1 Dec: "let them upload their media if they are doing VOD").
  const [format, setFormat] = useState<"live" | "recorded">("live");
  const session = useQuery<{ email: string } | null>({ queryKey: ["dx-session"], queryFn: async () => { const r = await fetch("/api/host/session", { credentials: "include" }); return r.ok ? r.json() : null; } });
  const mine = useQuery<Mine>({ queryKey: ["/api/dx/mine"], enabled: !!session.data, queryFn: async () => (await apiRequest("GET", "/api/dx/mine")).json() });
  const [step, setStep] = useState<"email" | "code" | "details" | "done">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [human, setHuman] = useState<string | null>(null);
  const [humanReset, setHumanReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ hostName: "", showName: "", link: "", phone: "", about: "" });
  const [photo, setPhoto] = useState<File | null>(null);
  const [done, setDone] = useState<{ id: number; show: string; host: string; photo: string; startAtUtc: string; endAtUtc: string; calendar: Cal; vod?: { format: string } } | null>(null);
  useEffect(() => { if (session.data && step !== "done") setStep("details"); }, [session.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const p = mine.data?.profile;
    if (p) setF((x) => ({ hostName: x.hostName || p.hostName, showName: x.showName || p.podcastName, link: x.link || p.link, phone: x.phone || p.phone, about: x.about }));
  }, [mine.data]);
  const hasPhoto = !!mine.data?.profile?.photoUrl;
  // The Book button always works. Pressed with a field still empty, it points at that field with a plain line
  // instead of sitting greyed out with no reason (Andrew, 1 Dec: "What am I not adding to enage the CTA").
  const [tried, setTried] = useState(false);
  const gaps = [["dx-name", !f.hostName.trim(), "Add your name"], ["dx-show", !f.showName.trim(), "Add your show or segment name"], ["dx-about", !f.about.trim(), "Add your show description"], ["dx-photo", !hasPhoto && !photo, "Add your photo"]] as const;
  const gap = gaps.find(([, empty]) => empty);
  const bad = (id: string) => (tried && gap?.[0] === id ? "border-destructive ring-1 ring-destructive" : "");
  const tryBook = () => {
    if (!gap) { void book(); return; }
    setTried(true);
    const el = document.getElementById(gap[0]);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.focus({ preventScroll: true });
  };
  const end = plus(slot.startAtUtc, day.slotMinutes * span);
  const onAir = `${time(plus(slot.startAtUtc, day.bufferMinutes / 2))}–${time(plus(end, -day.bufferMinutes / 2))}`;

  const run = async (fn: () => Promise<void>, fail: string) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast({ title: fail, description: (e as Error).message, variant: "destructive" }); setHumanReset((n) => n + 1); } finally { setBusy(false); }
  };
  const sendCode = () => run(async () => { await apiRequest("POST", "/api/host/request-code", { email: email.trim(), turnstileToken: human, context: "dx" }); setStep("code"); }, "Couldn't send a code");
  const verify = () => run(async () => { await apiRequest("POST", "/api/host/verify-code", { email: email.trim(), code: code.trim(), remember: true }); await session.refetch(); void qc.invalidateQueries({ queryKey: ["/api/host/session"] }); void qc.invalidateQueries({ queryKey: ["/api/host/profile"] }); setStep("details"); }, "That code didn't work");
  const book = () => run(async () => {
    const fd = new FormData();
    fd.set("eventId", String(day.eventId));
    fd.set("slotIndex", String(slot.index));
    fd.set("span", String(span));
    fd.set("format", format);
    fd.set("timezone", localZone);
    for (const [k, v] of Object.entries(f)) fd.set(k, v.trim());
    if (photo) fd.set("photo", photo);
    const src = radioSrc();
    if (src) fd.set("src", src);
    const r = (await (await apiUpload("POST", "/api/dx/book", fd)).json()) as { id: number; show: string; host: string; photo: string; startAtUtc: string; endAtUtc: string; calendar: Cal };
    setDone({ ...r, vod: { format } });
    setStep("done");
    onBooked();
  }, "Couldn't book that");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="[text-wrap:balance]">{step === "done" ? "You're on the schedule" : `${dayLabel(slot.startAtUtc)}, ${time(slot.startAtUtc)} ET`}</DialogTitle>
          <DialogDescription>{step === "done" ? "We've emailed your confirmation." : "MilitaryVoices Radio · free during the beta"}</DialogDescription>
        </DialogHeader>

        {step !== "done" && (
          <div className="space-y-1.5">
            <p className="text-sm font-semibold" id="dx-format-label">How you'll be on</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="dx-format-label">
              {([["live", "Live", "You join from your browser and go on air", Mic], ["recorded", "Recorded", "Send us your episode file; we play it in your slot", Clapperboard]] as const).map(([k, title, sub, Icon]) => (
                <button key={k} type="button" role="radio" aria-checked={format === k} onClick={() => setFormat(k)}
                  className={`rounded-xl border-2 p-3 text-left transition-colors ${format === k ? "border-[#053877] bg-[#053877]/5" : "border-border hover:border-[#053877]/40"}`} data-testid={`dx-format-${k}`}>
                  <span className="flex items-center gap-2 text-base font-bold"><Icon className="h-4 w-4 shrink-0" />{title}</span>
                  <span className="block text-xs text-muted-foreground [text-wrap:pretty]">{sub}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {step !== "done" && (
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="dx-span-label">
            <p className="col-span-2 text-sm font-semibold" id="dx-span-label">How long</p>
            {([1, 2] as const).map((n) => {
              const off = n === 2 && !hourOk;
              return (
                <button key={n} type="button" role="radio" aria-checked={span === n} disabled={off} onClick={() => setSpan(n)}
                  className={`rounded-xl border-2 p-3 text-left transition-colors ${span === n ? "border-[#053877] bg-[#053877]/5" : "border-border hover:border-[#053877]/40"} ${off ? "cursor-not-allowed opacity-50" : ""}`} data-testid={`dx-span-${n}`}>
                  <span className="block text-base font-bold">{n === 1 ? "30 minutes" : "60 minutes"}</span>
                  <span className="block text-xs text-muted-foreground">{off ? (next ? "The next half-hour is taken" : "The day ends at 10 pm") : `${time(slot.startAtUtc)}–${time(plus(slot.startAtUtc, day.slotMinutes * n))} ET`}</span>
                </button>
              );
            })}
            <p className="col-span-2 text-xs text-muted-foreground">{format === "recorded"
              ? `Your episode airs ${time(plus(slot.startAtUtc, day.bufferMinutes / 2))} ET, after the station's 3-minute intro. It can run up to ${day.slotMinutes * span - day.bufferMinutes} minutes. You upload it in your Radio booth after you book.`
              : `You're live ${onAir} ET. The station's 3-minute intro plays before you and its outro after.`}{!sameClock(slot.startAtUtc) ? ` That's ${time(slot.startAtUtc, localZone)} your time.` : ""}</p>
          </div>
        )}

        {step === "email" && (
          <div className="space-y-3">
            <div>
              <Label htmlFor="dx-email">Your email</Label>
              <Input id="dx-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@yourshow.com" className="mt-1" />
              <p className="mt-1 text-xs text-muted-foreground">We'll send a code to sign you in, so the booking goes in your MilitaryVoices account.</p>
            </div>
            {siteKey ? <Turnstile siteKey={siteKey} onToken={setHuman} resetSignal={humanReset} /> : null}
            <Button className="w-full" disabled={busy || !/\S+@\S+\.\S+/.test(email) || (!!siteKey && !human)} onClick={() => void sendCode()} data-testid="dx-send-code">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send me a code"}</Button>
          </div>
        )}
        {step === "code" && (
          <div className="space-y-3">
            <div>
              <Label htmlFor="dx-code">The 6-digit code we emailed to {email}</Label>
              <Input id="dx-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-1 text-center text-lg tracking-[0.3em]" />
            </div>
            <Button className="w-full" disabled={busy || code.length !== 6} onClick={() => void verify()} data-testid="dx-verify">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continue"}</Button>
            <button type="button" className="w-full text-xs text-muted-foreground underline" onClick={() => setStep("email")}>Use a different email</button>
          </div>
        )}
        {step === "details" && (
          <div className="space-y-3">
            {session.data?.email && <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">Signed in as <span className="font-semibold text-foreground">{session.data.email}</span>. {mine.data?.profile ? "We've filled in what we have; change anything." : ""}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="dx-name">Your name<span className="text-destructive" aria-hidden> *</span></Label><Input id="dx-name" value={f.hostName} aria-required aria-invalid={!!bad("dx-name")} onChange={(e) => setF({ ...f, hostName: e.target.value })} className={`mt-1 ${bad("dx-name")}`} /></div>
              <div><Label htmlFor="dx-show">Show or segment name<span className="text-destructive" aria-hidden> *</span></Label><Input id="dx-show" value={f.showName} aria-required aria-invalid={!!bad("dx-show")} onChange={(e) => setF({ ...f, showName: e.target.value })} className={`mt-1 ${bad("dx-show")}`} /></div>
            </div>
            <div>
              <Label htmlFor="dx-about">Show Description<span className="text-destructive" aria-hidden> *</span></Label>
              <Textarea id="dx-about" rows={2} value={f.about} aria-required aria-invalid={!!bad("dx-about")} onChange={(e) => setF({ ...f, about: e.target.value })} placeholder="What your show or this episode is about, e.g. Life after the Corps: starting a business" className={`mt-1 ${bad("dx-about")}`} />
              <p className="mt-1 text-xs text-muted-foreground">You can update and fine-tune it in your account any time before you're on.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="dx-link">Link to your show <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="dx-link" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="https://" className="mt-1" /></div>
              <div><Label htmlFor="dx-phone">Mobile <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="dx-phone" type="tel" placeholder="For show-day texts" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className="mt-1" /></div>
            </div>
            <div>
              <Label htmlFor="dx-photo">Your photo{!hasPhoto && <span className="text-destructive" aria-hidden> *</span>} {hasPhoto ? <span className="font-normal text-muted-foreground">(we have one; add a new one to change it)</span> : <span className="font-normal text-muted-foreground">(shows on screen while you're on)</span>}</Label>
              <div className="mt-1 flex items-center gap-3">
                {(photo || hasPhoto) && <img src={photo ? URL.createObjectURL(photo) : mine.data!.profile!.photoUrl} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" />}
                <Input id="dx-photo" type="file" accept="image/*" aria-required={!hasPhoto} aria-invalid={!!bad("dx-photo")} onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className={bad("dx-photo")} />
              </div>
            </div>
            <Button className="w-full bg-[#F0A71F] text-[#1a1200] hover:bg-[#f5b94a]" disabled={busy} onClick={tryBook} data-testid="dx-book">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : `Book ${span === 2 ? "60" : "30"} minutes${format === "recorded" ? ", recorded" : ""}`}
            </Button>
            {tried && gap && <p className="text-center text-sm font-semibold text-destructive" role="alert" data-testid="dx-book-gap">{gap[2]}, then book.</p>}
          </div>
        )}
        {step === "done" && done && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#F0A71F] bg-[#fff7e6] p-4 dark:bg-[#F0A71F]/10">
              <p className="text-xs font-bold uppercase tracking-wide text-[#053877] dark:text-[#F0A71F]">Your time</p>
              <p className="text-lg font-bold">{dayLabel(done.startAtUtc)}</p>
              <p className="text-sm">{time(done.startAtUtc)}–{time(done.endAtUtc)} ET{!sameClock(done.startAtUtc) ? ` (${time(done.startAtUtc, localZone)} your time)` : ""}</p>
            </div>
            {format === "recorded" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[#053877] p-4 dark:border-[#F0A71F]" data-testid="dx-done-upload">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">Next: send us your episode</p>
                  <p className="text-xs text-muted-foreground">Upload it in your Radio booth any time up to 30 minutes before your time. We check it and tell you when it's ready to air.</p>
                </div>
                <a href={`/booth/${done.id}`} className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#F0A71F] px-4 py-2 text-sm font-bold text-[#1a1200] hover:bg-[#f5b94a]"><Clapperboard className="h-4 w-4" />Upload it now</a>
              </div>
            )}
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-sm font-bold"><Share2 className="h-4 w-4" /> Tell your audience</p>
              <p className="mb-3 text-xs text-muted-foreground">Your graphics, a caption and your own link, ready to post.</p>
              <DxShare b={done} />
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold">Add it to your calendar</summary>
              <div className="mt-2"><CalendarButtons cal={done.calendar} /></div>
            </details>
            <p className="text-sm text-muted-foreground">It's saved in your account: on <a href="/host/dashboard" className="font-semibold text-[#053877] underline dark:text-[#F0A71F]">your dashboard</a> and at the top of this page. Your Radio show, where you go on air, appears as Radio in your dashboard menu.</p>
            <Button variant="outline" className="w-full" onClick={onClose}>Done</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A recorded booking's episode in "Your times": not sent yet (with the way to send it), checking, ready, or can't air. */
function Episode({ id, vod }: { id: number; vod: Vod }) {
  const closed = Date.now() >= Date.parse(vod.changesCloseAtUtc);
  const by = `${new Date(vod.changesCloseAtUtc).toLocaleDateString("en-US", { timeZone: ET, weekday: "short", month: "short", day: "numeric" })}, ${time(vod.changesCloseAtUtc)} ET`;
  const [Icon, tone, title, sub] =
    vod.state === "ready" ? [Check, "text-[#15803d] dark:text-[#4ade80]", "Episode ready to air", `${vod.fileName} · ${Math.floor(vod.durationSec / 60)}:${String(Math.round(vod.durationSec) % 60).padStart(2, "0")}`]
    : vod.state === "checking" ? [Loader2, "text-[#b36b00] dark:text-[#F0A71F]", "Checking your episode", "We'll show it here when it's ready to air."]
    : vod.state === "refused" ? [CircleAlert, "text-destructive", "Your episode can't air", vod.reason]
    : [CircleAlert, "text-destructive", "Episode not sent", closed ? "Changes closed 30 minutes before your time." : `Send it by ${by}.`];
  const action = !closed && (vod.state === "none" || vod.state === "refused" ? "Upload it" : vod.state === "ready" ? "Change it" : "");
  return (
    <div className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5" data-testid={`dx-episode-${id}`}>
      <Icon className={`h-5 w-5 shrink-0 ${tone} ${vod.state === "checking" ? "animate-spin" : ""}`} />
      <span className="min-w-0 flex-1 basis-48 text-sm"><span className="font-semibold [text-wrap:balance]">{title}</span><span className="block text-xs text-muted-foreground [text-wrap:pretty]">{sub}</span></span>
      {action && <a href={`/booth/${id}`} className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold ${action === "Upload it" ? "bg-[#F0A71F] text-[#1a1200] hover:bg-[#f5b94a]" : "border border-border hover:bg-muted"}`} data-testid={`dx-episode-go-${id}`}><Clapperboard className="h-4 w-4" />{action}</a>}
    </div>
  );
}

/**
 * Where a booking came from (?src=, e.g. rd1-li from a post), kept for the tab so it survives a sign-in round trip
 * that drops the query string (Engineering, 1 Dec). The server lowercases and trims it; missing is just "".
 */
const SRC_KEY = "mv_radio_src";
function radioSrc(): string {
  try {
    const q = new URLSearchParams(window.location.search).get("src");
    if (q) sessionStorage.setItem(SRC_KEY, q.slice(0, 60));
    return sessionStorage.getItem(SRC_KEY) ?? "";
  } catch { return ""; }
}

export default function DigitalExperience() {
  const qc = useQueryClient();
  const night = useTheme().theme === "dark";
  useEffect(() => { radioSrc(); }, []);
  const { data, isLoading } = useQuery<{ days: Day[] }>({ queryKey: ["/api/dx", "upcoming"], queryFn: async () => (await apiRequest("GET", "/api/dx?upcoming=1")).json(), refetchInterval: 60_000 });
  const session = useQuery<{ email: string } | null>({ queryKey: ["dx-session"], queryFn: async () => { const r = await fetch("/api/host/session", { credentials: "include" }); return r.ok ? r.json() : null; } });
  const mine = useQuery<Mine>({ queryKey: ["/api/dx/mine"], enabled: !!session.data, queryFn: async () => (await apiRequest("GET", "/api/dx/mine")).json() });
  const { data: radio } = useQuery<{ onAir: boolean }>({ queryKey: ["/api/radio"], refetchInterval: 60_000 });
  // A rehearsal day ("Radio test …") is no Radio day: no tab, and it stays out of the range (PM, 26 Nov).
  const days = useMemo(() => (data?.days ?? []).filter((d) => !isRadioTest(d.name)), [data]);
  // A shared link (?show=<booking>) opens on that show's day, with it marked.
  const shared = useMemo(() => Number(new URLSearchParams(window.location.search).get("show")) || 0, []);
  const sharedDay = days.find((d) => d.slots.some((s) => s.taken?.id === shared));
  const sharedSlot = sharedDay?.slots.find((s) => s.taken?.id === shared && s.taken.first);
  const [sharing, setSharing] = useState<number | null>(null);
  const [dayId, setDayId] = useState<number | null>(null);
  useEffect(() => { if (sharedDay && dayId === null) setDayId(sharedDay.eventId); }, [sharedDay, dayId]);
  const day = days.find((d) => d.eventId === dayId) ?? days.find((d) => d.slots.some((s) => !s.taken && !s.past)) ?? days[0];
  const [pick, setPick] = useState<Slot | null>(null);
  // "Claim this spot" from the Radio lineup (?claim=<day>.<slot>): open that half hour, ready to book.
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("claim");
    if (!c || !days.length) return;
    const [d, k] = c.split(".").map(Number);
    const dd = days.find((x) => x.eventId === d);
    const sl = dd?.slots.find((x) => x.index === k && !x.taken && !x.past);
    if (dd && sl) { setDayId(dd.eventId); setPick(sl); }
  }, [days.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (d: Day) => d.slots.filter((s) => !s.taken && !s.past).length;
  const first = days[0]?.startAtUtc, last = days[days.length - 1]?.startAtUtc;
  const range = useMemo(() => {
    if (!first || !last) return "";
    const a = shortDay(first).replace(/^\w+, /, ""), b = shortDay(last).replace(/^\w+, /, "");
    return a === b ? a : `${a}–${a.split(" ")[0] === b.split(" ")[0] ? b.split(" ")[1] : b}`;
  }, [first, last]);
  // Your times: what's coming, soonest first; past ones fold away (Andrew, 1 Dec: "Should we only show their upcoming times?").
  const nowMs = Date.now();
  const mineAll = mine.data?.bookings ?? [];
  const upcoming = mineAll.filter((b) => Date.parse(b.endAtUtc) > nowMs).sort((a, b) => Date.parse(a.startAtUtc) - Date.parse(b.startAtUtc));
  const past = mineAll.filter((b) => Date.parse(b.endAtUtc) <= nowMs).sort((a, b) => Date.parse(b.startAtUtc) - Date.parse(a.startAtUtc));
  const booked = () => { void qc.invalidateQueries({ queryKey: ["/api/dx"] }); void qc.invalidateQueries({ queryKey: ["/api/dx/mine"] }); };

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      {/* The hero is the artwork itself (client/public/dx), built in the page rather than shown as a picture in a box:
          the name once, big, with the broadcast mic beside it (Andrew, 20 Oct). */}
      {/* Day and Night follow the site theme (Andrew, 1 Dec: "Yes, build it", exports/radio-daynight): Night is the navy
          artwork; Day is white with navy ink and the studio photo multiplied in, faint. */}
      <section className={`relative overflow-hidden ${night ? "bg-[#000741] text-white" : "border-b border-[#e4e7ec] bg-white text-[#000741]"}`} style={night ? { background: "radial-gradient(ellipse 70% 120% at 82% 50%, #0d3a8a 0%, #05175a 40%, #000741 75%)" } : undefined} data-testid="dx-hero">
        {/* Hosts on the mic in a studio, faded in (Andrew, 20 Oct): it's a broadcast, not an in-person event. Mirrored so the host sits on the right. */}
        <div aria-hidden="true" className={`pointer-events-none absolute inset-0 hidden bg-cover grayscale md:block ${night ? "opacity-55 mix-blend-luminosity" : "opacity-35 mix-blend-multiply"}`} style={{ backgroundImage: "url(/dx/onair.jpg)", backgroundPosition: "center 35%", transform: "scaleX(-1)", WebkitMaskImage: "linear-gradient(270deg, transparent 0%, rgba(0,0,0,.35) 30%, #000 60%)", maskImage: "linear-gradient(270deg, transparent 0%, rgba(0,0,0,.35) 30%, #000 60%)" }} />
        <div aria-hidden="true" className={`pointer-events-none absolute -bottom-40 -left-32 h-[26rem] w-[56rem] opacity-60 ${night ? "" : "hidden"}`} style={{ background: "repeating-linear-gradient(-28deg, rgba(255,255,255,.035) 0 26px, transparent 26px 58px)" }} />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[1.35fr_1fr]">
          <div>
            <p className="flex items-center gap-3 text-sm font-extrabold uppercase tracking-[0.2em]"><img src="/logo-wave.png" alt="" className="h-6 w-auto" /> MilitaryVoices Radio</p>
            <p className="mt-6 flex flex-wrap items-center gap-3">
              {/* Solid red LIVE only while the studio is really live (Andrew, 1 Dec: "take the 'live from anywhere' off"). */}
              {radio?.onAir && <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#D92D20] px-2 py-0.5 text-[11px] font-black uppercase leading-5 tracking-[0.14em] text-white" data-testid="dx-live"><span className="h-1.5 w-1.5 rounded-full bg-white" /> Live</span>}
              {/* The week from the days themselves; no hard-coded fallback, so an empty list never shows an old week. */}
              {range && <span className="text-xs font-bold uppercase tracking-[0.16em] text-[#000741] dark:text-[#F0A71F]">Free beta · {range}</span>}
            </p>
            <h1 className="mt-4 text-5xl font-black leading-[0.95] tracking-[-0.03em] sm:text-6xl">
              Your show, live on <span className="text-[#000741] dark:text-[#F0A71F]">MilitaryVoices <span className="underline decoration-[#FAB713] decoration-[length:0.09em] underline-offset-[0.12em] [text-decoration-skip-ink:none] dark:no-underline" data-testid="dx-radio-word">Radio</span></span>
            </h1>
            <p className="mt-5 max-w-xl text-xl font-bold leading-snug [text-wrap:pretty] sm:text-2xl">The live station for military and veteran voices, weekdays 7&nbsp;am&nbsp;– 10&nbsp;pm&nbsp;ET.</p>
            <p className="mt-3 max-w-xl text-base text-[#475467] [text-wrap:pretty] dark:text-white/80 sm:text-lg sm:leading-snug">Book a 30- or 60-minute slot and go live on LiveOne, YouTube and MilitaryVoices.io. Our AI producer opens and closes your show. You just talk.</p>
            <div className="mt-7 flex flex-wrap items-center gap-4">
              <a href="#pick-a-time" className="inline-flex h-12 items-center rounded-full bg-[#F0A71F] px-7 text-base font-bold text-[#1a1200] hover:bg-[#f5b94a]" data-testid="dx-pick-cta">Book my slot ↓</a>
              <a href="/radio" className="text-sm font-semibold text-[#475467] underline underline-offset-4 hover:text-[#000741] dark:text-white/85 dark:hover:text-white" data-testid="dx-listen">Listen live →</a>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {(upcoming.length > 0 || past.length > 0) && (
          <div className="mb-6 rounded-2xl border border-[#F0A71F]/60 bg-[#fff7e6] p-4 dark:bg-[#F0A71F]/10" data-testid="dx-mine">
            <p className="text-sm font-bold">Your times</p>
            {upcoming.length === 0 && <p className="mt-1 text-sm text-muted-foreground">Nothing coming up yet. Pick a time below.</p>}
            <ul className="mt-2 divide-y divide-[#F0A71F]/30">
              {upcoming.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0" data-testid={`dx-mine-${b.id}`}>
                  <span className="text-sm"><span className="font-semibold">{dayLabel(b.startAtUtc)}</span>, <span className="whitespace-nowrap">{time(b.startAtUtc)}–{time(b.endAtUtc)} ET</span> · {b.show}{b.vod?.format === "recorded" ? " · Recorded" : ""}</span>
                  <span className="flex flex-wrap gap-2"><button type="button" onClick={() => setSharing(sharing === b.id ? null : b.id)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3.5 text-sm font-semibold hover:bg-muted"><Share2 className="h-4 w-4" /> Share</button><CalendarButtons cal={b.calendar} /></span>
                  {b.vod?.format === "recorded" && <Episode id={b.id} vod={b.vod} />}
                  <EditTopic id={b.id} about={b.about ?? ""} />
                  {sharing === b.id && <div className="w-full rounded-xl bg-background p-3"><DxShare b={b} /></div>}
                </li>
              ))}
            </ul>
            {past.length > 0 && (
              <details className="mt-3 text-sm" data-testid="dx-mine-past">
                <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Past times ({past.length})</summary>
                <ul className="mt-2 space-y-1 text-muted-foreground">
                  {past.map((b) => <li key={b.id}>{dayLabel(b.startAtUtc)}, {time(b.startAtUtc)} ET · {b.show}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}

        {sharedSlot && (
          <div className="mb-6 flex items-center gap-4 rounded-2xl border-2 border-[#F0A71F] bg-[#fff7e6] p-4 dark:bg-[#F0A71F]/10" data-testid="dx-shared">
            {sharedSlot.taken!.photo && <img src={sharedSlot.taken!.photo} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" />}
            <p className="text-sm"><span className="block text-base font-bold">{sharedSlot.taken!.show}</span>with {sharedSlot.taken!.host} · live {dayLabel(sharedSlot.startAtUtc)} at {time(sharedSlot.startAtUtc)} ET on MilitaryVoices Radio</p>
          </div>
        )}
        {/* What they get, right above where they choose. */}
        <ul className="mb-8 grid gap-3 text-sm sm:grid-cols-3" data-testid="dx-what">
          {[[Clock, "30 or 60 minutes", "Pick a time below; an hour takes two half-hours."], [Bot, "Our AI producer runs the show", "It brings you on and off, with a 3-minute intro before you and an outro after."], [Share2, "Ready to share", "Your own link and ready-made graphics for social, the moment you book."]].map(([I, t, d]) => {
            const Icon = I as typeof Clock;
            return <li key={t as string} className="flex gap-3 rounded-xl border border-border bg-card p-4"><Icon className="mt-0.5 h-5 w-5 shrink-0 text-[#000741] dark:text-[#F0A71F]" /><span><span className="block font-semibold">{t as string}</span><span className="text-muted-foreground">{d as string}</span></span></li>;
          })}
        </ul>
        <h2 id="pick-a-time" className="scroll-mt-24 text-lg font-bold">Pick a time</h2>
        <p className="text-sm text-muted-foreground">All times Eastern.{localZone !== ET ? " Each booking shows your own time too." : ""} Book as many as you like: one a day, or one morning and one afternoon on the same day.</p>
        {isLoading ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div> : (
          <>
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="tablist">
              {days.map((d) => (
                <button key={d.eventId} type="button" role="tab" aria-selected={day?.eventId === d.eventId} onClick={() => setDayId(d.eventId)}
                  className={`shrink-0 rounded-xl border-2 px-4 py-2 text-left ${day?.eventId === d.eventId ? "border-[#053877] bg-[#053877] text-white" : "border-border hover:border-[#053877]/40"}`} data-testid={`dx-day-${d.eventId}`}>
                  <span className="block text-sm font-bold">{shortDay(d.startAtUtc)}</span>
                  <span className={`block text-xs ${day?.eventId === d.eventId ? "text-white/75" : "text-muted-foreground"}`}>{d.closed ? "Closed" : `${open(d)} open`}</span>
                </button>
              ))}
            </div>
            {day && (
              <div className="mt-4 grid gap-6 sm:grid-cols-3 sm:gap-4" data-testid="dx-slots">
                {PARTS.map((part) => {
                  const list = day.slots.filter((s) => { const h = etHour(s.startAtUtc); return h >= part.from && h < part.to; });
                  if (!list.length) return null;
                  return (
                    <section key={part.name} aria-label={part.name} data-testid={`dx-part-${part.name.toLowerCase()}`}>
                      <h3 className="text-sm font-bold">{part.name} <span className="font-normal text-muted-foreground">{time(list[0].startAtUtc)} – {time(list[list.length - 1].startAtUtc)}</span></h3>
                      {/* One list per part, so the times can only be read top to bottom. */}
                      <ul className="mt-2 grid gap-2">
                        {list.map((s) => {
                        const free = !s.taken && !s.past && !day.closed;
                        return (
                          <li key={s.index}>
                            <button type="button" disabled={!free} onClick={() => setPick(s)}
                              className={`flex h-full w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${free ? "border-border bg-card hover:border-[#F0A71F] hover:bg-[#F0A71F]/10" : "cursor-default border-transparent bg-muted/60"} ${shared && s.taken?.id === shared ? "ring-2 ring-[#F0A71F]" : ""}`} data-testid={`dx-slot-${s.index}`}>
                              <span className="shrink-0 text-sm font-bold tabular-nums">{time(s.startAtUtc)}</span>
                              {s.taken ? (
                                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                                  {s.taken.photo && <img src={s.taken.photo} alt="" className="h-5 w-5 shrink-0 rounded-full object-cover" />}
                                  <span className="truncate">{s.taken.first ? s.taken.show : `${s.taken.show}, cont.`}</span>
                                </span>
                              ) : <span className={`text-xs font-semibold ${free ? "text-[#8a5a00] dark:text-[#F0A71F]" : "text-muted-foreground"}`}>{s.past ? "Past" : day.closed ? "Closed" : "Open"}</span>}
                            </button>
                          </li>
                        );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
        {session.data && <p className="mt-6 text-xs text-muted-foreground"><Check className="mr-1 inline h-3.5 w-3.5" />Signed in as {session.data.email}</p>}
      </main>
      {pick && day && <BookDialog day={day} slot={pick} onClose={() => setPick(null)} onBooked={booked} />}
      <SiteFooter />
    </div>
  );
}
