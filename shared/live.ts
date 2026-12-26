/**
 * Military Voices LIVE, phase 1 API contract (Packet A, Podcasting, 26 Nov 2026). FROZEN: UI/UX builds against
 * these shapes. Add fields only; never rename or remove one without telling UI/UX first.
 *
 * Every route is under /api/production/*, signed in with the ordinary emailed-code session (clients and crew too).
 * Access comes only from production_members, never admin_users; a platform admin (admin session) passes everywhere
 * except approving (the client approves content, and nobody approves their own change).
 * While the setting live:on is off, only platform admins (and the two test logins below) get past the gate (403).
 *
 * Errors are always { message } with 400 (bad input), 401 (not signed in), 403 (not your role / gate off),
 * 404 (no such thing, or not one you can see: we never say which), 409 (conflict, e.g. already a member).
 */

/** Roles, held per production. mv_admin is never stored: it's what a platform admin is on every production. */
export const LIVE_ROLES = ["mv_admin", "mv_producer", "mv_coordinator", "mv_editor", "crew_lead", "crew_operator", "client_admin", "client_reviewer", "client_viewer", "alex",
  /* Run of show v2 (29 Nov): the host team's "can add" role and the sponsor-only role. See the v2 block at the end. */
  "client_contributor", "sponsor_contact"] as const;
export type LiveRole = (typeof LIVE_ROLES)[number];
/** The roles a production_members row can hold (alex included: her row is made with the production). */
export const MEMBER_ROLES = LIVE_ROLES.filter((r) => r !== "mv_admin") as Exclude<LiveRole, "mv_admin">[];
/** The roles a person can be invited to: every member role but Alex's. Use this for role pickers. */
export const INVITABLE_ROLES = MEMBER_ROLES.filter((r) => r !== "alex") as Exclude<LiveRole, "mv_admin" | "alex">[];
export const MV_ROLES: LiveRole[] = ["mv_admin", "mv_producer", "mv_coordinator", "mv_editor"];
export const CREW_ROLES: LiveRole[] = ["crew_lead", "crew_operator"];
/** The client's side: reads the run of show as a client (no mvOnly rows, no MV notes). client_contributor reads like a
 *  viewer and adds through submissions; it never approves. sponsor_contact is NOT here: it sees only its own sponsor. */
export const CLIENT_ROLES: LiveRole[] = ["client_admin", "client_reviewer", "client_viewer", "client_contributor"];
/** Everyone on the host team, for the "Your team" role picker (client_admin invites these, stored only). */
export const HOST_TEAM_ROLES: LiveRole[] = [...CLIENT_ROLES, "sponsor_contact"];
/** Plain-word names for screens. */
export const ROLE_LABEL: Record<LiveRole, string> = {
  mv_admin: "MV Admin", mv_producer: "MV Producer", mv_coordinator: "MV Coordinator", mv_editor: "MV Editor",
  crew_lead: "Crew Lead", crew_operator: "Crew Operator", client_admin: "Client Admin", client_reviewer: "Client Reviewer", client_viewer: "Client Viewer",
  alex: "Alex (AI)", client_contributor: "Client Contributor", sponsor_contact: "Sponsor Contact",
};

/**
 * Alex, the AI team member (Andrew, 26 Nov: "Alex AI is just part of the team and responsible for certain parts").
 * Every production gets her row when it's made, active, with her jobs on it. She never signs in, never decides an
 * approval and never invites anyone. MV Admin and MV Coordinator can change her jobs or take her off (status removed)
 * and back on. What she does is audited with actor "alex" and the ai_actions row behind it.
 */
export const ALEX_EMAIL = "alex@militaryvoices.ai";
export const ALEX_NAME = "Alex";
export const ALEX_JOBS = ["run_of_show", "emails", "confirmations", "intros", "media", "headshots"] as const;
export type AlexJob = (typeof ALEX_JOBS)[number];
export const ALEX_JOB_LABEL: Record<AlexJob, string> = {
  run_of_show: "Run of show", emails: "Emails", confirmations: "Confirmations and reminders",
  intros: "Intros and voiceovers", media: "Guest and host media", headshots: "Headshots and bios",
};

export const PRODUCTION_STATUSES = ["scoping", "planning", "rehearsal", "live", "post", "delivered", "closed"] as const;
export type ProductionStatus = (typeof PRODUCTION_STATUSES)[number];
export const MEMBER_STATUSES = ["invited", "active", "removed"] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
export const APPROVAL_STATES = ["pending", "approved", "changes_requested", "withdrawn"] as const;
export type ApprovalState = (typeof APPROVAL_STATES)[number];

/** The parties a production touches (organizations.kind gains client and vendor). */
export type LiveOrg = { id: number; name: string; kind: "client" | "vendor" | string; logoUrl: string;
  /** For the client portal at /live/<slug>: made from the name, unique among LIVE orgs (a clash gets -<id>). */
  slug: string;
  /** The portal's accent, "#rrggbb"; "" means use the MV look. Set with PATCH /api/production/orgs/:id or newOrg. */
  brandColor: string };
/** GET /api/production/orgs?kind=client|vendor → LiveOrg[] (MV roles and admins). Create one with newOrg on a production or member POST.
 *  PATCH /api/production/orgs/:id { logoUrl?, brandColor? } → LiveOrg (MV roles and admins; logoUrl https:// or ""). */

