// Does a link we email really open a page? (PM, 18 Dec, approved by Andrew: "Yes, build both".)
//
// Twice a customer got a dead link that worked on a laptop and broke on Vercel: Frank's /dash links (23 Nov) and Riccoh's
// "Open the Studio" (/<handle>/meet, 29 Nov to 17 Dec). On Vercel a path with no rewrite to the server falls to the app's
// catch-all, which answers 200 with index.html, and the app then shows its own 404 page. So a status code can't tell.
//
// This works the way Vercel and the app do: the path goes through vercel.json's redirects and rewrites, in order, and
//   - lands on the server: the server must have a route for it (opened, with redirects followed, only where opening
//     changes nothing), or
//   - lands on the app: one of the app's routes must match it, and the handle, join link or booking it names must exist.
// Never counted or used up: sign-in, unsubscribe and pay links are skipped; /go/ links are looked up, never opened;
// episode audio is opened with ?preview=1; join and booking tokens are looked up, never opened.
//
// No database or app imports here, so the boot check can run it against a build: the server hands in its lookups.
import { CLIENT_ROUTES, VERCEL_REDIRECTS, VERCEL_REWRITES, type ClientRoute, type VercelRule } from "../shared/linkRoutes.gen.js";

export const SITE = "https://www.militaryvoices.io";
const OUR_HOST = /^(?:www\.)?(?:militaryvoices\.(?:io|ai)|militaryvoice\.ai)$/i;
/** A person's browser: none of vercel.json's bot-only rewrites match it. */
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) MilitaryVoices link check";

export type Routes = { client: ClientRoute[]; redirects: VercelRule[]; rewrites: VercelRule[] };
export const LIVE_ROUTES: Routes = { client: CLIENT_ROUTES, redirects: VERCEL_REDIRECTS, rewrites: VERCEL_REWRITES };

/** Read-only answers from the server. Any left out is taken as fine. */
export type Lookups = {
  handle?: (handle: string) => Promise<boolean>;
  joinToken?: (token: string) => Promise<boolean>;
  bookingToken?: (token: string) => Promise<boolean>;
  sponsorUrl?: (id: number) => Promise<string | null>;
  eventSlug?: (id: number) => Promise<string | null>;
  /** Does the server have a GET route for this path? (Matched against the router; the route itself never runs.) */
  apiRoute?: (path: string) => boolean;
  /** Does the built site have this file? (The boot check; live, the file is asked for.) */
  staticFile?: (path: string) => boolean;
};
export type CheckOpts = {
  routes?: Routes;
  lookups?: Lookups;
  /** Open server links that are safe to open (live). Off in the boot check. */
  open?: boolean;
  base?: string;
  /** Per request. */
  timeoutMs?: number;
  /** Keep answers for a few minutes (live mail). */
  cache?: boolean;
};
export type LinkResult = { url: string; ok: boolean; why: string; skipped?: boolean; unsure?: boolean };

// ---- vercel.json, the way Vercel reads it -------------------------------------------------------------------------

const compiled = new Map<string, RegExp>();
/** A vercel.json source (path-to-regexp style: /:name, (regex) groups) as a RegExp with named groups. */
export function sourceRegExp(src: string): RegExp {
  const hit = compiled.get(src);
  if (hit) return hit;
  let out = "";
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === "(") {
      let depth = 0, j = i;
      for (; j < src.length; j++) {
        if (src[j] === "\\") { j++; continue; }
        if (src[j] === "(") depth++;
        else if (src[j] === ")" && --depth === 0) break;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const p = c === ":" ? /^:([A-Za-z_]\w*)/.exec(src.slice(i)) : null;
    if (p) { out += `(?<${p[1]}>[^/]+?)`; i += p[0].length; continue; }
    out += c.replace(/[.*+?^${}|[\]\\/]/g, "\\$&");
    i++;
  }
  const re = new RegExp(`^${out}$`);
  compiled.set(src, re);
  return re;
}

function fill(dest: string, m: RegExpExecArray): string {
  return dest
    .replace(/\$(\d+)/g, (_, n) => m[Number(n)] ?? "")
    .replace(/:([A-Za-z_]\w*)/g, (all, name) => (m.groups && name in m.groups ? m.groups[name] ?? "" : all));
}

