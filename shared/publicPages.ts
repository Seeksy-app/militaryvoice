// The public pages' words in the HTML itself, for agents and search engines that don't run scripts (PM for Andrew,
// 18 Dec: Agent Readiness push 2). middleware.ts puts this inside <div id="root">. With scripts on, React replaces it
// as it starts, and until then it's hidden (client/index.html: .js #mv-static), so people see the page as before.
// The site's own pages come from shared/publicPages.gen.ts (scripts/build-public-pages.mjs renders them from the build);
// SmartLinks and show sites from the same public JSON their pages read, so only what a signed-out visitor sees.
import { STATIC_PAGES, STATIC_NAV, STATIC_FOOTER, STATIC_FOOTER_TEXT, type StaticBlock } from "./publicPages.gen.js";
import { CLIENT_ROUTES } from "./linkRoutes.gen.js";
import { handleOk, DEFAULT_PODCAST } from "./bio.js";

const esc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Only web addresses and our own paths become links. */
const safeHref = (u: string) => (/^https?:\/\/[^\s"<>]+$/i.test(u) || /^\/(?!\/)[^\s"<>]*$/.test(u) || /^mailto:[^\s"<>]+$/i.test(u) ? u : "");
const oneLine = (s: string, n = 300) => String(s ?? "").replace(/\*\*|__|\*/g, "").replace(/\s+/g, " ").trim().slice(0, n);
const plain = (s: string) => String(s ?? "").replace(/\*\*|__|\*/g, "").trim();

export type PageMeta = { title: string; description: string; body: string };

// A step's number or letter is a badge on the page ("1", "a"); in plain text it gets its period (UI/UX, 18 Dec).
const stepped = (t: string) => t.replace(/^([1-9]|[a-h]) (?=[A-Z])/, "$1. ");

function blocksHtml(blocks: StaticBlock[], steps: boolean): string {
  const out: string[] = [];
  let list = false;
  for (const [tag, raw, href] of blocks) {
    const text = steps ? stepped(raw) : raw;
    if (tag === "li" && !list) { out.push("<ul>"); list = true; }
    if (tag !== "li" && list) { out.push("</ul>"); list = false; }
    const h = href ? safeHref(href) : "";
    const inner = h ? `<a href="${esc(h)}">${esc(text)}</a>` : esc(text);
    if (/^h[1-4]$/.test(tag)) out.push(`<${tag}>${inner}</${tag}>`);
    else if (tag === "li") out.push(`<li>${inner}</li>`);
    else out.push(`<p>${inner}</p>`);
  }
  if (list) out.push("</ul>");
  return out.join("\n");
}

const navHtml = () => `<header><nav aria-label="Primary"><ul><li><a href="/">MilitaryVoices.io</a></li>${STATIC_NAV.map(([t, h]) => `<li><a href="${esc(h)}">${esc(t)}</a></li>`).join("")}</ul></nav></header>`;
const footerHtml = () => `<footer><nav aria-label="Footer"><ul>${STATIC_FOOTER.map(([t, h]) => `<li><a href="${esc(h)}">${esc(t)}</a></li>`).join("")}</ul></nav>${STATIC_FOOTER_TEXT.map((t) => `<p>${esc(t)}</p>`).join("")}</footer>`;
/** The block that goes inside #root: one H1, real links, the site's nav and footer. */
const wrap = (main: string) => `<div id="mv-static" lang="en">${navHtml()}<main>\n${main}\n</main>${footerHtml()}</div>`;

/** The same page under another address (/platform is /, /policy is /privacy). */
const SAME: Record<string, string> = { "/platform": "/", "/policy": "/privacy" };

/** A site page's words, or null when it isn't one of the public pages. */
export function staticPage(pathname: string): PageMeta | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const page = STATIC_PAGES[SAME[p] ?? p];
  if (!page) return null;
  const legal = ["/privacy", "/terms"].includes(SAME[p] ?? p);
  return { title: page.title, description: page.description, body: wrap(blocksHtml(page.blocks, !legal)) };
}

// Top-level addresses the app itself uses (App.tsx, via linkRoutes.gen.ts): never looked up as a SmartLink.
const APP_TOP = new Set(CLIENT_ROUTES.map((r) => r.path.split("/")[1]).filter((s) => s && !s.startsWith(":")));
/** The SmartLink handle a path is for (/<handle> or /<handle>/show), or null. File names and app pages never are. */
export function smartLinkPath(pathname: string): { handle: string; show: boolean } | null {
  const m = /^\/([^/]+)(\/show)?\/?$/.exec(pathname);
  if (!m) return null;
  const h = m[1].toLowerCase();
  if (h.includes(".") || APP_TOP.has(h) || !handleOk(h)) return null;
  return { handle: h, show: Boolean(m[2]) };
}

const PLATFORM: Record<string, string> = { instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", x: "X", twitter: "X", facebook: "Facebook", linkedin: "LinkedIn", threads: "Threads", twitch: "Twitch", bluesky: "Bluesky", spotify: "Spotify", apple: "Apple Podcasts", website: "Website", email: "Email", snapchat: "Snapchat", pinterest: "Pinterest", discord: "Discord", patreon: "Patreon", substack: "Substack", rumble: "Rumble", kick: "Kick" };
const platformName = (p: string) => PLATFORM[p.toLowerCase()] ?? (p ? p[0].toUpperCase() + p.slice(1) : "Link");
const linkLi = (label: string, url: string) => { const h = safeHref(url); return h && label.trim() ? `<li><a href="${esc(h)}">${esc(label.trim())}</a></li>` : ""; };
const ul = (items: string[]) => (items.filter(Boolean).length ? `<ul>${items.join("")}</ul>` : "");

/* eslint-disable @typescript-eslint/no-explicit-any -- the public JSON, read defensively */
/** A SmartLink's words, from /api/public/bio/<handle> (what a signed-out visitor sees: visible sections only). */
export function smartLinkPage(b: any): PageMeta {
  const name = oneLine(b.displayName || b.handle, 120);
  const parts: string[] = [`<h1>${esc(name)}</h1>`];
  if (plain(b.bio)) parts.push(`<p>${esc(plain(b.bio))}</p>`);
  const socials = (Array.isArray(b.socials) ? b.socials : []).map((s: any) => linkLi(platformName(String(s.platform ?? "")), String(s.url ?? "")));
  if (socials.some(Boolean)) parts.push(ul(socials));
  const look = { ...DEFAULT_PODCAST, ...(b.theme?.podcast ?? {}) };
  for (const s of Array.isArray(b.sections) ? b.sections : []) {
    if (!s || s.visible === false) continue;
    const title = oneLine(s.title ?? "", 160);
    if (s.type === "links") {
      if (title) parts.push(`<h2>${esc(title)}</h2>`);
      parts.push(ul((Array.isArray(s.links) ? s.links : []).map((l: any) => linkLi(String(l.label ?? ""), String(l.url ?? "")))));
    } else if (s.type === "text") {
      if (title) parts.push(`<h2>${esc(title)}</h2>`);
      if (plain(s.body)) parts.push(`<p>${esc(plain(s.body))}</p>`);
    } else if (s.type === "podcast" && b.podcast && look.on !== false) {
      const p = b.podcast;
      const heading = oneLine(look.heading || title || p.title || "Podcast", 160);
      parts.push(`<h2>${esc(heading)}</h2>`);
      if (p.title && oneLine(p.title, 160) !== heading) parts.push(`<p>${esc(oneLine(p.title, 160))}</p>`);
      const eps = (Array.isArray(p.episodes) ? p.episodes : []).slice(0, Math.max(1, Number(look.count) || 5));
      parts.push(ul(eps.map((e: any) => `<li>${esc(oneLine(e.title ?? "", 200))}${e.publishedAt ? ` <time datetime="${esc(String(e.publishedAt).slice(0, 10))}">${esc(String(e.publishedAt).slice(0, 10))}</time>` : ""}</li>`)));
      parts.push(ul([
        look.apple ? linkLi("Apple Podcasts", String(p.appleUrl ?? "")) : "",
        look.spotify ? linkLi("Spotify", String(p.spotifyUrl ?? "")) : "",
        b.siteUrl ? linkLi("All episodes", String(b.siteUrl)) : look.all ? linkLi("All episodes", String(p.pageUrl ?? "")) : "",
      ]));
    } else if (s.type === "promo" || s.type === "meeting" || s.type === "signup") {
      if (title) parts.push(`<h2>${esc(title)}</h2>`);
      if (plain(s.note)) parts.push(`<p>${esc(plain(s.note))}</p>`);
    } else if (s.type === "video" && title) {
      parts.push(`<h2>${esc(title)}</h2>`);
    }
  }
  const description = oneLine(b.bio || (b.podcast ? `Listen to ${b.podcast.title}: the latest episodes, and ask the show a question.` : `${name} on MilitaryVoices.io.`), 280);
  return { title: `${name} · MilitaryVoices.io`, description, body: wrap(parts.filter(Boolean).join("\n")) };
}

/** A podcast website's words, from /api/public/site/<handle>: the show, its episodes, the host. */
export function showSitePage(d: any): PageMeta {
  const show = d.show ?? null;
  const name = oneLine(d.name || d.handle, 120);
  const title = oneLine(show?.title || name, 160);
  const parts: string[] = [`<h1>${esc(title)}</h1>`];
  const host = oneLine(d.name || show?.author || "", 120);
  if (host) parts.push(`<p>Hosted by ${esc(host)}</p>`);
  if (plain(show?.description)) parts.push(`<p>${esc(plain(show.description))}</p>`);
  parts.push(ul([linkLi("Apple Podcasts", String(show?.appleUrl ?? "")), linkLi("Spotify", String(show?.spotifyUrl ?? ""))]));
  const eps = (Array.isArray(d.episodes) ? d.episodes : []).slice(0, 100);
  if (eps.length) {
    parts.push("<h2>Episodes</h2>");
    parts.push(ul(eps.map((e: any) => {
      const t = esc(oneLine(e.title ?? "", 200));
      const href = e.slug ? `/${encodeURIComponent(d.handle)}/show/${encodeURIComponent(String(e.slug))}` : "";
      const date = e.publishedAt ? ` <time datetime="${esc(String(e.publishedAt).slice(0, 10))}">${esc(String(e.publishedAt).slice(0, 10))}</time>` : "";
      const sum = e.summary ? `<br>${esc(oneLine(e.summary, 300))}` : "";
      return `<li>${href ? `<a href="${esc(href)}">${t}</a>` : t}${date}${sum}</li>`;
    })));
  }
  if (name || plain(d.bio)) {
    parts.push("<h2>About the host</h2>");
    if (name) parts.push(`<h3>${esc(name)}</h3>`);
    if (plain(d.bio)) parts.push(`<p>${esc(plain(d.bio))}</p>`);
  }
  const description = oneLine(show?.description || d.bio || `Listen to ${title}: every episode, with transcripts and clips.`, 280);
  return { title: `${title} · MilitaryVoices.io`, description, body: wrap(parts.filter(Boolean).join("\n")) };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** The page's title and description in the head (share tags included), and its words inside #root. */
export function withPage(html: string, page: PageMeta, opts: { meta: boolean }): string {
  let h = html.replace(/<div id="root"><\/div>/, `<div id="root">${page.body}</div>`);
  if (!opts.meta) return h;
  const t = esc(page.title), d = esc(page.description);
  h = h.replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
    .replace(/(<meta\s+(?:property="og:title"|name="twitter:title")\s+content=")[^"]*(")/g, `$1${t}$2`);
  if (page.description) h = h.replace(/(<meta\s+(?:name="description"|property="og:description"|name="twitter:description")\s+content=")[^"]*(")/g, `$1${d}$2`);
  return h;
}
