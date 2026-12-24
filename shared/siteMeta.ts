// What machines read about our public pages (PM for Andrew, 18 Dec, the Contentsquare "Agent Readiness" report):
// the canonical address of each public page, its schema.org JSON-LD, and /llms.txt. middleware.ts puts the first two
// into the page's HTML; server/agentFiles.ts serves the third. Kept here so both read one list.
// Plain data and string building only: middleware.ts runs it at the edge, so no Node or server imports.
import { PLANS, STUDIO_HOURS } from "./tokens.js";

export const SITE = "https://www.militaryvoices.io";
const ORG_ID = `${SITE}/#organization`;
const SITE_ID = `${SITE}/#website`;
export const CONTACT_EMAIL = "hello@militaryvoices.ai";

/** The public pages that get a canonical link (and, below, any JSON-LD). Private and signed-in areas are left out. */
export const PUBLIC_PATHS: readonly string[] = [
  "/", "/pricing", "/features", "/discover", "/directory", "/events", "/for-brands", "/about-us", "/platform",
  "/faq", "/help", "/policy", "/privacy", "/terms", "/military-travel-benefits", "/podcast-one-pitch", "/creator-edition",
];
/** Help articles in the help center (/help/booth is left out while Radio is off; /help/rooms redirects to /help/studio). */
// `aside`: its screen is hidden for most accounts for now (server/hiddenMenu.ts), so /llms.txt leaves it out.
export const HELP_PAGES: readonly { path: string; title: string; aside?: true }[] = [
  // One-task guides (help rebuild, 22 Dec): client/src/lib/helpGuides.ts.
  { path: "/help/host-your-podcast", title: "Host your podcast" },
  { path: "/help/invite-a-guest", title: "Invite a guest" },
  { path: "/help/clips-with-captions", title: "Make clips with captions" },
  { path: "/help/connect-youtube", title: "Connect your YouTube channel" },
  { path: "/help/post-a-clip", title: "Post a clip to social media" },
  { path: "/help/record-in-your-studio", title: "Record in your studio" },
  { path: "/help/change-your-plan", title: "Change or cancel your plan" },
  { path: "/help/find-a-guest", title: "Find a guest" },
  { path: "/help/list-on-apple-and-spotify", title: "Get your podcast on Apple Podcasts and Spotify" },
  { path: "/help/upload-a-video", title: "Upload a video" },
  { path: "/help/smartlink-hero", title: "Change the top of your Social Bio Link" },
  { path: "/help/connect-zoom", title: "Connect Zoom" },
  { path: "/help/spotify-stats", title: "Add your Spotify numbers" },
  { path: "/help/edit-your-episode", title: "Edit your episode in Pōstify" },
  { path: "/help/put-back-deleted", title: "Put back something you deleted" },
  { path: "/help/cohost-in-your-studio", title: "Bring your co-host into your studio" },
  { path: "/help/youtube-stream-key", title: "Go live on YouTube with a stream key" },
  { path: "/help/music-intro-outro", title: "Add music, an intro or an outro" },
  { path: "/help/go-live-from-your-studio", title: "Go live from your studio" },
  { path: "/help/go-live-on-facebook", title: "Go live on Facebook too" },
  { path: "/help/switch-scenes", title: "Switch scenes in your studio" },
  { path: "/help/booking-page", title: "Set up your booking page" },
  { path: "/help/trim-a-clip", title: "Trim a clip or change its title" },
  { path: "/help/take-your-podcast-down", title: "Take your podcast down" },
  { path: "/help/show-on-youtube", title: "Put your podcast on YouTube" },
  { path: "/help/email-your-fans", title: "Email your fans", aside: true },
  { path: "/help/add-a-show", title: "Put all your shows in one account" },
  { path: "/help/change-cover-or-hosts", title: "Change your show's cover or host names" },
  { path: "/help/fix-a-name", title: "Fix a misspelled name" },
  { path: "/help/get-your-studio-ready", title: "Get your script and videos ready before a show" },
  { path: "/help/save-guest-questions", title: "Save your guest questions as a template" },
  { path: "/help/find-your-time-slot", title: "Find your event and your time slot" },
  { path: "/help/pick-a-clip-thumbnail", title: "Pick a clip's thumbnail" },
  { path: "/help/adjust-a-clip-thumbnail", title: "Move or zoom the picture in a clip" },
  { path: "/help/podcast", title: "Host your podcast: publish episodes, your RSS feed, Apple and Spotify" },
  { path: "/help/studio", title: "The Studio: invite guests, scenes, record and go live" },
  { path: "/help/guests", title: "Invite podcast guests" },
  { path: "/help/postify", title: "Pōstify: clips, captions, trims and music" },
  { path: "/help/library", title: "Your Library: recordings, versions and clips" },
  { path: "/help/send-a-recording", title: "Send us a Zoom recording" },
  { path: "/help/zoom", title: "Connect Zoom so cloud recordings arrive in your Library" },
  { path: "/help/youtube", title: "Connect YouTube and go live there" },
  { path: "/help/smartlink", title: "Your Social Bio Link: one link for your show" },
  { path: "/help/stats", title: "Your podcast stats" },
  { path: "/help/credits", title: "See your credits and get more" },
  { path: "/help/account", title: "Your account and plan" },
];

