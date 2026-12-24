// The booking page (29 Nov 2026, Andrew approved the mockup: "they all look good, A everywhere").
// A creator's own Calendly-style page at militaryvoices.io/<handle>/book: guests and sponsors pick a time the creator
// is free, both get the invite with the Studio link, and reminders go a day and an hour before.
//
// The creator's calendar comes in as a read-only address (Google's "Secret address in iCal format", an Outlook ICS
// link or an Apple public calendar), never OAuth. We keep only when they're busy, never what the events are.
// The slot maths lives here so the server and its tests share one copy.
import { partsInZone, zonedToUtc } from "./studioSchedule.js";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];
export type DayHours = { on: boolean; from: string; to: string };
export type WeekHours = Record<Day, DayHours>;

export const LENGTHS = [15, 30, 45, 60] as const;
export const GAPS = [0, 5, 10, 15, 30] as const;
export const NOTICE_HOURS = [0, 1, 2, 4, 8, 12, 24, 48] as const;
export const DAYS_AHEAD = [7, 14, 30, 60, 90] as const;
export type CalendarKind = "google" | "outlook" | "apple" | "ics";

/**
 * Saved booking-page settings a creator can reuse (GET/POST /api/host/booking/templates, PATCH/DELETE .../:id).
 * Applying one is a plain copy of these five fields onto PUT /api/host/booking; the calendar, time zone and link stay put.
 */
export interface BookingTemplate {
  id: number;
  name: string;
  hours: WeekHours;
  length: number;
  gap: number;
  noticeHours: number;
  daysAhead: number;
}
export const TEMPLATES_MAX = 10;
export const TEMPLATE_NAME_MAX = 60;

export const DEFAULT_HOURS: WeekHours = {
  mon: { on: true, from: "09:00", to: "17:00" },
  tue: { on: true, from: "09:00", to: "17:00" },
  wed: { on: true, from: "09:00", to: "17:00" },
  thu: { on: true, from: "09:00", to: "17:00" },
  fri: { on: true, from: "09:00", to: "17:00" },
  sat: { on: false, from: "09:00", to: "17:00" },
  sun: { on: false, from: "09:00", to: "17:00" },
};

/** The booking page's title until the host writes their own (Andrew, 24 Dec: "add option to change the title and image"). */
export const BOOKING_TITLE = "Book a time with me";
export const BOOKING_TITLE_MAX = 60;
/** A title as it's kept: one line, trimmed; "" when it's empty or the default, so the page keeps following the default. */
export function cleanBookingTitle(v: unknown): string {
  const t = (typeof v === "string" ? v : "").replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  return t === BOOKING_TITLE ? "" : t;
}

/**
 * Does a Social Bio Link's "Book a meeting" block point at their own booking page (militaryvoices.io/<handle>/book)?
 * Blocks saved before the site moved may still say militaryvoices.ai, so both count.
 */
export function isOwnBooking(url: string | undefined, handle: string): boolean {
  if (!url || !handle) return false;
  try {
    const u = new URL(url, "https://www.militaryvoices.io");
    return /^(?:www\.)?militaryvoices\.(?:io|ai)$/i.test(u.hostname) && u.pathname.replace(/\/+$/, "").toLowerCase() === `/${handle.toLowerCase()}/book`;
  } catch { return false; }
}

/** What we know of a creator's own booking page: still asking, it answered, it's switched off, or the ask itself failed. */
export type BookingAnswer = "waiting" | "open" | "off" | "failed";

/**
 * What a visitor gets from a "Book a meeting" block (24 Dec 2026: a block with no link, or whose booking page is off,
 * showed a heading that led nowhere). Only no link, or a page that says it's off, hides it for good. When the ask
 * fails, the button still goes to the booking page.
 *   hidden: nothing at all · link: another scheduler · days: their open days · button: just the way to their page
 */
export function meetingBlock(url: string | undefined, handle: string, booking: BookingAnswer): "hidden" | "link" | "days" | "button" {
  // The same rule the server keeps a link by (httpUrl in server/bioPage.ts): anything else is saved as no link.
  if (!/^https?:\/\/\S+$/i.test((url ?? "").trim())) return "hidden";
  if (!isOwnBooking(url, handle)) return "link";
  return booking === "open" ? "days" : booking === "failed" ? "button" : "hidden";
}

