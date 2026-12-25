// Saved setups for a host's own studio (Andrew, 24 Nov: "we need to have a library of stages… Choose setups", approved
// with the mockup). A setup is a named copy of the studio's look (scenes, Media, style) for one of their shows. The
// host picks one on "Choose a setup" before the camera check, or saves today's from the studio's Scenes ⋯. Using one,
// a template or a blank start replaces the studio's look; whatever was there is kept first as "Before <date>" unless
// it's already saved, so nothing is lost. Never while the studio is live or recording. Guests never see any of it.
import type { Express, Request, RequestHandler } from "express";
import crypto from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { addSession, closeSession, matchPast, sessionLines, type PastRecording, type Session } from "./studioSessions.js";
import { bookings, recordings } from "../shared/schema.js";
import { db, inTransaction, storage, schemaIsReady } from "./storage.js";
import { getSessionEmail } from "./session.js";
import { studioControl, studioEmailOf } from "./studioCohost.js";
import { assetsOf, clean, freshLook, getLook, saveLook, type Asset, type Look } from "./roomKit.js";
import { studioShow } from "./hostShows.js";
import { studioGuestPictures } from "./studioGuestPicture.js";
import { events, personalStudios, roomLooks, type PersonalStudioRow } from "../shared/schema.js";
import { freeName, templateById } from "../shared/studioTemplates.js";
import { adoptNotes, copyNotes, dropNotes, saveNotes, startNotes, startNotesIn } from "./studioNotes.js";
import { keptShows, nameRecording } from "./recordingShows.js";
import { deletedScripts, deleteScript, getIn, goodId, setIn, MAX_TEXT, restoreScript, saveOldList, saveScript, versionsOf, type Saved } from "./studioScripts.js";

// Since 28 Nov (Andrew: "Yes, build it" to exports/studios-mockup) each saved setup is a studio on the Studios page, with
// a status: a draft until it's recorded or goes live. Opening a template or a blank one makes its row straight away
// ("Untitled studio" until it's named), and the studio's look is copied back into the row it was opened from (the
// active one), so leaving never loses work. Nothing is ever deleted except by the host's own Delete.
type Status = "draft" | "recorded" | "live";
// Scheduling (Andrew, 28 Nov: "Yes, build both"): a studio can carry when it's next on, for "Up next" and "Coming up" on
// the Studios page. It only stores a time: nothing starts on its own and no YouTube broadcast is made.
type Kind = "live" | "recording";
type Setup = {
  id: string; name: string; showId: number | null; look: Omit<Look, "rev">; savedAt: string; usedAt: string; auto?: boolean; status?: Status;
  scheduledAt?: string; tz?: string; kind?: Kind; eventId?: number;
  /** When its scenes or Media last changed (usedAt also moves when it's only opened or goes live). */
  editedAt?: string;
  /** Its latest recording, so the Studios page can show a frame from it (UI/UX via PM, 30 Nov). The newest wins. */
  recordingId?: number;
  /** Each time it was really used (21 Dec): a Record or a Go live, newest first. See studioSessions.ts. */
  sessions?: Session[];
  /** Made for a guest from the Guest calendar (guestStudio.ts, 25 Dec). `follow`: its time is the guest's own, until the host sets one here. */
  guest?: GuestLink;
};
/** who: "i:12" the invitation, "b:5" a booking, as on the Guest calendar (GuestRow.who). */
export type GuestLink = { who: string[]; name: string; follow: boolean };
export type { Setup as SavedStudio };
const MAX = 60;
const UNTITLED = "Untitled studio";
const RANK: Record<Status, number> = { draft: 0, recorded: 1, live: 2 };
const key = (studioId: number) => `studio-setups:${studioId}`;
// The owner, or a co-host's host on the routes that let co-hosts in (studioCohost.ts).
const me = (req: Request) => studioEmailOf(req);
const now = () => new Date().toISOString();
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

async function studioOf(email: string): Promise<PersonalStudioRow | undefined> {
  await schemaIsReady();
  const [s] = await db.select().from(personalStudios).where(eq(personalStudios.ownerEmail, email)).limit(1);
  return s;
}
const parseAll = (raw: string | null | undefined): Setup[] => { try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? (v as Setup[]) : []; } catch { return []; } };
const readAll = async (studioId: number): Promise<Setup[]> => parseAll(await storage.getSetting(key(studioId)));
type Q = Parameters<typeof setIn>[0];
/** One write at a time to a host's saved studios. Inside, only `q` may be used, never `storage` or `db`. */
const oneWrite = async <T,>(studioId: number, fn: (q: Q) => Promise<T>): Promise<T> => inTransaction(async (tx) => {
  const q = tx as unknown as Q;
  await q.execute(sql`SELECT pg_advisory_xact_lock(48234, ${studioId})`);
  return fn(q);
});
/** Every save here sends the whole list as it read it. A guest's studio made in the meantime isn't on it, and stays: only the host's own Delete (`gone`) takes one off. */
const writeAll = (studioId: number, list: Setup[], gone = "") => oneWrite(studioId, async (q) => {
  const made = parseAll(await getIn(q, key(studioId))).filter((x) => x.guest && x.id !== gone && !list.some((y) => y.id === x.id));
  await setIn(q, key(studioId), JSON.stringify([...made, ...list].slice(0, MAX)));
});
/** The studio the room is in now: a setup id, "" when never set, "-" while switching or after its row was deleted. */
const activeKey = (studioId: number) => `studio-setup-active:${studioId}`;
const getActive = async (studioId: number) => ((await storage.getSetting(activeKey(studioId)).catch(() => null)) ?? "").trim();
const setActive = (studioId: number, id: string) => storage.setSetting(activeKey(studioId), id);
const lookAt = async (studioId: number) => (await db.select({ at: roomLooks.updatedAt }).from(roomLooks).where(eq(roomLooks.studioId, studioId)).limit(1))[0]?.at ?? "";

/** The saved studio the room is in ("" when none is open), and every saved one's id. Only reads. */
export async function openSetup(studioId: number): Promise<{ active: string; ids: string[] }> {
  const ids = (await readAll(studioId)).map((x) => x.id);
  const id = await getActive(studioId);
  return { active: ids.includes(id) ? id : "", ids };
}

