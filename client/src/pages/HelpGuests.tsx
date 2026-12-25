import { useEffect } from "react";
import { Link } from "wouter";
import { NavBar } from "@/components/NavBar";
import { HelpArticle, HelpContact, HelpCta, HelpNote, HelpSection, HelpStep } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Mic2 } from "lucide-react";
import { useHiddenScreens } from "@/lib/hiddenScreens";
import { ADDONS, FREE_DISCOVERY, PLANS, cents } from "@shared/tokens";

/**
 * Guests in the menu (18 Dec 2026, the new nav): Invite a guest (with the
 * booking page under it), Find guests and Be a guest. They were tabs on the
 * Podcast screen before. The finders' labels are DiscoverPodcasts.tsx's.
 */
export default function HelpGuests() {
  const { hidden } = useHiddenScreens();
  useEffect(() => {
    document.title = "Guests: invite, find, or be one — MilitaryVoices.io help";
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Guests"
        title="Guests: invite one, find one, or be one"
        lead={<><strong>Guests</strong> in your menu opens to five pages: <strong>Invite a guest</strong>, <strong>Guest calendar</strong>, <strong>Booking page</strong>, <strong>Find guests</strong> and <strong>Be a guest</strong>. The two finders search {ADDONS.discovery.name} for you. It's included with {PLANS.pro.name}, and is a {cents(ADDONS.discovery.cents)} a month add-on on {PLANS.creator.name}.</>}
        toc={[["#invite", "Invite a guest"], ["#calendar", "Guest calendar"], ["#booking", "Your booking page"], ["#find", "Find guests"], ["#email", "Find their email"], ["#pitch", "Be a guest"], ["#saved", "Search and Saved"], ["#support", "Help and contact"]]}
      >
        <HelpSection n={1} id="invite" title="Invite a guest">
          <HelpStep k="a">In the menu, press <strong>Guests</strong> to open it, then press <strong>Invite a guest</strong>.</HelpStep>
          <HelpStep k="b">Add their name and email, where you'll record, and when. We email them from you. They answer a few questions and send their photo before the interview. Have more than one show? Pick it under <strong>For which show?</strong> It starts on the show your Social Bio Link is for.</HelpStep>
          <HelpStep k="c">Want them to pick the time? Check <strong>Let them pick a time from your booking page</strong>. The line above the form says if your booking page is on, with a link to its settings.</HelpStep>
          <HelpStep k="d">Ask the same questions each time? Press <strong>Save these questions as a template</strong> under your questions, or <strong>Save as template</strong> at the bottom, and name it. Next time, pick it from <strong>Use a template</strong> at the top of the form. It keeps your show, where you record, your note and your questions, not the guest, the date or the link.</HelpStep>
          <HelpStep k="e">Not ready to send? Just leave. What you type saves by itself as a draft a few seconds after you stop, and <strong>Saved</strong> with the time shows by the buttons. It's also kept in your browser, so a reload or a closed tab brings it back. Your draft waits under <strong>Drafts</strong> at the top of the page until you press <strong>Finish and send</strong>. <strong>Save draft</strong> saves it right away.</HelpStep>
          <HelpStep k="f">When your guest answers, we email you their answers. They're also on your <strong>Guest calendar</strong>: press <strong>See answers</strong> next to their name.</HelpStep>
        </HelpSection>

        <HelpSection n={2} id="calendar" title="Guest calendar: who's coming up">
          <HelpStep k="a">In the menu, press <strong>Guests</strong> to open it, then press <strong>Guest calendar</strong>. Everyone is in one list: the guests you invited and the guests who booked a time on your booking page.</HelpStep>
          <HelpStep k="b"><strong>Coming up</strong> is first, soonest at the top. <strong>Past</strong> is below it. Use <strong>Drafts</strong>, <strong>Waiting</strong>, <strong>Answered</strong> and <strong>Completed</strong> to see only those.</HelpStep>
          <HelpStep k="c">To add a guest's photo, press the circle next to their name and pick a picture. We may already show one from their answers or their episode. Press it to choose <strong>Change photo</strong> or <strong>Remove</strong>. The photo you pick stays, even if your guest sends their own later. We also use it as the episode's picture when we can tell which recording is theirs.</HelpStep>
          <HelpStep k="d">Press a guest to open them. You'll see their answers, then the guest brief. For someone who only booked a time, press <strong>Send questions</strong> next to their name.</HelpStep>
          <HelpStep k="e">Under the brief, press <strong>Write my introduction</strong> for a few lines to read out at the start of your show. Check them, then press <strong>Edit</strong> to change anything. Only you see them.</HelpStep>
          <HelpStep k="f">Need a studio for a guest who has a time? Press <strong>Build studio</strong>. We make one named for your guest, with the look of the last studio you recorded in (nothing made for that guest comes along), and the button changes to <strong>Open studio</strong>. It&rsquo;s on your <strong>Studios</strong> page&nbsp;too. Your guest&rsquo;s link stays the same, so open their studio before they join. On the same screen you can also delete the guest. If they booked on your booking page, <strong>Reschedule</strong> lets you pick a new time, and we tell them. Deleting a booking that's coming up cancels it, and we email them.</HelpStep>
          <HelpStep k="g">The top of the page says which calendar is connected. If none is, press <strong>Connect your calendar</strong>.</HelpStep>
        </HelpSection>

        <HelpSection n={3} id="booking" title="Your booking page and calendar">
          <HelpStep k="a">In the menu, press <strong>Guests</strong> to open it, then press <strong>Booking page</strong>. It sits under <strong>Guest calendar</strong>, and the <strong>Settings</strong> link on Invite a guest goes straight there.</HelpStep>
          <HelpStep k="b">Press <strong>Connect</strong> beside <strong>Your calendar</strong>, pick Google, Outlook or Apple, and follow the steps. Guests then only see times you're free.</HelpStep>
          <HelpStep k="c">Check the <strong>Off</strong> box to turn your booking page on. It then reads <strong>On</strong>. Press <strong>Edit</strong> next to it to set your title and picture, your hours, how long, and the gap between meetings, then <strong>Save</strong>. The title and picture show only on your booking page. Who booked is on your <strong>Guest calendar</strong>.</HelpStep>
          <HelpStep k="d">Want it on your <strong>Social Bio Link</strong>? Open its <strong>Content</strong> tab, press <strong>Book a meeting</strong>, then pick <strong>My MilitaryVoices booking page</strong>, or add another link. Visitors see the block only when it has a link and, if it's your own booking page, that page is on.</HelpStep>
        </HelpSection>

        <HelpSection n={4} id="find" title="Find guests">
          <HelpStep k="a">In the menu, press <strong>Guests</strong> to open it, then press <strong>Find guests</strong>.</HelpStep>
          <HelpStep k="b">Search by a topic they're known for, or a name. People who've been guests on podcasts come up, the most-booked first.</HelpStep>
          <HelpStep k="c">Open someone. Under <strong>Book them</strong>:</HelpStep>
          <ul className="mt-3 list-disc space-y-2 pl-12">
            <li><strong>Invite to my show</strong> opens <strong>Invite a guest</strong> with their name filled in, and their email if you found it.</li>
            <li><strong>Find their email</strong> (below).</li>
            <li><strong>Save to Guests</strong> keeps them for later.</li>
          </ul>
        </HelpSection>

        <HelpSection n={5} id="email" title="Find their email">
          <p><strong>Find their email</strong> looks a person up by their X account. Each one uses a contact email from your month:</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>{ADDONS.discovery.reveals} a month with {ADDONS.discovery.name}, or {FREE_DISCOVERY.reveals} with {PLANS.creator.name} on its own.</li>
            <li>Used them all? Each one after that is <strong>1 credit</strong>. Once you've paid for one, it's free to see again.</li>
            <li>No X account on file for them? The button is grayed out.</li>
          </ul>
          <p className="mt-3">See <Link href="/help/account#credits" className="font-medium text-primary hover:underline">credits and {ADDONS.discovery.name}</Link>.</p>
        </HelpSection>

        <HelpSection n={6} id="pitch" title="Be a guest">
          <HelpStep k="a">In the menu, press <strong>Guests</strong> to open it, then press <strong>Be a guest</strong>.</HelpStep>
          <HelpStep k="b">Search what you'd talk about: leadership, transition, faith. You'll see podcasts that have guests and put out an episode in the last 90 days.</HelpStep>
          <HelpStep k="c">Open one to see its host and how to reach them.</HelpStep>
          <HelpStep k="d">Under <strong>Pitch yourself</strong>, say what you'd talk about (or leave it and we'll suggest), then press <strong>Write my pitch</strong>. SI writes it from your Social Bio Link and your show.</HelpStep>
          <HelpStep k="e">Read it and change anything. Press <strong>Open in my email</strong> to send it from your own email, or <strong>Copy</strong>. <strong>Write another</strong> gives you a fresh one.</HelpStep>
          <HelpNote>No email for a show? Paste your pitch into their website's contact form, or send it to them on social.</HelpNote>
        </HelpSection>

        <HelpSection n={7} id="saved" title="Search and Saved">
          <p>At the top of both finders, switch between <strong>Search</strong> and what you've saved: <strong>Saved guests</strong> on Find guests, <strong>Saved shows</strong> on Be a guest.</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>Open one to pick up where you left off.</li>
            <li>Press its <strong>✕</strong> to take it off the list.</li>
          </ul>
          {!hidden.has("discovery") && <p className="mt-3">Your saved guests are in <strong>Search profiles</strong> too, under Saved.</p>}
        </HelpSection>

        <HelpContact n={7} />

        <HelpCta icon={Mic2} text="Press Guests in your menu for Invite a guest, Booking page, Find guests and Be a guest." label="Find a guest" href="/host/dashboard/find-guests" />
      </HelpArticle>
      <SiteFooter />
    </div>
  );
}