/** What the creator's settings screen reads (GET /api/host/booking). The calendar address itself never leaves the server. */
export interface BookingSetup {
  handle: string;
  url: string;
  on: boolean;
  calendar: { kind: CalendarKind; checkedAt: string | null; error: string | null } | null;
  tz: string;
  hours: WeekHours;
  length: number;
  gap: number;
  noticeHours: number;
  daysAhead: number;
  /** "" is the default title, and their profile picture. */
  title: string;
  imageUrl: string;
  /** For the preview: what the page shows of them. */
  host: { name: string; show: string; photo: string };
  upcoming: HostBooking[];
}
export interface HostBooking {
  id: number;
  start: string;
  end: string;
  guestName: string;
  guestEmail: string;
  note: string;
  status: BookingStatus;
}
export type BookingStatus = "booked" | "cancelled";

/** The public page (GET /api/book/:handle): days in the guest's zone, each slot a UTC instant the client formats. */
export interface OpenSlots {
  handle: string;
  name: string;
  show: string;
  /** The page's own title, or the default. */
  title: string;
  /** The page's own picture, else their profile picture. null when there's neither: the page draws initials, never a stock face. */
  photo: string | null;
  length: number;
  hostTz: string;
  tz: string;
  month: string;
  days: { date: string; slots: string[] }[];
  /** The first day with a slot from today on, so the page can open on the right month. */
  firstOpen: string | null;
  /** On, but no open time anywhere in the days-ahead window ("No open times right now"). */
  bookedOut: boolean;
  /**
   * The guest invite in ?invite=<token>, when it's this host's: the guest's name for the form, and whether that invite
   * already has a time booked. null for no token, someone else's, or an unknown one (the page then works as normal).
   */
  invite: { guestName: string; booked: boolean } | null;
}

/** A guest's booking (confirm and manage screens, the emails). */
export interface GuestBooking {
  token: string;
  handle: string;
  start: string;
  end: string;
  tz: string;
  hostName: string;
  show: string;
  status: BookingStatus;
  meetUrl: string;
  manageUrl: string;
  calendar: { google: string; outlook: string; ics: string };
  /**
   * Booked from a guest invite: its questions-and-photo form, next after booking (the same form as /guest-invite/<token>;
   * read and save it with GET/POST /api/public/guest-invite/<token>). done once they've answered. null otherwise.
   */
  questions: { token: string; url: string; done: boolean } | null;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const validZone = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
};

/** Their week, cleaned: anything missing or wrong is the default, an hour that ends before it starts is an error. */
export function checkHours(v: unknown): { hours: WeekHours } | { message: string } {
  if (!v || typeof v !== "object") return { message: "Your hours didn't come through. Try again." };
  const out = {} as WeekHours;
  const names: Record<Day, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
  for (const d of DAYS) {
    const x = (v as Record<string, unknown>)[d] as Partial<DayHours> | undefined;
    const from = typeof x?.from === "string" && HHMM.test(x.from) ? x.from : DEFAULT_HOURS[d].from;
    const to = typeof x?.to === "string" && (HHMM.test(x.to) || x.to === "24:00") ? x.to : DEFAULT_HOURS[d].to;
    const on = x?.on === true;
    if (on && to <= from) return { message: `${names[d]} ends before it starts.` };
    out[d] = { on, from, to };
  }
  return { hours: out };
}
export function parseHours(raw: string): WeekHours {
  try { const r = checkHours(JSON.parse(raw)); return "hours" in r ? r.hours : DEFAULT_HOURS; } catch { return DEFAULT_HOURS; }
}

export interface SlotRules {
  tz: string;
  hours: WeekHours;
  length: number;
  gap: number;
  noticeHours: number;
  daysAhead: number;
}
/** [startMs, endMs) */
export type Span = [number, number];

const MIN = 60_000;
const DAY_MS = 86_400_000;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dayOf = (date: string): Day => DAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7];

