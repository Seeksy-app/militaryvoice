// The podcast website's settings and the API's shapes (21 Dec 2026, Andrew via PM: "Podcast Website, a free site for every MV
// podcaster"). The ONE source for the editor (UI/UX), the server (server/siteEditor.ts) and the public site (ShowSite.tsx).
//
// One site per SmartLink handle, as today: militaryvoices.io/<handle>/show, for the show the SmartLink is on. The settings
// belong to the SmartLink's page (bio_pages.id), so a host-level address (a subdomain or a custom domain) can point at the
// same site later without moving anything. Not built now.
//
// Draft and published: visitors see only the published settings. The editor edits the draft. "Publish site" copies the draft
// over. A site with no saved settings is "published, template 1, as today", so nothing live changes until a host picks.
import { cleanHeroFit, type HeroFit } from "./pictureFit.js";

export type SiteTemplate = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const SITE_TEMPLATES: { id: SiteTemplate; name: string; blurb: string }[] = [
  { id: 1, name: "Classic", blurb: "The site as it is today: the latest episode, every episode, clips, the host, and Be a guest." },
  { id: 2, name: "Warm", blurb: "Cream paper, serif headlines and one bold accent, with a big Play latest episode button (Andrew's The Next Watch)." },
  { id: 3, name: "Bold", blurb: "Dark and high contrast: heavy headlines, your cover art large, episodes as a numbered list." },
  { id: 4, name: "Plain", blurb: "Words first: one clean column with the latest episode and a ruled list. Fast and quiet." },
  { id: 5, name: "Night", blurb: "Dark, with your name, Play latest and listen links in a side panel beside the episodes." },
  { id: 6, name: "Magazine", blurb: "Editorial: a masthead, one lead story, a row of cards, then the earlier episodes in two columns." },
  { id: 7, name: "Screen", blurb: "Video first, for shows on YouTube: a wide stage, an Up next column and a grid of wide thumbnails." },
  { id: 8, name: "Spotlight", blurb: "A full-screen photo of you with your headline over it, then the episodes. Best for a show built around a person." },
];
/** Is `n` one of the looks above? (The server and cleanSite use it, so adding a look is one line in SITE_TEMPLATES.) */
export const isSiteTemplate = (n: unknown): n is SiteTemplate => typeof n === "number" && SITE_TEMPLATES.some((t) => t.id === n);

export interface ListenLink {
  /** Stable within one site (the editor makes it; the server keeps it). */
  id: string;
  /** What the button says: "Apple Podcasts", "Spotify", "Our newsletter". */
  label: string;
  /** https only. The brand mark is picked from the address (apple, spotify, youtube, amazon, iheart, pocketcasts, rss…). */
  url: string;
}

export interface SiteSections {
  /** The latest episodes list. */
  latest: boolean;
  /** "Be a guest" (the form that lands in SmartLink Messages). */
  guests: boolean;
  /** An email signup box. */
  newsletter: boolean;
  /** The sponsors / media kit block (links to /<handle>/brands). */
  sponsors: boolean;
}

/** Everything a host sets. Stored twice: the draft and the published copy. */
export interface SiteConfig {
  v: 1;
  template: SiteTemplate;
  /** The name shown at the top. Starts as the show's title. */
  showName: string;
  /** The big line over the hero picture ("Good stories don't end at discharge."). Optional: blank shows the show name. */
  headline: string;
  /** Plain text, blank lines between paragraphs. Starts as the show's description. */
  about: string;
  /** The four brand colors, "#rrggbb", in the editor's order. Templates use them by role; the first drives the accent. */
  colors: { accent: string; ink: string; sand: string; paper: string };
  /** The logo; "" shows the show's cover art. */
  logoUrl: string;
  /** The hero picture; "" uses the SmartLink's cover photo, then the show's cover art. */
  heroUrl: string;
  /** How the host placed the hero picture; null = our automatic rule (shared/pictureFit.ts). Without a heroUrl it says which picture it's for (src). */
  heroFit: HeroFit | null;
  listen: ListenLink[];
  sections: SiteSections;
  /** "Powered by Military Voices". Turning it off is paid (Scale and Pro): the server refuses it on Growth with 402. */
  poweredBy: boolean;
}

export const SITE_LIMITS = { showName: 80, headline: 90, about: 1500, listen: 12, label: 40, url: 500 } as const;
const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : fallback);
const text = (v: unknown, n: number, fallback: string) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").slice(0, n) : fallback);
const flag = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

