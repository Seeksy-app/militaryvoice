// The booking page's server (29 Nov 2026; PM's build from Andrew's approved mockup, "A everywhere").
//
// A creator pastes their calendar's read-only address (Google's "Secret address in iCal format", an Outlook ICS link,
// an Apple public calendar). It is sealed (secretBox.ts) and never logged, returned or emailed; we read it every few
// minutes and keep only the busy times, never a title or a description. Guests open /<handle>/book, pick an open
// time in their own zone, and both sides get the invite with the Studio link (/<handle>/meet, which always finds the
// current guest link) plus reminders a day and an hour before (the outbox cron). A slot is checked again inside a
// per-page lock at booking time, against the bookings and a fresh read of the calendar, so it can't be taken twice.
//
// Emails wait for Andrew's go on the exact text: until the setting booking:mail is "on", nothing is sent or queued
// (a log line says so), and the confirm page still works.
import type { Express, Request, RequestHandler } from "express";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import ical, { type VEvent } from "node-ical";
import multer from "multer";
import sharp from "sharp";
import { and, asc, eq, gt, like, lt, ne, sql } from "drizzle-orm";
import { db, inTransaction, schemaIsReady, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { seal, unseal } from "./secretBox.js";
import { buildCalendarLinks, emailShell, EMAIL_BANNERS, sendOneOffEmail } from "./email.js";
import { liveHandleOf } from "./livePage.js";
import { roomInviteLink } from "./myStudio.js";
import { photoUrlOf, uploadPhoto } from "./photoStorage.js";
import { buildShareCard } from "./shareCard.js";
import { bioPages, bookingPages, bookings, outboxMail, watchPages, type BookingPageRow, type BookingRow } from "../shared/schema.js";
import {
  BOOKING_TITLE, BOOKING_TITLE_MAX, byGuestDay, calendarAddress, checkHours, cleanBookingTitle, DAYS_AHEAD, DEFAULT_HOURS, GAPS, LENGTHS, monthWindow, NOTICE_HOURS, openSlots, parseHours, validZone,
  type BookingSetup, type CalendarKind, type GuestBooking, type HostBooking, type OpenSlots, type SlotRules, type Span,
} from "../shared/booking.js";
import { partsInZone, zonedToUtc, zoneShort } from "../shared/studioSchedule.js";
import { handleOk } from "../shared/bio.js";
import { SITE_ORIGIN } from "./origins.js";

const ORIGIN = SITE_ORIGIN;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const now = () => new Date().toISOString();
const str = (v: unknown, n: number) => (typeof v === "string" ? v : "").replace(/\s+/g, " ").trim().slice(0, n);
/** The robots that read a link for its preview (the same list as server/bioPage.ts and vercel.json). */
const PREVIEW_BOT = /facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|redditbot|pinterest|embedly|skypeuripreview|mastodon|bluesky|iframely|vkshare|quora link preview/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A calendar is read again when the last read is older than this (the cron runs every 5 minutes). */
const STALE_MS = 4 * MIN;
/** How long a read may take before we give up on it. */
const FETCH_MS = 12_000;
const MAX_ICS_BYTES = 8 * 1024 * 1024;
const picture = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });

// ---------------------------------------------------------------------------------------------------------------
// The calendar: fetch, parse, keep the busy times only.

/** True when a host name points somewhere private (the address is pasted by a person, so never fetch our own network). */
async function privateHost(host: string): Promise<boolean> {
  const priv = (ip: string) => {
    if (net.isIPv4(ip)) {
      const [a, b] = ip.split(".").map(Number);
      return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    const v = ip.toLowerCase();
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
  };
  if (net.isIP(host)) return priv(host);
  try {
    const all = await dns.lookup(host, { all: true });
    return all.length === 0 || all.some((a) => priv(a.address));
  } catch {
    return true;
  }
}

/** The calendar's text, following up to three redirects, each checked. Throws a plain-word Error. */
async function fetchIcs(address: string): Promise<string> {
  let url = address;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("We couldn't open that calendar.");
    if (await privateHost(u.hostname)) throw new Error("We couldn't open that calendar.");
    const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(FETCH_MS), headers: { "user-agent": "MilitaryVoices.io booking (busy times only)", accept: "text/calendar, */*" } });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      url = new URL(r.headers.get("location")!, url).toString();
      continue;
    }
    if (r.status === 404 || r.status === 401 || r.status === 403) throw new Error("We couldn't open that calendar. If you reset its secret address, paste the new one.");
    if (!r.ok) throw new Error("Your calendar didn't answer. We'll try again in a few minutes.");
    const len = Number(r.headers.get("content-length") || 0);
    if (len > MAX_ICS_BYTES) throw new Error("That calendar is too big to read.");
    const text = await r.text();
    if (text.length > MAX_ICS_BYTES) throw new Error("That calendar is too big to read.");
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 4000))) throw new Error("That's not a calendar address.");
    return text;
  }
  throw new Error("We couldn't open that calendar.");
}

/** Midnight of an all-day value's own date, in the creator's zone. */
function allDayStart(d: Date & { tz?: string }, tz: string): number {
  const day = partsInZone(d, d.tz && validZone(d.tz) ? d.tz : "UTC").date;
  return Date.parse(zonedMidnight(day, tz));
}
const zonedMidnight = (day: string, tz: string) => zonedToUtc(day, "00:00", tz) ?? `${day}T00:00:00.000Z`;

