// What Alex and every agent know beyond the help articles, and every question they're asked (Andrew, 21 Dec 2026:
// "Alex and every agent must know the whole platform"; log every question to the KB, weekly top-10 gaps, KB numbers in
// the daily report).
// - help_kb replaces the help-learned setting and its 150 cap. The six items there move over once (legacyId).
// - A team answer on the help desk, or a reply on Mail to an Ask Alex question, goes in as written, flagged
//   needsGeneral: agents don't read it until the team writes the general version (PUT /api/admin/help/kb/:id), so
//   nothing said to one person reaches anyone else. Agents read the newest 300 general entries.
// - help_log: one lean row per question (no address, no transcript). Gaps are handed-off questions no KB entry covers.
import type { Express, RequestHandler } from "express";
import { and, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { helpKb, helpLog, helpQuestions, type HelpKbRow, type HelpLogRow, type InboundEmailRow } from "../shared/schema.js";

const now = () => new Date().toISOString();
const clean = (s: string, n: number) => s.replace(/\r/g, "").trim().slice(0, n);

// ---- The KB ----

const LEGACY_SETTING = "help-learned";
let moved: Promise<void> | null = null;
/** The help-learned items, moved into help_kb once (and never again: legacyId is unique). The setting is left as it was. */
export function kbReady(): Promise<void> {
  return (moved ??= (async () => {
    await schemaIsReady();
    let legacy: { id?: string; q?: string; a?: string; at?: string; by?: string }[] = [];
    try { const v = JSON.parse((await storage.getSetting(LEGACY_SETTING)) ?? "[]"); if (Array.isArray(v)) legacy = v; } catch { /* nothing to move */ }
    const rows = legacy.filter((x) => x?.id && x.q?.trim() && x.a?.trim()).map((x) => ({
      question: clean(x.q!, 600), answer: clean(x.a!, 4000), source: "team", by: String(x.by ?? "").slice(0, 60),
      legacyId: String(x.id), createdAt: x.at || now(),
    }));
    if (rows.length) await db.insert(helpKb).values(rows).onConflictDoNothing();
  })().catch((e) => { moved = null; throw e; }));
}

/** For every agent's system prompt: the newest general entries, oldest first. Empty when there are none. */
export const KB_READ_CAP = 300;
export async function learnedForAlex(): Promise<string> {
  await kbReady();
  // The newest 300 general entries (PM, 21 Dec 2026), oldest of those first.
  const newest = await db.select({ q: helpKb.question, a: helpKb.answer }).from(helpKb).where(eq(helpKb.needsGeneral, false)).orderBy(desc(helpKb.id)).limit(KB_READ_CAP + 1);
  if (newest.length > KB_READ_CAP) console.log(`[help-kb] more than ${KB_READ_CAP} general entries: agents read the newest ${KB_READ_CAP}`);
  const items = newest.slice(0, KB_READ_CAP).reverse();
  if (!items.length) return "";
  return `TEAM ANSWERS (the team answered these for visitors before; they are true, use them when the same question comes up, in your own words):\n${items.map((x) => `Q: ${x.q}\nA: ${x.a}`).join("\n\n")}`;
}

/** A log row (or rows) now answered by a KB entry: off the gap list. */
async function cover(kbId: number, where: { questionId?: number | null; logIds?: number[] }): Promise<void> {
  if (where.questionId) await db.update(helpLog).set({ kbId }).where(and(eq(helpLog.questionId, where.questionId), isNull(helpLog.kbId)));
  const ids = (where.logIds ?? []).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
  if (ids.length) await db.update(helpLog).set({ kbId }).where(and(inArray(helpLog.id, ids), isNull(helpLog.kbId)));
}

/** A team answer from the help desk. Often written to one person, so it waits for its general version like an email
 *  reply does (PM for Andrew, 21 Dec 2026: no other account's private details to anyone). */
export async function learn(question: string, answer: string, by: string, questionId: number | null): Promise<void> {
  await kbReady();
  const a = clean(answer, 4000);
  const [row] = await db.insert(helpKb).values({ question: clean(question, 600), answer: a, original: a, needsGeneral: true, source: "team", by: by.slice(0, 60), questionId, createdAt: now() }).returning();
  if (row) await cover(row.id, { questionId });
}

/** Mail rows that hold an Ask Alex question: a timed-out chat (help-q:<id>) or the chat's email form. */
export const isHelpChatRow = (row: Pick<InboundEmailRow, "resendId" | "toAddr" | "subject">) =>
  /^help-q:\d+$/.test(row.resendId ?? "") || (row.toAddr === "Help chat" && /^Your question: /.test(row.subject ?? ""));

/**
 * A reply on Mail to an Ask Alex question closes the loop: the question is answered on the help desk (if it wasn't),
 * and the reply goes into the KB as written, flagged needsGeneral, for the team to make general. Once per Mail row.
 */
export async function kbFromReply(row: InboundEmailRow, text: string, by: string): Promise<HelpKbRow | null> {
  if (!isHelpChatRow(row) || !text.trim()) return null;
  await kbReady();
  const qid = Number(/^help-q:(\d+)$/.exec(row.resendId ?? "")?.[1] ?? 0) || null;
  const [q] = qid ? await db.select().from(helpQuestions).where(eq(helpQuestions.id, qid)).limit(1) : [];
  if (q && !q.answer) {
    await db.update(helpQuestions).set({ answer: clean(text, 4000), answeredBy: by.slice(0, 60) || "email", answeredAt: now() })
      .where(and(eq(helpQuestions.id, q.id), eq(helpQuestions.answer, "")));
  }
  const fromBody = (row.bodyText ?? "").split(/\n\n\((?:Asked Ask Alex|From the Help chat)/)[0];
  const question = clean(q?.question || fromBody || (row.subject ?? "").replace(/^Your question: /, ""), 600);
  const page = q?.page || /\((?:Asked Ask Alex|From the Help chat) on (\S+?)\.?\)/.exec(row.bodyText ?? "")?.[1] || "";
  const [kb] = await db.insert(helpKb).values({
    question, answer: clean(text, 4000), original: clean(text, 4000), needsGeneral: true, page: page.slice(0, 300),
    source: "email", by: by.slice(0, 60), inboundId: row.id, questionId: q?.id ?? null, createdAt: now(),
  }).onConflictDoNothing().returning();
  if (kb) await cover(kb.id, { questionId: kb.questionId });
  return kb ?? null;
}

// ---- The question log ----

export type Outcome = "knew" | "handed_off" | "private" | "refused" | "failed";
/** One row per question asked. Never throws: the answer matters more than the log. */
export async function logQuestion(o: { question: string; answer?: string; page?: string; surface: "alex" | "guide"; outcome: Outcome; signedIn: boolean; questionId?: number | null }): Promise<void> {
  try {
    await schemaIsReady();
    await db.insert(helpLog).values({
      question: clean(o.question, 1000), answer: clean(o.answer ?? "", 1500), page: clean(o.page ?? "", 300), surface: o.surface,
      outcome: o.outcome, signedIn: o.signedIn, questionId: o.questionId ?? null, createdAt: now(),
    });
  } catch (e) { console.error("[help-log]", (e as Error).message); }
}

// ---- Gaps: handed-off questions no KB entry covers, grouped by similar wording ----

const STOP = new Set("a an and are as at be but by can could do does for from get got have how i i'm im in is it it's its me my of on or so that the their them there they this to up was we what when where which who why will with would you your yours our us".split(" "));
export const words = (s: string) => new Set(s.toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9ōé]+/).map((w) => w.replace(/s$/, "")).filter((w) => w.length > 1 && !STOP.has(w)));
export function alike(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let both = 0;
  a.forEach((w) => { if (b.has(w)) both++; });
  return both / (a.size + b.size - both);
}
const SAME = 0.5;

