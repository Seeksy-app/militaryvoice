import { Link } from "wouter";
import { useEffect, useState } from "react";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { startPlanCheckout, startTokenCheckout, startAddonCheckout } from "@/lib/tokens";
import { clearPricingReturn, returnedChoice } from "@/lib/pricingReturn";
import { PLANS, ADDONS, SHOWS, QUARTERLY_ONLY, TEST_PACK, cents, episodeCredits } from "@shared/tokens";
import { Check, Coins, Loader2, Compass, Info, ChevronDown, Minus, Building2, Radio, CheckCircle2 } from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Turnstile, useTurnstileSiteKey } from "@/components/Turnstile";
import { apiRequest, getQueryFn } from "@/lib/queryClient";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AfterFreeDays, PromoCodeField } from "@/components/PromoCodeField";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

// Pricing (9 Oct 2026 redesign): one line per feature with a hover for the detail, each plan building
// on the one before, Discovery Pro addable to a plan in the same payment, and the clutter (how credits
// work, what an episode uses, the limit) folded into one "How credits work" panel.
// The numbers live in shared/tokens.ts so the server charges exactly what this page shows.

/** note: a short line under the feature, always shown (not in the hover). */
type Feature = { t: string; tip: string; note?: string };

/** Under Studio hours on each plan (Andrew, 22 Dec 2026: "yes, count it double"). */
const LIVE_COUNTS = "Live time counts double.";

/** Live Studio hours a month on each plan (Andrew, 25 Nov 2026). Engineering's meter holds the limit. */
const STUDIO_HOURS = { growth: 2, creator: 4, pro: 10 } as const;

/** Shows on each plan, from the same numbers the limit reads (Andrew, 24 Dec 2026). */
const showsLine = (n: number): Feature => ({ t: `${n} podcast show${n === 1 ? "" : "s"}`, tip: n === 1 ? "Your show has its own feed, cover and episodes." : "Each show has its own feed, cover and episodes, all in one account." });

const GROWTH: Feature[] = [
  { t: `${STUDIO_HOURS.growth} hours of Studio production a month`, tip: "Record, stream or go live from your browser, with your logo, scenes and guests.", note: LIVE_COUNTS },
  { t: "Your Social Bio Link", tip: "Your page at militaryvoices.io/you: your show, your links, your latest episodes and a way for listeners to reach you." },
  showsLine(SHOWS.growth),
  { t: "Free podcast hosting", tip: "We host your show and its feed, and list it in the MilitaryVoices directory." },
  { t: "Distribute your podcast to popular directories like Apple Podcasts, Spotify, YouTube, and more.", tip: "One feed reaches Apple Podcasts, Spotify, Amazon Music, YouTube Music and the rest. We walk you through each one." },
  // Free since 20 Nov 2026 (Andrew): guestInvites.ts has no plan gate. Wording Andrew-approved 30 Nov.
  { t: "Invite podcast guests", tip: "Send your guest one link with the time, a few questions and a spot for their photo." },
  { t: "Zoom recordings, straight in", tip: "Connect Zoom once. Every cloud recording comes in on its own, ready for clips and a clean episode." },
  { t: "Invitations to MilitaryVoices events", tip: "Get invited to all of our live events and take part." },
];