/** GET /api/production/productions → Production[] (the ones I can see, newest first). GET /api/production/productions/:id → Production. */
export type Production = {
  id: number;
  name: string;
  status: ProductionStatus;
  /** The client organisation (organizations row, kind client). */
  org: LiveOrg | null;
  startsOn: string; // YYYY-MM-DD, "" when not set
  endsOn: string;
  timezone: string; // IANA, e.g. "America/New_York"
  scope: string; // plain text
  eventId: number | null; // optional public event page
  createdAt: string; // ISO
  updatedAt: string;
  /** My role on it (mv_admin for platform admins). */
  myRole: LiveRole;
  stageCount: number;
  memberCount: number; // active + invited
  /** What my role may do here, so screens hide what isn't mine (the server still checks every call). */
  can: ProductionCan;
};
export type ProductionCan = {
  edit: boolean; // PATCH the production
  invite: boolean; // add members (client_admin: client roles in own org; crew_lead: crew_operator in own org)
  stages: boolean; // add stages / venues
  audit: boolean; // read the audit log
  approve: boolean; // decide approvals addressed to my role
};

/** POST /api/production/productions (platform admins only in phase 1) and PATCH /api/production/productions/:id: any subset. */
export type ProductionInput = {
  name?: string; // 2–120 chars, required on create
  status?: ProductionStatus;
  orgId?: number | null; // a client org; or newOrg to make one
  newOrg?: { name: string; logoUrl?: string; brandColor?: string };
  startsOn?: string;
  endsOn?: string;
  timezone?: string;
  scope?: string; // up to 4000 chars
  eventId?: number | null;
};

/** GET /api/production/productions/:id/members → Member[]. MV roles see everyone; crew_lead and client_admin see their own org; others see themselves. */
export type Member = {
  id: number;
  productionId: number;
  email: string;
  name: string; // "" until we know it
  org: LiveOrg | null; // the client or vendor org they're with; null for MV staff
  role: Exclude<LiveRole, "mv_admin">;
  status: MemberStatus;
  invitedBy: string;
  createdAt: string;
  /** Invites are stored only in phase 1: no email goes out. Always false until invites are switched on. */
  inviteSent: boolean;
  /** True for Alex's row (role "alex"): no role picker, no remove for anyone but MV Admin and Coordinator. Always sent. */
  ai?: boolean;
  /** Alex's jobs (keys of ALEX_JOB_LABEL); [] for people. Always sent. */
  jobs?: AlexJob[];
  /** v2: a sponsor_contact's own sponsor (live_sponsors id); null for every other role. */
  sponsorId?: number | null;
};
/** POST /api/production/productions/:id/members → Member (201). 409 when that email is already on the production. */
/** role "alex" is refused (403): Alex comes with the production. */
export type MemberInput = { email: string; name?: string; role: Exclude<LiveRole, "mv_admin">; orgId?: number | null; newOrg?: { name: string; kind: "client" | "vendor" };
  /** v2: required for sponsor_contact (a sponsor of this production; 400 without it), refused for other roles. */
  sponsorId?: number | null };
/** PATCH /api/production/productions/:id/members/:memberId → Member. Nobody changes their own row. */
export type MemberPatch = { role?: Exclude<LiveRole, "mv_admin">; status?: "active" | "removed"; name?: string;
  /** Alex's row only (MV Admin, MV Coordinator): her jobs. Her role and name don't change. */
  jobs?: AlexJob[];
  /** v2: a Sponsor Contact's sponsor (required when the role becomes sponsor_contact; refused for other roles; cleared
   *  when the role moves away). Client Admins can invite Sponsor Contacts in their own org. */
  sponsorId?: number | null };

/** GET/POST /api/production/venues → Venue[] / Venue. Venues are shared across productions (MV roles and admins). */
export type Venue = { id: number; name: string; address: string; timezone: string; power: string; network: string; createdAt: string };
export type VenueInput = { name: string; address?: string; timezone?: string; power?: string; network?: string };

/** GET/POST /api/production/productions/:id/stages → Stage[] / Stage. Each stage runs in one existing studio. */
export type Stage = { consoleEventId?: number; id: number; productionId: number; name: string; venue: Pick<Venue, "id" | "name"> | null; studioId: number | null; ingestProfile: string; createdAt: string };
export type StageInput = { name: string; venueId?: number | null; studioId?: number | null; ingestProfile?: string };

/** GET /api/production/productions/:id/approvals → Approval[] (MV and client roles; crew see none). */
export type Approval = {
  id: number;
  productionId: number;
  subjectType: string; // "run_of_show" | "asset" | "script" | "speaker" | ... (later phases)
  subjectId: number;
  version: number;
  summary: string; // one line for the list
  requestedBy: string;
  approverRole: LiveRole; // who decides it (client_admin or client_reviewer)
  state: ApprovalState;
  decidedBy: string;
  decidedAt: string;
  note: string;
  createdAt: string;
  /** True when I can decide it now (my role matches, it's pending, and I didn't ask for it). */
  mine: boolean;
};
/** Client content: only the client decides these (a platform admin can't). Any other subject type (e.g. "go_no_go")
 *  is decided by the role it's addressed to, MV ones included; a platform admin may decide those. Nobody decides their own. */
export const CLIENT_CONTENT_SUBJECTS = ["run_of_show", "session", "speaker", "script", "asset"] as const;
/** POST /api/production/approvals/:id/decide → Approval. Only from pending. Approving something that changed after
 *  it was sent is refused (409); it comes back when MV sends it again. */
