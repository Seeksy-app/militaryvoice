import {
  CLIENT_ROLES, HOST_TEAM_ROLES, MV_ROLES, SEGMENT_PART_KINDS, seatsFor,
  type Approval, type FileCheck, type LiveSponsor, type PartKind, type RunOfShow, type Script, type Session, type SessionPart, type Speaker, type StageDay, type Submission,
} from "@shared/live";
import type { Db } from "./api";
import type { Ctx } from "./mock2";

/**
 * Run of show v2's half of the dev mock (?mock=admin|client|crew), on Packet A's contract (shared/live.ts, 29 Nov):
 * segments with five parts, a transition and a break, the day settings and tally, host-team submissions and file
 * checks, answered from memory on production 1's Exhibit Hall Stage. A production build drops it with the rest of the
 * mock. Every person is a role label, never a real name.
 */

export type V2Store = { days: StageDay[]; sponsors: LiveSponsor[]; submissions: Submission[]; checks: Record<number, FileCheck> };

const DAY = "2027-07-27";
const STAGE = 41;
const T = (hm: string, day = DAY) => new Date(`${day}T${hm}:00-05:00`).toISOString(); // July in Chicago: UTC-5
const AT = "2026-11-29T15:00:00.000Z";
const NOW = () => new Date().toISOString();
const isMv = (r: string) => (MV_ROLES as readonly string[]).includes(r);

const SAMPLE_VIDEO = "https://cdn.militaryvoices.ai/samples/event-loop.mp4";
const check = (o: Partial<FileCheck> = {}): FileCheck => ({
  status: "ok", url: SAMPLE_VIDEO, kind: "video", seconds: 30, width: 1920, height: 1080, loudnessLufs: -16, converted: false, reason: "", notes: [], checkedAt: AT, ...o,
});

const SPEAKERS: [number, string][] = [[351, "Speaker 1"], [352, "Moderator"], [353, "Speaker 2"], [354, "Speaker 3"], [355, "Speaker 4"]];

function speaker(id: number, name: string): Speaker {
  return { id, productionId: 1, name, title: "", company: "", bio: "", photoUrl: "", cutoutUrl: "", links: [], pronunciationText: "", pronunciationAudioUrl: "", email: "", phone: "", version: 1, approval: "none", changedSinceApproval: false, sessionIds: [], createdAt: AT, updatedAt: AT };
}

let partSeq = 9000;
function part(sessionId: number, kind: PartKind, sort: number, o: Partial<SessionPart> = {}): SessionPart {
  const seconds = kind === "sponsor_open" || kind === "sponsor_close" ? 30 : kind === "intro" ? 45 : kind === "outro" ? 20 : kind === "speakers" ? 0 : 300;
  const p: SessionPart = {
    id: ++partSeq, productionId: 1, sessionId, kind, sort, on: true, seconds, mediaUrl: "", mediaKind: "", mediaLabel: "", layout: kind === "speakers" ? "beside" : "full",
    mediaState: "none", fileCheck: null, source: "mv", addedBy: "", scriptId: null, sponsorId: null,
    onStage: kind === "speakers" ? "speakers" : kind === "intro" || kind === "outro" ? "host" : "nobody", version: 1, createdAt: AT, updatedAt: AT, ...o,
  };
  if (p.mediaUrl && !p.fileCheck) p.fileCheck = check({ url: p.mediaUrl, kind: p.mediaKind === "image" ? "image" : "video", seconds: p.mediaKind === "image" ? 0 : p.seconds });
  if (p.fileCheck) p.mediaState = p.fileCheck.status === "ok" ? "ready" : p.fileCheck.status === "refused" || p.fileCheck.status === "failed" ? "refused" : "checking";
  return p;
}
const file = (label: string, o: Partial<SessionPart> = {}): Partial<SessionPart> => ({ mediaUrl: SAMPLE_VIDEO, mediaKind: "video", mediaLabel: label, ...o });

/** Five parts in order for a segment; the speakers part never ends on the clock (L2). */
function segmentParts(sessionId: number, o: Partial<Record<PartKind, Partial<SessionPart>>> = {}): SessionPart[] {
  return SEGMENT_PART_KINDS.map((k, i) => part(sessionId, k, i, o[k]));
}