/** Copies the studio's look now into its active row (its last change date too), so that row is always the latest. */
async function syncActive(studioId: number, cur?: Look): Promise<Setup[]> {
  const list = await readAll(studioId);
  const id = await getActive(studioId);
  const x = list.find((y) => y.id === id);
  if (!x) return list;
  const look = strip(cur ?? (await getLook(studioId)));
  if (!look.scenes.length || JSON.stringify(look) === JSON.stringify(x.look)) return list;
  const at = (await lookAt(studioId)) || now();
  const next = list.map((y) => (y.id === x.id ? { ...y, look, usedAt: at > y.usedAt ? at : y.usedAt, editedAt: at } : y));
  await writeAll(studioId, next);
  return next;
}

/**
 * Recorded or Live on the studio the room is in (called when a recording or Go live starts). A status only moves up:
 * a studio that went live stays Live after a later recording.
 */
export async function markStudioStatus(studioId: number, status: Exclude<Status, "draft">, recordingId?: number, otherRunning = false): Promise<void> {
  const list = await syncActive(studioId);
  const id = await getActive(studioId);
  const open = list.find((x) => x.id === id);
  if (!open) return;
  // Its first mark, as it starts: the recording takes the studio's name (never again after, so a rename stays).
  if (status === "recorded" && recordingId && !open.auto && !(open.sessions ?? []).some((y) => y.recordingId === recordingId)) {
    const [s] = await db.select().from(personalStudios).where(eq(personalStudios.id, studioId)).limit(1);
    if (s) await nameRecording(s, recordingId, open.name).catch((e: Error) => console.error("Naming a recording after its studio failed:", e.message));
  }
  const rec = recordingId ? { recordingId } : {};
  const at = now();
  await writeAll(studioId, list.map((x) => (x.id !== id ? x : { ...x, ...rec, ...(RANK[status] > RANK[x.status ?? "draft"] ? { status } : {}), sessions: addSession(x.sessions, status, at, recordingId, otherRunning), usedAt: at })));
}
/** Record or Go live stopped: the open line it started (no earlier than `since`) gets its end time. */
export async function endStudioSession(studioId: number, kind: Session["kind"], since: string, endedAt = now()): Promise<void> {
  const next = closeSession(await readAll(studioId), kind, since, endedAt);
  if (next) await writeAll(studioId, next);
}
const pastOf = (r: typeof recordings.$inferSelect): PastRecording => ({ id: r.id, title: r.title, status: r.status, durationSec: r.durationSec, startedAt: new Date(r.startedAt ?? 0).toISOString(), hidden: !!r.libraryHidden });
/** The show the studio is set to now (null for hosts with one show or none): setups are kept per show. */
const showOf = async (s: PersonalStudioRow) => (await studioShow(s.ownerEmail, s.id, s.name).catch(() => null))?.id ?? null;
const mine = (list: Setup[], show: number | null) => list.filter((x) => x.showId === null || show === null || x.showId === show);
const sameScenes = (a: Omit<Look, "rev">, b: Omit<Look, "rev">) => JSON.stringify(a.scenes) === JSON.stringify(b.scenes);
const strip = ({ rev: _rev, ...rest }: Look): Omit<Look, "rev"> => rest;

/** What a card needs: name, dates, counts, and the first scene for a small picture. */
const card = (x: Setup) => ({
  id: x.id, name: x.name, savedAt: x.savedAt, usedAt: x.usedAt, auto: !!x.auto, status: x.status ?? "draft",
  // Rows from before editedAt was kept: the later of saved and used, which is when syncActive last moved it.
  editedAt: x.editedAt ?? ((x.usedAt ?? "") > (x.savedAt ?? "") ? x.usedAt : x.savedAt),
  scheduledAt: x.scheduledAt ?? null, tz: x.tz ?? null, kind: x.kind ?? null, eventId: x.eventId ?? null,
  recordingId: x.recordingId ?? null,
  scenes: x.look.scenes.length, clips: x.look.videos?.length ?? 0,
  first: x.look.scenes[0] ? { type: x.look.scenes[0].type, layout: x.look.scenes[0].layout, people: x.look.scenes[0].people, boxes: x.look.scenes[0].boxes } : null,
  // The first scene's background, so the Studios page draws each one in the creator's own look (UI/UX, 28 Nov).
  bg: x.look.scenes[0]?.look?.background ?? x.look.background ?? null,
});

/** Replace the studio's look, keeping what was there as "Before <date>" when it isn't saved already. */
async function replaceLook(s: PersonalStudioRow, next: (cur: Look) => Record<string, unknown>): Promise<Look | string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const cur = await getLook(s.id);
    const show = await showOf(s);
    const list = await readAll(s.id);
    const was = strip(cur);
    // A guest's studio has the same scenes and less in it: it only counts as saved when it's the same all through.
    if (cur.rev > 0 && was.scenes.length && !mine(list, show).some((x) => (x.guest ? JSON.stringify(x.look) === JSON.stringify(was) : sameScenes(x.look, was)))) {
      const kept: Setup = { id: crypto.randomBytes(5).toString("hex"), name: `Before ${day(now())}`, showId: show, look: was, savedAt: now(), usedAt: now(), editedAt: now(), auto: true };
      // One kept copy per show: the newest replaces the last.
      await writeAll(s.id, [kept, ...list.filter((x) => !(x.auto && x.showId === show))]);
    }
    const look = clean({ ...cur, ...next(cur) }, await assetsOf(s.id));
    if (typeof look === "string") return look;
    const out = await saveLook(s.id, cur.rev, look);
    if (out) return out;
  }
  return "Your studio changed in another window. Try again.";
}

/** Every destination off: YouTube, each saved stream key, and the watch page. Nothing is deleted. */
async function destinationsOff(s: PersonalStudioRow): Promise<void> {
  let streams: { on?: boolean }[] = [];
  try { const v = JSON.parse(s.streams || "[]"); streams = Array.isArray(v) ? v : []; } catch { streams = []; }
  await db.update(personalStudios).set({ youtubeOn: false, streams: JSON.stringify(streams.map((x) => ({ ...x, on: false }))) }).where(eq(personalStudios.id, s.id));
  await storage.setSetting(`live-page:${s.ownerEmail.trim().toLowerCase()}`, "0");
}