export const DEFAULT_SITE: SiteConfig = {
  v: 1, template: 1, showName: "", headline: "", about: "", colors: { accent: "#053877", ink: "#0b1a33", sand: "#e8dcc4", paper: "#faf7f2" }, logoUrl: "", heroUrl: "", heroFit: null, listen: [],
  sections: { latest: true, guests: true, newsletter: false, sponsors: false }, poweredBy: true,
};

/**
 * Listen links pasted from an email arrive wrapped in a click tracker (awstrack.me, a Google or Facebook redirect, a
 * mail-scanner rewrite). Unwrap the ones that carry the real address; a tracker we cannot unwrap is dropped (""), never
 * shown to listeners. Anything else that is https passes through unchanged. Pure.
 */
export function cleanListenUrl(raw: string): string {
  let u = String(raw || "").trim();
  const OPAQUE = /^https:\/\/([^/]+\.)?(awstrack\.me|sendgrid\.net|list-manage\.com|mandrillapp\.com|urldefense\.com|safelinks\.protection\.outlook\.com)(\/|$)/i;
  for (let i = 0; i < 3; i++) {
    let next = "";
    try {
      const x = new URL(u);
      const h = x.hostname.toLowerCase();
      const host = (d: string) => h === d || h.endsWith("." + d);
      if (host("awstrack.me")) {
        // https://<id>.awstrack.me/L0/<address, percent-encoded or plain>/1/<message>/<signature>
        const at = (x.pathname + x.search).indexOf("/L0/");
        if (at >= 0) {
          const rest = (x.pathname + x.search).slice(at + 4);
          const first = rest.split("/")[0];
          next = /%2f/i.test(first) ? decodeURIComponent(first) : rest.replace(/\/\d+\/[^/]+\/[^/]+\/?$/, "");
        }
      } else if (host("google.com") && x.pathname === "/url") next = x.searchParams.get("q") || x.searchParams.get("url") || "";
      else if (host("facebook.com") && x.pathname === "/l.php") next = x.searchParams.get("u") || "";
      else if (host("safelinks.protection.outlook.com")) next = x.searchParams.get("url") || "";
      else if (host("urldefense.com")) { const m = /\/v3\/__(.+?)__;/.exec(x.pathname + x.search); if (m) next = m[1]; }
    } catch { return ""; }
    if (!next) break;
    u = next.trim();
  }
  if (!/^https:\/\/[^\s/]+\.[^\s/]+/i.test(u) || OPAQUE.test(u)) return "";
  return u;
}

/**
 * A patch of a config, cleaned and laid over `base`: unknown fields are dropped, text is cut to its limit, colors must be
 * #rrggbb, links must be https, and at most SITE_LIMITS.listen of them. Only the fields sent change. Pure: the editor uses
 * it for its own limits and the server for the truth. `poweredBy` is NOT decided here (the server checks the plan).
 */
export function cleanSite(patch: unknown, base: SiteConfig): SiteConfig {
  const p = (patch && typeof patch === "object" ? patch : {}) as Record<string, unknown>;
  const t = Number(p.template);
  const secIn = (p.sections && typeof p.sections === "object" ? p.sections : {}) as Record<string, unknown>;
  const colIn = (p.colors && typeof p.colors === "object" ? p.colors : {}) as Record<string, unknown>;
  // Only ever compared with the picture the page draws, never drawn: a feed's cover can be a long address, or a plain http one.
  const address = (v: unknown) => (typeof v === "string" && v.length <= 2000 && /^(https?:\/\/|\/)/.test(v) ? v : "");
  const image = (v: unknown) => (typeof v === "string" && /^(https:\/\/|\/)/.test(v.trim()) ? v.trim().slice(0, 500) : "");
  // A placement belongs to one picture: a new picture without one starts on the automatic rule.
  const heroUrl = "heroUrl" in p ? image(p.heroUrl) : base.heroUrl;
  const sent = "heroFit" in p ? p.heroFit : heroUrl === base.heroUrl ? base.heroFit ?? null : null, fit = cleanHeroFit(sent);
  const src = !heroUrl && fit ? address((sent as { src?: unknown }).src) : "";
  const heroFit = !fit || (!heroUrl && !src) ? null : src ? { ...fit, src } : fit;
  let listen = base.listen;
  if (Array.isArray(p.listen)) {
    const seen = new Set<string>();
    listen = [];
    for (const raw of p.listen.slice(0, SITE_LIMITS.listen)) {
      const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const url = text(cleanListenUrl(typeof l.url === "string" ? l.url : ""), SITE_LIMITS.url, "").trim();
      const label = text(l.label, SITE_LIMITS.label, "").trim();
      if (!url || !label) continue;
      let id = text(l.id, 24, "").replace(/[^a-z0-9_-]/gi, "");
      if (!id || seen.has(id)) id = `l${listen.length + 1}${Math.random().toString(36).slice(2, 6)}`;
      seen.add(id);
      listen.push({ id, label, url });
    }
  }
  return {
    v: 1,
    template: isSiteTemplate(t) ? t : base.template,
    showName: "showName" in p ? text(p.showName, SITE_LIMITS.showName, base.showName).trim() : base.showName,
    about: "about" in p ? text(p.about, SITE_LIMITS.about, base.about).trim() : base.about,
    headline: "headline" in p ? text(p.headline, SITE_LIMITS.headline, base.headline).replace(/\n+/g, " ").trim() : base.headline,
    colors: { accent: hex(colIn.accent, base.colors.accent), ink: hex(colIn.ink, base.colors.ink), sand: hex(colIn.sand, base.colors.sand), paper: hex(colIn.paper, base.colors.paper) },
    logoUrl: "logoUrl" in p ? image(p.logoUrl) : base.logoUrl,
    heroUrl,
    heroFit,
    listen,
    sections: { latest: flag(secIn.latest, base.sections.latest), guests: flag(secIn.guests, base.sections.guests), newsletter: flag(secIn.newsletter, base.sections.newsletter), sponsors: flag(secIn.sponsors, base.sections.sponsors) },
    poweredBy: flag(p.poweredBy, base.poweredBy),
  };
}

