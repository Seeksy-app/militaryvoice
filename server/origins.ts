// The site's addresses, in one place (PM for Andrew, 9 Dec: "We are going to change the url to .io vs .ai").
//
// SITE_ORIGIN is where people browse: pages, and the links we put in emails, texts and Slack.
// Since 9 Dec that's www.militaryvoices.io, and militaryvoices.ai pages forward there (vercel.json).
//
// Two kinds of address stay on www.militaryvoices.ai, because other services saved them and moving
// them is its own decision:
//   FEED_ORIGIN: podcast feeds (/feed/<slug>) and episode audio (/e/<id>.mp3). Apple, Spotify and
//     every directory read these, and download counts hang off them. vercel.json keeps /feed/ and /e/
//     answering on .ai with no forward.
//   CALLBACK_ORIGIN: OAuth return addresses registered with Zoom and LinkedIn, and the issuer of our
//     own Claude/ChatGPT connector. YouTube has its own YOUTUBE_CALLBACK_ORIGIN (routes.ts).
//
// No imports here, so any server file can use this without making an import cycle.
const clean = (u: string) => u.trim().replace(/\/+$/, "");

export const SITE_ORIGIN = clean(process.env.PUBLIC_ORIGIN || "https://www.militaryvoices.io");
export const FEED_ORIGIN = clean(process.env.FEED_ORIGIN || "https://www.militaryvoices.ai");
export const CALLBACK_ORIGIN = clean(process.env.CALLBACK_ORIGIN || "https://www.militaryvoices.ai");

/** Both of our own web origins: the site and the one it moved from. For Origin checks on our own forms. */
export const OWN_ORIGINS: ReadonlySet<string> = new Set([SITE_ORIGIN, FEED_ORIGIN, CALLBACK_ORIGIN, "https://www.militaryvoices.io", "https://www.militaryvoices.ai"]);
