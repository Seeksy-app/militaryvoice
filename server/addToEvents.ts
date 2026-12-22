// Add to Events (Andrew, 22 Dec 2026: "Add to Events, each podcast that is published. We want to try and start getting
// podcasters to 'add to events' so we have a calendar."). The host chooses: a button on each published or scheduled
// episode and on each Scheduled row (Podcast → Episodes), and one quiet nudge after an episode is out. Nothing is automatic.
//
// What it makes is an ordinary member event (server/organizer.ts): "Just me", online, nothing to sign up for, live the
// moment it's made, in their My events to change or remove. Its occasion (shared/episodeEvent.ts) makes /events say
// Listen, Watch or See the show and go straight to the link. One event per episode or scheduled row: the source is kept
// in site_settings, so it can't be added twice. No email to anyone (PM, 22 Dec: the host just made it, the Slack note is
// enough), and these never count toward the ten-event limit.
//
// Admin (script key): a preview of what an account's would be, and apply for exactly the sources named. Only the preview
// is read-only; apply writes, and PM runs it on Andrew's own yes.
import type { Express, Request, RequestHandler } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { events, hostedEpisodes, hostedShows, siteSettings } from "../shared/schema.js";
import { slackNote } from "./slack.js";
import { SITE_ORIGIN } from "./origins.js";
import { scheduledFor } from "./scheduledRecordings.js";
import { scheduledSetupsOf } from "./studioSetups.js";
import { liveHandleOf, liveUrlOf } from "./livePage.js";
import { episodePageUrl } from "./site.js";
import { draftFromEpisode, draftFromScheduled, hostZone, nudgeFor, occasionOf, type ShowEventDraft } from "../shared/episodeEvent.js";

const ORIGIN = SITE_ORIGIN;
const now = () => new Date().toISOString();
const norm = (e: string) => String(e ?? "").trim().toLowerCase();
const meOf = (req: Request) => norm(String((req as unknown as { hostEmail?: string }).hostEmail ?? ""));
const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "event";

/** Which event an episode or scheduled row became. */
const srcKey = (email: string, source: string) => `ev-src:${norm(email)}:${source}`;
/** "Not now" on the nudge, per episode: it never asks again. */
const notNowKey = (episodeId: number) => `ev-nudge-off:${episodeId}`;
/** How many recent episodes (already out) a list shows. */
const PAST = 5;

async function eventIdOf(email: string, source: string): Promise<{ id: number; slug: string } | null> {
  const id = Number(await storage.getSetting(srcKey(email, source)).catch(() => "")) || 0;
  if (!id) return null;
  // Removed under My events since: it can be added again.
  const [e] = await db.select({ id: events.id, slug: events.slug }).from(events).where(eq(events.id, id)).limit(1);
  return e ?? null;
}

/** Everything of theirs that could go on the calendar: scheduled episodes and shows first (soonest first), then their latest episodes out. */
export async function draftsFor(emailIn: string, pastLimit = PAST): Promise<ShowEventDraft[]> {
  const email = norm(emailIn);
  await schemaIsReady();
  const t = Date.now();
  const shows = await db.select().from(hostedShows).where(and(eq(hostedShows.email, email), eq(hostedShows.archivedAt, ""))).orderBy(hostedShows.id);
  const out: Omit<ShowEventDraft, "eventId" | "pageUrl">[] = [];
  const ids = shows.map((s) => s.id);
  const eps = ids.length ? await db.select().from(hostedEpisodes).where(and(inArray(hostedEpisodes.showId, ids), eq(hostedEpisodes.status, "published"))).orderBy(desc(hostedEpisodes.publishedAt)) : [];
  const handle = await liveHandleOf(email, false).catch(() => "");
  const rows = await scheduledFor(email).catch(() => []);
  // One show, one zone (PM, 22 Dec): episodes read in the zone of the host's latest scheduled recording, else Eastern.
  const zone = hostZone(rows);
  let past = 0;
  for (const e of eps) {
    const show = shows.find((s) => s.id === e.showId)!;
    const upcoming = Date.parse(e.publishedAt) > t;
    if (!upcoming && past >= pastLimit) continue;
    // Its page on their show website, else where to listen to the show, else their SmartLink.
    const link = (await episodePageUrl(email, show.id, e).catch(() => "")) || show.spotifyUrl || show.appleUrl || (handle ? `${ORIGIN}/${handle}` : "");
    const d = draftFromEpisode(e, show, link, t, zone);
    if (!d) continue;
    if (!upcoming) past++;
    out.push(d);
  }
  // Scheduled studio shows, invites and bookings (the Scheduled rows): Watch for a live one, See the show for a recording.
  const setups = (await scheduledSetupsOf(email).catch(() => null))?.setups ?? [];
  for (const r of rows) {
    const live = !!r.setupId && setups.find((s) => s.id === r.setupId)?.kind === "live";
    const show = shows.find((s) => s.id === r.showId) ?? (shows.length === 1 ? shows[0] : null);
    const link = live ? liveUrlOf(handle) : handle ? `${ORIGIN}/${handle}` : "";
    const d = draftFromScheduled(r, show, live, link, t);
    if (d) out.push(d);
  }
  const done = await Promise.all(out.map(async (d) => {
    const e = await eventIdOf(email, d.source).catch(() => null);
    return { ...d, eventId: e?.id ?? null, pageUrl: e ? `${ORIGIN}/event/${e.slug}` : "" };
  }));
  return done.sort((a, b) => (a.when === b.when ? (a.when === "upcoming" ? a.startAtUtc.localeCompare(b.startAtUtc) : b.startAtUtc.localeCompare(a.startAtUtc)) : a.when === "upcoming" ? -1 : 1));
}

