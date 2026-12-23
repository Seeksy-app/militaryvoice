// The link guard on every email we send (PM, 18 Dec, approved by Andrew: "Yes, build both").
//
// Before an email goes, every link in it to our site is checked (linkCheck.ts). A dead one holds the email: it's kept
// here and #mv-inbox gets who it was for, the subject, the dead link and a Release link. Release opens a page with a
// "Send it" button (a link preview never sends anything); the link is signed, works once and lasts 7 days. Held email
// is deleted once sent, or after 14 days.
// If the check itself can't finish, the email goes anyway and Slack is told: this never blocks mail by failing.
// A sign-in code email is never held, only reported.
import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import { desc, eq, like, sql } from "drizzle-orm";
import { db, schemaIsReady, storage } from "./storage.js";
import { sendReleasedEmail, setLinkGuard, type RawMail } from "./email.js";
import { slackNote } from "./slack.js";
import { bioPages, bookings, events, hostedEpisodes, personalStudios, siteSettings, watchPages } from "../shared/schema.js";
import { addHealthCheck } from "./health.js";
import { safeSubject } from "../shared/mailbox.js";
import { checkLinks, expressHasGet, linksIn, SITE, type LinkResult, type Lookups, type Routes } from "./linkCheck.js";

const HELD = "mail:held:";
const DAY = 24 * 3600_000;
const RELEASE_FOR = 7 * DAY, KEEP_FOR = 14 * DAY;
/** Sign-in codes and shared logins: never held (a held code is a locked-out person), only reported. */
const NEVER_HELD = /code|login/i;
/** A reminder or an invite for a show at a set time: a held one has to be seen fast (PM, 18 Dec). */
const TIME_CRITICAL_KIND = /^booking|guestinvite|interviewinvite|dxreminder|nudge|reminder|package-guest/i;
const TIME_CRITICAL_SUBJECT = /^(?:In an hour|Tomorrow|Booked|Moved|New booking|Two days to go|Your Radio show is open)\b/i;

const now = () => new Date().toISOString();
const secret = () => process.env.SESSION_SECRET || "dev-only-insecure-secret-change-me";
const sign = (group: string, exp: number) => crypto.createHmac("sha256", secret()).update(`held-mail.${group}.${exp}`).digest("base64url");
const signedOk = (group: string, exp: number, sig: string) => {
  if (!/^[a-f0-9]{12}$/.test(group) || !(exp > Date.now()) || !sig) return false;
  const want = Buffer.from(sign(group, exp)), got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
};
export const releaseUrl = (group: string) => { const exp = Date.now() + RELEASE_FOR; return `${SITE}/api/mail/held/${group}?exp=${exp}&sig=${sign(group, exp)}`; };

