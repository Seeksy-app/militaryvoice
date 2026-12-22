import { Link } from "wouter";
import { ArrowRight, ExternalLink, Youtube, Handshake, Clapperboard, Globe, CreditCard, Wand2 } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { HelpSearch, askAlex } from "@/components/HelpSearch";
import { useRadioSwitch } from "@/lib/radioSwitch";
import { HELP_INDEX, HELP_CATEGORIES, type HelpCategory, type HelpEntry } from "@/lib/helpIndex";
import { IconTile } from "@/components/ui/icon-tile";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

const CATEGORY_ICON: Record<HelpCategory, typeof Youtube> = {
  create: Clapperboard,
  postify: Wand2,
  youtube: Youtube,
  grow: Globe,
  account: CreditCard,
  sponsors: Handshake,
};

/** The articles people open most. Kept by hand, in the order they get asked. */
const MOST_ASKED = [
  "Record and go live in your studio",
  "Get your podcast into Apple Podcasts and Spotify",
  "Edit an episode in Pōstify",
  "Connect your YouTube channel",
  "Invite a guest to your studio",
  "Move your podcast here, or away, with a 301",
  "Change or cancel your plan",
  "Sign in to your dashboard",
]

/** A help article opens here. The dashboard and the rest open in a new tab, so the help stays put. */
function HelpLink({ e, className, children }: { e: HelpEntry; className: string; children: React.ReactNode }) {
  return e.href.startsWith("/help/") || e.href.startsWith("/faq") ? (
    <Link href={e.href} className={className} data-testid={`help-link-${e.href}`}>{children}</Link>
  ) : (
    <a href={e.href} target="_blank" rel="noreferrer" className={className} data-testid={`help-link-${e.href}`}>{children}</a>
  );
}

/**
 * The help, in one place, laid out like a knowledge base: a dark band with
 * the search in it, the articles people open most, then a shelf for each
 * part of the day with its articles listed. Alex at the bottom for the rest.
 */
export default function HelpIndex() {
  // The Radio article is off the shelf while the station is on a break (14 Dec).
  const radioOn = useRadioSwitch() === "on";
  const index = radioOn ? HELP_INDEX : HELP_INDEX.filter((e) => e.href !== "/help/booth");
  const mostAsked = MOST_ASKED.map((t) => index.find((e) => e.title === t)).filter((e): e is HelpEntry => !!e);
  return (
    <div className="min-h-screen bg-background">
      <NavBar />

      {/* The band: one question, one box. */}
      <section className="bg-[#04102b] text-white">
        <div className="mx-auto w-full max-w-4xl px-4 py-14 text-center sm:px-6 sm:py-20">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#F0A71F]">Help</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl" style={HEADLINE_FONT}>How can we help?</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-white/75">
            Search the help, or ask Alex. She answers now, and when she can't, someone will get back to you as soon as possible.
          </p>
          <div className="mt-8 text-left">
            <HelpSearch autoFocus />
          </div>
        </div>
      </section>

      <main className="mx-auto w-full max-w-5xl px-4 sm:px-6">
        {/* What people open most */}
        <section className="py-12 sm:py-14">
          <h2 className="text-center text-2xl font-bold tracking-tight sm:text-3xl" style={HEADLINE_FONT}>Most asked</h2>
          <ul className="mx-auto mt-8 grid max-w-3xl gap-x-12 gap-y-4 sm:grid-cols-2">
            {mostAsked.map((e) => (
              <li key={e.title}>
                {/* The arrow rides with the last word, so a two-line title doesn't leave it floating at the far right (UI/UX). */}
                <HelpLink e={e} className="group text-base font-semibold text-foreground hover:text-[#053877] dark:hover:text-[#8fb5e8]">
                  {e.title.split(" ").slice(0, -1).join(" ")}{" "}
                  <span className="whitespace-nowrap">
                    {e.title.split(" ").slice(-1)[0]}
                    {e.href.startsWith("/help/") || e.href.startsWith("/faq") ? <ArrowRight className="ml-1.5 inline-block h-4 w-4 align-[-2px] text-muted-foreground transition-transform group-hover:translate-x-0.5" /> : <ExternalLink className="ml-1.5 inline-block h-3.5 w-3.5 align-[-1px] text-muted-foreground" />}
                  </span>
                </HelpLink>
              </li>
            ))}
          </ul>
        </section>

        {/* A shelf for each part of the day */}
        <section className="border-t border-border py-12 sm:py-14">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {HELP_CATEGORIES.map((c) => {
              const Icon = CATEGORY_ICON[c.key];
              const items = index.filter((e) => e.category === c.key && !e.faq);
              const faqCount = index.filter((e) => e.category === c.key && e.faq).length;
              return (
                <div key={c.key} className="flex flex-col rounded-3xl border border-border bg-card p-6" data-testid={`help-category-${c.key}`}>
                  <div className="flex items-center gap-3">
                    <IconTile icon={Icon} />
                    <div>
                      <h3 className="text-lg font-bold leading-tight" style={HEADLINE_FONT}>{c.title}</h3>
                      <p className="text-xs text-muted-foreground">{items.length} {items.length === 1 ? "article" : "articles"}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">{c.blurb}</p>
                  <ul className="mt-4 flex flex-col divide-y divide-border border-t border-border">
                    {items.map((e) => (
                      <li key={e.title}>
                        <HelpLink e={e} className="group flex items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground hover:text-[#053877] dark:hover:text-[#8fb5e8]">
                          <span>{e.title}</span>
                          {e.href.startsWith("/help/") || e.href.startsWith("/faq") ? <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" /> : <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                        </HelpLink>
                      </li>
                    ))}
                    {faqCount > 0 && (
                      <li>
                        <Link href={`/faq#${c.key === "youtube" || c.key === "grow" ? "growing" : c.key === "create" || c.key === "postify" ? "making" : "start"}`} className="group flex items-center justify-between gap-3 py-2.5 text-sm font-medium text-[#053877] hover:underline dark:text-[#8fb5e8]">
                          <span>{faqCount} more in the FAQ</span>
                          <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
                        </Link>
                      </li>
                    )}
                  </ul>
                </div>
              );
            })}

            {/* Alex, on the shelf with the rest: on a wide screen, the whole last row. */}
            <div className="flex flex-col justify-between rounded-3xl bg-[#04102b] p-6 text-white lg:col-span-3 lg:flex-row lg:items-center lg:gap-8" data-testid="help-category-alex">
              <div>
                <img src="/alex.jpg" alt="Alex" className="h-14 w-14 rounded-full object-cover ring-4 ring-[#F0A71F]/40" />
                <h3 className="mt-4 text-lg font-bold leading-tight" style={HEADLINE_FONT}>Didn't find it? Ask Alex.</h3>
                <p className="mt-2 text-sm text-white/75">She knows the site and your dashboard. When she can't answer, someone will get back to you as soon as possible.</p>
              </div>
              <button type="button" onClick={() => askAlex()} className="mt-5 shrink-0 rounded-full bg-[#F0A71F] lg:mt-0 px-5 py-2.5 text-sm font-semibold text-[#1a1200] hover:brightness-105" data-testid="help-ask-alex-bottom">Ask Alex</button>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
