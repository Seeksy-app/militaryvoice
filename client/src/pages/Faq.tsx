import { useEffect, useState } from "react";
import { Link } from "wouter";
import { HelpSearch, askAlex } from "@/components/HelpSearch";
import { NavBar } from "@/components/NavBar";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Mic2, Podcast, Rocket, ArrowRight, Mail, ArrowLeft } from "lucide-react";
import { SiteFooter } from "@/components/SiteFooter";
import { IconTile } from "@/components/ui/icon-tile";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

interface QA {
  q: string;
  a: React.ReactNode;
  /** The anchor when it isn't the question's own words: a renamed question keeps its old address. */
  id?: string;
}

const anchor = (it: QA) => it.id ?? faqSlug(it.q);

/** The anchor for a question: the words, lower-case, dashed. Search links land on it. */
export function faqSlug(q: string): string {
  return q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export default function Faq() {
  const L = ({ href, children }: { href: string; children: React.ReactNode }) => (
    <Link href={href} className="text-primary underline-offset-2 hover:underline">{children}</Link>
  );

  // The platform FAQ (PM, 22 Dec): what podcasters ask most, answered from the help articles. No Radio, no Marathon.
  // Most asked first in each group (UI/UX); reorder from the Ask Alex question log once it has a few weeks in it.
  const start: QA[] = [
    {
      q: "What does it cost?",
      a: (
        <>
          Your Social Bio Link, podcast hosting and Ask my show are free, always, on the free Growth plan. Your first Pōstify episode is
          free too. For more clips each month there are two plans: Scale is $19.95 a month with 30 credits, and Pro is $49 a
          month, paid every three months ($147), with 90 credits. You can cancel any time. See <L href="/pricing">Pricing</L>.
        </>
      ),
    },
    {
      q: "Do I need a password?",
      a: (
        <>
          No. Each time you sign in, we email a 6-digit code to you. Your email is your account, so use the same one each time
          you come back. See <L href="/help/account">Your account</L>.
        </>
      ),
    },
    {
      q: "How do I get help?",
      a: (
        <>
          Search the help, or press Ask Alex. If Alex can't answer, we email you the answer, and it opens in your chat the next
          time you're here. You can also email hello@militaryvoices.ai. See <L href="/help">Help center</L>.
        </>
      ),
    },
    {
      q: "Can my co-host or my team use my account?",
      a: (
        <>
          Your co-hosts don't need an account. They join your studio on your invite link, the same way a guest does. Separate
          logins for a team aren't here yet: an account belongs to one email address. See <L href="/help/account">Your account</L>.
        </>
      ),
    },
    {
      q: "I deleted something by mistake. Can I get it back?",
      a: (
        <>
          Yes, for 15 days. Press your photo at the top right, then Recently deleted, and press Put it back. It comes back just
          as it was. See <L href="/help/account">Your account</L>.
        </>
      ),
    },
  ];

  const making: QA[] = [
    {
      q: "How do I record with a guest?",
      a: (
        <>
          Open Studio in your dashboard and press Enter studio. Press Invite guests to copy your link and send it. Your guest
          doesn't need an account: they open the link, type their name and join. What you record lands in your Library. See{" "}
          <L href="/help/studio">Your studio</L>.
        </>
      ),
    },
    {
      q: "How do I go live on my own YouTube channel?",
      a: (
        <>
          Connect your channel once: on Studios, press Connections, pick YouTube and press Connect YouTube. YouTube has to turn on
          live streaming for your channel first, which can take up to a day, so do it before your first show. Then press Go live
          + record in your studio. See <L href="/help/youtube">Going out live</L>.
        </>
      ),
    },
    {
      q: "What is Pōstify, and what are credits?",
      a: (
        <>
          Pōstify turns an episode into short clips with captions, in tall, square and wide shapes, plus a clean episode. Credits
          pay for that work: an episode is 8 credits on Scale and 12 on Pro, and your first episode is free. Credits you buy
          don't run out. See <L href="/help/credits">What uses credits</L>.
        </>
      ),
    },
  ];

  const growing: QA[] = [
    {
      q: "Can you host my podcast?",
      a: (
        <>
          Yes, for free. We keep your show's feed, the one web address every podcast app reads. You give it to Apple Podcasts and
          Spotify once. After that, each episode you publish reaches them by itself, usually within the hour. See{" "}
          <L href="/help/podcast">Your podcast</L>.
        </>
      ),
    },
    {
      q: "How do I move my show here from another host?",
      a: (
        <>
          On your Podcast screen, paste your current feed address and your episodes come over. At your old host, turn on the
          redirect to your new MilitaryVoices feed, then press Check the redirect here. Apple and Spotify follow within a few
          days, and nobody has to subscribe again. See <L href="/help/podcast">Your podcast</L>.
        </>
      ),
    },
    {
      q: "What is a Social Bio Link?",
      id: "what-is-a-smartlink",
      a: (
        <>
          Your own free page at militaryvoices.io/your-name (it used to be called SmartLink): your podcast, your links, and a way for listeners to reach you. It
          comes with a free website for your show, where your episodes appear by themselves. See <L href="/help/smartlink">Social Bio Link</L>.
        </>
      ),
    },
    {
      q: "How do I put my show on the Events calendar?",
      a: (
        <>
          On your Podcast screen, press the calendar with a plus beside an episode or a recording you have scheduled. Check the
          title and the words, then press Add. It goes on Events with one button: Listen, Watch or See the show. Nobody signs up,
          and we send no emails. See <L href="/help/podcast">Your podcast</L>.
        </>
      ),
    },
  ];

  const showAll = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("all");
  // A link to one question (#its-slug) opens it and scrolls to it.
  const [open, setOpen] = useState<string>(() => (typeof window !== "undefined" ? window.location.hash.slice(1) : ""));
  useEffect(() => {
    const onHash = () => setOpen(window.location.hash.slice(1));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => document.getElementById(open)?.scrollIntoView({ block: "center" }), 60);
    return () => clearTimeout(t);
  }, [open]);

  const Group = ({ id, icon: Icon, title, items }: { id: string; icon: typeof Mic2; title: string; items: QA[] }) => (
    <section id={id} className="scroll-mt-20">
      <div className="mb-4 flex items-center gap-3">
        <IconTile icon={Icon} />
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl" style={HEADLINE_FONT}>
          {title}
        </h2>
      </div>
      {/* ?all lays every answer open: what scripts/build-help-kb.mjs reads for Alex. */}
      {showAll ? (
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
          {items.map((item) => (
            <div key={item.q}><h3 className="font-semibold">{item.q}</h3><div className="mt-1 text-sm leading-relaxed text-muted-foreground">{item.a}</div></div>
          ))}
        </div>
      ) : (
      <Accordion type="single" collapsible value={items.some((it) => anchor(it) === open) ? open : undefined} onValueChange={(v) => setOpen(v ?? "")} className="overflow-hidden rounded-2xl border border-border bg-card">
        {items.map((item, i) => (
          <AccordionItem key={item.q} id={anchor(item)} value={anchor(item)} className="scroll-mt-24 border-border px-5 last:border-b-0">
            <AccordionTrigger className="py-4 text-left text-base font-semibold hover:no-underline" data-testid={`faq-${id}-${i}`}>
              {item.q}
            </AccordionTrigger>
            <AccordionContent className="pb-5 text-sm leading-relaxed text-muted-foreground">{item.a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      )}
    </section>
  );

  return (
    <div className="min-h-screen">
      <NavBar />

      <section className="bg-[#04102b] text-white">
        <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <Link href="/help" className="inline-flex items-center gap-1.5 text-sm font-medium text-white/70 hover:text-white" data-testid="link-help-back">
            <ArrowLeft className="h-4 w-4" /> All help
          </Link>
          <p className="mt-6 text-xs font-semibold uppercase tracking-[0.2em] text-[#F0A71F]">Help · FAQ</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl" style={HEADLINE_FONT} data-testid="text-faq-title">
            Questions, answered.
          </h1>
          <p className="mt-3 max-w-2xl text-base text-white/75 sm:text-lg">
            What podcasters ask us most. Search, or jump to a section.
          </p>
          <div className="mt-6 text-left"><HelpSearch compact /></div>
          {/* Plain links, no pills (UI/UX). */}
          {/* Plain links on navy (UI/UX): white/80, white on hover, underline on focus, a thin dot between. Each link stays
              whole; phones drop the dots and wrap with a plain gap, so no line ends or starts on a dot. */}
          <nav className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-medium sm:gap-x-0" aria-label="FAQ sections">
            {[
              ["#start", "Getting started"],
              ["#making", "Making your show"],
              ["#growing", "Growing it"],
            ].map(([href, label], i, all) => (
              <span key={href} className="inline-flex items-center whitespace-nowrap">
                <a href={href} className="rounded-sm text-white/80 underline-offset-4 hover:text-white focus-visible:text-white focus-visible:underline focus-visible:outline-none">{label}</a>
                {i < all.length - 1 && <span className="hidden px-3 text-white/30 sm:inline" aria-hidden>·</span>}
              </span>
            ))}
          </nav>
        </div>
      </section>

      <div className="mx-auto flex max-w-4xl flex-col gap-12 px-4 py-14 sm:px-6">
        <Group id="start" icon={Rocket} title="Getting started" items={start} />
        <Group id="making" icon={Mic2} title="Making your show" items={making} />
        <Group id="growing" icon={Podcast} title="Growing it" items={growing} />

        <section className="rounded-2xl border border-border bg-muted/40 p-6 sm:p-8">
          {/* One row at lg (text, then Ask Alex, Email us, Start free); stacked and wrapping below that (UI/UX). */}
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 lg:flex-1">
              <h2 className="text-lg font-bold tracking-tight" style={HEADLINE_FONT}>
                Still have a question?
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ask Alex, or email{" "}
                <a href="mailto:hello@militaryvoices.ai" className="text-primary underline-offset-2 hover:underline">
                  hello@militaryvoices.ai
                </a>{" "}
                and someone will get back to you as soon as possible.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap">
              <Button type="button" onClick={() => askAlex()} className="gap-2 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid="faq-ask-alex">
                <img src="/alex.jpg" alt="" className="-ml-1.5 h-6 w-6 rounded-full object-cover ring-2 ring-white/30" /> Ask Alex
              </Button>
              <a href="mailto:hello@militaryvoices.ai">
                <Button variant="outline" className="gap-1.5 rounded-full">
                  <Mail className="h-4 w-4" /> Email us
                </Button>
              </a>
              {/* The footer's gold Start free (UI/UX). */}
              <Link href="/host/dashboard?start" className="inline-flex h-10 items-center gap-1.5 rounded-[8px] bg-[#F0A71F] px-5 text-sm font-bold text-[#1a1200] transition-colors hover:bg-[#e09a10] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/60" data-testid="faq-start">
                Start free<ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
          </div>
        </section>
      </div>
    <SiteFooter />
    </div>
  );
}
