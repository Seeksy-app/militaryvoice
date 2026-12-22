import { useEffect } from "react";
import { Link } from "wouter";
import { NavBar } from "@/components/NavBar";

// The privacy policy and terms, at the URLs registered on the Google OAuth
// consent screen. A reviewer clicks both, so they have to be public, reachable
// without signing in, and actually describe what the software does — which is
// also the only reason to write them.

const HEADLINE_FONT = { fontFamily: "'General Sans', 'Inter', sans-serif" } as const;
const UPDATED = "4 December 2026";
const CONTACT = "hello@militaryvoices.ai";

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  useEffect(() => {
    document.title = `${title} — MilitaryVoices.io`;
  }, [title]);

  return (
    <div className="min-h-screen">
      <NavBar />
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl" style={HEADLINE_FONT}>
          {title}
        </h1>
        <p className="mt-3 text-[15px] text-foreground">
          Operated by <span className="font-semibold">OHIOWA Management Group LLC</span> · Powered by Applied Growth Technologies
        </p>
        <p className="mt-1 text-sm text-muted-foreground">Last updated {UPDATED}</p>
        <div className="mt-10 flex flex-col gap-8 text-[15px] leading-relaxed text-foreground">{children}</div>
        <div className="mt-14 border-t border-border pt-6 text-sm text-muted-foreground">
          Questions about any of this? Write to{" "}
          <a className="text-primary hover:underline" href={`mailto:${CONTACT}`}>
            {CONTACT}
          </a>
          . See also our{" "}
          <Link href={title === "Privacy policy" ? "/terms" : "/policy"} className="text-primary hover:underline">
            {title === "Privacy policy" ? "terms of service" : "privacy policy"}
          </Link>
          .
        </div>
      </div>
    </div>
  );
}

function Section({ heading, children, id }: { heading: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-lg font-semibold tracking-tight" style={HEADLINE_FONT}>
        {heading}
      </h2>
      <div className="mt-2 flex flex-col gap-3 text-muted-foreground">{children}</div>
    </section>
  );
}

