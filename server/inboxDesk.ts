/**
 * The Inbox desk on the Alex VPS (PM for Andrew, 18 Dec: "Yes, do both"). Every 15 minutes a headless Claude on the box reads
 * new mail with the read key and decides, per message, send / hold / skip. A script makes the calls; this file is the server's
 * second look, so a wrong decision (or an email that talks the model into something) still can't send what it shouldn't.
 *
 * Routine replies go out under Andrew's standing 7 Oct rule ("I trust you for now"): how-to, logistics, product, and a thanks
 * that also asks something. Everything else is held: posted to #mv-inbox with the exact draft for his yes, never sent.
 *
 *  - desk:routine        off | dry | on (default dry). off refuses every routine send; dry checks everything, sends nothing and
 *                        posts ":test_tube: WOULD SEND" with the full text; on sends. One setting stops it all at once.
 *  - desk:hold-list      JSON list PM keeps: addresses, or business domains (never free mail). Anyone on it is always held.
 *  - desk:day:<mode>:<YYYY-MM-DD>   routine count, capped at 15 a day (its own cap, apart from the send key's 20).
 *  - desk:heartbeat      the box's last run; System health's "Inbox desk (VPS)" turns red after 45 minutes without one.
 */
import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import { storage } from "./storage.js";
import { slackNote } from "./slack.js";
import { addHealthCheck } from "./health.js";
import { SITE_ORIGIN } from "./origins.js";
import type { InboundEmailRow } from "../shared/schema.js";

export const DESK_MODE = "desk:routine";
export const DESK_HOLD_LIST = "desk:hold-list";
const DESK_HEARTBEAT = "desk:heartbeat";
const ROUTINE_CAP = 15;
export const ROUTINE_CATEGORIES = ["how-to", "logistics", "product", "thanks"] as const;
export type DeskMode = "off" | "dry" | "on";

/** Free mail: a domain entry here would hold every customer who uses it, so the hold list refuses these as domains. */
const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "comcast.net", "att.net", "verizon.net"]);

// Money here means their money details, not prices (Andrew, 21 Dec 2026: public plan prices are platform facts and get
// answered; billing, payment methods, payouts, refunds, invoices and price exceptions go to the team). server/answerRules.ts
/** The reply never touches their money details, law, press or a promise of a person, whatever the model called it.
 *  ("Press" alone is a button in a how-to, so only press release / press kit / the press count.) */
const REPLY_SENSITIVE = /\b(paid|paying|payment|payments|payout|payouts|refund|refunds|invoice|invoices|bill|billing|charge|charged|chargeback|credit card|your card|discount|coupon|promo code|special offer|deal|contract|agreement|legal|lawyer|attorney|press release|press kit|the press|media inquiry|journalist|reporter|interview request|riverside|andrew|rymsha|a person|a human|someone will call|guarantee|subscription|cancel your|upgrade)\b/i;
/** Their message: their money details, law, press, complaints, or Riverside go to Andrew no matter how plain the answer looks. */
const INBOUND_SENSITIVE = /\b(refund|refunds|invoice|invoices|billing|billed|charged|charge me|chargeback|double charged|payment method|payment failed|my card|credit card|payout|payouts|get paid|discount|coupon|promo code|cheaper|contract|legal|lawyer|attorney|lawsuit|sue|press release|press kit|the press|media inquiry|journalist|reporter|riverside|andrew|complain|complaint|disappointed|unacceptable|terrible|angry|frustrated|scam|cancel my|unsubscribe me|delete my account)\b/i;
/** The first sensitive words in a routine reply or the message it answers, or null. */
export const deskSensitive = (reply: string, theirs: string): string | null => reply.match(REPLY_SENSITIVE)?.[0] ?? theirs.match(INBOUND_SENSITIVE)?.[0] ?? null;

const today = () => new Date().toISOString().slice(0, 10);
const isEmail = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
const firstLine = (s: string) => (String(s ?? "").split(/\n/).map((l) => l.trim()).find((l) => l && !/^(hi|hello|hey|dear)\b[^.!?]{0,30}[,!]?$/i.test(l)) ?? "").slice(0, 200);
const quote = (s: string) => s.split("\n").map((l) => `> ${l}`).join("\n");
const mailLink = (id: number) => `${SITE_ORIGIN}/admin/crm?focus=in-${id}`;

export async function deskMode(): Promise<DeskMode> {
  const v = String((await storage.getSetting(DESK_MODE).catch(() => null)) ?? "").trim();
  return v === "off" || v === "on" ? v : "dry";
}

