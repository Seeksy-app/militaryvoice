/**
 * What Alex may tell one person about their own account (PM, 18 Dec 2026, Andrew: "Yes, do both"):
 * plan name, shows and episodes with their times, recordings received, Send us a recording requests,
 * scheduled posts, bookings, and whether YouTube and Zoom are connected. Read-only: nothing here writes.
 *
 * Only ever called for a person we know is that person: the signed-in user in Ask Alex, or an email whose
 * From is an account AND whose DKIM Resend checked as "pass" (senderVerified below). Everyone else gets
 * the help articles only, and is never told whether an account exists.
 */
import type { Express, RequestHandler } from "express";
import { and, eq, inArray, like } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { seesHidden } from "./hiddenMenu.js";
import { showLimitOf } from "./showLimit.js";
import { hostedEpisodes, hostedShows, siteSettings } from "../shared/schema.js";
import { planOf } from "../shared/tokens.js";
import { LIVE_COUNTS_LINE, studioHours } from "./studioHours.js";
import { gappsAligned, headerPairs } from "./inboundAuth.js";

const SITE = "https://www.militaryvoices.io";

/** Names people use for the common zones; anything else gets the zone's own long name. */
const ZONE_NAMES: Record<string, string> = {
  "America/New_York": "Eastern time",
  "America/Detroit": "Eastern time",
  "America/Chicago": "Central time",
  "America/Denver": "Mountain time",
  "America/Phoenix": "Arizona time",
  "America/Los_Angeles": "Pacific time",
  "America/Anchorage": "Alaska time",
  "Pacific/Honolulu": "Hawaii time",
};
const validZone = (z: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return true; } catch { return false; } };

/**
 * The zone to write their times in: the per-account override in site_settings tz:<email>
 * ("America/Los_Angeles", or "America/Los_Angeles|California time" to choose the words),
 * then the zone of their latest booking, then Eastern.
 */
export async function zoneFor(email: string): Promise<{ zone: string; label: string }> {
  const e = email.trim().toLowerCase();
  const set = ((await storage.getSetting(`tz:${e}`).catch(() => null)) ?? "").trim();
  if (set) {
    const [zone, label] = set.split("|").map((s) => s.trim());
    if (zone && validZone(zone)) return { zone, label: label || ZONE_NAMES[zone] || zone };
  }
  const signed = (await storage.listSignups().catch(() => []))
    .filter((s) => s.email.trim().toLowerCase() === e && s.timezone && validZone(s.timezone))
    .sort((a, b) => b.id - a.id)[0];
  if (signed) return { zone: signed.timezone, label: ZONE_NAMES[signed.timezone] || signed.timezone };
  return { zone: "America/New_York", label: "Eastern time" };
}

/** "Wednesday, December 30 at 5:30 am California time" (the year only when it isn't this year). */
export function whenIn(iso: string, z: { zone: string; label: string }, now = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = new Date(t);
  const year = (o: Date) => new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: z.zone }).format(o);
  const day = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", ...(year(d) !== year(new Date(now)) ? { year: "numeric" } : {}), timeZone: z.zone }).format(d);
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: z.zone }).format(d).replace(/\s?AM$/, " am").replace(/\s?PM$/, " pm");
  return `${day} at ${clock} ${z.label}`;
}