/** Is this an IANA time zone the browser and server both know? */
const zoneOk = (tz: string) => { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz.length <= 64; } catch { return false; } };
/** The creator's own upcoming member events ("me" kind, not the personal-studio row), for linking a studio to one. */
async function ownEvents(email: string): Promise<{ id: number; name: string; startAtUtc: string }[]> {
  const list = await db.select({ id: events.id, name: events.name, startAtUtc: events.startAtUtc }).from(events)
    .where(and(eq(events.ownerEmail, email), eq(events.kind, "me"), ne(events.occasion, "Personal studio")));
  const t = Date.now();
  return list.filter((e) => Date.parse(e.startAtUtc) > t).sort((a, b) => a.startAtUtc.localeCompare(b.startAtUtc));
}
/**
 * A guest's studio is on when the guest is: moved, its date moves; called off, it has none (the studio stays). Read each
 * time, so whichever way the guest changes it (their link, the host, a deleted invitation) is right here at once. Not once
 * the host has set the time by hand, and a day that has passed keeps its date.
 */
async function withGuestTimes(email: string, list: Setup[]): Promise<Setup[]> {
  const mine = list.filter((x) => x.guest?.follow && !x.eventId);
  if (!mine.length) return list;
  const ids = (k: string) => Array.from(new Set(mine.flatMap((x) => x.guest!.who.filter((w) => w.startsWith(k)).map((w) => Number(w.slice(2))).filter((n) => Number.isInteger(n) && n > 0))));
  const iso = (v: unknown) => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? new Date(t).toISOString() : ""; };
  try {
    const bs = ids("b:"), vs = ids("i:"), at = new Map<string, string>();
    if (bs.length) for (const b of await db.select({ id: bookings.id, start: bookings.start }).from(bookings).where(and(eq(bookings.hostEmail, email), eq(bookings.status, "booked"), inArray(bookings.id, bs)))) at.set(`b:${b.id}`, iso(b.start));
    if (vs.length) {
      const r = await db.execute(sql`select id, when_iso from guest_invites where owner_email=${email} and id in (${sql.join(vs.map((v) => sql`${v}`), sql`, `)})`);
      for (const v of ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as unknown as Record<string, unknown>[]))) at.set(`i:${v.id}`, iso(v.when_iso));
    }
    return list.map((x) => {
      if (!mine.includes(x)) return x;
      const times = (k: string) => x.guest!.who.filter((w) => w.startsWith(k)).map((w) => at.get(w) ?? "").filter(Boolean).sort();
      // As on the Guest calendar: the booking's time (booked twice, the last one), else the invitation's. Booked again from the
      // same link, the invitation carries the new time before the studio knows that booking.
      const b = times("b:").pop() ?? "", v = times("i:").pop() ?? "";
      const t = v && (!b || Date.parse(v) > Date.parse(b) + 3600_000) ? v : b;
      if (!t && x.scheduledAt && Date.parse(x.scheduledAt) < Date.now()) return x;
      return { ...x, scheduledAt: t || undefined };
    });
  } catch (e) {
    console.error("[guest studio] times not read:", String((e as { cause?: Error }).cause?.message ?? (e as Error).message).slice(0, 200));
    return list;
  }
}
/** A linked event's time wins (it may have moved); an event that's gone leaves the time that was stored. A guest's studio goes by its guest. */
async function withEventTimes(email: string, stored: Setup[]): Promise<Setup[]> {
  const list = await withGuestTimes(email, stored);
  if (!list.some((x) => x.eventId)) return list;
  const ids = new Set(list.filter((x) => x.eventId).map((x) => x.eventId));
  const rows = await db.select({ id: events.id, startAtUtc: events.startAtUtc }).from(events).where(eq(events.ownerEmail, email));
  const at = new Map(rows.filter((r) => ids.has(r.id) && Number.isFinite(Date.parse(r.startAtUtc))).map((r) => [r.id, new Date(r.startAtUtc).toISOString()]));
  return list.map((x) => (x.eventId && at.has(x.eventId) ? { ...x, scheduledAt: at.get(x.eventId) } : x));
}

/**
 * Read only, for the Show panel's Next guest (Andrew, 1 Dec: Riccoh's card showed in every studio): the studio the room
 * is in now (its saved row's id and when it's next on, a linked event's time winning), and every saved row's id.
 * active is null when no row is open. Never writes (no syncActive).
 */
export async function openStudioOf(email: string): Promise<{ active: { id: string; scheduledAt: string; guest?: string[] } | null; ids: string[] }> {
  const s = await studioOf(email.trim().toLowerCase());
  if (!s) return { active: null, ids: [] };
  const list = await withEventTimes(s.ownerEmail.trim().toLowerCase(), await readAll(s.id));
  const id = await getActive(s.id);
  const x = list.find((y) => y.id === id);
  return { active: x ? { id: x.id, scheduledAt: x.scheduledAt ?? "", ...(x.guest ? { guest: x.guest.who } : {}) } : null, ids: list.map((y) => y.id) };
}

/**
 * Read only, for "Scheduled" on Podcast → Episodes (21 Dec): the studio's saved rows that carry a time (a linked event's
 * time winning), with the studio's id and name. Null for a host with no studio. Never writes (no syncActive).
 */
export async function scheduledSetupsOf(email: string): Promise<{ studioId: number; studioName: string; setups: { id: string; name: string; showId: number | null; scheduledAt: string; tz: string | null; kind: Kind | null; guest: GuestLink | null }[] } | null> {
  const s = await studioOf(email.trim().toLowerCase());
  if (!s) return null;
  const list = await withEventTimes(s.ownerEmail.trim().toLowerCase(), await readAll(s.id));
  return {
    studioId: s.id, studioName: s.name,
    setups: list.filter((x) => !x.auto && x.scheduledAt && Number.isFinite(Date.parse(x.scheduledAt)))
      .map((x) => ({ id: x.id, name: x.name, showId: x.showId ?? null, scheduledAt: x.scheduledAt!, tz: x.tz ?? null, kind: x.kind ?? null, guest: x.guest ?? null })),
  };
}

/**
 * Is this file still in one of their saved studios, or in the slide deck? (Media is per studio: Andrew via PM, 25 Dec.) Ask
 * once it's out of the open studio's look, which is copied into that studio's row first.
 */
export async function fileInUse(studioId: number, assetId: string): Promise<boolean> {
  const has = JSON.stringify(assetId);
  if ((await syncActive(studioId)).some((x) => JSON.stringify(x.look).includes(has))) return true;
  return ((await storage.getSetting(`studio-deck:${studioId}`)) ?? "").includes(has);
}

/**
 * A studio's look with this file on its list ("Add to all studios"), "has" when it's there already, "full" when that list
 * has no room (the same limits clean() keeps). from: the open studio's look, for how it's set there (a clip's Loop, intro or
 * outro, a sound's name). Nothing that's on the stage changes: no logo or background is picked, and an intro stays theirs.
 */
