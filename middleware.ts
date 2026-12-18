// Vercel Routing Middleware — runs before the static files.
//
// 1. militarycreatoreconomy.com's home page is rendered by the API
//    (server/mce.ts), but Vercel serves the built index.html for "/" before
//    any vercel.json rewrite is consulted, so on that domain the app's shell
//    won. This hands "/" on that host to the page instead.
// 2. A page shared on its own (a pitch link) needs its own preview. LinkedIn
//    and the rest read the HTML without running the app, so they only ever saw
//    the site-wide card. For the paths below, the same index.html goes out with
//    that page's title, description and image in the share tags.
// 3. Agents and search engines that don't run scripts (PM, 18 Dec: the Contentsquare "Agent Readiness" report) read
//    each public page's own canonical link and its schema.org JSON-LD (shared/siteMeta.ts) straight from the HTML.
//    The matcher below lists the same public pages as PUBLIC_PATHS and HELP_PAGES there; it must be a literal.
import { rewrite, next } from "@vercel/functions";
import { foundingOpen } from "./shared/tokens.js";
import { canonicalFor, jsonLdFor, jsonLdTag } from "./shared/siteMeta.js";

export const config = {
  matcher: [
    "/", "/podcast-one-pitch", "/black-friday", "/about-us", "/military-travel-benefits", "/creator-edition",
    "/pricing", "/features", "/discover", "/directory", "/events", "/for-brands", "/platform", "/faq", "/help", "/help/:path*",
    "/policy", "/privacy", "/terms",
  ],
};

const ORIGIN = "https://www.militaryvoices.io";
const SHARE: Record<string, { title: string; description: string; image: string; alt: string }> = {
  "/podcast-one-pitch": {
    title: "26.2 miles of military podcasts — National Military Podcast Day, October 5",
    description: "Thirty-two military and veteran shows, back to back, in one broadcast day, hosted by Emmy winner Riccoh Player (USMC, Retired).",
    image: `${ORIGIN}/og-podcast-one-pitch.jpg?v=4`,
    alt: "26.2 miles of military podcasts: 32 shows, hosted by Riccoh Player",
  },
  // Founding Members 2026: the Black Friday offer. Reached from the counted /go/bf links, which redirect here. Only while
  // the offer is open: after FOUNDING.endsAt this path goes to /pricing (below), so a shared link shows that page's preview.
  "/black-friday": {
    title: "Black Friday Special: 30 days free for Founding Members — MilitaryVoices.io",
    description: "Join MilitaryVoices.io as a Founding Member: Scale free for your first 30 days, then $19.95 a month. Card at checkout; cancel before day 30 and pay nothing. Offer ends Dec 31, 2026.",
    image: `${ORIGIN}/og-black-friday.jpg?v=2`,
    alt: "Black Friday Special: 30 days free, then just $19.95 a month. Founding Member 2026, Veteran-Owned. Offer ends Dec 31, 2026.",
  },
  // The public Travel Benefits Hub (28 Nov): the brand card until it has its own.
  "/military-travel-benefits": {
    title: "Military & veteran travel benefits by airline · MilitaryVoices.io",
    description: "Free bags, fare discounts, early boarding and lounges for veterans, active duty, spouses and retirees, airline by airline, each with the date we checked it.",
    image: `${ORIGIN}/og-brand.jpg?v=2`,
    alt: "MilitaryVoices.io",
  },
  // About us (Andrew, 25 Nov: "change the Social share image with his image added").
  "/about-us": {
    title: "Riccoh Player, Founding & Operating Partner of MilitaryVoices.io",
    description: "Col, USMC (ret), founder of OHIOWA Management Group LLC, Emmy winner and documentary filmmaker. Meet the team behind MilitaryVoices.io.",
    image: `${ORIGIN}/og-about-us.jpg?v=2`,
    alt: "Riccoh Player, Founding & Operating Partner of MilitaryVoices.io. Col, USMC (ret), founder of OHIOWA Management Group LLC.",
  },
  // The magazine (Andrew, 30 Nov: "change the social share image on … the flip book"). Every ?view and #page shares this
  // one card: the query isn't part of the path and the hash never reaches the server. Still unlisted: noindex below.
  "/creator-edition": {
    title: "Military Voices · Creator Edition · MilitaryVoices.io",
    description: "A 50-page magazine for military and veteran creators: a studio, a producer, a home for your podcast and one link that ties it all together.",
    image: `${ORIGIN}/og-creator-edition.jpg?v=2`,
    alt: "The cover of Military Voices, Creator Edition, beside its masthead and the words Share your story",
  },
};
const NOINDEX = new Set(["/creator-edition"]);

