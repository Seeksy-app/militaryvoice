// A reply to one of our guest booking emails (booking.ts: Booked, Moved, Tomorrow, In an hour, Cancelled). The writer is
// a guest on somebody's show, often with no account here, and Alex took one for a listener of MilitaryVoices Radio (PM,
// 24 Dec 2026). The guest's email carries the show's booking page (/<handle>/book, the host's copy never does), so the
// quoted part of their reply says whose show it is. Everything Alex learns from it is public: the show's name and page.
import { desc, eq, sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { bioPages, bookings } from "../shared/schema.js";
import { handleOk } from "../shared/bio.js";

export interface GuestReply {
  /** The show's address on our site, "" when the reply doesn't carry it. */
  handle: string;
  /** Their booking's own key, from the "Need to change it?" link. */
  token: string;
}

const LINK = /https?:\/\/(?:www\.)?militaryvoices?\.(?:io|ai)\/([a-z0-9][a-z0-9._-]{2,29})\/book(?:\/b\/([\w-]{8,64}))?(?![\w-])/gi;
/** "In an hour: <host>, Thursday, December 24, 2:00–2:30 PM ET". Not "New booking:", which only a host gets. */
const SUBJECT = /^(?:in an hour|tomorrow|booked|moved|cancelled): .+, (?:mon|tues|wednes|thurs|fri|satur|sun)day, [a-z]+ \d/i;

/** The host's own copy: "in your Studio" until 24 Dec; since then Where reads "Virtual" for both, and only the guest's says "Need to change it?". */
const hostCopy = (body: string) => /in your Studio/i.test(body) || (/Where: Virtual\b/i.test(body) && !/Need to change it\?/i.test(body));

/** Null when it isn't a reply to a guest booking email. `quoted`: what their mail carries under their own words. */
export function guestReplyOf(m: { subject: string; bodyText: string }, quoted: string): GuestReply | null {
  const ours = /^\s*(?:re|aw)\s*:/i.test(m.subject) && SUBJECT.test(m.subject.replace(/^\s*(?:(?:re|fwd?|aw)\s*:\s*)+/i, "").trim());
  // With our subject the link may sit anywhere (some mail apps don't mark the quote); without it, only in the quote.
  const links = Array.from((ours ? m.bodyText : quoted).matchAll(LINK)).filter((x) => handleOk(x[1].toLowerCase()));
  if (!links.length) return ours && !hostCopy(m.bodyText) ? { handle: "", token: "" } : null;
  const own = links.find((x) => x[2]) ?? links[0];
  return { handle: own[1].toLowerCase(), token: own[2] ?? "" };
}

export interface GuestShow { title: string; url: string }

/** The show they're a guest on, when its public page is up. `isHost`: the writer is the host, not a guest. */
export async function guestShowOf(r: GuestReply, fromEmail: string): Promise<{ show: GuestShow | null; isHost: boolean }> {
  await schemaIsReady();
  const none = { show: null, isHost: false };
  // The booking knows its host even after the show's address changes.
  const [b] = r.token ? await db.select({ host: bookings.hostEmail }).from(bookings).where(eq(bookings.token, r.token)).limit(1) : [];
  const [p] = b || !r.handle ? [] : await db.select({ email: bioPages.email }).from(bioPages).where(eq(bioPages.handle, r.handle)).limit(1);
  const host = (b?.host || p?.email || "").trim().toLowerCase();
  if (!host) return none;
  if (host === fromEmail.trim().toLowerCase()) return { show: null, isHost: true };
  const { showOf } = await import("./site.js");
  const { show, base } = await showOf(host);
  return { show: show?.title && base ? { title: show.title, url: base } : null, isHost: false };
}

/** The names this address booked with, newest first. */
export async function namesBookedBy(email: string): Promise<string[]> {
  await schemaIsReady();
  const e = email.trim().toLowerCase();
  if (!e) return [];
  const rows = await db.select({ name: bookings.guestName }).from(bookings).where(sql`lower(${bookings.guestEmail}) = ${e}`).orderBy(desc(bookings.id)).limit(3);
  return rows.map((r) => r.name);
}

/** What the drafter is told. Plain facts, then exactly what to say about the release and where to listen. */
export function guestReplyFacts(show: GuestShow | null): string {
  const who = "They are replying to our email about a time they booked to be a GUEST on somebody else's show. They may have no account here. Their message is most likely meant for the host. This comes from the email they quoted, so you may use it even though we can't confirm who sent it.";
  return show
    ? `${who}\nThe show: "${show.title}". Its page: ${show.url}\nIf they ask when their episode comes out, airs or goes live, or for a link to listen to or share: the host picks the release day and we don't know it, and once it's out it will be on the show's page. Say both, name the show, and give that page as the link. Never give or guess a date. Never point them anywhere else to listen.`
    : `${who}\nWe can't tell which show it is. If they ask anything about the show, their episode, when it comes out or where to listen, make "ack" an empty string.`;
}

/** Words about the episode itself, which Alex can't speak to when the show isn't known. */
export const ABOUT_THE_EPISODE = /\b(air(s|ed|ing)?|episodes?|release[sd]?|publish(es|ed)?|come[s]? out|go(es)? live|listen(ing)?|the show|your show)\b/i;