function hasOk(r: VercelRule, host: string): boolean {
  for (const h of r.has ?? []) {
    // A person following an email link: the host is the link's, and no bot user-agent. Cookies are left out: the
    // signed-in redirects on the old domain go to the same path on the new one, as the plain redirect does.
    if (h.type === "host") { if (!new RegExp(`^${h.value}$`, "i").test(host)) return false; continue; }
    return false;
  }
  return true;
}

export type Hop = { kind: "redirect"; to: string } | { kind: "server"; path: string } | { kind: "file"; path: string } | { kind: "app" } | { kind: "none" };
/** Where Vercel sends a path: a redirect, the server, a file, the app, or nowhere (its own 404). */
export function vercelHop(path: string, host: string, routes: Routes = LIVE_ROUTES): Hop {
  for (const r of routes.redirects) {
    if (!hasOk(r, host)) continue;
    const m = sourceRegExp(r.source).exec(path);
    if (m) return { kind: "redirect", to: fill(r.destination, m) };
  }
  for (const r of routes.rewrites) {
    if (!hasOk(r, host)) continue;
    const m = sourceRegExp(r.source).exec(path);
    if (!m) continue;
    const dest = fill(r.destination, m).split("?")[0];
    if (dest === "/api" || dest.startsWith("/api/")) return { kind: "server", path };
    if (dest === "/index.html") return { kind: "app" };
    return { kind: "file", path: dest };
  }
  return { kind: "none" };
}

// ---- the app's routes, the way wouter reads them ------------------------------------------------------------------

const clientCompiled = new Map<string, RegExp>();
function clientRegExp(r: ClientRoute): RegExp {
  const k = `${r.path}|${r.nest}`;
  const hit = clientCompiled.get(k);
  if (hit) return hit;
  let body = "";
  for (const seg of r.path.split("/").slice(1)) {
    if (seg === "*") { body += "(?:/(.*))?"; continue; }
    if (seg.startsWith(":")) {
      const opt = seg.endsWith("?");
      const name = seg.slice(1, opt ? -1 : undefined);
      body += opt ? `(?:/(?<${name}>[^/]+?))?` : `/(?<${name}>[^/]+?)`;
      continue;
    }
    body += seg ? `/${seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` : "";
  }
  const re = new RegExp(`^${body}${r.nest ? "(?=$|/)" : "/?$"}`, "i");
  clientCompiled.set(k, re);
  return re;
}

/** The app's first route that matches, in App.tsx's order, or null: the app shows its 404 page. */
export function clientMatch(path: string, routes: Routes = LIVE_ROUTES): { route: string; params: Record<string, string> } | null {
  for (const r of routes.client) {
    const m = clientRegExp(r).exec(path || "/");
    if (m) return { route: r.path, params: { ...(m.groups ?? {}) } };
  }
  return null;
}

// ---- one link ----------------------------------------------------------------------------------------------------

/** Never opened: they sign someone in, unsubscribe them, or take a payment. */
const NEVER_OPEN = /^\/(?:api\/(?:[^?]*\/)?(?:unsubscribe|login|log-in|sign-?in|signin|code|verify|magic|auth|pay|oauth|opt-?out|confirm)\b|api\/pay\/|share-login\/|admin-logins|oauth\/|connect\b|unsubscribe\b|mcp\b)/i;
/** Server pages that change nothing when opened (audio with ?preview=1), so they're opened and their redirect followed. */
const SAFE_TO_OPEN = /^\/(?:[^/]+\/meet|e\/[^/]+|preview\/\d+|s\/\d+|feed\/[^/]+|og\/.+|api\/booking\/[^/]+\/invite\.ics|sitemap(?:-shows)?\.xml|robots\.txt)$/i;
const hasExt = (p: string) => /\/[^/]*\.[a-z0-9]{1,8}$/i.test(p);

const cache = new Map<string, { r: LinkResult; at: number }>();
const OK_FOR = 5 * 60_000, DEAD_FOR = 60_000;