type Edits = { name?: unknown; description?: unknown; startAtUtc?: unknown; timezone?: unknown };
const validZone = (tz: string) => { try { return !!tz && tz.length < 64 && !!new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch { return false; } };

/** Make the event for one source, with the host's changes. Returns it, or an error to show them. */
export async function addShowEvent(emailIn: string, source: string, edits: Edits, by: "host" | "admin"): Promise<{ ok: true; eventId: number; pageUrl: string; already?: boolean } | { ok: false; status: number; message: string }> {
  const email = norm(emailIn);
  // Every source is looked up again from what is theirs: nothing in the request is trusted but the changes.
  const d = (await draftsFor(email, 50)).find((x) => x.source === source);
  if (!d) return { ok: false, status: 404, message: "We couldn't find that episode or show." };
  if (d.eventId) return { ok: true, eventId: d.eventId, pageUrl: d.pageUrl, already: true };
  const name = typeof edits.name === "string" && edits.name.trim() ? edits.name.trim().slice(0, 120) : d.name;
  const description = typeof edits.description === "string" ? edits.description.trim().slice(0, 2000) : d.description;
  const tz = typeof edits.timezone === "string" && validZone(edits.timezone) ? edits.timezone : d.timezone;
  const startIn = typeof edits.startAtUtc === "string" && Number.isFinite(Date.parse(edits.startAtUtc)) ? new Date(edits.startAtUtc).toISOString() : d.startAtUtc;
  const len = Date.parse(d.endAtUtc) - Date.parse(d.startAtUtc);
  const endAtUtc = new Date(Date.parse(startIn) + len).toISOString();
  const minutes = Math.max(15, Math.round(len / 60000));
  // Claim the source first, so two quick presses make one event.
  const claim = await db.insert(siteSettings).values({ key: srcKey(email, source), value: `pending:${Date.now()}` }).onConflictDoNothing().returning({ key: siteSettings.key });
  if (!claim.length) {
    const held = (await storage.getSetting(srcKey(email, source)).catch(() => "")) ?? "";
    // Another press is making it right now (a stuck one older than two minutes is taken over); else a removed event's old claim.
    if (held.startsWith("pending:") && Date.now() - Number(held.slice(8)) < 120_000) return { ok: false, status: 409, message: "It's being added. Give it a moment." };
    await storage.setSetting(srcKey(email, source), `pending:${Date.now()}`);
  }
  let slug = slugify(name);
  for (let i = 2; await storage.getEventBySlug(slug); i++) slug = `${slugify(name)}-${i}`;
  const [row] = await db.insert(events).values({
    slug, name, tagline: d.showName, description, occasion: occasionOf(d.kind), imageUrl: d.imageUrl,
    startAtUtc: startIn, durationHours: Math.min(48, Math.max(1, Math.ceil(minutes / 60))), slotMinutes: Math.min(240, minutes),
    onAirMinutes: Math.min(240, minutes), bufferMinutes: 0, bufferPosition: "after",
    kind: "me", mode: "online", timezone: tz, endAtUtc, signupMode: "none", questions: "[]", joinUrl: d.link,
    venueName: "", venueAddress: "", airport: "",
    visible: true, isFeatured: false, closed: false, ownerEmail: email, review: "approved", orgId: 0,
    adminPassword: Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
    createdAt: now(),
  }).returning();
  await storage.setSetting(srcKey(email, source), String(row.id));
  const pageUrl = `${ORIGIN}/event/${row.slug}`;
  await slackNote(`:calendar: ${by === "admin" ? `We added to Events for ${email}` : `${email} added to Events`}: "${row.name}" (${new Date(row.startAtUtc).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: tz })}).`, { label: "See it", url: pageUrl }).catch(() => {});
  return { ok: true, eventId: row.id, pageUrl };
}

export function registerAddToEvents(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler) {
  /** Their episodes and scheduled shows with whether each is on the calendar, and the episode to nudge about (or null). */
  app.get("/api/host/add-to-events", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const me = meOf(req);
    const items = await draftsFor(me);
    const past = items.filter((d) => d.kind === "episode" && d.when === "past").map((d) => Number(d.source.slice(8)));
    const off = new Set<number>();
    for (const id of past) if ((await storage.getSetting(notNowKey(id)).catch(() => "")) === "1") off.add(id);
    res.json({ items, nudge: nudgeFor(items, off, Date.now()) });
  });

  app.post("/api/host/add-to-events", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const source = String(req.body?.source ?? "").slice(0, 120);
    if (!/^(episode:\d+|sched:[\w:.-]+)$/.test(source)) return res.status(400).json({ message: "Pick an episode or a show." });
    const out = await addShowEvent(meOf(req), source, req.body ?? {}, "host");
    if (!out.ok) return res.status(out.status).json({ message: out.message });
    res.status(out.already ? 200 : 201).json(out);
  });

  /** "Not now" on the nudge: that episode never asks again. */
  app.post("/api/host/add-to-events/not-now", requireHostSession, async (req, res) => {
    const id = Number(req.body?.episodeId) || 0;
    const mine = (await draftsFor(meOf(req))).some((d) => d.source === `episode:${id}`);
    if (!mine) return res.status(404).json({ message: "We couldn't find that episode." });
    await storage.setSetting(notNowKey(id), "1");
    res.json({ ok: true });
  });

  const adminOnly = (req: Request) => !!((req as { studioHost?: unknown }).studioHost || (req as { eventAdmin?: unknown }).eventAdmin);
  /** Admin, read only: what an account's calendar entries would be (upcoming, then the last five out). Body { email }. */
  app.post("/api/admin/add-to-events/preview", requireAdmin, async (req, res) => {
    if (adminOnly(req)) return res.status(403).json({ message: "Admins only." });
    res.setHeader("Cache-Control", "no-store");
    const email = norm(String(req.body?.email ?? ""));
    if (!email.includes("@")) return res.status(400).json({ message: "email?" });
    const et = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
    const items = await draftsFor(email);
    res.json({ email, items: items.map((d) => ({ source: d.source, when: d.when, kind: d.kind, name: d.name, show: d.showName, startsET: et(d.startAtUtc), endsET: et(d.endAtUtc), link: d.link, image: d.imageUrl, onCalendar: d.eventId ? d.pageUrl : "" })) });
  });

  /** Admin: make the events for exactly the sources named. Sends no email and posts nothing. Body { email, sources: string[] }. */
  app.post("/api/admin/add-to-events/apply", requireAdmin, async (req, res) => {
    if (adminOnly(req)) return res.status(403).json({ message: "Admins only." });
    res.setHeader("Cache-Control", "no-store");
    const email = norm(String(req.body?.email ?? ""));
    const sources = Array.isArray(req.body?.sources) ? (req.body.sources as unknown[]).map(String).slice(0, 30) : [];
    if (!email.includes("@") || !sources.length) return res.status(400).json({ message: "email and sources?" });
    const results = [];
    for (const s of sources) results.push({ source: s, ...(await addShowEvent(email, s, {}, "admin")) });
    res.json({ results });
  });
}