function withFile<T extends Omit<Look, "rev">>(look: T, a: Asset, from: Omit<Look, "rev">): T | "has" | "full" {
  const put = <X,>(list: X[] | undefined, id: (x: X) => string, max: number, item: X, key: string): T | "has" | "full" =>
    (list ?? []).some((x) => id(x) === a.id) ? "has" : (list ?? []).length >= max ? "full" : { ...look, [key]: [...(list ?? []), item] };
  if (a.kind === "logo") return put(look.logos, (x) => x.id, 6, a, "logos");
  if (a.kind === "background") return put(look.backgrounds, (x) => x.id, 6, a, "backgrounds");
  if (a.kind === "sound" || a.kind === "music") {
    const k = a.kind === "sound" ? "sounds" : "music", was = (from[k] ?? []).find((x) => x.asset.id === a.id);
    return put(look[k], (x) => x.asset.id, 12, was ?? { id: a.id, name: a.name.slice(0, 40) || (k === "sounds" ? "Sound" : "Music"), asset: a }, k);
  }
  const was = (from.videos ?? []).find((v) => v.asset.id === a.id);
  const want = was?.role || (a.kind === "intro" || a.kind === "outro" ? a.kind : ""), role = want && !(look.videos ?? []).some((v) => v.role === want) ? want : "";
  return put(look.videos, (v) => v.asset.id, 12, { asset: a, role, loop: was?.loop === true }, "videos");
}

/** The guests' studios of this host, for the Guest calendar. Read only. */
export async function guestStudiosOf(email: string): Promise<{ id: string; who: string[] }[]> {
  const s = await studioOf(email.trim().toLowerCase());
  return s ? (await readAll(s.id)).flatMap((x) => (x.guest ? [{ id: x.id, who: x.guest.who }] : [])) : [];
}

/**
 * A saved studio for one guest (guestStudio.ts). Two presses at once wait their turn here, so the second finds the first
 * one's. The room, the studio that's open and everything in it are left alone. `look` picks the look from the host's saved ones.
 */
export async function makeGuestStudio(email: string, g: { who: string[]; name: string; at: string; tz: string; showId: number | null; inviteId: number | null }, look: (list: Setup[], open: string, now: Omit<Look, "rev">, assets: Awaited<ReturnType<typeof assetsOf>>) => Omit<Look, "rev">, has: string | null = null): Promise<{ setupId: string; name: string; made: boolean } | { status: number; message: string }> {
  const s = await studioOf(email);
  if (!s) return { status: 409, message: "We couldn't open your studio just now. Try again in a moment." };
  const [open, room, assets, show] = await Promise.all([getActive(s.id), getLook(s.id), assetsOf(s.id), g.showId ? Promise.resolve(g.showId) : showOf(s)]);
  return oneWrite(s.id, async (q) => {
    const list = parseAll(await getIn(q, key(s.id)));
    const tie = async (id: string) => { if (g.inviteId) await q.execute(sql`update guest_invites set studio_setup=${id} where id=${g.inviteId} and owner_email=${email}`); };
    const had = list.find((x) => x.guest?.who.some((w) => g.who.includes(w)));
    // The calendar already shows this guest in a studio of the host's own: that's theirs, as it is.
    const theirs = !had && has ? list.find((x) => x.id === has) : undefined;
    if (theirs) return { setupId: theirs.id, name: theirs.name, made: false };
    if (had) {
      // Its time was cleared, or has passed, and the guest has a new one: it's theirs again.
      const stale = !had.scheduledAt || Date.parse(had.scheduledAt) <= Date.now();
      const guest: GuestLink = { ...had.guest!, who: Array.from(new Set([...had.guest!.who, ...g.who])), follow: had.guest!.follow || stale };
      await setIn(q, key(s.id), JSON.stringify(list.map((x) => (x.id === had.id ? { ...x, guest, ...(guest.follow ? { scheduledAt: g.at, tz: g.tz, kind: x.kind ?? "recording" as const } : {}) } : x))));
      await tie(had.id);
      return { setupId: had.id, name: had.name, made: false };
    }
    if (list.filter((x) => !x.auto).length >= MAX - 1) return { status: 400, message: `You have ${MAX - 1} saved studios. Delete one first.` };
    const t = now(), id = crypto.randomBytes(5).toString("hex");
    const made: Setup = {
      id, name: freeName(g.name.slice(0, 60), new Set(list.filter((x) => x.showId === show).map((x) => x.name))), showId: show,
      look: look(list, open, strip(room), assets), savedAt: t, usedAt: t, editedAt: t, status: "draft",
      scheduledAt: g.at, tz: g.tz, kind: "recording", guest: { who: g.who, name: g.name, follow: true },
    };
    await startNotesIn(q, s.id, id);
    // The kept "Before <date>" copies make room, never a studio of theirs.
    await setIn(q, key(s.id), JSON.stringify([made, ...list].slice(0, MAX)));
    await tie(id);
    return { setupId: id, name: made.name, made: true };
  });
}