const PLATFORM: Record<string, string> = { youtube: "YouTube", linkedin: "LinkedIn", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", x: "X", threads: "Threads", bluesky: "Bluesky", pinterest: "Pinterest", reddit: "Reddit" };
const platforms = (p: string) => p.split(",").map((x) => PLATFORM[x.trim()] ?? x.trim()).filter(Boolean).join(" and ");

/**
 * The switch, site_settings "alex:account": "on" for everyone, or a comma-separated list of the accounts to try it
 * with first; blank or missing = off. Only the account answers hang on it: the DKIM check on what the drafter knows
 * about a sender (inboundContext) is always on.
 */
export async function accountAnswersOn(email: string): Promise<boolean> {
  const v = ((await storage.getSetting("alex:account").catch(() => null)) ?? "").trim().toLowerCase();
  if (!v) return false;
  if (v === "on") return true;
  return v.split(/[,\s]+/).includes(email.trim().toLowerCase());
}

/** The facts block, plain text, for one person. Empty when we hold nothing for them, or while the switch is off for them. */
export async function accountFactsFor(email: string, now = Date.now()): Promise<string> {
  const e = email.trim().toLowerCase();
  if (!e || !(await accountAnswersOn(e))) return "";
  const z = await zoneFor(e);
  const lines: string[] = [];

  // Plan: its name only, never card or billing details.
  const sub = await storage.getSubscription(e).catch(() => undefined);
  const plan = sub && ["active", "trialing", "past_due", "comped"].includes(sub.status) ? planOf(sub.plan) : undefined;
  lines.push(`Plan: ${plan ? plan.name : "Growth (free)"}.`);

  // Menu items hidden for now: only said for the few accounts that still have them.
  const all = await seesHidden(e);
  if (all) lines.push(all);

  // Studio hours this month (live counts double, 22 Dec).
  const h = await studioHours(e).catch(() => null);
  if (h) {
    const hm = (min: number) => { const a = Math.floor(min / 60), b = min % 60; return a ? (b ? `${a} h ${b} min` : `${a} h`) : `${b} min`; };
    const back = new Date(h.resetsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
    lines.push(h.capMin === null
      ? `Studio hours this month: ${hm(h.usedMin)} used, with no limit on this account. ${LIVE_COUNTS_LINE}`
      : `Studio hours this month: ${hm(h.usedMin)} of ${hm(h.capMin)} used, ${hm(h.leftMin ?? 0)} left. They come back on ${back}. ${LIVE_COUNTS_LINE} Recording on its own counts its real time. A show that's running is never stopped.`);
  }

  // How many shows their plan includes.
  const room = await showLimitOf(e).catch(() => undefined);
  if (room) lines.push(`Podcast shows: ${room.open} open, ${room.max} included.${room.open > room.max ? " They keep every show they have and use them as before; they just can't add another." : ""}`);
  else if (room === null) lines.push("Podcast shows: no limit on this account.");

  // Shows and their episodes.
  const shows = await db.select().from(hostedShows).where(and(eq(hostedShows.email, e), eq(hostedShows.archivedAt, "")));
  if (shows.length) {
    const eps = await db.select().from(hostedEpisodes).where(inArray(hostedEpisodes.showId, shows.map((s) => s.id)));
    for (const s of shows) {
      const mine = eps.filter((x) => x.showId === s.id);
      const upcoming = mine.filter((x) => x.status === "published" && Date.parse(x.publishedAt) > now).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
      const live = mine.filter((x) => x.status === "published" && Date.parse(x.publishedAt) <= now).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 3);
      const drafts = mine.filter((x) => x.status !== "published").sort((a, b) => b.id - a.id).slice(0, 5);
      const name = (x: typeof mine[number]) => `${x.episodeNumber ? `Episode ${x.episodeNumber}, ` : ""}"${x.title || "Untitled"}"`;
      const where = (x: typeof mine[number]) => (x.youtubeWanted || x.youtube ? "on the podcast and YouTube" : "on the podcast");
      const liveCount = mine.filter((x) => x.status === "published" && Date.parse(x.publishedAt) <= now).length;
      lines.push(`Show "${s.title || "Untitled show"}" (${liveCount} ${liveCount === 1 ? "episode" : "episodes"} live):`);
      for (const x of upcoming) lines.push(`- ${name(x)}: scheduled, goes live ${whenIn(x.publishedAt, z, now)}, ${where(x)}.`);
      for (const x of drafts) lines.push(`- ${name(x)}: a draft, no date set yet.`);
      for (const x of live) lines.push(`- ${name(x)}: live since ${whenIn(x.publishedAt, z, now)}.`);
    }
  } else {
    lines.push("Shows: none hosted with us.");
  }

  // Recordings in their Library (newest 10).
  const recs = (await storage.listRecordingsByEmail(e).catch(() => []))
    .filter((r) => !r.libraryHidden && !r.egressId.startsWith("CLEAN_") && !r.egressId.startsWith("PODCAST_"))
    .sort((a, b) => b.id - a.id).slice(0, 10);
  if (recs.length) {
    lines.push("Recordings in their Library (newest first):");
    for (const r of recs) {
      const at = r.endedAt || r.startedAt;
      const state = r.status === "Ready" ? "ready in the Library" : r.status === "Recording" ? "still recording" : r.status === "Failed" ? "had a problem" : "being processed";
      lines.push(`- "${r.title || "Untitled"}"${at ? `, received ${whenIn(at, z, now)}` : ""}, ${state}${r.durationSec ? `, ${Math.round(r.durationSec / 60)} minutes` : ""}.`);
    }
  } else {
    lines.push("Recordings: none in their Library yet.");
  }

  // Send us a recording (Library → Send us a recording): never the link or passcode.
  const sent = (await db.select().from(siteSettings).where(like(siteSettings.key, "recin:%")))
    .flatMap((row) => { try { return [JSON.parse(row.value) as { email: string; site: string; status: string; createdAt: string; publishDate?: string; showTitle?: string }]; } catch { return []; } })
    .filter((r) => r.email === e).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  if (sent.length) {
    const word: Record<string, string> = { sent: "Sent (we have the link and will pick it up)", picked: "Picked up (we're making the episode)", library: "In your Library" };
    lines.push("Recordings they sent us with Send us a recording (newest first):");
    for (const r of sent) lines.push(`- A ${r.site || "recording"} link sent ${whenIn(r.createdAt, z, now)}${r.showTitle ? ` for "${r.showTitle}"` : ""}${r.publishDate ? `, to publish on ${r.publishDate}` : ""}: ${word[r.status] ?? r.status}.`);
  }

  // Scheduled posts (next 10).
  const posts = (await storage.listHostPosts(e).catch(() => []))
    .filter((p) => p.status === "scheduled" && Date.parse(p.scheduledAt) > now)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  if (posts.length) {
    lines.push(`Scheduled social posts (${posts.length} in all${posts.length > 10 ? ", the next 10 shown" : ""}):`);
    for (const p of posts.slice(0, 10)) lines.push(`- ${whenIn(p.scheduledAt, z, now)} on ${platforms(p.platforms)}: ${p.kind === "clip" ? "clip" : "post"} "${p.title || "Untitled"}".`);
  } else {
    lines.push("Scheduled social posts: none.");
  }

  // Bookings still to come (Marathon, Radio, member events), with where to go.
  const signups = (await storage.listSignups().catch(() => [])).filter((s) => s.email.trim().toLowerCase() === e && s.status !== "cancelled");
  const booked: string[] = [];
  for (const s of signups) {
    const ev = await storage.getEventById(s.eventId).catch(() => undefined);
    if (!ev) continue;
    const start = Date.parse(ev.startAtUtc) + s.slotIndex * ev.slotMinutes * 60_000;
    if (!(start > now)) continue;
    booked.push(`- ${ev.name}: ${whenIn(new Date(start).toISOString(), z, now)}, "${s.podcastName}".`);
  }
  lines.push(booked.length ? "Bookings still to come:" : "Bookings: nothing booked.");
  lines.push(...booked);
  lines.push(`Their own Studio, to record or go live any time: ${SITE}/studio/control (signed in).`);

  // Connections: yes or no only.
  const yt = await storage.getYoutubeAccount(e).catch(() => undefined);
  const zoom = await storage.getZoom(e).catch(() => undefined);
  lines.push(`YouTube connected: ${yt ? "yes" : "no"}. Zoom connected: ${zoom ? "yes" : "no"}.`);

  lines.push(`Their time zone: ${z.label}. Give every time in it, written out like "${whenIn(new Date(now + 86_400_000).toISOString(), z, now)}".`);
  return lines.join("\n");
}

/** The rules that go with the facts, the same for chat and email. */
export const ACCOUNT_RULES = `YOUR ACCOUNT: the facts below are this person's own account, and they are signed in (or wrote from their own verified email). Answer their questions about their own episodes, recordings, clips, posts, bookings and connections from these facts only, plainly and briefly, with the time written out in their time zone. This is read-only: never say you changed, moved, published, cancelled or fixed anything, and never offer to. If the facts don't answer what they asked, don't guess: say "Someone will get back to you as soon as possible." Never mention billing, cards or payments beyond the plan name.`;

/** For a non-pass only: Resend's own words on why, with no address and no message text (every address is blanked). */
export function whyNotPass(status: number, body: Record<string, unknown> | null): string {
  const blank = (x: string) => x.replace(/[^\s<>"';()=,]+@[^\s<>"';()=,]+/g, "<addr>").replace(/\s+/g, " ").slice(0, 700);
  if (!body) return `http=${status || "none"} (no answer from Resend)`;
  const list = headerPairs(body.headers);
  const ar = list.filter(([k]) => /^(authentication-results|arc-authentication-results|received-spf)$/i.test(k)).map(([k, v]) => `${k}: ${blank(v)}`);
  const dk = list.filter(([k]) => /^dkim-signature$/i.test(k)).map(([, v]) => (v.match(/\bd=([^;\s]+)/) ?? [])[1] ?? "?");
  return `fields=[${Object.keys(body).join(",")}] auth=${blank(JSON.stringify(body.authentication ?? null))} headers=${list.length} dkim_signed_by=[${dk.join(",")}] ${ar.length ? ar.join(" | ") : "no authentication-results header"}`;
}

/**
 * An inbound email is from that person: its From is an account we hold (a show, a recording, a plan or a booking)
 * and Resend checked its DKIM as "pass" (signed by the From address's own domain), or the narrow Google Workspace case in
 * inboundAuth.ts gappsAligned (Resend's own MTA header says dkim=pass with the From domain's own gappssmtp key). SPF is not used: hello@ mail
 * reaches Resend through Google's "Also deliver to" relay, so SPF is judged on Google's server. Logged with no address.
 */
export async function senderVerified(fromEmail: string, resendId: string): Promise<boolean> {
  const e = fromEmail.trim().toLowerCase();
  if (!e || !resendId || !process.env.RESEND_API_KEY) return false;
  type Auth = { spf?: string; dkim?: string; dmarc?: string };
  let status = 0;
  let body: Record<string, unknown> | null = null;
  try {
    const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(resendId)}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } });
    status = r.status;
    body = r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch { /* unverified */ }
  const auth = ((body?.authentication as Auth | null | undefined) ?? null) as Auth | null;
  const known = await hasAccount(e);
  console.log(`Inbound auth ${resendId}: spf=${auth?.spf ?? "?"} dkim=${auth?.dkim ?? "?"} dmarc=${auth?.dmarc ?? "?"} account=${known ? "yes" : "no"}`);
  if (auth?.dkim === "pass") {
    if (known) console.log(`Inbound auth path ${resendId}: resend-dkim-pass`);
    return known;
  }
  console.log(`Inbound auth why ${resendId}: ${whyNotPass(status, body)}`);
  // Google Workspace's default signing (<from-domain-dashed>.<digits>.gappssmtp.com), read from Resend's own header only.
  const viaGoogle = known && gappsAligned(body?.headers, e);
  console.log(`Inbound auth path ${resendId}: ${viaGoogle ? "gappssmtp-aligned (Resend MTA dkim=pass, d= is the From domain's own Workspace key)" : "not verified"}`);
  return viaGoogle;
}