export type Gap = { question: string; count: number; logIds: number[]; pages: string[]; firstAt: string; lastAt: string; pendingKbId: number | null };
/** Handed-off questions since `since` with no KB entry, grouped by wording, most asked first. A group whose wording a
 *  general KB entry matches is covered; one only an entry still needing its general version matches shows that entry. */
export async function gapsSince(since: string): Promise<Gap[]> {
  await kbReady();
  const rows: HelpLogRow[] = await db.select().from(helpLog).where(and(eq(helpLog.outcome, "handed_off"), isNull(helpLog.kbId), gte(helpLog.createdAt, since))).orderBy(desc(helpLog.id)).limit(2000);
  const kb = (await db.select({ id: helpKb.id, q: helpKb.question, needsGeneral: helpKb.needsGeneral }).from(helpKb)).map((k) => ({ ...k, w: words(k.q) }));
  const groups: (Gap & { w: Set<string> })[] = [];
  for (const r of rows) {
    const w = words(r.question);
    const g = groups.find((x) => alike(x.w, w) >= SAME);
    if (g) {
      g.count++; g.logIds.push(r.id); g.firstAt = r.createdAt;
      if (r.page && !g.pages.includes(r.page)) g.pages.push(r.page);
    } else groups.push({ question: r.question, count: 1, logIds: [r.id], pages: r.page ? [r.page] : [], firstAt: r.createdAt, lastAt: r.createdAt, pendingKbId: null, w });
  }
  const out: Gap[] = [];
  for (const { w, ...g } of groups) {
    const match = kb.filter((k) => alike(k.w, w) >= SAME);
    if (match.some((k) => !k.needsGeneral)) continue;
    out.push({ ...g, pendingKbId: match[0]?.id ?? null });
  }
  return out.sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
}