export function PrivacyPolicy() {
  return (
    <Shell title="Privacy policy">
      <p className="text-base text-foreground">
        MilitaryVoices.io is a platform for running live, multi-speaker podcast events, operated by OHIOWA
        Management Group LLC, a Texas limited liability company ("we"). This explains what we hold
        about you, why, and how to get rid of it. It is written to be read, not to protect us.
      </p>

      <Section heading="What we collect">
        <p>
          <strong className="text-foreground">If you book a slot:</strong> your name, email address, phone number if
          you give one, your show's name and description, your photo, your links and social handles, and whatever you
          tell us about your show — guests, questions, and how you normally record.
        </p>
        <p>
          <strong className="text-foreground">If you upload material:</strong> intros, outros, sponsor reels, images
          and slides you send us to play during your slot.
        </p>
        <p>
          <strong className="text-foreground">If you appear in the studio:</strong> your camera and microphone while
          you are connected, and a recording of your segment if the producer records it.
        </p>
        <p>
          <strong className="text-foreground">If you sign in:</strong> your email address and a short-lived code. We
          have no passwords, because we never ask for one.
        </p>
      </Section>

      {/* The carriers read this when they approve our texting (A2P 10DLC):
          keep the no-sharing sentence and the STOP/HELP wording. */}
      <Section heading="Text messages">
        <p>
          If you give us your mobile number, we use it only to text you about an event you're taking part in: when
          you're on, the green room link, and changes to the schedule. Message frequency varies, usually a few texts
          around your slot. Message and data rates may apply.
        </p>
        <p>
          Reply STOP at any time to stop, and HELP for help. You can also remove your number from your profile.
        </p>
        <p>
          <strong className="text-foreground">We do not sell, rent or share your mobile number or your consent to receive
          texts with any third party or affiliate for marketing purposes.</strong> Text messaging originator opt-in data
          and consent are never shared with anyone. The only company that handles your number is our texting provider,
          SimpleTexting, to deliver the messages.
        </p>
      </Section>

      <Section heading="If you connect your YouTube channel" id="youtube">
        <p>
          Connecting is optional and exists so your live shows, and the episodes and clips you choose to post, go out
          on your own channel: when you press Go live in your studio, when your booked event slot comes up, or when
          you press Post or Schedule. When you connect, we store a Google refresh token, your channel ID and your
          channel name.
        </p>
        <p>
          We use that access to show you which channel is connected; to create a live broadcast on your channel each
          time you go live (or at your booked time) and get the stream endpoint we send your show to; and, only when
          you press Post or Schedule on an episode or clip and have chosen YouTube, to upload that video to your
          channel with the title, description, picture and captions you set. We never upload, change or delete
          anything on your channel on our own, we do not read, edit or delete your other videos, comments, ratings or
          subscribers, and we never look at your analytics.
        </p>
        <p>
          Disconnecting from your dashboard deletes the token, the channel ID and the channel name immediately. You can
          also revoke us at any time from your Google account's security settings.
        </p>
        <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
          MilitaryVoices.io's use and transfer of information received from Google APIs to any other app will adhere to
          the{" "}
          <a
            className="text-primary hover:underline"
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
        <p>
          Connecting uses YouTube API Services. By connecting, you agree to the{" "}
          <a className="text-primary hover:underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube Terms of Service</a>
          , and Google's handling of your data is described in the{" "}
          <a className="text-primary hover:underline" href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google Privacy Policy</a>
          . You can revoke our access at any time from your{" "}
          <a className="text-primary hover:underline" href="https://security.google.com/settings/security/permissions" target="_blank" rel="noreferrer">Google security settings</a>
          . We keep the refresh token only while your channel is connected; we do not store any other YouTube data, other than the link to a video we uploaded for you, and
          we never share it with anyone.
        </p>
        <p>
          We don't use YouTube data for advertising, we don't sell it, and nobody at MilitaryVoices.io reads it, unless
          you ask us to help with a problem, it's needed for security, or the law requires it. We set one sign-in
          cookie in your browser so you stay signed in; we don't use cookies to track you for YouTube or for ads.
        </p>
      </Section>

      <Section heading="If you connect your Zoom account" id="zoom">
        <p>
          Connecting is optional and exists for one purpose: so the Zoom cloud recordings you choose come into your
          Library, where Pōstify can make clips and a clean episode from them. You connect from Integrations in your
          dashboard, through our Zoom app, MilitaryVoices.
        </p>
        <p>
          <strong className="text-foreground">What we access.</strong> When you connect, we read your Zoom user ID,
          account ID and email address, once. After that we read the list of your cloud recordings and the files in
          them. We use that only to show your recent recordings when you press Import past recordings, and to download
          the video of a recording you pick, or of each new one while automatic import is on. Zoom also tells us when a
          new cloud recording is ready and when you remove the app. We do not read your meetings, chats, contacts or
          calendar.
        </p>
        <p>
          <strong className="text-foreground">What we store, and how.</strong> Your Zoom access and refresh tokens,
          your Zoom user ID, account ID and email address, and your automatic-import setting. They are kept in our
          database, encrypted at rest, and never sent to a browser. The videos you import are copied to private storage
          (Cloudflare R2), with each meeting's topic, date, length and size so your Library can show them.
        </p>
        <p>
          <strong className="text-foreground">What we never do.</strong> We never change, delete or share anything in
          your Zoom account. We never sell your Zoom data or use it for advertising. We share it only with the services
          named under{" "}
          <a className="text-primary hover:underline" href="#who-else">Who else touches it</a>, and only what each
          needs. For example, a recording you bring in goes to ElevenLabs and Deepgram to be turned into text.
        </p>
        <p>
          <strong className="text-foreground">How long we keep it.</strong> The connection is kept only while Zoom is
          connected. Press Disconnect on the Zoom card in Integrations, or remove MilitaryVoices in the Zoom App
          Marketplace (Manage → Added Apps → Remove), and we delete the tokens, your Zoom IDs and your Zoom email
          address at once. Disconnecting also asks Zoom to revoke our access. Videos you imported stay in your Library
          until you delete them there (⋯ → Delete), which deletes our copy, or until you ask us to delete your account.
          Your recordings in Zoom are never touched.
        </p>
        <p>
          Step-by-step instructions for adding, using and removing the app are at{" "}
          <Link href="/help/zoom" className="text-primary hover:underline">militaryvoices.io/help/zoom</Link>.
        </p>
      </Section>

      <Section heading="If you connect LinkedIn" id="linkedin">
        <p>
          Connecting is optional and exists for one purpose: so you can go live on your LinkedIn profile, or on a
          company Page you run, when you press Go live in your studio.
        </p>
        <p>
          <strong className="text-foreground">What we store.</strong> A LinkedIn access token, your LinkedIn member ID
          or the Page's ID, and the name of your profile or Page. If you connect a Page, we read the list of Pages you
          run so you can pick one. Nothing else.
        </p>
        <p>
          <strong className="text-foreground">What we do with it.</strong> Each time you go live, we set up a LinkedIn
          Live event, send your show to it, post the live video on your profile or Page, and end the event when you
          stop. We don't read your feed, messages, connections or followers, and we never post anything else.
        </p>
        <p>
          <strong className="text-foreground">How long we keep it.</strong> LinkedIn's token lasts 60 days. Press
          Disconnect and we ask LinkedIn to cancel it and delete it from our side at once. You can also remove our app
          in your LinkedIn settings.
        </p>
      </Section>

      {/* Google's verification reviewer reads this (4 Dec 2026). Say only what the code does. */}
      <Section heading="How we protect your data" id="security">
        <p>
          Everything between your browser and our site is sent over HTTPS, which encrypts it on the way. So is
          everything between our servers and Google, YouTube, Zoom and LinkedIn.
        </p>
        <p>
          When you connect YouTube, Zoom or LinkedIn, we get tokens that let us act for you. We encrypt those tokens with
          AES-256-GCM before we save them, and our database is also encrypted on disk. Stream keys you save are
          encrypted the same way.
        </p>
        <p>
          Your tokens stay on our servers. We never send them to your browser, and we never write them to our logs.
          Only the people on our team who need your data to run the service, or to help you when you ask, can reach it.
        </p>
        <p>
          We don't sell Google user data. We follow Google's Limited Use rules, as we explain in the{" "}
          <a className="text-primary hover:underline" href="#youtube">YouTube section</a> above.
        </p>
        <p>
          When you disconnect YouTube, Zoom or LinkedIn, we delete your tokens right away. You can also ask us to delete them,
          or your whole account, by writing to{" "}
          <a className="text-primary hover:underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>.
        </p>
      </Section>

      <Section heading="If you link your social accounts">
        <p>
          Linking the accounts you post from does two things: they show as follow buttons on your card in the public
          lineup, and they're where we can send clips from your segment. We store the platform, the handle and the
          public follower count the platform reports.
        </p>
        <p>
          Separately, and only if you switch it on in your dashboard, we ask a third-party service —{" "}
          <a className="text-primary hover:underline" href="https://influencers.club" target="_blank" rel="noreferrer">
            influencers.club
          </a>{" "}
          — for the public audience figures attached to those handles: follower counts, typical engagement, and
          aggregate audience makeup such as country and age bands. We pass it the handle and nothing else. It has no
          access to your accounts, and neither do we beyond what you granted for posting.
        </p>
        <p>
          Those figures are used to tell sponsors the size of the audience this event reaches. They are published as a
          combined total across the shows that opted in — never as a per-person list, and never attached to your name
          without asking you first. The switch is off until you turn it on, and turning it off stops your figures being
          counted from that moment.
        </p>
        <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm">
          A combined following is not the same as the number of distinct people, and we say so wherever we publish it.
          We will not present a sum as deduplicated reach.
        </p>
      </Section>

      <Section heading="What is public, and what is not">
        <p>
          Your show name, host name, photo, links and slot time appear on the public lineup — that is the point of
          booking one. Your email address, phone number and anything you write in the production notes stay with the
          production team and are never published.
        </p>
        <p>
          Stream keys and access tokens are stored server-side and are never sent back to a browser. Where we show one
          at all, we show the last four characters.
        </p>
      </Section>

      <Section heading="Who else touches it" id="who-else">
        <p>
          We use a small number of services to run MilitaryVoices.io, and share only what each needs:{" "}
          <strong className="text-foreground">LiveKit</strong> (live audio and video),{" "}
          <strong className="text-foreground">Cloudflare R2</strong> (recordings),{" "}
          <strong className="text-foreground">Supabase</strong> (database and uploaded material),{" "}
          <strong className="text-foreground">Vercel</strong> (hosting),{" "}
          <strong className="text-foreground">Resend</strong> (email),{" "}
          <strong className="text-foreground">Stripe</strong> (payments), and{" "}
          <strong className="text-foreground">Upload-Post</strong> (only if you ask us to post something to your own
          social accounts).
        </p>
        <p>
          We also use three AI services on the audio and words you give us, and each gets only what its job needs:{" "}
          <strong className="text-foreground">ElevenLabs</strong> (turns recordings into text, and gives our assistant
          its voice), <strong className="text-foreground">Deepgram</strong> (live captions and transcripts while you
          record or go live), and <strong className="text-foreground">Anthropic</strong>, the company that makes Claude
          (answers your questions, picks clips, and helps write titles and descriptions).
        </p>
        <p>We do not sell your information, and we do not use it for advertising.</p>
      </Section>

      <Section heading="How long we keep it">
        <p>
          Your profile and bookings stay until you ask us to remove them. Recordings of your segment stay until you
          delete them or ask us to. Sign-in codes expire after fifteen minutes and are single-use.
        </p>
        <p>
          Ask us at {CONTACT} and we will delete your account, your bookings, your uploads and your recordings. We will
          confirm when it is done.
        </p>
      </Section>

      <Section heading="Your rights over your data" id="your-rights">
        <p>Wherever you live, you can ask us to:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li><strong className="text-foreground">see it</strong> — a copy of what we hold about you;</li>
          <li><strong className="text-foreground">correct it</strong> — fix anything that is wrong;</li>
          <li><strong className="text-foreground">delete it</strong> — your account and everything in it;</li>
          <li><strong className="text-foreground">export it</strong> — your details and recordings in a format you can take elsewhere;</li>
          <li><strong className="text-foreground">stop or limit a use of it</strong> — such as your audience figures.</li>
        </ul>
        <p>
          Email {CONTACT} from the address on your account and say what you would like. If you write from another
          address, we may ask you to confirm it's you first. It's free, and we respond within 30 days. Much of it you
          can also do yourself: edit your details in your dashboard, delete uploads and imports from your Library, and
          disconnect YouTube, Zoom or social accounts in Integrations.
        </p>
        <p>
          If you are in the UK, the EU or a US state with its own privacy law, you also have the right to complain to
          your local data protection authority. We would rather you told us first, so we can put it right.
        </p>
      </Section>

      <Section heading="Children">
        <p>MilitaryVoices.io is for adults. We do not knowingly collect information from anyone under 13.</p>
      </Section>

      <Section heading="Changes">
        <p>
          If we change this in a way that matters, we will email everyone with a booking rather than quietly updating
          the date at the top.
        </p>
      </Section>
    </Shell>
  );
}

