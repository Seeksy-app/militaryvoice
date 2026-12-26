import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ALEX_EMAIL, ALEX_JOB_LABEL, ALEX_JOBS, ALEX_NAME, CLIENT_ROLES, CREW_ROLES, HOST_TEAM_ROLES, INVITABLE_ROLES, LIVE_TEST_CLIENT, LIVE_TEST_CREW, MV_ROLES,
  PRODUCTION_STATUSES, ROLE_LABEL, type AlexJob, type Approval, type ApprovalDecision, type AuditEntry, type LiveMe, type LiveOrg, type LiveRole, type Member, type MemberInput,
  type MemberPatch, type Production, type ProductionInput, type ProductionStatus, type Stage, type StageInput, type Venue, type VenueInput,
  SESSION_KIND_LABEL, SESSION_KINDS, TEMPLATE_KIND_LABEL, type LiveSponsor, type LiveTemplate, type RunOfShow, type Script, type Session, type SessionInput,
  type SessionKind, type Speaker, type SpeakerInput, type ActivityEntry, type AiDecision, type AiProposal, type AiProposalKind, type ApprovalRequest,
  type FileCheck, type LayoutResult, type SessionPart, type SessionPartInput, type StageDay, type StageDayInput, type Submission, type SubmissionInput,
} from "@shared/live";
import { afterDecide, mineFor, mockPhase2, seedPhase2, type Db2 } from "./mock2";
import { afterDecideV2, mockV2, seedV2 } from "./mock3";

/**
 * Military Voices LIVE, phase 1 screens (Packet C) on Packet A's contract, shared/live.ts (frozen, add-only), under
 * /api/production/*. Production.can says what my role may do here; the server checks every call anyway.
 *
 * Mock: in local dev only, ?mock=client|crew|admin (remembered for the tab) answers every call from memory, so nothing
 * touches the live database and no invite can go out. Production builds never mock.
 */

export type Role = LiveRole;
export type MemberRole = Exclude<LiveRole, "mv_admin">;
export type { Approval, AuditEntry, LiveMe, LiveOrg, Member, Production, Stage, Venue };
export { ALEX_JOB_LABEL, ALEX_JOBS, CLIENT_ROLES, CREW_ROLES, HOST_TEAM_ROLES, MV_ROLES, ROLE_LABEL };
export type { AlexJob };
export type Status = ProductionStatus;
export const STATUSES = PRODUCTION_STATUSES;
export const STATUS_LABEL: Record<Status, string> = {
  scoping: "Scoping", planning: "Planning", rehearsal: "Rehearsal", live: "Show days", post: "Post", delivered: "Delivered", closed: "Closed",
};

export type Side = "mv" | "crew" | "client";
/** Alex is MV's own team member (no org), so she sits with MilitaryVoices.io, never with the client. */
export const sideOf = (r: Role | null | undefined): Side => (!r || r === "alex" || r.startsWith("mv_") ? "mv" : r.startsWith("crew_") ? "crew" : "client");
/** Who may change Alex's jobs or take her off and back on (the server checks too). */
export const canManageAlex = (p: Production | null | undefined) => p?.myRole === "mv_admin" || p?.myRole === "mv_coordinator";
/** The name an audit line shows: Alex under her name, our scripts as "Automatic", people by email. */
export const auditWho = (a: AuditEntry) => (a.actor === "alex" ? ALEX_NAME : a.actor === "script" ? "Automatic" : a.who);

/** Roles this person may give on a production (from can.invite and their role, as the routes table says). */
export function assignable(p: Production | null | undefined): MemberRole[] {
  if (!p?.can.invite) return [];
  // INVITABLE_ROLES: never Alex, who comes with the production.
  if (p.myRole === "mv_admin" || p.myRole === "mv_coordinator") return [...INVITABLE_ROLES];
  if (p.myRole === "crew_lead") return ["crew_operator"];
  // Run of show v2: the host team's "can add" role, and (A6) a Sponsor Contact, who speaks for one sponsor.
  if (p.myRole === "client_admin") return ["client_reviewer", "client_contributor", "client_viewer", "sponsor_contact"];
  return [];
}