export function seedV2(d: Db) {
  for (const [id, name] of SPEAKERS) d.speakers.push(speaker(id, name));
  const sponsors: LiveSponsor[] = [1, 2, 3].map((n) => ({ id: 710 + n, productionId: 1, name: `Sponsor ${n}`, logoUrl: "", obligations: [{ what: "A 30-second spot before or after a segment", count: 2, stageId: STAGE }], createdAt: AT, updatedAt: AT }));
  let sid = 600;
  const people = (list: [number, Session["people"][number]["role"], boolean?][]) => list.map(([id, role, read]) => {
    const s = d.speakers.find((x) => x.id === id)!;
    return { speakerId: id, name: s.name, role, photoUrl: "", cutoutUrl: "", scriptRead: !!read, scriptReadBy: read ? "Stage manager" : "", scriptReadAt: read ? AT : "" };
  });
  const script = (sessionId: number, kind: Script["kind"], text: string, state: Script["state"], draftedBy = "alex"): Script =>
    ({ id: sessionId * 10 + (kind === "intro" ? 1 : 2), productionId: 1, sessionId, kind, sponsorId: null, text, audioUrl: "", version: 1, state, draftedBy, createdAt: AT, updatedAt: AT });
  const session = (a: string, b: string, title: string, kind: Session["kind"], o: Partial<Session> = {}): Session => ({
    id: ++sid, productionId: 1, stageId: STAGE, startsAt: T(a), endsAt: T(b), durationMinutes: Math.ceil((Date.parse(T(b)) - Date.parse(T(a))) / 60000), title, kind, status: "confirmed", sort: 0,
    mvOnly: false, notes: "", people: [], scripts: [], version: 3, changedSinceApproval: false, createdAt: AT, updatedAt: AT, format: null, seats: 0, openSeats: 0, parts: [], filledIn: true, ...o,
  });

  const s1 = session("09:00", "09:30", "Opening remarks", "segment", { format: "solo", seats: 1, people: people([[351, "speaker", true]]) });
  s1.scripts = [script(s1.id, "intro", "Good morning, and welcome to the Exhibit Hall Stage. To open our day, please welcome our first speaker.", "approved"), script(s1.id, "outro", "Thank you. Stay with us: the fireside chat is next.", "approved")];
  s1.parts = segmentParts(s1.id, {
    sponsor_open: file("Sponsor 1 spot", { sponsorId: 711, seconds: 30 }),
    intro: { scriptId: s1.scripts[0].id }, outro: { scriptId: s1.scripts[1].id },
    speakers: { mediaUrl: SAMPLE_VIDEO, mediaKind: "image", mediaLabel: "Event title card", layout: "beside" },
    sponsor_close: { sponsorId: 712, seconds: 30 },
  });

  const t1 = session("09:30", "09:35", "Transition", "transition", { parts: [] });
  t1.parts = [part(t1.id, "transition", 0, file("Event loop video", { seconds: 300 }))];

  const s2 = session("09:35", "10:05", "Fireside chat: life after service", "segment", {
    format: "fireside", seats: 3, people: people([[352, "moderator", true], [353, "speaker", false]]), changedSinceApproval: true, version: 4,
  });
  s2.scripts = [script(s2.id, "intro", "Our next conversation is about the first year home. Please welcome our moderator and two guests.", "draft"), script(s2.id, "outro", "Thank you both. We'll take a short break.", "approved")];
  s2.parts = segmentParts(s2.id, {
    sponsor_open: file("Sponsor 3 spot", { sponsorId: 713 }), intro: { scriptId: s2.scripts[0].id, seconds: 50 }, outro: { scriptId: s2.scripts[1].id },
    sponsor_close: file("Sponsor 1 spot", { sponsorId: 711 }),
  });

  const t2 = session("10:05", "10:10", "Transition", "transition");
  t2.parts = [part(t2.id, "transition", 0, file("Event loop video", { seconds: 300 }))];

  const s3 = session("10:10", "10:40", "Exhibitor spotlight", "segment", { format: "fireside", seats: 2, people: people([[352, "moderator", false]]) });
  s3.scripts = [script(s3.id, "intro", "Next, a look at the exhibit hall, with our moderator and an exhibitor.", "approved")];
  s3.parts = segmentParts(s3.id, {
    sponsor_open: file("Sponsor 2 spot", { sponsorId: 712 }), intro: { scriptId: s3.scripts[0].id, seconds: 40 }, outro: { on: false },
    speakers: { mediaUrl: SAMPLE_VIDEO, mediaKind: "image", mediaLabel: "Exhibitor logo", layout: "beside", source: "host_team" },
    sponsor_close: file("Sponsor 3 spot", { sponsorId: 713 }),
  });

  const b1 = session("10:40", "10:55", "Break", "break");
  b1.parts = [part(b1.id, "break", 0, file("Sponsor loop", { seconds: 900 }))];

  const all = [s1, t1, s2, t2, s3, b1];
  for (const x of all) { x.openSeats = Math.max(0, (x.seats ?? 0) - x.people.filter((p) => p.role === "speaker" || p.role === "moderator").length); for (const p of x.people) d.speakers.find((y) => y.id === p.speakerId)!.sessionIds.push(x.id); }
  d.sessions.push(...all);
  d.scripts.push(...all.flatMap((x) => x.scripts));
  d.ros[STAGE].changes.changed.push(s2.id);

  // The host team added a third person to the fireside chat; it waits for MV.
  const ap: Approval = { id: 950, productionId: 1, subjectType: "submission", subjectId: 1, version: 1, summary: "Speaker 3 · from the host team", requestedBy: "contributor@example.com", approverRole: "mv_producer", state: "pending", decidedBy: "", decidedAt: "", note: "", createdAt: AT, mine: false };
  d.approvals.unshift(ap);
  const submissions: Submission[] = [{
    id: 1, productionId: 1, kind: "speaker", state: "waiting_mv", from: "contributor@example.com", fromRole: "client_contributor", fromName: "Host team member",
    payload: { name: "Speaker 3", title: "", company: "", bio: "A short bio from the host team.", photoUrl: "", sessionId: s2.id }, fileCheck: null, approvalId: ap.id, decidedBy: "", decidedAt: "", note: "", resultId: null, createdAt: AT,
  }];

  const days: StageDay[] = [{ id: 1, productionId: 1, stageId: STAGE, day: DAY, startsAt: T("09:00"), endsAt: T("17:00"), segmentMinutes: 30, transitionMinutes: 5, tally: { seats: 0, named: 0, toName: 0, waitingOk: 0 }, updatedAt: AT }];
  d.v2 = { days, sponsors, submissions, checks: {} };
}

