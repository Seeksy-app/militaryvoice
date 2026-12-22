import { Fragment, useEffect, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { SiteFooter } from "@/components/SiteFooter";
import { HelpSearch } from "@/components/HelpSearch";
import { guideBySlug, type HelpGuide } from "@/lib/helpGuides";
import NotFound from "@/pages/not-found";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/** **bold** and [words](/path), nothing else: the help's whole markup. */
function Rich({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  for (const m of Array.from(text.matchAll(re))) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push(m[1] !== undefined
      ? <strong key={m.index} className="font-semibold text-foreground">{m[1]}</strong>
      : <Link key={m.index} href={m[3]} className="font-medium text-primary underline-offset-4 hover:underline">{m[2]}</Link>);
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return <>{out.map((x, i) => <Fragment key={i}>{x}</Fragment>)}</>;
}

/**
 * One help article in the help template (22 Dec 2026): a single readable column, numbered
 * steps with a screenshot under each, then what to do if it goes wrong and where to go next.
 */
export function HelpGuideView({ guide }: { guide: HelpGuide }) {
  useEffect(() => {
    document.title = `${guide.title} — MilitaryVoices.io help`;
  }, [guide.title]);

  return (
    <main className="mx-auto w-full max-w-3xl px-5 pb-20 pt-10 sm:px-6 sm:pt-14" data-testid={`help-guide-${guide.slug}`}>
      <Link href="/help" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-primary" data-testid="link-help-back">
        <ArrowLeft className="h-4 w-4" /> All help
      </Link>

      <h1 className="mt-8 text-[2rem] font-bold leading-tight tracking-tight [text-wrap:balance] sm:text-[2.5rem]" style={HEADLINE_FONT}>{guide.title}</h1>
      <p className="mt-3 text-lg leading-relaxed text-muted-foreground [text-wrap:pretty]"><Rich text={guide.lead} /></p>

      {guide.before && guide.before.length > 0 && (
        <section className="mt-8 rounded-xl border border-border bg-muted/40 px-5 py-4" aria-labelledby="before">
          <h2 id="before" className="text-sm font-semibold text-foreground">Before you start</h2>
          <ul className="mt-2 space-y-1 text-[15px] text-foreground/85">
            {guide.before.map((b) => <li key={b} className="flex gap-2"><span aria-hidden className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" /><span><Rich text={b} /></span></li>)}
          </ul>
        </section>
      )}

      <ol className="mt-10 space-y-12" data-testid="help-guide-steps">
        {guide.steps.map((s, i) => (
          <li key={i} className="scroll-mt-24" id={`step-${i + 1}`}>
            <div className="flex items-start gap-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#053877] text-sm font-bold text-white" aria-hidden>{i + 1}</span>
              <p className="pt-0.5 text-[17px] leading-relaxed text-foreground/90 [text-wrap:pretty]"><span className="sr-only">Step {i + 1}: </span><Rich text={s.text} /></p>
            </div>
            {s.shot && (
              <figure className="-mx-3 mt-4 sm:mx-0 sm:ml-12">
                {/* Tap for the full-size picture: on a phone the words in it are small. */}
                <a href={`/help/shots/${s.shot}`} target="_blank" rel="noreferrer" className="block" aria-label={`Open the picture for step ${i + 1} full size`}>
                <img
                  src={`/help/shots/${s.shot}`}
                  alt={s.alt ?? ""}
                  width={1600}
                  height={1000}
                  loading={i < 2 ? "eager" : "lazy"}
                  className="h-auto w-full rounded-lg border border-border bg-white shadow-sm sm:rounded-xl"
                />
                </a>
              </figure>
            )}
          </li>
        ))}
      </ol>

      {guide.problems.length > 0 && (
        <section className="mt-16 border-t border-border pt-10" aria-labelledby="wrong">
          <h2 id="wrong" className="text-xl font-bold" style={HEADLINE_FONT}>If something goes wrong</h2>
          <dl className="mt-4 space-y-4">
            {guide.problems.map(([p, fix]) => (
              <div key={p}>
                <dt className="font-semibold text-foreground"><Rich text={p} /></dt>
                <dd className="mt-0.5 text-[15px] leading-relaxed text-muted-foreground"><Rich text={fix} /></dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="mt-12" aria-labelledby="related">
        <h2 id="related" className="text-xl font-bold" style={HEADLINE_FONT}>Related</h2>
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
          {guide.related.map((r) => (
            <li key={r.href}>
              <Link href={r.href} className="flex items-center justify-between gap-3 px-5 py-3.5 font-medium text-foreground hover:text-primary">
                {r.title} <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-12"><HelpSearch compact /></div>
      <p className="mt-4 text-sm text-muted-foreground">
        Still stuck? Press <strong className="font-semibold text-foreground">Ask Alex</strong> at the bottom of any page, or email{" "}
        <a href="mailto:hello@militaryvoices.ai" className="font-medium text-primary hover:underline">hello@militaryvoices.ai</a>.
      </p>
    </main>
  );
}

export default function HelpGuidePage({ slug }: { slug: string }) {
  const guide = guideBySlug(slug);
  if (!guide) return <NotFound />;
  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpGuideView guide={guide} />
      <SiteFooter />
    </div>
  );
}
