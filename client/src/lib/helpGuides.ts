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
export interface GuideStep {
  text: string;
  /** File name under /help/shots, without the folder. */
  shot?: string;
  alt?: string;
}

export interface HelpGuide {
  slug: string;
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
      { title: "Get your podcast on Apple Podcasts and Spotify", href: "/help/podcast#list" },
      { title: "Invite a guest", href: "/help/invite-a-guest" },
      { title: "Make clips with captions", href: "/help/clips-with-captions" },
    ],
    screens: ["Podcast: setup"],
  },
  {
    slug: "invite-a-guest",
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
      { title: "Find guests for your show", href: "/help/guests#find" },
      { title: "Record in your studio", href: "/help/studio" },
    ],
    screens: ["Guests: Invite a guest", "Guests: Your invitations"],
  },
  {
    slug: "clips-with-captions",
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
      { title: "Post your clips to social media", href: "/help/postify#post" },
      { title: "Trim your episode and add music", href: "/help/postify" },
      { title: "How credits work", href: "/help/credits" },
    ],
    screens: ["Pōstify: pick a recording", "Pōstify: ready", "Pōstify: working", "Pōstify: clips"],
  },
];

export const guideBySlug = (slug: string) => HELP_GUIDES.find((g) => g.slug === slug);