const PLAN_FEATURES: Record<string, Feature[]> = {
  creator: [
    { t: `${STUDIO_HOURS.creator} hours of Studio production a month`, tip: "More time in the Studio each month. Everything it does is listed below.", note: LIVE_COUNTS },
    showsLine(SHOWS.creator),
    // Social posting is a Scale/Pro feature (Growth's 30-day trial stays off the page: Andrew, 27 Nov "Leave it off" / "we definitely want to show the social media posting aspects").
    { t: "Post to all your socials", tip: "Send your clips to YouTube, Instagram, TikTok, Facebook, LinkedIn, X and Threads. Post now, at the next open slot or a time you pick, and see it all on your Social calendar." },
    { t: "30 Pōstify credits a month", tip: "About 3 episodes a month with animated captions, or 6 with Classic." },
    { t: "4 captioned clips an episode", tip: "Picked by SI from your episode, in vertical, square and wide, ready for every platform." },
    { t: "A clean episode, every time", tip: "Ums, false starts and dead air taken out, as MP3 and MP4. Your original is never changed." },
    { t: "Music and title edits included", tip: "Add a track from our library to every clip, and change a title or subtitle, at no extra cost." },
    { t: "Animated captions", tip: "Word-by-word captions, framed on whoever is talking. Or Classic captions for fewer credits." },
    { t: "Extra credits 60¢ each, up to a limit you set", tip: "Run out, and Pōstify keeps going. Extras go on your next bill, never past the limit you set." },
  ],
  pro: [
    { t: `${STUDIO_HOURS.pro} hours of Studio production a month`, tip: "The most time in the Studio each month. Everything it does is listed below.", note: LIVE_COUNTS },
    showsLine(SHOWS.pro),
    { t: "90 Pōstify credits a month", tip: "About 7 episodes a month with animated captions, or 12 with Classic." },
    { t: "6 clips an episode instead of 4", tip: "Two more moments from every episode, in every shape." },
    { t: "Room for a weekly show", tip: "A weekly 60-minute show uses 48 credits a month on Pro, so you have room for more." },
    { t: "Extra credits 50¢ each, up to a limit you set", tip: "Run out, and Pōstify keeps going. Extras go on your next bill, never past the limit you set." },
    { t: "Find guests", tip: "Search people who have been guests on podcasts, the most-booked first. Invite them onto your show, find their email, or save them for later." },
    { t: "Be a guest", tip: "Find shows that take guests in your field, and have SI help write your pitch." },
    { t: "Discovery Pro included", tip: "Search 800M+ creator profiles for military and veteran guests, partners and sponsors: 100 searches, 25 full profiles and 50 contact emails a month. $50 a month on its own." },
    { t: "Verified creators included", tip: "Creators who've been on a MilitaryVoices event lineup, with their pictures and real numbers, ready to invite as guests or collaborators. $10 a month on its own." },
  ],
};