/** Audit and activity lines are codes ("session.updated", "alex.proposed.bio"); screens say them in plain words. */
const SUBJECT_WORD: Record<string, string> = {
  run_of_show: "the run of show", speaker: "a speaker", script: "a script", session: "a session", template: "a message", go_no_go: "a go / no-go",
  production: "the production", member: "a person", stage: "a stage", venue: "a venue", org: "the client's look", sponsor: "a sponsor", asset: "a clip",
};
const VERB: Record<string, string> = { created: "Added", updated: "Edited", removed: "Removed", invited: "Saved an invite for", reinvited: "Saved a new invite for", added: "Added", joined: "Joined" };
const ALEX_WORD: Record<string, string> = {
  bio: "Drafted a bio", headshot: "Found a headshot", cutout: "Cut out a headshot", pronunciation: "Guessed how to say a name", links: "Found links",
  intro: "Drafted an intro", transition: "Drafted a transition", sponsor_read: "Drafted a sponsor read", missing_info: "Flagged missing information",
};
export function whatSays(what: string, subjectType = ""): string {
  if (!/^[a-z_]+(\.[a-z_]+)+$/.test(what)) return what; // already words
  const [a, b, c] = what.split(".");
  const subj = SUBJECT_WORD[subjectType] ?? SUBJECT_WORD[a] ?? (subjectType || a).replace(/_/g, " ");
  if (a === "alex") return b === "proposed" ? ALEX_WORD[c] ?? `Proposed ${c?.replace(/_/g, " ")}` : `${b === "accepted" ? "Had a draft accepted" : b === "rejected" ? "Had a draft turned down" : what}`;
  if (a === "approval") return b === "requested" ? `Sent ${subj} for approval` : b === "approved" ? `Approved ${subj}` : b === "changes_requested" ? `Asked for changes to ${subj}` : b === "withdrawn" ? `Replaced an older request for ${subj}` : `${b} ${subj}`;
  if (a === "run_of_show" && b === "frozen") return "Locked in the approved run of show";
  if (a === "console" && b === "updated") return "Updated the stage studio's console";
  if (a === "production" && b === "created") return "Created the production";
  if (a === "member" && b === "joined") return "Joined the production";
  if (a === "member" && b === "updated") return "Changed a person's role or access";
  return `${VERB[b] ?? b.replace(/_/g, " ")} ${SUBJECT_WORD[a] ?? a.replace(/_/g, " ")}`;
}

/* ------------------------------------------------------------------ transport */

export class LiveError extends Error { constructor(public status: number, message: string) { super(message); } }

const MOCK_KEY = "live:mock";
type As = "admin" | "client" | "crew";
export function mockAs(): As | null {
  if (!import.meta.env.DEV || typeof window === "undefined") return null;
  const ok = (v: string | null): v is As => v === "admin" || v === "client" || v === "crew";
  const q = new URLSearchParams(window.location.search).get("mock");
  try {
    if (q) sessionStorage.setItem(MOCK_KEY, q);
    const v = q ?? sessionStorage.getItem(MOCK_KEY);
    return ok(v) ? v : null;
  } catch { return ok(q) ? q : null; }
}