/** Busy spans from a calendar's text, from `fromMs` to `toMs`: free, transparent and cancelled events left out. */
export function busyFromIcs(text: string, fromMs: number, toMs: number, tz: string): Span[] {
  const data = ical.sync.parseICS(text);
  const out: Span[] = [];
  const free = (e: Record<string, unknown> | undefined) => {
    if (!e) return false;
    if (String(e.status ?? "").toUpperCase() === "CANCELLED") return true;
    if (String(e.transparency ?? "").toUpperCase() === "TRANSPARENT") return true;
    const ms = String(e["MICROSOFT-CDO-BUSYSTATUS"] ?? e["X-MICROSOFT-CDO-BUSYSTATUS"] ?? "").toUpperCase();
    return ms === "FREE";
  };
  for (const c of Object.values(data)) {
    if (!c || (c as { type?: string }).type !== "VEVENT") continue;
    const ev = c as VEvent;
    if (!ev.start || free(ev as unknown as Record<string, unknown>)) continue;
    let items: { start: Date & { tz?: string; dateOnly?: true }; end: Date & { tz?: string; dateOnly?: true }; full: boolean; ev: Record<string, unknown> }[] = [];
    try {
      items = ical.expandRecurringEvent(ev, { from: new Date(fromMs - DAY), to: new Date(toMs + DAY), expandOngoing: true, maxIterations: 5000 })
        .map((i) => ({ start: i.start, end: i.end, full: i.isFullDay, ev: (i as unknown as { event?: Record<string, unknown> }).event ?? (ev as unknown as Record<string, unknown>) }));
    } catch {
      continue; // a rule we can't walk (runaway or broken) is skipped, not the whole calendar
    }
    for (const it of items) {
      if (free(it.ev)) continue;
      let s: number, e: number;
      if (it.full) {
        s = allDayStart(it.start, tz);
        e = it.end ? allDayStart(it.end, tz) : s + DAY;
        if (e <= s) e = s + DAY;
      } else {
        s = it.start.getTime();
        e = it.end ? it.end.getTime() : s;
        if (e <= s) continue; // a moment, not a stretch of time
      }
      if (e > fromMs && s < toMs) out.push([s, e]);
    }
  }
  return merge(out);
}
function merge(spans: Span[]): Span[] {
  const s = spans.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((x, y) => x[0] - y[0]);
  const out: Span[] = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out.slice(0, 6000);
}

/** Read their calendar now and store the busy times. Returns the error line, or "" when it worked. */
async function refreshCalendar(page: BookingPageRow): Promise<string> {
  const address = unseal(page.calBox);
  if (!address) return "";
  const t = Date.now();
  try {
    const text = await fetchIcs(address);
    const busy = busyFromIcs(text, t - DAY, t + (page.daysAhead + 2) * DAY, page.tz);
    await db.update(bookingPages).set({ busy: JSON.stringify(busy), calCheckedAt: new Date(t).toISOString(), calError: "" }).where(eq(bookingPages.id, page.id));
    page.busy = JSON.stringify(busy); page.calCheckedAt = new Date(t).toISOString(); page.calError = "";
    return "";
  } catch (err) {
    const why = err instanceof Error && /^[A-Z]/.test(err.message) && !/https?:/i.test(err.message) ? err.message : "Your calendar didn't answer. We'll try again in a few minutes.";
    await db.update(bookingPages).set({ calError: why }).where(eq(bookingPages.id, page.id));
    page.calError = why;
    // Which page, never the address.
    console.warn(`Booking page ${page.id}: calendar read failed (${why})`);
    return why;
  }
}

const busyOf = (page: BookingPageRow): Span[] => {
  try { const v = JSON.parse(page.busy) as unknown; return Array.isArray(v) ? (v as Span[]).filter((x) => Array.isArray(x) && x.length === 2) : []; } catch { return []; }
};

// ---------------------------------------------------------------------------------------------------------------
// Pages and people.

async function pageOf(email: string): Promise<BookingPageRow> {
  const e = norm(email);
  const [row] = await db.select().from(bookingPages).where(eq(bookingPages.email, e)).limit(1);
  if (row) return row;
  await db.insert(bookingPages).values({ email: e, hours: JSON.stringify(DEFAULT_HOURS), createdAt: now() }).onConflictDoNothing();
  const [made] = await db.select().from(bookingPages).where(eq(bookingPages.email, e)).limit(1);
  return made;
}

/** Whose page a handle is: a SmartLink's handle (on or off), else a watch address. */
async function ownerOf(handle: string): Promise<{ email: string; handle: string } | null> {
  const h = norm(handle);
  if (!handleOk(h)) return null;
  const [b] = await db.select({ email: bioPages.email }).from(bioPages).where(eq(bioPages.handle, h)).limit(1);
  if (b) return { email: norm(b.email), handle: h };
  const [w] = await db.select({ email: watchPages.email }).from(watchPages).where(eq(watchPages.handle, h)).limit(1);
  return w ? { email: norm(w.email), handle: h } : null;
}

/** Their name, show and photo for the page and the emails. */
async function whoIs(email: string): Promise<{ name: string; show: string; photo: string }> {
  const [b] = await db.select({ displayName: bioPages.displayName, avatarUrl: bioPages.avatarUrl }).from(bioPages).where(eq(bioPages.email, email)).limit(1);
  const p = await storage.getProfileByEmail(email).catch(() => undefined);
  const show = p?.podcastName || "";
  const name = p?.hostName || b?.displayName || show || "Your host";
  return { name, show: show || b?.displayName || "", photo: b?.avatarUrl || p?.photoUrl || "" };
}

const rulesOf = (p: BookingPageRow): SlotRules => ({ tz: p.tz, hours: parseHours(p.hours), length: p.length, gap: p.gap, noticeHours: p.noticeHours, daysAhead: p.daysAhead });

/** Booked times on a page as busy spans, leaving one booking out (the one being moved). */
async function bookedSpans(pageId: number, exceptId = 0, q: typeof db = db): Promise<Span[]> {
  const from = new Date(Date.now() - DAY).toISOString();
  const rows = await q.select({ id: bookings.id, start: bookings.start, end: bookings.end }).from(bookings)
    .where(and(eq(bookings.pageId, pageId), eq(bookings.status, "booked"), gt(bookings.end, from)));
  return rows.filter((r) => r.id !== exceptId).map((r) => [Date.parse(r.start), Date.parse(r.end)] as Span);
}