function Line({ f }: { f: Feature }) {
  return (
    <li className="flex items-start gap-2">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      <span className="min-w-0">
        <Tooltip delayDuration={150}>
          <TooltipTrigger asChild>
            <span className="cursor-help underline decoration-dotted decoration-foreground/25 underline-offset-4">{f.t}</span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[260px] text-xs leading-relaxed">{f.tip}</TooltipContent>
        </Tooltip>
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


/** What the Studio does today, checked against main on 25 Nov 2026. Every plan, Growth included (no plan gate on /my-studio). */
const STUDIO: Feature[] = [
  { t: "Go live on YouTube, Facebook and more", tip: "Your MilitaryVoices page and YouTube, plus other sites with a stream key, like Facebook, LinkedIn or Twitch." },
  { t: "Scenes and layouts", tip: "Up to 9 scenes, each with its own layout. Switch between them with one click while you're live." },
  { t: "Your logo, your background", tip: "Up to 6 logos in the corner you pick, and a background color or your own picture." },
  { t: "Banners on screen", tip: "Up to 10 ready-made banners: show one for as long as you like, or for a set number of seconds." },
  { t: "Intro and outro videos", tip: "Play your opening and closing videos with one click, in the recording and on the stream." },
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
const STUDIO_SOON: string[] = ["a scrolling ticker", "sounds and a music bed", "a background for each scene", "Starting soon, Be right back and countdown cards"];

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
        <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground"><span className="font-semibold text-foreground">Coming soon:</span> {STUDIO_SOON.join(", ")}.</p>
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

/** Organizations: no price, "Contact us" opens a short form (the pick) rather than a mailto. */
function Enterprise({ onContact }: { onContact: () => void }) {
  const lines: Feature[] = [
    { t: "Your event or convention, produced and streamed", tip: "We run the show: the studio, the stream and the hand-offs, live to your audience wherever they watch." },
    { t: "An on-site camera crew", tip: "Our crew films on the floor and streams straight through MilitaryVoices." },
    { t: "The platform, licensed to you", tip: "Live streaming, podcast distribution, social posting and creators, under one agreement." },
    { t: "Creators and influencers for your event", tip: "Military and veteran creators who host, cover and share your event." },
  ];
  return (
    <section className="mt-5" data-testid="plan-card-enterprise">
      <div className="flex flex-col gap-5 rounded-3xl bg-[#000741] p-6 text-white sm:p-8 md:flex-row md:items-center">
        <div className="min-w-0 md:w-64 md:shrink-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-white/70"><Building2 className="h-4 w-4 text-[#F0A71F]" /> Organizations</p>
          <p className="mt-2 text-3xl font-bold tracking-tight" style={HEADLINE_FONT}>Let's talk</p>
          <p className="mt-1 text-sm text-white/70">For events, conventions and organizations.</p>
        </div>
        <ul className="grid flex-1 gap-x-6 gap-y-2 text-sm text-white/90 sm:grid-cols-2">
          {lines.map((f) => (
            <li key={f.t} className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#F0A71F]" />
              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild><span className="cursor-help underline decoration-dotted decoration-white/30 underline-offset-4">{f.t}</span></TooltipTrigger>
                <TooltipContent className="max-w-[260px] text-xs leading-relaxed">{f.tip}</TooltipContent>
              </Tooltip>
            </li>
          ))}
        </ul>
        <Button onClick={onContact} className="shrink-0 rounded-full bg-[#F0A71F] px-6 text-[#000741] hover:bg-[#f5b947]" data-testid="plan-enterprise-contact">Contact us</Button>
      </div>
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

export default function Pricing() {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  // Back from signing in (pricingReturn.ts): the plan, monthly or yearly, and add-on they had chosen, put back.
  const [back] = useState(returnedChoice);
  const [yearly, setYearly] = useState(back?.interval === "year");
  const [withDiscovery, setWithDiscovery] = useState<Record<string, boolean>>(back?.addons.includes("discovery") ? { [back.plan]: true } : {});
  // A code from "Have a code?" (ALEX): the plan alone, so the add-ons wait until the plan starts.
  const [typed, setCode] = useState("");
  // Already on a paid plan (Andrew, 23 Dec: he signed in from here, was told "Press Choose Scale to check out", and the
  // checkout refused). Plans are changed in Plan & billing, so the buttons go there and the code box (new plans only) goes.
  const { data: sess } = useQuery<{ email: string } | null>({ queryKey: ["/api/host/session"], queryFn: getQueryFn({ on401: "returnNull" }), retry: false, staleTime: 60_000 });
  const { data: features } = useQuery<{ plan: { key: string; name: string; comp?: boolean; status: string } | null } | null>({ queryKey: ["/api/host/features"], queryFn: getQueryFn({ on401: "returnNull" }), retry: false, enabled: !!sess?.email });
  const mine = features?.plan && ["active", "trialing", "past_due"].includes(features.plan.status) ? features.plan : null;
  const code = mine ? "" : typed;
  // /pricing#production (Andrew via PM, 19 Dec): from "Upgrade" on Intro & outro. Production starts ticked on the Pro
  // card, and that card is brought into view, so the add-on they came for is the first thing they see.
  const [wantsProduction] = useState(() => typeof window !== "undefined" && window.location.hash === "#production");
  const [withProduction, setWithProduction] = useState(wantsProduction || !!back?.addons.includes("production"));
  const testing = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("test");
  const disc = ADDONS.discovery;
  const prod = ADDONS.production;
  const [contact, setContact] = useState(typeof window !== "undefined" && new URLSearchParams(window.location.search).has("contact"));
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

  async function go(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast({ title: "Checkout didn't open", description: (e as Error).message || "Try again in a moment.", variant: "destructive" });
      setBusy(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <NavBar />
      <header className="bg-[#000741] text-white">
        <div className="mx-auto max-w-5xl px-4 py-12 text-center sm:px-6">
          <h1 className="text-balance text-4xl font-bold tracking-tight sm:text-5xl" style={HEADLINE_FONT}>Military and veteran plans</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        <div className="mb-4 flex justify-center">
          <div className="inline-flex rounded-full border border-border bg-card p-1 text-sm font-semibold" role="tablist" aria-label="Billing">
            <button type="button" role="tab" aria-selected={!yearly} onClick={() => setYearly(false)} className={`tap-44 rounded-full px-4 py-1.5 ${!yearly ? "bg-[#053877] text-white" : "text-muted-foreground hover:text-foreground"}`} data-testid="billing-monthly">Monthly</button>
            <button type="button" role="tab" aria-selected={yearly} onClick={() => setYearly(true)} className={`tap-44 rounded-full px-4 py-1.5 ${yearly ? "bg-[#053877] text-white" : "text-muted-foreground hover:text-foreground"}`} data-testid="billing-yearly">
              Yearly <span className={yearly ? "text-[#F0A71F]" : "text-emerald-700 dark:text-emerald-400"}>2 months free</span>
            </button>
          </div>
        </div>
        <div className="mb-8">
          {!mine && <PromoCodeField onChange={setCode} />}
        </div>

        <div className="mx-auto grid max-w-5xl gap-5 md:grid-cols-3">
          {/* Growth: everything that costs us pennies, free for good. */}
          <div className="relative flex flex-col rounded-3xl border border-border bg-card p-6 shadow-sm" data-testid="plan-card-growth">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground"><Coins className="h-4 w-4 text-emerald-600" /> Growth</p>
            <p className="mt-3 text-4xl font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>Free<span className="text-base font-medium text-muted-foreground"> forever</span></p>
            <p className="mt-1 text-sm font-semibold text-foreground">Your first episode of clips on us</p>
            <ul className="mt-4 flex-1 space-y-2 text-sm text-foreground/85">{GROWTH.map((f) => <Line key={f.t} f={f} />)}</ul>
            <Link href="/host/dashboard?start">
              <Button variant="outline" className="mt-6 w-full gap-2 rounded-full" data-testid="plan-growth-start">Start with Growth</Button>
            </Link>
          </div>

          {Object.values(PLANS).map((p) => {
            const popular = "popular" in p && p.popular;
            const picked = back?.plan === p.key;
            // One plan stands out: the one they picked, or else the best value.
            const ringed = back ? picked : popular;
            const quarterly = QUARTERLY_ONLY.includes(p.key);
            const showYearly = yearly && !quarterly;
            const addDisc = !quarterly && !yearly && !code && !mine && !!withDiscovery[p.key];
            const addProd = quarterly && withProduction && !code && !mine;
            return (
              <div key={p.key} className={`relative flex flex-col rounded-3xl border bg-card p-6 shadow-sm ${ringed ? "border-[#053877] ring-2 ring-[#053877]/15" : "border-border"}`} data-testid={`plan-card-${p.key}`}>
                {popular && <span className="absolute -top-3 left-6 rounded-full bg-[#053877] px-3 py-1 text-xs font-semibold text-white">Best value</span>}
                <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground"><Coins className="h-4 w-4 text-[#F0A71F]" /> {p.name}</p>
                {showYearly ? (
                  <>
                    <p className="mt-3 text-4xl font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>{cents(Math.round(p.yearCents / 12))}<span className="text-base font-medium text-muted-foreground"> /month</span></p>
                    <p className="mt-1 text-xs text-muted-foreground"><span className="line-through">{cents(p.cents * 12)}</span> {cents(p.yearCents)} billed yearly, all {(p.credits * 12).toLocaleString()} credits at once</p>
                  </>
                ) : (
                  <>
                    <p className="mt-3 text-4xl font-bold tracking-tight text-foreground" style={HEADLINE_FONT}>{cents(p.cents)}<span className="text-base font-medium text-muted-foreground"> /month</span></p>
                    {quarterly && <p className="mt-1 text-xs text-muted-foreground" data-testid="plan-pro-quarterly">Paid every 3 months: {cents("quarterCents" in p ? p.quarterCents : p.cents * 3)}, with all {(p.credits * 3).toLocaleString()} credits at once</p>}
                    <p className="mt-1 text-sm font-semibold text-foreground">Everything in {p.key === "pro" ? "Scale" : "Growth"}, plus</p>
                  </>
                )}
                <ul className="mt-4 flex-1 space-y-2 text-sm text-foreground/85">{(PLAN_FEATURES[p.key] ?? []).map((f) => <Line key={f.t} f={f} />)}</ul>

                {quarterly ? (
                  /* Production: its own subscription, so it can stop while Pro carries on. */
                  <label id="production" className={`mt-5 flex scroll-mt-24 items-start gap-2.5 rounded-2xl border p-3 text-sm ${code || mine ? "border-dashed border-border opacity-70" : "cursor-pointer border-[#F0A71F]/60 bg-[#F0A71F]/[0.08]"}`} data-testid="plan-pro-production">
                    <Checkbox checked={addProd} disabled={!!code || !!mine} onCheckedChange={(v) => setWithProduction(v === true)} className="mt-0.5 border-[#b36b00] data-[state=checked]:bg-[#b36b00] data-[state=checked]:text-white" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 font-semibold text-[#8a5200] dark:text-[#F0A71F]">+ {prod.name} {cents(prod.cents)}/mo</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{mine ? "You'll find add-ons in Plan & billing." : code ? "Your code covers the plan on its own. Add this later in Plan & billing." : <>Paid every 3 months ({cents(prod.quarterCents)}), on its own, so you can stop it and keep Pro. Up to 2 episodes a week, up to 60 minutes each: we add the intro, outro and music, a guest card, and four clips. Nothing posts until you've seen it.</>}</span>
                    </span>
                  </label>
                ) : (
                <label className={`mt-5 flex items-start gap-2.5 rounded-2xl border p-3 text-sm ${yearly || code || mine ? "border-dashed border-border opacity-70" : "cursor-pointer border-[#F0A71F]/60 bg-[#F0A71F]/[0.08]"}`} data-testid={`plan-${p.key}-discovery`}>
                  <Checkbox checked={addDisc} disabled={yearly || !!code || !!mine} onCheckedChange={(v) => setWithDiscovery((w) => ({ ...w, [p.key]: v === true }))} className="mt-0.5 border-[#b36b00] data-[state=checked]:bg-[#b36b00] data-[state=checked]:text-white" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 font-semibold text-[#8a5200] dark:text-[#F0A71F]">
                      <Compass className="h-3.5 w-3.5 shrink-0" /> + Discovery Pro {cents(disc.cents)}/mo
                      <Tooltip delayDuration={150}>
                        <TooltipTrigger asChild>
                          <button type="button" onClick={(e) => e.preventDefault()} aria-label="What is Discovery Pro?" className="tap-44 text-[#8a5200]/70 hover:text-[#8a5200] dark:text-[#F0A71F]/80 dark:hover:text-[#F0A71F]" data-testid="plan-discovery-info"><Info className="h-3.5 w-3.5" /></button>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-[280px] text-xs leading-relaxed">Search 800M+ creator profiles on Instagram, YouTube, TikTok, X and Twitch. Filter for military and veteran creators by topic, branch and audience, see their real reach, and get their email to invite them as a guest, partner or sponsor. Verified creators is included. Discovery Pro comes with Pro.</TooltipContent>
                      </Tooltip>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground [text-wrap:pretty]">{mine ? "You'll find add-ons in Plan & billing." : code ? "Your code covers the plan on its own. Add this later in Plan & billing." : yearly ? "Monthly only: add it on a monthly plan, or later." : `Find guests, partners and sponsors among 800M+ creators. ${disc.searches} searches, ${disc.lookups} full profiles and ${disc.reveals} contact emails a month.`}</span>
                  </span>
                </label>

                )}

                {picked && !mine && features !== undefined && <p className="mt-4 text-center text-sm font-semibold text-foreground" role="status" data-testid="plan-signed-in"><span className="block">You're signed in.</span> Press Choose {p.name} to check out.</p>}
                {mine && (back ? picked : mine.key === p.key) && <p className="mt-4 text-center text-sm font-semibold text-foreground" role="status" data-testid="plan-already">You're already on {mine.name}.</p>}
                {mine ? (
                  <Button asChild id={`choose-${p.key}`} className={`mt-4 h-auto min-h-10 w-full whitespace-normal rounded-full py-2.5 ${ringed ? "bg-[#053877] text-white hover:bg-[#0a4a99]" : ""}`} variant={ringed ? "default" : "outline"} data-testid={`plan-${p.key}-billing`}>
                    <Link href="/host/dashboard/billing">{mine.key === p.key || mine.comp ? "See your plan" : "Change your plan"}</Link>
                  </Button>
                ) : (
                <Button
                  id={`choose-${p.key}`}
                  onClick={() => void go(p.key, () => startPlanCheckout(p.key, quarterly ? "quarter" : yearly ? "year" : "month", addProd ? ["production"] : addDisc ? ["discovery"] : []))}
                  disabled={busy !== null}
                  className={`mt-4 h-auto min-h-10 w-full gap-2 whitespace-normal rounded-full py-2.5 [text-wrap:balance] ${ringed ? "bg-[#053877] text-white hover:bg-[#0a4a99]" : ""}`}
                  variant={ringed ? "default" : "outline"}
                >
                  {busy === p.key && <Loader2 className="h-4 w-4 animate-spin" />}
                  {quarterly ? `Choose ${p.name} · ${cents("quarterCents" in p ? p.quarterCents : 0)} every 3 months` : `Choose ${p.name}${yearly ? " yearly" : ""}`}{addDisc ? ` · ${cents(p.cents + disc.cents)}/mo` : ""}{addProd ? ` + ${prod.name}` : ""}
                </Button>
                )}
                <AfterFreeDays code={code} plan={p.key} yearly={yearly} />
                {addDisc && <p className="mt-2 text-center text-xs text-muted-foreground" data-testid={`plan-${p.key}-discovery-note`}>{p.name} {cents(p.cents)} + Discovery Pro {cents(disc.cents)}, on one payment.</p>}
                {addProd && <p className="mt-2 text-center text-xs text-muted-foreground" data-testid="plan-pro-production-note">On one payment page: Pro, {cents("quarterCents" in p ? p.quarterCents : 0)}, and Production, {cents(prod.quarterCents)}, together {cents(("quarterCents" in p ? p.quarterCents : 0) + prod.quarterCents)} every 3 months. Want to stop just one? Write to us.</p>}
              </div>
            );
          })}
        </div>

        <Enterprise onContact={() => setContact(true)} />
        <ContactDialog open={contact} setOpen={setContact} />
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

        {/* Discovery Pro on its own. */}
        <section id="discovery" className="mx-auto mt-14 max-w-3xl scroll-mt-24">
          <div className="flex flex-col gap-4 rounded-3xl border border-[#F0A71F]/50 bg-[#F0A71F]/[0.06] p-6 sm:flex-row sm:items-center" data-testid="addon-discovery">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-lg font-bold text-foreground" style={HEADLINE_FONT}><Compass className="h-5 w-5 text-[#b36b00]" /> {disc.name} <span className="text-base font-semibold text-muted-foreground">· {cents(disc.cents)}/month</span></p>
              <p className="mt-1 text-sm text-muted-foreground">{disc.blurb} Search 800M+ creator profiles on Instagram, YouTube, TikTok, X and Twitch. It comes with Pro; on Scale, add it above in one payment, or here. Verified creators comes with Pro too, or is {cents(ADDONS.verified.cents)}/month on its own.</p>
              <ul className="mt-2 space-y-1 text-sm text-foreground/85">
                {disc.features.map((f) => <li key={f} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#b36b00]" /> {f}</li>)}
              </ul>
            </div>
            <Button onClick={() => void go("discovery", () => startAddonCheckout("discovery"))} disabled={busy !== null} variant="outline" className="shrink-0 gap-2 rounded-full border-[#b36b00]/50" data-testid="addon-discovery-buy">
              {busy === "discovery" && <Loader2 className="h-4 w-4 animate-spin" />} Add Discovery Pro
            </Button>
          </div>
        </section>

        {/* Everything about credits, folded away until someone wants it. */}
        <details open className="group mx-auto mt-10 max-w-3xl rounded-3xl border border-border bg-card p-6" data-testid="pricing-how-credits">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-foreground">
            <span className="flex items-center gap-2"><Info className="h-4 w-4 text-[#053877]" /> How credits work</span>
            <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-4 grid gap-6 text-sm md:grid-cols-2">
            <div>
              <p className="font-semibold text-foreground">What an episode uses</p>
              <p className="mt-1 text-muted-foreground">Every clip in every shape, plus the clean episode. You choose when you start Pōstify.</p>
              <ul className="mt-3 divide-y divide-border">
                {EXAMPLES.map((e) => (
                  <li key={e.label} className="flex items-center justify-between py-2">
                    <span className="text-foreground/85">{e.label}</span>
                    <span className="font-semibold tabular-nums text-foreground">{e.credits} credits</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-semibold text-foreground">Your limit, your call</p>
              <p className="mt-1 text-muted-foreground">When your month's credits run out, Pōstify keeps going with extra credits on your next bill. You choose how far: no extras, or up to $10, $20, $50 or $100 a month ($20 unless you change it).</p>
              <ul className="mt-3 space-y-1.5 text-muted-foreground">
                {["Unused credits carry over while you're on a plan (beta).", "Update your card or cancel any time, in one click.", "Your originals are never changed or replaced.", "Episodes up to 90 minutes each."].map((t) => (
                  <li key={t} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> {t}</li>
                ))}
              </ul>
            </div>
          </div>
        </details>
      </main>
      <SiteFooter />
    </div>
  );
}