async function live<T>(method: string, path: string, body?: unknown): Promise<T> {
  const as = mockAs();
  if (as && MOCK) return MOCK(as, method, path, body) as T;
  const r = await fetch(`/api/production${path}`, {
    method, credentials: "include", cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new LiveError(r.status, data?.message || "Something went wrong. Try again.");
  return data as T;
}

/* ------------------------------------------------------------------ hooks */

const K = "/api/production";
export const useMe = () => useQuery<LiveMe, LiveError>({ queryKey: [K, "me"], queryFn: () => live("GET", "/me"), retry: false, staleTime: 30_000 });
export const useProductions = (on: boolean) =>
  useQuery<Production[], LiveError>({ queryKey: [K, "productions"], queryFn: () => live("GET", "/productions"), enabled: on, retry: false, staleTime: 30_000 });
export const useProduction = (id: number | null) =>
  useQuery<Production, LiveError>({ queryKey: [K, "productions", id], queryFn: () => live("GET", `/productions/${id}`), enabled: !!id, retry: false });
export const useStages = (id: number | null, verify = false) =>
  useQuery<Stage[], LiveError>({ refetchOnMount: verify ? "always" : true, queryKey: [K, "productions", id, "stages"], queryFn: () => live("GET", `/productions/${id}/stages`), enabled: !!id });
export const useMembers = (id: number | null) =>
  useQuery<Member[], LiveError>({ queryKey: [K, "productions", id, "members"], queryFn: () => live("GET", `/productions/${id}/members`), enabled: !!id });
/** MV and client roles only (crew see none), so callers pass null for crew. */
export const useApprovals = (id: number | null) =>
  useQuery<Approval[], LiveError>({ queryKey: [K, "productions", id, "approvals"], queryFn: () => live("GET", `/productions/${id}/approvals`), enabled: !!id });
export const useAudit = (id: number | null) =>
  useQuery<AuditEntry[], LiveError>({ queryKey: [K, "productions", id, "audit"], queryFn: () => live("GET", `/productions/${id}/audit`), enabled: !!id });
/** MV roles and admins only. */
export const useVenues = (on: boolean) => useQuery<Venue[], LiveError>({ queryKey: [K, "venues"], queryFn: () => live("GET", "/venues"), enabled: on });
export const useOrgs = (kind: "client" | "vendor", on: boolean) =>
  useQuery<LiveOrg[], LiveError>({ queryKey: [K, "orgs", kind], queryFn: () => live("GET", `/orgs?kind=${kind}`), enabled: on });

/** One write; refreshes everything under /api/production afterwards. */
function useWrite<B, T>(method: "POST" | "PATCH" | "PUT", path: (b: B) => string, send: (b: B) => unknown = (b) => b) {
  const qc = useQueryClient();
  return useMutation<T, LiveError, B>({
    mutationFn: (b) => live<T>(method, path(b), send(b)),
    onSuccess: () => qc.invalidateQueries({ queryKey: [K] }),
  });
}
export const useCreateProduction = () => useWrite<ProductionInput, Production>("POST", () => "/productions");
export const usePatchProduction = (id: number) => useWrite<ProductionInput, Production>("PATCH", () => `/productions/${id}`);
export const useAddStage = (id: number) => useWrite<StageInput, Stage>("POST", () => `/productions/${id}/stages`);
export const useAddVenue = () => useWrite<VenueInput, Venue>("POST", () => "/venues");
export const useInvite = (id: number) => useWrite<MemberInput, Member>("POST", () => `/productions/${id}/members`);
export const usePatchMember = (id: number, memberId: number) => useWrite<MemberPatch, Member>("PATCH", () => `/productions/${id}/members/${memberId}`);
/** The client's logo and portal colour, kept on the org, so every production for that client shows it (MV roles and admins). */
export const usePatchOrg = (orgId: number) => useWrite<{ logoUrl?: string; brandColor?: string }, LiveOrg>("PATCH", () => `/orgs/${orgId}`);
export const useDecide = () =>
  useWrite<ApprovalDecision & { id: number }, Approval>("POST", (b) => `/approvals/${b.id}/decide`, ({ decision, note }) => ({ decision, note }));

/* ------------------------------------------------------------------ phase 2: Programme (Packet A's contract, 27 Nov) */

export type { LiveSponsor, LiveTemplate, RunOfShow, Script, Session, SessionInput, SessionKind, Speaker, SpeakerInput };
export { SESSION_KIND_LABEL, SESSION_KINDS, TEMPLATE_KIND_LABEL };

export type { ActivityEntry, AiDecision, AiProposal, AiProposalKind, ApprovalRequest };
/** Alex's switches on this production. Not in the contract yet (asked of Podcasting 27 Nov); mocked until then. */
export type AlexState = { send: boolean; voice: boolean; held: number; coordinatorAt: string };

/** A route that hasn't landed answers 404: screens say "not switched on yet", never an error. */
export const notYet = (e: LiveError | null | undefined) => e?.status === 404;

export const useRunOfShow = (id: number | null, stageId: number | null) =>
  useQuery<RunOfShow, LiveError>({ queryKey: [K, "productions", id, "ros", stageId], queryFn: () => live("GET", `/productions/${id}/stages/${stageId}/run-of-show`), enabled: !!id && !!stageId, retry: false });
export const useSpeakers = (id: number | null) =>
  useQuery<Speaker[], LiveError>({ queryKey: [K, "productions", id, "speakers"], queryFn: () => live("GET", `/productions/${id}/speakers`), enabled: !!id, retry: false });
export const useTemplates = (id: number | null) =>
  useQuery<LiveTemplate[], LiveError>({ queryKey: [K, "productions", id, "templates"], queryFn: () => live("GET", `/productions/${id}/templates`), enabled: !!id, retry: false });
export const useAlexQueue = (id: number | null) =>
  useQuery<AiProposal[], LiveError>({ queryKey: [K, "productions", id, "ai-actions"], queryFn: () => live("GET", `/productions/${id}/ai-actions?state=proposed`), enabled: !!id, retry: false });
export const useAlexState = (id: number | null) =>
  useQuery<AlexState, LiveError>({ queryKey: [K, "productions", id, "alex"], queryFn: () => live("GET", `/productions/${id}/alex`), enabled: !!id, retry: false });
/** The merged timeline (Packet A step 6); until it lands, the phase 1 audit log in the same shape. */
export const useActivity = (id: number | null, who: "" | "alex" = "") =>
  useQuery<ActivityEntry[], LiveError>({
    queryKey: [K, "productions", id, "activity", who], enabled: !!id, retry: false,
    queryFn: async () => {
      try { return await live<ActivityEntry[]>("GET", `/productions/${id}/activity${who ? `?who=${who}` : ""}`); } catch (e) {
        if (!notYet(e as LiveError)) throw e;
        const rows = await live<AuditEntry[]>("GET", `/productions/${id}/audit`);
        return rows.map((r) => ({ id: `audit-${r.id}`, at: r.at, who: r.who, actor: r.actor ?? "person", what: r.what, subjectType: r.subjectType, subjectId: r.subjectId, aiActionId: r.aiActionId ?? null }));
      }
    },
  });

function useDelete(path: (x: number) => string) {
  const qc = useQueryClient();
  return useMutation<{ ok: true }, LiveError, number>({ mutationFn: (x) => live("DELETE", path(x)), onSuccess: () => qc.invalidateQueries({ queryKey: [K] }) });
}
export const useAddSession = (id: number) => useWrite<SessionInput, Session>("POST", () => `/productions/${id}/sessions`);
export const usePatchSession = (id: number) => useWrite<SessionInput & { sessionId: number }, Session>("PATCH", (b) => `/productions/${id}/sessions/${b.sessionId}`, ({ sessionId: _, ...b }) => b);
export const useDeleteSession = (id: number) => useDelete((x) => `/productions/${id}/sessions/${x}`);
export const useAddSpeaker = (id: number) => useWrite<SpeakerInput, Speaker>("POST", () => `/productions/${id}/speakers`);
export const usePatchSpeaker = (id: number) => useWrite<SpeakerInput & { speakerId: number }, Speaker>("PATCH", (b) => `/productions/${id}/speakers/${b.speakerId}`, ({ speakerId: _, ...b }) => b);
export const usePatchScript = (id: number) => useWrite<{ scriptId: number; text: string }, Script>("PATCH", (b) => `/productions/${id}/scripts/${b.scriptId}`, ({ text }) => ({ text }));
export const usePatchTemplate = (id: number) => useWrite<{ templateId: number; subject?: string; text?: string }, LiveTemplate>("PATCH", (b) => `/productions/${id}/templates/${b.templateId}`, ({ templateId: _, ...b }) => b);
/** Send to the client at its current version: a run of show (subjectId = stage id), a speaker or a script. */
export const useRequestApproval = (id: number) =>
  useWrite<ApprovalRequest, Approval>("POST", () => `/productions/${id}/approvals`);
export const useDecideAlex = (id: number) =>
  useWrite<AiDecision & { actionId: number }, AiProposal>("POST", (b) => `/productions/${id}/ai-actions/${b.actionId}`, ({ actionId: _, ...b }) => b);

/* ------------------------------------------------------------------ run of show v2 (Packet A's contract, 29 Nov) */

export type { FileCheck, LayoutResult, SessionPart, SessionPartInput, StageDay, StageDayInput, Submission, SubmissionInput };
export const useSponsors = (id: number | null) =>
  useQuery<LiveSponsor[], LiveError>({ queryKey: [K, "productions", id, "sponsors"], queryFn: () => live("GET", `/productions/${id}/sponsors`), enabled: !!id, retry: false });
export const usePatchPart = (id: number) =>
  useWrite<SessionPartInput & { sessionId: number; partId: number }, Session>("PATCH", (b) => `/productions/${id}/sessions/${b.sessionId}/parts/${b.partId}`, ({ sessionId: _, partId: __, ...b }) => b);
/** L1 "no script, no air": the stage manager marks a person's script as read. */
export const useScriptRead = (id: number) =>
  useWrite<{ sessionId: number; speakerId: number; read: boolean }, Session>("POST", (b) => `/productions/${id}/sessions/${b.sessionId}/people/${b.speakerId}/script-read`, ({ read }) => ({ read }));
export const usePutDay = (id: number, stageId: number) =>
  useWrite<StageDayInput & { day: string }, StageDay>("PUT", (b) => `/productions/${id}/stages/${stageId}/days/${b.day}`, ({ day: _, ...b }) => b);
/** "Lay out the day": fills the gaps; never moves or removes a filled-in session. */
export const useLayoutDay = (id: number, stageId: number) =>
  useWrite<{ day: string }, LayoutResult>("POST", (b) => `/productions/${id}/stages/${stageId}/days/${b.day}/layout`, () => ({}));
export const useSubmissions = (id: number | null) =>
  useQuery<Submission[], LiveError>({ queryKey: [K, "productions", id, "submissions"], queryFn: () => live("GET", `/productions/${id}/submissions`), enabled: !!id, retry: false });
export const useAddSubmission = (id: number) => useWrite<SubmissionInput, Submission>("POST", () => `/productions/${id}/submissions`);
/** A file for a part: a signed R2 PUT, then the check (L6). */
export const mediaUploadUrl = (id: number, f: { name: string; type: string; size: number }) => live<{ uploadUrl: string; url: string }>("POST", `/productions/${id}/media/upload-url`, f);
export const startMediaCheck = (id: number, url: string, label?: string) => live<{ checkId: number; check: FileCheck }>("POST", `/productions/${id}/media`, { url, label });
export const getMediaCheck = (id: number, checkId: number) => live<FileCheck>("GET", `/productions/${id}/media/${checkId}`);
/** True in the dev mock, where a file is never really uploaded. */
export const isMock = () => !!mockAs();

/* ------------------------------------------------------------------ dev mock (never in a production build) */

export type Db = { productions: Omit<Production, "myRole" | "can" | "stageCount" | "memberCount">[]; orgs: LiveOrg[]; venues: Venue[]; stages: Stage[]; members: Member[]; approvals: Approval[]; audit: AuditEntry[]; seq: number } & Db2;
let db: Db | null = null;
const now = () => new Date().toISOString();
const ME: Record<As, string> = { admin: "admin@militaryvoices.ai", client: LIVE_TEST_CLIENT, crew: LIVE_TEST_CREW };

function seed(): Db {
  const p2 = seedPhase2();
  const b = seed1();
  const d: Db = { ...b, ...p2, audit: [...p2.audit, ...b.audit] };
  seedV2(d);
  return d;
}
function seed1(): Omit<Db, keyof Db2> {
  const client: LiveOrg = { id: 501, name: "Test Client Org", kind: "client", logoUrl: "", brandColor: "#7a1f2b", slug: "test-client" };
  const client2: LiveOrg = { id: 502, name: "Second Test Org", kind: "client", logoUrl: "", brandColor: "", slug: "second-test" };
  const vendor: LiveOrg = { id: 601, name: "Test AV Vendor", kind: "vendor", logoUrl: "", brandColor: "", slug: "test-av-vendor" };
  const base = { timezone: "America/Chicago", eventId: null, createdAt: now(), updatedAt: now() };
  const m = (id: number, productionId: number, email: string, name: string, org: LiveOrg | null, role: MemberRole, status: Member["status"], invitedBy = "producer@militaryvoices.ai"): Member =>
    ({ id, productionId, email, name, org, role, status, invitedBy, createdAt: now(), inviteSent: false, ai: role === "alex", jobs: role === "alex" ? [...ALEX_JOBS] : [] });
  return {
    productions: [
      { ...base, id: 1, name: "National Convention · Exhibit Hall Stage", status: "planning", org: client, startsOn: "2027-07-24", endsOn: "2027-07-27", scope: "One stage, three cameras, remote production, client approvals, post within 14 days." },
      { ...base, id: 2, name: "Fall Leadership Summit", status: "scoping", org: client2, startsOn: "2027-10-12", endsOn: "2027-10-13", scope: "" },
    ],
    orgs: [client, client2, vendor],
    venues: [{ id: 31, name: "Convention Center", address: "Test City, TX", timezone: "America/Chicago", power: "", network: "", createdAt: now() }],
    stages: [
      { id: 41, productionId: 1, name: "Exhibit Hall Stage", venue: { id: 31, name: "Convention Center" }, studioId: null, ingestProfile: "", createdAt: now() },
      { id: 42, productionId: 1, name: "Main Hall", venue: { id: 31, name: "Convention Center" }, studioId: null, ingestProfile: "", createdAt: now() },
    ],
    members: [
      m(10, 1, ALEX_EMAIL, ALEX_NAME, null, "alex", "active", "producer@militaryvoices.ai"),
      m(11, 1, "producer@militaryvoices.ai", "MV Producer", null, "mv_producer", "active", ""),
      m(12, 1, LIVE_TEST_CREW, "Test Crew Lead", vendor, "crew_lead", "active"),
      m(13, 1, "cam1@example.com", "Camera operator", vendor, "crew_operator", "invited", LIVE_TEST_CREW),
      m(14, 1, LIVE_TEST_CLIENT, "Test Client Admin", client, "client_admin", "active"),
      m(15, 1, "reviewer@example.com", "Client reviewer", client, "client_reviewer", "invited", LIVE_TEST_CLIENT),
      m(20, 2, ALEX_EMAIL, ALEX_NAME, null, "alex", "active", "producer@militaryvoices.ai"),
      m(21, 2, "producer@militaryvoices.ai", "MV Producer", null, "mv_producer", "active", ""),
    ],
    approvals: [], seq: 1000,
    audit: [
      { id: 2, productionId: 1, who: ALEX_EMAIL, what: "Drafted the run of show", subjectType: "production", subjectId: 1, before: null, after: null, at: now(), actor: "alex", aiActionId: 1 },
      { id: 1, productionId: 1, who: "producer@militaryvoices.ai", what: "Created the production", subjectType: "production", subjectId: 1, before: null, after: null, at: now(), actor: "person", aiActionId: null },
    ],
  };
}

function mock(as: As, method: string, path: string, body: any): unknown {
  db ??= seed();
  const d = db;
  const me = ME[as];
  const nf = () => { throw new LiveError(404, "That isn't here."); };
  const deny = () => { throw new LiveError(403, "You don't have access to that."); };
  const mine = (pid: number) => d.members.find((x) => x.productionId === pid && x.email === me && x.status !== "removed");
  const roleOn = (pid: number): Role | null => (as === "admin" ? "mv_admin" : mine(pid)?.role ?? null);
  const log = (pid: number | null, what: string, subjectType: string, subjectId: number) => d.audit.unshift({ id: ++d.seq, productionId: pid, who: me, what, subjectType, subjectId, before: null, after: null, at: now(), actor: "person", aiActionId: null });
  const view = (p: Db["productions"][number]): Production => {
    const r = roleOn(p.id)!;
    const mvEdit = r === "mv_admin" || r === "mv_producer" || r === "mv_coordinator";
    return {
      ...p, myRole: r,
      stageCount: d.stages.filter((s) => s.productionId === p.id).length,
      memberCount: d.members.filter((x) => x.productionId === p.id && x.status !== "removed").length,
      can: { edit: mvEdit, invite: r === "mv_admin" || r === "mv_coordinator" || r === "crew_lead" || r === "client_admin", stages: mvEdit, audit: mvEdit, approve: r === "client_admin" || r === "client_reviewer" },
    };
  };
  const [rawPath, qs] = path.split("?");
  const parts = rawPath.split("/").filter(Boolean);
  const anyMv = as === "admin" || d.members.some((x) => x.email === me && sideOf(x.role) === "mv");

  if (parts[0] === "me") return { email: me, admin: as === "admin", open: true, productions: d.productions.filter((p) => roleOn(p.id)).length } satisfies LiveMe;
  if (parts[0] === "orgs" && parts[1] && method === "PATCH") {
    if (!anyMv) deny();
    const o = d.orgs.find((x) => x.id === Number(parts[1])); if (!o) throw new LiveError(404, "That organization isn't here.");
    if (body?.logoUrl !== undefined && body.logoUrl !== "" && !/^https:\/\//.test(body.logoUrl)) throw new LiveError(400, "Logo links start with https://.");
    if (body?.brandColor !== undefined && body.brandColor !== "" && !/^#[0-9a-f]{6}$/i.test(body.brandColor)) throw new LiveError(400, "Brand colors are written #RRGGBB.");
    if (body?.logoUrl !== undefined) o.logoUrl = body.logoUrl;
    if (body?.brandColor !== undefined) o.brandColor = body.brandColor.toLowerCase();
    return o;
  }
  if (parts[0] === "orgs") { if (!anyMv) deny(); const kind = new URLSearchParams(qs).get("kind"); return d.orgs.filter((o) => !kind || o.kind === kind); }
  if (parts[0] === "venues") {
    if (!anyMv) deny();
    if (method === "GET") return d.venues;
    const v: Venue = { id: ++d.seq, name: String(body?.name ?? "").trim(), address: body?.address ?? "", timezone: body?.timezone ?? "America/New_York", power: "", network: "", createdAt: now() };
    d.venues.push(v); log(null, `Added venue ${v.name}`, "venue", v.id); return v;
  }
  if (parts[0] === "approvals") {
    const a = d.approvals.find((x) => x.id === Number(parts[1])) ?? nf()!;
    const p = d.productions.find((x) => x.id === a.productionId);
    if (!p || !mineFor(a, roleOn(p.id) ?? "client_viewer", me)) deny();
    Object.assign(a, { state: body?.decision, note: body?.note ?? "", decidedBy: me, decidedAt: now(), mine: false });
    afterDecide(d, a); afterDecideV2(d, a);
    return a;
  }
  if (parts[0] !== "productions") nf();
  if (parts.length === 1) {
    if (method === "GET") return d.productions.filter((p) => roleOn(p.id)).map(view);
    if (as !== "admin") deny();
    let org: LiveOrg | null = d.orgs.find((o) => o.id === body?.orgId) ?? null;
    if (body?.newOrg?.name) { org = { id: ++d.seq, name: body.newOrg.name, kind: "client", logoUrl: "", brandColor: body.newOrg.brandColor ?? "", slug: slugify(body.newOrg.name) }; d.orgs.push(org); }
    const p = { id: ++d.seq, name: String(body?.name ?? "").trim(), status: "scoping" as Status, org, startsOn: body?.startsOn ?? "", endsOn: body?.endsOn ?? "", timezone: body?.timezone ?? "America/New_York", scope: body?.scope ?? "", eventId: null, createdAt: now(), updatedAt: now() };
    d.productions.unshift(p); log(p.id, "Created the production", "production", p.id);
    d.members.push({ id: ++d.seq, productionId: p.id, email: ALEX_EMAIL, name: ALEX_NAME, org: null, role: "alex", status: "active", invitedBy: me, createdAt: now(), inviteSent: false, ai: true, jobs: [...ALEX_JOBS] });
    return view(p);
  }
  const pid = Number(parts[1]);
  const p = d.productions.find((x) => x.id === pid);
  if (!p || !roleOn(pid)) nf();
  const v = view(p!);
  const sub = parts[2];
  if (!sub) {
    if (method === "GET") return v;
    if (!v.can.edit) deny();
    const { name, status, startsOn, endsOn, timezone, scope } = body ?? {};
    Object.assign(p!, Object.fromEntries(Object.entries({ name, status, startsOn, endsOn, timezone, scope }).filter(([, x]) => x !== undefined)), { updatedAt: now() });
    log(pid, "Edited the production", "production", pid); return view(p!);
  }
  if (sub === "stages" && parts.length === 3) {
    if (method === "GET") return d.stages.filter((s) => s.productionId === pid);
    if (!v.can.stages) deny();
    const venue = d.venues.find((x) => x.id === body?.venueId);
    const s: Stage = { id: ++d.seq, productionId: pid, name: String(body?.name ?? "").trim(), venue: venue ? { id: venue.id, name: venue.name } : null, studioId: null, ingestProfile: "", createdAt: now() };
    d.stages.push(s); log(pid, `Added stage ${s.name}`, "stage", s.id); return s;
  }
  if (sub === "members") {
    const self = mine(pid);
    const side = sideOf(v.myRole);
    // As the server: MV see every row, removed ones too; Crew Leads and Client Admins their own org's live rows; others themselves.
    const seen = (x: Member) => x.productionId === pid && (side === "mv" || (x.status !== "removed" && ((v.myRole === "crew_lead" || v.myRole === "client_admin") ? x.org?.id === self?.org?.id : x.email === me)));
    if (method === "GET") return d.members.filter(seen);
    const allowed = assignable(v);
    if (method === "POST") {
      if (!allowed.includes(body?.role)) deny();
      sponsorRule(body?.role, body?.sponsorId, (d.v2?.sponsors ?? []).filter((x) => x.productionId === pid));
      const email = String(body?.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new LiveError(400, "That email doesn't look right.");
      if (email === ALEX_EMAIL) throw new LiveError(400, "Alex is added with the production.");
      if (d.members.some((x) => x.productionId === pid && x.email === email && x.status !== "removed")) throw new LiveError(409, "They're already on this production.");
      let org: LiveOrg | null = side === "mv" ? d.orgs.find((o) => o.id === body?.orgId) ?? null : self?.org ?? null;
      if (side === "mv" && body?.newOrg?.name) { org = { id: ++d.seq, name: body.newOrg.name, kind: body.newOrg.kind, logoUrl: "", brandColor: "", slug: slugify(body.newOrg.name) }; d.orgs.push(org); }
      if (sideOf(body.role) === "mv") org = null;
      const nm: Member = { id: ++d.seq, productionId: pid, email, name: String(body?.name ?? "").trim(), org, role: body.role, status: "invited", invitedBy: me, createdAt: now(), inviteSent: false, sponsorId: body.role === "sponsor_contact" ? Number(body.sponsorId) : null };
      d.members.push(nm); log(pid, `Saved an invite for ${email} as ${ROLE_LABEL[nm.role]}`, "member", nm.id); return nm;
    }
    const x = d.members.find((y) => y.id === Number(parts[3]));
    if (!x || !seen(x)) nf();
    if (x!.role === "alex") {
      if (!canManageAlex(v)) throw new LiveError(403, "You can't change Alex's jobs.");
      if (body?.role !== undefined || body?.name !== undefined) throw new LiveError(400, "Alex's role and name don't change.");
      if (body?.jobs !== undefined) x!.jobs = (ALEX_JOBS as readonly AlexJob[]).filter((j) => body.jobs.includes(j));
      if (body?.status) x!.status = body.status;
      log(pid, body?.status === "removed" ? "Took Alex off" : body?.status === "active" ? "Put Alex back" : "Changed Alex's jobs", "member", x!.id); return x;
    }
    if (x!.email === me || !allowed.includes(x!.role) || (body?.role && !allowed.includes(body.role))) deny();
    const role = body?.role ?? x!.role;
    if (body?.role !== undefined || body?.sponsorId !== undefined) sponsorRule(role, body?.sponsorId ?? (role === "sponsor_contact" ? x!.sponsorId : null), (d.v2?.sponsors ?? []).filter((y) => y.productionId === pid));
    Object.assign(x!, body?.role ? { role: body.role } : {}, body?.status ? { status: body.status } : {}, body?.role !== undefined || body?.sponsorId !== undefined ? { sponsorId: role === "sponsor_contact" ? Number(body?.sponsorId ?? x!.sponsorId) : null } : {});
    log(pid, body?.status === "removed" ? `Removed ${x!.email}` : `Changed ${x!.email} to ${ROLE_LABEL[x!.role]}`, "member", x!.id); return x;
  }
  if (sub === "audit") { if (!v.can.audit) deny(); return d.audit.filter((a) => a.productionId === pid || a.productionId === null).slice(0, 200); }
  const ctx = { d, me, pid, v, parts, qs, method, body, nf, deny, log, next: () => ++d.seq, bad: (m: string): never => { throw new LiveError(400, m); } };
  return mockV2(ctx, () => mockPhase2(ctx));
}

/** A6, as the server: a Sponsor Contact speaks for one sponsor of this production; nobody else has one. */
function sponsorRule(role: string, sponsorId: unknown, sponsors: LiveSponsor[]) {
  if (role === "sponsor_contact") {
    if (!sponsorId || !sponsors.some((s) => s.id === Number(sponsorId))) throw new LiveError(400, "Pick the sponsor they speak for.");
  } else if (sponsorId) throw new LiveError(400, "Only a Sponsor Contact has a sponsor.");
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Only a dev build keeps the mock; a production build drops it and its sample rows. */
const MOCK = import.meta.env.DEV ? mock : null;
