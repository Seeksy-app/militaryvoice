// Military Voices LIVE, run of show v2 (Packet A, Podcasting, 29 Nov 2026): segment parts, day settings, "Lay out the
// day" and the "script read" mark. The contract is shared/live.ts ("Run of show v2" block). Everything is behind
// live:on and production roles; every write adds an audit_log row and raises the stage's run-of-show version, so the
// client sees "changed since you approved" and the console keeps the last approved copy. Nothing here sends mail.
//
// v1 is untouched: sessions with format "" and no parts render, freeze and play exactly as before.
import type { Express, Request, Response } from "express";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "../storage.js";
import { liveSessionParts, liveSessionPeople, liveSessions, liveSponsors, liveStageDays, liveScripts, type LiveSessionPartRow, type LiveSessionRow, type LiveStageDayRow } from "../../shared/schema.js";
import {
  PART_LAYOUTS, SEGMENT_PART_KINDS, SESSION_FORMATS, seatsFor,
  type DayTally, type FileCheck, type LayoutResult, type LiveRole, type OnStage, type PartKind, type PartLayout, type SessionFormat, type SessionPart, type StageDay,
} from "../../shared/live.js";
import { audit, now, requireProductionRole, type LiveReq } from "./access.js";
import { bumpStages, oneSession, ProgrammeError, runOfShow, sessionOf, stageOf } from "./programme.js";

