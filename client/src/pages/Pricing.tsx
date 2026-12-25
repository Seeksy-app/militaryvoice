import { useEffect, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { InfoTip } from "@/components/InfoTip";
import { AfterFreeDays, PromoCodeField } from "@/components/PromoCodeField";
import { Turnstile, useTurnstileSiteKey } from "@/components/Turnstile";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, getQueryFn } from "@/lib/queryClient";
import { clearPricingReturn, returnedChoice } from "@/lib/pricingReturn";
import { startAddonCheckout, startPlanCheckout, startTokenCheckout } from "@/lib/tokens";
import { PLANS, ADDONS, SHOWS, STUDIO_HOURS, OVERAGE_CAP_CHOICES, TEST_PACK, cents, episodeCredits } from "@shared/tokens";
import { Check, CheckCircle2, ChevronDown, CircleHelp, Clock, Compass, Info, Loader2, Minus, Radio } from "lucide-react";

// Pricing (24 Dec 2026 redesign, Andrew's yes on the 25th: "Yes with Discovery Pro"): each card lists only what that plan
// has, in four short groups with the biggest number first, and the add-ons sit in one box under the cards. The numbers
// live in shared/tokens.ts so the server charges exactly what this page shows.

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/** note: a short line under the feature, always shown (not in the hover). */
type Feature = { t: string; tip: string; note?: string };

function Line({ f }: { f: Feature }) {
  return (
    <li className="flex items-start gap-2">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      <span className="min-w-0">
        {/* Opens on hover, and on a tap: a plain tooltip never opens on a phone, where the page says "Tap any line". */}
        <InfoTip tip={f.tip} label={`${f.t}: more about this`} className="rounded text-left">
          <span className="underline decoration-dotted decoration-foreground/25 underline-offset-4">{f.t}</span>
        </InfoTip>
        {f.note && <span className="mt-0.5 block text-xs text-muted-foreground" data-testid="pricing-live-counts">{f.note}</span>}
      </span>
    </li>
  );
}

/**
 * What a weekly show pays for hosting plus clips, a month. Their prices as listed on their own
 * pricing pages on 9 Oct 2026: Buzzsprout Audio ($15/mo billed yearly), Podbean Unlimited Audio
 * ($17/mo billed monthly), OpusClip Pro ($29/mo billed monthly). Check again before changing these.
 */
const STACKS = [
  { name: "Buzzsprout + OpusClip", lines: [["Hosting (Buzzsprout Audio)", "$15"], ["Clips (OpusClip Pro)", "$29"]], total: "$44", ours: false },
  { name: "Podbean + OpusClip", lines: [["Hosting (Podbean Unlimited Audio)", "$17"], ["Clips (OpusClip Pro)", "$29"]], total: "$46", ours: false },
  { name: "MilitaryVoices Scale", lines: [["Hosting and your Social\u00a0Bio\u00a0Link", "Free"], ["Clips and a clean episode (Pōstify)", "$19.95"]], total: "$19.95", ours: true },
];