/** A picture this page's own upload made, so Save can't point the page at anything else. */
function ownPicture(pageId: number, url: string): boolean {
  const m = /\/(booking\/(\d+)-[0-9a-f]{24}\.jpg)$/.exec(url);
  return !!m && Number(m[2]) === pageId && url === photoUrlOf(m[1]);
}
/** What a visitor sees at the top of the page: their own title and picture, else the defaults. */
const lookOf = (p: BookingPageRow, who: { photo: string }) => ({ title: p.title || BOOKING_TITLE, photo: p.imageUrl || who.photo });

/** The whole settings answer for a page row. */
async function setupFor(p: BookingPageRow): Promise<BookingSetup> {
  const [handle, upcoming, who] = await Promise.all([liveHandleOf(p.email), upcomingOf(p.id), whoIs(p.email)]);
  return setupOf(p, handle, upcoming, who);
}
function setupOf(p: BookingPageRow, handle: string, upcoming: HostBooking[], host: BookingSetup["host"]): BookingSetup {
  return {
    handle,
    url: handle ? `${ORIGIN}/${handle}/book` : "",
    on: p.on,
    calendar: p.calKind && p.calBox ? { kind: p.calKind as CalendarKind, checkedAt: p.calCheckedAt || null, error: p.calError || null } : null,
    tz: p.tz,
    hours: parseHours(p.hours),
    length: p.length,
    gap: p.gap,
    noticeHours: p.noticeHours,
    daysAhead: p.daysAhead,
    title: p.title,
    imageUrl: p.imageUrl,
    host,
    upcoming,
  };
}
async function upcomingOf(pageId: number): Promise<HostBooking[]> {
  const rows = await db.select().from(bookings).where(and(eq(bookings.pageId, pageId), eq(bookings.status, "booked"), gt(bookings.end, now()))).orderBy(asc(bookings.start)).limit(20);
  return rows.map((r) => ({ id: r.id, start: r.start, end: r.end, guestName: r.guestName, guestEmail: r.guestEmail, note: r.note, status: r.status as HostBooking["status"] }));
}

// ---------------------------------------------------------------------------------------------------------------
// The invite, the emails and the reminders.

// ---- A booking made from a guest invite (29 Nov) -------------------------------------------------------------
// The host's "Include my booking page" sends /<handle>/book?invite=<guest-invite token>. The booking keeps the invite's
// id, so the questions-and-photo form comes next and the calendar invite carries its link until it's answered. The
// token only ever opens that one guest's own form (the same key as the /guest-invite/<token> link it already had).
type InviteRef = { id: number; token: string; guestName: string; done: boolean };
const inviteRows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[])) as Record<string, unknown>[];
const toRef = (r: Record<string, unknown> | undefined): InviteRef | null =>
  r ? { id: Number(r.id), token: String(r.token), guestName: String(r.guest_name ?? ""), done: String(r.status) === "answered" } : null;
/** The invite behind ?invite=<token>, only when it's this host's. */
async function inviteByToken(token: unknown, ownerEmail: string): Promise<InviteRef | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const r = await db.execute(sql`select id, token, guest_name, status from guest_invites where token=${token} and owner_email=${norm(ownerEmail)} limit 1`).catch(() => null);
  return r ? toRef(inviteRows(r)[0]) : null;
}
async function inviteById(id: number): Promise<InviteRef | null> {
  if (!id) return null;
  const r = await db.execute(sql`select id, token, guest_name, status from guest_invites where id=${id} limit 1`).catch(() => null);
  return r ? toRef(inviteRows(r)[0]) : null;
}
const questionsUrlOf = (token: string) => `${ORIGIN}/guest-invite/${token}`;
/** The questions link while they're still to do, else "" (once answered it leaves every later email and update). */
async function pendingQuestionsUrl(b: BookingRow): Promise<string> {
  const inv = await inviteById(b.inviteId);
  return inv && !inv.done ? questionsUrlOf(inv.token) : "";
}
/** The invite shows the booked time (the host's dashboard and the recording reminder read it); cleared on cancel. */
async function inviteTime(b: BookingRow, hostTz: string): Promise<void> {
  if (!b.inviteId) return;
  const booked = b.status === "booked";
  const text = booked ? whenLine(b.start, b.end, hostTz) : "", iso = booked ? b.start : "";
  await db.execute(sql`update guest_invites set when_text=${text}, when_iso=${iso} where id=${b.inviteId}`).catch((err: Error) => console.error(`Booking ${b.id}: invite time not set: ${err.message}`));
}

/** The invite's booking that's still to come, if any. */
async function activeBookingOf(inviteId: number): Promise<BookingRow | null> {
  if (!inviteId) return null;
  const [b] = await db.select().from(bookings).where(and(eq(bookings.inviteId, inviteId), eq(bookings.status, "booked"), gt(bookings.end, now()))).limit(1);
  return b ?? null;
}

const meetUrlOf = (handle: string) => `${ORIGIN}/${handle}/meet`;
const manageUrlOf = (handle: string, token: string) => `${ORIGIN}/${handle}/book/b/${token}`;
const icsUrlOf = (token: string) => `${ORIGIN}/api/booking/${token}/invite.ics`;