export type ApprovalDecision = { decision: "approved" | "changes_requested"; note?: string };
/** Phase 2. POST /api/production/productions/:id/approvals → Approval (201): MV Admin, Producer, Coordinator send a run
 *  of show (subjectId = stage id), a speaker or a script to the client at its current version (MV Editor: scripts only).
 *  An older pending request for the same thing is withdrawn; a script goes to in_review. Approving a run of show
 *  freezes it and the stage studio's console follows that copy. GET .../approvals?mine=1 → only what I can decide now. */
export type ApprovalRequest = { subjectType: "run_of_show" | "speaker" | "script" | "template"; subjectId: number; approverRole?: "client_reviewer" | "client_admin"; summary?: string };

/** GET /api/production/productions/:id/audit → AuditEntry[] (newest first, 200 max; ?before=<id> for more). MV Admin, Producer, Coordinator. */
export type AuditEntry = { id: number; productionId: number | null; who: string; what: string; subjectType: string; subjectId: number | null; before: unknown; after: unknown; at: string;
  /** "person" (who is their email), "alex" (who is ALEX_EMAIL; aiActionId says which ai_actions row), or "script" (our own scripts with the admin key). */
  actor?: "person" | "alex" | "script"; // always sent
  aiActionId?: number | null };

/** GET /api/production/me → who I am in LIVE: whether the gate lets me in, and my productions count. */
export type LiveMe = { email: string; admin: boolean; open: boolean; productions: number };

/** The two test logins (phase 1 "done when"): each must see only its own production. */
export const LIVE_TEST_CLIENT = "hello+liveclient@militaryvoices.ai";
export const LIVE_TEST_CREW = "hello+livecrew@militaryvoices.ai";

/* ══ Phase 2: Programme (Packet A, Podcasting, 27 Nov 2026) ═════════════════════════════════════════════════════
 * Run of show, speakers, scripts, sponsors and message templates. FROZEN like phase 1: add fields only.
 * Tables are live_sessions, live_speakers, live_session_people, live_scripts, live_sponsors, live_templates (the
 * live_ prefix because "sponsors" is already the show-sponsor table); every one carries production_id.
 *
 * Who may do what:
 *  - Read the run of show: every member (crew and clients too). Clients never see mvOnly sessions or MV notes.
 *    Clients and crew never see draft scripts (Alex's or anyone's) or speakers' email and phone (Client Admin sees
 *    its own speakers' contact details).
 *  - Change sessions, speakers, sponsors and scripts: MV Admin, Producer, Coordinator (and MV Editor for scripts).
 *  - Templates: MV roles read and draft; Client Admin reads its own org's. Approving is phase 2's approvals.
 * Any change to an approved run of show raises its version and sets it to "changes_pending"; the stage studio's
 * console keeps the last approved version until the client approves again.
 */

export const SESSION_KINDS = ["keynote", "panel", "fireside", "interview", "performance", "presentation", "ceremony", "break", "other",
  /* v2 (29 Nov): a laid-out segment, and a transition between segments. */ "segment", "transition"] as const;
export type SessionKind = (typeof SESSION_KINDS)[number];
export const SESSION_KIND_LABEL: Record<SessionKind, string> = {
  keynote: "Keynote", panel: "Panel", fireside: "Fireside chat", interview: "Interview", performance: "Performance",
  presentation: "Presentation", ceremony: "Ceremony", break: "Break", other: "Other", segment: "Segment", transition: "Transition",
};
/** draft → confirmed; cancelled stays listed (struck through) until it's removed. removed rows are never returned. */
export const SESSION_STATUSES = ["draft", "confirmed", "cancelled"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];
export const SESSION_PERSON_ROLES = ["speaker", "moderator", "host", "performer"] as const;
export type SessionPersonRole = (typeof SESSION_PERSON_ROLES)[number];

/** One person on stage. Speakers belong to the production's client org. */
export type Speaker = {
  id: number;
  productionId: number;
  name: string;
  title: string; // job title, "" when unknown
  company: string; // their organisation, as words ("" when unknown)
  bio: string; // plain text
  photoUrl: string; // headshot, "" until there is one
  cutoutUrl: string; // headshot with the background removed, "" until made
  links: { label: string; url: string }[];
  pronunciationText: string; // e.g. "SHEH-vawn MAK-ee"; "" when not needed or unknown
  pronunciationAudioUrl: string;
  /** MV roles (and the client's Client Admin) only; "" for everyone else. */
  email: string;
  phone: string;
  /** Raised by every change; an approved bio is for one version. */
  version: number;
  /** The speaker's own approval state: "none" until sent, then the latest approval's state. */
  approval: "none" | ApprovalState;
  /** True when this speaker changed after its last approval. */
  changedSinceApproval: boolean;
  /** Sessions they're on (ids). */
  sessionIds: number[];
  createdAt: string;
  updatedAt: string;
};
/** POST /api/production/productions/:id/speakers → Speaker (201); PATCH .../speakers/:speakerId → Speaker (any subset). */
export type SpeakerInput = {
  name?: string; // required on create, 2–120
  title?: string; company?: string; bio?: string; // bio up to 4000
  photoUrl?: string; cutoutUrl?: string; // https:// or ""
  links?: { label: string; url: string }[]; // up to 10
  pronunciationText?: string; pronunciationAudioUrl?: string;
  email?: string; phone?: string;
};
/** GET /api/production/productions/:id/speakers → Speaker[] (by name). DELETE .../speakers/:speakerId → { ok: true }
 *  (only when they're on no session; 409 otherwise). */