/**
 * Admin: the switch and the per-account zones, so neither needs a hand-written DB row.
 * GET → { switch }. PUT { switch?: "" | "on" | "<account email>, <account email>", zone?: { email, value: "America/Los_Angeles|California time" | "" } }.
 */
const looksLikeEmail = (x: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x);
export function registerAccountFactsAdmin(app: Express, requireAdmin: RequestHandler): void {
  app.get("/api/admin/alex-account", requireAdmin, async (_req, res) => {
    res.json({ switch: (await storage.getSetting("alex:account").catch(() => null)) ?? "" });
  });
  app.put("/api/admin/alex-account", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const b = req.body ?? {};
    const out: Record<string, string> = {};
    if (typeof b.switch === "string") {
      const v = b.switch.trim().toLowerCase();
      if (v && v !== "on" && !v.split(/[,\s]+/).filter(Boolean).every(looksLikeEmail)) return res.status(400).json({ message: "Blank, \"on\", or account emails separated by commas." });
      await storage.setSetting("alex:account", v);
      out.switch = v ? (v === "on" ? "on" : `${v.split(/[,\s]+/).filter(Boolean).length} account(s)`) : "";
    }
    if (b.zone && typeof b.zone.email === "string") {
      const email = b.zone.email.trim().toLowerCase();
      const value = String(b.zone.value ?? "").trim();
      if (!looksLikeEmail(email)) return res.status(400).json({ message: "Which account?" });
      if (value && !validZone(value.split("|")[0].trim())) return res.status(400).json({ message: "Not a time zone (e.g. America/Los_Angeles)." });
      await storage.setSetting(`tz:${email}`, value);
      out.zone = value ? (await zoneFor(email)).label : "";
    }
    res.json(out);
  });
}

/** We hold something of theirs: a show, a recording, a plan or a booking. */
export async function hasAccount(email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!e) return false;
  const [show] = await db.select({ id: hostedShows.id }).from(hostedShows).where(eq(hostedShows.email, e)).limit(1);
  if (show) return true;
  if ((await storage.listRecordingsByEmail(e).catch(() => [])).length) return true;
  if (await storage.getSubscription(e).catch(() => undefined)) return true;
  if (await storage.getProfileByEmail(e).catch(() => undefined)) return true;
  return (await storage.listSignups().catch(() => [])).some((s) => s.email.trim().toLowerCase() === e);
}
