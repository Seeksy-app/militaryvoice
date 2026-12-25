import { useEffect } from "react";
import { NavBar } from "@/components/NavBar";
import { HelpArticle, HelpContact, HelpCta, HelpNote, HelpSection, HelpStep, HelpSub } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Video } from "lucide-react";
import { useRadioSwitch } from "@/lib/radioSwitch";

/**
 * Your studio (/help/studio; /help/rooms redirects here). Called "Rooms" until 21 Nov 2026.
 * The labels are the real ones in the studio itself (MyStudio.tsx, components/room/*) and on
 * the dashboard's Studio screen (StudioHome.tsx); the messages are server/myStudio.ts's.
 */
export default function HelpRooms() {
  const radioOn = useRadioSwitch() === "on";
  useEffect(() => {
    document.title = "Your studio — MilitaryVoices.io help";
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Studio"
        title="Your studio: record and go live with guests"
        lead={<>Your studio is yours any time. Bring guests in on a link, switch scenes, show your logo and banners, record, and go live if you like. What you record lands in your Library, ready for Pōstify.</>}
        toc={[["#enter", "Go into your studio"], ["#invite", "Invite a guest"], ["#scenes", "Scenes and your look"], ["#backstage", "On stage and backstage"], ["#record", "Record"], ["#live", "Go live"], ["#keys", "Streaming keys"], ["#saves", "What saves by itself"], ["#support", "Help and contact"]]}
      >
        <HelpSection n={1} id="enter" title="Go into your studio">
          <HelpStep k="a">Sign in to your dashboard and press <strong>Studio</strong> in the menu.</HelpStep>
          <HelpStep k="b">Check your camera and microphone, and your name as it shows on screen. A title is optional.</HelpStep>
          <HelpStep k="c">Under your camera, <strong>Look behind you</strong> shows what's in your shot. Tidy up, keep anything private out of view, and avoid a bright window behind you. Turn on <strong>Blur</strong> to soften your background.</HelpStep>
          <HelpStep k="d"><strong>Hear how you sound:</strong> press <strong>Test my sound</strong> and say a few words. It plays them back so you hear what your guests will hear. If we couldn't hear you, pick another mic, move closer and press <strong>Try again</strong>.</HelpStep>
          <p className="mt-3">Neither check stops you going in.</p>
          <HelpStep k="e">Press <strong>Enter studio</strong>. Going in doesn't start anything: you choose when to record and when to go live.</HelpStep>
          <HelpNote>No picture or sound? Your browser needs your OK. Press the camera icon in the address bar, allow the camera and microphone for this site, then reload the page.</HelpNote>
          <p className="mt-4">The bar at the bottom has Mic, Camera, Share (your screen), Invite, Settings and Leave. On a computer it also has Teleprompter. Press <strong>Share</strong> and your screen goes on stage in whatever scene is on: in the scene's Media box if it has one, or big with everyone beside it. Press <strong>Stop share</strong> and the scene comes back as it was. When you leave, you'll see <strong>You've left your studio</strong>. Press <strong>Go back in</strong>, or <strong>Open your Library</strong> to see what you recorded.</p>
        </HelpSection>

        <HelpSection n={2} id="invite" title="Invite a guest">
          <p>Your studio has one invite link. Guests don't need an account. They open the link, type their name, and press <strong>Join</strong>.</p>
          <HelpStep k="a">In your studio, press <strong>Invite guests</strong> at the top. It copies your link.</HelpStep>
          <HelpStep k="b">Send it to your guest by text or email.</HelpStep>
          <HelpStep k="c">They check their camera and mic, type their name and press <strong>Join</strong>.</HelpStep>
          <HelpSub>Want a fresh link?</HelpSub>
          <p className="mt-2">In your studio, open <strong>People</strong> and press <strong>New link</strong> under your invite link. The old link stops working at once. Anyone who opens it is told to ask you for a new one.</p>
        </HelpSection>

        <HelpSection n={3} id="scenes" title="Scenes and your look">
          <p>On a computer, your scenes are on the left and <strong>Your look</strong> is on the right. What you change shows on the stage straight away, and it's what your recording and your live show see.</p>
          <HelpStep k="a"><strong>Scenes</strong> are what viewers see. <strong>People</strong> are who's in the room. Point at a scene card and click <strong>Show on stage</strong>, or press its number key (1 to 9). On a phone, tap the card. The one on stage says <strong>ON STAGE</strong>, and the others fade. Each card is a small copy of the stage, so you can see who's where. Press <strong>+ New scene</strong> and pick its type. <strong>Two people, tall</strong> puts you and a guest side by side in bigger, taller boxes, so sit near the middle of your camera. A <strong>Media presentation</strong> asks what it shows: a clip, a picture or a shared screen. To change a scene, press ⋯ on its card: <strong>Rename</strong> changes its name right there, and <strong>Edit</strong> opens it on the stage, where you set its name, what its Media box shows (your shared screen, or a clip or picture), its seats (Host, Guest 1, Guest 2… filled in order by whoever is on stage, so one scene works with any guest), and drag its boxes. <strong>Shared screen</strong> adds a box your screen fills when you press Share.</HelpStep>
          <HelpStep k="b"><strong>Your clips, intro and outro:</strong> upload them under <strong>Media</strong>. Before your show, press <strong>Add scene</strong> on a clip and it becomes a scene, last in your list. Your stage doesn't change. Drag the scene where you want it, and show it when you're ready. While you're recording or live, that button is <strong>Play</strong>. Press it, then press <strong>Play now?</strong> to put the clip on stage. Wait a few seconds and it goes back, with your stage unchanged. To stop a clip, press once.</HelpStep>
          <HelpStep k="c"><strong>Play a video:</strong> press <strong>Present or invite</strong>, then <strong>Video file</strong>. It plays once, with its sound, for everyone in your studio and in the recording, then the stage goes back to your scene. Check <strong>Loop it</strong> to keep it going until you stop presenting.</HelpStep>
          <HelpStep k="d"><strong>Your name on screen:</strong> open <strong>People</strong> and use your own row. Change the name, or switch <strong>Show my name</strong> off. To hide the show's logo, the host opens <strong>Media</strong> and picks <strong>Off</strong> under <strong>Where it shows</strong>.</HelpStep>
          <HelpStep k="e"><strong>Your look:</strong> pick your logo and its corner, a background color or picture, and banners. Press <strong>Show</strong> on a banner to put it on screen; it goes away by itself after its time.</HelpStep>
          <HelpSub>Try it with a practice guest</HelpSub>
          <p className="mt-2">Press <strong>Add a practice guest</strong> next to <strong>Present or invite</strong> (on a phone, it's inside that menu). A stand-in picture takes a guest's spot so you can try your scenes and layouts. Only you see it. If you step off stage to rehearse, it stays in the picture. It doesn't talk, and it's never recorded or sent live: if you press <strong>Record</strong> or <strong>Go live + record</strong> with it in, we ask you to remove it first. Press <strong>Remove</strong> on its card when you're done.</p>
        </HelpSection>

        <HelpSection n={4} id="backstage" title="On stage and backstage">
          <p>Guests join backstage with their mic off. Under the stage, each guest's card has two buttons: <strong>Mute</strong>, and <strong>On stage</strong> (or <strong>Backstage</strong> once they're on). Press <strong>On stage</strong> to bring a guest on, and their mic comes on by itself. Press <strong>Backstage</strong> to send them back, and their mic goes off.</p>
          <p className="mt-3">A red <strong>Muted</strong> mark shows on a guest you've muted. Only they can turn their mic back on.</p>
          <p className="mt-3">A guest who's backstage sees "You're backstage" until you bring them on. They can hear you, and to talk with you first they press <strong>Muted</strong> to turn their mic on. Only people in your studio hear them, never your live show or your recording.</p>
          <p className="mt-3">Backstage is private. People watching your live show never get the mic or camera of someone backstage, and neither does your recording. When you bring a guest on, the show picks them up in under half a second, so give them a beat before they speak.</p>
          <p className="mt-3">You can step off too. Your own card has <strong>Mute</strong> and <strong>Backstage</strong>. Press <strong>Backstage</strong> and you leave the picture, the recording and the live show, but you stay in the studio. Your mic stays as it was, and only people in the studio can hear you. If a guest is on stage, they fill the picture. If you're sharing your screen, it stays up without you. Wait for your card to say <strong>Backstage</strong> before you talk off the air. Press <strong>On stage</strong> on your card to come back. You can close the "You're backstage" note with its X.</p>
          <p className="mt-3">To talk with a guest in private during your show, both of you need to be backstage with your mics on. Anyone still on stage can hear you too, so ask them to wear headphones, or their mic may pick you up.</p>
          <p className="mt-3">When nobody is on stage and no screen is shared, your show's cover or logo, its name and "We'll be right back" fill the picture. Your recording and live show keep running. The screen goes away as soon as someone is back on stage or shares a screen.</p>
        </HelpSection>

        <HelpSection n={5} id="record" title="Record">
          <HelpStep k="a">Press <strong>Record</strong> at the top left, beside your studio's name. A red timer shows it's running.</HelpStep>
          <HelpStep k="b">While it records, press <strong>Mark a clip</strong> at the top when something good happens. We'll have a clip of that moment waiting after the show.</HelpStep>
          <HelpStep k="c">Press <strong>Stop</strong> beside the timer when you're done. It's in your Library a minute or two later, named after your show and the date. From there, Pōstify makes the clips and a clean episode. <strong>Settings</strong> has <strong>Open your Library</strong> any time.</HelpStep>
          <p className="mt-3">When the recording is saved, we email you once: <strong>Your studio recording is in your Library</strong>, with a button to open it. It goes only to you, never to your guests.</p>
          <HelpNote>The recorder needs at least one camera on. If it doesn't start, turn a camera on and press Record again.</HelpNote>
        </HelpSection>

        <HelpSection n={6} id="live" title="Go live">
          <HelpStep k="a">In your studio, press <strong>Go live + record</strong> at the top right. Check where it goes and the title of your show, and go. Connect YouTube once first: on <strong>Studios</strong>, press <strong>Connections</strong>, pick <strong>YouTube</strong> and press <strong>Connect YouTube</strong>. Already in your studio? Press <strong>+</strong> beside <strong>Going to</strong>.</HelpStep>
          <HelpStep k="b"><strong>Also record to my Library</strong> is checked, so going live records too. Uncheck it to stream only.</HelpStep>
          <HelpStep k="c">A red <strong>LIVE</strong> timer shows you're on, with the red recording timer beside it. Press <strong>Watch</strong> to see what your audience sees.</HelpStep>
          <HelpStep k="d">Press <strong>End live</strong> to stop. If you're recording too, it asks: <strong>End live and stop recording</strong>, or <strong>End live, keep recording</strong>.</HelpStep>
          <HelpSub>Turn on live streaming first</HelpSub>
          <p className="mt-2">YouTube has to switch on live streaming for your channel before anyone can stream to it. In YouTube Studio, press <strong>Create</strong>, then <strong>Go live</strong>. YouTube asks for a phone number, and the first time can take up to a day. Do it before your first show, not on the day.</p>
          <p className="mt-3">If it isn't on yet, your studio says so. You can still go live on a streaming key while you wait.</p>
          <HelpSub>Live captions</HelpSub>
          <p className="mt-2">Captions are off until you turn them on. To use captions, open <strong>Captions</strong> at the top of your studio and turn on <strong>Live captions</strong> before you record or go live. Words show on your watch page as people talk, and your recording keeps them as a caption file in your Library. Only the host can turn captions on or off, and not during a show: change it after you stop.</p>
        </HelpSection>

        <HelpSection n={7} id="keys" title="Streaming keys">
          <p>Go live on Facebook, LinkedIn, Twitch, Kick and most others with a streaming key. Each gives you a server address and a key in its "Live" or "Stream" settings.</p>
          <HelpStep k="a">On <strong>Studios</strong>, press <strong>Connections</strong> and pick the site under <strong>Add another place</strong>. In your studio, press <strong>+</strong> beside <strong>Going to</strong>.</HelpStep>
          <HelpStep k="b">Follow its steps, paste the server (it starts rtmp:// or rtmps://) and the stream key, then save it.</HelpStep>
          <HelpStep k="c">In <strong>Connections</strong>, each key has a switch to turn it on or off for your next Go live. <strong>Remove</strong> takes it away.</HelpStep>
          <p className="mt-3">You can add up to six. Go live needs at least one place to go: YouTube or a key.</p>
          <p className="mt-3">{radioOn ? "On a Radio or live event day, your slot goes out from your Radio show or the green room, not your studio." : "On a live event day, your slot goes out from the green room, not your studio."} See <a href="/prepare" className="font-medium text-primary hover:underline">the podcaster guide</a>.</p>
        </HelpSection>

        <HelpSection n={8} id="saves" title="What saves by itself">
          <p>There's no Save button to remember in your studio. All of this is kept for you, and it's there when you open your studio again, on any computer:</p>
          <HelpStep k="a"><strong>Teleprompter:</strong> your script saves as you type, and <strong>Saved to your studio</strong> shows when it's in. Each studio keeps its own, so you can write one show without changing another. Your saved scripts are in all your studios. If you delete a studio, what's in its teleprompter goes too, and your saved scripts stay. If your studio is open in two windows and each has different words, nothing is lost: the other words go into <strong>Scripts</strong> as <strong>Replaced notes</strong>, with the date and time, and <strong>Put it back</strong> swaps them in. See <a href="/help/get-your-studio-ready" className="font-medium text-primary hover:underline">Get your script and videos ready before a show</a>.</HelpStep>
          <HelpStep k="b"><strong>Your look:</strong> scenes, logo, backgrounds, videos, sounds and music save a moment after each change.</HelpStep>
          <HelpStep k="c"><strong>Your files:</strong> pictures, videos and sounds you upload stay in the studio where you added them. Deleting one takes it out of that studio only. To have one in every studio, check <strong>Add to all studios</strong> before you choose the file. For a video you already have, pick <strong>Add to all studios</strong> from the menu under its name. After you add a logo or background, a short note offers the same. Your slide deck is kept too.</HelpStep>
          <HelpNote>If a change doesn't save, you'll see <strong>Couldn't save that</strong>. Check your internet, then make the change again.</HelpNote>
        </HelpSection>

        <HelpContact n={9} />

        <HelpCta icon={Video} text="Your studio is one press away: Studio, in your dashboard menu." label="Open my studio" href="/my-studio" />
      </HelpArticle>
      <SiteFooter />
    </div>
  );
}