/** Who's on a session, in order. */
export type SessionPerson = { speakerId: number; name: string; role: SessionPersonRole; photoUrl: string; cutoutUrl: string;
  /** v2, L1 "no script, no air": the stage manager marks that this person has read their script. Always sent from v2
   *  servers; optional so v1 screens still type-check. POST .../sessions/:sessionId/people/:speakerId/script-read { read }. */
  scriptRead?: boolean; scriptReadBy?: string; scriptReadAt?: string };

export type ScriptKind = "intro" | "transition" | "sponsor_read" | "outro";
export const SCRIPT_KINDS: ScriptKind[] = ["intro", "transition", "sponsor_read", "outro"];
/** draft (Alex's or a person's, not yet sent) → in_review (with the client) → approved | changes_requested. */
export type ScriptState = "draft" | "in_review" | "approved" | "changes_requested";
export type Script = {
  id: number;
  productionId: number;
  sessionId: number;
  kind: ScriptKind;
  sponsorId: number | null; // for a sponsor read
  text: string;
  /** Alex's voice for an approved script (only while live:voice is on); "" otherwise. Any text change clears it. */
  audioUrl: string;
  version: number;
  state: ScriptState;
  /** "alex" when she drafted it, else the person's email. */
  draftedBy: string;
  createdAt: string;
  updatedAt: string;
};
/** GET /api/production/productions/:id/scripts?sessionId= → Script[]. POST .../scripts { sessionId, kind, text, sponsorId? } → Script (201).
 *  PATCH .../scripts/:scriptId { text } → Script (a new version: back to draft, audio cleared). MV roles and MV Editor. */

/** One row of a stage's day. Times are ISO UTC; screens show them in the production's time zone. */
export type Session = {
  id: number;
  productionId: number;
  stageId: number;
  startsAt: string;
  endsAt: string;
  /** Whole minutes, ends minus starts, rounded up. */
  durationMinutes: number;
  title: string;
  kind: SessionKind;
  status: SessionStatus;
  /** Order among sessions that start at the same time. */
  sort: number;
  /** For MV and crew only (e.g. a changeover); clients never see it, and it never goes for approval. */
  mvOnly: boolean;
  notes: string; // MV notes for MV and crew, plain text; "" for clients
  people: SessionPerson[];
  /** Scripts on this session (clients and crew: in_review and approved only). */
  scripts: Script[];
  /** Raised by every change to the session or who's on it. */
  version: number;
  /** True when it changed after the run of show was last approved (or it's new since). */
  changedSinceApproval: boolean;
  createdAt: string;
  updatedAt: string;
  /* v2 (29 Nov). Always sent from v2 servers; optional so v1 screens still type-check. */
  /** "solo" | "fireside" for a v2 segment; null for v1 sessions, transitions and breaks. */
  format?: SessionFormat | null;
  /** Seats on stage: 1 for solo, 2–4 for fireside; 0 when format is null. */
  seats?: number;
  /** Seats with nobody named yet (seats minus speaker/moderator people, never below 0). */
  openSeats?: number;
  /** A segment's five parts in order (PART_KINDS), or a transition/break's one part; [] for v1 sessions. */
  parts?: SessionPart[];
  /** True once anyone has filled it in (a title of their own, a person, a file, a part changed, or confirmed).
   *  "Lay out the day" never moves or removes a filled-in session. */
  filledIn?: boolean;
  /** The earliest of its parts' actualStartsAt (null until one is taken, and for v1 sessions). Null for client roles. */
  actualStartsAt?: string | null;
};
/** POST /api/production/productions/:id/sessions → Session (201); PATCH .../sessions/:sessionId → Session (any subset).
 *  DELETE .../sessions/:sessionId → { ok: true } (removed; its console row goes at the next approval). */
export type SessionInput = {
  stageId?: number; // required on create: a stage of this production
  startsAt?: string; endsAt?: string; // ISO; required on create; ends after starts, at most 24 h
  title?: string; // required on create, 1–160
  kind?: SessionKind;
  status?: SessionStatus;
  sort?: number;
  mvOnly?: boolean;
  notes?: string; // up to 4000
  /** Replaces who's on it, in this order. Speakers must be this production's. */
  people?: { speakerId: number; role?: SessionPersonRole }[];
  /** v2. Setting a format on a session with no parts makes its five (all on). solo forces seats 1; fireside 2–4
   *  (default 2). null turns it back into a v1 session (its parts are kept, switched off, and not sent to the console). */
  format?: SessionFormat | null;
  seats?: number;
  /** v2, create only: true gives a break its one part (the video on stage). Transitions always get theirs. */
  withPart?: boolean;
};

/** "draft" (never sent), "in_review" (with the client), "approved", "changes_requested" (the client asked), or
 *  "changes_pending" (approved before, edited since: the console keeps the approved version). */