export function registerStudioSetups(app: Express, requireHostSession: RequestHandler, requireAdmin: RequestHandler): void {
  // Starters and the Go live picker's events are used in the room, so a co-host can use them too (studioCohost.ts).
  const control = studioControl(requireHostSession);
  /**
   * Past recordings tied to saved studios (21 Dec). A dry run (the default) only counts; `apply` "exact" or "all"
   * writes. The rule is matchPast in studioSessions.ts. Past live shows were never logged, so none are made up.
   */
  app.post("/api/admin/studio-sessions/backfill", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const owner = String(req.body?.email ?? "").trim().toLowerCase();
    const apply = req.body?.apply === "exact" || req.body?.apply === "all" ? (req.body.apply as "exact" | "all") : null;
    const s = owner ? await studioOf(owner) : undefined;
    if (!s) return res.status(404).json({ message: "No studio for that account." });
    if (apply && (s.liveEgressId || s.recordingEgressId)) return res.status(409).json({ message: "They're live or recording. Try after the show." });
    const rows = await db.select().from(recordings).where(and(eq(recordings.email, owner), eq(recordings.studioId, 0), eq(recordings.eventId, 0)));
    // Only what My Studio itself recorded (not uploads or imports), and nothing that failed.
    const past = rows.filter((r) => r.url.includes(`personal/${s.id}/`) && r.status !== "Failed").map(pastOf);
    const list = await readAll(s.id);
    const out = matchPast(list, past);
    const use = out.matches.filter((m) => apply === "all" || m.rule === "exact");
    if (apply && use.length) {
      await writeAll(s.id, list.map((x) => {
        const add = use.filter((m) => m.setupId === x.id).map((m): Session => ({ kind: "recorded", at: m.rec.startedAt, recordingId: m.rec.id }));
        return add.length ? { ...x, sessions: [...(x.sessions ?? []), ...add].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50) } : x;
      }));
    }
    res.json({
      applied: apply ? use.length : 0,
      studios: list.filter((x) => !x.auto).length,
      recordings: past.length,
      alreadyListed: out.listed,
      exact: out.matches.filter((m) => m.rule === "exact").length,
      byName: out.matches.filter((m) => m.rule === "name").length,
      unmatched: out.unmatched.length,
      perStudio: list.map((x) => ({ name: x.name, dates: out.matches.filter((m) => m.setupId === x.id).map((m) => `${m.rec.startedAt.slice(0, 10)} ${m.rule}`) })).filter((x) => x.dates.length),
      unmatchedList: out.unmatched.map((r) => `${r.startedAt.slice(0, 10)} ${r.title}`),
    });
  });

  const studio = async (req: Request, res: import("express").Response, change = false) => {
    const s = await studioOf(me(req));
    if (!s) { res.status(404).json({ message: "Open your studio first." }); return null; }
    if (change && (s.liveEgressId || s.recordingEgressId)) { res.status(409).json({ message: "You're live or recording. Change setups after the show." }); return null; }
    return s;
  };

  /**
   * The studios for the show the studio is set to, newest used first, and what the studio has now. Only reads: a visit
   * to the Studios page makes no row (UI/UX, 28 Nov); entering the room does, through POST /setups/enter. The kept
   * "Before <date>" copies also come on their own as `backups`, for Restore under ⋯ (POST /setups/:id/use).
   */
  // A host deleted a script and asks for it back (PM, 23 Dec 2026). By studio id. The list never shows the whole text.
  const team: RequestHandler = (req, res, next) => ((req as any).studioHost || (req as any).eventAdmin ? void res.status(403).json({ message: "Admins only." }) : next());
  app.get("/api/admin/studio-scripts/:studioId/deleted", requireAdmin, team, async (req, res) => {
    const id = Number(req.params.studioId);
    if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: "Which studio? Send its id." });
    res.setHeader("Cache-Control", "no-store");
    res.json({ deleted: await deletedScripts(id) });
  });
  app.post("/api/admin/studio-scripts/:studioId/restore", requireAdmin, team, async (req, res) => {
    const id = Number(req.params.studioId), script = req.body?.id;
    if (!Number.isInteger(id) || id < 1 || !goodId(script)) return res.status(400).json({ message: "Send the studio's id and the script's id." });
    const back = await restoreScript(id, script);
    if (!back) return res.status(404).json({ message: "No copy of that script is left. We keep them for 30 days." });
    console.log(`[studio notes] studio ${id}: script ${script} ${back.already ? "was already there" : "put back by our team"}`);
    res.json({ ok: true, ...back });
  });

  app.get("/api/host/my-studio/setups", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const s = await studio(req, res);
    if (!s) return;
    const show = await showOf(s);
    const cur = await getLook(s.id);
    const at = await lookAt(s.id);
    const was = strip(cur);
    const all = await syncActive(s.id, cur);
    const active = await getActive(s.id);
    // A guest's studio is under the show their invitation was for, which needn't be the one the studio is set to. Open, it's
    // listed and named by its id all the same, never by another studio with the same scenes (PM, 25 Dec).
    const here = mine(all, show), opened = all.find((x) => x.id === active && x.guest);
    if (opened && !here.includes(opened)) here.push(opened);
    const list = (await withEventTimes(s.ownerEmail.trim().toLowerCase(), here)).sort((a, b) => b.usedAt.localeCompare(a.usedAt));
    const named = list.find((x) => x.id === active) ?? list.find((x) => !x.auto && !x.guest && sameScenes(x.look, was));
    const rows = list.filter((x) => !x.auto);
    const t = Date.now();
    const ids = Array.from(new Set(list.flatMap((x) => [x.recordingId ?? 0, ...(x.sessions ?? []).map((y) => y.recordingId ?? 0)]).filter(Boolean)));
    // Only their own recordings.
    const recs = ids.length ? (await db.select().from(recordings).where(and(inArray(recordings.id, ids), eq(recordings.email, s.ownerEmail.trim().toLowerCase())))).map(pastOf) : [];
    // The guest it's for or was recorded with (Andrew via PM, 24 Dec); "" and the card stays as it was.
    const guests = await studioGuestPictures(s.ownerEmail.trim().toLowerCase(), rows.map((x) => ({ id: x.id, scheduledAt: x.scheduledAt, guest: x.guest?.who, recordingId: recs.some((y) => y.id === x.recordingId) ? x.recordingId : null })));
    const full = (x: Setup) => ({ ...card(x), guestPicture: guests.get(x.id) ?? "", sessions: sessionLines(x.sessions, x.recordingId, recs) });
    res.json({
      // current.id: the saved studio the card names (rename it with PATCH /setups/:id); null for "Last time" (save it
      // with POST /setups).
      current: cur.rev > 0 ? { id: named?.id ?? null, name: named?.name ?? "Last time", usedAt: at, scenes: cur.scenes.length, clips: cur.videos?.length ?? 0, first: card({ look: was } as Setup).first, bg: card({ look: was } as Setup).bg } : null,
      // Every row, the "Before <date>" copies too (auto: true), so a page that filters them itself keeps working;
      // `backups` is the same copies on their own, newest first.
      setups: list.map((x) => ({ ...full(x), active: x.id === active })),
      // Every saved studio they have, whatever show it's under, without the kept copies: what "Add to all studios" reaches.
      studioCount: all.filter((x) => !x.auto).length,
      backups: list.filter((x) => x.auto).sort((a, b) => b.savedAt.localeCompare(a.savedAt)).map((x) => ({ ...full(x), showId: x.showId })),
      // "Up next" is upcoming[0], "Coming up" the rest. A time that has passed drops out here but stays on its card.
      upcoming: rows.filter((x) => x.scheduledAt && Date.parse(x.scheduledAt) > t).sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!)).map((x) => ({ ...full(x), active: x.id === active })),
    });
  });

  /**
   * The host is in the room: the studio it's in always has a row (Andrew: "As soon as somebody goes into a studio, that
   * goes to just a list of studios that are draft"): the saved one it matches, else a new draft. Not after its row was
   * deleted, and not for a studio that was never set up. Called once by the Studio when it opens.
   */
  app.post("/api/host/my-studio/setups/enter", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const show = await showOf(s);
    const cur = await getLook(s.id);
    const at = await lookAt(s.id);
    const was = strip(cur);
    let all = await syncActive(s.id, cur);
    let active = await getActive(s.id);
    if (cur.rev > 0 && was.scenes.length && active !== "-" && !all.some((x) => x.id === active)) {
      // A guest's studio starts with the same scenes as the one before it: only opening it puts the room in it.
      const match = mine(all, show).find((x) => !x.auto && !x.guest && sameScenes(x.look, was)) ?? mine(all, show).find((x) => !x.guest && sameScenes(x.look, was));
      if (match) active = match.id;
      else if (all.filter((x) => !x.auto).length < MAX - 1) {
        const taken = new Set(all.filter((x) => x.showId === show).map((x) => x.name));
        const made: Setup = { id: crypto.randomBytes(5).toString("hex"), name: freeName(UNTITLED, taken), showId: show, look: was, savedAt: at || now(), usedAt: at || now(), editedAt: at || now(), status: "draft" };
        all = [made, ...all];
        await writeAll(s.id, all);
        active = made.id;
      }
      if (active) { await adoptNotes(s.id, active); await setActive(s.id, active); }
    }
    const x = all.find((y) => y.id === active);
    res.json({ setup: x ? card(x) : null });
  });

  /** Save the studio's look now as a setup. The same name for the same show updates that one. */
  app.post("/api/host/my-studio/setups", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const name = String(req.body?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) return res.status(400).json({ message: "Give your setup a name." });
    const show = await showOf(s);
    const list = await readAll(s.id);
    const active = await getActive(s.id);
    const look = strip(await getLook(s.id));
    const same = list.find((x) => !x.auto && x.showId === show && x.name.toLowerCase() === name.toLowerCase());
    // The studio they're in is still "Untitled studio": naming it names that row rather than adding a second one.
    const act = list.find((x) => x.id === active);
    const untitled = !same && act && /^Untitled studio( \d+)?$/.test(act.name) ? act : undefined;
    if (!same && !untitled && list.filter((x) => !x.auto).length >= MAX - 1) return res.status(400).json({ message: `You have ${MAX - 1} saved studios. Delete one first.` });
    const base = same ?? untitled;
    const saved: Setup = base ? { ...base, name, look, auto: false, savedAt: now(), usedAt: now(), editedAt: now() } : { id: crypto.randomBytes(5).toString("hex"), name, showId: show, look, savedAt: now(), usedAt: now(), editedAt: now(), status: "draft" };
    await writeAll(s.id, [saved, ...list.filter((x) => x.id !== saved.id)]);
    // It's the room as it is now under a name, so its notes come along (unless that studio has its own).
    if (list.some((x) => x.id === active)) await copyNotes(s.id, active, saved.id);
    else await adoptNotes(s.id, saved.id);
    await setActive(s.id, saved.id);
    res.json({ setup: card(saved), updated: !!same });
  });

  /** Use a saved setup: the studio's look becomes it. */
  app.post("/api/host/my-studio/setups/:id/use", requireHostSession, async (req, res) => {
    const s = await studio(req, res, true);
    if (!s) return;
    const before = await getActive(s.id);
    // The studio they're in: its row already has today's look, so it just opens.
    if (before === req.params.id) {
      const list = await syncActive(s.id);
      if (list.some((y) => y.id === before)) return res.json({ look: await getLook(s.id) });
    }
    // The studio they were in keeps its latest look first; then it's switched, with no row active in between.
    await syncActive(s.id);
    const list = await readAll(s.id);
    const x = list.find((y) => y.id === req.params.id);
    if (!x) return res.status(404).json({ message: "That studio isn't there any more." });
    await setActive(s.id, "-");
    const out = await replaceLook(s, () => x.look as unknown as Record<string, unknown>);
    if (typeof out === "string") { await setActive(s.id, before); return res.status(409).json({ message: out }); }
    const after = await readAll(s.id);
    // Opened, a kept "Before <date>" copy is a studio like any other: the next kept copy no longer replaces it.
    await writeAll(s.id, after.map((y) => (y.id === x.id ? { ...y, usedAt: now(), auto: false } : y)));
    await setActive(s.id, x.id);
    res.json({ look: out });
  });

  /**
   * Start fresh: a template's scenes (the style, logo and Media stay), or Blank: one "Just me" scene and a clean
   * Media panel (Andrew, 26 Nov: "Everything should be clean and shouldn't have any logos or preset anything"): no
   * logo or show icon, banners, video clips, backgrounds or music, the sound pads back to the starting set, and every
   * destination listed but off (a saved setup never switches them on). Nothing is deleted: the uploads stay, and the look that was there is kept as "Before <date>".
   */
  app.post("/api/host/my-studio/setups/fresh", requireHostSession, async (req, res) => {
    const s = await studio(req, res, true);
    if (!s) return;
    const tpl = req.body?.template === "blank" ? null : templateById(String(req.body?.template ?? ""));
    if (req.body?.template !== "blank" && !tpl) return res.status(400).json({ message: "Pick a template." });
    const v3 = req.body?.v3 === true;
    if ((await readAll(s.id)).filter((x) => !x.auto).length >= MAX - 1) return res.status(400).json({ message: `You have ${MAX - 1} saved studios. Delete one first.` });
    // The studio they were in keeps its latest look first; no row is active while the look is replaced.
    await syncActive(s.id);
    const before = await getActive(s.id);
    await setActive(s.id, "-");
    const out = await replaceLook(s, (cur) => {
      const blank = tpl ? null : freshLook();
      const background = blank ? blank.background : cur.background;
      const taken = new Set<string>();
      const scenes = (tpl ? tpl.scenes(v3) : [{ name: "Just me", type: "single" as const, layout: "solo" as const, people: 1 }]).map((x, i) => {
        const name = freeName(x.name, taken);
        taken.add(name);
        return { ...x, name, id: crypto.randomBytes(4).toString("hex"), n: i + 1, stage: [], look: { background } };
      });
      if (!blank) return { scenes };
      return {
        scenes, background, logo: null, showIcon: false, logos: [], backgrounds: [], banners: [],
        videos: [], intro: null, outro: null, sounds: blank.sounds, music: [],
      };
    });
    if (typeof out === "string") { await setActive(s.id, before); return res.status(409).json({ message: out }); }
    // Its row on the Studios page, straight away: a draft called "Untitled studio" until they name it.
    const show = await showOf(s);
    const list = await readAll(s.id);
    const taken = new Set(list.filter((x) => x.showId === show).map((x) => x.name));
    const made: Setup = { id: crypto.randomBytes(5).toString("hex"), name: freeName(UNTITLED, taken), showId: show, look: strip(out), savedAt: now(), usedAt: now(), editedAt: now(), status: "draft" };
    await writeAll(s.id, [made, ...list]);
    await startNotes(s.id, made.id);
    await setActive(s.id, made.id);
    // Blank: where the show goes is still listed but switched off (Andrew, 26 Nov: "They should be on there, but they
    // should be switched off"). Nothing is removed: YouTube stays connected, keys stay saved, one click turns each on.
    if (!tpl) await destinationsOff(s);
    res.json({ look: out });
  });

  /**
   * Tips > Conversation starters (Studio v2, Andrew, 26 Nov: "they can toggle that off or on"): the owner's switch, where
   * ideas may come from, and how long a quiet spell is. Engineering's listener reads it (setting studio-starters:<id>)
   * and sends the cards on the room's "mv-starter" topic to the owner only; until it runs, nothing shows. Off by default.
   */
  const startersKey = (id: number) => `studio-starters:${id}`;
  type Starters = { on: boolean; from: { notes: boolean; prep: boolean; talk: boolean; brief: boolean }; wait: number };
  const WAITS = [5, 8, 12, 20];
  const readStarters = async (id: number): Promise<Starters> => {
    let v: Partial<Starters> = {};
    try { v = JSON.parse((await storage.getSetting(startersKey(id))) ?? "{}"); } catch { v = {}; }
    // Off until the owner turns it on (Engineering, 26 Nov): the listener hears the room and costs ~$0.50/hour.
    return { on: v.on === true, from: { notes: v.from?.notes !== false, prep: v.from?.prep !== false, talk: v.from?.talk !== false, brief: v.from?.brief !== false }, wait: WAITS.includes(Number(v.wait)) ? Number(v.wait) : 8 };
  };
  app.get("/api/host/my-studio/starters", control, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const s = await studio(req, res);
    if (!s) return;
    res.json(await readStarters(s.id));
  });
  app.put("/api/host/my-studio/starters", control, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const cur = await readStarters(s.id);
    const b = req.body ?? {};
    const next: Starters = {
      on: typeof b.on === "boolean" ? b.on : cur.on,
      from: { notes: typeof b.from?.notes === "boolean" ? b.from.notes : cur.from.notes, prep: typeof b.from?.prep === "boolean" ? b.from.prep : cur.from.prep, talk: typeof b.from?.talk === "boolean" ? b.from.talk : cur.from.talk, brief: typeof b.from?.brief === "boolean" ? b.from.brief : cur.from.brief },
      wait: WAITS.includes(Number(b.wait)) ? Number(b.wait) : cur.wait,
    };
    await storage.setSetting(startersKey(s.id), JSON.stringify(next));
    res.json(next);
  });

  // Notes and saved scripts, safe with two windows open (23 Dec; studioNotes.ts, studioScripts.ts). Reading them is as before.
  const said = (res: import("express").Response, out: Saved | null) => (!out ? res.status(400).json({ message: "Those scripts didn't come through." }) : "error" in out ? res.status(400).json({ message: out.error }) : res.json(out));
  /** Saves the notes: { text, setup } as before, with base, win, n, tz and keep (SaveInfo). */
  app.put("/api/host/my-studio/notes/text", control, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const b = req.body ?? {}, str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
    if (typeof b.text !== "string") return res.status(400).json({ message: "Those notes didn't come through." });
    if (b.text.length > MAX_TEXT) return res.status(400).json({ message: "Your notes are too long to save. Make them a little shorter." });
    const o = await openSetup(s.id);
    const n = await saveNotes(s.id, str(b.setup, 40) ?? "", o.active, o.ids, b.text, { base: str(b.base, 40) ?? "", win: str(b.win, 40), n: Number.isFinite(b.n) ? Number(b.n) : 0, tz: str(b.tz, 60), keep: b.keep === true });
    if (!n) return res.status(404).json({ message: "That studio isn't there any more.", gone: true });
    res.json({ ...n, active: o.active });
  });
  /** What the notes said before, newest first: the last 10, for 30 days. ?setup= for another of their studios. */
  /** Which show each recording is for, where its name can't say (a host with two or more shows). */
  app.get("/api/host/my-studio/recording-shows", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ shows: await keptShows(me(req)) });
  });

  app.get("/api/host/my-studio/notes/versions", control, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const s = await studio(req, res);
    if (!s) return;
    const o = await openSetup(s.id), want = typeof req.query.setup === "string" ? req.query.setup : o.active;
    if (want && want !== o.active && !o.ids.includes(want)) return res.status(404).json({ message: "That studio isn't there any more." });
    res.json({ setup: want, versions: (await versionsOf(s.id, "notes", want)).map(({ text, savedAt }) => ({ text, savedAt })) });
  });
  /** One script: { name, text, seen, tz }. A new id makes a new one. */
  app.put("/api/host/my-studio/scripts/:id", control, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    if (!goodId(req.params.id) || typeof req.body?.text !== "string") return said(res, null);
    said(res, await saveScript(s.id, { id: req.params.id, name: req.body.name, text: req.body.text, seen: req.body.seen }, req.body.tz));
  });
  app.delete("/api/host/my-studio/scripts/:id", control, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    said(res, goodId(req.params.id) ? await deleteScript(s.id, req.params.id) : null);
  });
  /** The whole list, from a window opened before this. It never deletes. */
  app.put("/api/host/my-studio/scripts", control, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    said(res, await saveOldList(s.id, req.body?.scripts));
  });

  /** The host's own word on the time: it no longer follows the guest. */
  const byHand = (x: Setup) => (x.guest ? { guest: { ...x.guest, follow: false } } : {});
  /**
   * When this studio is next on: { at: ISO, tz, kind } with the creator's own time zone, or { eventId, kind } to follow
   * one of their member events. Allowed while live (it changes no look). Only stores the time.
   */
  app.put("/api/host/my-studio/setups/:id/schedule", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const b = req.body ?? {};
    const kind: Kind = b.kind === "recording" ? "recording" : "live";
    const list = await readAll(s.id);
    if (!list.some((x) => x.id === req.params.id)) return res.status(404).json({ message: "That studio isn't there any more." });
    let at = "", tz = "", eventId: number | undefined;
    if (b.eventId != null) {
      const ev = (await ownEvents(s.ownerEmail.trim().toLowerCase())).find((e) => e.id === Number(b.eventId));
      if (!ev) return res.status(400).json({ message: "Pick one of your own upcoming events." });
      at = new Date(ev.startAtUtc).toISOString();
      eventId = ev.id;
      tz = typeof b.tz === "string" && zoneOk(b.tz) ? b.tz : "America/New_York";
    } else {
      const ms = Date.parse(String(b.at ?? ""));
      if (!Number.isFinite(ms)) return res.status(400).json({ message: "Pick a date and time." });
      if (ms <= Date.now()) return res.status(400).json({ message: "That time has already passed. Pick a later one." });
      if (ms > Date.now() + 366 * 86_400_000) return res.status(400).json({ message: "Pick a time within the next year." });
      tz = String(b.tz ?? "");
      if (!zoneOk(tz)) return res.status(400).json({ message: "Pick your time zone." });
      at = new Date(ms).toISOString();
    }
    const next = list.map((x) => (x.id === req.params.id ? { ...x, scheduledAt: at, tz, kind, eventId, ...byHand(x) } : x));
    await writeAll(s.id, next);
    res.json({ setup: card(next.find((x) => x.id === req.params.id)!) });
  });
  app.delete("/api/host/my-studio/setups/:id/schedule", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const list = await readAll(s.id);
    if (!list.some((x) => x.id === req.params.id)) return res.status(404).json({ message: "That studio isn't there any more." });
    await writeAll(s.id, list.map((x) => (x.id === req.params.id ? { ...x, scheduledAt: undefined, tz: undefined, kind: undefined, eventId: undefined, ...byHand(x) } : x)));
    res.json({ ok: true });
  });
  /** Their own upcoming member events, to link a studio's time to one. */
  app.get("/api/host/my-studio/schedulable-events", control, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const s = await studio(req, res);
    if (!s) return;
    res.json({ events: (await ownEvents(s.ownerEmail.trim().toLowerCase())).slice(0, 50) });
  });

  app.patch("/api/host/my-studio/setups/:id", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const name = String(req.body?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) return res.status(400).json({ message: "Give your setup a name." });
    const list = await readAll(s.id);
    if (!list.some((x) => x.id === req.params.id)) return res.status(404).json({ message: "That setup isn't there any more." });
    await writeAll(s.id, list.map((x) => (x.id === req.params.id ? { ...x, name, auto: false } : x)));
    res.json({ ok: true });
  });

  /**
   * "Add to all studios" (Andrew via PM, 25 Dec): one of their files onto every saved studio's list, never twice. Host only:
   * it reaches all of their studios. The kept "Before <date>" copies are left as they were.
   */
  app.post("/api/host/room/assets/:assetId/all-studios", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const a = (await assetsOf(s.id)).get(String(req.params.assetId));
    if (!a) return res.status(404).json({ message: "No such file." });
    if (a.kind === "photo") return res.status(400).json({ message: "A picture in a scene belongs to that scene. Add it in the other studio when you need it." });
    // The room first: it's the newest copy of the studio that's open, and its row takes it from there.
    let done = false, gained = false;
    for (let i = 0; i < 3 && !done; i++) {
      const room = await getLook(s.id);
      const next = room.rev === 0 ? "has" : withFile(room, a, room);
      if (typeof next === "string") done = true;
      else done = gained = !!(await saveLook(s.id, room.rev, next));
    }
    if (!done) return res.status(409).json({ message: "Your studio changed in another window. Try again." });
    await syncActive(s.id);
    const open = await getActive(s.id), from = strip(await getLook(s.id));
    const out = await oneWrite(s.id, async (q) => {
      let added = 0, full = 0, studios = 0;
      const list = parseAll(await getIn(q, key(s.id))).map((x) => {
        if (x.auto) return x;
        studios++;
        if (gained && x.id === open) { added++; return x; } // It got it above, through the room.
        const look = withFile(x.look, a, from);
        if (look === "full") full++;
        if (typeof look === "string") return x;
        added++;
        return { ...x, look };
      });
      await setIn(q, key(s.id), JSON.stringify(list));
      return { studios, added, full };
    });
    res.json(out);
  });

  app.post("/api/host/my-studio/setups/:id/duplicate", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    // The studio the room is in gets its latest look first, so the copy is exactly what they last left (Andrew, 29 Nov:
    // a copy came out with the scenes from before their last edits, because that row only caught up on a page load).
    const list = await syncActive(s.id);
    const x = list.find((y) => y.id === req.params.id);
    if (!x) return res.status(404).json({ message: "That setup isn't there any more." });
    if (list.filter((y) => !y.auto).length >= MAX - 1) return res.status(400).json({ message: `You have ${MAX - 1} saved studios. Delete one first.` });
    const taken = new Set(list.filter((y) => y.showId === x.showId).map((y) => y.name));
    // A copy is new: it reads "Edited today, <now>" on the Studios page, not the original's last edit (UI/UX, 29 Nov).
    const t = now();
    const copy: Setup = { ...x, id: crypto.randomBytes(5).toString("hex"), name: freeName(`${x.name} copy`, taken), auto: false, savedAt: t, usedAt: t, editedAt: t, status: "draft", scheduledAt: undefined, tz: undefined, kind: undefined, eventId: undefined, guest: undefined, recordingId: undefined, sessions: undefined };
    await writeAll(s.id, [...list, copy]);
    await copyNotes(s.id, x.id, copy.id);
    res.json({ setup: card(copy) });
  });

  app.delete("/api/host/my-studio/setups/:id", requireHostSession, async (req, res) => {
    const s = await studio(req, res);
    if (!s) return;
    const list = await readAll(s.id);
    const id = String(req.params.id);
    const open = (await getActive(s.id)) === id;
    await writeAll(s.id, list.filter((x) => x.id !== id), id);
    // A guest's invitation isn't left tied to a studio that's gone.
    if (list.some((x) => x.id === id && x.guest)) await db.execute(sql`update guest_invites set studio_setup='' where owner_email=${s.ownerEmail.trim().toLowerCase()} and studio_setup=${id}`);
    if (list.some((x) => x.id === id)) await dropNotes(s.id, id, open);
    // Deleting the studio the room is in: its row stays gone (not remade on the next visit) until another is opened.
    if (open) await setActive(s.id, "-");
    res.json({ ok: true });
  });
}