const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const iso = (v: unknown): string | null => { const t = Date.parse(str(v, 40)); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const json = <T>(raw: string, fallback: T): T => { try { const v = JSON.parse(raw || ""); return (v ?? fallback) as T; } catch { return fallback; } };
const MIN = 60_000;

/* ── Parts ── */

/** Default seconds for a new segment's parts: 30 s sponsor ads, 60 s intro, 30 s outro; speakers get the rest. */
const PART_DEFAULT: Record<PartKind, number> = { sponsor_open: 30, intro: 60, speakers: 0, outro: 30, sponsor_close: 30, transition: 0, break: 0 };

/** L5: who's on stage during a part. */
function onStage(kind: string, layout: string, hasFile: boolean): OnStage {
  if (hasFile && layout === "full") return "nobody";
  if (kind === "speakers") return "speakers";
  if (kind === "intro" || kind === "outro") return "host";
  return hasFile ? "host" : "nobody"; // a sponsor ad or transition with no file yet: the host fills
}

export function partView(p: LiveSessionPartRow): SessionPart {
  const hasFile = !!p.mediaUrl;
  return {
    id: p.id, productionId: p.productionId, sessionId: p.sessionId, kind: p.kind as PartKind, sort: p.sort, on: p.on, seconds: p.seconds,
    mediaUrl: p.mediaUrl, mediaKind: (p.mediaKind || "") as SessionPart["mediaKind"], mediaLabel: p.mediaLabel, layout: (p.layout || "full") as PartLayout,
    mediaState: (p.mediaState || "none") as SessionPart["mediaState"], fileCheck: p.fileCheck ? json<FileCheck | null>(p.fileCheck, null) : null,
    source: (p.source || "mv") as SessionPart["source"], addedBy: p.addedBy, scriptId: p.scriptId || null, sponsorId: p.sponsorId || null,
    onStage: onStage(p.kind, p.layout, hasFile), actualStartsAt: p.actualStartsAt ?? null, version: p.version, createdAt: p.createdAt, updatedAt: p.updatedAt,
  };
}

/** The parts of these sessions, by session, in order. */
export async function partsBySession(sessionIds: number[]): Promise<Map<number, LiveSessionPartRow[]>> {
  const m = new Map<number, LiveSessionPartRow[]>();
  if (!sessionIds.length) return m;
  const rows = await db.select().from(liveSessionParts).where(inArray(liveSessionParts.sessionId, sessionIds)).orderBy(liveSessionParts.sort, liveSessionParts.id);
  for (const r of rows) { const l = m.get(r.sessionId) ?? []; l.push(r); m.set(r.sessionId, l); }
  return m;
}

/** The v2 fields a Session carries. v1 sessions: format null, seats 0, parts [], filledIn true. */
export function v2Fields(s: LiveSessionRow, parts: LiveSessionPartRow[], namedPeople: number, client = false) {
  const format = (SESSION_FORMATS as readonly string[]).includes(s.format) ? (s.format as SessionFormat) : null;
  const seats = format ? s.seats : 0;
  const views = parts.map(partView).map((p) => (client ? { ...p, actualStartsAt: null } : p));
  const taken = views.map((p) => p.actualStartsAt).filter((t): t is string => !!t).sort();
  return { format, seats, openSeats: Math.max(0, seats - namedPeople), parts: views, filledIn: !s.laidOut, actualStartsAt: taken[0] ?? null };
}

/** The console's Take (Engineering's stage console) calls this with the row's sourceKey: a v2 part row
 *  ("live-part-<id>") gets its actualStartsAt the first time only. Anything else is ignored. Not a content change, so
 *  no version rises. Returns true when it set the time. Load it lazily from the console (import("./live/ros2.js")). */
export async function partTaken(sourceKey: string, at = new Date().toISOString()): Promise<boolean> {
  const id = Number(/^live-part-(\d+)$/.exec(String(sourceKey ?? ""))?.[1] ?? 0);
  if (!id) return false;
  const [p] = await db.update(liveSessionParts).set({ actualStartsAt: at }).where(and(eq(liveSessionParts.id, id), isNull(liveSessionParts.actualStartsAt))).returning();
  if (!p) return false;
  await audit(p.productionId, "script", "part.taken", "part", p.id, null, { actualStartsAt: at });
  return true;
}

/** Make a session's parts if it has none: a segment's five (all on), a transition's one, or a break's one when asked
 *  (withBreakPart: "Add break" in v2; a v1 break stays a plain row). */
export async function ensureParts(s: LiveSessionRow, minutes: number, withBreakPart = false): Promise<number> {
  const [had] = await db.select({ id: liveSessionParts.id }).from(liveSessionParts).where(eq(liveSessionParts.sessionId, s.id)).limit(1);
  if (had) return 0;
  const t = now();
  if (s.format) {
    const fixed = SEGMENT_PART_KINDS.reduce((a, k) => a + PART_DEFAULT[k], 0);
    const rows = SEGMENT_PART_KINDS.map((kind, sort) => ({
      productionId: s.productionId, sessionId: s.id, kind, sort, on: true, layout: kind === "speakers" ? "beside" : "full",
      seconds: kind === "speakers" ? Math.max(60, minutes * 60 - fixed) : PART_DEFAULT[kind], source: "mv", createdAt: t, updatedAt: t,
    }));
    await db.insert(liveSessionParts).values(rows);
    return rows.length;
  }
  if (s.kind === "transition" || (s.kind === "break" && withBreakPart)) {
    await db.insert(liveSessionParts).values({ productionId: s.productionId, sessionId: s.id, kind: s.kind, sort: 0, on: true, layout: "full", seconds: minutes * 60, source: "mv", createdAt: t, updatedAt: t });
    return 1;
  }
  return 0;
}

/** format / seats from a session body (SessionInput), checked. Returns only what's being set. */
export function formatFields(b: Record<string, unknown>, before?: LiveSessionRow): { format?: string; seats?: number } {
  const out: { format?: string; seats?: number } = {};
  if (b.format !== undefined) {
    if (b.format === null || b.format === "") { out.format = ""; out.seats = 0; return out; }
    if (!(SESSION_FORMATS as readonly string[]).includes(String(b.format))) throw new ProgrammeError(400, "Format is solo or fireside.");
    out.format = String(b.format);
  }
  const f = (out.format ?? before?.format ?? "") as SessionFormat | "";
  if (b.seats !== undefined || out.format !== undefined) {
    if (!f) { if (b.seats !== undefined && Number(b.seats)) throw new ProgrammeError(400, "Choose solo or fireside first."); return out; }
    const allowed = seatsFor(f);
    const want = b.seats !== undefined ? Math.round(Number(b.seats)) : before?.format === f ? before.seats : allowed[0];
    if (!allowed.includes(want)) throw new ProgrammeError(400, f === "solo" ? "A solo talk has 1 seat." : "A fireside chat has 2, 3 or 4 seats.");
    out.seats = want;
  }
  return out;
}

async function partOf(productionId: number, sessionId: number, partId: number): Promise<LiveSessionPartRow> {
  const [p] = await db.select().from(liveSessionParts).where(and(eq(liveSessionParts.id, partId), eq(liveSessionParts.sessionId, sessionId), eq(liveSessionParts.productionId, productionId))).limit(1);
  if (!p) throw new ProgrammeError(404, "We couldn't find that part.");
  return p;
}

/** The session's version rises (its parts are part of it), it stops being an empty laid-out slot, and the stage's
 *  run-of-show version rises. */
export async function touchSession(s: LiveSessionRow): Promise<void> {
  await db.update(liveSessions).set({ version: s.version + 1, laidOut: false, updatedAt: now() }).where(eq(liveSessions.id, s.id));
  await bumpStages([s.stageId]);
}

export async function updatePart(who: string, productionId: number, role: LiveRole, sessionId: number, partId: number, b: Record<string, unknown>) {
  const s = await sessionOf(productionId, sessionId);
  const before = await partOf(productionId, s.id, partId);
  const set: Partial<LiveSessionPartRow> = {};
  if (b.on !== undefined) set.on = b.on === true;
  if (b.seconds !== undefined) { const v = Math.round(Number(b.seconds)); if (!Number.isFinite(v) || v < 0 || v > 14_400) throw new ProgrammeError(400, "A part is 0 to 4 hours."); set.seconds = v; }
  if (b.layout !== undefined) { if (!(PART_LAYOUTS as readonly string[]).includes(String(b.layout))) throw new ProgrammeError(400, "Layout is full or beside."); set.layout = String(b.layout); }
  if (b.mediaLabel !== undefined) set.mediaLabel = str(b.mediaLabel, 160);
  if (b.mediaUrl !== undefined) {
    const u = str(b.mediaUrl, 1000);
    if (u && !/^https:\/\//.test(u)) throw new ProgrammeError(400, "The file needs an https:// link.");
    // A new file isn't ready until its check says ok (A8: the check is reused for an upload already checked, else
    // queued; the part turns ready by itself when it finishes). Clearing it empties the part.
    if (u) {
      const m = await import("./media.js");
      const r = await m.checkFile(productionId, u).catch((e: unknown) => { throw e instanceof m.MediaError ? new ProgrammeError(e.code, e.message) : e; });
      Object.assign(set, m.partFileFields(u, r.key, r.checkId, r.check, set.mediaLabel ?? before.mediaLabel));
    } else Object.assign(set, { mediaUrl: "", mediaKey: "", mediaKind: "", mediaLabel: "", mediaState: "none", checkId: 0, fileCheck: "" });
    set.source = "mv"; set.addedBy = who;
  }
  if (b.sponsorId !== undefined) {
    const id = Number(b.sponsorId) || 0;
    if (id) { const [sp] = await db.select({ id: liveSponsors.id }).from(liveSponsors).where(and(eq(liveSponsors.id, id), eq(liveSponsors.productionId, productionId), eq(liveSponsors.removed, false))).limit(1); if (!sp) throw new ProgrammeError(400, "That sponsor isn't on this production."); }
    set.sponsorId = id;
  }
  if (b.scriptId !== undefined) {
    const id = Number(b.scriptId) || 0;
    if (id) { const [sc] = await db.select({ id: liveScripts.id }).from(liveScripts).where(and(eq(liveScripts.id, id), eq(liveScripts.sessionId, s.id), ne(liveScripts.state, "removed"))).limit(1); if (!sc) throw new ProgrammeError(400, "That script isn't on this session."); }
    set.scriptId = id;
  }
  if (!Object.keys(set).length) return oneSession(productionId, s.id, role);
  const [after] = await db.update(liveSessionParts).set({ ...set, edited: true, version: before.version + 1, updatedAt: now() }).where(eq(liveSessionParts.id, before.id)).returning();
  await touchSession(s);
  await audit(productionId, who, "part.updated", "part", before.id, before, after);
  return oneSession(productionId, s.id, role);
}

/** L1: mark that a person on a session has read their script (or take the mark off). */
export async function setScriptRead(who: string, productionId: number, role: LiveRole, sessionId: number, speakerId: number, read: boolean) {
  const s = await sessionOf(productionId, sessionId);
  const [link] = await db.select().from(liveSessionPeople).where(and(eq(liveSessionPeople.sessionId, s.id), eq(liveSessionPeople.speakerId, speakerId))).limit(1);
  if (!link) throw new ProgrammeError(404, "They aren't on this session.");
  const set = read ? { scriptReadBy: who, scriptReadAt: now() } : { scriptReadBy: "", scriptReadAt: "" };
  await db.update(liveSessionPeople).set(set).where(eq(liveSessionPeople.id, link.id));
  await audit(productionId, who, read ? "script.read" : "script.unread", "session", s.id, link, { speakerId, ...set });
  return oneSession(productionId, s.id, role);
}

/* ── Days ── */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
async function sessionsInDay(productionId: number, stageId: number, d: LiveStageDayRow): Promise<LiveSessionRow[]> {
  const rows = await db.select().from(liveSessions).where(and(eq(liveSessions.productionId, productionId), eq(liveSessions.stageId, stageId), ne(liveSessions.status, "removed")));
  const a = Date.parse(d.startsAt), z = Date.parse(d.endsAt);
  return rows.filter((s) => Date.parse(s.startsAt) < z && Date.parse(s.endsAt) > a);
}

async function tallyOf(productionId: number, stageId: number, d: LiveStageDayRow): Promise<DayTally> {
  const segs = (await sessionsInDay(productionId, stageId, d)).filter((s) => s.format && s.status !== "cancelled");
  const waitingOk = await (await import("./submissions.js")).waitingSpeakers(productionId, stageId);
  if (!segs.length) return { seats: 0, named: 0, toName: 0, waitingOk };
  const parts = await partsBySession(segs.map((s) => s.id));
  const on = segs.filter((s) => (parts.get(s.id) ?? []).some((p) => p.kind === "speakers" && p.on));
  const people = on.length ? await db.select().from(liveSessionPeople).where(inArray(liveSessionPeople.sessionId, on.map((s) => s.id))) : [];
  let seats = 0, named = 0;
  for (const s of on) { seats += s.seats; named += Math.min(s.seats, people.filter((p) => p.sessionId === s.id && (p.role === "speaker" || p.role === "moderator")).length); }
  return { seats, named, toName: seats - named, waitingOk };
}

export async function dayView(d: LiveStageDayRow): Promise<StageDay> {
  return { id: d.id, productionId: d.productionId, stageId: d.stageId, day: d.day, startsAt: d.startsAt, endsAt: d.endsAt, segmentMinutes: d.segmentMinutes,
    transitionMinutes: d.transitionMinutes, tally: await tallyOf(d.productionId, d.stageId, d), updatedAt: d.updatedAt };
}
export async function listDays(productionId: number, stageId: number): Promise<StageDay[]> {
  await stageOf(productionId, stageId);
  const rows = await db.select().from(liveStageDays).where(and(eq(liveStageDays.productionId, productionId), eq(liveStageDays.stageId, stageId))).orderBy(liveStageDays.day);
  return Promise.all(rows.map(dayView));
}
async function dayOf(productionId: number, stageId: number, day: string): Promise<LiveStageDayRow | null> {
  const [d] = await db.select().from(liveStageDays).where(and(eq(liveStageDays.productionId, productionId), eq(liveStageDays.stageId, stageId), eq(liveStageDays.day, day))).limit(1);
  return d ?? null;
}

export async function putDay(who: string, productionId: number, stageId: number, day: string, b: Record<string, unknown>): Promise<StageDay> {
  await stageOf(productionId, stageId);
  if (!DAY.test(day)) throw new ProgrammeError(400, "The day is YYYY-MM-DD.");
  const before = await dayOf(productionId, stageId, day);
  const startsAt = b.startsAt !== undefined ? iso(b.startsAt) : before?.startsAt ?? null;
  const endsAt = b.endsAt !== undefined ? iso(b.endsAt) : before?.endsAt ?? null;
  if (!startsAt || !endsAt) throw new ProgrammeError(400, "Give the day a start and an end.");
  if (Date.parse(endsAt) <= Date.parse(startsAt)) throw new ProgrammeError(400, "The day ends before it starts.");
  if (Date.parse(endsAt) - Date.parse(startsAt) > 24 * 3600_000) throw new ProgrammeError(400, "A day is at most 24 hours.");
  const segmentMinutes = b.segmentMinutes !== undefined ? Math.round(Number(b.segmentMinutes)) : before?.segmentMinutes ?? 30;
  const transitionMinutes = b.transitionMinutes !== undefined ? Math.round(Number(b.transitionMinutes)) : before?.transitionMinutes ?? 0;
  if (!(segmentMinutes >= 5 && segmentMinutes <= 240)) throw new ProgrammeError(400, "A segment is 5 to 240 minutes.");
  if (!(transitionMinutes >= 0 && transitionMinutes <= 60)) throw new ProgrammeError(400, "A transition is 0 to 60 minutes.");
  const vals = { startsAt, endsAt, segmentMinutes, transitionMinutes, updatedBy: who, updatedAt: now() };
  const [after] = before
    ? await db.update(liveStageDays).set(vals).where(eq(liveStageDays.id, before.id)).returning()
    : await db.insert(liveStageDays).values({ ...vals, productionId, stageId, day, createdAt: now() }).returning();
  await audit(productionId, who, before ? "day.updated" : "day.created", "stage", stageId, before, after);
  return dayView(after);
}

/**
 * "Lay out the day": segments of segmentMinutes from start to end, a transition between each when transitionMinutes
 * is set. Filled-in sessions (anything not an untouched laid-out slot) are never moved or removed; a slot that would
 * overlap one is skipped. Untouched laid-out slots are reused in order (moved if their time or title changed), and any
 * left over are removed. Run twice, the second run changes nothing.
 */
export async function layoutDay(who: string, productionId: number, role: LiveRole, stageId: number, day: string): Promise<LayoutResult> {
  await stageOf(productionId, stageId);
  const d = await dayOf(productionId, stageId, day);
  if (!d) throw new ProgrammeError(404, "Set the day's start, end and segment length first.");
  const inDay = (await sessionsInDay(productionId, stageId, d)).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id - b.id);
  const filled = inDay.filter((s) => !s.laidOut);
  // Untouched slots this day laid out before, even ones outside its window now (the day got shorter): any laid-out
  // slot on this stage within 14 h of the calendar day that no other day's window holds.
  const others = (await db.select().from(liveStageDays).where(and(eq(liveStageDays.stageId, stageId), ne(liveStageDays.id, d.id))));
  const near = (await db.select().from(liveSessions).where(and(eq(liveSessions.productionId, productionId), eq(liveSessions.stageId, stageId), eq(liveSessions.laidOut, true), ne(liveSessions.status, "removed"))))
    .filter((s) => { const t = Date.parse(s.startsAt); return t >= Date.parse(`${day}T00:00:00Z`) - 14 * 3600_000 && t < Date.parse(`${day}T00:00:00Z`) + 38 * 3600_000; })
    .filter((s) => !others.some((o) => Date.parse(s.startsAt) >= Date.parse(o.startsAt) && Date.parse(s.startsAt) < Date.parse(o.endsAt)))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id - b.id);
  const empty = { segment: near.filter((s) => s.format), transition: near.filter((s) => s.kind === "transition") };

  type Slot = { kind: "segment" | "transition"; a: number; z: number; n: number };
  const slots: Slot[] = [];
  const end = Date.parse(d.endsAt), seg = d.segmentMinutes * MIN, tr = d.transitionMinutes * MIN;
  // The latest end among filled-in sessions overlapping [a, z), or 0.
  const clashEnd = (a: number, z: number) => Math.max(0, ...filled.filter((s) => Date.parse(s.startsAt) < z && Date.parse(s.endsAt) > a).map((s) => Date.parse(s.endsAt)));
  let n = 0;
  for (let t = Date.parse(d.startsAt); t + seg <= end;) {
    const hit = clashEnd(t, t + seg);
    if (hit) { // step past what's already there, then carry on from its end; a filled-in segment keeps its number
      n += filled.filter((s) => s.format && Date.parse(s.startsAt) < t + seg && Date.parse(s.endsAt) > t).length;
      t = hit;
    }
    else { slots.push({ kind: "segment", a: t, z: t + seg, n: ++n }); t += seg; }
    // A transition after each segment (or filled-in session), when another segment still fits after it.
    if (tr) {
      if (t + tr + seg > end) break; // segments always have a transition between them: no room for both, so the day is full
      if (!clashEnd(t, t + tr)) { slots.push({ kind: "transition", a: t, z: t + tr, n: 0 }); t += tr; }
    }
  }

  const created: number[] = [], moved: number[] = [], kept: number[] = [], removed: number[] = [];
  const pool = { segment: [...empty.segment], transition: [...empty.transition] };
  let changed = false;
  for (const sl of slots) {
    const startsAt = new Date(sl.a).toISOString(), endsAt = new Date(sl.z).toISOString();
    const title = sl.kind === "segment" ? `Segment ${sl.n}` : "Transition";
    const reuse = pool[sl.kind].shift();
    if (reuse) {
      if (reuse.startsAt === startsAt && reuse.endsAt === endsAt && reuse.title === title) { kept.push(reuse.id); continue; }
      const [after] = await db.update(liveSessions).set({ startsAt, endsAt, title, version: reuse.version + 1, updatedAt: now() }).where(eq(liveSessions.id, reuse.id)).returning();
      // An untouched slot's parts follow its new length.
      const mins = (sl.z - sl.a) / MIN;
      await db.delete(liveSessionParts).where(and(eq(liveSessionParts.sessionId, reuse.id), eq(liveSessionParts.edited, false)));
      await ensureParts(after, mins);
      await audit(productionId, who, "session.updated", "session", reuse.id, reuse, after);
      moved.push(reuse.id); changed = true;
      continue;
    }
    const isSeg = sl.kind === "segment";
    const [s] = await db.insert(liveSessions).values({
      productionId, stageId, startsAt, endsAt, title, kind: isSeg ? "segment" : "transition", status: "draft",
      format: isSeg ? "solo" : "", seats: isSeg ? 1 : 0, laidOut: true, createdBy: who, createdAt: now(), updatedAt: now(),
    }).returning();
    await ensureParts(s, (sl.z - sl.a) / MIN);
    await audit(productionId, who, "session.created", "session", s.id, null, s);
    created.push(s.id); changed = true;
  }
  for (const left of [...pool.segment, ...pool.transition]) {
    const [after] = await db.update(liveSessions).set({ status: "removed", version: left.version + 1, updatedAt: now() }).where(eq(liveSessions.id, left.id)).returning();
    await audit(productionId, who, "session.removed", "session", left.id, left, after);
    removed.push(left.id); changed = true;
  }
  if (changed) {
    await bumpStages([stageId]);
    await audit(productionId, who, "day.laid_out", "stage", stageId, null, { day, created, moved, removed, kept: kept.length });
  }
  return { day: await dayView(d), created, moved, removed, kept: [...kept, ...filled.map((s) => s.id)], runOfShow: await runOfShow(productionId, stageId, role) };
}

