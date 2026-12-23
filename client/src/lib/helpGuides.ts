/**
 * Help articles in the one template every article follows (help rebuild, 22 Dec 2026):
 * the task as the title, one sentence on what it gets you, up to 8 numbered steps with one
 * action each and a real screenshot, up to 3 "If something goes wrong" lines, 2 or 3 related
 * links. 300 words at most outside the steps; longer means two articles.
 *
 * Text uses **bold** for the exact words on a button or label, and [words](/path) for links.
 * Screenshots live in client/public/help/shots/<slug>-<n>.webp and are taken by
 * scripts/help-shots/run.mjs from the real app with a demo show. Re-run it after a UI change.
 */
import type { HelpSection } from "./helpSections";

export interface GuideStep {
  text: string;
  /** File name under /help/shots, without the folder. */
  shot?: string;
  alt?: string;
  /** The step happens on another company's page (Google's sign-in, Stripe's billing page), so it has no picture of ours. */
  external?: boolean;
}

export interface HelpGuide {
  slug: string;
  /** Which of the help's three sections (the FAQ's) it sits in: the hub shelf and the label over the title. */
  section: HelpSection;
  title: string;
  /** One sentence: what this gets you. */
  lead: string;
  /** "Before you start": one or two bullets, only when needed. */
  before?: string[];
  steps: GuideStep[];
  /** [what went wrong, what to do], up to 3. */
  problems: [string, string][];
  related: { title: string; href: string }[];
  /** The app screens this article shows, so a release that changes one knows to re-take it. */
  screens: string[];
}

