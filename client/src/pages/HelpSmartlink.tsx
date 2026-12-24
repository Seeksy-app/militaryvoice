import { useEffect } from "react";
import { NavBar } from "@/components/NavBar";
import { HelpArticle, HelpContact, HelpCta, HelpNote, HelpSection, HelpStep, HelpSub } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Globe } from "lucide-react";
import { useHiddenScreens } from "@/lib/hiddenScreens";
import { INTRO_VOICES } from "@shared/bio";

/**
 * SmartLink: the Hero top's sliders and the talking intro. The labels are
 * BioBuilder.tsx's; the voices come from shared/bio.ts, so a new voice shows
 * here on its own.
 */
export default function HelpSmartlink() {
  const fans = !useHiddenScreens().hidden.has("fans");
  useEffect(() => {
    document.title = "Your Social Bio Link — MilitaryVoices.io help";
  }, []);
  const marines = INTRO_VOICES.filter((v) => ["Brock", "Sarge", "Jerry"].includes(v.id));

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Social Bio Link"
        title="Your Social Bio Link: the top of your page and your talking intro"
        lead={<>Your Social Bio Link is your page at militaryvoices.io/you: your podcast, your links, and a way for listeners to reach you. It's free. Press <strong>Social Bio Link</strong> in the menu to edit it; the phone beside the editor shows your changes as you make them.</>}
        toc={[["#hero", "Change the top of your page"], ["#intro", "Your talking intro"], ["#voices", "Picking a voice"], ...(fans ? [["#fans", "Email your fans"] as [string, string]] : []), ["#website", "Your podcast website"], ["#support", "Help and contact"]]}
      >
        <HelpSection n={1} id="hero" title="Change the top of your Social Bio Link">
          <p>Hero puts your photo right across the top of your page, with your name over it.</p>
          <HelpStep k="a">Open the <strong>Design</strong> tab. Under <strong>Layout</strong>, in <strong>Top of the page</strong>, pick <strong>Hero</strong>.</HelpStep>
          <HelpStep k="b">With a photo on your page, four sliders appear under it:</HelpStep>
          <ul className="mt-3 list-disc space-y-2 pl-12">
            <li><strong>Name size</strong>: smaller or bigger.</li>
            <li><strong>Name position</strong>: moves your name, and what's under it, up or down the photo.</li>
            <li><strong>Photo position</strong>: moves the photo up or down, if it cuts off a head.</li>
            <li><strong>Photo size</strong>: zooms in. The photo always fills the top.</li>
          </ul>
          <HelpStep k="c">Not happy? Press <strong>Reset</strong> to put them all back.</HelpStep>
          <HelpNote>Your photo or logo already says your name? Turn off <strong>Show my name</strong>.</HelpNote>
        </HelpSection>

        <HelpSection n={2} id="intro" title="Your talking intro">
          <p>Your profile photo, saying hello to everyone who opens your page. It sits in a bubble; visitors tap it to hear you. Up to 45 seconds.</p>
          <HelpStep k="a">Open the <strong>Profile</strong> tab and add a clear profile photo of your face, looking at the camera.</HelpStep>
          <HelpStep k="b">Find <strong>Your talking intro</strong>. Choose <strong>In my voice</strong> and press <strong>Record my hello</strong>, or <strong>Type it, pick a voice</strong>.</HelpStep>
          <HelpStep k="c">Press <strong>Make my talking intro</strong>. It takes a few minutes; keep working, even on another tab.</HelpStep>
          <HelpStep k="d">When it's ready, it's on your page. Use the switch to turn it off or on, tap a spot on the little phone under <strong>Where it goes</strong> to move it, and pick <strong>What the bubble says</strong>.</HelpStep>
          <p className="mt-3">Want a different one? Press <strong>Make a new one</strong>.</p>
        </HelpSection>

        <HelpSection n={3} id="voices" title="Picking a voice">
          <p>With <strong>Type it, pick a voice</strong>, type what you'd like to say, choose <strong>Man's voice</strong> or <strong>Woman's voice</strong>, then pick one from the list. Press <strong>Hear it</strong> for a sample first.</p>
          <HelpSub>Marine voices</HelpSub>
          <p className="mt-2">Three voices were picked for this community:</p>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            {marines.map((v) => <li key={v.id}><strong>{v.id}</strong>: {v.note}.</li>)}
          </ul>
          <p className="mt-3">They're under Man's voice, with the others.</p>
        </HelpSection>

        {fans && <HelpSection n={4} id="fans" title="Email your fans">
          <p>Everyone who signs up with the <strong>Stay in touch</strong> block on your Social Bio Link is on your list, and you can write to them.</p>
          <HelpStep k="a">In the menu, under <strong>Audience</strong>, press <strong>Email</strong>. It shows how many fans have signed up.</HelpStep>
          <HelpStep k="b">Press <strong>New email</strong>. Start from a personal note, a new episode or a newsletter, or press <strong>Or have SI write it</strong> and say what it's about.</HelpStep>
          <HelpStep k="c">Add blocks (text, heading, picture, button, callout, divider) and watch the email take shape beside them (on a phone, below them). Press <strong>First name</strong> above a text box to greet each fan by name. Press <strong>Send me a test</strong> to see it in your own inbox.</HelpStep>
          <HelpStep k="d">Press <strong>Review &amp; send</strong>, then <strong>Send now</strong> or <strong>Schedule</strong>. You can still change a scheduled email, and it keeps its time. To stop it, open it and press <strong>Don't send it</strong>.</HelpStep>
          <HelpNote>It comes from <strong>Your show via MilitaryVoices</strong>, and replies come to you. Your Social Bio Link's cover picture sits at the top. You can send one email a day, and every fan can unsubscribe from your emails in one click. People who only asked for a reminder of your show aren't on this list.</HelpNote>
        </HelpSection>}

        <HelpSection n={fans ? 5 : 4} id="website" title="Your podcast website">
          <p>Every Social Bio Link comes with a free website for your show at militaryvoices.io/you/show. Your episodes appear on it by themselves.</p>
          <HelpStep k="a">In the menu, under <strong>Social Bio Link</strong>, press <strong>Website</strong>. Your show's name, about and listen links are filled in for you. At the top are your site's name and where it stands: <strong>Published</strong>, or <strong>Draft changes</strong> when you've changed something visitors don't see yet. Under that is your website's menu: <strong>Design &amp; Templates</strong>, <strong>Pages &amp; Content</strong>, <strong>Version History</strong> and <strong>Website Settings</strong>. On a phone they read Design, Pages, History and Settings.</HelpStep>
          <HelpStep k="b">On <strong>Design &amp; Templates</strong>, pick a look at the top. There are eight, and you can scroll the row to see them all. <strong>Classic</strong> is your cover art with a clean list of episodes. <strong>Warm</strong> is cream paper with a book-style headline. <strong>Bold</strong> is a dark page with big headlines and your cover art large. <strong>Plain</strong> is words first: one clean column. <strong>Night</strong> is a dark page with your name and listen links in a side panel. <strong>Magazine</strong> has a masthead, one lead story and a few cards. <strong>Screen</strong> is video first, made for shows on YouTube. <strong>Spotlight</strong> is a full-screen photo of you with your headline over it. Every look uses your colors and logo. Warm, Bold, Screen and Spotlight show your main picture too. The preview shows it with your real site. Press <strong>Apply</strong> to keep it, or <strong>Cancel</strong>.</HelpStep>
          <HelpStep k="c">Change your words, colors, logo, main picture and listen links on the left. Picture not sitting right? Under <strong>Main picture</strong>, press <strong>Adjust</strong>. <strong>Fit</strong> shows the whole picture and <strong>Fill</strong> fills the space. Drag it or press the arrows to move it, and use <strong>Zoom</strong> to get closer. <strong>Reset</strong> puts it back. Short on words? Press <strong>Write it for me</strong> under About, then <strong>Use this</strong> or <strong>Keep mine</strong>. In <strong>Website Settings</strong>, use the switches to show or hide latest episodes, Be a guest, a newsletter signup, and your media kit. Your site's address is there too, and the switch that turns your whole site off and on.</HelpStep>
          <HelpStep k="d">Colors not quite right? Under <strong>Brand colors</strong>, type a hex code like #053877 in the box beside a color, or press the color to pick one. If the words would be hard to read, a note under the colors says so. To change all four at once, pick one of the <strong>Color sets</strong>, like MV Navy &amp; Gold or Olive Drab. If your show has a cover picture, the first set is <strong>From your cover art</strong>: four colors taken from your cover and made easy to read. <strong>Undo colors</strong> puts back the colors you had when you opened the editor.</HelpStep>
          <HelpStep k="e">See it on a computer or a phone with <strong>Desktop</strong> and <strong>Mobile</strong>, and look at an episode page with <strong>Episode</strong>. <strong>Pages &amp; Content</strong> lists your episodes: press <strong>Preview</strong> beside one to see its page. <strong>Preview website</strong> at the top opens your whole site in a new tab, or full screen on a phone.</HelpStep>
          <HelpStep k="f">Press <strong>Publish site</strong> the first time, and <strong>Publish changes</strong> after that. Until then, visitors see your site as it was. After you publish, give it about a minute before everyone sees the change.</HelpStep>
          <HelpStep k="g">Want an earlier version back? Open <strong>Version History</strong>. A version is saved each time you publish, pick a new look, use Write it for me or restore, and we keep your last 30. Each one shows when it was made, what made it, and a line about what changed; <strong>Live now</strong> marks what visitors see. Press <strong>Preview</strong> to see that version on your real site, and <strong>Back to your draft</strong> to return. Press <strong>Restore</strong>, then <strong>Restore</strong> again to make it your draft, or <strong>Restore and publish</strong> to put it live too. Your current version is saved first, so nothing is lost.</HelpStep>
          <HelpNote>Your changes save as you go. Changed your mind? <strong>Discard changes</strong> puts back what's live. When someone signs up for your newsletter on your site, {fans ? <>they land in <strong>Audience</strong> on your email list, and you'll see a note in your Social Bio Link messages. Nothing is sent to them until you write to your list.</> : <>we save them to your list, and you'll see a note in your Social Bio Link messages. Nothing is sent to them.</>} Taking off "Powered by Military Voices" comes with Scale and Pro, and your own web address (like yourshow.com) is coming later. Website is opening to podcasters a few at a time, so if it isn't in your menu yet, it's on its way.</HelpNote>
        </HelpSection>

        <HelpContact n={fans ? 6 : 5} />

        <HelpCta icon={Globe} text="Edit your page and see it change on the phone beside it." label="Open my Social Bio Link" href="/host/dashboard/page" />
      </HelpArticle>
      <SiteFooter />
    </div>
  );
}