/** Addresses that show the same page as another: the canonical link names the one the site links to. */
const SAME_AS: Record<string, string> = { "/platform": "/", "/policy": "/privacy" };

/** The page's own address with no query, hash or trailing slash, or null when it isn't a public page we list. */
export function canonicalFor(pathname: string): string | null {
  const raw = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (!PUBLIC_PATHS.includes(raw) && !HELP_PAGES.some((h) => h.path === raw)) return null;
  const p = SAME_AS[raw] ?? raw;
  return p === "/" ? `${SITE}/` : `${SITE}${p}`;
}

const usd = (cents: number) => (cents / 100).toFixed(2);

const ORGANIZATION = {
  "@type": "Organization",
  "@id": ORG_ID,
  name: "MilitaryVoices.io",
  url: `${SITE}/`,
  logo: `${SITE}/icons/mv-mark.png`,
  description: "The platform for military and veteran podcasters, creators and event planners: record and go live with guests, get clips in minutes, host a podcast and run events.",
  email: CONTACT_EMAIL,
  parentOrganization: { "@type": "Organization", name: "OHIOWA Management Group LLC" },
  sameAs: ["https://www.linkedin.com/company/military-voices"],
};

const WEBSITE = {
  "@type": "WebSite",
  "@id": SITE_ID,
  name: "MilitaryVoices.io",
  url: `${SITE}/`,
  inLanguage: "en-US",
  publisher: { "@id": ORG_ID },
};

/** The plans as schema.org offers, from the same numbers the pricing page shows. */
function softwareApplication() {
  const s = PLANS.creator;
  const p = PLANS.pro;
  return {
    "@type": "SoftwareApplication",
    name: "MilitaryVoices.io",
    url: `${SITE}/`,
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Web browser",
    publisher: { "@id": ORG_ID },
    description: "Record and go live with your guests, get clips in minutes, host your podcast and run events, all in one place. Free to start.",
    offers: [
      { "@type": "Offer", name: "Growth", price: "0", priceCurrency: "USD", url: `${SITE}/pricing`, description: `Free: podcast hosting, your Social Bio Link and ${STUDIO_HOURS.growth} Studio hours a month.` },
      { "@type": "Offer", name: s.name, price: usd(s.cents), priceCurrency: "USD", url: `${SITE}/pricing`, description: `${s.credits} credits a month and ${STUDIO_HOURS.creator} Studio hours. ${s.blurb}`, priceSpecification: { "@type": "UnitPriceSpecification", price: usd(s.cents), priceCurrency: "USD", billingDuration: "P1M", unitText: "month" } },
      { "@type": "Offer", name: p.name, price: usd(p.cents), priceCurrency: "USD", url: `${SITE}/pricing`, description: `${p.credits} credits a month and ${STUDIO_HOURS.pro} Studio hours, billed every three months ($${usd(p.quarterCents)}). ${p.blurb}`, priceSpecification: { "@type": "UnitPriceSpecification", price: usd(p.cents), priceCurrency: "USD", billingDuration: "P1M", unitText: "month" } },
    ],
  };
}