/** The server's read-only answers for the checker. Nothing here writes, counts or makes anything. */
export function liveLookups(app: Express): Lookups {
  const one = async <T>(q: Promise<T[]>) => (await q)[0];
  return {
    handle: async (h) => {
      const k = h.trim().toLowerCase();
      if (await one(db.select({ h: bioPages.handle }).from(bioPages).where(eq(bioPages.handle, k)).limit(1))) return true;
      return !!(await one(db.select({ h: watchPages.handle }).from(watchPages).where(eq(watchPages.handle, k)).limit(1)));
    },
    joinToken: async (t) => !!(await one(db.select({ id: personalStudios.id }).from(personalStudios).where(eq(personalStudios.inviteToken, t)).limit(1))),
    bookingToken: async (t) => !!(await one(db.select({ id: bookings.id }).from(bookings).where(eq(bookings.token, t)).limit(1))),
    sponsorUrl: async (id) => { const s = (await storage.listSponsors(false)).find((x) => x.id === id); return s && /^https?:\/\//.test(s.url) ? s.url : null; },
    eventSlug: async (id) => { const e = await one(db.select({ slug: events.slug, visible: events.visible }).from(events).where(eq(events.id, id)).limit(1)); return e?.visible ? e.slug : null; },
    apiRoute: (p) => expressHasGet(app, p),
  };
}

type Held = { mail: RawMail; dead: LinkResult[]; at: string };
const lastNote = new Map<string, number>();
/** One Slack line per key every 10 minutes, so a broadcast with a dead link doesn't post once per person. */
async function noteOnce(key: string, text: string, button?: { label: string; url: string }): Promise<void> {
  if (Date.now() - (lastNote.get(key) ?? 0) < 10 * 60_000) return;
  lastNote.set(key, Date.now());
  await slackNote(text, button).catch(() => {});
}

/** "Monday, December 21, 9:15–10:15 AM ET": the email's own When line, else the subject's time. */
function whenOf(m: RawMail): string {
  const line = /^\s*When:\s*(.+)$/im.exec(m.text || "")?.[1]?.trim();
  if (line) return line.slice(0, 80);
  const i = m.subject.indexOf(", ");
  return i > 0 ? m.subject.slice(i + 2, i + 82) : "";
}

let lastSweep = 0;
async function sweep(): Promise<void> {
  if (Date.now() - lastSweep < 3600_000) return;
  lastSweep = Date.now();
  const rows = await db.select({ key: siteSettings.key, value: siteSettings.value }).from(siteSettings).where(like(siteSettings.key, `${HELD}%`));
  for (const r of rows) {
    let at = 0;
    try { at = Date.parse((JSON.parse(r.value) as Held).at); } catch { at = 0; }
    if (!at || Date.now() - at > KEEP_FOR) await db.delete(siteSettings).where(eq(siteSettings.key, r.key));
  }
}

async function hold(m: RawMail, dead: LinkResult[]): Promise<void> {
  await schemaIsReady();
  const group = crypto.createHash("sha256").update(`${m.subject}|${dead.map((d) => d.url).sort().join(" ")}`).digest("hex").slice(0, 12);
  const id = crypto.randomBytes(6).toString("hex");
  await storage.setSetting(`${HELD}${group}:${id}`, JSON.stringify({ mail: m, dead, at: now() } satisfies Held));
  void sweep().catch(() => {});
  const subj = safeSubject(m.subject, m.kind).slice(0, 140);
  const kind = m.kind ?? "other";
  const urgent = TIME_CRITICAL_KIND.test(kind) || TIME_CRITICAL_SUBJECT.test(m.subject);
  const when = urgent ? whenOf(m) : "";
  const what = /invite/i.test(kind) ? "a guest invite" : /^booking:\d+:(?:day|hour)/.test(kind) || /reminder|nudge/i.test(kind) || /^(In an hour|Tomorrow|Two days)/i.test(m.subject) ? "a reminder" : "a booking email";
  const head = urgent ? `:rotating_light: *Time-critical: ${what} for a show at ${when || "a set time"} is held.* Release it soon or it's late.\n` : "";
  const lines = dead.slice(0, 3).map((d) => `• ${d.url}\n   ${d.why}`).join("\n");
  await noteOnce(`held:${group}`, `${head}:no_entry: Held an email with a dead link, to ${m.to}: "${subj}" (${kind}).\n${lines}\nFix the link, then Release sends it as it is (and any others held with this subject and link).`, { label: "Release", url: releaseUrl(group) });
}

/** `test` swaps in other routes or lookups (the proof test re-creates the 29 Nov bug); the server never passes it. */
export function installLinkGuard(app: Express, test?: { routes?: Routes; lookups?: Lookups }): void {
  const lookups = test?.lookups ?? liveLookups(app);
  const routes = test?.routes;
  setLinkGuard(async (m) => {
    const urls = linksIn(m.html, m.text);
    if (!urls.length) return "";
    let results: LinkResult[];
    try {
      results = await checkLinks(urls, { routes, lookups, open: true, cache: !test }, 5000);
    } catch (err) {
      await noteOnce(`unsure:${m.subject}`, `:warning: Couldn't check the links in an email to ${m.to} ("${safeSubject(m.subject, m.kind).slice(0, 120)}"): ${(err as Error).message}. It went anyway.`);
      return "";
    }
    const unsure = results.filter((r) => r.unsure);
    if (unsure.length) await noteOnce(`unsure:${m.subject}`, `:warning: Couldn't check ${unsure.length === 1 ? "a link" : `${unsure.length} links`} in an email to ${m.to} ("${safeSubject(m.subject, m.kind).slice(0, 120)}"): ${unsure[0].url}: ${unsure[0].why}. It went anyway.`);
    const dead = results.filter((r) => !r.ok);
    if (!dead.length) return "";
    if (NEVER_HELD.test(m.kind ?? "")) {
      await noteOnce(`code:${m.subject}`, `:warning: A sign-in email to ${m.to} ("${safeSubject(m.subject, m.kind).slice(0, 120)}") has a dead link, and went anyway (codes are never held): ${dead[0].url}: ${dead[0].why}`);
      return "";
    }
    try {
      await hold(m, dead);
    } catch (err) {
      // Couldn't keep it: send it rather than lose it.
      await noteOnce(`unsure:${m.subject}`, `:warning: An email to ${m.to} ("${safeSubject(m.subject, m.kind).slice(0, 120)}") has a dead link (${dead[0].url}), but holding it failed (${(err as Error).message}), so it went.`);
      return "";
    }
    return `a dead link: ${dead[0].url} (${dead[0].why})`;
  });
}

// ---- System health: one live sample of each kind of link we email ---------------------------------------------------

/** Tokens hidden, so a health line or a Slack alert never carries a working join or booking link. */
const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/(join|b)\/[A-Za-z0-9_-]{6,}/, "/$1/…");
const RICCOH_HANDLE = "warriorsvoice";