// ---- The daily numbers (Eastern days) ----

const ET = "America/New_York";
export const etToday = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: ET }).format(d);
/** Midnight Eastern on a YYYY-MM-DD, as an ISO time. */
export function etStart(day: string): string {
  const guess = new Date(`${day}T05:00:00Z`);
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: ET, hour: "2-digit", hourCycle: "h23" }).format(guess));
  return new Date(guess.getTime() - hour * 3600_000).toISOString();
}
const nextDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);

export async function dailyNumbers(day = etToday()) {
  await kbReady();
  const from = etStart(day), to = etStart(nextDay(day));
  const counts = await db.select({ outcome: helpLog.outcome, n: sql<number>`count(*)::int` }).from(helpLog)
    .where(and(gte(helpLog.createdAt, from), lt(helpLog.createdAt, to))).groupBy(helpLog.outcome);
  const by = (o: Outcome) => counts.find((c) => c.outcome === o)?.n ?? 0;
  const [kbNew] = await db.select({ n: sql<number>`count(*)::int` }).from(helpKb).where(and(gte(helpKb.createdAt, from), lt(helpKb.createdAt, to)));
  const [needsGeneral] = await db.select({ n: sql<number>`count(*)::int` }).from(helpKb).where(eq(helpKb.needsGeneral, true));
  const [kbTotal] = await db.select({ n: sql<number>`count(*)::int` }).from(helpKb).where(eq(helpKb.needsGeneral, false));
  const gaps = await gapsSince(new Date(Date.now() - 30 * 86400_000).toISOString());
  return {
    day, questions: counts.reduce((s, c) => s + c.n, 0), answered: by("knew"), handedOff: by("handed_off"), moneyOrLegal: by("private"),
    refused: by("refused"), failed: by("failed"), newKbEntries: kbNew?.n ?? 0, kbEntries: kbTotal?.n ?? 0,
    needsGeneral: needsGeneral?.n ?? 0, openGaps: gaps.length,
  };
}

// ---- Admin routes ----

const view = (k: HelpKbRow) => ({ id: k.id, question: k.question, answer: k.answer, original: k.original, needsGeneral: k.needsGeneral, page: k.page, source: k.source, by: k.by, inboundId: k.inboundId, questionId: k.questionId, createdAt: k.createdAt, updatedAt: k.updatedAt });
/** The help desk page's older shape, so it keeps working on the table. */
const learnedView = (k: HelpKbRow) => ({ id: String(k.id), q: k.question, a: k.answer, at: k.createdAt, by: k.by, needsGeneral: k.needsGeneral, source: k.source });

