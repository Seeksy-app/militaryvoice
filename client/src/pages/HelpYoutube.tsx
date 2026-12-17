import { Link } from "wouter";
import { BrandMark } from "@/components/BrandMark";
import { NavBar } from "@/components/NavBar";
import { HelpArticle } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";
import { useRadioSwitch } from "@/lib/radioSwitch";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/**
 * Going live on your own YouTube, too. Connect YouTube first; Google approved the app on 11 Dec, so there's no warning
 * screen to walk through any more. The stream key stays as the other way in. Old links to #verified land on Connect.
 */
export default function HelpYoutube() {
  const radioOn = useRadioSwitch() === "on";
  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Going out live"
        title="Your show on your own YouTube, too"
        lead={<>Your {radioOn ? "studio shows and your Radio slot" : "studio shows"} air on MilitaryVoices.io either way. Connect your YouTube channel once, and they go out live on your channel at the same time. It takes about two&nbsp;minutes.</>}
        toc={[["#connect", "Connect your channel"], ["#key", "Or use a stream key"], ["#title", "The title on YouTube"], ["#before", "Before the day"]]}
      >
        <Section n={1} id="connect" title="Connect your channel">
          <span id="verified" className="block scroll-mt-24" aria-hidden />
          <p>
            On your dashboard, open <strong>Studios</strong>. Press the grey YouTube mark at the top, or press{" "}
            <strong>Connections</strong> and pick <strong>YouTube</strong>. Press <strong>Connect YouTube</strong> and sign in
            with the Google account that owns your channel. Google asks if we can start and end your live videos. Press{" "}
            <strong>Continue</strong>, and you're back on&nbsp;Studios.
          </p>
          <Shot src="/help/youtube/studios-connect.png" alt="Studios, Connections: YouTube picked under Add another place, with the Connect YouTube button" />
          <p className="mt-4">
            Already in your studio? Press <strong>+</strong> beside <strong>Going to</strong> at the top, pick{" "}
            <strong>YouTube</strong>, then <strong>Connect YouTube</strong>. You come straight back into your&nbsp;studio.
          </p>
          <p className="mt-4">
            You only do this once. After that, YouTube shows in colour on Studios and in your studio's Going to, ready to&nbsp;go.
          </p>
          <div className="mt-4">
            <Button asChild className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]">
              <Link href="/host/dashboard/studio">Open Studios <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          </div>
        </Section>

        <Section n={2} id="key" title="Or use a stream key">
          <p>
            Rather not sign in with Google? Use your stream key instead. Under <strong>Connect YouTube</strong>, press the small link that says{" "}
            <strong>or paste a stream key</strong>. You only paste it&nbsp;once.
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>Open <strong>YouTube Studio</strong> with the account that owns your channel.</li>
            <li>Press <strong>Create</strong>, then <strong>Go live</strong>, then the <strong>Stream</strong> tab.</li>
            <li>Copy the <strong>stream key</strong> (the default one, not a new one).</li>
            <li>Turn on <strong>Auto-start</strong>, so your channel goes live by itself when we start sending.</li>
            <li>
              Paste the key on <strong>Studios → Connections → YouTube</strong>, or in your dashboard under{" "}
              <strong>Integrations → YouTube Live</strong>, and press <strong>Save key</strong>. It's the same key in both
              places.
            </li>
          </ol>
          <p className="mt-3">Keep the key to yourself. Anyone who has it can stream to your channel.</p>
          <div className="mt-4">
            <Button asChild variant="outline" className="gap-1.5 rounded-full">
              <Link href="/host/dashboard/integrations">Open Integrations <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          </div>
        </Section>

        <Section n={3} id="title" title="The title on YouTube">
          <p>
            Connected, each show goes out under its own title. With a stream key, YouTube uses your channel's default title and description for the live video. Set them in
            YouTube Studio under <strong>Go live → Stream → Edit</strong>. You can rename the video afterwards, like any&nbsp;upload.
          </p>
        </Section>

        <Section n={4} id="before" title="Before the day">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Live streaming has to be turned on for your channel.</strong> YouTube asks for a phone number and can take
              up to 24 hours the first time, so do it a day ahead. In YouTube Studio: Create → Go&nbsp;live.
            </li>
            {radioOn && <li>
              <strong>On the Radio,</strong> your channel goes live while your segment is on air and stops when it's&nbsp;over.
            </li>}
            <li>
              <strong>Facebook, LinkedIn or another site?</strong> On Studios, press <strong>Connections</strong> and pick it under{" "}
              <strong>Add another place</strong>, then paste that site's stream&nbsp;key.
            </li>
            <li>
              <strong>Something not working?</strong> Ask Alex, or reply to any email from&nbsp;us.
            </li>
          </ul>
        </Section>

        <div className="mt-12 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-5">
          <BrandMark brand="youtube" className="h-6 w-6" />
          <p className="min-w-[11rem] flex-1 text-sm text-muted-foreground">Ready? It takes about two&nbsp;minutes.</p>
          <Button asChild className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]">
            <Link href="/host/dashboard/studio">Connect my YouTube <ArrowRight className="h-4 w-4" /></Link>
          </Button>
        </div>
      </HelpArticle>
      <SiteFooter />
    </div>
  );
}

function Section({ n, title, children, id }: { n: number; title: string; children: React.ReactNode; id?: string }) {
  return (
    <section className="mt-12 scroll-mt-24" id={id}>
      <h2 className="flex items-center gap-3 text-xl font-bold" style={HEADLINE_FONT}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{n}</span>
        {title}
      </h2>
      <div className="mt-3 text-base leading-relaxed text-foreground/90">{children}</div>
    </section>
  );
}

function Shot({ src, alt }: { src: string; alt: string }) {
  return <img src={src} alt={alt} className="mt-4 w-full rounded-xl border border-border" loading="lazy" />;
}