const dayOf = (iso: string) => new Date(Date.parse(iso) - 5 * 3600_000).toISOString().slice(0, 10);

function tally(d: Db, stageId: number, day: string) {
  const list = d.sessions.filter((x) => x.stageId === stageId && x.status !== "cancelled" && dayOf(x.startsAt) === day && x.format);
  let seats = 0, named = 0;
  for (const x of list) {
    if (!x.parts?.find((p) => p.kind === "speakers")?.on) continue;
    seats += x.seats ?? 0;
    named += Math.min(x.seats ?? 0, x.people.filter((p) => p.role === "speaker" || p.role === "moderator").length);
  }
  const waitingOk = (d.v2?.submissions ?? []).filter((s) => s.kind === "speaker" && s.state === "waiting_mv").length;
  return { seats, named, toName: seats - named, waitingOk };
}

const fresh = (x: Session) => { x.openSeats = Math.max(0, (x.seats ?? 0) - x.people.filter((p) => p.role === "speaker" || p.role === "moderator").length); return x; };

export function afterDecideV2(d: Db, a: Approval) {
  if (a.subjectType !== "submission" || !d.v2) return;
  const s = d.v2.submissions.find((x) => x.id === a.subjectId); if (!s) return;
  s.state = a.state === "approved" ? "approved" : "declined";
  s.decidedBy = a.decidedBy; s.decidedAt = a.decidedAt; s.note = a.note;
  if (s.state !== "approved") return;
  if (s.kind === "speaker") {
    const p = s.payload as { name: string; sessionId?: number | null };
    const sp = speaker(10_000 + s.id, p.name); d.speakers.push(sp); s.resultId = sp.id;
    const x = p.sessionId ? d.sessions.find((y) => y.id === p.sessionId) : null;
    if (x) { x.people.push({ speakerId: sp.id, name: sp.name, role: "speaker", photoUrl: "", cutoutUrl: "", scriptRead: false, scriptReadBy: "", scriptReadAt: "" }); sp.sessionIds.push(x.id); bump(d, x); fresh(x); }
  }
  if (s.kind === "media") {
    const m = s.payload as { sessionId: number; partId: number; mediaUrl: string; mediaLabel?: string; layout: SessionPart["layout"] };
    const x = d.sessions.find((y) => y.id === m.sessionId); const p = x?.parts?.find((y) => y.id === m.partId);
    if (x && p) { Object.assign(p, { mediaUrl: m.mediaUrl, mediaLabel: m.mediaLabel ?? "", layout: m.layout, source: "host_team", fileCheck: s.fileCheck, mediaState: "ready", mediaKind: s.fileCheck?.kind ?? "video" }); bump(d, x); s.resultId = p.id; }
  }
}