export function TermsOfService() {
  return (
    <Shell title="Terms of service">
      <p className="text-base text-foreground">
        These are the terms for using MilitaryVoices.io, which is operated by OHIOWA Management Group LLC,
        a Texas limited liability company ("we"). Booking a slot or signing in means you accept them. Questions:
        hello@militaryvoices.ai.
      </p>

      <Section heading="What the service is">
        <p>
          We run live, multi-speaker podcast events. You can book a slot, upload material for your segment, appear in
          our studio, and optionally send your segment to your own channels at the same time.
        </p>
        <p>
          Slots are free for podcasters at present. If that changes, it will not change for a booking you already hold.
        </p>
      </Section>

      <Section heading="Your content stays yours">
        <p>
          Everything you bring — your show, your recordings, your uploads — remains yours. You give us permission to
          broadcast, record and distribute your segment as part of the event, and to show your show's name, photo and
          links on the public lineup.
        </p>
        <p>
          You keep the recording of your own segment and can do whatever you like with it. We may use short excerpts to
          promote the event.
        </p>
      </Section>

      <Section heading="Text messages">
        <p>
          MilitaryVoices.io show-day texts: if you add your mobile number to your profile or booking, you agree to
          receive texts about events you're taking part in, such as when you're on and the green room link. Message
          frequency varies. Message and data rates may apply. Reply STOP to opt out at any time, or HELP for help, or
          email hello@militaryvoices.ai. Carriers are not liable for delayed or undelivered messages. See our privacy
          policy for how we handle your number.
        </p>
      </Section>

      <Section heading="What you're responsible for">
        <p>
          That you have the right to broadcast what you bring — your own material, your guests' consent, and any music
          or clips you play. If a rights holder objects to something you played, that is yours to resolve.
        </p>
        <p>
          Keep it lawful and keep it civil. We will end a segment that becomes abusive, harassing, or is used to
          impersonate someone, and we may decline future bookings.
        </p>
      </Section>

      <Section heading="Live means live">
        <p>
          A live event can go wrong. Connections drop, cameras fail, platforms have outages. We will do our best —
          there is a standby clip and a producer watching — but we cannot promise your segment will air without
          interruption, and we are not liable for a slot that doesn't go to plan.
        </p>
        <p>
          If you don't appear for your slot, we will fill it. Tell us as early as you can and we will try to move you.
        </p>
      </Section>

      <Section heading="Your own channels">
        <p>
          If you connect YouTube or paste a stream key, you are asking us to broadcast to that account on your behalf
          when you go live or your slot comes up. Their rules apply to you there as well as ours here, and a strike on your channel is
          between you and them.
        </p>
      </Section>

      <Section heading="Your audience figures">
        <p>
          If you switch on audience figures in your dashboard, you're letting us count the public follower and
          engagement numbers attached to your linked handles toward the combined audience we quote to sponsors, and to
          retrieve those numbers from a third-party data provider. You can switch it off at any time; we stop counting
          you from then on, though anything already printed or sent stays as it was printed.
        </p>
        <p>
          We publish combined totals, not lists of individuals, and we state the date the figures were read. We don't
          claim a sum of followings is a count of distinct people.
        </p>
      </Section>

      <Section heading="Ending it">
        <p>
          You can leave whenever you like — cancel your booking from your dashboard, or write to us and we will remove
          your account and everything in it. We may suspend access for anyone breaking the terms above.
        </p>
      </Section>

      <Section heading="The dull but necessary part">
        <p>
          The service is provided as it is, without warranty. To the extent the law allows, our liability to you is
          limited to what you have paid us, which for podcasters is currently nothing. These terms are governed by the
          law of the State of Texas.
        </p>
      </Section>
    </Shell>
  );
}
