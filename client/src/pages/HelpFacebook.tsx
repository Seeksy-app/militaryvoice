import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { NavBar } from "@/components/NavBar";
import { HelpArticle } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { FB_STEPS, FbShot } from "@/components/FacebookKeySteps";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/**
 * Going live on Facebook too, by stream key (Andrew, 29 Nov: "We definitely need to put a tutorial in", "A, build it").
 * The same five steps and pictures as the Show me how under Integrations → Live streaming → Facebook Live.
 */
export default function HelpFacebook() {
  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Going out live"
        title="Your show on Facebook Live, too"
        lead={<>Paste your Facebook stream key once and your live shows go out on your Facebook profile or Page as well, at the same time. Five steps in Facebook, about two minutes.</>}
        toc={FB_STEPS.map((s, i) => [`#step-${i + 1}`, s.title] as [string, string]).concat([["#after", "After that"]])}
      >
        {FB_STEPS.map((s, i) => (
          <Section key={s.title} n={i + 1} id={`step-${i + 1}`} title={s.title}>
            <p>{s.body}</p>
            {i === FB_STEPS.length - 1 && (
              <p className="mt-2">
                The boxes are in your dashboard: open <strong>Integrations</strong>, find <strong>Facebook Live</strong> and press{" "}
                <strong>Add a key</strong>. In your studio, it's <strong>Go live</strong>, then <strong>Add a destination</strong>, then{" "}
                <strong>Facebook</strong>.
              </p>
            )}
            <div className="mt-4 space-y-2">{s.pics.map((p) => <FbShot key={p.src} p={p} />)}</div>
          </Section>
        ))}

        <Section n={FB_STEPS.length + 1} id="after" title="After that">
          <ul className="list-disc space-y-2 pl-5">
            <li>In your studio, press <strong>Go live</strong> and pick <strong>Facebook</strong>. The same key works every time.</li>
            <li><strong>Keep the key to yourself:</strong> anyone with it can go live on your Facebook. If you reset it in Facebook, paste the new one in Integrations.</li>
            <li><strong>Something not working?</strong> Ask Alex, or reply to any email from us.</li>
          </ul>
        </Section>

        <div className="mt-12 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-5">
          <BrandMark brand="facebook" className="h-6 w-6" />
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">Ready? It takes about two minutes.</p>
          <Button asChild className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]">
            <Link href="/host/dashboard/integrations">Add my stream key <ArrowRight className="h-4 w-4" /></Link>
          </Button>
        </div>
      </HelpArticle>
      <SiteFooter />
    </div>
  );
}

function Section({ n, title, children, id }: { n: number; title: string; children: React.ReactNode; id?: string }) {
  return (
    <section className="mt-12 scroll-mt-6" id={id}>
      <h2 className="flex items-center gap-3 text-xl font-bold" style={HEADLINE_FONT}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{n}</span>
        {title}
      </h2>
      <div className="mt-3 text-base leading-relaxed text-foreground/90">{children}</div>
    </section>
  );
}