/* ── Routes ── */

const send = (res: Response, p: Promise<unknown>, code = 200) => p.then((v) => res.status(code).json(v)).catch((e: unknown) => {
  if (e instanceof ProgrammeError) return void res.status(e.code).json({ message: e.message });
  console.error("LIVE run of show v2 route failed:", (e as Error).message);
  res.status(500).json({ message: "Something went wrong. Try again." });
});
const L = (req: Request) => req as LiveReq;
const body = (req: Request) => (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
const n = (v: unknown) => Number(v) || 0;

export function registerRos2(app: Express): void {
  const EDIT: LiveRole[] = ["mv_producer", "mv_coordinator"];
  const P = "/api/production/productions/:id";
  const who = (req: Request) => L(req).live.email, pid = (req: Request) => L(req).productionId!, role = (req: Request) => L(req).liveRole!;

  app.patch(`${P}/sessions/:sessionId/parts/:partId`, ...requireProductionRole(...EDIT), (req, res) => send(res, updatePart(who(req), pid(req), role(req), n(req.params.sessionId), n(req.params.partId), body(req))));
  app.post(`${P}/sessions/:sessionId/people/:speakerId/script-read`, ...requireProductionRole(...EDIT, "crew_lead"), (req, res) => send(res, setScriptRead(who(req), pid(req), role(req), n(req.params.sessionId), n(req.params.speakerId), body(req).read !== false)));
  app.get(`${P}/stages/:stageId/days`, ...requireProductionRole(), (req, res) => send(res, listDays(pid(req), n(req.params.stageId))));
  app.put(`${P}/stages/:stageId/days/:day`, ...requireProductionRole(...EDIT), (req, res) => send(res, putDay(who(req), pid(req), n(req.params.stageId), String(req.params.day), body(req))));
  app.post(`${P}/stages/:stageId/days/:day/layout`, ...requireProductionRole(...EDIT), (req, res) => send(res, layoutDay(who(req), pid(req), role(req), n(req.params.stageId), String(req.params.day))));
}
