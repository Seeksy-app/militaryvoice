// Send us a recording (27 Nov 2026, Andrew: "put a place where he can put the link of the show and the password").
//
// A podcaster pastes a share link (Zoom, Dropbox, Google Drive, anything) for one of their shows, with an optional
// passcode and note. The link and passcode are stored sealed (AES-256-GCM, the share-login key), never in plain text,
// never in a log line or an email; Slack hears which show sent one, not the link. An admin reads it on /admin-logins
// (reveal answers with res.send, which the JSON logger doesn't capture), marks it Picked up, then In your Library,
// which forgets the link and passcode. Delete wipes the whole row. No automatic downloads.
import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { slackNote } from "./slack.js";
import { seal, open } from "./shareLogin.js";
import { signedRecordingUrl } from "./recordingStorage.js";
import { hostedEpisodes, hostedShows, siteSettings } from "../shared/schema.js";

const PREFIX = "recin:";
const str = (v: unknown, n: number) => (typeof v === "string" ? v : "").trim().slice(0, n);
const ID = /^[A-Za-z0-9_-]{20,40}$/;

export type RecordingInStatus = "sent" | "picked" | "library";
interface Row {
  email: string;
  showId: number;
  showTitle: string;
  /** Where the link points (zoom.us, dropbox.com…), so the lists can say what it is without the link. */
  site: string;
  note: string;
  /** When they want it out, YYYY-MM-DD, or "". */
  publishDate?: string;
  hasPasscode: boolean;
  status: RecordingInStatus;
  createdAt: string;
  pickedAt?: string;
  libraryAt?: string;
  revealedAt?: string;
  /** iv.tag.ciphertext of {link, passcode}; gone once it's in their Library. */
  box?: string;
  /** Who was on it (18 Dec 2026, Andrew via PM): optional, and with it an optional photo in their own storage (show-assets). */
  guestName?: string;
  guestPhotoKey?: string;
  /** The Library recording it became, once the team marks it in their Library. */
  recordingId?: number;
}

const PHOTO_KEY = /^show-assets\/[\w.-]+$/;
const GUEST = "recguest:";
/**
 * The guest a sent-in recording came with, once it's in the Library (18 Dec 2026): the voiced edit's card and its
 * {guest}/{story} words use it, so nobody types the guest again. The package, the Pōstify editor and Admin read it.
 */
export async function guestForRecording(recordingId: number): Promise<{ name: string; photoKey?: string } | null> {
  if (!Number.isInteger(recordingId) || recordingId <= 0) return null;
  try {
    const g = JSON.parse((await storage.getSetting(GUEST + recordingId)) || "null") as { name?: string; photoKey?: string } | null;
    return g?.name?.trim() ? { name: g.name.trim(), ...(g.photoKey && PHOTO_KEY.test(g.photoKey) ? { photoKey: g.photoKey } : {}) } : null;
  } catch { return null; }
}

