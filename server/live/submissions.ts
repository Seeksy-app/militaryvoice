// Military Voices LIVE, run of show v2 step A5 (Podcasting, 29 Nov 2026): the host team's submissions. A Client Admin,
// Reviewer or Contributor (and a Sponsor Contact, for its own sponsor) adds a speaker, a sponsor or a file for a part;
// it waits for MV. Each one makes an Approval { subjectType "submission", approverRole "mv_producer" } decided through
// the usual POST /api/production/approvals/:id/decide (MV Admin, Producer or Coordinator; nobody decides their own).
// Approved, it joins the production like MV's own change and the run of show's version rises.
//
// Contract: shared/live.ts, "The host team: submissions". Nothing here sends mail. programme.ts, approve.ts and
// media.ts load this lazily, and nothing below uses another module's exports at load time.
import type { Express, Request, Response } from "express";
import { and, desc, eq, inArray, max } from "drizzle-orm";
import { db } from "../storage.js";
import { approvals, liveSessionParts, liveSessionPeople, liveSessions, liveSponsors, liveSubmissions, productionMembers, type ApprovalRow, type LiveSubmissionRow } from "../../shared/schema.js";
import { MV_ROLES, PART_LAYOUTS, SUBMISSION_KINDS, type FileCheck, type LiveRole, type Submission, type SubmissionKind } from "../../shared/live.js";
import type { MediaCheck } from "../../shared/mediaCheck.js";
import { audit, now, requireProductionRole, type LiveReq } from "./access.js";

class SubError extends Error { constructor(public code: number, message: string) { super(message); } }
const isMv = (r: LiveRole) => (MV_ROLES as readonly string[]).includes(r);
const json = <T>(raw: string, fallback: T): T => { try { const v = JSON.parse(raw || ""); return (v ?? fallback) as T; } catch { return fallback; } };
const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
/** Contact details only for MV and Client Admin. */
const seesContacts = (r: LiveRole) => isMv(r) || r === "client_admin";

function view(row: LiveSubmissionRow, role: LiveRole): Submission {
  const payload = json<Record<string, unknown>>(row.payload, {});
  if (row.kind === "speaker" && !seesContacts(role)) { delete payload.email; delete payload.phone; }
  return {
    id: row.id, productionId: row.productionId, kind: row.kind as SubmissionKind, state: row.state as Submission["state"],
    from: row.fromEmail, fromRole: row.fromRole as LiveRole, fromName: row.fromName, payload: payload as Submission["payload"],
    fileCheck: row.fileCheck ? json<FileCheck | null>(row.fileCheck, null) : null, approvalId: row.approvalId || null,
    decidedBy: row.decidedBy, decidedAt: row.decidedAt, note: row.note, resultId: row.resultId || null, createdAt: row.createdAt,
  };
}

async function member(productionId: number, email: string) {
  const [m] = await db.select().from(productionMembers).where(and(eq(productionMembers.productionId, productionId), eq(productionMembers.email, email))).limit(1);
  return m;
}

/** A session the host team may name (on this production, not removed, not MV-only). */
async function clientSession(productionId: number, sessionId: number) {
  const [s] = await db.select().from(liveSessions).where(and(eq(liveSessions.id, sessionId), eq(liveSessions.productionId, productionId))).limit(1);
  if (!s || s.status === "removed" || s.mvOnly) throw new SubError(400, "We couldn't find that session.");
  return s;
}

/* ── Adding one ── */