export async function checkLink(url: string, opts: CheckOpts = {}): Promise<LinkResult> {
  if (opts.cache) {
    const hit = cache.get(url);
    if (hit && Date.now() - hit.at < (hit.r.ok ? OK_FOR : DEAD_FOR)) return hit.r;
  }
  const r = await follow(url, opts, 0);
  const out = { ...r, url };
  if (opts.cache) cache.set(url, { r: out, at: Date.now() });
  return out;
}

async function follow(url: string, opts: CheckOpts, hops: number): Promise<LinkResult> {
  const ok = (why: string, skipped = false): LinkResult => ({ url, ok: true, why, ...(skipped ? { skipped } : {}) });
  const dead = (why: string): LinkResult => ({ url, ok: false, why });
  if (hops > 4) return dead("Too many redirects.");
  let u: URL;
  try { u = new URL(url, opts.base ?? SITE); } catch { return dead("Not a web address."); }
  if (!/^https?:$/.test(u.protocol) || !OUR_HOST.test(u.hostname)) return ok("Not our site.", true);
  const routes = opts.routes ?? LIVE_ROUTES;
  const L = opts.lookups ?? {};
  const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "/";
  if (NEVER_OPEN.test(path)) return ok("Not opened: a sign-in, unsubscribe, pay or connect link.", true);
  const hop = vercelHop(path, u.hostname, routes);
  const next = (to: string) => follow(new URL(to, u).toString(), opts, hops + 1);

  if (hop.kind === "redirect") return next(hop.to);
  if (hop.kind === "none") return dead(`Vercel has no route for ${path}: a 404.`);
  if (hop.kind === "file") return L.staticFile && !L.staticFile(hop.path) ? dead(`The site has no file ${hop.path}.`) : ok(`File ${hop.path}.`);

  if (hop.kind === "app") {
    // A file (an icon, a PDF) is served before the app's catch-all, if it's there.
    if (hasExt(path)) return fileCheck(path, u, opts);
    const m = clientMatch(path, routes);
    if (!m) return dead(`The app has no page for ${path}, so it shows its 404 page.`);
    const p = m.params;
    if (p.handle && L.handle && !(await L.handle(decodeURIComponent(p.handle)))) return dead(`No one has the handle "${p.handle}", so ${m.route} shows its 404 page.`);
    if (m.route === "/my-studio/join/:token" && L.joinToken && !(await L.joinToken(p.token))) return dead("That Studio join link doesn't exist (any more).");
    if (m.route === "/:handle/book/b/:token" && L.bookingToken && !(await L.bookingToken(p.token))) return dead("That booking doesn't exist.");
    return ok(`App page ${m.route}.`);
  }

  // The server.
  if (path.startsWith("/go/")) {
    // Counted links: looked up, never opened, so no click is counted.
    const sp = /^\/go\/sponsor\/(\d+)$/.exec(path);
    if (sp) {
      if (!L.sponsorUrl) return ok("Sponsor link (counted, not opened).", true);
      return (await L.sponsorUrl(Number(sp[1]))) ? ok("Sponsor link: the sponsor is there.") : dead(`No sponsor ${sp[1]}: the link lands on /sponsors, a 404.`);
    }
    const ev = /^\/go\/event\/(\d+)$/.exec(path);
    if (ev) {
      if (!L.eventSlug) return ok("Event link (counted, not opened).", true);
      const slug = await L.eventSlug(Number(ev[1]));
      return slug ? next(`/event/${slug}`) : dead(`No visible event ${ev[1]}: the link lands on /events.`);
    }
    if (/^\/go\/bf(?:\/[^/]+)?$/.test(path)) return next("/pricing");
    if (path === "/go/m") { const to = u.searchParams.get("u"); return to ? next(to) : dead("The QR link has no address."); }
  }
  if (path.startsWith("/m/")) return ok("Magazine share link (counted, not opened).", true);
  if (L.apiRoute && !L.apiRoute(path)) return dead(`The server has no page for ${path}.`);
  if (!opts.open || !SAFE_TO_OPEN.test(path)) return ok(L.apiRoute ? "Server route." : "Server link (not opened).", !L.apiRoute);

  const q = new URL(u.toString());
  if (path.startsWith("/e/")) q.searchParams.set("preview", "1"); // never a counted download
  const res = await fetch(`${SITE}${q.pathname}${q.search}`, { method: "GET", redirect: "manual", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(opts.timeoutMs ?? 4000) });
  res.body?.cancel().catch(() => {});
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    return loc ? next(loc) : dead(`${path} redirects nowhere.`);
  }
  if (res.ok) return ok(`Server page (${res.status}).`);
  return dead(`${path} answered ${res.status}.`);
}

