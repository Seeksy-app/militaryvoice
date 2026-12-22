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
      ["**Send invite** is grey.", "Fill in both your guest's name and email."],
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
      { text: "You're back on **Studios**. YouTube now shows in colour at the top, so it's ready to go.", shot: "connect-youtube-6.webp", alt: "Studios, with the YouTube mark in colour at the top" },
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
      { text: "Under **Where it goes**, untick any account you want to skip.", shot: "post-a-clip-3.webp", alt: "The post window, with Where it goes marked" },
      { text: "Under **When**, pick **Next open slot**, **Now** or **Pick a time**.", shot: "post-a-clip-4.webp", alt: "The post window, with the When choices marked" },
      { text: "Check the **Title** and the **Caption**. Change any words you like.", shot: "post-a-clip-5.webp", alt: "The post window, with the Title and Caption boxes marked" },
      { text: "Press the blue button at the bottom. It says what will happen, like **Schedule for** a day and time.", shot: "post-a-clip-6.webp", alt: "The post window, with the blue button at the bottom marked" },
      { text: "To see what's going out and when, press **Calendar** in the menu.", shot: "post-a-clip-7.webp", alt: "The menu, with Calendar marked" },
    ],
    problems: [
      ["An account is greyed out", "Press it. It says why, and how to fix it, like connecting it again."],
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
];

export const guideBySlug = (slug: string) => HELP_GUIDES.find((g) => g.slug === slug);