export async function createSubmission(who: string, productionId: number, role: LiveRole, b: Record<string, unknown>): Promise<Submission> {
  const kind = String(b.kind ?? "") as SubmissionKind;
  if (!(SUBMISSION_KINDS as readonly string[]).includes(kind)) throw new SubError(400, "Send a speaker, a sponsor or a file.");
  const raw = (b.payload && typeof b.payload === "object" ? b.payload : {}) as Record<string, unknown>;
  const me = await member(productionId, who);
  const ownSponsor = role === "sponsor_contact" ? me?.sponsorId || 0 : 0;
  if (role === "sponsor_contact" && kind === "speaker") throw new SubError(403, "Your role on this production can't send that.");
  if (role === "sponsor_contact" && !ownSponsor) throw new SubError(403, "Your login isn't linked to a sponsor yet. Ask your MV producer.");
  const programme = await import("./programme.js");
  const media = await import("./media.js");
  let payload: Record<string, unknown>, stageId = 0, checkId = 0, fileCheck = "", summary = "";

  if (kind === "speaker") {
    const f = wrap(() => programme.speakerFields(raw, true));
    const sessionId = Number(raw.sessionId) || 0;
    if (sessionId) stageId = (await clientSession(productionId, sessionId)).stageId;
    payload = { ...raw, ...f, sessionId: sessionId || null };
    summary = `Speaker: ${f.name}`;
  } else if (kind === "sponsor") {
    const f = wrap(() => programme.sponsorFields(raw, !ownSponsor));
    payload = { ...f, obligations: raw.obligations ?? undefined };
    if (ownSponsor) payload.sponsorId = ownSponsor;
    summary = `Sponsor: ${String(f.name ?? "details")}`;
    if (f.logoUrl) { const r = await media.checkFile(productionId, f.logoUrl).catch(asSub(media)); checkId = r.checkId; fileCheck = JSON.stringify(media.toFileCheck(r.check, f.logoUrl, r.key || f.logoUrl)); }
  } else {
    const sessionId = Number(raw.sessionId) || 0, partId = Number(raw.partId) || 0;
    const s = await clientSession(productionId, sessionId);
    const [p] = await db.select().from(liveSessionParts).where(and(eq(liveSessionParts.id, partId), eq(liveSessionParts.sessionId, s.id))).limit(1);
    if (!p) throw new SubError(400, "We couldn't find that part.");
    if (ownSponsor && (p.sponsorId !== ownSponsor || !p.kind.startsWith("sponsor_"))) throw new SubError(403, "You can send files only for your own sponsor's spots.");
    const mediaUrl = str(raw.mediaUrl, 1000);
    if (!/^https:\/\//.test(mediaUrl)) throw new SubError(400, "The file needs an https:// link.");
    const layout = String(raw.layout ?? "full");
    if (!(PART_LAYOUTS as readonly string[]).includes(layout)) throw new SubError(400, "Layout is full or beside.");
    const r = await media.checkFile(productionId, mediaUrl).catch(asSub(media));
    checkId = r.checkId;
    const label = str(raw.mediaLabel, 160);
    fileCheck = JSON.stringify(media.toFileCheck(r.check, mediaUrl, r.key || label || mediaUrl.split("?")[0]));
    payload = { sessionId: s.id, partId: p.id, mediaUrl, mediaLabel: label, layout };
    stageId = s.stageId;
    summary = `File for ${s.title}: ${label || "a part"}`;
  }

  const t = now();
  const [row] = await db.insert(liveSubmissions).values({
    productionId, stageId, kind, fromEmail: who, fromRole: role, fromName: me?.name ?? "", payload: JSON.stringify(payload), checkId, fileCheck, createdAt: t, updatedAt: t,
  }).returning();
  const [a] = await db.insert(approvals).values({ productionId, subjectType: "submission", subjectId: row.id, version: 1, summary: summary.slice(0, 300), requestedBy: who, approverRole: "mv_producer", createdAt: t }).returning();
  const [after] = await db.update(liveSubmissions).set({ approvalId: a.id }).where(eq(liveSubmissions.id, row.id)).returning();
  await audit(productionId, who, "submission.created", "submission", row.id, null, after);
  await audit(productionId, who, "approval.requested", "submission", row.id, null, a);
  return view(after, role);
}

const wrap = <T>(fn: () => T): T => { try { return fn(); } catch (e) { const c = (e as { code?: number }).code; throw new SubError(typeof c === "number" ? c : 400, (e as Error).message); } };
const asSub = (m: typeof import("./media.js")) => (e: unknown): never => { throw e instanceof m.MediaError ? new SubError(e.code, e.message) : e; };

/* ── Reading ── */

export async function listSubmissions(productionId: number, role: LiveRole, who: string, state?: string): Promise<Submission[]> {
  const where = [eq(liveSubmissions.productionId, productionId)];
  if (state) where.push(eq(liveSubmissions.state, state));
  if (!isMv(role)) where.push(eq(liveSubmissions.fromEmail, who));
  const rows = await db.select().from(liveSubmissions).where(and(...where)).orderBy(desc(liveSubmissions.id)).limit(500);
  return rows.map((r) => view(r, role));
}

/** RunOfShow.waiting: waiting on this stage (or on none yet). MV roles: all; the host team: their own; others none. */
export async function waitingFor(productionId: number, stageId: number, role: LiveRole, who: string): Promise<Submission[]> {
  if (!isMv(role) && !["client_admin", "client_reviewer", "client_contributor", "sponsor_contact"].includes(role)) return [];
  const rows = await db.select().from(liveSubmissions).where(and(eq(liveSubmissions.productionId, productionId), eq(liveSubmissions.state, "waiting_mv"), inArray(liveSubmissions.stageId, [stageId, 0]))).orderBy(desc(liveSubmissions.id));
  return rows.filter((r) => isMv(role) || r.fromEmail === who).map((r) => view(r, role));
}

/* ── Deciding (from the approvals flow) ── */

/** Before an approve: null when it can be approved, else why not. */
export async function submissionStale(a: ApprovalRow): Promise<string | null> {
  const [row] = await db.select().from(liveSubmissions).where(eq(liveSubmissions.id, a.subjectId)).limit(1);
  if (!row || row.state !== "waiting_mv") return "That's been dealt with already.";
  if (!row.checkId) return null;
  const fc = json<FileCheck | null>(row.fileCheck, null);
  if (!fc || fc.status === "queued" || fc.status === "running") return "Its file is still being checked. Try again in a minute.";
  if (fc.status !== "ok") return fc.reason || "Its file won't play, so it can't go on.";
  return null;
}

export async function afterSubmissionDecision(a: ApprovalRow, by: string): Promise<void> {
  const [row] = await db.select().from(liveSubmissions).where(eq(liveSubmissions.id, a.subjectId)).limit(1);
  if (!row || row.state !== "waiting_mv") return;
  const t = now();
  if (a.state !== "approved") {
    const [after] = await db.update(liveSubmissions).set({ state: "declined", decidedBy: by, decidedAt: t, note: a.note, updatedAt: t }).where(eq(liveSubmissions.id, row.id)).returning();
    await audit(row.productionId, by, "submission.declined", "submission", row.id, row, after);
    return;
  }
  const programme = await import("./programme.js");
  const ros2 = await import("./ros2.js");
  const p = json<Record<string, unknown>>(row.payload, {});
  let resultId = 0;
  if (row.kind === "speaker") {
    const sp = await programme.createSpeaker(by, row.productionId, "mv_admin", p);
    resultId = sp.id;
    const sessionId = Number(p.sessionId) || 0;
    const [s] = sessionId ? await db.select().from(liveSessions).where(eq(liveSessions.id, sessionId)).limit(1) : [];
    if (s && s.status !== "removed") {
      const [m] = await db.select({ n: max(liveSessionPeople.sort) }).from(liveSessionPeople).where(eq(liveSessionPeople.sessionId, s.id));
      await db.insert(liveSessionPeople).values({ productionId: row.productionId, sessionId: s.id, speakerId: sp.id, role: "speaker", sort: (m?.n ?? -1) + 1 });
      await ros2.touchSession(s);
      await audit(row.productionId, by, "session.person_added", "session", s.id, null, { speakerId: sp.id, from: "submission", submissionId: row.id });
      await (await import("./alex.js")).seatsOrPeopleChanged(row.productionId, s.id, "a speaker was added from a submission");
    }
  } else if (row.kind === "sponsor") {
    const fields = programme.sponsorFields(p, !p.sponsorId);
    const own = Number(p.sponsorId) || 0;
    if (own) {
      const [before] = await db.select().from(liveSponsors).where(and(eq(liveSponsors.id, own), eq(liveSponsors.productionId, row.productionId))).limit(1);
      if (before) { const [after] = await db.update(liveSponsors).set({ ...fields, updatedAt: t }).where(eq(liveSponsors.id, own)).returning(); await audit(row.productionId, by, "sponsor.updated", "sponsor", own, before, after); resultId = own; }
    } else {
      const [s] = await db.insert(liveSponsors).values({ ...fields, name: fields.name!, productionId: row.productionId, createdBy: by, createdAt: t, updatedAt: t }).returning();
      await audit(row.productionId, by, "sponsor.created", "sponsor", s.id, null, s);
      resultId = s.id;
    }
  } else {
    const media = await import("./media.js");
    const [part] = await db.select().from(liveSessionParts).where(eq(liveSessionParts.id, Number(p.partId) || 0)).limit(1);
    const { mediaCheckOf } = await import("../mediaCheck.js");
    const c = row.checkId ? await mediaCheckOf(row.checkId) : null;
    if (part && c) {
      const url = String(p.mediaUrl ?? "");
      const r = await media.checkFile(row.productionId, url);
      const [after] = await db.update(liveSessionParts).set({
        ...media.partFileFields(url, r.key, row.checkId, c, String(p.mediaLabel ?? "")), mediaLabel: String(p.mediaLabel ?? ""), layout: String(p.layout ?? "full"),
        source: row.fromRole === "sponsor_contact" ? "sponsor" : "host_team", addedBy: row.fromEmail, edited: true, version: part.version + 1, updatedAt: t,
      }).where(eq(liveSessionParts.id, part.id)).returning();
      const [s] = await db.select().from(liveSessions).where(eq(liveSessions.id, part.sessionId)).limit(1);
      if (s) await ros2.touchSession(s);
      await audit(row.productionId, by, "part.updated", "part", part.id, part, after);
      resultId = part.id;
    }
  }
  const [after] = await db.update(liveSubmissions).set({ state: "approved", decidedBy: by, decidedAt: t, resultId, updatedAt: t }).where(eq(liveSubmissions.id, row.id)).returning();
  await audit(row.productionId, by, "submission.approved", "submission", row.id, row, after);
}

/** A finished media check updates the submissions waiting on it (from media.ts). */
export async function submissionCheckDone(c: MediaCheck, productionId: number): Promise<void> {
  const rows = await db.select().from(liveSubmissions).where(and(eq(liveSubmissions.productionId, productionId), eq(liveSubmissions.checkId, c.id)));
  if (!rows.length) return;
  const media = await import("./media.js");
  for (const r of rows) {
    const p = json<Record<string, unknown>>(r.payload, {});
    const url = String(p.mediaUrl ?? p.logoUrl ?? "");
    await db.update(liveSubmissions).set({ fileCheck: JSON.stringify(media.toFileCheck(c, url, String(p.mediaLabel ?? "") || url.split("?")[0])), updatedAt: now() }).where(eq(liveSubmissions.id, r.id));
  }
}

/** DayTally.waitingOk: speaker submissions waiting for MV on this stage (or on none yet). */
export async function waitingSpeakers(productionId: number, stageId: number): Promise<number> {
  const rows = await db.select({ id: liveSubmissions.id }).from(liveSubmissions).where(and(eq(liveSubmissions.productionId, productionId), eq(liveSubmissions.kind, "speaker"), eq(liveSubmissions.state, "waiting_mv"), inArray(liveSubmissions.stageId, [stageId, 0])));
  return rows.length;
}

/* ── Routes ── */

const send = (res: Response, p: Promise<unknown>, code = 200) => p.then((v) => res.status(code).json(v)).catch((e: unknown) => {
  const c = (e as { code?: unknown }).code;
  if (e instanceof SubError || (typeof c === "number" && c >= 400 && c < 500)) return void res.status(c as number).json({ message: (e as Error).message });
  console.error("LIVE submissions route failed:", (e as Error).message);
  res.status(500).json({ message: "Something went wrong. Try again." });
});

export function registerSubmissions(app: Express): void {
  const HOST: LiveRole[] = ["client_admin", "client_reviewer", "client_contributor", "sponsor_contact"];
  const P = "/api/production/productions/:id/submissions";
  const L = (req: Request) => req as LiveReq;
  const body = (req: Request) => (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
  app.post(P, ...requireProductionRole(...HOST), (req, res) => send(res, createSubmission(L(req).live.email, L(req).productionId!, L(req).liveRole!, body(req)), 201));
  app.get(P, ...requireProductionRole("mv_producer", "mv_coordinator", "mv_editor", ...HOST), (req, res) =>
    send(res, listSubmissions(L(req).productionId!, L(req).liveRole!, L(req).live.email, typeof req.query.state === "string" ? req.query.state : undefined)));
}