/** A pasted share link: http(s) only, no spaces. Returns the cleaned link and its site, or null. */
export function checkLink(raw: string): { link: string; site: string } | null {
  const v = raw.trim();
  if (!v || v.length > 1000 || /\s/.test(v)) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(v) ? v : `https://${v}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".")) return null;
    return { link: u.toString(), site: u.hostname.replace(/^www\./, "").toLowerCase() };
  } catch {
    return null;
  }
}

const DAY = 86_400_000;
/** A calendar day in New York, where most of our shows publish from. */
const nyDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/**
 * The show's next release day, when it keeps a steady rhythm (Andrew, 27 Nov: "if we already have it, just put it
 * in there"). From the last episodes' days: at least three gaps, all within 15% (a day at least) of their median, which
 * runs from 6 to 35 days, and no more than three missed since. The next day after `today` on that rhythm, counting on from the newest (a scheduled one too).
 * No steady rhythm, no date.
 */
export function nextInRhythm(days: string[], today: string): string {
  const t = Array.from(new Set(days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort().slice(-6).map((d) => Date.parse(`${d}T12:00:00Z`));
  if (t.length < 4) return "";
  const gaps = t.slice(1).map((v, i) => Math.round((v - t[i]) / DAY));
  const m = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  if (m < 6 || m > 35 || gaps.some((g) => Math.abs(g - m) > Math.max(1, m * 0.15))) return "";
  const end = Date.parse(`${today}T12:00:00Z`);
  // A show that has gone quiet (three missed releases) has no rhythm to go on.
  if (end - t[t.length - 1] > 3 * m * DAY) return "";
  let next = t[t.length - 1] + m * DAY;
  while (next <= end) next += m * DAY;
  return new Date(next).toISOString().slice(0, 10);
}
async function suggestedDate(showId: number): Promise<string> {
  const eps = await db.select({ status: hostedEpisodes.status, publishedAt: hostedEpisodes.publishedAt, episodeType: hostedEpisodes.episodeType }).from(hostedEpisodes).where(eq(hostedEpisodes.showId, showId));
  const days = eps.filter((e) => e.status === "published" && e.episodeType === "full" && e.publishedAt).map((e) => nyDay(Date.parse(e.publishedAt))).filter((d) => d !== "Invalid Date");
  return nextInRhythm(days, nyDay(Date.now()));
}

async function load(id: string): Promise<Row | null> {
  if (!ID.test(id)) return null;
  const raw = await storage.getSetting(PREFIX + id);
  try { return raw ? (JSON.parse(raw) as Row) : null; } catch { return null; }
}
const save = (id: string, r: Row) => storage.setSetting(PREFIX + id, JSON.stringify(r));
async function all(): Promise<(Row & { id: string })[]> {
  const rows = await db.select().from(siteSettings).where(like(siteSettings.key, `${PREFIX}%`));
  return rows
    .flatMap((row) => { try { return [{ ...(JSON.parse(row.value) as Row), id: row.key.slice(PREFIX.length) }]; } catch { return []; } })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
/** What the podcaster sees of one: never the link or the passcode. */
const mineView = (r: Row & { id: string }) => ({ id: r.id, showId: r.showId, site: r.site, note: r.note, publishDate: r.publishDate ?? "", guestName: r.guestName ?? "", hasGuestPhoto: !!r.guestPhotoKey, status: r.status, createdAt: r.createdAt });

/** In their Library (18 Dec 2026): starts post-production on a voiced-production account; says what happened, or "". */
type OnLibrary = (recordingId: number, showTitle: string) => Promise<string>;

export function registerRecordingIn(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler, onLibrary?: OnLibrary): void {
  const me = (req: Parameters<RequestHandler>[0]) => (getSessionEmail(req) ?? "").trim().toLowerCase();

  // ── The podcaster's side ───────────────────────────────────────────────
  app.get("/api/host/recordings-in", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = me(req);
    const showId = Number(req.query.showId) || 0;
    const rows = (await all()).filter((r) => r.email === email && (!showId || r.showId === showId)).slice(0, 20);
    // The date box starts on the show's next release day, when it has a steady rhythm.
    let nextDate = "";
    if (showId) {
      const [show] = await db.select({ id: hostedShows.id }).from(hostedShows).where(and(eq(hostedShows.id, showId), eq(hostedShows.email, email))).limit(1);
      if (show) nextDate = await suggestedDate(show.id).catch(() => "");
    }
    // From the Library (no show given): their shows, each with its next release day, so the form can ask which.
    const shows = showId ? [] : await Promise.all(
      (await db.select({ id: hostedShows.id, title: hostedShows.title, archivedAt: hostedShows.archivedAt }).from(hostedShows).where(eq(hostedShows.email, email)))
        .filter((x) => !x.archivedAt)
        .map(async (x) => ({ id: x.id, title: x.title || "Untitled show", nextDate: await suggestedDate(x.id).catch(() => "") })),
    );
    // guest: this server takes guestName + guestPhotoKey (18 Dec 2026); the dialog shows its Guest row only when it's here.
    res.json({ sent: rows.map(mineView), nextDate, shows, guest: true });
  });

  app.post("/api/host/recordings-in", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = me(req);
    if (!email) return res.status(401).json({ message: "Please sign in again." });
    // No show (0) is fine from the Library: someone not hosting with us yet, or a recording that isn't for a show.
    const showId = Number(req.body?.showId) || 0;
    const [show] = showId ? await db.select().from(hostedShows).where(and(eq(hostedShows.id, showId), eq(hostedShows.email, email))).limit(1) : [null];
    if (showId && !show) return res.status(404).json({ message: "We couldn't find that show." });
    const checked = checkLink(str(req.body?.link, 1200));
    if (!checked) return res.status(400).json({ message: "Paste the full share link, starting with https://" });
    const passcode = str(req.body?.passcode, 200);
    const note = str(req.body?.note, 300);
    const publishDate = str(req.body?.publishDate, 10);
    if (publishDate && (!/^\d{4}-\d{2}-\d{2}$/.test(publishDate) || !Number.isFinite(Date.parse(publishDate)))) return res.status(400).json({ message: "Pick the publish date from the calendar." });
    // The guest (optional): a name, and a photo they uploaded first through /api/host/assets/upload-url. A photo needs a name.
    const guestName = str(req.body?.guestName, 120);
    const rawKey = str(req.body?.guestPhotoKey, 200);
    if (rawKey && !PHOTO_KEY.test(rawKey)) return res.status(400).json({ message: "That photo didn't upload. Try adding it again." });
    if (rawKey && !guestName) return res.status(400).json({ message: "Add the guest's name to go with the photo." });
    if (rawKey) {
      const ok = await fetch(await signedRecordingUrl(rawKey, 300), { method: "HEAD" }).then((r) => r.ok, () => false);
      if (!ok) return res.status(400).json({ message: "That photo didn't upload. Try adding it again." });
    }
    const mine = (await all()).filter((r) => r.email === email);
    const today = new Date().toISOString().slice(0, 10);
    if (mine.filter((r) => r.createdAt.startsWith(today)).length >= 20) return res.status(429).json({ message: "That's a lot for one day. Please write to us and we'll help." });
    let box: string;
    try {
      box = seal(JSON.stringify({ link: checked.link, passcode }));
    } catch {
      return res.status(503).json({ message: "We can't take this right now. Please write to hello@militaryvoices.ai and we'll find another way." });
    }
    const id = crypto.randomBytes(18).toString("base64url");
    const row: Row = { email, showId: show?.id ?? 0, showTitle: show ? show.title || "Untitled show" : "", site: checked.site, note, publishDate, hasPasscode: !!passcode, status: "sent", createdAt: new Date().toISOString(), box, ...(guestName ? { guestName } : {}), ...(rawKey ? { guestPhotoKey: rawKey } : {}) };
    await save(id, row);
    // The team hears which show and where the link points, never the link or the passcode.
    void slackNote(
      `:inbox_tray: ${row.showTitle || "No show"} (${email}) sent a recording: a ${checked.site} link${passcode ? " with a passcode" : ""}.${publishDate ? ` Publish date: ${publishDate}.` : " No publish date given."}${guestName ? ` Guest: ${guestName}${rawKey ? " (with a photo)" : ""}.` : ""}${note ? ` Note: ${note}` : ""}`,
      { label: "Open recordings sent in", url: "/admin-logins" },
    );
    res.json(mineView({ ...row, id }));
  });

  // ── The team's side ────────────────────────────────────────────────────
  app.get("/api/admin/recordings-in", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    // The guest's photo as a short-lived link for the thumbnail.
    res.json(await Promise.all((await all()).map(async ({ box, ...r }) => ({ ...r, stored: !!box, guestPhotoUrl: r.guestPhotoKey ? await signedRecordingUrl(r.guestPhotoKey, 3600).catch(() => "") : "" }))));
  });

  // The link and passcode. res.send, not res.json: the JSON logger writes every json answer to the server log.
  app.get("/api/admin/recordings-in/:id/reveal", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const id = String(req.params.id ?? "");
    const r = await load(id);
    if (!r?.box) return res.status(404).json({ message: "The link isn't stored any more." });
    try {
      const plain = open(r.box);
      r.revealedAt = new Date().toISOString();
      await save(id, r);
      res.type("application/json").send(plain);
    } catch {
      res.status(500).json({ message: "Couldn't open that one." });
    }
  });

  /** Picked up, then In your Library. In your Library forgets the link and passcode: nothing left to read. */
  app.post("/api/admin/recordings-in/:id/status", requireAdmin, async (req, res) => {
    const id = String(req.params.id ?? "");
    const r = await load(id);
    if (!r) return res.status(404).json({ message: "Not found." });
    const to = String(req.body?.status ?? "");
    if (to !== "sent" && to !== "picked" && to !== "library") return res.status(400).json({ message: "Status is sent, picked or library." });
    // In their Library, with the Library # it became (optional): the guest it was sent with carries onto that recording.
    const recId = Number(req.body?.recordingId) || 0;
    if (to === "library" && recId) {
      const rec = await storage.getRecording(recId);
      if (!rec || rec.email.trim().toLowerCase() !== r.email) return res.status(400).json({ message: `Library #${recId} isn't one of their recordings.` });
      r.recordingId = recId;
      if (r.guestName) await storage.setSetting(GUEST + recId, JSON.stringify({ name: r.guestName, ...(r.guestPhotoKey ? { photoKey: r.guestPhotoKey } : {}) }));
    }
    r.status = to;
    const t = new Date().toISOString();
    if (to === "picked") r.pickedAt ||= t;
    if (to === "library") { r.pickedAt ||= t; r.libraryAt = t; delete r.box; }
    await save(id, r);
    // With its Library #, on an account with voiced production on, post-production starts by itself (once per recording).
    const started = to === "library" && recId && onLibrary ? await onLibrary(recId, r.showTitle).catch((err) => `couldn't start: ${(err as Error).message}`) : "";
    res.json({ ok: true, status: r.status, recordingId: r.recordingId ?? null, guestCarried: !!(r.recordingId && r.guestName), started });
  });

  app.delete("/api/admin/recordings-in/:id", requireAdmin, async (req, res) => {
    const id = String(req.params.id ?? "");
    if (!ID.test(id)) return res.status(400).json({ message: "Not one of ours." });
    await db.delete(siteSettings).where(eq(siteSettings.key, PREFIX + id));
    res.json({ ok: true });
  });
}