// index.html only changes with a deploy, and this middleware ships in the same deploy: one copy per instance does.
let shell: { html: string; at: number } | null = null;
async function indexHtml(request: Request): Promise<string | null> {
  if (shell && Date.now() - shell.at < 10 * 60_000) return shell.html;
  const res = await fetch(new URL("/index.html", request.url)).catch(() => null);
  if (!res?.ok) return null;
  shell = { html: await res.text(), at: Date.now() };
  return shell.html;
}

/** The canonical link and any JSON-LD, just before </head>. */
function withMeta(html: string, canonical: string, path: string): string {
  const ld = jsonLdFor(path);
  const tags = `<link rel="canonical" href="${attr(canonical)}" />${ld ? `\n    ${jsonLdTag(ld)}` : ""}\n  `;
  // The share card's own address is the page's, not the home page's.
  return html
    .replace(/(<meta\s+property="og:url"\s+content=")[^"]*(")/, `$1${attr(canonical)}$2`)
    .replace(/<\/head>/i, `    ${tags}</head>`);
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function withShare(html: string, path: string, s: (typeof SHARE)[string]): string {
  const meta = (key: "property" | "name", k: string, v: string) =>
    (h: string) => h.replace(new RegExp(`(<meta\\s+${key}="${k.replace(/[:.]/g, "\\$&")}"\\s+content=")[^"]*(")`), `$1${attr(v)}$2`);
  let h = html.replace(/<title>[^<]*<\/title>/, `<title>${attr(s.title)}</title>`);
  for (const f of [
    meta("property", "og:title", s.title),
    meta("property", "og:url", `${ORIGIN}${path}`),
    meta("property", "og:image", s.image),
    meta("property", "og:image:secure_url", s.image),
    meta("property", "og:image:alt", s.alt),
    meta("name", "twitter:title", s.title),
    meta("name", "twitter:image", s.image),
    meta("name", "twitter:image:alt", s.alt),
  ]) h = f(h);
  // The two descriptions are written over several lines in index.html.
  h = h.replace(/(<meta\s+(?:name="description"|property="og:description"|name="twitter:description")\s+content=")[^"]*(")/g, `$1${attr(s.description)}$2`);
  return h;
}

export default async function middleware(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const host = (request.headers.get("host") ?? url.hostname).split(":")[0];
  if (/^(www\.)?militarycreatoreconomy\.com$/i.test(host)) {
    return url.pathname === "/" ? rewrite(new URL("/api/mce", request.url)) : next();
  }
  // The Founding Members offer is over: people and preview robots alike go to the plans.
  if (url.pathname === "/black-friday" && !foundingOpen()) {
    return new Response(null, { status: 302, headers: { location: new URL("/pricing", request.url).toString(), "cache-control": "no-store" } });
  }
  const share = SHARE[url.pathname];
  const canonical = canonicalFor(url.pathname);
  if (!share && !canonical) return next();
  const html = await indexHtml(request);
  if (!html) return next();
  const shared = share ? withShare(html, url.pathname, share) : html;
  return new Response(canonical ? withMeta(shared, canonical, url.pathname) : shared, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=0, must-revalidate",
      ...(NOINDEX.has(url.pathname) ? { "x-robots-tag": "noindex, nofollow" } : {}),
    },
  });
}