export async function holdList(): Promise<string[]> {
  try {
    const v = JSON.parse(String((await storage.getSetting(DESK_HOLD_LIST)) ?? "[]"));
    return Array.isArray(v) ? v.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/** A hold-list entry: an address, or a business domain ("uppbeat.io" or "@uppbeat.io"). Free-mail domains are refused. */
export function cleanHoldEntry(raw: string): { entry?: string; why?: string } {
  const s = String(raw ?? "").trim().toLowerCase().replace(/^@/, "");
  if (isEmail(s)) return { entry: s };
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return { why: `"${raw}" isn't an address or a domain.` };
  if (FREE_MAIL.has(s)) return { why: `${s} is free mail: hold the person's address instead, not the whole domain.` };
  return { entry: s };
}

export function onHoldList(email: string, list: string[]): boolean {
  const e = email.trim().toLowerCase();
  const domain = e.split("@")[1] ?? "";
  return list.some((x) => x === e || (!x.includes("@") && (domain === x || domain.endsWith(`.${x}`))));
}

const dayKey = (mode: DeskMode) => `desk:day:${mode}:${today()}`;
const count = async (k: string) => Number(await storage.getSetting(k).catch(() => "0")) || 0;

/**
 * The server's own look at a routine reply, before anything goes. A refusal names why, and the desk then holds it instead.
 * Returns { dry: true } when the switch is on dry: the caller posts WOULD SEND and sends nothing.
 */
export async function routineGate(row: InboundEmailRow, text: string, category: string): Promise<{ refuse?: string; dry?: boolean; mode: DeskMode }> {
  const mode = await deskMode();
  if (mode === "off") return { mode, refuse: "Routine replies are switched off (desk:routine is off)." };
  if (!(ROUTINE_CATEGORIES as readonly string[]).includes(category)) return { mode, refuse: `"${category || "no category"}" isn't routine (how-to, logistics, product, thanks).` };
  if (!isEmail(row.fromEmail)) return { mode, refuse: "No real email address to answer." };
  const list = await holdList();
  if (mode === "on" && !list.length) return { mode, refuse: "The hold list isn't set yet, so nothing routine goes out." };
  if (onHoldList(row.fromEmail, list)) return { mode, refuse: "They're on the hold list: Andrew answers them." };
  if (row.replyFrom === "team" || row.replyFrom === "riccoh") return { mode, refuse: "Someone on the team already answered this one." };
  if (await storage.getSetting(`send-key:last:${row.id}`).catch(() => null)) return { mode, refuse: "This message already had a reply with the key." };
  const theirs = `${row.subject}\n${row.bodyText}`.slice(0, 6000);
  const hit = deskSensitive(text, theirs);
  if (hit) return { mode, refuse: `Touches "${hit}": money, legal, press, complaints and anything in Andrew's name go to him.` };
  // A routine reply links only to our own site: an email can't talk the desk into sending someone else's link.
  const foreign = (text.match(/https?:\/\/[^\s<>()"']+/gi) ?? []).find((u) => !/^https?:\/\/([a-z0-9-]+\.)*militaryvoices?\.(io|ai)(\/|$)/i.test(u));
  if (foreign) return { mode, refuse: `Links outside our site (${foreign.slice(0, 80)}): Andrew decides.` };
  if (category === "thanks" && !/\?/.test(row.bodyText))return { mode, refuse: "A plain thank-you: skip it, nothing to answer." };
  if ((await count(dayKey(mode))) >= ROUTINE_CAP) return { mode, refuse: `${ROUTINE_CAP} routine replies today: that's the cap. The rest are held.` };
  return mode === "dry" ? { mode, dry: true } : { mode };
}

/** After a routine reply was sent (on) or would have been (dry): count it and post the full text to #mv-inbox. */
export async function noteRoutine(row: InboundEmailRow, subject: string, text: string, category: string, mode: DeskMode): Promise<void> {
  const k = dayKey(mode);
  await storage.setSetting(k, String((await count(k)) + 1)).catch(() => {});
  if (mode === "on") await storage.setSetting(`send-key:last:${row.id}`, crypto.createHash("sha256").update(text).digest("hex")).catch(() => {});
  const head = mode === "dry"
    ? `:test_tube: *WOULD SEND* (dry run, nothing sent) · inbound #${row.id} · ${category}`
    : `:outbox_tray: *Sent* (routine) · inbound #${row.id} · ${category}`;
  await slackNote(
    `${head}\nTo ${row.fromEmail}: "${subject}"\nThey wrote: "${firstLine(row.bodyText) || row.subject}"\nReply:\n${quote(text.slice(0, 2800))}`,
    { label: "Open in Mail", url: mailLink(row.id) },
  ).catch(() => {});
}

export function registerInboxDesk(app: Express, requireAdmin: RequestHandler) {
  /** The desk holds a message for Andrew: the exact draft and why, once per message. Never sends. */
  app.post("/api/admin/inbound/:id/hold", requireAdmin, async (req, res) => {
    const row = await storage.getInbound(Number(req.params.id));
    if (!row) return res.status(404).json({ message: "No such message." });
    const reason = String(req.body?.reason ?? "").trim().slice(0, 300);
    const draft = String(req.body?.text ?? "").trim().slice(0, 2800);
    const category = String(req.body?.category ?? "").trim().slice(0, 40);
    const k = `desk:held:${row.id}`;
    if (await storage.getSetting(k).catch(() => null)) return res.json({ held: true, already: true });
    await storage.setSetting(k, JSON.stringify({ at: new Date().toISOString(), category, reason })).catch(() => {});
    await slackNote(
      `:raised_hand: *Held for Andrew* · inbound #${row.id}${category ? ` · ${category}` : ""}\nFrom ${row.fromEmail}: "${row.subject}"\nThey wrote: "${firstLine(row.bodyText) || row.subject}"\nWhy held: ${reason || "not routine"}${draft ? `\nDraft (not sent):\n${quote(draft)}` : ""}`,
      { label: "Open in Mail", url: mailLink(row.id) },
    ).catch(() => {});
    res.json({ held: true });
  });

  /** The box checks in each run: { inbound, help, sent, held, skipped, note }. */
  app.post("/api/admin/desk/heartbeat", requireAdmin, async (req, res) => {
    const b = req.body ?? {};
    const beat = { at: new Date().toISOString(), inbound: Number(b.inbound) || 0, help: Number(b.help) || 0, sent: Number(b.sent) || 0, held: Number(b.held) || 0, skipped: Number(b.skipped) || 0, note: String(b.note ?? "").slice(0, 200) };
    await storage.setSetting(DESK_HEARTBEAT, JSON.stringify(beat));
    res.json({ ok: true, mode: await deskMode() });
  });

  /** Admin: the switch, the hold list and today's numbers. */
  app.get("/api/admin/desk", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    let heartbeat: unknown = null;
    try { heartbeat = JSON.parse(String((await storage.getSetting(DESK_HEARTBEAT)) ?? "null")); } catch { /* none yet */ }
    res.json({ mode: await deskMode(), holdList: await holdList(), cap: ROUTINE_CAP, today: { sent: await count(dayKey("on")), dry: await count(dayKey("dry")) }, heartbeat });
  });
  app.put("/api/admin/desk", requireAdmin, async (req, res) => {
    if ((req as any).viaSendKey || (req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    const b = req.body ?? {};
    if (b.mode !== undefined) {
      if (!["off", "dry", "on"].includes(b.mode)) return res.status(400).json({ message: "mode is off, dry or on." });
      await storage.setSetting(DESK_MODE, b.mode);
      void slackNote(`:control_knobs: Inbox desk routine replies are now *${b.mode}*${b.mode === "on" ? " (they send)" : b.mode === "dry" ? " (WOULD SEND only)" : " (all held)"}.`).catch(() => {});
    }
    if (b.holdList !== undefined) {
      if (!Array.isArray(b.holdList)) return res.status(400).json({ message: "holdList is a list of addresses or business domains." });
      const out: string[] = [];
      for (const raw of b.holdList) {
        const c = cleanHoldEntry(String(raw));
        if (c.why) return res.status(400).json({ message: c.why });
        if (c.entry && !out.includes(c.entry)) out.push(c.entry);
      }
      await storage.setSetting(DESK_HOLD_LIST, JSON.stringify(out));
    }
    res.json({ mode: await deskMode(), holdList: await holdList() });
  });

  addHealthCheck({
    key: "inbox-desk", db: true, name: "Inbox desk (VPS)", group: "Mail and messages", powers: "Answers routine mail every 15 minutes, holds the rest for Andrew",
    run: async () => {
      let beat: { at?: string; sent?: number; held?: number } | null = null;
      try { beat = JSON.parse(String((await storage.getSetting(DESK_HEARTBEAT)) ?? "null")); } catch { /* none */ }
      const mode = await deskMode();
      if (!beat?.at) return { state: "off", detail: `Not running on the box yet (routine: ${mode})` };
      const ago = Math.round((Date.now() - Date.parse(beat.at)) / 60_000);
      if (ago > 45) return { state: "down", detail: `No run for ${ago} minutes (routine: ${mode})` };
      return { state: "ok", detail: `Ran ${ago} min ago · routine: ${mode}` };
    },
  });
}