/** Picked read-only each run: Riccoh's Studio link must land on a join page that's really there, the newest join link,
 *  booking and published episode, and the fixed pages. Nothing is opened that counts or uses anything up. */
export async function emailLinkSamples(lookups: Lookups): Promise<LinkResult[]> {
  const one = async <T>(q: Promise<T[]>) => (await q)[0];
  const studio = await one(db.select({ t: personalStudios.inviteToken }).from(personalStudios).orderBy(desc(personalStudios.id)).limit(1));
  const booking = await one(db.select({ t: bookings.token, handle: bioPages.handle }).from(bookings).innerJoin(bioPages, sql`lower(${bioPages.email}) = lower(${bookings.hostEmail})`).where(sql`${bioPages.handle} <> ''`).orderBy(desc(bookings.id)).limit(1));
  const episode = await one(db.select({ id: hostedEpisodes.id }).from(hostedEpisodes).where(eq(hostedEpisodes.status, "published")).orderBy(desc(hostedEpisodes.id)).limit(1));
  const paths = [
    `/${RICCOH_HANDLE}/meet`,
    ...(studio ? [`/my-studio/join/${studio.t}`] : []),
    `/${RICCOH_HANDLE}/book`,
    ...(booking ? [`/${booking.handle}/book/b/${booking.t}`] : []),
    "/host/dashboard/library", "/dash/library",
    ...(episode ? [`/e/${episode.id}.mp3`] : []),
    `/${RICCOH_HANDLE}`, `/${RICCOH_HANDLE}/show`,
    "/help", "/help/studio",
  ];
  const r = await checkLinks(paths.map((p) => `${SITE}${p}`), { lookups, open: true }, 9000);
  // Open the Studio has to end on a join page, not just somewhere.
  const meet = r[0];
  if (meet.ok && !/\/my-studio\/join\/:token/.test(meet.why)) r[0] = { ...meet, ok: false, why: `It doesn't land on a Studio join page (${meet.why})` };
  return r;
}

// ---- Release ------------------------------------------------------------------------------------------------------

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;color:#0f172a}h1{font-size:20px}li{margin:0 0 12px}code{word-break:break-all}button{background:#053877;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:15px;cursor:pointer}.dead{color:#b91c1c}.ok{color:#15803d}</style></head><body>${body}</body></html>`;

async function heldIn(group: string): Promise<{ key: string; held: Held }[]> {
  await schemaIsReady();
  const rows = await db.select({ key: siteSettings.key, value: siteSettings.value }).from(siteSettings).where(like(siteSettings.key, `${HELD}${group}:%`));
  const out: { key: string; held: Held }[] = [];
  for (const r of rows) { try { out.push({ key: r.key, held: JSON.parse(r.value) as Held }); } catch { /* unreadable: the sweep removes it */ } }
  return out;
}

