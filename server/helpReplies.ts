// Answers to Ask Alex questions, in the asker's chat as well as by email (Andrew, 21 Dec 2026: "In the future, we send
// an email, and follow up with the answer in the chat. And pop-up the chat."). When the team replies to a Mail row that
// came from the Ask Alex chat (to "Help chat", subject "Your question: …"), the same words are kept here for that person.
// Their chat asks for them on every page and pops open with the answer, once: closing it marks it seen.
//
// Only a session signed in as that person reads them. An admin viewing as someone (same host cookie, plus their admin
// cookie) gets nothing and marks nothing seen, so the pop-up still waits for the person themselves.
import type { Express, Request, RequestHandler } from "express";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schemaIsReady } from "./storage.js";
import { getAdminEmail, getSessionEmail } from "./session.js";
import { helpChatReplies, inboundEmails } from "../shared/schema.js";

const EMAIL = /^[^@\s:<>]+@[^@\s:<>]+\.[^@\s:<>]+$/;
/** Old ones stop popping up: an answer from months ago would only confuse. */
const FRESH_DAYS = 30;

/** The Mail row came from the Ask Alex chat (either way it gets filed: the email form, or a question nobody answered in time). */
export const fromAskAlex = (row: { toAddr: string; subject: string }) => row.toAddr === "Help chat" && /^Your question: /.test(row.subject);

/** The team's reply to an Ask Alex row, kept for their chat. Once per row; nothing for other rows. Returns whether it was added. */
export async function keepChatReply(row: { id: number; toAddr: string; subject: string; fromEmail: string }, text: string): Promise<boolean> {
  const email = row.fromEmail.trim().toLowerCase();
  const words = text.replace(/\r/g, "").trim();
  if (!fromAskAlex(row) || !EMAIL.test(email) || !words) return false;
  await schemaIsReady();
  const out = await db.insert(helpChatReplies).values({
    email, inboundId: row.id, question: row.subject.replace(/^Your question: /, "").slice(0, 200), text: words.slice(0, 8000), createdAt: new Date().toISOString(),
  }).onConflictDoNothing({ target: helpChatReplies.inboundId }).returning({ id: helpChatReplies.id });
  return out.length > 0;
}

/** Whose replies this browser may see: the signed-in person, and nobody viewing as them. */
function owner(req: Request): string {
  const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
  const admin = (getAdminEmail(req) ?? "").trim().toLowerCase();
  return email && (!admin || admin === email) ? email : "";
}

export function registerHelpReplies(app: Express, requireAdmin: RequestHandler): void {
  /** The chat, on each page and every minute or so: answers not yet seen. { signedIn: false } tells it to stop asking. */
  app.get("/api/help/replies", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = owner(req);
    if (!email) return res.json({ signedIn: !!getSessionEmail(req), replies: [] });
    await schemaIsReady();
    const since = new Date(Date.now() - FRESH_DAYS * 86_400_000).toISOString();
    const rows = await db.select({ id: helpChatReplies.id, question: helpChatReplies.question, text: helpChatReplies.text, at: helpChatReplies.createdAt }).from(helpChatReplies)
      .where(and(eq(helpChatReplies.email, email), eq(helpChatReplies.seenAt, ""), sql`${helpChatReplies.createdAt} >= ${since}`)).orderBy(asc(helpChatReplies.id)).limit(5);
    res.json({ signedIn: true, replies: rows });
  });

  /** They closed the chat that showed these: seen. { ids } */
  app.post("/api/help/replies/seen", async (req, res) => {
    const email = owner(req);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 20);
    if (!email || !ids.length) return res.json({ seen: 0 });
    await schemaIsReady();
    const out = await db.update(helpChatReplies).set({ seenAt: new Date().toISOString() })
      .where(and(eq(helpChatReplies.email, email), inArray(helpChatReplies.id, ids), eq(helpChatReplies.seenAt, ""))).returning({ id: helpChatReplies.id });
    res.json({ seen: out.length });
  });

  /**
   * One-shot, for an answer that went out before this existed: put a Mail row's sent reply in their chat. { inboundId }.
   * Only an Ask Alex row that has been answered; the words are the reply as sent. Doing it twice changes nothing.
   */
  app.post("/api/admin/help/replies/from-inbound", requireAdmin, async (req, res) => {
    await schemaIsReady();
    const id = Number(req.body?.inboundId);
    const [row] = Number.isInteger(id) && id > 0 ? await db.select().from(inboundEmails).where(eq(inboundEmails.id, id)).limit(1) : [];
    if (!row) return res.status(404).json({ message: "No such Mail row." });
    if (!fromAskAlex(row)) return res.status(400).json({ message: "That row didn't come from the Ask Alex chat." });
    if (row.status !== "sent" || !row.replyText.trim()) return res.status(400).json({ message: "That row hasn't been answered yet." });
    const added = await keepChatReply(row, row.replyText);
    const [kept] = await db.select({ id: helpChatReplies.id, seenAt: helpChatReplies.seenAt, createdAt: helpChatReplies.createdAt }).from(helpChatReplies).where(eq(helpChatReplies.inboundId, row.id)).limit(1);
    res.json({ added, reply: kept ?? null });
  });
}