export type RunOfShowState = "draft" | "in_review" | "approved" | "changes_requested" | "changes_pending";
/** GET /api/production/productions/:id/stages/:stageId/run-of-show → RunOfShow: the stage's sessions as they stand now. */
export type RunOfShow = {
  productionId: number;
  stageId: number;
  stageName: string;
  timezone: string; // the production's
  /** The working version (raised by any change) and the one last approved (null: never). */
  version: number;
  approvedVersion: number | null;
  approvedAt: string;
  state: RunOfShowState;
  /** The pending or latest approval for it, if any. */
  approvalId: number | null;
  sessions: Session[]; // by startsAt, then sort
  /** Since the last approval: session ids added, changed and removed. Empty before the first approval. */
  changes: { added: number[]; changed: number[]; removed: { id: number; title: string }[] };
  /** v2: the stage's day settings, each with its tally, by day. Always sent from v2 servers ([] when none). */
  days?: StageDay[];
  /** v2: host-team submissions waiting for MV on this stage (MV roles: all; host team: their own). */
  waiting?: Submission[];
};

/** A production's sponsor and what we owe them (e.g. "2 reads on Main Stage", "logo on lower thirds"). MV roles. */
export type LiveSponsor = { id: number; productionId: number; name: string; logoUrl: string; obligations: { what: string; count?: number; stageId?: number | null }[]; createdAt: string; updatedAt: string };
/** GET/POST /api/production/productions/:id/sponsors, PATCH/DELETE .../sponsors/:sponsorId. */
export type LiveSponsorInput = { name?: string; logoUrl?: string; obligations?: LiveSponsor["obligations"] };

export const TEMPLATE_KINDS = ["speaker_invite", "speaker_confirmation", "reminder", "call_time", "thank_you", "missing_info"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];
export const TEMPLATE_KIND_LABEL: Record<TemplateKind, string> = {
  speaker_invite: "Speaker invite", speaker_confirmation: "Speaker confirmation", reminder: "Reminder",
  call_time: "Call time", thank_you: "Thank you", missing_info: "Missing information",
};
/** draft → pending (sent for approval) → approved (sendable) | changes_requested; retired = replaced by a newer one. */
export type TemplateState = "draft" | "pending" | "approved" | "changes_requested" | "retired";
/** A message Alex may send. Only approved templates are sendable, and nothing leaves while live:send is off (except
 *  to the hello+live*@ test addresses). MV's blank starters (orgId 0) are copied into a client's own. */
export type LiveTemplate = {
  id: number;
  /** 0 = MV's blank starter; else the client org it belongs to. */
  orgId: number;
  productionId: number | null; // null = for every production of that org
  kind: TemplateKind;
  channel: "email" | "sms";
  subject: string; // "" for sms
  /** Plain text with {{Speaker_Name}}, {{Session_Title}}, {{Session_Time}}, {{Stage}}, {{Production}}, {{Call_Time}}. */
  text: string;
  version: number;
  state: TemplateState;
  approvedBy: string;
  approvedAt: string;
  /** True only when approved: the one thing Alex may send. */
  sendable: boolean;
  starter: boolean; // orgId 0
  createdAt: string;
  updatedAt: string;
};
/** GET /api/production/productions/:id/templates → LiveTemplate[] (MV starters, then the client's own). MV roles; Client
 *  Admin sees its org's. POST .../templates { kind, channel?, subject?, text?, fromStarterId? } → LiveTemplate (201, a draft
 *  for the production's client org). PATCH .../templates/:templateId { subject?, text? } → LiveTemplate (a new version:
 *  back to draft; approval is lost). MV roles. */

