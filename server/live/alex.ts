// Military Voices LIVE, run of show v2 step A7 (Podcasting, 29 Nov 2026): Alex redrafts a segment's intro and outro when
// its seats or people change, plus the ai-actions routes her proposals are read and decided through (contract: shared/live.ts,
// "Phase 2, step 3" and "Alex (L7)").
//
// Rules (PM, 29 Nov):
//  - A redraft is always a draft: an ai_actions row in state "proposed" ("New draft, needs MV"). It never touches the script
//    until MV accepts it, and accepting makes a script draft that goes through approvals as today. Nothing goes on air from here.
//  - Only a real seat or person change starts one, and it's debounced: changes inside DEBOUNCE_MS make one draft, and while a
//    draft for a script is still open, a new redraft replaces its words instead of adding another.
//  - Text only, no voice. Never on any production but test production A until Andrew has seen it working (onTestProductionA).
//
// Loaded lazily from programme.ts and submissions.ts; registered from routes.ts. Nothing here uses another module's exports
// at load time, so it sits outside the programme/ros2 import cycle.
import type { Express, Request, Response } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { waitUntil } from "@vercel/functions";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../storage.js";
import { aiActions, liveScripts, liveSessionPeople, liveSessions, liveSpeakers, productions, type AiActionRow } from "../../shared/schema.js";
import { ALEX_EMAIL, type AiProposal, type LiveRole } from "../../shared/live.js";
import { audit, now, requireProductionRole, type LiveReq } from "./access.js";

