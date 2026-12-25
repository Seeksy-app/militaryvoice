import { useEffect } from "react";
import { Link } from "wouter";
import { NavBar } from "@/components/NavBar";
import { HelpArticle } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Button } from "@/components/ui/button";
import { ArrowRight, Podcast } from "lucide-react";
import { IconTile } from "@/components/ui/icon-tile";

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;
const CONTACT = "hello@militaryvoices.ai";

/**
 * Hosting a podcast here, for the apps: how the feed reaches Apple and
 * Spotify, what they need first, listing, unlisting, and moving hosts with a
 * 301. The labels are the real ones on the Podcast screen (PodcastHosting.tsx).
 */
export default function HelpPodcast() {
  useEffect(() => {
    document.title = "Your podcast in Apple and Spotify — MilitaryVoices.io help";
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Your podcast"
        title="Your podcast in Apple Podcasts, Spotify and every app"
        lead={<>When you host your show here, MilitaryVoices.io keeps its <strong>feed</strong>: one web address, listed in your Podcast screen, that every app reads. You give it to Apple and Spotify once. After that, each new episode you publish reaches them on its own, usually within the hour.</>}
        toc={[["#how", "How it reaches the apps"], ["#ready", "Before the apps will take it"], ["#list", "Listing your show"], ["#youtube", "Your episodes on YouTube"], ["#fix-name", "Fixing a misspelled name"], ["#scheduled", "Recordings you have scheduled"], ["#unlist", "Taking it down"], ["#move", "Moving to or from another host"], ["#support", "Help and contact"]]}
      >
        <Section n={1} id="how" title="How it reaches the apps">
          <p>Podcast apps don't take uploads. They read your show's <strong>RSS feed</strong>, a list of your episodes that we publish at an address like <code className="rounded bg-muted px-1.5 py-0.5 text-sm">militaryvoices.ai/feed/your-show</code>. You'll find yours at the top of your Podcast screen; press it to copy it.</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li><strong>Apple Podcasts</strong> and <strong>Spotify</strong> each need you to submit the feed once, in their own sites (steps below).</li>
            <li>Most other apps (Overcast, Pocket Casts, Castro, Podcast Addict and more) find your show through Apple's directory by themselves.</li>
            <li>From then on, publish on MilitaryVoices and every app picks the episode up. Nothing to send again.</li>
            <li>Every play is counted here as a download, once per listener a day with bots left out: the way sponsors count.</li>
          </ul>
        </Section>

        <Section n={2} id="ready" title="Before the apps will take it">
          <p>Apple and Spotify turn a feed away if it's missing any of these. The yellow box on your Podcast screen lists what's left; tap an item and it takes you to where you add it.</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li><strong>A show name</strong> and <strong>a description</strong> of a sentence or two: what it's about, who it's for, who hosts it. <em>Show details → Description</em>.</li>
            <li><strong>Cover art</strong>: a square JPG or PNG, 1400 to 3000 pixels on a side. Press the cover art square to add it.</li>
            <li><strong>An owner email</strong>, confirmed with the 6-digit code we send it. Apple and Spotify send their own confirmation there.</li>
            <li><strong>A category</strong>, in Show details.</li>
            <li><strong>One published episode</strong>. <em>New episode</em> → upload the audio (or pick a clean episode from your Library) → Publish. Or, from your Library, press <strong>⋯</strong> on a recording, then <strong>Publish now</strong> or <strong>Schedule publish…</strong>. It shows as <strong>Live</strong> or <strong>Scheduled</strong> here.</li>
          </ul>
          <p className="mt-4"><strong>Watch it, and get help with the description.</strong> Open an episode to play it. If it has a video, the video shows above the audio. If the description is empty, we try to write one from what was said and put it in the box. It isn't saved yet. Read it, change what you like, then press <strong>Save</strong>. Publishing saves it too. Don't want it? Press <strong>Clear</strong>, or type your&nbsp;own.</p>
          <p className="mt-4"><strong>Its picture for listeners.</strong> When you had a guest, the episode shows your guest&rsquo;s photo: the one on their Guest Card, or the one they sent with their invite answers. You&rsquo;ll see it on your website, your show page and your Social Bio Link. With no guest photo, it shows your cover. On your own screens, an episode with no guest photo may show a picture from its video. Your listeners still see your cover. To use a picture of your own, press the small square beside the episode and choose&nbsp;one.</p>
          <p className="mt-4"><strong>Post its clips too.</strong> When an episode comes from a Library recording that has clips you haven't posted, the publish box has a <strong>Post associated clips?</strong> checkbox, next to your YouTube channel. It starts unchecked. Check it and it shows where they will go, the accounts you used on your last clip post, with a <strong>Change</strong> link to pick others. Once the episode is out (when it goes live, if you scheduled it), the clips go on your own posting queue, the first one right away and the rest one at a time. Leave it unchecked and nothing is posted: you can schedule a clip or post it right away from Social, as&nbsp;always.</p>
        </Section>

        <Section n={3} id="list" title="Listing your show">
          <p className="font-semibold text-foreground">Apple Podcasts</p>
          <Step k="a" text={<>On your Podcast screen, open your show's <em>RSS &amp; Distribution</em> tab. When the list at the top is done, press <strong>List it</strong> beside Apple Podcasts to see the steps. Open Apple's page from step 1 and sign in with your Apple ID.</>} />
          <Step k="b" text={<>Choose to add a new show with an <strong>RSS feed</strong>, and paste your feed address. It's right there in the step, with a <strong>Copy</strong> button.</>} />
          <Step k="c" text={<>Check the details and submit. Apple reviews it, usually in a day or two, and emails the owner email.</>} />
          <Step k="d" text={<>Once it's live, press <strong>Steps</strong> beside Apple Podcasts, paste your show's Apple link and press <strong>Save link</strong>, so listeners can open it from your page and your Social Bio Link.</>} />

          <p className="mt-6 font-semibold text-foreground">Spotify</p>
          <Step k="a" text={<>Press <strong>List it</strong> beside Spotify in <em>RSS &amp; Distribution</em>, open Spotify for Creators from step 1 (or go to creators.spotify.com) and sign in.</>} />
          <Step k="b" text={<>Choose to add a podcast you already host somewhere else, and paste your feed address (press <strong>Copy</strong> beside it in the step).</>} />
          <Step k="c" text={<>Spotify emails a code to your owner email. Enter it, check the details, and submit. It's usually live within hours.</>} />
          <Step k="d" text={<>Press <strong>Steps</strong> beside Spotify, paste the Spotify link and press <strong>Save link</strong>. YouTube Music, Amazon Music, iHeartRadio, Pocket Casts and Podcast Index are listed there the same way.</>} />
        </Section>

        <Section n={4} id="youtube" title="Your episodes on YouTube">
          <p>There are two ways to put your show on YouTube. Pick one on the Podcast screen: in <em>RSS &amp; Distribution</em>, press <strong>Manage</strong> (or <strong>Set up</strong>) beside <strong>YouTube &amp; YouTube Music</strong>. Doing both puts every episode on your channel&nbsp;twice.</p>

          <p className="mt-6 font-semibold text-foreground">Post my videos</p>
          <p className="mt-2">Each episode made from a video (an MP4 you upload, or a Library recording) goes to your YouTube channel as a video, with its title, notes and picture. Connect your channel once on the <strong>Social media post</strong> screen. When you publish, the YouTube box is checked for you: uncheck it to keep that one off, and pick <strong>Public</strong> or <strong>Unlisted</strong> (only people with the link can see it). An episode set for later goes up at its&nbsp;time.</p>

          <p className="mt-6 font-semibold text-foreground">Audio only</p>
          <p className="mt-2">YouTube makes your show from your feed, and it shows in YouTube Music too. Open YouTube Studio, choose Create, then New podcast, then submit an RSS feed, and paste your feed (the steps are under <strong>YouTube &amp; YouTube Music</strong> in <em>RSS &amp; Distribution</em>, with a Copy button). New episodes go up on their own, and we post no&nbsp;videos.</p>

          <p className="mt-6 font-semibold text-foreground">The YouTube list</p>
          <p className="mt-2">With Post my videos, each video episode says where it stands, with at most one button:</p>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li><strong>Posts Dec 16 at 8:30 am</strong>: it goes up then. <strong>Don't post</strong> keeps it off.</li>
            <li><strong>On YouTube since</strong> a date: <strong>Open</strong> shows it on YouTube.</li>
            <li><strong>Not on YouTube</strong>: <strong>Post it</strong> sends it now, or at its time if it's set for later.</li>
            <li><strong>Kept off YouTube</strong>: <strong>Undo</strong> brings it back.</li>
            <li><strong>Didn't post</strong>, with the reason: <strong>Try again</strong>.</li>
          </ul>

          <p className="mt-6 font-semibold text-foreground">Never the same video twice</p>
          <p className="mt-2">Your Library and your podcast know about each other. If you already posted a recording to YouTube from your Library, publishing it as a podcast episode won't post it again, and the publish window tells you when it went. It works the other way too. An episode goes to YouTube once: to replace a video, take the old one down in YouTube Studio first, then ask us to post the new&nbsp;one.</p>
        </Section>

        <Section n={5} id="fix-name" title="Fixing a misspelled name">
          <p>A guest's name can come out spelled a few ways in one episode. Fix it once and it's put right everywhere we keep it for that episode: the transcript, the title and notes, the captions and your clips.</p>
          <Step k="a" text={<>On your Podcast screen, open the episode and press <strong>Fix a misspelled name</strong>. It shows on episodes that came from a Library recording.</>} />
          <Step k="b" text={<>Type the right spelling, one name at a time, like a first or last name. We fill it in from the first word of the <strong>Guest</strong> box.</>} />
          <Step k="c" text={<>We find other spellings in the episode and show the line each one is in. Check the ones that are the same person. Leave a word unchecked if it's a different word. If we missed a spelling, press <strong>Add a spelling we missed</strong> and type it.</>} />
          <Step k="d" text={<>Read what will change: the transcript, the title and notes, the captions, and each clip. Nothing changes until you press the last button, which shows the count, like <strong>Fix 14 places</strong>.</>} />
          <p className="mt-4">For each clip, a check mark means we fix its words and make the video again. That takes about a minute and costs no credits. We only make the video again when the name is in it. Uncheck a clip and we fix its words only, so the video keeps the old spelling on screen.</p>
          <p className="mt-3">Your podcast feed updates too, and apps can take a day to show it. Posts already out or scheduled keep their own copy of the text. A scheduled post still holds the old video. To use the new one, open the post on the <strong>Social media post</strong> screen, press <strong>Delete from queue</strong>, then post the fixed clip again.</p>
          <p className="mt-4"><strong>Your show's spelling list.</strong> Some accounts have a <strong>Spelling</strong> list at the bottom of <strong>Settings → Show details</strong>. We're starting with a few. Add a guest's name, a rank, a unit or an acronym the way your show spells it, and any wrong spellings you've seen. New transcripts, captions and clips for that show come out spelled your way. When you fix a misspelled name, check <strong>Always spell it this way for this show</strong> to add it to the list at the same time.</p>
          <p className="mt-3">Under the list, <strong>Recent fixes</strong> shows each fix and what it changed. <strong>Undo</strong> puts back what that one fix changed. You can also undo right after a fix, in the same window. Anything you edited since stays the way you left it, and a clip video we made again keeps the new spelling. Without the spelling list there's no undo once the spellings are merged, so look over what's checked before you press the button.</p>
        </Section>

        <Section n={6} id="scheduled" title="Recordings you have scheduled">
          <p>When you set a time for a recording, it shows at the top of your episode list, marked <strong>Scheduled</strong>, with the day, the time in your time zone, and the guest's name when we have it. You see it there so the day is never a surprise. Only you see it. It never goes in your feed, your show's website or your Social Bio Link.</p>
          <p className="mt-3">A recording lands here when you do any of these:</p>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>Invite a guest and give a day and time, in your studio or on Zoom.</li>
            <li>A guest books a time on your booking page.</li>
            <li>Set a time on a studio on your Studios page. That studio's card says <strong>Scheduled</strong> and the time too.</li>
          </ul>
          <p className="mt-3">It sits under the show it is for. Press it to open the studio, or the invitation if there is no studio. One recording is one line, even when an invitation and a studio are both set for it.</p>
          <p className="mt-3">Each line has three small icons on the right. The same three are on each line under <strong>Coming up</strong> on your Studios page. Hover over one to see its name.</p>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li><strong>Invite</strong> (a person with a plus) shows when nobody is invited yet. It opens Guests with this show, this day and time, and your studio already filled in. Add the guest's name and email and send it.</li>
            <li><strong>Reschedule</strong> (a calendar with a clock) shows once a guest is invited or booked. For a booking, it opens the page where the guest can pick another time, and they are told. For an invitation, it opens that invitation in Guests.</li>
            <li><strong>Open studio</strong> (a camera) opens that recording's studio. If a guest has no studio yet, it says <strong>Build studio</strong> and has a plus on it: press it and we make one. On a Zoom recording it opens the Zoom link instead, and it is left out when there is no link.</li>
            <li><strong>Delete</strong> (a trash can) asks first, in plain words. Say yes and the time comes off your list. A guest who booked a time gets an email that it is canceled. An invitation comes off your list in Guests. A studio stays, and only its time is cleared. Your recordings and episodes are never touched.</li>
          </ul>
          <p className="mt-3">After you record, the line is replaced by the episode we make from the recording, ready for you to work on. If the time passes and nothing was recorded, the line stays for a day as <strong>Not recorded yet</strong>, so you can still go in and record, then it goes away.</p>
          <p className="mt-4"><strong>Put it on the Events calendar.</strong> Each published or scheduled episode, and each scheduled recording, has a calendar icon with a plus: <strong>Add to Events</strong>. Press it to put it on the MilitaryVoices Events page, so people find your show there. You see what goes up first: the title, the day and time, the episode's picture (or your show's cover) and a line or two about it. Change the title or the words if you like, then press <strong>Add</strong>. If your show has a Guest Card style, the Events page shows a wide card: you, and your guest when we have their photo, also before a scheduled recording happens. If not, it shows the whole picture in a wide frame.</p>
          <p className="mt-3">On Events it has one button: <strong>Listen</strong> for an episode, <strong>Watch</strong> for a live show, <strong>See the show</strong> for a recording. Nobody signs up, and we send no emails. Once it's on, the icon turns into a check. Press the check to see its page. To change it or take it off, go to <strong>My events</strong>.</p>
          <p className="mt-3">After an episode comes out, one line may show under it: <strong>Put this on the Events calendar?</strong> Press <strong>Add</strong>, or <strong>Not now</strong>. We ask once for each episode.</p>
        </Section>

        <Section n={7} id="unlist" title="Taking it down">
          <p>The apps keep a show listed for as long as they can read its feed, so take it down in the apps first, then here.</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li><strong>Apple Podcasts:</strong> in Podcasts Connect, open your show and remove it from Apple Podcasts. It disappears within about a day.</li>
            <li><strong>Spotify:</strong> in Spotify for Creators, open your show's settings and remove it from Spotify, or ask Spotify's support to.</li>
            <li><strong>Here:</strong> on your Podcast screen, <em>Delete this show</em>. Its feed stops, so any app still reading it drops the show.</li>
          </ul>
          <p className="mt-3">Just want one episode gone? Open it on your Podcast screen and press <strong>Delete</strong>. It leaves your feed, and the apps drop it the next time they check. Deleting it here doesn't take it off YouTube; remove it in YouTube Studio if you posted it there.</p>
          <p className="mt-3">Deleted the wrong one? An episode, or a whole show with its episodes, waits in <strong>Recently deleted</strong> in your account menu for 15 days. <strong>Put it back</strong> and it returns as the same episode, in your feed again. See <Link href="/help/account#deleted" className="font-medium text-primary hover:underline">Recently deleted</Link>.</p>
        </Section>

        <Section n={8} id="move" title="Move your podcast to or from another host">
          <p>Your listeners follow your feed's address. When a show moves, the old address has to <strong>forward</strong> to the new one with a <strong>301 redirect</strong>, so every app moves over by itself and nobody has to subscribe again.</p>

          <p className="mt-5 font-semibold text-foreground">Moving your show here</p>
          <Step k="a" text={<>On your Podcast screen, paste your current feed address to import the show. Every episode comes over with its own ID, so no app plays one twice. Have a show here already? Press <strong>Add a show</strong>, then <strong>Bring in my podcast</strong>, then <strong>Use my RSS feed</strong>. It comes in as its own show, and your other shows don't change.</>} />
          <Step k="b" text={<>At your old host, find <strong>Redirect feed</strong> (sometimes <strong>Move to a new host</strong>), paste your new MilitaryVoices feed address and save.</>} />
          <Step k="c" text={<>Back here, press <strong>Check the redirect</strong>. When it says forwarding works, you're done: Apple and Spotify move over as each checks in, usually within a few days. Keep your old host's account until they have.</>} />

          <p className="mt-6 font-semibold text-foreground">Moving your show away</p>
          <Step k="a" text={<>Set up the show at your new host first.</>} />
          <Step k="b" text={<>Here, open <em>Settings → Redirect</em>, paste the new host's feed into <strong>Your new host's feed address</strong> and press <strong>Move my feed</strong>. Your feed then sends every app a 301 to the new address, and tells Apple the new one too.</>} />
          <Step k="c" text={<>Leave it in place for at least four weeks before deleting the show here, so every app has time to follow.</>} />
        </Section>

        <Section n={9} id="support" title="Help and contact">
          <ul className="list-disc space-y-2 pl-5">
            <li><strong>Email us:</strong>{" "}<a href={`mailto:${CONTACT}`} className="font-medium text-primary hover:underline">{CONTACT}</a>. We read every message and write back as soon as we can.</li>
            <li><strong>Search the help, or ask Alex:</strong>{" "}<Link href="/help" className="font-medium text-primary hover:underline">militaryvoices.io/help</Link>.</li>
          </ul>
          <p className="mt-3">If Alex can't answer, we email you the answer. It also opens in your Ask Alex chat the next time you're on the site. Then we teach Alex the answer, so she can help the next person straight away.</p>
        </Section>

        <div className="mt-12 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-5">
          <IconTile icon={Podcast} />
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">Your feed, your episodes and your downloads are on your Podcast screen.</p>
          <Button asChild className="gap-1.5 rounded-full bg-[#053877] text-white hover:bg-[#0a4a99]">
            <Link href="/host/dashboard/podcast">Open my Podcast screen <ArrowRight className="h-4 w-4" /></Link>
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

function Step({ k, text }: { k: string; text: React.ReactNode }) {
  return (
    <p className="mt-3 flex items-start gap-2">
      <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F0A71F] text-xs font-bold text-[#1a1200]">{k}</span>
      <span className="min-w-0 flex-1">{text}</span>
    </p>
  );
}
