import { Link } from "wouter";
import { ArrowRight, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { askAlex } from "@/components/HelpSearch";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/**
 * The closing box of the help hub and every help article: the FAQ's "Still have a question?" (Faq.tsx), with the hub's
 * Alex wording (3440ae00) and the FAQ's three buttons: Ask Alex, Email us, and the footer's gold Start free. One row at lg, wrapping below that.
 */
export function HelpClosing({ testid = "help", stacked = false }: { testid?: string; /** A narrow column (an article): always stacked. */ stacked?: boolean }) {
  return (
    <section className="rounded-2xl border border-border bg-muted/40 p-6 sm:p-8" data-testid={`${testid}-closing`}>
      <div className={stacked ? "flex flex-col gap-5" : "flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between"}>
        <div className={stacked ? "min-w-0" : "min-w-0 lg:flex-1"}>
          <h2 className="text-lg font-bold tracking-tight" style={HEADLINE_FONT}>Still have a question?</h2>
          {/* Alex makes no promise of a person (UI/UX, 3440ae00): when she can't answer, someone gets back to you. */}
          <p className="mt-1 text-sm text-muted-foreground">
            Ask Alex. She knows the site and your dashboard. When she can't answer, someone will get back to you as soon as possible.
            Or email{" "}
            <a href="mailto:hello@militaryvoices.ai" className="text-primary underline-offset-2 hover:underline">hello@militaryvoices.ai</a>.
          </p>
        </div>
        <div className={stacked ? "flex flex-wrap gap-2" : "flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap"}>
          <Button type="button" onClick={() => askAlex()} className="gap-2 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]" data-testid={`${testid}-ask-alex`}>
            <img src="/alex.jpg" alt="" className="-ml-1.5 h-6 w-6 rounded-full object-cover ring-2 ring-white/30" /> Ask Alex
          </Button>
          <a href="mailto:hello@militaryvoices.ai">
            <Button variant="outline" className="gap-1.5 rounded-full"><Mail className="h-4 w-4" /> Email us</Button>
          </a>
          <Link href="/host/dashboard?start" className="inline-flex h-10 items-center gap-1.5 rounded-[8px] bg-[#F0A71F] px-5 text-sm font-bold text-[#1a1200] transition-colors hover:bg-[#e09a10] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#053877]/60" data-testid={`${testid}-start`}>
            Start free<ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}