export function registerLinkGuardRoutes(app: Express, requireAdmin: RequestHandler): void {
  const lookups = liveLookups(app);

  /** The Release page from Slack: what's held, whether the link works now, and a Send it button (a POST). */
  app.get("/api/mail/held/:group", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    const group = String(req.params.group), exp = Number(req.query.exp), sig = String(req.query.sig ?? "");
    if (!signedOk(group, exp, sig)) return res.status(403).type("html").send(page("Link expired", "<h1>This Release link has expired or isn't right.</h1><p>Held email is listed in Admin → Mail → Didn't send.</p>"));
    const items = await heldIn(group);
    if (!items.length) return res.type("html").send(page("Nothing held", "<h1>Nothing is held here any more.</h1><p>It was already sent (or cleared after 14 days).</p>"));
    const urls = Array.from(new Set(items.flatMap((i) => i.held.dead.map((d) => d.url))));
    const now = await checkLinks(urls, { lookups, open: true }, 8000).catch(() => [] as LinkResult[]);
    const state = (u: string) => { const r = now.find((x) => x.url === u); return !r ? "" : r.ok ? `<span class="ok">Works now.</span>` : `<span class="dead">Still dead: ${esc(r.why)}</span>`; };
    const first = items[0].held;
    res.type("html").send(page("Held email", `<h1>${items.length === 1 ? "1 email is" : `${items.length} emails are`} held for a dead link</h1>
<p><b>Subject:</b> ${esc(first.mail.subject)}<br><b>To:</b> ${items.map((i) => esc(i.held.mail.to)).slice(0, 20).join(", ")}${items.length > 20 ? ` and ${items.length - 20} more` : ""}<br><b>Held:</b> ${esc(first.at.slice(0, 16).replace("T", " "))} UTC</p>
<ul>${urls.map((u) => `<li><code>${esc(u)}</code><br>${state(u)}</li>`).join("")}</ul>
<p>Send it sends the email exactly as it was written, link and all.</p>
<form method="post"><input type="hidden" name="exp" value="${exp}"><input type="hidden" name="sig" value="${esc(sig)}"><button type="submit">Send it</button></form>`));
  });

  app.post("/api/mail/held/:group", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const group = String(req.params.group), exp = Number(req.body?.exp), sig = String(req.body?.sig ?? "");
    if (!signedOk(group, exp, sig)) return res.status(403).type("html").send(page("Link expired", "<h1>This Release link has expired or isn't right.</h1>"));
    const items = await heldIn(group);
    let sent = 0;
    for (const { key, held } of items) {
      // Taken first, so a second press (or a second tab) can never send it twice.
      const gone = await db.delete(siteSettings).where(eq(siteSettings.key, key)).returning({ key: siteSettings.key });
      if (!gone.length) continue;
      if (await sendReleasedEmail(held.mail).catch(() => null)) sent++;
    }
    if (items.length) await slackNote(`:white_check_mark: Released ${sent} held email${sent === 1 ? "" : "s"} ("${items[0].held.mail.subject.slice(0, 120)}")${sent < items.length ? `; ${items.length - sent} didn't go (see Mail → Didn't send)` : ""}.`).catch(() => {});
    res.type("html").send(page("Sent", `<h1>${sent ? `Sent ${sent === 1 ? "it" : `all ${sent}`}.` : "Nothing was sent."}</h1>${sent < items.length ? `<p>${items.length - sent} didn't go: see Admin → Mail → Didn't send.</p>` : ""}`));
  });

  // System health → Email links (push 2): one live sample of each kind of link we email, on www, every 5 minutes.
  addHealthCheck({
    key: "email-links", db: true, name: "Email links", group: "Mail and messages",
    powers: "Every link in our emails opens a real page: Open the Studio, join links, bookings, dashboard, episodes, Social Bio Links, help",
    run: async () => {
      const r = await emailLinkSamples(lookups);
      const dead = r.filter((x) => !x.ok || x.unsure);
      if (dead.length) return { state: "down", detail: `${dead.length} dead: ${dead.slice(0, 2).map((d) => `${shortUrl(d.url)} (${d.why})`).join("; ")}`.slice(0, 300) };
      return { state: "ok", detail: `${r.length} links open a real page` };
    },
  });

  /** The same samples on demand: run after every push (scripts/link-health.mjs). */
  app.get("/api/admin/link-health", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const r = await emailLinkSamples(lookups).catch((err) => [{ url: "", ok: false, why: (err as Error).message }] as LinkResult[]);
    res.json({ ok: r.every((x) => x.ok && !x.unsure), results: r.map((x) => ({ ...x, url: shortUrl(x.url) })) });
  });

  /** Admin: check links or an email's words without sending anything (the health check and tests use the same code). */
  app.post("/api/admin/link-check", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const urls: string[] = Array.isArray(req.body?.urls) ? req.body.urls.map(String).slice(0, 50) : linksIn(String(req.body?.html ?? ""), String(req.body?.text ?? ""));
    const results = await checkLinks(urls, { lookups, open: true }, 15000).catch((err) => ({ error: (err as Error).message }));
    res.json({ urls, results });
  });
}