function Comparison() {
  return (
    <section className="mt-14" data-testid="pricing-compare">
      <h2 className="text-center text-2xl font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>How we compare</h2>
      <p className="mx-auto mt-1 max-w-xl text-center text-sm text-muted-foreground">What a weekly show pays each month.</p>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {STACKS.map((s) => (
          <div key={s.name} className={`flex flex-col rounded-3xl border p-5 ${s.ours ? "border-[#053877] bg-[#053877] text-white shadow-lg" : "border-border bg-card"}`}>
            <p className={`text-sm font-bold ${s.ours ? "text-[#F0A71F]" : "text-foreground"}`}>{s.name}</p>
            <ul className="mt-3 flex-1 space-y-2 text-sm">
              {s.lines.map(([l, v]) => (
                <li key={l} className="flex items-baseline justify-between gap-3">
                  <span className={s.ours ? "text-white/80" : "text-muted-foreground"}>{l}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{v}</span>
                </li>
              ))}
            </ul>
            <div className={`mt-4 flex items-baseline justify-between border-t pt-3 ${s.ours ? "border-white/20" : "border-border"}`}>
              <span className="text-sm font-semibold">A month</span>
              <span className="text-2xl font-bold tabular-nums" style={HEADLINE_FONT}>{s.total}</span>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-center text-[11px] text-muted-foreground">A weekly show is 4 episodes a month. Prices as listed on buzzsprout.com, podbean.com and opus.pro on 9 October 2026. Buzzsprout, Podbean and OpusClip are trademarks of their owners.</p>
    </section>
  );
}


/** What the Studio does today, checked against main on 25 Nov 2026; the ticker, sounds, cards and scene backgrounds on 24 Dec. Every plan, Growth included (no plan gate on /my-studio). */
const STUDIO: Feature[] = [
  { t: "Go live on YouTube, Facebook and more", tip: "Your MilitaryVoices page and YouTube, plus other sites with a stream key, like Facebook, LinkedIn or Twitch." },
  { t: "Scenes and layouts", tip: "Up to 9 scenes, each with its own layout. Switch between them with one click while you're live." },
  { t: "Your logo, your background", tip: "Up to 6 logos in the corner you pick, and a background color or your own picture." },
  { t: "A background for each scene", tip: "Pick a color or a picture for each scene, or use the same one on all of them." },
  { t: "Banners on screen", tip: "Up to 10 ready-made banners: show one for as long as you like, or for a set number of seconds." },
  { t: "A scrolling ticker", tip: "A line of text that scrolls across the bottom of the stage. It keeps going when you change scenes." },
  { t: "Intro and outro videos", tip: "Play your opening and closing videos with one click, in the recording and on the stream." },
  { t: "Countdown and Be right back cards", tip: "Show Starting soon, Be right back or Thank you with a click. The countdown runs from 1 to 15 minutes, and you switch scenes when you're ready." },
  { t: "Sounds and background music", tip: "Press a pad for applause, a drum roll or your own sound. Play our music or yours under the show, and it dips while someone talks." },
  { t: "Show a video, picture or slides", tip: "Put a video, a picture or a PDF on the stage. Slides go page by page, up to 60 pages." },
  { t: "Guests join from a link", tip: "Send a link. They open it, allow their camera and microphone, and they're in. No account, no download." },
  { t: "Backstage", tip: "Send anyone off stage and bring them back when it's their turn. They stay in the room and can hear you." },
  { t: "Screen share, with sound", tip: "You and your guests can share a screen or a browser tab, with its audio." },
  { t: "Extra cameras", tip: "Add up to 2 more cameras on the same computer, each its own box on stage." },
  { t: "Teleprompter", tip: "Your script on your screen only, never in the recording. Save up to 50 scripts." },
  { t: "Setups you can reuse", tip: "Save your scenes, logo, banners and videos as a setup, up to 24 a show, and start your next show from it." },
  { t: "Every show recorded to your Library", tip: "The whole studio as an MP4, in your Library the moment you stop, ready for clips." },
  { t: "Mark a clip", tip: "Tap Mark a clip when something good happens. The marked moments go to Pōstify for your clips." },
  { t: "Stream in from StreamYard or OBS", tip: "Keep the tool you know: add MilitaryVoices as a Custom RTMP destination and the show records into your Library too. 10 hours a month." },
];

function StudioBand() {
  return (
    <section className="mt-14" data-testid="pricing-studio">
      <div className="rounded-3xl border border-border bg-card p-6 sm:p-8">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="flex items-start gap-2 text-2xl font-bold tracking-tight text-foreground" style={HEADLINE_FONT}><Radio className="mt-1.5 h-5 w-5 shrink-0 text-[#053877]" /> <span className="text-balance">Live Studio, on every plan</span></h2>
          <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{STUDIO_HOURS.growth} hours a month free on Growth</p>
        </div>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Go live, record and stream your show from the browser. <span className="[@media(hover:none)]:hidden">Hover</span><span className="hidden [@media(hover:none)]:inline">Tap</span> any line for the detail.</p>
        <ul className="mt-5 grid gap-x-6 gap-y-2 text-sm text-foreground/85 sm:grid-cols-2 lg:grid-cols-3">{STUDIO.map((f) => <Line key={f.t} f={f} />)}</ul>
      </div>
    </section>
  );
}

/**
 * MilitaryVoices vs StreamYard. Theirs as listed on streamyard.com/pricing on 25 Nov 2026, billed monthly
 * (Essential $18.99, Core $44.99, Advanced $88.99). Only what their page lists; nothing claimed they lack.
 */
type Cell = { v: "yes" | "no" | "soon" | string; note?: string };
const VS: { row: string; ours: Cell; theirs: Cell }[] = [
  { row: "Your own live studio", ours: { v: "yes", note: "Every plan, free included" }, theirs: { v: "yes", note: "Free, with their logo" } },
  { row: "Stream to several places at once", ours: { v: "yes", note: "YouTube, Facebook and more" }, theirs: { v: "2, 3 or 8", note: "By plan" } },
  { row: "Custom RTMP", ours: { v: "yes" }, theirs: { v: "yes", note: "Core and up" } },
  { row: "Logos and backgrounds", ours: { v: "yes" }, theirs: { v: "yes", note: "Core and up" } },
  { row: "Video clips, intro and outro", ours: { v: "yes" }, theirs: { v: "yes", note: "Core and up" } },
  { row: "Live streams recorded", ours: { v: "yes", note: "To your Library" }, theirs: { v: "yes", note: "Core and up" } },
  { row: "Backstage", ours: { v: "yes" }, theirs: { v: "yes", note: "Advanced" } },
  { row: "Extra cameras", ours: { v: "yes" }, theirs: { v: "yes", note: "Advanced" } },
  { row: "Teleprompter", ours: { v: "yes" }, theirs: { v: "yes" } },
  { row: "Reusable setups", ours: { v: "yes" }, theirs: { v: "yes" } },
  { row: "On-screen guests", ours: { v: "Up to 9" }, theirs: { v: "6 to 10", note: "By plan" } },
  { row: "AI clips", ours: { v: "yes", note: "Pōstify, Scale and Pro" }, theirs: { v: "yes", note: "Core and up" } },
  { row: "Transcripts", ours: { v: "Captions per clip" }, theirs: { v: "yes", note: "Advanced" } },
  { row: "AI backgrounds", ours: { v: "no" }, theirs: { v: "yes", note: "Core and up" } },
  { row: "Viewer chat on screen", ours: { v: "no" }, theirs: { v: "yes", note: "Core and up" } },
];

function CellView({ c, ours }: { c: Cell; ours?: boolean }) {
  const mark = c.v === "yes" ? <Check className={`h-4 w-4 ${ours ? "text-emerald-600" : "text-foreground/70"}`} aria-label="Yes" />
    : c.v === "no" ? <Minus className="h-4 w-4 text-muted-foreground/60" aria-label="No" />
    : c.v === "soon" ? <span className="text-xs font-semibold text-[#b36b00]">Soon</span>
    : <span className="font-semibold tabular-nums">{c.v}</span>;
  return <div className="flex flex-col items-center gap-0.5 text-center">{mark}{c.note && <span className="text-[11px] leading-tight text-muted-foreground">{c.note}</span>}</div>;
}

// On phones each row's name sits on its own line with the two answers under it; three columns from sm (PM, 22 Dec: at 320 the
// fixed columns squeezed the names and cut "Core and up" off).
function VsStreamYard() {
  return (
    <section className="mt-14" data-testid="pricing-vs">
      <h2 className="text-center text-2xl font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>MilitaryVoices and StreamYard</h2>
      <p className="mx-auto mt-1 max-w-xl text-center text-sm text-muted-foreground">The live studio side by side.</p>
      <div className="mx-auto mt-6 max-w-3xl overflow-hidden rounded-3xl border border-border bg-card">
        <div className="grid grid-cols-2 items-end gap-2 border-b border-border px-4 py-3 text-sm font-bold sm:grid-cols-[1fr_11rem_11rem] sm:px-6">
          <span className="hidden sm:block" />
          <span className="text-center text-[#053877] dark:text-[#8fb5e8]">MilitaryVoices</span>
          <span className="text-center text-foreground/80">StreamYard</span>
        </div>
        <div className="grid grid-cols-2 items-center gap-x-2 gap-y-1.5 border-b border-border bg-[#053877]/[0.04] px-4 py-3 text-sm sm:grid-cols-[1fr_11rem_11rem] sm:gap-y-2 sm:px-6">
          <span className="col-span-2 font-semibold sm:col-span-1">A month</span>
          <div className="text-center"><p className="font-bold text-emerald-700 dark:text-emerald-400">Free</p><p className="text-[11px] leading-tight text-muted-foreground">{STUDIO_HOURS.growth} hours a month; {STUDIO_HOURS.creator} on Scale {cents(PLANS.creator.cents)}, {STUDIO_HOURS.pro} on Pro {cents(PLANS.pro.cents)}</p></div>
          <div className="text-center"><p className="font-bold tabular-nums">$18.99 to $88.99</p><p className="text-[11px] leading-tight text-muted-foreground">Essential, Core, Advanced</p></div>
        </div>
        <ul className="divide-y divide-border">
          {VS.map((r) => (
            <li key={r.row} className="grid grid-cols-2 items-center gap-x-2 gap-y-1.5 px-4 py-2.5 text-sm sm:grid-cols-[1fr_11rem_11rem] sm:gap-y-2 sm:px-6">
              <span className="col-span-2 font-medium text-foreground/85 sm:col-span-1 sm:font-normal">{r.row}</span>
              <CellView c={r.ours} ours />
              <CellView c={r.theirs} />
            </li>
          ))}
        </ul>
      </div>
      <p className="mx-auto mt-3 max-w-3xl text-center text-[11px] text-muted-foreground">StreamYard prices as listed on streamyard.com on 25 November 2026, billed monthly; features as listed on that page. StreamYard is a trademark of its owner.</p>
    </section>
  );
}

/**
 * Organizations → Contact us: four fields only (Andrew, 25 Nov 2026: "poc, email, phone, company").
 * Saved as platform_interest (intent "enterprise"), so it shows in the CRM as an Organization, and
 * hello@ gets an internal notice. Nothing is emailed to the person who fills it in.
 */
function ContactDialog({ open, setOpen }: { open: boolean; setOpen: (v: boolean) => void }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [sent, setSent] = useState(false);
  const siteKey = useTurnstileSiteKey();
  const [human, setHuman] = useState<string | null>(null);
  const [humanReset, setHumanReset] = useState(0);
  const send = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/platform-interest", {
      intent: "enterprise", name: name.trim(), email: email.trim(), phone: phone.trim(), organization: company.trim(), turnstileToken: human,
    }),
    onSettled: () => setHumanReset((n) => n + 1),
    onSuccess: () => setSent(true),
    onError: (e: Error) => toast({ title: "Couldn't send that", description: e.message, variant: "destructive" }),
  });
  const ready = !!name.trim() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) && !!phone.trim() && !!company.trim() && (!siteKey || !!human);
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v && sent) { setSent(false); setName(""); setEmail(""); setPhone(""); setCompany(""); } }}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl">
        {sent ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center" data-testid="enterprise-sent">
            <CheckCircle2 className="h-10 w-10 text-emerald-600" />
            <DialogTitle>Thanks, {name.trim().split(/\s+/)[0]}</DialogTitle>
            <DialogDescription>We'll get back to you as soon as possible.</DialogDescription>
            <Button onClick={() => setOpen(false)} className="mt-2 rounded-full px-6">Close</Button>
          </div>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Let's talk</DialogTitle>
              <DialogDescription>Leave your details and we'll get back to you as soon as possible.</DialogDescription>
            </DialogHeader>
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready && !send.isPending) send.mutate(); }}>
              <div className="flex flex-col gap-1.5"><Label htmlFor="ent-name">Your name</Label><Input id="ent-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} data-testid="enterprise-name" /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5"><Label htmlFor="ent-email">Email</Label><Input id="ent-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="enterprise-email" /></div>
                <div className="flex flex-col gap-1.5"><Label htmlFor="ent-phone">Phone</Label><Input id="ent-phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} data-testid="enterprise-phone" /></div>
              </div>
              <div className="flex flex-col gap-1.5"><Label htmlFor="ent-company">Company</Label><Input id="ent-company" autoComplete="organization" value={company} onChange={(e) => setCompany(e.target.value)} data-testid="enterprise-company" /></div>
              {siteKey && <Turnstile siteKey={siteKey} onToken={setHuman} resetSignal={humanReset} />}
              <Button type="submit" disabled={!ready || send.isPending} className="w-full rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="enterprise-send">
                {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send"}
              </Button>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const EXAMPLES = [
  { label: "An episode, animated captions (4 clips)", credits: episodeCredits({ captions: "animated" }) },
  { label: "An episode, Classic captions (4 clips)", credits: episodeCredits({ captions: "classic" }) },
  { label: "A Pro episode, animated (6 clips)", credits: episodeCredits({ captions: "animated" }, 6) },
  { label: "A Pro episode, Classic (6 clips)", credits: episodeCredits({ captions: "classic" }, 6) },
];

const scale = PLANS.creator;
const pro = PLANS.pro;
const prod = ADDONS.production;
const disc = ADDONS.discovery;

type Col = "growth" | "creator" | "pro" | "org";
/** note: always shown under the line. tip: only explains a word; never holds something they need to know before buying. */
type PlanLine = { t: string; note?: string; tip?: string; soon?: boolean };
type Group = { title: string; lines: PlanLine[] };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const HOURS = (n: number): PlanLine => ({ t: `${n} Studio hours a month`, note: "Live time counts double." });
const STUDIO_LINES: PlanLine[] = [
  { t: "Go live on YouTube, Facebook and more" },
  { t: "Guests join from a link" },
  { t: "Teleprompter, with your guest's introduction", tip: "We write a short introduction from your guest's answers. Read it off your screen; viewers never see it." },
  { t: "Zoom recordings, straight in" },
];
const EDITOR: PlanLine = { t: "Clip editor", note: "Trim, move, zoom, thumbnail and who's in it." };
const DIRECTORIES: PlanLine = { t: "Distribute your podcast to popular directories like Apple Podcasts, Spotify, YouTube, and more." };
const shows = (n: number): PlanLine => ({ t: plural(n, "podcast show") });
const HOSTING: PlanLine = { t: "Podcast hosting, no limit on downloads" };
const PAGES: PlanLine[] = [
  { t: "Podcast website" },
  { t: "Social Bio Link", tip: "One page for your show, your links and your latest episodes, at your own MilitaryVoices address." },
];
const NO_BAR: PlanLine = { t: "Our name off your website and Social\u00a0Bio\u00a0Link" };
const grow = (): PlanLine[] => [
  { t: "Episode stats" },
  { t: "Invite podcast guests" },
  { t: "Booking page and Guest calendar" },
  { t: "Rate card for sponsors", tip: "Your audience the way a sponsor sees it, to share when you talk about price." },
  { t: "Invitations to MilitaryVoices events" },
];
function groupsOf(c: Exclude<Col, "org">, credits: number): Group[] {
  if (c === "growth") return [
    { title: "Recording", lines: [HOURS(STUDIO_HOURS.growth), ...STUDIO_LINES] },
    { title: "AI & Editing", lines: [{ t: "Your first episode of clips, free" }, EDITOR] },
    { title: "Publishing", lines: [shows(SHOWS.growth), HOSTING, DIRECTORIES, ...PAGES] },
    { title: "Audience Growth", lines: grow() },
  ];
  const p = c === "pro" ? pro : scale;
  const about = Math.floor(credits / (p.clipsPerEpisode * 2));
  const ai: PlanLine[] = [
    { t: `${credits} credits a month`, note: `About ${about} episodes with animated captions.` },
    { t: `${p.clipsPerEpisode} captioned clips an episode`, note: "Each one tall, square and wide." },
    { t: "A clean episode, every time", tip: "Ums, false starts and dead air taken out, as MP3 and MP4. Your original is never changed." },
    { t: "Music and animated captions" },
    EDITOR,
  ];
  return [
    { title: "Recording", lines: [HOURS(STUDIO_HOURS[c]), ...(c === "pro" ? [{ t: "Separate tracks for each person", soon: true }] : []), ...STUDIO_LINES] },
    { title: "AI & Editing", lines: ai },
    { title: "Publishing", lines: [shows(SHOWS[c]), HOSTING, DIRECTORIES, { t: "Post to all your socials" }, ...PAGES, NO_BAR] },
    { title: "Audience Growth", lines: c === "pro" ? [{ t: "Find guests" }, { t: "Be a guest", tip: "Find shows that take guests in your field, and get help writing your pitch." }, { t: "Discovery Pro", tip: `${disc.searches} searches, ${disc.lookups} full profiles and ${disc.reveals} contact emails a month.` }, { t: "Verified creators", tip: "Creators who've been on a MilitaryVoices event lineup, with their real numbers." }, ...grow()] : grow() },
  ];
}

const ORG: Group[] = [
  { title: "Recording", lines: [{ t: "Your event, produced and streamed" }, { t: "An on-site camera crew" }] },
  { title: "Publishing", lines: [{ t: "The platform, licensed to you" }] },
  { title: "Audience Growth", lines: [{ t: "Creators and influencers for your event" }] },
];

function Item({ l }: { l: PlanLine }) {
  return (
    <li className="flex items-start gap-2.5">
      {l.soon ? <Clock className="mt-[3px] h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : <Check className="mt-[3px] h-4 w-4 shrink-0 text-[#053877] dark:text-[#8fb5e8]" aria-hidden />}
      <span className="min-w-0 [text-wrap:pretty]">
        {l.t}
        {l.tip && <InfoTip tip={l.tip} label={`What is ${l.t}?`} className="ml-1.5 translate-y-[2px] rounded-full text-muted-foreground"><CircleHelp className="h-3.5 w-3.5" /></InfoTip>}
        {l.soon && <span className="block text-xs font-semibold text-[#8a5200] dark:text-[#F0A71F]">Coming soon</span>}
        {l.note && <span className="block text-xs text-muted-foreground">{l.note}</span>}
      </span>
    </li>
  );
}

const BTN = "h-auto min-h-10 w-full whitespace-normal rounded-[8px] py-2";
const NAVY = "bg-[#053877] text-white hover:bg-[#0a4a99]";

/** One add-on: its name and price, one line, and its control on the right (under it on a phone). */
function AddOn({ name, price, line, children, testId }: { name: string; price: string; line: string; children: ReactNode; testId: string }) {
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6" data-testid={testId}>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-foreground">{name} <span className="font-normal text-muted-foreground">· {price}</span></p>
        <p className="mt-0.5 text-sm text-muted-foreground [text-wrap:pretty]">{line}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  );
}

export default function Pricing() {
  const { toast } = useToast();
  const params = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  // Back from signing in (pricingReturn.ts): the plan, monthly or yearly, and add-on they had chosen, put back.
  const [back] = useState(returnedChoice);
  const [yearly, setYearly] = useState(back?.interval === "year");
  const [busy, setBusy] = useState<string | null>(null);
  // A code from "Have a code?" (ALEX): the plan alone, so the add-ons wait until the plan starts.
  const [typed, setCode] = useState("");
  const [contact, setContact] = useState(params.has("contact"));
  // /pricing#production (Andrew via PM, 19 Dec): from "Upgrade" on Intro & outro. Production starts added to Pro, and its
  // row is brought into view, so the add-on they came for is the first thing they see.
  const [wantsProduction] = useState(() => typeof window !== "undefined" && window.location.hash === "#production");
  const [withProduction, setWithProduction] = useState(wantsProduction || !!back?.addons.includes("production"));
  const [withDiscovery, setWithDiscovery] = useState(!!back?.addons.includes("discovery"));
  // Already on a paid plan (Andrew, 23 Dec): plans are changed in Plan & billing, so the buttons go there and the code box goes.
  const { data: sess } = useQuery<{ email: string } | null>({ queryKey: ["/api/host/session"], queryFn: getQueryFn({ on401: "returnNull" }), retry: false, staleTime: 60_000 });
  const { data: features } = useQuery<{ plan: { key: string; name: string; comp?: boolean; status: string } | null } | null>({ queryKey: ["/api/host/features"], queryFn: getQueryFn({ on401: "returnNull" }), retry: false, enabled: !!sess?.email });
  const mine = features?.plan && ["active", "trialing", "past_due"].includes(features.plan.status) ? features.plan : null;
  const current: Col | null = mine ? (mine.key as Col) : sess?.email && features !== undefined ? "growth" : null;
  const code = mine ? "" : typed;
  const addProd = withProduction && !mine && !code;
  const addDisc = withDiscovery && !yearly && !mine && !code;
  useEffect(() => {
    if (!wantsProduction) return;
    const t = window.setTimeout(() => document.getElementById("production")?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
    return () => window.clearTimeout(t);
  }, [wantsProduction]);
  // Their plan's button in view and ready to press. Again when the kept code lands, since its box pushes the plans down.
  useEffect(() => {
    if (!back) return;
    clearPricingReturn();
    const t = window.setTimeout(() => {
      const button = document.getElementById(`choose-${back.plan}`);
      button?.scrollIntoView({ block: "center" });
      button?.focus({ preventScroll: true });
    }, 150);
    return () => window.clearTimeout(t);
  }, [back, code, !!mine]); // eslint-disable-line react-hooks/exhaustive-deps
  const testing = params.has("test");

  async function go(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try { await fn(); } catch (e) {
      toast({ title: "Checkout didn't open", description: (e as Error).message || "Try again in a moment.", variant: "destructive" });
      setBusy(null);
    }
  }

  const card = (c: Col, name: string, line: string, head: ReactNode, action: ReactNode, under: ReactNode, groups: Group[]) => {
    const here = current === c;
    // One card stands out: their plan, or else the one they picked before signing in, or else Pro.
    const outlined = current ? here : back ? c === back.plan : c === "pro";
    return (
      <section key={c} aria-label={name} data-testid={c === "org" ? "plan-card-enterprise" : `plan-card-${c}`} data-current={here || undefined}
        className={`flex flex-col rounded-2xl border bg-card p-5 ${outlined ? "border-[#053877] ring-1 ring-[#053877] dark:border-[#8fb5e8] dark:ring-[#8fb5e8]" : "border-border"}`}>
        <div className="flex h-9 items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-foreground" style={HEADLINE_FONT}>{name}</h2>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground lg:min-h-[2.5rem]">{line}</p>
        <div className="mt-3 lg:min-h-[5.25rem]">{head}</div>
        <div className="mt-4">{action}</div>
        <div className="mt-2 text-center text-xs text-muted-foreground lg:min-h-[2rem]">{under}</div>
        <div className="mt-3 space-y-5 border-t border-border pt-4">
          {groups.map((g) => (
            <div key={g.title}>
              <h3 className="text-[15px] font-bold text-foreground">{g.title}</h3>
              <ul className="mt-2 space-y-2 text-sm leading-snug text-foreground/90">{g.lines.map((l) => <Item key={l.t} l={l} />)}</ul>
            </div>
          ))}
        </div>
      </section>
    );
  };

  const Price = ({ big, per, small }: { big: string; per?: string; small?: ReactNode }) => (
    <>
      <p className="flex items-baseline gap-1.5"><span className="text-4xl font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>{big}</span>{per && <span className="text-sm text-muted-foreground">{per}</span>}</p>
      {small && <p className="mt-1 text-xs text-muted-foreground">{small}</p>}
    </>
  );
  /** The button on a paid card: their plan, a change of plan in billing, or checkout. */
  const planButton = (c: "creator" | "pro") => {
    const name = PLANS[c].name;
    if (mine) return (
      <Button asChild id={`choose-${c}`} variant="outline" className={BTN}>
        <Link href="/host/dashboard/billing" data-testid={`plan-${c}-billing`}>{mine.key === c ? "Current plan" : mine.comp ? "See your plan" : "Change your plan"}</Link>
      </Button>
    );
    const extra = c === "pro" ? (addProd ? prod : null) : addDisc ? disc : null;
    return (
      <Button type="button" id={`choose-${c}`} disabled={busy !== null} className={`${BTN} gap-2 [text-wrap:balance] ${NAVY}`} data-testid={`plan-${c}-choose`}
        onClick={() => void go(c, () => startPlanCheckout(c, c === "pro" ? "quarter" : yearly ? "year" : "month", c === "pro" ? (addProd ? ["production"] : []) : addDisc ? ["discovery"] : []))}>
        {busy === c && <Loader2 className="h-4 w-4 animate-spin" />} Choose {name}{extra ? ` + ${extra.name}` : yearly && c === "creator" ? " yearly" : ""}
      </Button>
    );
  };
  /** Back from signing in: what to press; or that they already have a plan. */
  const after = (c: "creator" | "pro") => back?.plan !== c ? null
    : mine ? <p className="mb-1 text-sm font-semibold text-foreground" role="status" data-testid="plan-already">You're already on {mine.name}.</p>
    : features !== undefined ? <p className="mb-1 text-sm font-semibold text-foreground" role="status" data-testid="plan-signed-in"><span className="block">You're signed in.</span> Press Choose {PLANS[c].name} to check out.</p>
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <NavBar />
      <header className="bg-[#000741] text-white">
        <div className="mx-auto max-w-5xl px-4 py-10 text-center sm:px-6">
          <h1 className="text-balance text-4xl font-bold tracking-tight sm:text-5xl" style={HEADLINE_FONT}>Military and veteran plans</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-5 flex flex-col items-center gap-3">
          <div className="inline-flex rounded-[10px] border border-border bg-card p-1 text-sm font-semibold" role="tablist" aria-label="Billing">
            {([false, true] as const).map((y) => (
              <button key={String(y)} type="button" role="tab" aria-selected={yearly === y} onClick={() => setYearly(y)} data-testid={y ? "billing-yearly" : "billing-monthly"}
                className={`tap-44 rounded-[7px] px-4 py-1.5 ${yearly === y ? "bg-[#053877] text-white" : "text-muted-foreground hover:text-foreground"}`}>
                {y ? <>Yearly <span className={yearly ? "text-[#F0A71F]" : "text-emerald-700 dark:text-emerald-400"}>2 months free on Scale</span></> : "Monthly"}
              </button>
            ))}
          </div>
          {!mine && <PromoCodeField onChange={setCode} />}
        </div>

        <div className="grid items-start gap-4 md:grid-cols-2 lg:items-stretch xl:grid-cols-4" data-testid="pricing-plans">
          {card("growth", "Growth", "Start your show, free.",
            <Price big="$0" per="a month" small="Free for good." />,
            current === "growth" ? <Button type="button" variant="outline" disabled className={`${BTN} disabled:opacity-100`} data-testid="plan-growth-current">Current plan</Button>
              : mine ? <Button asChild variant="outline" className={BTN}><Link href="/host/dashboard/billing">{mine.comp ? "See your plan" : "Change your plan"}</Link></Button>
              : <Button asChild variant="outline" className={BTN}><Link href="/host/dashboard?start" data-testid="plan-growth-start">Start free</Link></Button>,
            current ? null : "No credit card required", groupsOf("growth", 0))}
          {card("creator", scale.name, "Publish and post regularly.",
            yearly ? <Price big={cents(Math.round(scale.yearCents / 12))} per="a month" small={`${cents(scale.yearCents)} billed yearly, all ${(scale.credits * 12).toLocaleString()} credits at once.`} />
              : <Price big={cents(scale.cents)} per="a month" small="Billed monthly." />,
            planButton("creator"), <>{after("creator")}<AfterFreeDays code={code} plan="creator" yearly={yearly} />{!mine && !code && (addDisc ? `With Discovery Pro, ${cents(scale.cents + disc.cents)} a month` : "Cancel any time")}</>, groupsOf("creator", scale.credits))}
          {card("pro", pro.name, "For a weekly show.",
            <Price big={cents(pro.cents)} per="a month" small={`${cents(pro.quarterCents)} billed every 3 months, with all ${(pro.credits * 3).toLocaleString()} credits at once.`} />,
            planButton("pro"),
            <>{after("pro")}<AfterFreeDays code={code} plan="pro" />{!mine && !code && (addProd ? `With Production, ${cents(pro.quarterCents + prod.quarterCents)} every 3 months` : "Cancel any time")}</>, groupsOf("pro", pro.credits))}
          {card("org", "Organizations", "For events and conventions.",
            <Price big="Let's talk" />,
            <Button type="button" variant="outline" className={BTN} onClick={() => setContact(true)} data-testid="plan-enterprise-contact">Contact us</Button>, null, ORG)}
        </div>
        <ContactDialog open={contact} setOpen={setContact} />

        <section className="mt-10" aria-labelledby="addons-title" data-testid="pricing-addons">
          <h2 id="addons-title" className="text-xl font-bold text-foreground" style={HEADLINE_FONT}>Add-ons</h2>
          <ul className="mt-3 divide-y divide-border rounded-2xl border border-border bg-card px-5">
            <AddOn testId="addon-credits" name="Extra credits" price={`${scale.overageCents}¢ each on Scale, ${pro.overageCents}¢ on Pro`} line={`Only when you run out, up to a limit you set: none, or $10 to $${OVERAGE_CAP_CHOICES[OVERAGE_CAP_CHOICES.length - 1] / 100} a month.`}>
              <Button asChild variant="outline" className="rounded-[8px]"><Link href="/host/dashboard/postify">Set your limit</Link></Button>
            </AddOn>
            <AddOn testId="plan-creator-discovery" name={disc.name} price={`${cents(disc.cents)} a month, on ${scale.name}`}
              line={code ? "Your code covers the plan on its own. Add this later in Plan & billing." : yearly && !mine ? "Monthly only: add it on a monthly plan, or later." : `${disc.searches} searches, ${disc.lookups} full profiles and ${disc.reveals} contact emails a month. ${pro.name} includes it.`}>
              {mine ? <Button asChild variant="outline" className="rounded-[8px]"><Link href="/host/dashboard/billing">Plan &amp; billing</Link></Button>
                : <Button type="button" variant="outline" className="gap-1.5 rounded-[8px]" disabled={!!code || yearly} aria-pressed={addDisc} onClick={() => setWithDiscovery((v) => !v)} data-testid="addon-discovery-add">{addDisc ? <><Check className="h-4 w-4" /> Added to {scale.name}</> : `Add to ${scale.name}`}</Button>}
            </AddOn>
            <div id="production" className="scroll-mt-24">
              <AddOn testId="plan-pro-production" name={prod.name} price={`${cents(prod.cents)} a month, on ${pro.name}`}
                line={code ? "Your code covers the plan on its own. Add this later in Plan & billing." : `Up to 2 episodes a week, 60 minutes each: we add the intro, outro, music, a Guest Card and four clips. Nothing posts until you've seen it. ${cents(prod.quarterCents)} every 3 months, on its own, so you can stop it and keep ${pro.name}.`}>
                {mine ? <Button asChild variant="outline" className="rounded-[8px]"><Link href="/host/dashboard/billing">{mine.key === "pro" ? "Plan & billing" : "Move to Pro"}</Link></Button>
                  : <Button type="button" variant="outline" className="gap-1.5 rounded-[8px]" disabled={!!code} aria-pressed={addProd} onClick={() => setWithProduction((v) => !v)} data-testid="addon-production-add">{addProd ? <><Check className="h-4 w-4" /> Added to {pro.name}</> : `Add to ${pro.name}`}</Button>}
              </AddOn>
            </div>
          </ul>
        </section>

        <div className="mx-auto max-w-5xl">
          <StudioBand />
          <VsStreamYard />
          {testing && (
            <div className="mx-auto mt-6 flex max-w-md items-center justify-between gap-4 rounded-2xl border border-dashed border-[#F0A71F] bg-[#F0A71F]/10 px-5 py-4">
              <div>
                <p className="text-sm font-semibold text-foreground">{TEST_PACK.tokens} credits · ${TEST_PACK.price}</p>
                <p className="text-xs text-muted-foreground">{TEST_PACK.blurb}</p>
              </div>
              <Button onClick={() => void go(TEST_PACK.key, () => startTokenCheckout(TEST_PACK.key))} disabled={busy !== null} className="gap-2 rounded-full" data-testid="pack-test">
                {busy === TEST_PACK.key && <Loader2 className="h-4 w-4 animate-spin" />} Buy test pack
              </Button>
            </div>
          )}
          <Comparison />

          {/* Discovery Pro on its own (Andrew, 25 Dec: "Yes with Discovery Pro"). */}
          <section id="discovery" className="mx-auto mt-14 max-w-3xl scroll-mt-24">
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 sm:flex-row sm:items-center" data-testid="addon-discovery">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-lg font-bold text-foreground" style={HEADLINE_FONT}><Compass className="h-5 w-5 text-[#b36b00]" /> {disc.name} <span className="text-base font-semibold text-muted-foreground">· {cents(disc.cents)}/month</span></p>
                <p className="mt-1 text-sm text-muted-foreground">{disc.blurb} Search 800M+ creator profiles on Instagram, YouTube, TikTok, X and Twitch. It comes with Pro; on Scale, add it above in one payment, or here. Verified creators comes with Pro too, or is {cents(ADDONS.verified.cents)}/month on its own.</p>
                <ul className="mt-2 space-y-1 text-sm text-foreground/85">{disc.features.map((f) => <li key={f} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#b36b00]" /> {f}</li>)}</ul>
              </div>
              <Button onClick={() => void go("discovery", () => startAddonCheckout("discovery"))} disabled={busy !== null} variant="outline" className="shrink-0 gap-2 rounded-[8px]" data-testid="addon-discovery-buy">{busy === "discovery" && <Loader2 className="h-4 w-4 animate-spin" />} Add Discovery Pro</Button>
            </div>
          </section>

          <details open className="group mx-auto mt-10 max-w-3xl rounded-2xl border border-border bg-card p-6" data-testid="pricing-how-credits">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-foreground">
              <span className="flex items-center gap-2"><Info className="h-4 w-4 text-[#053877] dark:text-[#8fb5e8]" /> How credits work</span>
              <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="mt-4 grid gap-6 text-sm md:grid-cols-2">
              <div>
                <p className="font-semibold text-foreground">What an episode uses</p>
                <p className="mt-1 text-muted-foreground">Every clip in every shape, plus the clean episode. You choose when you start Pōstify.</p>
                <ul className="mt-3 divide-y divide-border">{EXAMPLES.map((e) => <li key={e.label} className="flex items-center justify-between gap-3 py-2"><span className="text-foreground/85">{e.label}</span><span className="shrink-0 font-semibold tabular-nums text-foreground">{e.credits} credits</span></li>)}</ul>
              </div>
              <div>
                <p className="font-semibold text-foreground">Your limit, your call</p>
                <p className="mt-1 text-muted-foreground">When your month's credits run out, Pōstify keeps going with extra credits on your next bill. You choose how far: no extras, or up to $10, $20, $50 or $100 a month ($20 unless you change it).</p>
                <ul className="mt-3 space-y-1.5 text-muted-foreground">{["Unused credits carry over while you're on a plan (beta).", "Update your card or cancel any time, in one click.", "Your originals are never changed or replaced.", "Episodes up to 90 minutes each."].map((t) => <li key={t} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> {t}</li>)}</ul>
              </div>
            </div>
          </details>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
