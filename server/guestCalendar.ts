// Guest calendar (24 Dec 2026, Andrew via PM): every guest in one list, whichever way they came: an invitation the host
// sent, a booking on their booking page, or both. Host only, and the list is read only: it makes no page, link or row.
// The rules that join them are in shared/guestCalendar.ts.
import type { Express, RequestHandler } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { bookingPages, bookings } from "../shared/schema.js";
import { buildGuests, type GuestCalendar } from "../shared/guestCalendar.js";
import type { CalendarKind } from "../shared/booking.js";
import { db, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { ensure as ensureInvites, inviteView } from "./guestInvites.js";
import { scheduledFor } from "./scheduledRecordings.js";
import { guestStudiosOf } from "./studioSetups.js";
import { registerGuestStudio } from "./guestStudio.js";
import { liveHandleOf } from "./livePage.js";
import { guestPhotosFor } from "./guestPhotos.js";
import { guestPicksOf, registerGuestPicks } from "./guestPhotoPicks.js";

const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
/** Plenty for years of guests; the newest win. */
const MAX = 500;

export async function guestCalendarOf(emailIn: string): Promise<GuestCalendar> {
  const email = emailIn.trim().toLowerCase();
  await Promise.all([ensureInvites(), schemaIsReady()]);
  const [invites, booked, [page], scheduled, briefs, picks, studios] = await Promise.all([
    db.execute(sql`select * from guest_invites where owner_email=${email} order by id desc limit ${MAX}`).then(rows),
    db.select().from(bookings).where(and(eq(bookings.hostEmail, email), eq(bookings.status, "booked"))).orderBy(desc(bookings.start)).limit(MAX),
    db.select({ tz: bookingPages.tz, kind: bookingPages.calKind, box: bookingPages.calBox, error: bookingPages.calError }).from(bookingPages).where(eq(bookingPages.email, email)).limit(1),
    // Only for a coming guest's icons: without it the list still stands.
    scheduledFor(email).catch(() => []),
    db.execute(sql`select id, guest_email from guest_briefs where owner_email=${email} and guest_email<>'' and status<>'failed' order by id desc limit ${MAX}`).then(rows).catch(() => []),
    // The photos the host picked. Without them the list still stands.
    guestPicksOf(email).catch(() => []),
    guestStudiosOf(email).catch(() => []),
  ]);
  // Read only, so no handle is made for someone who has none yet.
  const handle = booked.length ? await liveHandleOf(email, false).catch(() => "") : "";
  const tz = page?.tz ?? "";
  return {
    tz,
    calendar: page?.box ? { kind: (page.kind || "ics") as CalendarKind, error: page.error ?? "" } : null,
    rows: buildGuests({
      now: Date.now(), tz, scheduled, invites: invites.map(inviteView), bookings: booked, picks, studios,
      briefs: briefs.map((b) => ({ id: Number(b.id), guestEmail: String(b.guest_email) })),
      moveUrl: (token) => (handle ? `/${handle}/book/b/${token}` : ""),
    }),
  };
}

export function registerGuestCalendar(app: Express, requireHostSession: RequestHandler) {
  app.get("/api/host/guest-calendar", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await guestCalendarOf(getSessionEmail(req) ?? ""));
  });
  /** The pictures we have for guests with no photo on their invitation, by row. After the list, so nothing waits on it. */
  app.get("/api/host/guest-calendar/photos", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = getSessionEmail(req) ?? "";
    try { res.json(await guestPhotosFor(email, (await guestCalendarOf(email)).rows)); } catch (e) {
      console.error("[guest photos] not looked up:", String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200));
      res.json({});
    }
  });
  registerGuestPicks(app, requireHostSession, guestCalendarOf);
  registerGuestStudio(app, requireHostSession, guestCalendarOf);
}