/** The JSON-LD graph for a page, or null when it has none. */
export function jsonLdFor(pathname: string): object | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const graph: object[] =
    p === "/" ? [ORGANIZATION, WEBSITE] :
    p === "/pricing" ? [ORGANIZATION, softwareApplication()] :
    [];
  return graph.length ? { "@context": "https://schema.org", "@graph": graph } : null;
}

/** A <script type="application/ld+json"> tag, safe to put in HTML ("</" can't close it early). */
export function jsonLdTag(data: object): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

/** /llms.txt (llmstxt.org): what we are, the public pages worth reading, and what's private. */
export function llmsTxt(): string {
  const s = PLANS.creator;
  const p = PLANS.pro;
  return [
    "# MilitaryVoices.io",
    "",
    "> The platform for military and veteran podcasters, creators and event planners. Record and go live with your guests, get clips in minutes, host your podcast and run events, all in one place. Free to start.",
    "",
    "MilitaryVoices.io is run by OHIOWA Management Group LLC. It serves military and veteran podcasters and creators, the event planners who put them on stage, and the brands and sponsors who want to work with them.",
    "",
    "What people do here:",
    "- Studio: record and go live with guests from the browser, with an SI producer (Alex) who keeps guests company in the green room.",
    "- Pōstify: turn an episode into captioned short clips in minutes and post them to the social accounts you connect.",
    "- Podcast hosting: a free RSS feed for Apple Podcasts, Spotify and the rest, with download stats.",
    "- Social Bio Link: one free page for your show, with episodes, a website, guest booking and a media kit for brands.",
    "- Discovery and the Creator Directory: find military and veteran creators, podcasts and guests.",
    "- Events: live and recorded events for military and veteran audiences.",
    "",
    "## Main pages",
    "",
    `- [Home](${SITE}/): what the platform does`,
    `- [Pricing](${SITE}/pricing): Growth is free; ${s.name} is $${usd(s.cents)} a month; ${p.name} is $${usd(p.cents)} a month, billed every three months`,
    `- [Features](${SITE}/features): everything in the platform`,
    `- [Discovery](${SITE}/discover): search military and veteran creators`,
    `- [Creator Directory](${SITE}/directory): public directory of creators and shows`,
    `- [Events](${SITE}/events): upcoming and past events`,
    `- [For brands](${SITE}/for-brands): sponsorships and working with creators`,
    `- [About us](${SITE}/about-us): the team`,
    `- [Military travel benefits](${SITE}/military-travel-benefits): airline benefits for veterans, active duty and families`,
    "",
    "## Help",
    "",
    `- [Help center](${SITE}/help): every how-to`,
    ...HELP_PAGES.filter((h) => !h.aside).map((h) => `- [${h.title}](${SITE}${h.path})`),
    "",
    "## Podcasters' public pages",
    "",
    `- ${SITE}/<handle> is a podcaster's Social Bio Link; ${SITE}/<handle>/show is their show's website, with an episode page per episode.`,
    `- Every published one is listed in ${SITE}/sitemap-shows.xml.`,
    "",
    "## Policies",
    "",
    `- [Privacy policy](${SITE}/privacy)`,
    `- [Terms and conditions](${SITE}/terms)`,
    `- Contact: ${CONTACT_EMAIL}`,
    "",
    "## Private areas",
    "",
    "These need a sign-in or a private link, are not for crawling, and are disallowed in robots.txt: /admin, /host, /dash, /studio, /my-studio, /review, /watch, /live/, /api.",
    "",
    "## Optional",
    "",
    `- [Sitemap](${SITE}/sitemap.xml)`,
    `- [Shows sitemap](${SITE}/sitemap-shows.xml)`,
    "",
  ].join("\n");
}