export function registerHelpKb(app: Express, requireAdmin: RequestHandler): void {
  const list = async (needsGeneral?: boolean) => {
    await kbReady();
    return db.select().from(helpKb).where(needsGeneral === undefined ? undefined : eq(helpKb.needsGeneral, needsGeneral)).orderBy(desc(helpKb.id)).limit(1000);
  };
  const edit = async (id: number, body: Record<string, unknown>) => {
    const question = clean(String(body.question ?? body.q ?? ""), 600), answer = clean(String(body.answer ?? body.a ?? ""), 4000);
    if (!answer) return { status: 400, message: "The answer is needed." } as const;
    const [row] = await db.update(helpKb).set({
      answer, needsGeneral: false, updatedAt: now(),
      ...(question ? { question } : {}), ...(typeof body.page === "string" ? { page: clean(body.page, 300) } : {}),
    }).where(eq(helpKb.id, id)).returning();
    return row ? { row } : ({ status: 404, message: "Not found." } as const);
  };
  const remove = async (id: number) => {
    await db.update(helpLog).set({ kbId: null }).where(eq(helpLog.kbId, id));
    await db.delete(helpKb).where(eq(helpKb.id, id));
  };

  app.get("/api/admin/help/kb", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const f = String(req.query.needsGeneral ?? "");
    res.json({ items: (await list(f === "1" ? true : f === "0" ? false : undefined)).map(view) });
  });
  /** A general entry written straight in. logIds (from the gap list) come off it. */
  app.post("/api/admin/help/kb", requireAdmin, async (req, res) => {
    await kbReady();
    const question = clean(String(req.body?.question ?? ""), 600), answer = clean(String(req.body?.answer ?? ""), 4000);
    if (!question || !answer) return res.status(400).json({ message: "Both the question and the answer are needed." });
    const [row] = await db.insert(helpKb).values({
      question, answer, page: clean(String(req.body?.page ?? ""), 300), source: "admin", by: clean(String(req.body?.by ?? "team"), 60), createdAt: now(),
    }).returning();
    await cover(row.id, { logIds: Array.isArray(req.body?.logIds) ? req.body.logIds.map(Number) : [] });
    res.json({ item: view(row) });
  });
  /** Edit, or write the general version of a reply: it then counts, and Alex reads it. */
  app.put("/api/admin/help/kb/:id", requireAdmin, async (req, res) => {
    const out = await edit(Number(req.params.id), req.body ?? {});
    if ("row" in out && out.row) return res.json({ item: view(out.row) });
    res.status(out.status).json({ message: out.message });
  });
  app.delete("/api/admin/help/kb/:id", requireAdmin, async (req, res) => {
    await remove(Number(req.params.id));
    res.json({ ok: true });
  });

  /** Handed-off questions with no KB answer, grouped. ?days= (default 30). */
  app.get("/api/admin/help/gaps", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const gaps = await gapsSince(new Date(Date.now() - days * 86400_000).toISOString());
    res.json({ days, groups: gaps.length, questions: gaps.reduce((s, g) => s + g.count, 0), gaps });
  });
  /** The week's top 10 handed-off questions with no KB answer. */
  app.get("/api/admin/help/gaps/weekly", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const gaps = await gapsSince(new Date(Date.now() - 7 * 86400_000).toISOString());
    res.json({ since: new Date(Date.now() - 7 * 86400_000).toISOString(), top: gaps.slice(0, 10) });
  });
  /** For the daily report. ?day=YYYY-MM-DD, Eastern (default today). */
  app.get("/api/admin/help/daily", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day ?? "")) ? String(req.query.day) : etToday();
    res.json(await dailyNumbers(day));
  });

  // The help desk page (/admin/help-desk) reads and edits these, as before.
  app.get("/api/admin/help/learned", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ items: (await list()).map(learnedView) });
  });
  app.put("/api/admin/help/learned/:id", requireAdmin, async (req, res) => {
    if (!String(req.body?.q ?? "").trim()) return res.status(400).json({ message: "Both the question and the answer are needed." });
    const out = await edit(Number(req.params.id), req.body ?? {});
    if ("row" in out && out.row) return res.json({ item: learnedView(out.row) });
    res.status(out.status).json({ message: out.status === 400 ? "Both the question and the answer are needed." : out.message });
  });
  app.delete("/api/admin/help/learned/:id", requireAdmin, async (req, res) => {
    await remove(Number(req.params.id));
    res.json({ ok: true });
  });
}
