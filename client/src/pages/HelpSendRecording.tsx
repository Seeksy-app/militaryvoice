import { useEffect } from "react";
import { Link } from "wouter";
import { NavBar } from "@/components/NavBar";
import { HelpArticle } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;

/**
 * Send us a recording (PM for Andrew, 18 Dec: "very simple … one screenshot and a couple of steps"). The real button is
 * Library → Send us a recording (RecordingsScreen SendLink → SendRecording.tsx); the labels here are the form's own.
 */
export default function HelpSendRecording() {
  useEffect(() => {
    document.title = "Send us a Zoom recording — MilitaryVoices.io help";
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Your recordings"
        title="Send us a Zoom recording"
        lead={<>Have the link and passcode for your Zoom recording? Send them to us from your Library, and we bring the recording in for&nbsp;you.</>}
        toc={[["#sign-in", "Sign in"], ["#library", "Open Library"], ["#send", "Press Send us a recording"], ["#paste", "Paste the link and passcode"], ["#zoom", "Finding them in Zoom"]]}
      >
        <Step n={1} id="sign-in" title="Sign in to MilitaryVoices">
          Go to militaryvoices.io and press <strong>Sign in</strong> at the top right. Type your email, then the 6-digit code we
          send&nbsp;you.
        </Step>
        <Shot src="/help/send-a-recording/sign-in.png" alt="The top right of militaryvoices.io, with the Sign in button circled" medium />

        <Step n={2} id="library" title="Open Library">
          In the menu on the left, press <strong>Library</strong>. It's right under <strong>Guests</strong>. On a phone,
          Library is in the bar at the&nbsp;bottom.
        </Step>
        <Shot src="/help/send-a-recording/library-nav.png" alt="The menu on the left: Studios, Podcast, then Guests with Invite a guest, Find guests and Be a guest, then Library, circled" narrow />

        <Step n={3} id="send" title="Press Send us a recording">
          It's at the top of the Library, next to <strong>Connect&nbsp;Zoom</strong>.
        </Step>
        <Shot src="/help/send-a-recording/send-button.png" alt="The top of the Library: Connect Zoom, Send us a recording (circled) and Upload a video" medium />

        <Step n={4} id="paste" title="Paste the link and passcode">
          Paste your Zoom link into <strong>Recording link</strong> and the passcode into <strong>Passcode</strong>. If you
          have a photo of your guest, add their name and the photo too. Add the episode title if you like, then press{" "}
          <strong>Send&nbsp;recording</strong>.
        </Step>
        <Shot src="/help/send-a-recording/form.png" alt="The Send us a recording form: Recording link, Passcode, Guest’s name, Guest photo, Episode title or note, Publish date, and the Send recording button" />
        <p className="mt-6 text-base leading-relaxed text-foreground/90">
          That's it. Under the form you'll see it go from <strong>Sent</strong> to <strong>Picked up</strong> to{" "}
          <strong>In your Library</strong>. Dropbox and Google Drive links work the same&nbsp;way.
        </p>

        <section className="mt-12 scroll-mt-24 rounded-2xl border border-border bg-card p-5" id="zoom">
          <h2 className="text-lg font-bold" style={HEADLINE_FONT}>Where do I find the link and passcode in&nbsp;Zoom?</h2>
          <p className="mt-2 text-base leading-relaxed text-foreground/90">
            Sign in at zoom.us and open <strong>Recordings</strong>. Next to your recording, press <strong>Share</strong>. Copy
            the link, and the passcode if it has&nbsp;one.
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            Record on Zoom a lot? <Link href="/help/zoom" className="font-medium text-primary hover:underline">Connect your Zoom account</Link>{" "}
            once, and your cloud recordings come into your Library on their&nbsp;own.
          </p>
        </section>

        <div className="mt-10">
          <Button asChild className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]">
            <Link href="/host/dashboard/library">Open my Library <ArrowRight className="h-4 w-4" /></Link>
          </Button>
        </div>
      </HelpArticle>
      <SiteFooter />
    </div>
  );
}

function Step({ n, id, title, children }: { n: number; id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8 scroll-mt-24" id={id}>
      <h2 className="flex items-center gap-3 text-xl font-bold" style={HEADLINE_FONT}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{n}</span>
        {title}
      </h2>
      <p className="mt-2 pl-11 text-base leading-relaxed text-foreground/90">{children}</p>
    </section>
  );
}

function Shot({ src, alt, narrow = false, medium = false }: { src: string; alt: string; narrow?: boolean; medium?: boolean }) {
  return (
    <div className="mt-4 sm:pl-11">
      <img src={src} alt={alt} className={`w-full rounded-xl border border-border ${narrow ? "max-w-[260px]" : medium ? "max-w-[520px]" : ""}`} loading="lazy" />
    </div>
  );
}