const icsEsc = (v: string) => v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsStamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** One VEVENT, folded to 75 octets a line as RFC 5545 asks. */
export function inviteIcs(b: BookingRow, who: { name: string; show: string }, handle: string, method: "PUBLISH" | "CANCEL" = "PUBLISH", questionsUrl = ""): string {
  const fold = (line: string) => {
    const out: string[] = [];
    let rest = line;
    while (Buffer.byteLength(rest) > 75) {
      let cut = 75;
      while (Buffer.byteLength(rest.slice(0, cut)) > 75) cut--;
      out.push(rest.slice(0, cut));
      rest = " " + rest.slice(cut);
    }
    out.push(rest);
    return out.join("\r\n");
  };
  const title = `${b.guestName} and ${who.name}`;
  const ask = questionsUrl && method !== "CANCEL" ? `\n\nAnswer a few quick questions (about five minutes): ${questionsUrl}` : "";
  const desc = `Meet in ${who.name}'s Studio: ${meetUrlOf(handle)}\nIt opens in your browser. Nothing to install.${ask}\n\nNeed to change it? ${manageUrlOf(handle, b.token)}`;
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MilitaryVoices.io//Booking//EN", "CALSCALE:GREGORIAN", `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:booking-${b.id}-${b.token.slice(0, 8)}@militaryvoices.ai`,
    `DTSTAMP:${icsStamp(now())}`,
    `SEQUENCE:${b.sequence}`,
    `DTSTART:${icsStamp(b.start)}`,
    `DTEND:${icsStamp(b.end)}`,
    `SUMMARY:${icsEsc(title)}`,
    `DESCRIPTION:${icsEsc(desc)}`,
    `LOCATION:${icsEsc(meetUrlOf(handle))}`,
    `URL:${meetUrlOf(handle)}`,
    `STATUS:${method === "CANCEL" || b.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT", "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}

function guestView(b: BookingRow, handle: string, who: { name: string; show: string }, inv: InviteRef | null = null): GuestBooking {
  const cal = buildCalendarLinks({ title: `${b.guestName} and ${who.name}`, details: `Meet in the Studio: ${meetUrlOf(handle)}`, start: new Date(b.start), end: new Date(b.end), icsUrl: icsUrlOf(b.token), location: meetUrlOf(handle) });
  return { token: b.token, handle, start: b.start, end: b.end, tz: b.guestTz || "America/New_York", hostName: who.name, show: who.show, status: b.status as GuestBooking["status"], meetUrl: meetUrlOf(handle), manageUrl: manageUrlOf(handle, b.token), calendar: cal, questions: inv ? { token: inv.token, url: questionsUrlOf(inv.token), done: inv.done } : null };
}

/** "Wednesday, December 2, 10:30–11:00 AM ET" in a zone. */
export function whenLine(startIso: string, endIso: string, tz: string): string {
  const s = new Date(startIso), e = new Date(endIso);
  const day = s.toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" });
  const t = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  const zone = zoneShort(s, tz);
  const a = t(s), b = t(e);
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `${day}, ${sameHalf ? a.slice(0, -3) : a}–${b} ${zone}`;
}
const escHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type BookingMailKind = "booked" | "moved" | "cancelled" | "day" | "hour";
/** One email, to the guest or the host. The text is held for Andrew's go (booking:mail). */
export function bookingMail(kind: BookingMailKind, to: "guest" | "host", b: BookingRow, who: { name: string; show: string }, handle: string, hostTz: string, questionsUrl = ""): { subject: string; html: string; text: string } {
  const tz = to === "guest" ? (b.guestTz && validZone(b.guestTz) ? b.guestTz : hostTz) : hostTz;
  const when = whenLine(b.start, b.end, tz);
  const other = to === "guest" ? who.name : b.guestName;
  const meet = meetUrlOf(handle), manage = manageUrlOf(handle, b.token);
  const heading = {
    booked: to === "guest" ? `You're booked with ${who.name}` : `${b.guestName} booked a time with you`,
    moved: to === "guest" ? `Your time with ${who.name} moved` : `${b.guestName} moved your meeting`,
    cancelled: to === "guest" ? `Your time with ${who.name} is cancelled` : `${b.guestName}'s meeting is cancelled`,
    day: `Tomorrow: you're meeting ${other}`,
    hour: `In an hour: you're meeting ${other}`,
  }[kind];
  const subject = {
    booked: to === "guest" ? `Booked: ${who.name}, ${when}` : `New booking: ${b.guestName}, ${when}`,
    moved: `Moved: ${other}, ${when}`,
    cancelled: `Cancelled: ${other}, ${when}`,
    day: `Tomorrow: ${other}, ${when}`,
    hour: `In an hour: ${other}, ${when}`,
  }[kind];
  // Booked from a guest invite and not answered yet: the questions are the job now (PM, 29 Nov), so they're the button
  // and the Studio is a plain link on the Where line. Only the confirmation and a move, never a reminder (written ahead,
  // it could be out of date by then). Once answered, the email is today's again.
  const pending = to === "guest" && !!questionsUrl && (kind === "booked" || kind === "moved");
  const lines: string[] = [];
  lines.push(`When: ${when}`);
  if (kind !== "cancelled") lines.push(`Where: Virtual${pending ? ` (${meet})` : ""}. It opens in your browser. Nothing to install.`);
  if (to === "host" && b.note && (kind === "booked" || kind === "day")) lines.push(`What they'd like to talk about: ${b.note}`);
  if (to === "host" && kind === "booked") lines.push(`Their email: ${b.guestEmail}`);
  if (kind === "cancelled") lines.push(to === "guest" ? `You can book another time: ${ORIGIN}/${handle}/book` : "That time is open on your booking page again.");
  if (pending) lines.push(`Answer a few quick questions (about five minutes): ${questionsUrl}`);
  if (to === "guest" && kind !== "cancelled") lines.push(`Need to change it? Pick another time or cancel: ${manage}`);
  const bodyHtml = lines.map((l) => `<p style="margin:0 0 10px;">${escHtml(l).replace(/(https:\/\/[^\s<()]+)/g, '<a href="$1" style="color:#053877;">$1</a>')}</p>`).join("");
  const cta = kind === "cancelled" ? (to === "guest" ? { href: `${ORIGIN}/${handle}/book`, label: "Book another time" } : undefined) : pending ? { href: questionsUrl, label: "Answer a few questions" } : { href: meet, label: "Open the Studio" };
  const html = emailShell({ banner: EMAIL_BANNERS.studio, eyebrow: kind === "day" || kind === "hour" ? "Reminder" : "Booking", heading, body: bodyHtml, cta, preheader: when, footerNote: to === "guest" ? "Questions? Reply to this email and our team will read it." : undefined });
  const text = [heading, "", ...lines, ...(cta && !pending ? ["", `${cta.label}: ${cta.href}`] : []), "", "The MilitaryVoices.io team"].join("\n");
  return { subject, html, text };
}