/** A file path the app's catch-all would answer: real only if it isn't the app's own page. */
async function fileCheck(path: string, u: URL, opts: CheckOpts): Promise<LinkResult> {
  const L = opts.lookups ?? {};
  if (L.staticFile) return L.staticFile(path) ? { url: u.toString(), ok: true, why: `File ${path}.` } : { url: u.toString(), ok: false, why: `The site has no file ${path}.` };
  if (!opts.open) return { url: u.toString(), ok: true, why: "File (not opened).", skipped: true };
  const res = await fetch(`${SITE}${path}`, { method: "HEAD", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(opts.timeoutMs ?? 4000) });
  const html = /text\/html/i.test(res.headers.get("content-type") ?? "");
  return res.ok && (!html || /\.html?$/i.test(path)) ? { url: u.toString(), ok: true, why: `File ${path}.` } : { url: u.toString(), ok: false, why: `The site has no file ${path} (it answers with the app's page).` };
}

// ---- an email's links --------------------------------------------------------------------------------------------

/** Every link to our site in an email, once each (links, not pictures). */
export function linksIn(html: string, text: string): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    const v = raw.replace(/&amp;/g, "&").replace(/[.,;:!?)\]'"]+$/, "");
    try { const u = new URL(v); if (/^https?:$/.test(u.protocol) && OUR_HOST.test(u.hostname)) found.add(u.toString()); } catch { /* not a link */ }
  };
  Array.from((html || "").matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)).forEach((m) => add(m[1]));
  Array.from((text || "").matchAll(/https?:\/\/[^\s<>"'()]+/g)).forEach((m) => add(m[0]));
  return Array.from(found);
}

/** All of them at once, in at most `deadlineMs`. Throws if the check itself can't finish: the caller sends anyway. */
export async function checkLinks(urls: string[], opts: CheckOpts = {}, deadlineMs = 5000): Promise<LinkResult[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`the link check took over ${deadlineMs / 1000} s`)), deadlineMs); });
  try {
    // One link that can't be checked (a timeout, our site slow) is "unsure", never dead: the email goes.
    const one = (url: string) => checkLink(url, opts).catch((err): LinkResult => ({ url, ok: true, unsure: true, why: `Couldn't check it: ${(err as Error).message}` }));
    return await Promise.race([Promise.all(urls.map(one)), late]);
  } finally {
    clearTimeout(timer);
  }
}

// ---- the server's own routes -------------------------------------------------------------------------------------

type Matcher = (p: string) => false | { path: string };
type Layer = { route?: { methods?: Record<string, boolean> }; matchers?: Matcher[]; slash?: boolean; handle?: { stack?: Layer[] } };
/** Is there a GET route for this path in the Express app? Matched with the router's own matchers, which keep no state
 *  (layer.match() writes to the layer, which a request in flight reads), and no route runs. */
export function expressHasGet(app: unknown, path: string): boolean {
  const a = app as { router?: { stack?: Layer[] }; _router?: { stack?: Layer[] } };
  const walk = (stack: Layer[] | undefined, p: string): boolean => {
    for (const layer of stack ?? []) {
      let hit: false | { path: string } = false;
      if (layer.slash) hit = { path: "" };
      else for (const m of layer.matchers ?? []) { hit = m(p); if (hit) break; }
      if (!hit) continue;
      if (layer.route) { if (layer.route.methods?.get || layer.route.methods?._all) return true; continue; }
      const sub = layer.handle?.stack;
      if (sub && walk(sub, p.slice(hit.path.length) || "/")) return true;
    }
    return false;
  };
  return walk((a.router ?? a._router)?.stack, path);
}
