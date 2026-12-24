import { useEffect } from "react";
import { Link } from "wouter";
import { NavBar } from "@/components/NavBar";
import { HelpArticle, HelpContact, HelpCta, HelpNote, HelpSection, HelpStep, HelpSub } from "@/components/HelpArticle";
import { SiteFooter } from "@/components/SiteFooter";
import { Wand2 } from "lucide-react";

/**
 * Pōstify: editing an episode, and working with its clips. The labels are
 * the real ones in PostStudio.tsx (the editor, the music window, the clip
 * menu), TrimStrip.tsx (the timeline) and PostDialog.tsx (posting).
 */
export default function HelpPostify() {
  useEffect(() => {
    document.title = "Edit episodes and clips in Pōstify — MilitaryVoices.io help";
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <HelpArticle
        eyebrow="Help · Pōstify"
        title="Edit your episode and clips in Pōstify"
        lead={<>Pōstify makes short clips from your video and a clean episode with the ums and dead air taken out. You can also edit the episode yourself: trim the ends, take out a section, add music, an intro and an outro. Your original is never changed.</>}
        toc={[["#open", "Open an episode"], ["#trim", "Trim the start and end"], ["#split", "Take out a section"], ["#edits", "Your edits and drafts"], ["#save", "Save your episode"], ["#music", "Music for the episode"], ["#intro", "Intro and outro"], ["#clips", "Your clips"], ["#post", "Posting"], ["#support", "Help and contact"]]}
      >
        <HelpSection n={1} id="open" title="Open an episode">
          <HelpStep k="a">Press <strong>Pōstify</strong> in the menu. Under <strong>Pick a recording</strong>, choose one.</HelpStep>
          <HelpStep k="b">Not clipped yet? Press <strong>Clips</strong>. You see what you get, about how long it takes and what it uses. Nothing starts until you press <strong>Start Pōstify</strong>. To cut the episode yourself, press <strong>Edit</strong>: it opens right away, and it's free.</HelpStep>
          <HelpStep k="c">At the top, choose <strong>Edit episode</strong> or <strong>Make a clip</strong>. With a clean episode, pick <strong>Clean</strong> or <strong>Original</strong> to work from. Saving makes one copy at a time: if a copy of the other version is still being made, a line under the button says which, and you can save this one when it's done.</HelpStep>
          <p className="mt-3">You can also start from your Library: press <strong>Edit</strong> or <strong>Clips</strong> on a recording's card.</p>
        </HelpSection>

        <HelpSection n={2} id="trim" title="Trim the start and end">
          <p>Trim only cuts the beginning and the end: the chat before you start, and after you sign off.</p>
          <HelpStep k="a">Press <strong>Trim start &amp; end</strong> (the bracket icon) under the player.</HelpStep>
          <HelpStep k="b">Yellow handles appear at each end of the timeline. Drag the left one to where the show should begin, and the right one to where it should end. The player shows that frame as you drag.</HelpStep>
          <HelpStep k="c">Press <strong>Done</strong>.</HelpStep>
          <HelpNote>For a precise cut, zoom in on the timeline. Click a handle and the arrow keys move it a second at a time (five with Shift).</HelpNote>
        </HelpSection>

        <HelpSection n={3} id="split" title="Take out a section">
          <p>Split takes out a part in the middle: a false start, a phone call, a tech check.</p>
          <HelpStep k="a">Move the blue playhead to where the part starts. Press <strong>Split</strong> (the scissors), or the Split that pops up beside the playhead. The S key works too.</HelpStep>
          <HelpStep k="b">Move the playhead to where the part ends, and Split again.</HelpStep>
          <HelpStep k="c">It says <strong>Now click the piece to take out</strong>. Click the piece between your two splits. It's outlined, with a red <strong>Delete</strong> on it.</HelpStep>
          <HelpStep k="d">Press <strong>Delete</strong>, or the yellow <strong>Take out … · Done</strong> button. Either one takes it out.</HelpStep>
          <p className="mt-3">The <strong>Length</strong> beside the buttons shows how long the episode will be.</p>
          <HelpSub>Let SI find them</HelpSub>
          <p className="mt-2">Press the sparkle, <strong>Suggest edits</strong>. SI listens to the episode and marks tech checks, restarts and interruptions. You decide: <strong>Accept</strong>, <strong>Dismiss</strong>, or <strong>Accept all</strong>.</p>
        </HelpSection>

        <HelpSection n={4} id="edits" title="Your edits and drafts">
          <p>Under the timeline, <strong>Your edits</strong> lists what you've done in plain words, like "16 sec trimmed from the beginning" or "11 sec taken out at 12:40", with the length before and after.</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>Click an edit to play from there.</li>
            <li>Press its <strong>✕</strong> to undo just that one. <strong>Undo all</strong> starts over.</li>
            <li>Your work is kept as you go. You'll see <strong>Draft saved</strong>. Leave whenever you like, and open the episode again to carry on where you left off. Nothing is made until you save the episode.</li>
            <li><strong>Clean</strong> and <strong>Original</strong> each keep their own edits on the device you're using.</li>
          </ul>
        </HelpSection>

        <HelpSection n={5} id="save" title="Save your episode">
          <HelpStep k="a">When your edits are done, press <strong>Save episode</strong>. On a phone it's in the bar just above the menu. To move the picture in on each speaker, check <strong>Zoom in on whoever is talking</strong>. Then press <strong>Save episode</strong>.</HelpStep>
          <HelpStep k="b">It takes a few minutes. You can close the page; it keeps going.</HelpStep>
          <HelpStep k="c">It lands in your Library as a new copy, <strong>Edited</strong>, next to your original. The original isn't touched.</HelpStep>
          <HelpNote>Nothing goes to your podcast yet. When you're happy with it, press <strong>⋯</strong> on it in your Library and choose <strong>Add as an episode</strong>.</HelpNote>
        </HelpSection>

        <HelpSection n={6} id="music" title="Music for the episode">
          <p>Our own tracks, cleared for podcasts and YouTube.</p>
          <HelpStep k="a">In Edit episode, press <strong>Music</strong> at the bottom.</HelpStep>
          <HelpStep k="b"><strong>Where</strong>: <em>The opening</em> (first 30 seconds), <em>The close</em> (last 30 seconds), <em>The piece I picked</em> (split, then click a piece first), or <em>The whole episode</em> (quietly, all the way through).</HelpStep>
          <HelpStep k="c"><strong>How loud</strong>: <em>Under the voices</em> (soft, while people talk), or <em>Full</em> (for a part with no talking).</HelpStep>
          <HelpStep k="d">Press play to hear a <strong>Track</strong>, pick one, then press <strong>Add</strong>.</HelpStep>
          <p className="mt-3">It shows in Your edits, where you can undo it. It's mixed in when you save the episode. Add more than one if you like: one for the opening, another for the close.</p>
        </HelpSection>

        <HelpSection n={7} id="intro" title="Intro and outro">
          <HelpStep k="a">At the left end of the timeline, press <strong>Intro</strong>. At the right end, <strong>Outro</strong>. Pick a short video (under 500MB).</HelpStep>
          <HelpStep k="b">The round button where it meets the episode sets the join: <strong>Fade</strong>, <strong>Dip to black</strong> or <strong>Cut</strong>.</HelpStep>
          <HelpStep k="c">To take one off, press the <strong>✕</strong> on it.</HelpStep>
          <p className="mt-3">We remember them for your next episode. The player shows the episode only; the intro and outro are in the copy you save.</p>
          <p className="mt-3">To put your guest on the card, press <strong>Guest card</strong>, type their name, add their photo and press <strong>Show me the card</strong>. With your voiced intro and outro on, the card is made inside them and nothing is replaced: press <strong>Done</strong>. Without them, <strong>Use it as the intro and outro</strong> puts the card on both ends. Once it's saved, the button shows a green check and the guest's name. Press it again to see their name and photo and fix a spelling.</p>
          <HelpNote>If <strong>Intro and outro</strong> is on in your Podcast settings, a new edit opens with your intro and outro already on the timeline, so there's nothing to add. An edit you started earlier with them empty gets them too, unless you took one off. Press the <strong>✕</strong> on one to take it off this episode only; it stays off when you come back, and your Podcast settings don't change. Changed your mind? Press <strong>Add your intro</strong> (or <strong>Add your outro</strong>) to put it back. Open the Intro and press <strong>Play</strong> to hear it: your voice reading the words over your music. It takes a few seconds to make ("Making your preview…"), then plays, and the words are written under the player so you can check them. The saved intro says exactly those words. If the guest isn't named yet, you see the words and hear the music, and the voice comes in once the guest is named. Change the words under Podcast → Settings → Intro and outro. The <strong>Length</strong> under the timeline counts them, like "Length 42:10 with intro and outro".</HelpNote>
        </HelpSection>

        <HelpSection n={8} id="clips" title="Your clips">
          <p>Pōstify picks the best moments and makes each clip in vertical, square and wide. To make your own, choose <strong>Make a clip</strong>, press <strong>Start here</strong> and <strong>End here</strong>, name it, pick its shapes, and press <strong>Make clip</strong>.</p>
          <HelpSub>What makes a great clip</HelpSub>
          <p className="mt-2">Before you post, watch each clip four times, looking at one thing each time:</p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li><strong>Audio:</strong> no clipped words or pops, and the sound stays at one level.</li>
            <li><strong>Captions:</strong> they match what's said, in sync.</li>
            <li><strong>Picture:</strong> steady framing, with no black or frozen frames.</li>
            <li><strong>Story:</strong> it makes sense to someone who has never seen the episode, and the first seconds hook them.</li>
          </ul>
          <p className="mt-2">If one is off, edit the clip (below), or delete it and make your own.</p>
          <p className="mt-3">Press <strong>⋯</strong> on any clip (in Pōstify or your Library's Clips tab):</p>
          <HelpSub>Edit a clip</HelpSub>
          <p>Press <strong>⋯</strong> on the clip, then <strong>Edit clip</strong>. It has four tabs: <strong>Trim</strong>, <strong>Picture</strong>, <strong>Text and captions</strong> and <strong>Thumbnail</strong>. Change what you like on any of them. A gold dot marks each tab with a change that isn't saved, and the bottom of the window says <strong>Not saved yet</strong>. Then press <strong>Update clip</strong> once: you get one new video with all your changes in a few minutes. The old one stays until it's ready, and it uses no credits. If only the thumbnail or your post's words changed, the button says <strong>Save thumbnail</strong> or <strong>Save caption</strong>. That saves right away, and the video stays the same.</p>
          <HelpSub>Trim</HelpSub>
          <p className="mt-2">Drag the gold ends: in to cut, out for more of the recording. Or play the clip and press <strong>Start here</strong> or <strong>End here</strong> at the right moment. A clip is 5 seconds to 3 minutes. <strong>Play the new cut</strong> lets you check it first.</p>
          <HelpSub>Picture</HelpSub>
          <p className="mt-2"><strong>Head cut off, or too far away?</strong> Drag the picture, or press an arrow under <strong>Move</strong>. That never changes its size. Use <strong>Zoom</strong> to get closer. Each has its own <strong>Reset</strong>. Vertical and square each keep their own picture. The video and its thumbnail both change. Move them both before you press <strong>Update clip</strong>: one press makes them both. To change only the thumbnail, uncheck <strong>Use this for the vertical clip too</strong>. The wide video always shows the whole recording, and on a clip that switches between cameras, only the thumbnail can change. See <Link href="/help/adjust-a-clip-thumbnail" className="font-medium text-primary hover:underline">Move or zoom the picture in a clip</Link>.</p>
          <p className="mt-2">Two people in the clip? Under <strong>Who's in it?</strong>, pick <strong>Both people</strong> or <strong>One person</strong>. Both people puts one above the other. One person shows just one of them, up close, and you pick who. It doesn't switch when the other person talks, so watch the new clip before you post it. You won't see this choice on a clip where we found one person.</p>
          <p className="mt-2">Three people? Pick <strong>Everyone</strong>, <strong>Pick two</strong> or <strong>One person</strong>, then press the faces you want. In a vertical clip, everyone is stacked. In a square one, two are on top and one is below. The wide clip shows the whole recording.</p>
          <HelpSub>Text and captions</HelpSub>
          <p className="mt-2">Change the <strong>Title</strong> (the headline across the top; six words or so reads best) and the <strong>Subtitle</strong> (the smaller gold line). Stuck? Press <strong>Suggest titles</strong> for three ideas from what's said in the clip, and click one to use it.</p>
          <p className="mt-2">Drag <strong>Caption size</strong> to make the words bigger or smaller. Under <strong>Where they sit</strong>, pick <strong>Automatic</strong> (the usual: we pick the best spot), <strong>Top</strong>, <strong>Middle</strong>, <strong>Lower third</strong> or <strong>Bottom</strong>. Or drag the captions right on the picture.</p>
          <HelpSub>Thumbnail</HelpSub>
          <p className="mt-2">The thumbnail is the picture people see before the clip plays. We pick one for each new clip, and look for open eyes and a whole head. It comes a minute or two after the clip. To choose your own:</p>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>Press a small picture or drag the slider. The arrows move a blink at a time.</li>
            <li>Or press <strong>Upload your own</strong> to use a picture you have.</li>
            <li>Press <strong>Save thumbnail</strong>. It saves right away on every shape, and it goes out when you post the clip.</li>
            <li><strong>Go back to our pick</strong> takes yours off.</li>
            <li>If you edit the clip later, we draw yours again with the new words. If you trim off its moment, we pick a new one. A picture you uploaded stays as it is.</li>
          </ul>
          <HelpNote>Your clip's music stays when it's remade after a trim, new text or new captions.</HelpNote>
          <p className="mt-2">Under <strong>Caption for your posts</strong>, write the words that go with the clip when you post it. <strong>Copy the caption</strong>, the new-post box and <strong>Fill my week</strong> all start from it. It saves at once and doesn't make the video again. Posts already out or scheduled keep their own copy of the text.</p>
          <p className="mt-2">A guest's name spelled wrong in a clip? Use <strong>Fix a misspelled name</strong> on the episode (see <Link href="/help/podcast#fix-name" className="font-medium text-primary hover:underline">Fixing a misspelled name</Link>). It puts the name right in the clip's words and makes the video again when the name is in it.</p>
          <p className="mt-2">Another word wrong in the captions? You can't change a single caption word yourself yet. Press <strong>Ask Alex</strong> and tell us the clip and the word, and someone will get back to you as soon as possible.</p>
          <p className="mt-3">The same menu has downloads for each shape, <strong>Download subtitles (.srt)</strong>, <strong>Copy the caption</strong> and <strong>Delete this clip</strong>.</p>
        </HelpSection>

        <HelpSection n={9} id="post" title="Posting">
          <ul className="list-disc space-y-2 pl-5">
            <li><strong>Clips</strong> go anywhere: YouTube, Instagram, TikTok, Facebook, LinkedIn, X and Threads. Press <strong>Post</strong> on a clip, check the accounts, pick the shape, write what to say, and choose <strong>Next open slot</strong>, <strong>Now</strong>, <strong>Pick a time</strong> or <strong>Save</strong>.</li>
            <li><strong>Not ready to post?</strong> Under <strong>When</strong>, pick <strong>Save</strong>, then press the <strong>Save</strong> button. We keep the accounts, words, thumbnail and settings, and nothing goes out. Find it under <strong>Saved</strong> on <strong>Social media post</strong>, on any device. Press <strong>Open</strong> to finish it, post it or delete it. Clips, episodes and pictures can all be saved.</li>
            <li><strong>The thumbnail</strong> is the picture that goes out with your post. Press it to see it large, press <strong>Another frame</strong> to try others, and press any you've looked at to go back to it. Then press <strong>Use this picture</strong>. On Instagram it's the Reel cover.</li>
            <li><strong>A whole episode</strong> goes to YouTube only. Instagram takes videos up to 15 minutes, and short videos do better on the other apps. So for Instagram, TikTok, Facebook, LinkedIn, X and Threads, post the episode's clips: <strong>Choose clips to post →</strong> takes you to them.</li>
            <li><strong>A picture:</strong> on <strong>Social media post</strong>, press <strong>Create</strong>, then <strong>Choose an image</strong>. Pick one of your saved pictures, check its caption, and post it like a clip. A picture you upload to post is saved for next time. Each picture has a <strong>Download</strong> link. The <strong>×</strong> takes a picture off your list; posts you already made with it stay up.</li>
            <li>Nothing goes out until you press the button. Everything you've sent or scheduled is on your <strong>Calendar</strong>. Saved posts aren't, because they have no time yet.</li>
            <li>A podcast episode post looks different from a clip or a picture: the cover art of its show, a small podcast mark and a gold edge, on your <strong>Calendar</strong>, on <strong>Social media post</strong> and in its post sheet.</li>
            <li>YouTube sometimes stops new videos for the day, because its limit is shared by every app that posts there. If that happens when you post now, and your channel is connected to us, we send it straight to your channel. Otherwise your post says <strong>Waiting on YouTube's daily limit</strong> and the time it goes out. We send it again for you just after the limit starts over (3 AM Eastern), so there is nothing for you to do. Your other accounts post as normal.</li>
          </ul>
          <p className="mt-3">Your podcast can post episodes to YouTube too. See <Link href="/help/podcast#youtube" className="font-medium text-primary hover:underline">your episodes on YouTube</Link>.</p>
        </HelpSection>

        <HelpContact n={10} />

        <HelpCta icon={Wand2} text="Pick an episode to edit, or see the clips Pōstify made." label="Open Pōstify" href="/host/dashboard/postify" />
      </HelpArticle>
      <SiteFooter />
    </div>
  );
}
