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
        lead={<>Recorded your show on Zoom? Send us the link and its passcode, and we bring the recording into your Library for&nbsp;you.</>}
        toc={[["#zoom", "Copy the link and passcode"], ["#open", "Open Send us a recording"], ["#send", "Paste them and send"]]}
      >
        <Step n={1} id="zoom" title="Copy the link and passcode in Zoom">
          Sign in at zoom.us and open <strong>Recordings</strong>. Next to your recording, press <strong>Share</strong>. Copy the
          link, and the passcode if it has&nbsp;one.
        </Step>
        <Step n={2} id="open" title="Open Send us a recording">
          On your MilitaryVoices dashboard, open <strong>Library</strong> and press <strong>Send us a&nbsp;recording</strong>.
        </Step>
        <Step n={3} id="send" title="Paste them and send">
          Paste the link into <strong>Recording link</strong> and the passcode into <strong>Passcode</strong>. Add the episode
          title if you like, then press <strong>Send&nbsp;recording</strong>.
        </Step>
        <img
          src="/help/send-a-recording/form.png"
          alt="The Send us a recording form: Recording link, Passcode, Episode title or note, Publish date, and the Send recording button"
          className="mt-6 w-full rounded-xl border border-border"
          loading="lazy"
        />
        <p className="mt-6 text-base leading-relaxed text-foreground/90">
          That's it. Under the form you'll see it go from <strong>Sent</strong> to <strong>Picked up</strong> to{" "}
          <strong>In your Library</strong>. Dropbox and Google Drive links work the same&nbsp;way.
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          Record on Zoom a lot? <Link href="/help/zoom" className="font-medium text-primary hover:underline">Connect your Zoom account</Link>{" "}
          once, and your cloud recordings come into your Library on their&nbsp;own.
        </p>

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