const mailOn = async () => (await storage.getSetting("booking:mail").catch(() => null)) === "on";

/** The invite (or the change) to both sides, then the reminders queued afresh. Nothing goes until booking:mail is on. */
async function tellBoth(kind: "booked" | "moved" | "cancelled", b: BookingRow, page: BookingPageRow, handle: string): Promise<void> {
  // Any reminder still waiting for this booking goes: a move queues new ones, a cancel none.
  await db.update(outboxMail).set({ status: "cancelled", error: kind === "cancelled" ? "The booking was cancelled." : "The booking moved." })
    .where(and(like(outboxMail.kind, `booking:${b.id}:%`), eq(outboxMail.status, "queued")));
  if (!(await mailOn())) {
    console.log(`Booking ${b.id}: ${kind} email held (booking:mail is off until the text is approved).`);
    return;
  }
  const who = await whoIs(page.email);
  // The questions link is the guest's alone: in their email and their calendar file, never the host's.
  const ask = kind === "cancelled" ? "" : await pendingQuestionsUrl(b);
  for (const to of ["guest", "host"] as const) {
    const ics = inviteIcs(b, who, handle, kind === "cancelled" ? "CANCEL" : "PUBLISH", to === "guest" ? ask : "");
    const attachments = [{ filename: "invite.ics", content: Buffer.from(ics).toString("base64") }];
    const m = bookingMail(kind, to, b, who, handle, page.tz, to === "guest" ? ask : "");
    await sendOneOffEmail({ to: to === "guest" ? b.guestEmail : page.email, ...m, kind: `booking-${kind}`, attachments, recipientName: to === "guest" ? b.guestName : who.name })
      .catch((err: Error) => console.error(`Booking ${b.id}: ${kind} email to the ${to} failed: ${err.message}`));
  }
  if (kind === "cancelled") return;
  const start = Date.parse(b.start);
  for (const [k, ahead] of [["day", DAY], ["hour", HOUR]] as const) {
    const at = start - ahead;
    if (at < Date.now() + 5 * MIN) continue; // too close to be a reminder
    for (const to of ["guest", "host"] as const) {
      const m = bookingMail(k, to, b, who, handle, page.tz);
      await db.insert(outboxMail).values({ to: to === "guest" ? b.guestEmail : page.email, subject: m.subject, html: m.html, text: m.text, sender: "team", kind: `booking:${b.id}:${k}-${to}`, sendAt: new Date(at).toISOString(), createdAt: now() });
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Booking: one at a time per page, the slot checked again inside the lock.

type Pick = { ok: true; row: BookingRow } | { ok: false; status: number; message: string };
const TAKEN = "Someone just took that time. Pick another.";

async function claim(page: BookingPageRow, startIso: string, write: (tx: typeof db, end: string) => Promise<BookingRow>, exceptId = 0): Promise<Pick> {
  const start = Date.parse(startIso);
  if (!Number.isFinite(start)) return { ok: false, status: 400, message: "Pick a time." };
  // A fresh look at their calendar when ours is more than a couple of minutes old (best effort: a slow calendar
  // falls back to the last read rather than holding the guest).
  if (page.calBox && Date.now() - (Date.parse(page.calCheckedAt) || 0) > 2 * MIN) {
    await Promise.race([refreshCalendar(page), new Promise((r) => setTimeout(r, 6000))]).catch(() => undefined);
  }
  return inTransaction(async (tx) => {
    const q = tx as unknown as typeof db;
    await q.execute(sql`SELECT pg_advisory_xact_lock(${48_210_000 + page.id})`);
    const [fresh] = await q.select().from(bookingPages).where(eq(bookingPages.id, page.id)).limit(1);
    if (!fresh?.on) return { ok: false, status: 404, message: "This booking page isn't on." } as Pick;
    const busy = [...busyOf(fresh), ...(await bookedSpans(fresh.id, exceptId, q))];
    const len = fresh.length * MIN;
    const open = openSlots(rulesOf(fresh), busy, Date.now(), start, start + 1);
    if (!open.includes(start)) return { ok: false, status: 409, message: TAKEN } as Pick;
    const row = await write(q, new Date(start + len).toISOString());
    return { ok: true, row } as Pick;
  });
}

/**
 * The creator's booking page link while the page is on, else "" (29 Nov: "Include my booking page" on a guest invite).
 * Read only: it never makes a page or a handle, unlike GET /api/host/booking. No handle yet means no link.
 */
export async function bookingLinkIfOn(email: string): Promise<string> {
  const e = norm(email);
  if (!e) return "";
  await schemaIsReady();
  const [p] = await db.select({ on: bookingPages.on }).from(bookingPages).where(eq(bookingPages.email, e)).limit(1);
  if (!p?.on) return "";
  const handle = await liveHandleOf(e, false);
  return handle ? `${ORIGIN}/${handle}/book` : "";
}

// ---------------------------------------------------------------------------------------------------------------

export function registerBooking(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler) {
  const me = (req: Request) => norm(getSessionEmail(req));

  // ---- The emails' switch: on once Andrew approved the text (29 Nov: "Yes, switch them on") ----------------
  app.get("/api/admin/booking/mail", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ on: await mailOn() });
  });
  app.put("/api/admin/booking/mail", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (typeof req.body?.on !== "boolean") return res.status(400).json({ message: "On or off?" });
    await storage.setSetting("booking:mail", req.body.on ? "on" : "off");
    res.json({ on: await mailOn() });
  });

  // ---- The creator's settings -------------------------------------------------------------------------------
  app.get("/api/host/booking", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const p = await pageOf(me(req));
    res.json(await setupFor(p));
  });

  app.put("/api/host/booking", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const p = await pageOf(me(req));
    const b = req.body ?? {};
    const patch: Partial<BookingPageRow> = { updatedAt: now() };
    if (b.on !== undefined) patch.on = b.on === true;
    if (b.tz !== undefined) {
      if (!validZone(b.tz)) return res.status(400).json({ message: "Pick your time zone from the list." });
      patch.tz = b.tz;
    }
    if (b.hours !== undefined) {
      const h = checkHours(b.hours);
      if ("message" in h) return res.status(400).json({ message: h.message });
      patch.hours = JSON.stringify(h.hours);
    }
    // The page's own title and picture. They change this page only, never the profile.
    if (b.title !== undefined) {
      const title = cleanBookingTitle(b.title);
      if (title.length > BOOKING_TITLE_MAX) return res.status(400).json({ message: `Keep your title to ${BOOKING_TITLE_MAX} letters.` });
      patch.title = title;
    }
    if (b.imageUrl !== undefined) {
      const url = String(b.imageUrl ?? "");
      if (url && url !== p.imageUrl && !ownPicture(p.id, url)) return res.status(400).json({ message: "That picture didn't come through. Upload it again." });
      patch.imageUrl = url;
    }
    const pickFrom = (v: unknown, list: readonly number[], msg: string) => {
      const n = Number(v);
      if (!list.includes(n)) throw Object.assign(new Error(msg), { status: 400 });
      return n;
    };
    try {
      if (b.length !== undefined) patch.length = pickFrom(b.length, LENGTHS, "Pick 15, 30, 45 or 60 minutes.");
      if (b.gap !== undefined) patch.gap = pickFrom(b.gap, GAPS, "Pick a gap from the list.");
      if (b.noticeHours !== undefined) patch.noticeHours = pickFrom(b.noticeHours, NOTICE_HOURS, "Pick how far ahead from the list.");
      if (b.daysAhead !== undefined) patch.daysAhead = pickFrom(b.daysAhead, DAYS_AHEAD, "Pick how many days ahead from the list.");
    } catch (err) {
      return res.status(400).json({ message: (err as Error).message });
    }
    const [row] = await db.update(bookingPages).set(patch).where(eq(bookingPages.id, p.id)).returning();
    // A wider window or a new zone needs the busy times for it.
    if (row.calBox && (patch.daysAhead || patch.tz)) await refreshCalendar(row).catch(() => undefined);
    res.json(await setupFor(row));
  });

  // A picture for the page, square. It's only stored here: the page shows it once they press Save.
  app.post("/api/host/booking/image", requireHostSession, picture.single("file"), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.file) return res.status(400).json({ message: "Choose a picture." });
    await schemaIsReady();
    const p = await pageOf(me(req));
    let img: Buffer;
    try {
      img = await sharp(req.file.buffer).rotate().resize(800, 800, { fit: "cover", position: "attention" }).flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
    } catch {
      return res.status(400).json({ message: "We couldn't read that picture. Try a JPG or PNG." });
    }
    try {
      res.json({ url: await uploadPhoto(`booking/${p.id}-${crypto.randomBytes(12).toString("hex")}.jpg`, img, "image/jpeg") });
    } catch (err) {
      console.error(`Booking page ${p.id}: picture not stored: ${(err as Error).message}`);
      res.status(502).json({ message: "We couldn't save that picture. Try again in a minute." });
    }
  });

  app.post("/api/host/booking/calendar", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const p = await pageOf(me(req));
    const got = calendarAddress(String(req.body?.address ?? ""));
    if (!got) return res.status(400).json({ message: "That's not a calendar address. In Google Calendar it's Settings, your calendar, Secret address in iCal format." });
    let text: string;
    try {
      text = await fetchIcs(got.url);
    } catch (err) {
      const msg = (err as Error).message;
      return res.status(400).json({ message: msg === "That's not a calendar address." ? "That's not a calendar address. In Google Calendar it's Settings, your calendar, Secret address in iCal format." : "We couldn't open that calendar. Check the address and try again." });
    }
    const t = Date.now();
    let busy: Span[];
    try { busy = busyFromIcs(text, t - DAY, t + (p.daysAhead + 2) * DAY, p.tz); } catch { return res.status(400).json({ message: "We couldn't read that calendar. Check the address and try again." }); }
    const [row] = await db.update(bookingPages).set({ calKind: got.kind, calBox: seal(got.url), calCheckedAt: new Date(t).toISOString(), calError: "", busy: JSON.stringify(busy), updatedAt: now() }).where(eq(bookingPages.id, p.id)).returning();
    res.json(await setupFor(row));
  });

  app.delete("/api/host/booking/calendar", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const p = await pageOf(me(req));
    const [row] = await db.update(bookingPages).set({ calKind: "", calBox: "", calCheckedAt: "", calError: "", busy: "[]", updatedAt: now() }).where(eq(bookingPages.id, p.id)).returning();
    res.json(await setupFor(row));
  });

  app.post("/api/host/booking/:id/cancel", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const p = await pageOf(me(req));
    const [b] = await db.update(bookings).set({ status: "cancelled", cancelledBy: "host", sequence: sql`${bookings.sequence} + 1`, updatedAt: now() })
      .where(and(eq(bookings.id, Number(req.params.id)), eq(bookings.pageId, p.id), eq(bookings.status, "booked"))).returning();
    if (!b) return res.status(404).json({ message: "That booking isn't there any more." });
    await inviteTime(b, p.tz);
    await tellBoth("cancelled", b, p, await liveHandleOf(p.email));
    res.json(await setupFor(p));
  });

  // ---- The public page ----------------------------------------------------------------------------------------
  app.get("/api/book/:handle", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const owner = await ownerOf(String(req.params.handle));
    const [p] = owner ? await db.select().from(bookingPages).where(eq(bookingPages.email, owner.email)).limit(1) : [];
    if (!owner || !p?.on) return res.status(404).json({ message: "This booking page isn't on." });
    const tz = validZone(req.query.tz) ? String(req.query.tz) : p.tz;
    const today = partsInZone(new Date(), tz).date;
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month ?? "")) ? String(req.query.month) : today.slice(0, 7);
    const win = monthWindow(month, tz);
    if (!win) return res.status(400).json({ message: "Pick a month." });
    // A booking being moved doesn't block its own time (?except=<token>).
    const except = typeof req.query.except === "string" ? (await db.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.token, req.query.except), eq(bookings.pageId, p.id))).limit(1))[0]?.id ?? 0 : 0;
    const busy = [...busyOf(p), ...(await bookedSpans(p.id, except))];
    const t = Date.now();
    const slots = openSlots(rulesOf(p), busy, t, win[0], win[1]);
    const ahead = openSlots(rulesOf(p), busy, t, t, t + p.daysAhead * DAY);
    const who = await whoIs(p.email), look = lookOf(p, who);
    // ?invite=<token> from the host's guest invite: their name for the form, and whether it's booked already.
    const inv = await inviteByToken(req.query.invite, p.email);
    const invite = inv ? { guestName: inv.guestName, booked: !!(await activeBookingOf(inv.id)) } : null;
    const out: OpenSlots = { handle: owner.handle, name: who.name, show: who.show, title: look.title, photo: look.photo || null, length: p.length, hostTz: p.tz, tz, month, days: byGuestDay(slots, tz), firstOpen: ahead.length ? partsInZone(new Date(ahead[0]), tz).date : null, bookedOut: ahead.length === 0, invite };
    res.json(out);
  });

  app.post("/api/book/:handle", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const owner = await ownerOf(String(req.params.handle));
    const [p] = owner ? await db.select().from(bookingPages).where(eq(bookingPages.email, owner.email)).limit(1) : [];
    if (!owner || !p?.on) return res.status(404).json({ message: "This booking page isn't on." });
    const b = req.body ?? {};
    const name = str(b.name, 80), email = norm(b.email).slice(0, 200), note = String(b.note ?? "").trim().slice(0, 1000);
    if (!name) return res.status(400).json({ message: "Your name, please.", field: "name" });
    if (!EMAIL.test(email)) return res.status(400).json({ message: "That email doesn't look right.", field: "email" });
    if (email === p.email) return res.status(400).json({ message: "That's the host's own email. Use yours.", field: "email" });
    const guestTz = validZone(b.tz) ? b.tz : p.tz;
    // From a guest invite (this host's only; anything else books as a plain booking). One time per invite: a second
    // go is pointed at the confirmation, where they can move it.
    const inv = await inviteByToken(b.invite, p.email);
    if (inv && (await activeBookingOf(inv.id))) return res.status(409).json({ message: "You already have a time booked. To change it, use the link in your confirmation email." });
    const got = await claim(p, String(b.start ?? ""), async (q, end) => {
      const [row] = await q.insert(bookings).values({ pageId: p.id, hostEmail: p.email, token: crypto.randomBytes(18).toString("base64url"), start: new Date(Date.parse(String(b.start))).toISOString(), end, guestName: name, guestEmail: email, note, guestTz, inviteId: inv?.id ?? 0, createdAt: now() }).returning();
      return row;
    });
    if (!got.ok) return res.status(got.status).json({ message: got.message });
    await inviteTime(got.row, p.tz);
    await tellBoth("booked", got.row, p, owner.handle).catch((err: Error) => console.error(`Booking ${got.row.id}: emails failed: ${err.message}`));
    res.status(201).json({ booking: guestView(got.row, owner.handle, await whoIs(p.email), inv) });
  });

  // ---- A guest's own booking, by its token ----------------------------------------------------------------------
  const byToken = async (token: string) => {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
    const [b] = await db.select().from(bookings).where(eq(bookings.token, token)).limit(1);
    if (!b) return null;
    const [p] = await db.select().from(bookingPages).where(eq(bookingPages.id, b.pageId)).limit(1);
    if (!p) return null;
    return { b, p, handle: await liveHandleOf(p.email) };
  };

  app.get("/api/booking/:token", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const got = await byToken(String(req.params.token));
    if (!got) return res.status(404).json({ message: "We couldn't find that booking." });
    res.json(guestView(got.b, got.handle, await whoIs(got.p.email), await inviteById(got.b.inviteId)));
  });

  app.get("/api/booking/:token/invite.ics", async (req, res) => {
    await schemaIsReady();
    const got = await byToken(String(req.params.token).replace(/\.ics$/, ""));
    if (!got) return res.status(404).send("We couldn't find that booking.");
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="invite.ics"');
    res.setHeader("Cache-Control", "no-store");
    res.send(inviteIcs(got.b, await whoIs(got.p.email), got.handle, got.b.status === "cancelled" ? "CANCEL" : "PUBLISH", await pendingQuestionsUrl(got.b)));
  });

  app.post("/api/booking/:token/reschedule", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const got = await byToken(String(req.params.token));
    if (!got) return res.status(404).json({ message: "We couldn't find that booking." });
    if (got.b.status !== "booked") return res.status(409).json({ message: "This booking is cancelled. Book a new time instead." });
    if (Date.parse(got.b.start) < Date.now()) return res.status(409).json({ message: "This meeting has already started." });
    const guestTz = validZone(req.body?.tz) ? req.body.tz : got.b.guestTz;
    const start = String(req.body?.start ?? "");
    const moved = await claim(got.p, start, async (q, end) => {
      const [row] = await q.update(bookings).set({ start: new Date(Date.parse(start)).toISOString(), end, guestTz, sequence: sql`${bookings.sequence} + 1`, updatedAt: now() })
        .where(and(eq(bookings.id, got.b.id), eq(bookings.status, "booked"))).returning();
      return row;
    }, got.b.id);
    if (!moved.ok) return res.status(moved.status).json({ message: moved.message });
    await inviteTime(moved.row, got.p.tz);
    await tellBoth("moved", moved.row, got.p, got.handle).catch((err: Error) => console.error(`Booking ${moved.row.id}: emails failed: ${err.message}`));
    res.json(guestView(moved.row, got.handle, await whoIs(got.p.email), await inviteById(moved.row.inviteId)));
  });

  app.post("/api/booking/:token/cancel", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const got = await byToken(String(req.params.token));
    if (!got) return res.status(404).json({ message: "We couldn't find that booking." });
    if (got.b.status === "cancelled") return res.json(guestView(got.b, got.handle, await whoIs(got.p.email), await inviteById(got.b.inviteId)));
    const [b] = await db.update(bookings).set({ status: "cancelled", cancelledBy: "guest", sequence: sql`${bookings.sequence} + 1`, updatedAt: now() })
      .where(and(eq(bookings.id, got.b.id), eq(bookings.status, "booked"))).returning();
    if (b) await inviteTime(b, got.p.tz);
    if (b) await tellBoth("cancelled", b, got.p, got.handle).catch((err: Error) => console.error(`Booking ${b.id}: emails failed: ${err.message}`));
    res.json(guestView(b ?? got.b, got.handle, await whoIs(got.p.email), await inviteById((b ?? got.b).inviteId)));
  });

  // ---- Link previews: Slack, iMessage, Facebook, LinkedIn, X ----------------------------------------------------
  // Only the preview robots come here (vercel.json sends their user agents). A page with its own title or picture shows
  // them; any other page keeps the site's usual card, as before.
  const customPage = async (handle: string) => {
    const owner = await ownerOf(handle);
    const [p] = owner ? await db.select().from(bookingPages).where(eq(bookingPages.email, owner.email)).limit(1) : [];
    return owner && p?.on && (p.title || p.imageUrl) ? { handle: owner.handle, p } : null;
  };
  app.get("/og/book/:handle.jpg", async (req, res) => {
    await schemaIsReady();
    const got = await customPage(String(req.params.handle));
    if (!got) return res.status(404).end();
    const who = await whoIs(got.p.email), look = lookOf(got.p, who);
    const jpg = await buildShareCard({ podcastName: look.title, hostName: "", subline: `with ${who.name}`, whenLabel: "Pick a time", photoUrl: look.photo || undefined, eyebrow: "Virtual meeting", footer: `militaryvoices.io/${got.handle}/book` }, "wide");
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=3600");
    res.end(jpg);
  });
  app.get("/:handle/book", async (req, res, next) => {
    if (!PREVIEW_BOT.test(String(req.get("user-agent") ?? ""))) return next();
    await schemaIsReady();
    const got = await customPage(String(req.params.handle)).catch(() => null);
    if (!got) {
      if (!process.env.VERCEL) return next();
      const html = await fetch(`https://${req.get("host")}/index.html`).then((r) => (r.ok ? r.text() : "")).catch(() => "");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(html || "<!doctype html><title>MilitaryVoices.io</title>");
    }
    const who = await whoIs(got.p.email), look = lookOf(got.p, who);
    const title = escHtml(look.title), desc = escHtml(`Pick a time with ${who.name}. ${got.p.length} minutes, virtual.`);
    const url = `${ORIGIN}/${got.handle}/book`, img = `${ORIGIN}/og/book/${got.handle}.jpg?v=${encodeURIComponent(got.p.updatedAt)}`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=600");
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>${title}</title><meta name="description" content="${desc}" /><meta property="og:type" content="website" /><meta property="og:site_name" content="MilitaryVoices.io" /><meta property="og:title" content="${title}" /><meta property="og:description" content="${desc}" /><meta property="og:url" content="${url}" /><meta property="og:image" content="${img}" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta name="twitter:card" content="summary_large_image" /><meta name="twitter:title" content="${title}" /><meta name="twitter:description" content="${desc}" /><meta name="twitter:image" content="${img}" /></head><body><h1>${title}</h1><p>${desc}</p></body></html>`);
  });

  // ---- /<handle>/meet: always the host's current Studio guest link -------------------------------------------
  // On Vercel this path is rewritten to the API (vercel.json, 17 Dec: booking emails' "Open the Studio" link 404'd since
  // 29 Nov), where next() has no app behind it, so a handle we don't know gets the app's own page, as a 404.
  app.get("/:handle/meet", async (req, res, next) => {
    const owner = await ownerOf(String(req.params.handle)).catch(() => null);
    const link = owner ? await roomInviteLink(owner.email).catch(() => "") : "";
    res.setHeader("Cache-Control", "no-store");
    if (link) return res.redirect(302, link);
    if (!process.env.VERCEL) return next();
    const html = await fetch(`https://${req.get("host")}/index.html`).then((r) => (r.ok ? r.text() : "")).catch(() => "");
    res.status(404).setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(html || "<!doctype html><title>MilitaryVoices.io</title><p>This link isn't set up yet.</p>");
  });

  // ---- Every 5 minutes: read the calendars that are due ---------------------------------------------------------
  app.get("/api/cron/booking-calendars", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== secret) return res.status(401).json({ message: "Not authorised." });
    await schemaIsReady();
    const due = new Date(Date.now() - STALE_MS).toISOString();
    const rows = await db.select().from(bookingPages).where(and(eq(bookingPages.on, true), ne(bookingPages.calBox, ""), lt(bookingPages.calCheckedAt, due))).orderBy(asc(bookingPages.calCheckedAt)).limit(40);
    let ok = 0, failed = 0;
    for (let i = 0; i < rows.length; i += 5) {
      const got = await Promise.all(rows.slice(i, i + 5).map((r) => refreshCalendar(r).catch(() => "failed")));
      for (const g of got) g ? failed++ : ok++;
    }
    res.json({ checked: rows.length, ok, failed });
  });
}

// Exposed for the tests.
export const _test = { merge, ownerOf };