export const HELP_GUIDES: HelpGuide[] = [
  {
    slug: "host-your-podcast",
    section: "growing",
    title: "Host your podcast",
    lead: "Create your show here in about five minutes. We help you with the name, the description and the cover.",
    steps: [
      { text: "In the menu, press **Podcast**.", shot: "host-your-podcast-1.webp", alt: "The menu with Podcast highlighted" },
      { text: "Press **Create my podcast**.", shot: "host-your-podcast-2.webp", alt: "The I'm starting a podcast card, with Create my podcast highlighted" },
      { text: "Answer five short questions about your show. Press **Next** after each one.", shot: "host-your-podcast-3.webp", alt: "The question What's your show about? with an answer typed and the Next button highlighted" },
      { text: "Pick a name, or type your own. Press **Next**.", shot: "host-your-podcast-4.webp", alt: "Three name ideas to pick from, with the first one picked" },
      { text: "Read the description and change anything you like. Press **Next**.", shot: "host-your-podcast-5.webp", alt: "The description we wrote, ready to edit, with the Next button highlighted" },
      { text: "Pick a cover, then press **Create my show**.", shot: "host-your-podcast-6.webp", alt: "Three covers to pick from, with Create my show highlighted" },
      { text: "Pick how you'll record your first episode: **Record in your studio**, **Upload an episode** or **Use Zoom**.", shot: "host-your-podcast-7.webp", alt: "Your show is ready, with three ways to record" },
    ],
    problems: [
      ["You'd like a different name or cover.", "Open **Podcast**, then **Show details**. You can change them any time."],
      ["None of the covers is right.", "Press **Make three more**, or **Use my own picture**: a square JPG or PNG, at least 1400 pixels wide."],
      ["Your podcast is already on another host.", "Press **Bring in my podcast** on the first screen instead. Your episodes come with it."],
    ],
    related: [
      { title: "Can you host my podcast?", href: "/faq#can-you-host-my-podcast" },
      { title: "Invite a guest", href: "/help/invite-a-guest" },
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
    ],
    screens: ["Podcast: setup"],
  },
  {
    slug: "invite-a-guest",
    section: "making",
    title: "Invite a guest",
    lead: "Send your guest one email with the day, the place, and a few questions to answer before you record.",
    before: ["Have your guest's email address."],
    steps: [
      { text: "In the menu, press **Guests**, then **Invite a guest**.", shot: "invite-a-guest-1.webp", alt: "The menu with Guests open and Invite a guest highlighted" },
      { text: "Type your guest's name and email under **Guest's name** and **Guest's email**.", shot: "invite-a-guest-2.webp", alt: "The Guest's name and Guest's email boxes, filled in" },
      { text: "Under **Where will you record or go live?**, pick your studio, Zoom or another place.", shot: "invite-a-guest-3.webp", alt: "The Where will you record or go live? list, set to your studio" },
      { text: "Under **When is the interview?**, pick the day and time.", shot: "invite-a-guest-4.webp", alt: "The When is the interview? box with a day and time" },
      { text: "Want to ask them something first? Press **+ Add your own questions** and type them in.", shot: "invite-a-guest-5.webp", alt: "Two questions typed under Your questions" },
      { text: "Press **Send invite**. We email them from you, and their answers come back to you.", shot: "invite-a-guest-6.webp", alt: "The finished invite, with Send invite highlighted" },
      { text: "When they answer, press **Your invitations**, then **See answers** next to their name.", shot: "invite-a-guest-7.webp", alt: "Your invitations, with See answers highlighted next to a guest who answered" },
    ],
    problems: [
      ["**Send invite** is gray.", "Fill in both your guest's name and email."],
      ["Your guest didn't get the email.", "In **Your invitations**, press **Fix email or resend** next to their name, check the address, and send it again."],
      ["You're not ready to send.", "Just leave. Your invite saves itself as a draft. Find it under **Drafts** at the top of the page."],
    ],
    related: [
      { title: "Let guests pick a time on your booking page", href: "/help/guests#booking" },
      { title: "Find a guest", href: "/help/find-a-guest" },
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
    ],
    screens: ["Guests: Invite a guest", "Guests: Your invitations"],
  },
  {
    slug: "clips-with-captions",
    section: "making",
    title: "Make clips with captions",
    lead: "Turn one episode into short, captioned clips for social media, plus a clean copy of the whole episode.",
    before: ["Your first episode is free. After that, each one uses credits from your plan."],
    steps: [
      { text: "In the menu, press **Pōstify**.", shot: "clips-with-captions-1.webp", alt: "The menu with Pōstify highlighted" },
      { text: "Drop your video into **Add a recording**, or pick an episode under **From your podcast**.", shot: "clips-with-captions-2.webp", alt: "The Add a recording box, highlighted" },
      { text: "Want plain captions instead of animated ones? Press **Options** and pick **Classic**.", shot: "clips-with-captions-3.webp", alt: "Options open, with the Captions list" },
      { text: "Press **Start Pōstify**.", shot: "clips-with-captions-4.webp", alt: "Ready for Pōstify, with Start Pōstify highlighted" },
      { text: "Wait a few minutes. You can leave this page; we email you when your clips are ready.", shot: "clips-with-captions-5.webp", alt: "The steps Pōstify works through, with the current one turning" },
      { text: "In the menu, under **Pōstify**, press **Clips**. Press a clip to play it.", shot: "clips-with-captions-6.webp", alt: "Your clips, with Clips highlighted in the menu" },
      { text: "To change a clip's words or captions, press **⋯** under it, then **Edit text and captions**.", shot: "clips-with-captions-7.webp", alt: "A clip's ⋯ menu open, with Edit text and captions highlighted" },
    ],
    problems: [
      ["**Start Pōstify** isn't there.", "You're out of credits. Pick a plan or add credits on the same screen."],
      ["Your video won't upload.", "Use an MP4, MOV or WebM file, up to 2GB."],
      ["A caption word is wrong.", "Fix it in **Edit text and captions**. The clip is made again with your change."],
    ],
    related: [
      { title: "Post a clip to social media", href: "/help/post-a-clip" },
      { title: "Trim your episode and add music", href: "/help/postify" },
      { title: "What is Pōstify, and what are credits?", href: "/faq#what-is-p-stify-and-what-are-credits" },
    ],
    screens: ["Pōstify: pick a recording", "Pōstify: ready", "Pōstify: working", "Pōstify: clips"],
  },
  {
    slug: "connect-youtube",
    section: "making",
    title: "Connect your YouTube channel",
    lead: "Connect once. Then every time you go live in your studio, your show goes live on your YouTube channel too.",
    before: ["Live streaming has to be on for your channel. YouTube can take up to a day to turn it on the first time, so do it a day ahead in YouTube Studio."],
    steps: [
      { text: "In the menu, press **Studios**.", shot: "connect-youtube-1.webp", alt: "The menu, with Studios marked" },
      { text: "At the top, press **Connections**.", shot: "connect-youtube-2.webp", alt: "Studios, with the Connections button marked at the top" },
      { text: "Under **Add another place**, press **YouTube**.", shot: "connect-youtube-3.webp", alt: "Connections, with YouTube marked under Add another place" },
      { text: "Press **Connect YouTube**.", shot: "connect-youtube-4.webp", alt: "Connections, with the Connect YouTube button marked" },
      { text: "Sign in with the Google account that owns your channel. When Google asks, press **Continue**.", external: true },
      { text: "You're back on **Studios**. YouTube now shows in color at the top, so it's ready to go.", shot: "connect-youtube-6.webp", alt: "Studios, with the YouTube mark in color at the top" },
    ],
    problems: [
      ["It didn't connect", "Press **Connect YouTube** again. Or press **or paste a stream key** and paste the key from YouTube Studio."],
      ["YouTube says your channel can't go live yet", "Turn on live streaming in YouTube Studio and wait up to a day."],
      ["You want to skip YouTube for one show", "In **Connections**, switch YouTube off. Switch it back on next time."],
    ],
    related: [
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
      { title: "Post a clip to social media", href: "/help/post-a-clip" },
      { title: "Use a stream key instead", href: "/help/youtube#key" },
    ],
    screens: ["Studios", "Studios: Connections"],
  },
  {
    slug: "post-a-clip",
    section: "growing",
    title: "Post a clip to social media",
    lead: "Send a clip to Instagram, TikTok, YouTube and your other accounts, now or at a time you pick.",
    before: ["Connect your accounts once: in the menu press **Social media post**, then **Connect accounts**."],
    steps: [
      { text: "In the menu, under **Pōstify**, press **Clips**.", shot: "post-a-clip-1.webp", alt: "The menu, with Clips marked under Pōstify" },
      { text: "Find your clip and press **Post** under it.", shot: "post-a-clip-2.webp", alt: "A clip, with its Post button marked" },
      { text: "Under **Where it goes**, uncheck any account you want to skip.", shot: "post-a-clip-3.webp", alt: "The post window, with Where it goes marked" },
      { text: "Under **When**, pick **Next open slot**, **Now** or **Pick a time**.", shot: "post-a-clip-4.webp", alt: "The post window, with the When choices marked" },
      { text: "Check the **Title** and the **Caption**. Change any words you like.", shot: "post-a-clip-5.webp", alt: "The post window, with the Title and Caption boxes marked" },
      { text: "Press the blue button at the bottom. It says what will happen, like **Schedule for** a day and time.", shot: "post-a-clip-6.webp", alt: "The post window, with the blue button at the bottom marked" },
      { text: "To see what's going out and when, press **Calendar** in the menu.", shot: "post-a-clip-7.webp", alt: "The menu, with Calendar marked" },
    ],
    problems: [
      ["An account is grayed out", "Press it. It says why, and how to fix it, like connecting it again."],
      ["A post says **Waiting on YouTube's daily limit**", "Nothing to do. We send it again after 3 AM Eastern."],
      ["No clips yet", "Make them first: see [Make clips with captions](/help/clips-with-captions)."],
    ],
    related: [
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
      { title: "Post a whole episode or a picture", href: "/help/postify#post" },
      { title: "Connect your YouTube channel", href: "/help/connect-youtube" },
    ],
    screens: ["Pōstify: Clips", "Post window", "Calendar"],
  },
  {
    slug: "record-in-your-studio",
    section: "making",
    title: "Record in your studio",
    lead: "Record your show with your guests. A few minutes later it's in your Library, ready for clips.",
    steps: [
      { text: "In the menu, press **Studios**, then **Open**.", shot: "record-in-your-studio-1.webp", alt: "Studios, with the Open button marked" },
      { text: "Check your picture, your sound and your name on screen. Then press **Enter studio**.", shot: "record-in-your-studio-2.webp", alt: "Set up your studio, with Enter studio marked" },
      { text: "Press **Invite guests** at the top. It copies your link. Send it to your guest by text or email.", shot: "record-in-your-studio-3.webp", alt: "Your studio, with Invite guests marked" },
      { text: "Press **Record**. A red timer shows it's running.", shot: "record-in-your-studio-4.webp", alt: "Your studio, with the Record button marked" },
      { text: "When something good happens, press **Mark a clip**. We'll make a clip of that moment.", shot: "record-in-your-studio-5.webp", alt: "Your studio while recording, with Mark a clip marked" },
      { text: "When you're done, press **Stop** beside the timer.", shot: "record-in-your-studio-6.webp", alt: "The red recording timer, with Stop marked" },
      { text: "In the menu, press **Library**. Your recording is there a minute or two later, and we email you.", shot: "record-in-your-studio-7.webp", alt: "The Library, with the new recording marked" },
    ],
    problems: [
      ["No picture or sound", "Press the camera icon in your browser's address bar, allow the camera and microphone, then reload."],
      ["**Record** doesn't start", "The recorder needs a camera on. Turn yours on and press **Record** again."],
      ["Your guest can't get in", "Press **Invite guests** again and send them the link once more."],
    ],
    related: [
      { title: "Invite a guest", href: "/help/invite-a-guest" },
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
      { title: "Connect your YouTube channel", href: "/help/connect-youtube" },
    ],
    screens: ["Studios", "Studio: set up", "Studio: the room", "Library"],
  },
  {
    slug: "change-your-plan",
    section: "start",
    title: "Change or cancel your plan",
    lead: "Start a plan, change your card, or cancel. Your SmartLink and your podcast stay free either way.",
    steps: [
      { text: "Press your picture at the top right, then **Plan & billing**.", shot: "change-your-plan-1.webp", alt: "Your account menu, with Plan & billing marked" },
      { text: "To start a plan, press **Upgrade to Scale** or **Upgrade to Pro**, then pay on the secure Stripe page.", shot: "change-your-plan-2.webp", alt: "Plan & billing, with the two Upgrade buttons marked" },
      { text: "Already on a plan? Press **Manage billing**.", shot: "change-your-plan-3.webp", alt: "Plan & billing on the Pro plan, with Manage billing marked" },
      { text: "Stripe's secure billing page comes up. Change your card, see your invoices, or cancel your plan there.", external: true },
    ],
    problems: [
      ["A payment didn't go through", "Your plan says so. Press **Manage billing** and update your card."],
      ["There's no **Manage billing** button", "Your plan is a gift from us. Press **Ask Alex** to change it."],
      ["You only need more credits", "Buy a credit pack on **Plan & billing**. Packs don't run out."],
    ],
    related: [
      { title: "How credits work", href: "/help/credits" },
      { title: "What does it cost?", href: "/faq#what-does-it-cost" },
    ],
    screens: ["Account menu", "Plan & billing"],
  },
  {
    slug: "find-a-guest",
    section: "making",
    title: "Find a guest",
    lead: "Search people who've been guests on other podcasts, the most-booked first, and invite them onto your show.",
    steps: [
      { text: "In the menu, press **Guests**, then **Find guests**.", shot: "find-a-guest-1.webp", alt: "The menu, with Find guests marked under Guests" },
      { text: "Type a topic they're known for, or a name. Then press **Search**.", shot: "find-a-guest-2.webp", alt: "Find a guest, with the search box and Search marked" },
      { text: "Press someone in the results, like **Jordan Demo** here, to see their shows and recent episodes.", shot: "find-a-guest-3.webp", alt: "The search results, with the first person marked" },
      { text: "Press **Invite to my show**. Your invite opens with their name filled in.", shot: "find-a-guest-4.webp", alt: "A guest's page, with Invite to my show marked" },
      { text: "Not ready yet? Press **Save to Guests**. They wait under **Saved guests**.", shot: "find-a-guest-5.webp", alt: "A guest's page, with Save to Guests marked" },
    ],
    problems: [
      ["Nobody comes up", "Try a wider topic, like \u201cleadership\u201d instead of a job title."],
      ["You need their email", "On their page, press **Find their email**. It works when they have an X account on file."],
    ],
    related: [
      { title: "Invite a guest", href: "/help/invite-a-guest" },
      { title: "Your booking page", href: "/help/guests#booking" },
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
    ],
    screens: ["Guests: Find guests", "Guest's page"],
  },
  {
    slug: "list-on-apple-and-spotify",
    section: "growing",
    title: "Get your podcast on Apple Podcasts and Spotify",
    lead: "List your show once on each, and every new episode shows up there by itself.",
    before: ["Your show is hosted here, with at least one episode out."],
    steps: [
      { text: "In the menu, press **Podcast**.", shot: "list-on-apple-and-spotify-1.webp", alt: "The menu with Podcast highlighted" },
      { text: "Press the **Directory** tab.", shot: "list-on-apple-and-spotify-2.webp", alt: "Your show's tabs, with Directory highlighted" },
      { text: "Press **List it** beside Apple Podcasts.", shot: "list-on-apple-and-spotify-3.webp", alt: "The Apple Podcasts row, with List it highlighted" },
      { text: "Press **Open Apple Podcasts**. We copy your feed address for you.", shot: "list-on-apple-and-spotify-4.webp", alt: "Apple's three steps, with Open Apple Podcasts highlighted" },
      { text: "On Apple's page, sign in with your Apple ID. Choose to add a show with an **RSS feed**, paste your feed, and submit. Apple checks it, usually in a day or two.", external: true },
      { text: "Once Apple says it's live, paste your show's Apple link in the box and press **Save link**. Your SmartLink links to it.", shot: "list-on-apple-and-spotify-6.webp", alt: "The box for your Apple link, with Save link highlighted" },
      { text: "Now press **List it** beside Spotify and do the same. Spotify emails a code to your owner email: type it in. It's usually live within a few hours.", shot: "list-on-apple-and-spotify-7.webp", alt: "The Spotify row, with List it highlighted" },
    ],
    problems: [
      ["The tab says **Directory · to do**", "Your show needs a few things before the apps take it. The list at the top of **Directory** says what's left."],
      ["Spotify's code didn't come", "It goes to your show's owner email. Check it under **Settings**, and look in spam."],
      ["Apple turned it down", "Apple's email says why. Fix it in **Settings**, then submit again on Apple's page."],
    ],
    related: [
      { title: "Host your podcast", href: "/help/host-your-podcast" },
      { title: "Move your podcast to or from another host", href: "/help/podcast#move" },
      { title: "Add your Spotify numbers", href: "/help/spotify-stats" },
    ],
    screens: ["Podcast: Directory"],
  },
  {
    slug: "upload-a-video",
    section: "making",
    title: "Upload a video",
    lead: "Put a video from your computer in your Library, ready for Pōstify to make clips and a clean episode.",
    before: ["A video on your computer: MP4, MOV or WebM, up to 2GB."],
    steps: [
      { text: "In the menu, press **Library**.", shot: "upload-a-video-1.webp", alt: "The menu with Library highlighted" },
      { text: "Press **Upload a video**.", shot: "upload-a-video-2.webp", alt: "The top of your Library, with Upload a video highlighted" },
      { text: "Your computer shows its files. Double-click your video, or drag it straight onto the Library page.", external: true },
      { text: "Wait for the upload to finish. Your video shows up as a card in your Library.", shot: "upload-a-video-4.webp", alt: "Your Library, with the new video's card highlighted" },
      { text: "Press **Pōstify it** on its card to make your clips and a clean episode.", shot: "upload-a-video-5.webp", alt: "The video's card, with Pōstify it highlighted" },
    ],
    problems: [
      ["It says **That isn't a video**", "Upload an MP4, MOV or WebM file."],
      ["It says **That file is over 2GB**", "Export a smaller copy (1080p is plenty) and upload that."],
      ["Your recording is on Zoom", "Connect Zoom instead, and your recordings come in by themselves."],
    ],
    related: [
      { title: "Connect Zoom", href: "/help/connect-zoom" },
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
      { title: "Your Library", href: "/help/library" },
    ],
    screens: ["Library"],
  },
  {
    slug: "edit-your-episode",
    section: "making",
    title: "Edit your episode in Pōstify",
    lead: "Cut the chat before and after your show, take out a part in the middle, and save the edited episode to your Library.",
    before: ["An episode Pōstify has finished: its card says **Clips ready**."],
    steps: [
      { text: "In the menu, press **Pōstify**.", shot: "edit-your-episode-1.webp", alt: "The menu with Pōstify highlighted" },
      { text: "On your episode's card, press the pencil, **Edit episode**.", shot: "edit-your-episode-2.webp", alt: "An episode card, with the Edit episode pencil highlighted" },
      { text: "To cut the start and end, press **Trim start & end**.", shot: "edit-your-episode-3.webp", alt: "The timeline tools, with Trim start & end highlighted" },
      { text: "Drag the yellow handles to where your show should start and end, then press **Done**.", shot: "edit-your-episode-4.webp", alt: "The yellow start and end handles on the timeline, and Done" },
      { text: "To take out a part in the middle, click the timeline where it starts and press **Split**. Do the same where it ends.", shot: "edit-your-episode-5.webp", alt: "The blue playhead on the timeline, with Split highlighted" },
      { text: "Click the piece between your two splits, then press **Delete** on it.", shot: "edit-your-episode-6.webp", alt: "The picked piece outlined, with its red Delete highlighted" },
      { text: "Your changes are listed under **Your edits**. When you're done, press **Save to Library**.", shot: "edit-your-episode-7.webp", alt: "Your edits listed, with Save to Library highlighted" },
      { text: "Choose **Yes, focus on the speaker** or **No, keep the full picture**. A few minutes later the edited copy is in your Library, next to your original.", shot: "edit-your-episode-8.webp", alt: "The question about focusing on the speaker, with both answers highlighted" },
    ],
    problems: [
      ["**Split** is gray", "Click the timeline first, away from the start, the end and your other splits."],
      ["You took out the wrong part", "Under **Your edits**, press the **×** next to it."],
      ["**Save to Library** is gray", "Make a change first: trim, split, or add an intro or outro."],
    ],
    related: [
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
      { title: "Upload a video", href: "/help/upload-a-video" },
      { title: "Get your podcast on Apple Podcasts and Spotify", href: "/help/list-on-apple-and-spotify" },
    ],
    screens: ["Pōstify", "Pōstify editor"],
  },
  {
    slug: "put-back-deleted",
    section: "start",
    title: "Put back something you deleted",
    lead: "Anything you delete waits in Recently deleted for 15 days. You can put it back just as it was.",
    steps: [
      { text: "Press your account picture at the top right, then **Recently deleted**.", shot: "put-back-deleted-1.webp", alt: "The account menu, with Recently deleted highlighted" },
      { text: "Find what you deleted. Each item says how many days it has left.", shot: "put-back-deleted-2.webp", alt: "The Recently deleted list, with an item's days left highlighted" },
      { text: "Press **Put it back**. It goes back where it was: an episode to your Library, a clip to its episode.", shot: "put-back-deleted-3.webp", alt: "A deleted episode, with Put it back highlighted" },
    ],
    problems: [
      ["It isn't in the list", "Things stay for 15 days. After that they're gone for good."],
      ["You want it gone now", "Press **Delete now**. That can't be undone."],
      ["A deleted episode is still on YouTube", "Deleting here doesn't take it off YouTube. Remove it in YouTube Studio."],
    ],
    related: [
      { title: "Upload a video", href: "/help/upload-a-video" },
      { title: "Edit your episode in Pōstify", href: "/help/edit-your-episode" },
      { title: "Change or cancel your plan", href: "/help/change-your-plan" },
    ],
    screens: ["Account menu", "Recently deleted"],
  },
  {
    slug: "cohost-in-your-studio",
    section: "start",
    title: "Bring your co-host into your studio",
    lead: "Your co-host doesn't need an account. They join your studio on your link, the same way a guest does.",
    steps: [
      { text: "In the menu, press **Studios**, then **Open**.", shot: "cohost-in-your-studio-1.webp", alt: "Studios, with the Open button highlighted" },
      { text: "Press **Enter studio**.", shot: "cohost-in-your-studio-2.webp", alt: "Set up your studio, with Enter studio highlighted" },
      { text: "Press **Invite guests** at the top. It copies your link. Send it to your co-host by text or email.", shot: "cohost-in-your-studio-3.webp", alt: "Your studio, with Invite guests highlighted" },
      { text: "Your co-host opens the link, types their name and presses **Join**.", shot: "cohost-in-your-studio-4.webp", alt: "The screen your co-host sees, with their name and Join highlighted" },
      { text: "They arrive backstage: in your studio, but not in the recording or the live show. Press **On stage** under their picture to bring them in.", shot: "cohost-in-your-studio-5.webp", alt: "Your co-host's picture marked Backstage, with On stage highlighted" },
    ],
    problems: [
      ["Your co-host wants their own login", "Separate logins aren't available yet. An account belongs to one email address."],
      ["Your co-host can't press **Record**", "Recording, going live and inviting stay with you. Your co-host has their mic, camera, screen share and notes."],
      ["Your co-host can't get in", "Press **Invite guests** again and send them the link once more."],
    ],
    related: [
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
      { title: "Invite a guest", href: "/help/invite-a-guest" },
      { title: "Connect your YouTube channel", href: "/help/connect-youtube" },
    ],
    screens: ["Studios", "Studio setup", "Studio (people strip)", "Guest join screen"],
  },
  {
    slug: "youtube-stream-key",
    section: "making",
    title: "Go live on YouTube with a stream key",
    lead: "Rather not sign in with Google? Paste your channel's stream key once, and your shows go live on YouTube.",
    before: ["Live streaming has to be on for your channel. YouTube can take up to a day to turn it on the first time."],
    steps: [
      { text: "In the menu, press **Studios**.", shot: "youtube-stream-key-1.webp", alt: "The menu, with Studios highlighted" },
      { text: "At the top, press **Connections**.", shot: "youtube-stream-key-2.webp", alt: "Studios, with Connections highlighted at the top" },
      { text: "Under **Add another place**, press **YouTube**.", shot: "youtube-stream-key-3.webp", alt: "Connections, with YouTube highlighted under Add another place" },
      { text: "Press **or paste a stream key**.", shot: "youtube-stream-key-4.webp", alt: "The YouTube choices, with or paste a stream key highlighted" },
      { text: "In another tab, open YouTube Studio with the account that owns your channel. Press **Create**, then **Go live**, then the **Stream** tab. Copy the **stream key** (the default one) and turn on **Auto-start**.", external: true },
      { text: "Come back and paste the key. Press the eye at the end of the **stream key** box to check what you paste. Then press **Save**.", shot: "youtube-stream-key-6.webp", alt: "The stream key box filled in, with Save highlighted" },
      { text: "YouTube now shows in color at the top of **Studios**. Your next **Go live** reaches your channel.", shot: "youtube-stream-key-7.webp", alt: "Studios, with the YouTube mark in color at the top" },
    ],
    problems: [
      ["Your channel didn't go live", "In YouTube Studio, on the **Stream** tab, turn on **Auto-start**."],
      ["Someone else may have your key", "Anyone with it can stream to your channel. Make a new one in YouTube Studio and paste it here."],
      ["You'd rather sign in with Google", "Press **Connect YouTube** instead."],
    ],
    related: [
      { title: "Connect your YouTube channel", href: "/help/connect-youtube" },
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
      { title: "Bring your co-host into your studio", href: "/help/cohost-in-your-studio" },
    ],
    screens: ["Studios", "Connections"],
  },
  {
    slug: "music-intro-outro",
    section: "making",
    title: "Add music, an intro or an outro",
    lead: "Put an intro before your episode, an outro after it, and music under any part, all in Pōstify's editor.",
    before: ["An episode Pōstify has finished: its card says **Clips ready**."],
    steps: [
      { text: "In **Pōstify**, press the pencil on your episode's card.", shot: "music-intro-outro-1.webp", alt: "An episode card, with the Edit episode pencil highlighted" },
      { text: "Press **Intro**, at the start of the timeline. Pick **Upload a video**, or **Make one with AI** to have a voice read your show's intro over music.", shot: "music-intro-outro-2.webp", alt: "The Intro tile and its menu, with Upload a video and Make one with AI highlighted" },
      { text: "Press **Outro**, at the end of the timeline, and pick the same way.", shot: "music-intro-outro-3.webp", alt: "The timeline, with the Outro tile highlighted at its end" },
      { text: "For music, press **Music**.", shot: "music-intro-outro-4.webp", alt: "The buttons under the timeline, with Music highlighted" },
      { text: "Pick where it plays, such as **The opening**, and how loud: **Under the voices** while people talk, **Full** when nobody does.", shot: "music-intro-outro-5.webp", alt: "Music for the episode, with The opening and Under the voices highlighted" },
      { text: "Press play to hear a track, pick one, then press **Add** at the bottom.", shot: "music-intro-outro-6.webp", alt: "The track list, with a play button and the Add button highlighted" },
      { text: "Press **Save to Library**. The intro, outro and music go in as it saves, and your original stays as it was.", shot: "music-intro-outro-7.webp", alt: "Your edits listing the music, with Save to Library highlighted" },
    ],
    problems: [
      ["The Intro and Outro are already filled in", "That's your show's own. Press it and choose **Play** to hear it, or the small **×** to take it off this episode."],
      ["You took one off by mistake", "Press **Add your intro** or **Add your outro** where it was."],
      ["You want different words or a different voice", "Press **Intro**, then **Make a new one with AI**."],
    ],
    related: [
      { title: "Edit your episode in Pōstify", href: "/help/edit-your-episode" },
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
      { title: "Get your podcast on Apple Podcasts and Spotify", href: "/help/list-on-apple-and-spotify" },
    ],
    screens: ["Pōstify editor (Intro and Outro tiles, Music)", "Music for the episode"],
  },
  {
    slug: "go-live-from-your-studio",
    section: "making",
    title: "Go live from your studio",
    lead: "Stream your show to your watch page, YouTube and anywhere else you've added, and record it to your Library at the same time.",
    before: ["To go live on YouTube, connect it once first, or paste its stream key.", "Live time counts double: an hour live is 2 [Studio hours](/help/account#studio-hours)."],
    steps: [
      { text: "In the menu, press **Studios**, then **Open**, then **Enter studio**.", shot: "go-live-from-your-studio-1.webp", alt: "Studios, with the Open button highlighted" },
      { text: "Press **Go live + record** at the top right.", shot: "go-live-from-your-studio-2.webp", alt: "The top of your studio, with Go live + record highlighted" },
      { text: "Check where your show goes. Each place that's on says **Selected**. Press it to switch that place off.", shot: "go-live-from-your-studio-3.webp", alt: "Go live, with your watch page and YouTube both highlighted as Selected" },
      { text: "**Also record to my Library** is checked, so your show is recorded too. Press **Go live and record**.", shot: "go-live-from-your-studio-4.webp", alt: "Go live, with Also record to my Library and Go live and record highlighted" },
      { text: "A red **LIVE** timer shows you're on. Press **Watch** to see what your audience sees.", shot: "go-live-from-your-studio-5.webp", alt: "The top of your studio, with the LIVE timer and Watch highlighted" },
      { text: "To stop, press **End live**, then **End live and stop recording**, or **End live, keep recording**.", shot: "go-live-from-your-studio-6.webp", alt: "End the live show, with both ways to end highlighted" },
    ],
    problems: [
      ["**Go live and record** is gray", "Pick at least one place: your watch page, YouTube or a stream key."],
      ["YouTube says your channel can't go live yet", "Turn on live streaming in YouTube Studio. The first time can take up to a day."],
      ["You only want to record", "Press **Record** instead. Nothing goes live."],
    ],
    related: [
      { title: "Connect your YouTube channel", href: "/help/connect-youtube" },
      { title: "Go live on YouTube with a stream key", href: "/help/youtube-stream-key" },
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
    ],
    screens: ["Studios", "Studio top bar (Go live + record, LIVE, Watch)", "Go live sheet", "End live"],
  },
  {
    slug: "go-live-on-facebook",
    section: "making",
    title: "Go live on Facebook too",
    lead: "Add your Facebook stream key once, and every time you go live your show goes out on your Facebook profile or Page as well.",
    steps: [
      { text: "In the menu, press **Studios**.", shot: "go-live-on-facebook-1.webp", alt: "The menu, with Studios highlighted" },
      { text: "At the top, press **Connections**.", shot: "go-live-on-facebook-2.webp", alt: "Studios, with Connections highlighted at the top" },
      { text: "Under **Add another place**, press **Facebook**.", shot: "go-live-on-facebook-3.webp", alt: "Connections, with Facebook highlighted under Add another place" },
      { text: "Press **Open it**. Facebook's Live Producer opens in a new tab.", shot: "go-live-on-facebook-4.webp", alt: "The Facebook steps, with Open it highlighted" },
      { text: "In Facebook, pick your profile or Page, choose **Streaming software**, check **Use a persistent stream key**, and copy the **Stream key**.", external: true },
      { text: "Come back and paste the key into **Stream key**. Press the eye at the end of the **Stream key** box to check what you paste. Then press **Add Facebook**. We've filled in the server for you.", shot: "go-live-on-facebook-6.webp", alt: "The stream key box filled in, with Add Facebook highlighted" },
      { text: "Facebook now shows in color at the top of **Studios**. Your next **Go live** goes there too.", shot: "go-live-on-facebook-7.webp", alt: "Studios, with the Facebook mark in color at the top" },
    ],
    problems: [
      ["It worked once, then stopped", "The key wasn't a persistent one. Check **Use a persistent stream key** in Facebook, copy it again and add it again."],
      ["It went to the wrong Page", "In Live Producer, pick the right Page before you copy the key."],
      ["Someone else may have your key", "Anyone with it can go live on your Facebook. Reset it in Facebook and add the new one."],
    ],
    related: [
      { title: "Go live from your studio", href: "/help/go-live-from-your-studio" },
      { title: "Go live on YouTube with a stream key", href: "/help/youtube-stream-key" },
      { title: "Connect your YouTube channel", href: "/help/connect-youtube" },
    ],
    screens: ["Studios", "Connections (Facebook add form)"],
  },
  {
    slug: "switch-scenes",
    section: "making",
    title: "Switch scenes in your studio",
    lead: "A scene is what viewers see: you and a guest side by side, just you, or a shared screen. Switch with one click while you record or go live.",
    steps: [
      { text: "In the menu, press **Studios**, then **Open**, then **Enter studio**.", shot: "switch-scenes-1.webp", alt: "Studios, with the Open button highlighted" },
      { text: "Your scenes are on the left. The one viewers see says **ON STAGE**.", shot: "switch-scenes-2.webp", alt: "The scenes on the left, with ON STAGE highlighted on the first one" },
      { text: "Click another scene to put it on stage. Typing its number, 1 to 9, does the same.", shot: "switch-scenes-3.webp", alt: "The second scene, now ON STAGE, highlighted" },
      { text: "To add a scene, press **+ New scene** under your scenes, then pick a type, such as **Two people**.", shot: "switch-scenes-4.webp", alt: "The New scene list, with Two people highlighted" },
      { text: "To try your scenes before your guest comes, press **Add a practice guest**. Only you see it, and it's never recorded.", shot: "switch-scenes-5.webp", alt: "The people row, with Add a practice guest highlighted" },
    ],
    problems: [
      ["Your guest isn't in the scene", "They're backstage. Press **On stage** under their picture."],
      ["A scene you don't want", "Press its **⋯**, then **Delete scene**."],
      ["A scene in the wrong place", "Drag it by the dots on its left."],
    ],
    related: [
      { title: "Bring your co-host into your studio", href: "/help/cohost-in-your-studio" },
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
      { title: "Go live from your studio", href: "/help/go-live-from-your-studio" },
    ],
    screens: ["Studios", "Studio scenes panel", "New scene picker", "Studio people strip (practice guest)"],
  },
  {
    slug: "booking-page",
    section: "growing",
    title: "Set up your booking page",
    lead: "Give guests one link where they pick a time you're free. Times already busy in your calendar don't show.",
    steps: [
      { text: "In the menu, press **Guests**, then **Booking page**.", shot: "booking-page-1.webp", alt: "The menu, with Booking page highlighted under Guests" },
      { text: "Press **Connect** beside **Your calendar**.", shot: "booking-page-2.webp", alt: "Booking page, with Connect highlighted beside Your calendar" },
      { text: "Pick your calendar: Google, Outlook or Apple. Follow the steps shown to copy its address, paste it here and press **Connect**.", shot: "booking-page-3.webp", alt: "Google Calendar picked, its address pasted, and Connect highlighted" },
      { text: "Check the **Off** box beside your booking page, so it reads **On**.", shot: "booking-page-4.webp", alt: "Booking page is off, with its Off box highlighted" },
      { text: "Press **Edit** beside **Hours and meetings** to set your days, hours, meeting length and the gap between meetings. Press **Save**.", shot: "booking-page-5.webp", alt: "Hours and meetings, with Edit highlighted" },
      { text: "Press **Copy link**, the small icon beside your link, and send it to your guest. Every guest invite carries it too.", shot: "booking-page-6.webp", alt: "Booking page is on, with the copy button beside the link highlighted" },
    ],
    problems: [
      ["Your calendar won't connect", "Copy the address the steps name, such as **Secret address in iCal format**, not the public one."],
      ["A guest booked a time you're busy", "Connect your calendar, so busy times come off."],
      ["Nobody can pick a time", "Your booking page is off. Check the **Off** box so it reads **On**."],
    ],
    related: [
      { title: "Invite a guest", href: "/help/invite-a-guest" },
      { title: "Find a guest", href: "/help/find-a-guest" },
      { title: "Record in your studio", href: "/help/record-in-your-studio" },
    ],
    screens: ["Guests → Booking page"],
  },
  {
    slug: "trim-a-clip",
    section: "growing",
    title: "Trim a clip or change its title",
    lead: "Cut a clip's start or end, or put new words in its title band. Its captions and music stay.",
    steps: [
      { text: "In the menu, under **Pōstify**, press **Clips**.", shot: "trim-a-clip-1.webp", alt: "The menu, with Clips highlighted under Pōstify" },
      { text: "On the clip, press **⋯**.", shot: "trim-a-clip-2.webp", alt: "A clip card, with its ⋯ button highlighted" },
      { text: "To shorten it, press **Trim this clip**.", shot: "trim-a-clip-3.webp", alt: "The clip's menu, with Trim this clip highlighted" },
      { text: "Play it. Where it should start, press **Start here**. Where it should end, press **End here**. Or drag the sliders.", shot: "trim-a-clip-4.webp", alt: "Trim this clip, with Start here and End here highlighted" },
      { text: "Press **Trim the clip**. The new version is ready in about a minute.", shot: "trim-a-clip-5.webp", alt: "Trim this clip, with Trim the clip highlighted" },
      { text: "To change its title, press **⋯** again, then **Edit text and captions**.", shot: "trim-a-clip-6.webp", alt: "The clip's menu, with Edit text and captions highlighted" },
      { text: "Type the new **Title**. Short reads best, about six words. Or press **Suggest titles**.", shot: "trim-a-clip-7.webp", alt: "The Title box with a new title typed in" },
      { text: "Press **Update clip**. Every size of the clip gets the new title in about a minute.", shot: "trim-a-clip-8.webp", alt: "Edit text and captions, with Update clip highlighted" },
    ],
    problems: [
      ["**Trim the clip** is gray", "Move the start or the end first. A clip is at least 5 seconds."],
      ["You already posted it", "Posts that went out keep the old version. Post it again to share the new one."],
      ["You only want different words in the post", "Change **Caption for your posts** and press **Save caption**. The video stays as it is."],
    ],
    related: [
      { title: "Post a clip to social media", href: "/help/post-a-clip" },
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
      { title: "Edit your episode in Pōstify", href: "/help/edit-your-episode" },
    ],
    screens: ["Clips", "Clip menu", "Trim this clip", "Edit text and captions"],
  },
  {
    slug: "credits",
    section: "start",
    title: "See your credits and get more",
    lead: "Credits pay for the work Pōstify and Discovery do for you. See how many you have, where they went, and buy more.",
    steps: [
      { text: "Press your picture at the top right, then **Plan & billing**.", shot: "credits-1.webp", alt: "The account menu, with Plan & billing highlighted" },
      { text: "Your credits left show here. Press **See where your credits went**.", shot: "credits-2.webp", alt: "Your credits on Plan & billing, with See where your credits went highlighted" },
      { text: "Each line shows what used or added credits, and how many you had left. Press **Open the episode** to go to it.", shot: "credits-3.webp", alt: "Where your credits went: a list of credits used and added" },
      { text: "Close the list. To get more, press **Buy 50 credits · $35**.", shot: "credits-4.webp", alt: "Plan & billing, with Buy 50 credits highlighted" },
      { text: "Pay on the secure checkout page. Back here, your new credits show. Credits you buy don't run out.", external: true },
    ],
    problems: [
      ["You want to know what uses credits", "Pōstify clips, cleaning an episode again, and Discovery past your free ones each month. See [Credits](/help/account#credits), and **How credits work** on the [pricing page](/pricing)."],
      ["You're not sure something costs credits", "Your SmartLink, podcast hosting, Ask my show and your first Pōstify episode are free. Credits come off only when you press **Start**."],
      ["Credits came back by themselves", "An episode with no talking has nothing to clip, so its credits come back."],
    ],
    related: [
      { title: "Change or cancel your plan", href: "/help/change-your-plan" },
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
      { title: "Find a guest", href: "/help/find-a-guest" },
    ],
    screens: ["Account menu", "Plan & billing", "Where your credits went"],
  },
  {
    slug: "send-a-recording",
    section: "start",
    title: "Send us a Zoom recording",
    lead: "Have the link to a Zoom, Dropbox or Google Drive recording? Send it to us, and we bring it into your Library for you.",
    steps: [
      { text: "In the menu, press **Library**.", shot: "send-a-recording-1.webp", alt: "The menu, with Library highlighted" },
      { text: "At the top, press **Send us a recording**.", shot: "send-a-recording-2.webp", alt: "The Library, with Send us a recording highlighted" },
      { text: "In Zoom, open **Recordings** and press **Share** beside your recording. Copy the link, and the passcode if it has one.", external: true },
      { text: "Paste the link into **Recording link** and the passcode into **Passcode**.", shot: "send-a-recording-4.webp", alt: "Send us a recording, with Recording link and Passcode highlighted" },
      { text: "Add your guest's name and photo, a title, or a publish date if you like. Press **Send recording**.", shot: "send-a-recording-5.webp", alt: "Send us a recording, with Send recording highlighted" },
      { text: "It shows **Sent**, then **Picked up**, then **In your Library** when it's there.", shot: "send-a-recording-6.webp", alt: "Recordings sent, each showing Sent, Picked up or In your Library" },
    ],
    problems: [
      ["You can't find the link in Zoom", "Sign in at zoom.us, open **Recordings**, then press **Share** beside the recording."],
      ["It says **Paste the share link first**", "The **Recording link** box is empty. Paste the link Zoom gave you."],
      ["You record on Zoom a lot", "Connect your Zoom account once, and new cloud recordings come in by themselves. See [Connect Zoom](/help/connect-zoom)."],
    ],
    related: [
      { title: "Connect Zoom", href: "/help/connect-zoom" },
      { title: "Upload a video", href: "/help/upload-a-video" },
      { title: "Edit your episode in Pōstify", href: "/help/edit-your-episode" },
    ],
    screens: ["Library", "Send us a recording"],
  },
  {
    slug: "take-your-podcast-down",
    section: "growing",
    title: "Take your podcast down",
    lead: "The apps keep your show for as long as they can read its feed. Take it down in the apps first, then delete it here.",
    steps: [
      { text: "In Apple's **Podcasts Connect**, open your show and remove it from Apple Podcasts. It's gone in about a day.", external: true },
      { text: "In **Spotify for Creators**, open your show's settings and remove it from Spotify.", external: true },
      { text: "Back here, in the menu, press **Podcast**.", shot: "take-your-podcast-down-3.webp", alt: "The menu, with Podcast highlighted" },
      { text: "Press **Settings**.", shot: "take-your-podcast-down-4.webp", alt: "Your podcast, with the Settings tab highlighted" },
      { text: "Press **Redirect**.", shot: "take-your-podcast-down-5.webp", alt: "Settings, with Redirect highlighted" },
      { text: "At the bottom, press **Delete this show**.", shot: "take-your-podcast-down-6.webp", alt: "The bottom of Redirect, with Delete this show highlighted" },
      { text: "Type your show's name, then press **Delete this show**. Its feed stops, so any app still reading it drops the show.", shot: "take-your-podcast-down-7.webp", alt: "Delete your show, with the name typed in and Delete this show highlighted" },
    ],
    problems: [
      ["You only want one episode gone", "Open it on your **Podcast** screen and press **Delete**. It leaves your feed and the apps drop it."],
      ["You're moving to another host", "Don't delete it. Move it first under **Redirect**, so your listeners follow."],
      ["You deleted the wrong show", "It waits in **Recently deleted** for 15 days. See [Put back something you deleted](/help/put-back-deleted)."],
    ],
    related: [
      { title: "Put back something you deleted", href: "/help/put-back-deleted" },
      { title: "Get your podcast on Apple Podcasts and Spotify", href: "/help/list-on-apple-and-spotify" },
      { title: "Host your podcast", href: "/help/host-your-podcast" },
    ],
    screens: ["Podcast → Settings → Redirect"],
  },
  {
    slug: "show-on-youtube",
    section: "growing",
    title: "Put your podcast on YouTube",
    lead: "Pick one of two ways: we post each video episode to your channel, or YouTube makes an audio show from your feed.",
    before: ["To post your videos, connect your YouTube channel once. See [Connect your YouTube channel](/help/connect-youtube)."],
    steps: [
      { text: "In the menu, press **Podcast**.", shot: "show-on-youtube-1.webp", alt: "The menu, with Podcast highlighted" },
      { text: "Press **Directory**.", shot: "show-on-youtube-2.webp", alt: "Your podcast, with the Directory tab highlighted" },
      { text: "Under **YouTube**, pick **Post my videos** or **Audio only**. Pick one: doing both puts every episode on your channel twice.", shot: "show-on-youtube-3.webp", alt: "The YouTube box, with Post my videos and Audio only highlighted" },
      { text: "With **Post my videos**, each episode made from a video goes to your channel when you publish it, with its title, notes and picture.", shot: "show-on-youtube-4.webp", alt: "Post my videos picked, with what happens to your episodes highlighted" },
      { text: "With **Audio only**, press **Copy** beside your feed, then **Open YouTube Studio**.", shot: "show-on-youtube-5.webp", alt: "Audio only picked, with Open YouTube Studio and Copy highlighted" },
      { text: "In YouTube Studio, press **Create**, then **New podcast**, and submit an RSS feed. Paste your feed and confirm with the code YouTube emails you.", external: true },
    ],
    problems: [
      ["It says **Connect your YouTube channel first**", "Press **Connect YouTube** and add your channel, then come back."],
      ["Episodes show up on your channel twice", "You set up both ways. Keep one: pick it under **YouTube**, and remove the other in YouTube Studio."],
      ["You deleted an episode, but it's still on YouTube", "Deleting it here doesn't touch YouTube. Remove it in YouTube Studio."],
    ],
    related: [
      { title: "Connect your YouTube channel", href: "/help/connect-youtube" },
      { title: "Get your podcast on Apple Podcasts and Spotify", href: "/help/list-on-apple-and-spotify" },
      { title: "Host your podcast", href: "/help/host-your-podcast" },
    ],
    screens: ["Podcast → Directory → YouTube"],
  },
  {
    slug: "email-your-fans",
    section: "growing",
    title: "Email your fans",
    lead: "Write to everyone who signed up on your SmartLink. The email comes from your show, and replies come to you.",
    before: ["Fans join your list with the **Stay in touch** block on your SmartLink. **New email** shows once one fan has signed up."],
    steps: [
      { text: "In the menu, under **Audience**, press **Email**.", shot: "email-your-fans-1.webp", alt: "The menu, with Email highlighted under Audience" },
      { text: "Press **New email**.", shot: "email-your-fans-2.webp", alt: "Email your fans, with New email highlighted" },
      { text: "Pick a start: **Personal note**, **New episode** or **Newsletter**. Or press **Or have SI write it** and say what it's about.", shot: "email-your-fans-3.webp", alt: "Start from, with Personal note, New episode and Newsletter highlighted" },
      { text: "Type a **Subject** and your words. **First name** greets each fan by name. The preview shows how it looks.", shot: "email-your-fans-4.webp", alt: "The email being written, with Subject, First name and the text box highlighted, and the preview beside it" },
      { text: "Press **Send me a test**, then read it in your own inbox.", shot: "email-your-fans-5.webp", alt: "The top of the email, with Send me a test highlighted" },
      { text: "Happy with it? Press **Review & send**.", shot: "email-your-fans-6.webp", alt: "The top of the email, with Review & send highlighted" },
      { text: "Check who it goes to. To send it now, press **Send to … now**, with your number of fans on the button.", shot: "email-your-fans-7.webp", alt: "Review & send, with Send to 214 now highlighted" },
      { text: "To send it later, press **Schedule**, pick the day and time, then press **Schedule for …**.", shot: "email-your-fans-8.webp", alt: "Review & send, with Schedule, the day and time, and Schedule for highlighted" },
    ],
    problems: [
      ["The send button is gray", "The lines with a red mark say what's missing, like a subject, or starter words you haven't replaced yet."],
      ["You want to stop a scheduled email", "Open it and press **Don't send it** at the top. You can also change the words, and it keeps its time."],
      ["It says one email a day", "You can send your fans one email a day. Schedule this one for tomorrow."],
    ],
    related: [
      { title: "Change the top of your SmartLink", href: "/help/smartlink-hero" },
      { title: "Get your podcast on Apple Podcasts and Spotify", href: "/help/list-on-apple-and-spotify" },
      { title: "Post a clip to social media", href: "/help/post-a-clip" },
    ],
    screens: ["Audience → Email", "Email builder", "Review & send"],
  },
  {
    slug: "smartlink-hero",
    section: "growing",
    title: "Change the top of your SmartLink",
    lead: "Put your photo right across the top of your SmartLink, with your name over it.",
    before: ["A photo on your SmartLink. It shows across the top of your page."],
    steps: [
      { text: "In the menu, press **SmartLink**.", shot: "smartlink-hero-1.webp", alt: "The menu with SmartLink highlighted" },
      { text: "Press the **Design** tab.", shot: "smartlink-hero-2.webp", alt: "The SmartLink tabs, with Design highlighted" },
      { text: "Under **Top of the page**, press **Hero**.", shot: "smartlink-hero-3.webp", alt: "The page-top choices, with Hero highlighted" },
      { text: "Move the sliders until it looks right: **Name size**, **Name position**, **Photo position** and **Photo size**.", shot: "smartlink-hero-4.webp", alt: "The four Hero sliders" },
      { text: "Check the phone preview on the right. Your changes save by themselves.", shot: "smartlink-hero-5.webp", alt: "The phone preview showing the photo across the top" },
    ],
    problems: [
      ["The sliders don't show", "Add a photo first, on the **Profile** tab."],
      ["The photo cuts off a head", "Move **Photo position** until it fits. **Reset** puts every slider back."],
      ["Your photo already says your name", "Turn off **Show my name**."],
    ],
    related: [
      { title: "What is a SmartLink?", href: "/faq#what-is-a-smartlink" },
      { title: "Make a talking intro", href: "/help/smartlink#intro" },
      { title: "Your podcast website", href: "/help/smartlink#website" },
    ],
    screens: ["SmartLink: Design"],
  },
  {
    slug: "connect-zoom",
    section: "making",
    title: "Connect Zoom",
    lead: "Connect once, and your Zoom cloud recordings come into your Library by themselves, ready for clips.",
    before: ["A Zoom plan with cloud recording. It comes with Zoom's paid plans."],
    steps: [
      { text: "Press your account picture at the top right, then **Integrations**.", shot: "connect-zoom-1.webp", alt: "The account menu, with Integrations highlighted" },
      { text: "On the Zoom card, press **Connect Zoom**.", shot: "connect-zoom-2.webp", alt: "The Zoom card, with Connect Zoom highlighted" },
      { text: "Zoom opens. Sign in if it asks, then press **Allow**.", external: true },
      { text: "You're back here, and the card says **Connected as** with your Zoom email. New cloud recordings now come in by themselves.", shot: "connect-zoom-4.webp", alt: "The Zoom card, connected" },
      { text: "To bring in older ones, press **Import past**.", shot: "connect-zoom-5.webp", alt: "The Zoom card, with Import past highlighted" },
      { text: "Check the recordings you want, then press **Import**.", shot: "connect-zoom-6.webp", alt: "Import from Zoom, with a recording checked and Import highlighted" },
    ],
    problems: [
      ["It says **Zoom wasn't connected**", "You pressed Decline. Nothing was saved: press **Connect Zoom** again."],
      ["It says **That took too long**", "The approval waited over 15 minutes. Press **Connect Zoom** again."],
      ["A recording isn't in the list", "Only cloud recordings show. Press **Look further back** for older ones."],
    ],
    related: [
      { title: "Upload a video", href: "/help/upload-a-video" },
      { title: "How Zoom works with your Library", href: "/help/zoom" },
      { title: "Send us a recording", href: "/help/send-a-recording" },
    ],
    screens: ["Integrations: Zoom", "Import from Zoom"],
  },
  {
    slug: "spotify-stats",
    section: "growing",
    title: "Add your Spotify numbers",
    lead: "Spotify doesn't share its plays with any host, so upload them and see them beside your other downloads.",
    before: ["Your show is on Spotify, and you can sign in to Spotify for Creators."],
    steps: [
      { text: "Sign in at [creators.spotify.com](https://creators.spotify.com), open your show and choose **Analytics**.", external: true },
      { text: "On **Plays**, **Episodes** and **Audience**, press **Export**. Each one saves a file to your computer.", external: true },
      { text: "Here, in the menu, press **Podcast**, then the **Analytics** tab.", shot: "spotify-stats-3.webp", alt: "Your show's tabs, with Analytics highlighted" },
      { text: "Press the **Spotify** tab.", shot: "spotify-stats-4.webp", alt: "The analytics tabs, with Spotify highlighted" },
      { text: "Press **Upload CSVs** and pick all the files at once. We tell you which ones we read.", shot: "spotify-stats-5.webp", alt: "The Spotify tab, with Upload CSVs highlighted" },
    ],
    problems: [
      ["Your show is hosted somewhere else", "Open **Integrations** from your account picture. Under **Podcast stats**, press **Upload CSVs** beside Spotify."],
      ["The numbers stopped changing", "Spotify doesn't send them on its own. Export and upload again about once a month. The button says **Update** when it's time."],
    ],
    related: [
      { title: "Get your podcast on Apple Podcasts and Spotify", href: "/help/list-on-apple-and-spotify" },
      { title: "Why Spotify shows plays, not downloads", href: "/help/stats#plays" },
      { title: "Your podcast stats", href: "/help/stats" },
    ],
    screens: ["Podcast: Analytics", "Integrations: Podcast stats"],
  },
];

export const guideBySlug = (slug: string) => HELP_GUIDES.find((g) => g.slug === slug);