const MODEL = "claude-sonnet-5";
const DEBOUNCE_MS = 20_000;
const STUCK_MS = 3 * 60_000;
const KINDS = ["intro", "outro"] as const;
type Kind = (typeof KINDS)[number];
const markerOf = (sessionId: number) => `redraft:${sessionId}`;
const triggerOf = (sessionId: number, kind: Kind) => `redraft:${sessionId}:${kind}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What a proposal row's proposed_change holds (the AiProposal fields that aren't columns). */
type Change = { kind: "intro"; scriptKind: Kind; subjectType: "script"; subjectId: number; sessionId: number; title: string; proposed: { text: string }; current: { text: string }; source: string };

class AlexError extends Error {
  constructor(public code: number, message: string) { super(message); }
}

/** Test production A only (the phase 1 fixture), never production 2. */
async function onTestProductionA(productionId: number): Promise<boolean> {
  const { FIXTURE_PRODUCTION, NEVER_FIXTURE_IDS } = await import("./fixtures.js");
  if (NEVER_FIXTURE_IDS.includes(productionId)) return false;
  const [p] = await db.select({ name: productions.name, scope: productions.scope }).from(productions).where(eq(productions.id, productionId)).limit(1);
  return !!p && p.name === FIXTURE_PRODUCTION && p.scope.startsWith("Test data");
}

/** A session's seats or people changed. Records it and, after the debounce, drafts. Never throws: a redraft must not
 *  break the edit that caused it. */
export async function seatsOrPeopleChanged(productionId: number, sessionId: number, why: string): Promise<void> {
  try {
    if (!(await onTestProductionA(productionId))) return;
    const [s] = await db.select({ format: liveSessions.format }).from(liveSessions).where(eq(liveSessions.id, sessionId)).limit(1);
    if (!s || (s.format !== "solo" && s.format !== "fireside")) return; // segments only
    const stamp = now();
    const [had] = await db.select().from(aiActions).where(and(eq(aiActions.productionId, productionId), eq(aiActions.trigger, markerOf(sessionId)), inArray(aiActions.state, ["pending", "drafting", "failed"]))).orderBy(desc(aiActions.id)).limit(1);
    // A draft already being written restarts only if it looks stuck; otherwise it's marked to go again once it's done.
    let id = 0;
    if (had && had.state === "drafting" && Date.now() - Date.parse(had.updatedAt) < STUCK_MS) {
      await db.update(aiActions).set({ inputSummary: `again: ${why}`.slice(0, 500) }).where(eq(aiActions.id, had.id));
      return;
    }
    if (had) { await db.update(aiActions).set({ state: "pending", inputSummary: why.slice(0, 500), output: "", updatedAt: stamp }).where(eq(aiActions.id, had.id)); id = had.id; }
    else [{ id }] = await db.insert(aiActions).values({ productionId, agent: "alex", trigger: markerOf(sessionId), inputSummary: why.slice(0, 500), state: "pending", createdAt: stamp, updatedAt: stamp }).returning({ id: aiActions.id });
    const p = later(productionId, sessionId, id, stamp);
    try { waitUntil(p); } catch { /* not on Vercel: the promise runs on */ }
  } catch (e) {
    console.error("Alex redraft (note) failed:", (e as Error).message);
  }
}

async function later(productionId: number, sessionId: number, markerId: number, stamp: string): Promise<void> {
  await sleep(DEBOUNCE_MS);
  // Claim it only if nothing changed since this call (a later change carries its own timer).
  const [claimed] = await db.update(aiActions).set({ state: "drafting", updatedAt: now() }).where(and(eq(aiActions.id, markerId), eq(aiActions.state, "pending"), eq(aiActions.updatedAt, stamp))).returning();
  if (!claimed) return;
  try {
    const made = await redraft(productionId, sessionId);
    const [m] = await db.select().from(aiActions).where(eq(aiActions.id, markerId)).limit(1);
    if (m?.inputSummary.startsWith("again: ")) { // changed again while drafting: go once more
      const s2 = now();
      await db.update(aiActions).set({ state: "pending", inputSummary: m.inputSummary.slice(7), updatedAt: s2 }).where(eq(aiActions.id, markerId));
      await later(productionId, sessionId, markerId, s2);
      return;
    }
    await db.delete(aiActions).where(eq(aiActions.id, markerId)); // the marker isn't a proposal
    if (!made) return;
  } catch (e) {
    console.error("Alex redraft failed:", (e as Error).message);
    await db.update(aiActions).set({ state: "failed", output: String((e as Error).message).slice(0, 500), updatedAt: now() }).where(eq(aiActions.id, markerId));
  }
}

/** Writes the intro and outro drafts for one segment. False when there's nobody named to introduce. */
async function redraft(productionId: number, sessionId: number): Promise<boolean> {
  const [s] = await db.select().from(liveSessions).where(and(eq(liveSessions.id, sessionId), eq(liveSessions.productionId, productionId))).limit(1);
  if (!s || s.status === "removed" || (s.format !== "solo" && s.format !== "fireside")) return false;
  const links = (await db.select().from(liveSessionPeople).where(eq(liveSessionPeople.sessionId, sessionId))).sort((a, b) => a.sort - b.sort);
  const speakers = links.length ? await db.select().from(liveSpeakers).where(and(inArray(liveSpeakers.id, links.map((l) => l.speakerId)), eq(liveSpeakers.removed, false))) : [];
  const people = links.map((l) => ({ l, sp: speakers.find((x) => x.id === l.speakerId) })).filter((x) => x.sp && (x.l.role === "speaker" || x.l.role === "moderator" || x.l.role === "host"));
  if (!people.length) return false;
  const [p] = await db.select({ name: productions.name }).from(productions).where(eq(productions.id, productionId)).limit(1);
  const scripts = await db.select().from(liveScripts).where(and(eq(liveScripts.productionId, productionId), eq(liveScripts.sessionId, sessionId), inArray(liveScripts.kind, [...KINDS])));
  const scriptOf = (k: Kind) => scripts.filter((x) => x.kind === k && x.state !== "removed").sort((a, b) => a.id - b.id)[0];

  const lines = people.map(({ l, sp }) => `- ${sp!.name}${l.role !== "speaker" ? ` (${l.role})` : ""}${sp!.title ? `, ${sp!.title}` : ""}${sp!.company ? `, ${sp!.company}` : ""}${sp!.bio ? `. Bio: ${sp!.bio.replace(/\s+/g, " ").slice(0, 600)}` : ""}${sp!.pronunciationText ? ` (say it: ${sp!.pronunciationText})` : ""}`);
  const open = Math.max(0, s.seats - people.filter((x) => x.l.role !== "host").length);
  const prompt = [
    `Event: ${p?.name ?? ""}`,
    `Segment: ${s.title}`,
    `Format: ${s.format === "fireside" ? `fireside chat, ${s.seats} seats` : "solo talk"}${open ? ` (${open} seat${open === 1 ? "" : "s"} not named yet: don't mention them)` : ""}`,
    `On stage, in order:\n${lines.join("\n")}`,
    ...KINDS.map((k) => (scriptOf(k)?.text ? `The ${k} as it reads now (keep its tone; replace who's in it):\n${scriptOf(k)!.text.slice(0, 2000)}` : "")).filter(Boolean),
    `Write the intro and the outro. Reply with JSON only: {"intro": "...", "outro": "..."}`,
  ].join("\n\n");

  const out = await new Anthropic().messages.create({
    model: MODEL,
    max_tokens: 800,
    system: "You write what Alex, the AI host of a live event stage, says out loud to introduce a segment and to close it. The intro is about 60 seconds spoken (100 to 140 words): who is on stage and why they are worth hearing. The outro is about 20 seconds (40 to 60 words): thank each person by name and hand back to the room. Use only the facts given; never invent a rank, title, unit, award or story. For a veteran, say \"an Army veteran\", never \"from the Army\". Plain spoken sentences, no stage directions, no emoji, no hashtags, no quotation marks around the whole thing.",
    messages: [{ role: "user", content: prompt }],
  });
  const raw = out.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("");
  const got = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as Partial<Record<Kind, unknown>>;
  const summary = `${s.title}: ${people.map(({ sp }) => sp!.name).join(", ")}`.slice(0, 500);
  let made = false;
  for (const k of KINDS) {
    const text = typeof got[k] === "string" ? (got[k] as string).trim().slice(0, 4000) : "";
    if (!text) continue;
    const sc = scriptOf(k);
    const change: Change = {
      kind: "intro", scriptKind: k, subjectType: "script", subjectId: sc?.id ?? 0, sessionId,
      title: `${k === "intro" ? "Intro" : "Outro"} for ${s.title}`, proposed: { text }, current: { text: sc?.text ?? "" }, source: "Who's on stage in the run of show",
    };
    // One open draft per script: a newer redraft replaces the words of one MV hasn't decided yet.
    const [openOne] = await db.select({ id: aiActions.id }).from(aiActions).where(and(eq(aiActions.productionId, productionId), eq(aiActions.trigger, triggerOf(sessionId, k)), eq(aiActions.state, "proposed"))).limit(1);
    const fields = { inputSummary: summary, output: text, proposedChange: JSON.stringify(change), model: MODEL, updatedAt: now() };
    let id = openOne?.id ?? 0;
    if (id) await db.update(aiActions).set(fields).where(eq(aiActions.id, id));
    else [{ id }] = await db.insert(aiActions).values({ ...fields, productionId, agent: "alex", trigger: triggerOf(sessionId, k), state: "proposed", createdAt: now() }).returning({ id: aiActions.id });
    await audit(productionId, ALEX_EMAIL, openOne ? "ai_action.redrafted" : "ai_action.proposed", "ai_action", id, null, { kind: k, sessionId, scriptId: change.subjectId }, id);
    made = true;
  }
  return made;
}