/** The same "changed since you approved" bookkeeping as phase 2's sessions. */
function bump(d: Db, x: Session) {
  const r = d.ros[x.stageId]; if (!r) return;
  if (r.state === "approved" || r.state === "in_review") { r.version++; r.state = r.approvedVersion ? "changes_pending" : "draft"; }
  x.version++; x.updatedAt = NOW();
  if (r.approvedVersion) { x.changedSinceApproval = true; if (!r.changes.added.includes(x.id) && !r.changes.changed.includes(x.id)) r.changes.changed.push(x.id); }
}

export function mockV2(c: Ctx, phase2: () => unknown): unknown {
  const { d, pid, v, parts, method, body, nf, deny, log } = c;
  const v2 = d.v2; if (!v2) return phase2();
  const role = v.myRole;
  const sub = parts[2];
  const edit = role === "mv_admin" || role === "mv_producer" || role === "mv_coordinator";

  if (sub === "sponsors" && method === "GET") return v2.sponsors.filter((s) => s.productionId === pid);
  if (sub === "stages" && parts[4] === "run-of-show") {
    const r = phase2() as RunOfShow;
    const stageId = Number(parts[3]);
    const days = v2.days.filter((x) => x.stageId === stageId).map((x) => ({ ...x, tally: tally(d, stageId, x.day) }));
    const ids = new Set(r.sessions.map((x) => x.id));
    const waiting = v2.submissions.filter((s) => s.state === "waiting_mv" && (isMv(role) || s.from === c.me) && (!("sessionId" in s.payload) || !s.payload.sessionId || ids.has(Number(s.payload.sessionId))));
    return { ...r, sessions: r.sessions.map((x) => ({ format: null, seats: 0, openSeats: 0, parts: [], filledIn: true, ...x })), days, waiting } satisfies RunOfShow;
  }
  if (sub === "stages" && parts[4] === "days") {
    const stageId = Number(parts[3]);
    if (method === "GET") return v2.days.filter((x) => x.stageId === stageId).map((x) => ({ ...x, tally: tally(d, stageId, x.day) }));
    if (!edit) deny();
    const day = parts[5];
    let x = v2.days.find((y) => y.stageId === stageId && y.day === day);
    if (parts[6] === "layout") {
      if (!x) c.bad("Set the day's start and end first.");
      return layout(c, x!);
    }
    if (!x) { x = { id: c.next(), productionId: pid, stageId, day, startsAt: T("09:00", day), endsAt: T("17:00", day), segmentMinutes: 30, transitionMinutes: 5, tally: tally(d, stageId, day), updatedAt: NOW() }; v2.days.push(x); }
    Object.assign(x, Object.fromEntries(Object.entries(body ?? {}).filter(([, y]) => y !== undefined)), { updatedAt: NOW() });
    if (x.endsAt <= x.startsAt) c.bad("The day has to end after it starts.");
    log(pid, "Changed the day's settings", "stage_day", x.id);
    return { ...x, tally: tally(d, stageId, day) };
  }
  if (sub === "sessions" && parts[4] === "parts") {
    if (!edit) deny();
    const x = d.sessions.find((y) => y.id === Number(parts[3]) && y.productionId === pid) ?? nf();
    const p = x.parts?.find((y) => y.id === Number(parts[5])) ?? nf();
    const b = body ?? {};
    Object.assign(p, Object.fromEntries(Object.entries(b).filter(([, y]) => y !== undefined)), { version: p.version + 1, updatedAt: NOW() });
    if (b.mediaUrl !== undefined) {
      if (!b.mediaUrl) Object.assign(p, { mediaKind: "", mediaLabel: "", mediaState: "none", fileCheck: null });
      else { const ck = Object.values(v2.checks).find((k) => k.url === b.mediaUrl) ?? check({ url: b.mediaUrl }); Object.assign(p, { fileCheck: ck, mediaKind: ck.kind, mediaState: ck.status === "ok" ? "ready" : "checking", seconds: ck.kind === "video" && ck.seconds ? ck.seconds : p.seconds }); }
    }
    bump(d, x); log(pid, `${b.on === false ? "Turned off" : b.on === true ? "Turned on" : "Changed"} a part of ${x.title}`, "session", x.id);
    return fresh(x);
  }
  if (sub === "sessions" && parts[4] === "people" && parts[6] === "script-read") {
    if (!edit && role !== "crew_lead") deny();
    const x = d.sessions.find((y) => y.id === Number(parts[3]) && y.productionId === pid) ?? nf();
    const p = x.people.find((y) => y.speakerId === Number(parts[5])) ?? nf();
    const read = body?.read !== false;
    Object.assign(p, { scriptRead: read, scriptReadBy: read ? c.me : "", scriptReadAt: read ? NOW() : "" });
    log(pid, `${read ? "Marked" : "Unmarked"} ${p.name}'s script as read`, "session", x.id);
    return x;
  }
  if (sub === "sessions" && (method === "POST" || method === "PATCH") && !parts[4]) {
    const fmt = body?.format, seats = body?.seats;
    const { format: _f, seats: _s, ...rest } = body ?? {};
    const x = mockPhase2With(c, rest, phase2) as Session;
    if (fmt !== undefined || seats !== undefined) {
      if (fmt === null) { x.format = null; x.seats = 0; for (const p of x.parts ?? []) p.on = false; }
      else {
        const f = fmt ?? x.format ?? "solo";
        const allowed = seatsFor(f);
        x.format = f; x.seats = allowed.includes(seats) ? seats : allowed.includes(x.seats ?? 0) ? x.seats! : allowed[0];
        if (x.kind !== "segment" && x.kind !== "transition" && x.kind !== "break") x.kind = "segment";
        if (!x.parts?.length) x.parts = segmentParts(x.id);
      }
    } else if (method === "POST" && (x.kind === "transition" || x.kind === "break") && !x.parts?.length) {
      x.parts = [part(x.id, x.kind, 0, { seconds: x.durationMinutes * 60 })];
    }
    x.parts ??= []; x.filledIn = true;
    return fresh(x);
  }
  if (sub === "submissions") {
    if (method === "GET") return v2.submissions.filter((s) => s.productionId === pid && (isMv(role) || s.from === c.me)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (!(HOST_TEAM_ROLES as readonly string[]).includes(role) || role === "client_viewer") deny();
    const kind = body?.kind;
    if (!["speaker", "sponsor", "media"].includes(kind)) c.bad("Send a speaker, a sponsor or a file.");
    if (role === "sponsor_contact" && kind === "speaker") deny();
    const ap: Approval = { id: c.next(), productionId: pid, subjectType: "submission", subjectId: 0, version: 1, summary: kind === "speaker" ? `${body.payload?.name ?? "A speaker"} · from the host team` : kind === "media" ? `${body.payload?.mediaLabel || "A file"} · from the host team` : `${body.payload?.name ?? "A sponsor"} · from the host team`, requestedBy: c.me, approverRole: "mv_producer", state: "pending", decidedBy: "", decidedAt: "", note: "", createdAt: NOW(), mine: false };
    const s: Submission = { id: c.next(), productionId: pid, kind, state: "waiting_mv", from: c.me, fromRole: role, fromName: "", payload: body.payload ?? {}, fileCheck: kind === "media" ? Object.values(v2.checks).find((k) => k.url === body.payload?.mediaUrl) ?? check({ url: body.payload?.mediaUrl ?? "" }) : null, approvalId: ap.id, decidedBy: "", decidedAt: "", note: "", resultId: null, createdAt: NOW() };
    ap.subjectId = s.id;
    d.approvals.unshift(ap); v2.submissions.unshift(s);
    log(pid, `Added ${ap.summary.replace(" · from the host team", "")} for MV to check`, "submission", s.id);
    return s;
  }
  if (sub === "media") {
    if (!isMv(role) && role !== "client_contributor" && role !== "sponsor_contact" && !(CLIENT_ROLES as readonly string[]).includes(role)) deny();
    if (parts[3] === "upload-url") return { uploadUrl: "mock:", url: `https://cdn.militaryvoices.ai/uploads/mock/${encodeURIComponent(String(body?.name ?? "file"))}` };
    if (method === "POST") {
      const id = c.next();
      const name = String(body?.label ?? body?.url ?? "");
      const image = /\.(png|jpe?g|webp|gif)$/i.test(name);
      // A 4K file comes back as a 1080p copy, as Engineering's checkMedia does (L6).
      v2.checks[id] = check({ url: body?.url ?? "", kind: image ? "image" : "video", seconds: image ? 0 : 42, converted: /4k/i.test(name), loudnessLufs: image ? null : -15, status: "ok", checkedAt: NOW() });
      return { checkId: id, check: { ...v2.checks[id], status: "running" } };
    }
    return v2.checks[Number(parts[3])] ?? nf();
  }
  return phase2();
}

/** Phase 2's session write with the v2 fields taken out (it doesn't know them). */
function mockPhase2With(c: Ctx, body: unknown, phase2: () => unknown) {
  const was = c.body; c.body = body;
  try { return phase2(); } finally { c.body = was; }
}

/** "Lay out the day": segments of segmentMinutes with a transition between each, skipping anything filled in. */
function layout(c: Ctx, day: StageDay) {
  const { d } = c;
  const created: number[] = [], kept: number[] = [];
  const on = d.sessions.filter((x) => x.stageId === day.stageId && dayOf(x.startsAt) === day.day);
  const busy = (a: number, b: number) => on.find((x) => Date.parse(x.startsAt) < b && Date.parse(x.endsAt) > a);
  let t = Date.parse(day.startsAt), n = on.filter((x) => x.format).length;
  const end = Date.parse(day.endsAt);
  while (t + day.segmentMinutes * 60_000 <= end) {
    const a = t, b = t + day.segmentMinutes * 60_000;
    const hit = busy(a, b);
    if (hit) { if (!kept.includes(hit.id)) kept.push(hit.id); t = Math.max(t + 60_000, Date.parse(hit.endsAt)); continue; }
    const x: Session = { id: c.next(), productionId: c.pid, stageId: day.stageId, startsAt: new Date(a).toISOString(), endsAt: new Date(b).toISOString(), durationMinutes: day.segmentMinutes, title: `Segment ${++n}`, kind: "segment", status: "draft", sort: 0, mvOnly: false, notes: "", people: [], scripts: [], version: 1, changedSinceApproval: false, createdAt: NOW(), updatedAt: NOW(), format: "solo", seats: 1, openSeats: 1, parts: [], filledIn: false };
    x.parts = segmentParts(x.id); d.sessions.push(x); on.push(x); created.push(x.id); bump(d, x);
    t = b;
    if (day.transitionMinutes && t + day.transitionMinutes * 60_000 + day.segmentMinutes * 60_000 <= end && !busy(t, t + day.transitionMinutes * 60_000)) {
      const y: Session = { ...x, id: c.next(), startsAt: new Date(t).toISOString(), endsAt: new Date(t + day.transitionMinutes * 60_000).toISOString(), durationMinutes: day.transitionMinutes, title: "Transition", kind: "transition", format: null, seats: 0, openSeats: 0, parts: [] };
      y.parts = [part(y.id, "transition", 0, { seconds: day.transitionMinutes * 60 })]; d.sessions.push(y); on.push(y); created.push(y.id);
      t += day.transitionMinutes * 60_000;
    }
  }
  c.log(c.pid, `Laid out ${day.day}: ${created.length} added`, "stage_day", day.id);
  const r = mockV2({ ...c, method: "GET", parts: ["productions", String(c.pid), "stages", String(day.stageId), "run-of-show"] }, () => phaseRos(c, day.stageId));
  return { day: { ...day, tally: tally(d, day.stageId, day.day) }, created, moved: [], removed: [], kept, runOfShow: r };
}
function phaseRos(c: Ctx, stageId: number): RunOfShow {
  const stage = c.d.stages.find((x) => x.id === stageId)!;
  const r = c.d.ros[stageId];
  const sessions = c.d.sessions.filter((x) => x.stageId === stageId).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.sort - b.sort);
  return { productionId: c.pid, stageId, stageName: stage.name, timezone: c.v.timezone, ...r, sessions };
}