// ── API shapes ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** GET /api/host/site/editor. 404 when the editor isn't open to this account (site-editor:mode), so the screen is hidden. */
export interface SiteEditorState {
  /** Where the site lives: militaryvoices.io/<handle>/show. Read only in the editor (a host-level address comes later). */
  handle: string;
  url: string;
  /** The existing switch (site-off): is the site up at all? Turning it off is what "unpublish" means. */
  on: boolean;
  /** They have pressed Publish site at least once (false: visitors still see the Classic site as it was). */
  everPublished: boolean;
  publishedAt: string;
  /** What visitors see now. Null until the first Publish (they see Classic, exactly as before). */
  published: SiteConfig | null;
  /** What the editor edits. Filled in from the show the first time it is read (nothing is written until they change it). */
  draft: SiteConfig;
  /** The draft differs from the published copy. */
  dirty: boolean;
  /** True while the draft is the computed pre-fill and has never been saved. */
  prefilled: boolean;
  templates: typeof SITE_TEMPLATES;
  /** Private preview of the draft on the real site: this address only (its key is made from a server secret), noindex, never public. */
  previewUrl: string;
  /** previewUrl ending in `&template=`: append a template id (1 to 8) for the template picker's thumbnails (the draft with only the template swapped, nothing saved). */
  previewUrlFor: string;
  /** The picture the site uses while heroUrl is blank (their SmartLink cover photo, else the show's cover art). */
  fallbackHeroUrl: string;
  plan: { key: string; canRemovePoweredBy: boolean; canCustomDomain: boolean; upgradeLine: string };
  /** The show behind the site: what pre-fill used, and a "reset to my show" source. */
  show: { title: string; description: string; artworkUrl: string } | null;
  /** The Directory's links (Apple, Spotify, the feed…), for "add from my Directory". */
  directoryLinks: ListenLink[];
  /** "Write it for me" left today. */
  writesLeft: number;
}

/** PUT /api/host/site/draft  body: Partial<SiteConfig> (fields sent change, others stay). → { draft, dirty }. Saves as they go. */
export interface SiteDraftSaved { draft: SiteConfig; dirty: boolean; prefilled: false }
/** POST /api/host/site/publish → { publishedAt, url, published }. Copies the draft over. */
/** POST /api/host/site/revert → { draft, dirty: false }. Throws away unpublished changes (the draft becomes the published copy). */
/** POST /api/host/site/write-about → { text }. 429 { message } over the daily limit. Plain text, never saved until they accept it. */
/** Errors are { message } in plain words. A paid-only field refused on Growth is 402 { message, upgrade: true }. */

/** What the public site is drawn from: GET /api/public/site/:handle  (adds `site` to the existing SitePublic). */
export interface SiteLook extends SiteConfig {
  /** True on a private preview of the draft (the page shows a "Preview" bar and sends noindex). */
  preview: boolean;
  /** On a preview of a saved version (?version=<id>): the line for the Preview bar. "" otherwise (the bar says it's the draft). */
  previewNote?: string;
  /** The Classic site, nothing saved: draw it exactly as today. */
  legacy: boolean;
  /** Where the signup box posts: /api/public/site/:handle/subscribe (only when sections.newsletter is on). */
  subscribeUrl: string;
}
