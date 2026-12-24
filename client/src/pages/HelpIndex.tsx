import { Link } from "wouter";
import { ArrowRight, ExternalLink, Mic2, Podcast, Rocket } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { HelpSearch } from "@/components/HelpSearch";
import { HelpClosing } from "@/components/HelpClosing";
import { HELP_INDEX, type HelpEntry } from "@/lib/helpIndex";
import { HELP_GUIDES } from "@/lib/helpGuides";
import { HELP_SECTIONS, type HelpSection } from "@/lib/helpSections";
import { helpShown, useHiddenScreens } from "@/lib/hiddenScreens";
import { IconTile } from "@/components/ui/icon-tile";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;
// The FAQ's icons for the same three sections (Faq.tsx).
const ICON: Record<HelpSection, typeof Rocket> = { start: Rocket, making: Mic2, growing: Podcast };

const inHelp = (href: string) => href.startsWith("/help/") || href.startsWith("/faq");

/** A help article opens here. The dashboard and the rest open in a new tab, so the help stays put. */
function HelpLink({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  return inHelp(href) ? (
    <Link href={href} className={className} data-testid={`help-link-${href}`}>{children}</Link>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={className} data-testid={`help-link-${href}`}>{children}</a>
  );
}

const ROW = "group flex items-center justify-between gap-3 px-5 py-3.5 text-[15px] font-medium text-foreground hover:text-[#053877] dark:hover:text-[#8fb5e8]";

/**
 * The help, laid out like the FAQ (22 Dec): the navy band with the search and the three section links, then the FAQ's
 * three sections. Each one leads with its step-by-step articles (the help template), then the older reference pages,
 * then a link to that section of the FAQ. The FAQ's closing box at the foot. Event-day pages are found by search only.
 */
export default function HelpIndex() {
  const shown = helpShown(useHiddenScreens().hidden);
  return (
    <div className="min-h-screen bg-background">
      <NavBar />

      <section className="bg-[#04102b] text-white">
        <div className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6 sm:py-16">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#F0A71F]">Help</p>
          <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl" style={HEADLINE_FONT} data-testid="text-help-title">How can we help?</h1>
          <p className="mt-3 max-w-2xl text-base text-white/75 sm:text-lg">Step-by-step help for every part of your show. Search, or jump to a section.</p>
          <div className="mt-6 text-left"><HelpSearch autoFocus /></div>
          {/* The FAQ's plain links on navy: no pills; phones get a 2×2 grid without dots, so FAQ never dangles alone on a line of its own (PM). */}
          <nav className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2 text-sm font-medium sm:flex sm:items-center sm:gap-x-0" aria-label="Help sections">
            {[...HELP_SECTIONS.map((s) => [`#${s.key}`, s.title]), ["/faq", "FAQ"]].map(([href, label], i, all) => (
              <span key={href} className="inline-flex items-center whitespace-nowrap">
                {href.startsWith("#")
                  ? <a href={href} className="rounded-sm text-white/80 underline-offset-4 hover:text-white focus-visible:text-white focus-visible:underline focus-visible:outline-none">{label}</a>
                  : <Link href={href} className="rounded-sm text-white/80 underline-offset-4 hover:text-white focus-visible:text-white focus-visible:underline focus-visible:outline-none">{label}</Link>}
                {i < all.length - 1 && <span className="hidden px-3 text-white/30 sm:inline" aria-hidden>·</span>}
              </span>
            ))}
          </nav>
        </div>
      </section>

      <main className="mx-auto flex w-full max-w-4xl flex-col gap-12 px-4 py-14 sm:px-6">
        {HELP_SECTIONS.map((s) => {
          const guides = HELP_GUIDES.filter((g) => g.section === s.key && shown(g));
          const guideHrefs = new Set(guides.map((g) => `/help/${g.slug}`));
          const more = HELP_INDEX.filter((e) => e.category === s.key && !e.faq && !guideHrefs.has(e.href) && shown(e));
          const faq = HELP_INDEX.filter((e) => e.category === s.key && e.faq).length;
          return (
            <section key={s.key} id={s.key} className="scroll-mt-20" data-testid={`help-section-${s.key}`}>
              <div className="mb-4 flex items-center gap-3">
                <IconTile icon={ICON[s.key]} />
                <div>
                  <h2 className="text-xl font-bold tracking-tight sm:text-2xl" style={HEADLINE_FONT}>{s.title}</h2>
                  <p className="text-sm text-muted-foreground">{s.blurb}</p>
                </div>
              </div>
              {guides.length > 0 && (
                <ul className="grid gap-3 sm:grid-cols-2" data-testid={`help-guides-${s.key}`}>
                  {guides.map((g) => (
                    <li key={g.slug}>
                      <Link href={`/help/${g.slug}`} className="group flex h-full flex-col rounded-2xl border border-border bg-card p-5 hover:border-[#053877]/40 dark:hover:border-[#8fb5e8]/50" data-testid={`help-guide-link-${g.slug}`}>
                        <span className="flex items-center justify-between gap-3 font-semibold text-foreground">
                          {g.title}<ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                        </span>
                        <span className="mt-1 text-sm text-muted-foreground [text-wrap:pretty]">{g.lead.replace(/\*\*/g, "")}</span>
                        <span className="mt-3 text-xs font-medium text-muted-foreground">{g.steps.length} steps</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {(more.length > 0 || faq > 0) && (
                <ul className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                  {more.map((e: HelpEntry) => (
                    <li key={e.title}>
                      <HelpLink href={e.href} className={ROW}>
                        <span>{e.title}</span>
                        {inHelp(e.href) ? <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" /> : <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                      </HelpLink>
                    </li>
                  ))}
                  {faq > 0 && (
                    <li>
                      <Link href={`/faq#${s.key}`} className={`${ROW} text-[#053877] dark:text-[#8fb5e8]`} data-testid={`help-faq-${s.key}`}>
                        <span>{faq} {faq === 1 ? "question" : "questions"} in the FAQ</span>
                        <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    </li>
                  )}
                </ul>
              )}
            </section>
          );
        })}

        <HelpClosing />
      </main>
      <SiteFooter />
    </div>
  );
}