/* ── Proposals (GET list, POST decide) ── */

function view(a: AiActionRow): AiProposal | null {
  let c: Partial<Change> = {};
  try { c = JSON.parse(a.proposedChange || "{}"); } catch { return null; }
  if (!c.kind) return null;
  return {
    id: a.id, productionId: a.productionId, kind: c.kind, subjectType: c.subjectType ?? "script", subjectId: c.subjectId ?? 0, title: c.title ?? "",
    proposed: c.proposed ?? {}, current: c.current ?? {}, source: c.source ?? "", state: a.state as AiProposal["state"], decidedBy: a.approvedBy, createdAt: a.createdAt, updatedAt: a.updatedAt,
  };
}

export async function listProposals(productionId: number, state: string): Promise<AiProposal[]> {
  const want = ["proposed", "accepted", "rejected"].includes(state) ? [state] : ["proposed", "accepted", "rejected"];
  const rows = await db.select().from(aiActions).where(and(eq(aiActions.productionId, productionId), inArray(aiActions.state, want))).orderBy(desc(aiActions.updatedAt)).limit(200);
  return rows.map(view).filter((v): v is AiProposal => !!v);
}

export async function decideProposal(who: string, productionId: number, actionId: number, b: Record<string, unknown>): Promise<AiProposal> {
  const decision = b.decision === "accept" ? "accept" : b.decision === "reject" ? "reject" : "";
  if (!decision) throw new AlexError(400, "Accept or reject it.");
  const [a] = await db.select().from(aiActions).where(and(eq(aiActions.id, actionId), eq(aiActions.productionId, productionId))).limit(1);
  const v = a ? view(a) : null;
  if (!a || !v) throw new AlexError(404, "We couldn't find that proposal.");
  if (a.state !== "proposed") throw new AlexError(409, "That one's already been decided.");
  const c = JSON.parse(a.proposedChange) as Change;
  if (decision === "reject") {
    const [after] = await db.update(aiActions).set({ state: "rejected", approvedBy: who, updatedAt: now() }).where(and(eq(aiActions.id, a.id), eq(aiActions.state, "proposed"))).returning();
    if (!after) throw new AlexError(409, "That one's already been decided.");
    await audit(productionId, who, "ai_action.rejected", "ai_action", a.id, { state: "proposed" }, { state: "rejected" });
    return view(after)!;
  }
  if (c.subjectType !== "script") throw new AlexError(400, "Only script drafts can be accepted here yet.");
  const edited = b.edited && typeof b.edited === "object" ? (b.edited as { text?: unknown }).text : undefined;
  const text = String(typeof edited === "string" ? edited : c.proposed.text).trim();
  if (!text) throw new AlexError(400, "The script is empty.");
  // Claim first so two clicks can't write it twice.
  const [claimed] = await db.update(aiActions).set({ state: "accepted", approvedBy: who, updatedAt: now() }).where(and(eq(aiActions.id, a.id), eq(aiActions.state, "proposed"))).returning();
  if (!claimed) throw new AlexError(409, "That one's already been decided.");
  try {
    // MV's change: a new script version in draft (its audio goes), which goes to the client through approvals as today.
    const prog = await import("./programme.js");
    const [sc] = c.subjectId ? await db.select().from(liveScripts).where(and(eq(liveScripts.id, c.subjectId), eq(liveScripts.productionId, productionId))).limit(1) : [];
    let scriptId = 0;
    if (sc && sc.state !== "removed") { scriptId = (await prog.updateScript(who, productionId, sc.id, { text })).id; }
    else scriptId = (await prog.createScript(who, productionId, { sessionId: c.sessionId, kind: c.scriptKind, text }, a.id)).id;
    await db.update(liveScripts).set({ aiActionId: a.id }).where(eq(liveScripts.id, scriptId));
    const change: Change = { ...c, subjectId: scriptId, proposed: { text } };
    const [after] = await db.update(aiActions).set({ proposedChange: JSON.stringify(change), updatedAt: now() }).where(eq(aiActions.id, a.id)).returning();
    await audit(productionId, who, "ai_action.accepted", "ai_action", a.id, { state: "proposed" }, { state: "accepted", scriptId, edited: typeof edited === "string" });
    return view(after)!;
  } catch (e) {
    await db.update(aiActions).set({ state: "proposed", approvedBy: "", updatedAt: now() }).where(eq(aiActions.id, a.id));
    throw e;
  }
}

const send = (res: Response, p: Promise<unknown>) => p.then((v) => res.json(v)).catch((e: unknown) => {
  const code = (e as { code?: unknown }).code;
  if (typeof code === "number" && code >= 400 && code < 500) return void res.status(code).json({ message: (e as Error).message });
  console.error("LIVE ai-actions route failed:", (e as Error).message);
  res.status(500).json({ message: "Something went wrong. Try again." });
});

export function registerAlexActions(app: Express): void {
  // MV only (clients never see Alex's proposals); MV Editor works on scripts, and every proposal here is a script.
  const MV: LiveRole[] = ["mv_producer", "mv_coordinator", "mv_editor"];
  const P = "/api/production/productions/:id/ai-actions";
  const pid = (req: Request) => (req as LiveReq).productionId!;
  app.get(P, ...requireProductionRole(...MV), (req, res) => send(res, listProposals(pid(req), String(req.query.state ?? ""))));
  app.post(`${P}/:actionId`, ...requireProductionRole(...MV), (req, res) => send(res, decideProposal((req as LiveReq).live.email, pid(req), Number(req.params.actionId) || 0, (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>)));
}
