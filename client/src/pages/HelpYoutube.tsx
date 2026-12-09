import { Link } from "wouter";
import { BrandMark } from "@/components/BrandMark";
import { NavBar } from "@/components/NavBar";
import { HelpArticle } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/**
 * Going live on your own YouTube, too. Connect YouTube first (Andrew, 4 Dec: "we have a YT article showing the steps, and
 * that our app is not approved yet"), with Google's unverified-app screen walked through, since that screen is expected
 * until Google finishes its review. The stream key stays as the other way, for anyone who doesn't see Connect YouTube yet.
 */
export default function HelpYoutube() {
  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Going out live"
        title="Your show on your own YouTube, too"
        lead={<>Your studio shows and your Radio slot air on MilitaryVoices.io either way. Connect your YouTube channel once, and they go out live on your channel at the same time. It takes about two&nbsp;minutes.</>}
        toc={[["#connect", "Connect your channel"], ["#verified", "Get past Google's warning"], ["#key", "No Connect button? Use a stream key"], ["#title", "The title on YouTube"], ["#before", "Before the day"]]}
      >
        <Section n={1} id="connect" title="Connect your channel">
          <p>
            Open your studio and press <strong>Go live</strong>. Next to YouTube, press <strong>Connect YouTube</strong>. Sign in
            with the Google account that owns your channel.
          </p>
          <Shot src="/help/youtube/go-live-connect.png" alt="The studio's Go live window, with the Connect YouTube button next to YouTube" />
          <p className="mt-4">
            You only do this once. After that, YouTube is in your Go live window, ready to turn on.
          </p>
          <div className="mt-4">
            <Button asChild className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]">
              <Link href="/host/dashboard/studio">Open Studios <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          </div>
        </Section>

        <Section n={2} id="verified" title="Get past Google's warning">
          <p>
            Next, Google may show a screen that says <strong>"Google hasn't verified this app."</strong> That's expected. Google
            is still reviewing our app, and it shows this screen until the review is done. We only use your channel to start
            your live video and end it when you stop. Three presses get you&nbsp;through.
          </p>
          <Step k="a" text={<>Press <strong>Advanced</strong>.</>} src="/email/google-1.png" alt="Google's warning screen: press Advanced" />
          <Step
            k="b"
            text={<>Press <strong>Go to Military Voice (unsafe)</strong>. "Unsafe" is the word Google uses for every app it hasn't finished&nbsp;reviewing.</>}
            src="/email/google-2.png"
            alt="Press Go to Military Voice"
          />
          <Step k="c" text={<>Press <strong>Continue</strong>. You're back in your studio, and YouTube says&nbsp;connected.</>} src="/email/google-3.png" alt="Press Continue on the permission screen" />
        </Section>

        <Section n={3} id="key" title="No Connect button? Use a stream key">
          <p>
            Some accounts don't have Connect YouTube yet. You can still go live on your channel by pasting your stream key
            once.
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>Open <strong>YouTube Studio</strong> with the account that owns your channel.</li>
            <li>Press <strong>Create</strong>, then <strong>Go live</strong>, then the <strong>Stream</strong> tab.</li>
            <li>Copy the <strong>stream key</strong> (the default one, not a new one).</li>
            <li>Turn on <strong>Auto-start</strong>, so your channel goes live by itself when we start sending.</li>
            <li>
              Paste the key in your studio's <strong>Go live</strong> window, or in your dashboard under{" "}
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

        <Section n={4} id="title" title="The title on YouTube">
          <p>
            With a stream key, YouTube uses your channel's default title and description for the live video. Set them in
            YouTube Studio under <strong>Go live → Stream → Edit</strong>. You can rename the video afterwards, like any&nbsp;upload.
          </p>
        </Section>

        <Section n={5} id="before" title="Before the day">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Live streaming has to be turned on for your channel.</strong> YouTube asks for a phone number and can take
              up to 24 hours the first time, so do it a day ahead. In YouTube Studio: Create → Go&nbsp;live.
            </li>
            <li>
              <strong>On the Radio,</strong> your channel goes live while your segment is on air and stops when it's&nbsp;over.
            </li>
            <li>
              <strong>Facebook, LinkedIn or another site?</strong> In the studio's Go live, press <strong>Add one</strong> and
              paste that site's stream key the same&nbsp;way.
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

function Step({ k, text, src, alt }: { k: string; text: React.ReactNode; src: string; alt: string }) {
  return (
    <div className="mt-5">
      <p>
        <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#F0A71F] text-xs font-bold text-[#1a1200]">{k}</span>
        {text}
      </p>
      <Shot src={src} alt={alt} />
    </div>
  );
}