/**
 * Every open start from `fromMs` to `toMs`, as UTC ms. A slot is open when it sits inside that day's hours in the
 * creator's zone, starts after the minimum notice and inside the days-ahead window, and neither it nor the gap either
 * side touches a busy span (their calendar, or a booking here). Slots start on the length's own grid from the day's
 * first hour (30 min: 9:00, 9:30…), the way the mockup shows them.
 */
export function openSlots(r: SlotRules, busy: Span[], nowMs: number, fromMs: number, toMs: number): number[] {
  const earliest = nowMs + r.noticeHours * 60 * MIN;
  const latest = nowMs + r.daysAhead * DAY_MS;
  const lo = Math.max(fromMs, earliest);
  const hi = Math.min(toMs, latest);
  if (hi <= lo) return [];
  const len = r.length * MIN, gap = r.gap * MIN;
  const sorted = busy.filter(([s, e]) => e > lo - len - gap && s < hi + len + gap).sort((a, b) => a[0] - b[0]);
  const clash = (s: number, e: number) => sorted.some(([bs, be]) => bs < e + gap && be > s - gap);
  const out: number[] = [];
  // Walk the creator's calendar days that could touch the window (a day either side, for zones far from UTC).
  let day = addDays(partsInZone(new Date(lo), r.tz).date, -1);
  const lastDay = addDays(partsInZone(new Date(hi), r.tz).date, 1);
  for (let guard = 0; day <= lastDay && guard < 400; guard++, day = addDays(day, 1)) {
    const h = r.hours[dayOf(day)];
    if (!h?.on) continue;
    const startIso = zonedToUtc(day, h.from, r.tz);
    const endIso = h.to === "24:00" ? zonedToUtc(addDays(day, 1), "00:00", r.tz) : zonedToUtc(day, h.to, r.tz);
    if (!startIso || !endIso) continue;
    const ds = Date.parse(startIso), de = Date.parse(endIso);
    for (let s = ds; s + len <= de; s += len) {
      if (s < lo || s >= hi) continue;
      if (!clash(s, s + len)) out.push(s);
    }
  }
  return Array.from(new Set(out)).sort((a, b) => a - b);
}

/** Slots grouped by the guest's calendar day. */
export function byGuestDay(slots: number[], guestTz: string): { date: string; slots: string[] }[] {
  const m = new Map<string, string[]>();
  for (const s of slots) {
    const d = partsInZone(new Date(s), guestTz).date;
    (m.get(d) ?? m.set(d, []).get(d)!).push(new Date(s).toISOString());
  }
  return Array.from(m, ([date, slots]) => ({ date, slots })).sort((a, b) => a.date.localeCompare(b.date));
}

/** The first and last instant of a YYYY-MM month in a zone. */
export function monthWindow(month: string, tz: string): Span | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const first = `${month}-01`;
  const next = +m[2] === 12 ? `${+m[1] + 1}-01-01` : `${m[1]}-${String(+m[2] + 1).padStart(2, "0")}-01`;
  const a = zonedToUtc(first, "00:00", tz), b = zonedToUtc(next, "00:00", tz);
  return a && b ? [Date.parse(a), Date.parse(b)] : null;
}

/** What sort of address they pasted, for "Google Calendar connected". Only http(s) and webcal, never anything local. */
export function calendarAddress(raw: string): { url: string; kind: CalendarKind } | null {
  const v = String(raw ?? "").trim();
  if (!v || v.length > 2000 || /\s/.test(v)) return null;
  let u: URL;
  try { u = new URL(v.replace(/^webcals?:\/\//i, "https://")); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || host.endsWith(".local") || host.endsWith(".internal")) return null;
  u.protocol = "https:";
  const kind: CalendarKind = host === "calendar.google.com" ? "google"
    : /(^|\.)(outlook\.office365\.com|outlook\.live\.com|outlook\.office\.com)$/.test(host) ? "outlook"
    : /(^|\.)icloud\.com$/.test(host) ? "apple" : "ics";
  return { url: u.toString(), kind };
}