/** The test client reviewer (phase 2 done line): approves the run of show and bios in the portal. */
export const LIVE_TEST_REVIEWER = "hello+livereview@militaryvoices.ai";
/** Mail to these goes even while live:send is off (the done line's only sends). */
export const isLiveTestAddress = (email: string): boolean => /^hello\+live[a-z0-9-]*@militaryvoices?\.ai$/i.test(String(email ?? "").trim());
/** A session's length in whole minutes, rounded up, so the console's zero never comes early (Engineering, 27 Nov). */
export const sessionMinutes = (startsAt: string, endsAt: string): number => Math.max(0, Math.ceil((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000));

/* ── Phase 2, step 3: Alex's proposals and the activity timeline (MV roles only; clients never see these) ── */
export const AI_PROPOSAL_KINDS = ["bio", "headshot", "cutout", "pronunciation", "links", "intro", "transition", "sponsor_read", "missing_info"] as const;
export type AiProposalKind = (typeof AI_PROPOSAL_KINDS)[number];
/** One thing Alex proposes (an ai_actions row). Nothing she proposes takes effect until MV accepts it. */
export type AiProposal = {
  id: number;
  productionId: number;
  kind: AiProposalKind;
  subjectType: "speaker" | "session" | "script";
  subjectId: number;
  title: string; // one line, e.g. "Bio for Speaker 1"
  /** The fields it would set, e.g. { bio } or { photoUrl } or { text }; {} for missing_info. */
  proposed: Record<string, unknown>;
  /** The same fields as they are now, for a before/after. */
  current: Record<string, unknown>;
  /** Where she got it: a URL, or "guest brief". */
  source: string;
  state: "proposed" | "accepted" | "rejected";
  decidedBy: string;
  createdAt: string;
  updatedAt: string;
};
/** GET /api/production/productions/:id/ai-actions?state=proposed|accepted|rejected → AiProposal[] (newest first).
 *  POST .../ai-actions/:actionId → AiProposal: accept writes it as MV's change (a script draft still goes to the client
 *  through approvals); reject discards it (for missing_info: dismissed). MV Admin, Producer, Coordinator (MV Editor: scripts). */
export type AiDecision = { decision: "accept" | "reject"; /** Same shape as proposed; replaces it when accepting. */ edited?: Record<string, unknown> };
/** GET /api/production/productions/:id/activity?who=alex|<email>&before=<cursor> → ActivityEntry[] (newest first, 200 max):
 *  the audit log and Alex's actions in one timeline. MV Admin, Producer, Coordinator. */
export type ActivityEntry = {
  id: string; // "audit-<id>" or "ai-<id>"; pass the last one as before= for more
  at: string;
  who: string; // the person's email, or ALEX_EMAIL
  actor: "person" | "alex" | "script";
  what: string; // e.g. "session.created", "alex.proposed.bio"
  subjectType: string;
  subjectId: number | null;
  aiActionId: number | null;
  /** Plain words for the line, e.g. "Panel: Building a second career" (built from before/after for older rows). Always
   *  sent by the server; optional here so screens built before it still type-check. */
  summary?: string;
};
/** GET /api/production/productions/:id/alex → AlexStatus (MV roles): her switches as they stand, for "Her jobs". */
export type AlexStatus = {
  send: boolean; // live:send (off: her mail is held, except to the hello+live*@ test addresses)
  voice: boolean; // live:voice
  held: number; // her messages for this production waiting as held
  coordinatorAt: string; // when her daily check runs, in the production's time zone, e.g. "8 am"
};
/** Templates (phase 2, step 3): POST .../approvals { subjectType: "template", subjectId } makes two rows: MV Admin
 *  (the exact text Andrew OKs) and, when it goes out in the client's name, Client Admin. It's sendable once both
 *  that apply are approved. MV starters (orgId 0) need MV Admin only. */

/* ══ Run of show v2 (Packet A, Podcasting, 29 Nov 2026) ═════════════════════════════════════════════════════════
 * One run of show: the Marathon's run of show taken to v2, not a second model. FROZEN like phases 1–2: add fields only.
 * Mockup: https://claude.ai/artifact/DGqbjjY8BFh8SRWoNH2rtY. Everything here is behind live:on.
 *
 * Shape:
 *  - A segment is a live_sessions row with a format (solo | fireside) and five parts, in PART_KINDS order. Any part can
 *    be switched off for that segment.
 *  - Transitions and breaks are sessions of kind "transition" | "break" with one part of the same kind (its video).
 *  - Stage days hold start, end, segment length and transition length; "Lay out the day" fills the gaps.
 *  - The host team (client_contributor, sponsor_contact, and the client roles) adds through submissions; each waits for
 *    MV (state waiting_mv) and, once approved, joins the session or speaker list like MV's own change (so the run of
 *    show's version rises and the client sees "changed since you approved").
 *
 * Tables (new columns only): live_session_parts (new), live_stage_days (new), live_submissions (new);
 * live_sessions + format, seats; live_session_people + script_read_by, script_read_at; production_members + sponsor_id;
 * run_of_show (the console rows) + segment_key, part, part_on, all nullable: v1 rows keep null and play as today.
 */

/** A segment's five parts, in order. */
export const SEGMENT_PART_KINDS = ["sponsor_open", "intro", "speakers", "outro", "sponsor_close"] as const;
/** What sits between segments: one part, the video on stage. */
export const BETWEEN_PART_KINDS = ["transition", "break"] as const;
export const PART_KINDS = [...SEGMENT_PART_KINDS, ...BETWEEN_PART_KINDS] as const;
export type PartKind = (typeof PART_KINDS)[number];
export const PART_KIND_LABEL: Record<PartKind, string> = {
  sponsor_open: "Sponsor ad (open)", intro: "Intro", speakers: "Speakers on stage", outro: "Outro", sponsor_close: "Sponsor ad (close)",
  transition: "Transition", break: "Break",
};

/** The speakers part's format: a solo talk (1 seat) or a fireside chat (2, 3 or 4 seats). */
export const SESSION_FORMATS = ["solo", "fireside"] as const;
export type SessionFormat = (typeof SESSION_FORMATS)[number];
export const SESSION_FORMAT_LABEL: Record<SessionFormat, string> = { solo: "Solo talk", fireside: "Fireside chat" };
export const MIN_SEATS = 1;
export const MAX_SEATS = 4;
/** Seats a format allows: solo → [1], fireside → [2, 3, 4]. */
export const seatsFor = (f: SessionFormat): number[] => (f === "solo" ? [1] : [2, 3, 4]);

/** Where a part's file plays: "full" = full screen, nobody on stage; "beside" = beside the people on stage. */
export const PART_LAYOUTS = ["full", "beside"] as const;
export type PartLayout = (typeof PART_LAYOUTS)[number];
export const PART_LAYOUT_LABEL: Record<PartLayout, string> = { full: "Full screen, nobody on stage", beside: "Beside the speakers" };

/** Who put the part's file there. */
export type PartSource = "mv" | "host_team" | "sponsor" | "alex";
/** The part's file: none yet → checking (checkMedia running) → ready | refused. Only "ready" goes to the console. */
export const PART_MEDIA_STATES = ["none", "checking", "ready", "refused"] as const;
export type PartMediaState = (typeof PART_MEDIA_STATES)[number];
/** L5: who's on stage during a part, worked out by the server (full-screen file → nobody; intro/outro → host;
 *  speakers → speakers; a beside file → whoever the part would have without it). */
export type OnStage = "nobody" | "host" | "speakers";

/**
 * A file's check, as screens see it (L6: every file is checked on upload). The server maps it from Engineering's
 * MediaCheck (shared/mediaCheck.ts, Packet B3: startMediaCheck queues the clip worker on the Alex VPS, never blocks).
 * Over 1080p, HDR/10-bit, or a codec browsers won't play comes back as a playable 1080p copy (url is then the copy).
 */
export type FileCheck = {
  /** queued/running: still checking (a 4K re-encode takes minutes). ok: ready. refused: won't play. failed: our side broke (try again). */
  status: "queued" | "running" | "ok" | "refused" | "failed";
  /** The file to use: the upload, or the playable copy once one was made. */
  url: string;
  kind: "video" | "image";
  seconds: number; // 0 for an image or until checked
  width: number;
  height: number;
  /** Integrated loudness, LUFS; null for an image, a silent file, or until checked. */
  loudnessLufs: number | null;
  /** True when we made a playable copy. */
  converted: boolean;
  /** Plain words when refused or failed, e.g. "This file won't play: it has no video or sound we can read."; "" otherwise. */
  reason: string;
  /** Plain-word notes that don't block, e.g. "Quiet: -31 LUFS (aim for about -16)". */
  notes: string[];
  checkedAt: string; // ISO, "" until done
};

/** One part of a segment, or a transition's or break's one part. */
export type SessionPart = {
  id: number;
  productionId: number;
  sessionId: number;
  kind: PartKind;
  /** Order within the session (the PART_KINDS order for a segment). */
  sort: number;
  /** Off = skipped on air and not sent to the console. */
  on: boolean;
  /** Planned length. L2: the speakers part never ends on the clock (the console asks "Are they done?" at zero).
   *  L9: a part with a file plays to the file's end (seconds then follows the file's length). */
  seconds: number;
  mediaUrl: string; // "" when none
  mediaKind: "video" | "image" | "";
  mediaLabel: string; // e.g. the file's name, "" when none
  layout: PartLayout;
  mediaState: PartMediaState;
  /** The check of mediaUrl; null when there's no file. mediaState follows it (queued/running → checking, ok → ready,
   *  refused/failed → refused). */
  fileCheck: FileCheck | null;
  source: PartSource;
  addedBy: string; // email, "alex", or "" for the empty part
  /** The script read in this part (intro, outro, sponsor reads), or null. */
  scriptId: number | null;
  /** The sponsor of a sponsor part, or null. */
  sponsorId: number | null;
  onStage: OnStage;
  /** When the producer first took this part on air in the stage studio's console (its first Take), ISO UTC; null until
   *  then. Retakes don't change it, nothing on a screen writes it, and approving or re-freezing never clears it. Never
   *  set from the clock. MV and crew only: always null for client roles. */
  actualStartsAt?: string | null;
  /** Raised by every change to the part (it also raises the session's version). */
  version: number;
  createdAt: string;
  updatedAt: string;
};
/** PATCH /api/production/productions/:id/sessions/:sessionId/parts/:partId → Session (the whole session back).
 *  MV Admin, Producer, Coordinator. A new mediaUrl goes to mediaState "checking" until its check is done.
 *  The host team never patches parts: they send a "media" submission instead. */
export type SessionPartInput = {
  on?: boolean;
  seconds?: number; // 0–14400
  mediaUrl?: string; // https:// (an R2 file from the upload route) or "" to clear
  mediaLabel?: string;
  layout?: PartLayout;
  sponsorId?: number | null;
  scriptId?: number | null;
};
/** POST /api/production/productions/:id/media/upload-url { name, type, size } → { uploadUrl, url }: a signed R2 PUT, as
 *  the site's other browser uploads. POST .../media { url, label? } → { checkId, check: FileCheck } (202): starts the
 *  check and answers at once (status queued). GET .../media/:checkId → FileCheck, to follow it. Who can upload (show the
 *  button to exactly these): MV roles, client_admin, client_reviewer, client_contributor and sponsor_contact; never
 *  client_viewer. Video or image, up to 2 GB. Put the url on a part (PATCH) or in a media submission; the part becomes
 *  "ready" by itself when the check finishes ok. Only links from the upload route (or a ready part's play link) are
 *  accepted: an outside link is refused with "Upload the file here". */

/** A stage's day. Times are ISO UTC like sessions; screens show them in the production's time zone. */
export type StageDay = {
  id: number;
  productionId: number;
  stageId: number;
  day: string; // YYYY-MM-DD in the production's time zone
  startsAt: string; // ISO UTC
  endsAt: string;
  segmentMinutes: number; // 5–240
  /** 0 = no transitions between segments. L3: late running comes out of transitions and breaks first. */
  transitionMinutes: number; // 0–60
  tally: DayTally;
  updatedAt: string;
};
/** The day's speaker count, for the day line. */
export type DayTally = {
  /** Seats on segments whose speakers part is on (cancelled sessions don't count). */
  seats: number;
  named: number; // seats with a speaker or moderator
  toName: number; // seats - named
  /** Speaker submissions from the host team waiting for MV's OK. */
  waitingOk: number;
};
/** GET /api/production/productions/:id/stages/:stageId/days → StageDay[]. PUT .../days/:day StageDayInput → StageDay
 *  (create or change; MV Admin, Producer, Coordinator). Changing settings moves nothing until "Lay out the day". */
export type StageDayInput = { startsAt?: string; endsAt?: string; segmentMinutes?: number; transitionMinutes?: number };
/**
 * POST /api/production/productions/:id/stages/:stageId/days/:day/layout → LayoutResult. MV Admin, Producer, Coordinator.
 * Fills the day from startsAt to endsAt with segments of segmentMinutes (format solo, five parts on, titled "Segment N"),
 * a transition of transitionMinutes between each. Idempotent: run twice, the second changes nothing. Filled-in sessions
 * (Session.filledIn) are never moved or removed; slots that would overlap one are skipped. Empty ones it made before are
 * moved to fit the new settings, or removed when the day got shorter.
 */
export type LayoutResult = { day: StageDay; created: number[]; moved: number[]; removed: number[]; kept: number[]; runOfShow: RunOfShow };

/* ── The host team: submissions ── */
export const SUBMISSION_KINDS = ["speaker", "sponsor", "media"] as const;
export type SubmissionKind = (typeof SUBMISSION_KINDS)[number];
export const SUBMISSION_STATES = ["waiting_mv", "approved", "declined"] as const;
export type SubmissionState = (typeof SUBMISSION_STATES)[number];
/** What a media submission carries: the file for one part (or a transition/break). */
export type MediaSubmission = { sessionId: number; partId: number; mediaUrl: string; mediaLabel?: string; layout: PartLayout };
/**
 * Something the host team added, waiting for MV. Each makes an Approval { subjectType: "submission", subjectId: id,
 * approverRole: "mv_producer" }: MV Admin, Producer or Coordinator decide it through the usual
 * POST /api/production/approvals/:id/decide ("approved", or "changes_requested" = declined). Nobody decides their own.
 * Approved: a speaker joins the speaker list (and the session, if sessionId is set), a sponsor joins the sponsors, a
 * file goes on its part. The run of show's version rises, so the client sees "changed since you approved".
 */
export type Submission = {
  id: number;
  productionId: number;
  kind: SubmissionKind;
  state: SubmissionState;
  /** Who sent it: email, role, and name ("" when unknown). */
  from: string;
  fromRole: LiveRole;
  fromName: string;
  /** For a speaker: SpeakerInput plus an optional sessionId (put them on that session). For a sponsor:
   *  LiveSponsorInput. For media: MediaSubmission. Contact details are shown only to MV and Client Admin. */
  payload: (SpeakerInput & { sessionId?: number | null }) | LiveSponsorInput | MediaSubmission;
  /** The file's check, for media (and a sponsor logo); null otherwise. Only an "ok" file can be approved. */
  fileCheck: FileCheck | null;
  approvalId: number | null;
  decidedBy: string;
  decidedAt: string;
  note: string; // MV's note when declining
  /** What it became once approved: the speaker, sponsor or part id. */
  resultId: number | null;
  createdAt: string;
};
/** POST /api/production/productions/:id/submissions SubmissionInput → Submission (201). client_admin, client_reviewer,
 *  client_contributor; sponsor_contact only "sponsor" or "media" for their own sponsor's parts (403 otherwise).
 *  GET .../submissions?state= → Submission[] (MV roles: all; the host team: their own; newest first). */
export type SubmissionInput = { kind: SubmissionKind; payload: Submission["payload"] };

/* ── Who may do what in v2 (requireProductionRole) ──
 *  - Lay out the day, parts, day settings, script read: MV Admin, Producer, Coordinator (script read: also crew_lead).
 *  - Submissions: the host team adds; only MV decides; nobody decides their own.
 *  - client_contributor: reads the run of show like a Client Viewer, adds submissions, never approves anything.
 *  - sponsor_contact: sees only its own sponsor (GET .../sponsors returns that one; its parts' files via submissions).
 *  - client_admin: GET .../sponsors returns every sponsor of the production with obligations [] (to pick a Sponsor Contact's sponsor).
 *    Every other production route answers 403 for this role unless the route lists it.
 *  - Invites for both roles are stored only (no email) until Andrew switches invites on.
 *  - live:send and live:voice stay off.
 *
 * ── Alex (L7) ──
 *  When a segment's seats or people change, she redrafts its intro and outro: an ai_actions proposal (kind "intro", subjectType
 *  "script", the session's intro or outro script; proposed { text }) behind a script draft. Nothing changes until MV accepts it, as today.
 *
 * ── The console (Engineering, Packet B1) ──
 *  Approving a run of show freezes it and writes run_of_show rows from the frozen copy, as phase 2 does, plus for each
 *  v2 segment one row per part that's on, in order:
 *    sourceKey "live-part-<partId>", segmentKey "live-session-<sessionId>", part <PartKind>, partOn true,
 *    mediaUrl/mediaKind/mediaLabel from the part (ready files only), durationMinutes = ceil(seconds / 60).
 *  A v2 segment writes part rows instead of its single "live-session-<id>" row. Transitions and breaks write one part
 *  row each. Rows with part null are v1 rows and play exactly as today. A rebuild leaves "edited" rows alone.
 */
/** The console row fields v2 adds to run_of_show (null on every v1 row). */
export type ConsolePartFields = { segmentKey: string | null; part: PartKind | null; partOn: boolean | null };
