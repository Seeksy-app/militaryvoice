// After the Marathon: a one-minute survey for everyone who took part, each
// person's own thank-you (what they, specifically, were given), and the
// outbox that sends mail and gives credits at a set time.
//
// The survey is a private link per person, so there's nothing to sign in to:
// one question a screen, tap to answer. Admin → Survey shows who answered,
// who hasn't, and the totals.
import type { Express, RequestHandler } from "express";
import crypto from "node:crypto";
import { and, asc, eq, inArray, like, lte } from "drizzle-orm";
import { db, storage, schemaIsReady } from "./storage.js";
import { emailShell, EMAIL_BANNERS, sendOneOffEmail, bccFor } from "./email.js";
import { clips, outboxMail, postifySubscriptions, recordings, scheduledGrants, scheduledTexts, smsOptOuts, surveyInvites } from "../shared/schema.js";
import { peopleFor, sendSms, toE164 } from "./sms.js";
import { sendFoundingReminders, sendPromoReminders } from "./foundingReminder.js";
import { MARATHON_KIND, marathonSkip, senderFrom, bccForSender } from "./marathonFounding.js";
import { SURVEY_QUESTIONS } from "../shared/survey.js";
import { EPISODE_DAY_KIND, episodeDayMail, episodeDayRetryAt } from "./episodeDayMail.js";
import { slackNote } from "./slack.js";
import { SITE_ORIGIN } from "./origins.js";

const ORIGIN = SITE_ORIGIN;
const SURVEY = "marathon-2026";
const now = () => new Date().toISOString();
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const firstName = (name: string) => name.trim().replace(/^(dr\.?|mr\.?|mrs\.?|ms\.?|sergeant major \(ret\.\))\s+/i, "").split(/\s+/)[0] || "there";

/** Answers as sent, kept only where they match a question and one of its choices. */
function cleanAnswers(raw: unknown): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  for (const q of SURVEY_QUESTIONS) {
    const v = a[q.key];
    if (q.kind === "text") {
      const t = String(v ?? "").trim().slice(0, 2000);
      if (t) out[q.key] = t;
    } else if (q.kind === "many") {
      const list = (Array.isArray(v) ? v : []).map(String).filter((x) => q.choices.some((c) => c.key === x));
      if (list.length) out[q.key] = Array.from(new Set(list)).slice(0, q.max ?? q.choices.length);
    } else if (q.choices.some((c) => c.key === String(v))) {
      out[q.key] = String(v);
    }
  }
  return out;
}

/**
 * How to greet someone in a text: a title stays with the last name ("Mr. Whiskey",
 * "Dr. Brown", "Sergeant Major Fields"); otherwise their first name, capitalised.
 */
export function greetingOf(raw: string): string {
  const name = raw.trim().replace(/\s*\((ret|retired)\.?\)\s*/gi, " ").replace(/\s+/g, " ");
  const t = name.match(/^((?:dr|mr|mrs|ms|sgt|sergeant major|sergeant|master sergeant|col|colonel|capt|captain|major|maj|chief|lt|general|gen)\.?)\s+(.+)$/i);
  const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : w);
  if (t) {
    const words = t[2].split(" ").filter((w) => !/^[A-Z]\.?$/.test(w));
    const title = t[1].replace(/\b\w/g, (c) => c.toUpperCase());
    return `${title}${/\.$/.test(title) || !/^(dr|mr|mrs|ms|sgt)$/i.test(t[1]) ? "" : "."} ${cap(words[words.length - 1] ?? "")}`.trim();
  }
  return cap(name.split(" ")[0] ?? "") || "there";
}

async function inviteFor(email: string, name: string, role: string) {
  const e = email.trim().toLowerCase();
  const [have] = await db.select().from(surveyInvites).where(and(eq(surveyInvites.survey, SURVEY), eq(surveyInvites.email, e)));
  if (have) return have;
  const [row] = await db.insert(surveyInvites).values({ survey: SURVEY, token: crypto.randomBytes(12).toString("base64url"), email: e, name: name.trim(), role, createdAt: now() }).returning();
  return row;
}

/** What one person was given, in their own lines: never a list of everyone's to pick from. */
export type ThanksPerson = {
  email: string;
  name: string;
  /** How to greet them, when it isn't their first name ("Mr. Whiskey"). */
  greet?: string;
  /** The show they brought (hosts), or whose show they were on (interviewees). */
  show?: string;
  host?: boolean;
  /** Their first 50 credits already went in with their clips email. */
  hostFirstGiven?: boolean;
  cohost?: boolean;
  interviewee?: boolean;
  award?: boolean;
};

export function giftLines(p: ThanksPerson): { html: string[]; text: string[] } {
  const html: string[] = [];
  const text: string[] = [];
  const add = (h: string, t: string) => { html.push(h); text.push(t); };
  if (p.award) {
    add(
      `<strong>The 2026 National Military Podcast Day award for Excellence in Storytelling.</strong> Out of every show on the day, yours is the one we're honoring. Your plaque is below.`,
      "The 2026 National Military Podcast Day award for Excellence in Storytelling. Out of every show on the day, yours is the one we're honoring.",
    );
  }
  if (p.host) {
    add(
      `<strong>150 Pōstify credits over the next 90 days.</strong> ${p.hostFirstGiven ? "The first 50 are already in your account" : "The first 50 are in your account now"}, and 50 more arrive on November 1 and again on December 1. Use them on clips, clean episodes and edits.`,
      `150 Pōstify credits over the next 90 days. ${p.hostFirstGiven ? "The first 50 are already in your account" : "The first 50 are in your account now"}, and 50 more arrive on November 1 and again on December 1.`,
    );
  }
  if (p.cohost) {
    add(
      `<strong>The Pōstify Pro plan, free for the rest of 2026.</strong> Six clips from every episode instead of four, and 90 credits every month. It's on your account now.`,
      "The Pōstify Pro plan, free for the rest of 2026: six clips from every episode instead of four, and 90 credits every month. It's on your account now.",
    );
  }
  if (p.interviewee) {
    add(
      `<strong>25 Pōstify credits</strong>, in your account now. Sign in at militaryvoices.io with this email address and turn your own episodes into clips.`,
      "25 Pōstify credits, in your account now. Sign in at militaryvoices.io with this email address and turn your own episodes into clips.",
    );
  }
  return { html, text };
}

const PLAQUE = `${ORIGIN}/email/award-storytelling-2026.jpg`;

/** Riccoh's thank-you to one person: their own gift, and the survey. */
export function thanksEmail(p: ThanksPerson, surveyUrl: string): { subject: string; html: string; text: string } {
  const name = p.greet?.trim() || firstName(p.name);
  const gifts = giftLines(p);
  const what = p.interviewee && !p.host && !p.cohost
    ? `Thank you for joining us on National Military Podcast Day${p.show ? ` as a guest on ${esc(p.show)}` : ""}. Sharing your story, live, in front of everyone takes courage, and you did it with heart.`
    : `Thank you for being part of National Military Podcast Day${p.show ? ` with ${esc(p.show)}` : ""}. Sixteen hours, back to back, and every one of them was carried by people like you, telling the truth about service in your own words.`;
  const giftIntro = gifts.html.length > 1 ? "As a thank-you, here's what we've given you:" : "As a thank-you, here's what we've given you:";
  const giftHtml = gifts.html.length > 1
    ? `<ul style="margin:0 0 16px;padding-left:20px;">${gifts.html.map((g) => `<li style="margin:0 0 10px;">${g}</li>`).join("")}</ul>`
    : `<p style="margin:0 0 16px;">${gifts.html[0] ?? ""}</p>`;
  const plaque = p.award
    ? `<p style="margin:0 0 16px;"><img src="${PLAQUE}" width="560" alt="Excellence in Storytelling, National Military Podcast Day 2026" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:12px;"></p>
<p style="margin:0 0 16px;">I'll be following up with you personally about the award.</p>`
    : "";
  const body = `<p style="margin:0 0 16px;">Hi ${esc(name)},</p>
<p style="margin:0 0 16px;">${what}</p>
<p style="margin:0 0 10px;">${giftIntro}</p>
${giftHtml}${plaque}
<p style="margin:0 0 16px;">One favor: tell us how it went. It's six quick taps and one minute, and it decides what we build next for you.</p>`;
  const html = emailShell({
    banner: EMAIL_BANNERS.podcasters,
    bannerAlt: "National Military Podcast Day",
    eyebrow: "National Military Podcast Day · thank you",
    heading: p.award ? `${name}, you've won Excellence in Storytelling` : `Thank you, ${name}`,
    body,
    cta: { href: surveyUrl, label: "Take the 1-minute survey" },
    secondary: `<p style="margin:16px 0 0;">Semper Fi,<br>Riccoh Player<br>Host, National Military Podcast Day</p>`,
    preheader: p.award ? "You've won the 2026 award for Excellence in Storytelling." : "Here's what we've given you, and one quick favor.",
  });
  const text = [
    `Hi ${name},`,
    "",
    what.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&"),
    "",
    "As a thank-you, here's what we've given you:",
    ...gifts.text.map((t) => `- ${t}`),
    ...(p.award ? ["", "I'll be following up with you personally about the award."] : []),
    "",
    "One favor: tell us how it went. It's six quick taps and one minute:",
    surveyUrl,
    "",
    "Semper Fi,",
    "Riccoh Player",
    "Host, National Military Podcast Day",
  ].join("\n");
  const subject = p.award ? "You've won Excellence in Storytelling" : "Thank you, and here's what we've given you";
  return { subject, html, text };
}

/** The last call (12 Oct): to everyone who hasn't answered, from Riccoh, with their own link. */
export function lastCallEmail(name: string, role: string, surveyUrl: string): { subject: string; html: string; text: string } {
  const hi = name.trim() || "there";
  const served = role === "interviewee"
    ? "You served, and on the Marathon you shared your story with everyone who served beside you."
    : "You served, and now you're telling the stories that matter to the people who served beside you.";
  const lines = ["sponsors who want your audience,", "clips that bring in new listeners,", "a home for your show that's yours."];
  const body = `<p style="margin:0 0 16px;">Hi ${esc(hi)},</p>
<p style="margin:0 0 16px;">Last call: our short survey from National Military Podcast Day closes this <strong>Friday, October 16</strong>.</p>
<p style="margin:0 0 10px;">${served} That work deserves to pay. Military and veteran creators are building real businesses, and we're building MilitaryVoices.io to help you earn more from yours:</p>
<ul style="margin:0 0 16px;padding-left:20px;">${lines.map((l) => `<li style="margin:0 0 6px;">${l}</li>`).join("")}</ul>
<p style="margin:0 0 16px;">To get that right, we need to hear from you. It's six quick taps, about a minute, and your answers decide what we build next and what it costs.</p>`;
  const html = emailShell({
    banner: EMAIL_BANNERS.podcasters,
    bannerAlt: "National Military Podcast Day",
    eyebrow: "National Military Podcast Day · last call",
    heading: `Last call, ${hi}`,
    body,
    cta: { href: surveyUrl, label: "Take the 1-minute survey" },
    secondary: `<p style="margin:16px 0 0;">Thank you for being part of the day.</p><p style="margin:12px 0 0;">Semper Fi,<br>Riccoh Player<br>Host, National Military Podcast Day</p>`,
    preheader: "Our survey closes Friday. One minute helps us help you earn more.",
  });
  const text = [
    `Hi ${hi},`, "",
    "Last call: our short survey from National Military Podcast Day closes this Friday, October 16.", "",
    `${served} That work deserves to pay. Military and veteran creators are building real businesses, and we're building MilitaryVoices.io to help you earn more from yours:`,
    ...lines.map((l) => `- ${l}`), "",
    "To get that right, we need to hear from you. It's six quick taps, about a minute, and your answers decide what we build next and what it costs:",
    surveyUrl, "",
    "Thank you for being part of the day.", "",
    "Semper Fi,", "Riccoh Player", "Host, National Military Podcast Day",
  ].join("\n");
  return { subject: "Last call for the Marathon survey", html, text };
}

export function registerSurvey(app: Express, requireAdmin: RequestHandler): void {
  /**
   * For Admin → Podcasters: what each booking has had back since the day —
   * their episode in their Library (and whether its clips are done), how many
   * clips, and where they are with the survey. Keyed by signup id.
   */
  app.get("/api/admin/signups/follow-up", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    await schemaIsReady();
    const eventId = Number(req.query.eventId) || (await storage.getFeaturedEvent()).id;
    const ev = await storage.getEventById(eventId);
    if (!ev) return res.json({});
    const since = Date.parse(ev.startAtUtc) - 6 * 3600_000;
    const lineup = (await storage.listSignups(eventId)).filter((x) => x.status !== "cancelled");
    const emails = Array.from(new Set(lineup.map((x) => x.email.trim().toLowerCase())));
    const recs = emails.length ? (await db.select({ id: recordings.id, email: recordings.email, title: recordings.title, startedAt: recordings.startedAt, clipStatus: recordings.clipStatus, status: recordings.status }).from(recordings).where(inArray(recordings.email, emails)))
      .filter((r) => Date.parse(r.startedAt) >= since) : [];
    const clipRows = recs.length ? await db.select({ recordingId: clips.recordingId }).from(clips).where(inArray(clips.recordingId, recs.map((r) => r.id))) : [];
    const invites = emails.length ? await db.select().from(surveyInvites).where(inArray(surveyInvites.email, emails)) : [];
    const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3);
    const out: Record<number, { episode: { id: number; title: string; clipStatus: string } | null; clips: number; survey: "answered" | "opened" | "sent" | "" }> = {};
    for (const x of lineup) {
      const e = x.email.trim().toLowerCase();
      const mine = recs.filter((r) => r.email.trim().toLowerCase() === e && r.status !== "Deleted");
      // The one that names the show, else their only one from the day.
      const show = words(x.podcastName);
      const ep = mine.find((r) => words(r.title).some((w) => show.includes(w))) ?? (mine.length === 1 ? mine[0] : mine.sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]);
      const inv = invites.find((i) => i.email.trim().toLowerCase() === e);
      out[x.id] = {
        episode: ep ? { id: ep.id, title: ep.title, clipStatus: ep.clipStatus } : null,
        clips: ep ? clipRows.filter((c) => c.recordingId === ep.id).length : 0,
        survey: !inv ? "" : inv.completedAt ? "answered" : inv.openedAt ? "opened" : "sent",
      };
    }
    res.json(out);
  });

  /** Their survey: who it's for (to greet them), and whether it's done. */
  app.get("/api/survey/:token", async (req, res) => {
    await schemaIsReady();
    res.setHeader("Cache-Control", "no-store");
    const [row] = await db.select().from(surveyInvites).where(eq(surveyInvites.token, String(req.params.token)));
    if (!row) return res.status(404).json({ message: "That survey link isn't right. Check the email it came in." });
    if (!row.openedAt) await db.update(surveyInvites).set({ openedAt: now() }).where(eq(surveyInvites.id, row.id));
    // "Mr. Whiskey" is a name in itself; anyone else is greeted by their first name.
    res.json({ name: /^mr\.?\s+\S+$/i.test(row.name.trim()) ? row.name.trim() : firstName(row.name), done: Boolean(row.completedAt) });
  });

  app.post("/api/survey/:token", async (req, res) => {
    await schemaIsReady();
    const [row] = await db.select().from(surveyInvites).where(eq(surveyInvites.token, String(req.params.token)));
    if (!row) return res.status(404).json({ message: "That survey link isn't right. Check the email it came in." });
    const answers = cleanAnswers(req.body?.answers);
    if (!Object.keys(answers).length) return res.status(400).json({ message: "Pick an answer first." });
    await db.update(surveyInvites).set({ answers: JSON.stringify(answers), completedAt: now() }).where(eq(surveyInvites.id, row.id));
    res.json({ ok: true });
  });

  /** Admin → Survey: everyone invited, who answered, and the totals per question. */
  app.get("/api/admin/survey", requireAdmin, async (_req, res) => {
    await schemaIsReady();
    res.setHeader("Cache-Control", "no-store");
    const rows = await db.select().from(surveyInvites).where(eq(surveyInvites.survey, SURVEY)).orderBy(asc(surveyInvites.name));
    const people = rows.map((r) => {
      let answers: Record<string, string | string[]> = {};
      try { answers = r.answers ? JSON.parse(r.answers) : {}; } catch { answers = {}; }
      return { id: r.id, name: r.name, email: r.email, role: r.role, openedAt: r.openedAt, completedAt: r.completedAt, answers };
    });
    const totals: Record<string, Record<string, number>> = {};
    const notes: { name: string; text: string }[] = [];
    for (const q of SURVEY_QUESTIONS) totals[q.key] = Object.fromEntries(q.choices.map((c) => [c.key, 0]));
    for (const p of people) {
      for (const q of SURVEY_QUESTIONS) {
        const v = p.answers[q.key];
        if (q.kind === "text") { if (typeof v === "string" && v) notes.push({ name: p.name, text: v }); continue; }
        for (const k of Array.isArray(v) ? v : v ? [v] : []) if (k in totals[q.key]) totals[q.key][k]++;
      }
    }
    res.json({ people, totals, notes, invited: people.length, answered: people.filter((p) => p.completedAt).length });
  });

  /**
   * Each person's own thank-you from Riccoh, with their survey link, queued
   * for `sendAt` (or shown, with `preview`). Gifts are given separately;
   * this only says what they were.
   */
  app.post("/api/admin/survey/thanks", requireAdmin, async (req, res) => {
    await schemaIsReady();
    const list = (Array.isArray(req.body?.people) ? req.body.people : []) as ThanksPerson[];
    const sendAt = String(req.body?.sendAt ?? "");
    const preview = req.body?.preview === true;
    if (!preview && !Number.isFinite(Date.parse(sendAt))) return res.status(400).json({ message: "When should it go?" });
    const out: { email: string; subject: string; queued?: number; html?: string; text?: string }[] = [];
    for (const p of list) {
      const email = String(p.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
      if (!p.host && !p.cohost && !p.interviewee && !p.award) continue;
      const role = p.cohost ? "cohost" : p.host ? "host" : "interviewee";
      const inv = await inviteFor(email, String(p.greet || p.name || ""), role);
      const mail = thanksEmail({ ...p, email }, `${ORIGIN}/survey/${inv.token}`);
      if (preview) { out.push({ email, ...mail }); continue; }
      const [already] = await db.select({ id: outboxMail.id }).from(outboxMail).where(and(eq(outboxMail.to, email), eq(outboxMail.kind, "marathon-thanks"), eq(outboxMail.status, "queued")));
      if (already) { out.push({ email, subject: mail.subject, queued: already.id }); continue; }
      const [row] = await db.insert(outboxMail).values({ to: email, subject: mail.subject, html: mail.html, text: mail.text, sender: "riccoh", kind: "marathon-thanks", sendAt: new Date(sendAt).toISOString(), createdAt: now() }).returning({ id: outboxMail.id });
      out.push({ email, subject: mail.subject, queued: row.id });
    }
    res.json({ count: out.length, items: out });
  });

  /**
   * Last call (12 Oct): everyone invited who hasn't answered, queued for `sendAt` from Riccoh.
   * `preview` returns the mail without queueing. Anyone who answers before it goes is skipped by the outbox.
   */
  app.post("/api/admin/survey/last-call", requireAdmin, async (req, res) => {
    await schemaIsReady();
    const sendAt = String(req.body?.sendAt ?? "");
    const preview = req.body?.preview === true;
    if (!preview && !Number.isFinite(Date.parse(sendAt))) return res.status(400).json({ message: "When should it go?" });
    const rows = await db.select().from(surveyInvites).where(eq(surveyInvites.survey, SURVEY)).orderBy(asc(surveyInvites.name));
    const out: { email: string; name: string; subject: string; queued?: number; html?: string; text?: string }[] = [];
    for (const r of rows) {
      if (r.completedAt) continue;
      const name = /^(dr|mr|mrs|ms|sergeant|sgt)\.?\s/i.test(r.name.trim()) ? greetingOf(r.name) : firstName(r.name);
      const mail = lastCallEmail(name, r.role, `${ORIGIN}/survey/${r.token}`);
      if (preview) { out.push({ email: r.email, name, ...mail }); continue; }
      const [already] = await db.select({ id: outboxMail.id }).from(outboxMail).where(and(eq(outboxMail.to, r.email), eq(outboxMail.kind, "survey-last-call"), eq(outboxMail.status, "queued")));
      if (already) { out.push({ email: r.email, name, subject: mail.subject, queued: already.id }); continue; }
      const [row] = await db.insert(outboxMail).values({ to: r.email, subject: mail.subject, html: mail.html, text: mail.text, sender: "riccoh", kind: "survey-last-call", sendAt: new Date(sendAt).toISOString(), createdAt: now() }).returning({ id: outboxMail.id });
      out.push({ email: r.email, name, subject: mail.subject, queued: row.id });
    }
    res.json({ count: out.length, items: out });
  });

  /** Mail waiting to go, and what went. */
  app.get("/api/admin/outbox", requireAdmin, async (_req, res) => {
    await schemaIsReady();
    res.setHeader("Cache-Control", "no-store");
    const rows = await db.select({ id: outboxMail.id, to: outboxMail.to, subject: outboxMail.subject, kind: outboxMail.kind, sendAt: outboxMail.sendAt, status: outboxMail.status, sentAt: outboxMail.sentAt, error: outboxMail.error }).from(outboxMail).orderBy(asc(outboxMail.sendAt));
    const grants = await db.select().from(scheduledGrants).orderBy(asc(scheduledGrants.grantAt));
    res.json({ mail: rows, grants });
  });

  /**
   * The episode-day email (episodeDayMail.ts): GET .../preview builds it now (or says what's missing); POST queues one for
   * { episodeId, to, sendAt }, PARKED by default: a parked row never sends until /api/admin/outbox/release lets it go,
   * once the owner of the decision has said yes. Filled with real links when it sends; held, never sent with a gap.
   */
  app.get("/api/admin/episode-day-mail/:episodeId/preview", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    res.setHeader("Cache-Control", "no-store");
    res.json(await episodeDayMail(Number(req.params.episodeId)));
  });
  app.post("/api/admin/episode-day-mail", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    await schemaIsReady();
    const episodeId = Number(req.body?.episodeId);
    const to = String(req.body?.to ?? "").trim().toLowerCase();
    const sendAt = String(req.body?.sendAt ?? "");
    if (!Number.isInteger(episodeId) || episodeId <= 0 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to) || Number.isNaN(Date.parse(sendAt))) return res.status(400).json({ message: "episodeId, to and sendAt (ISO)?" });
    const kind = `${EPISODE_DAY_KIND}${episodeId}`;
    const [had] = await db.select({ id: outboxMail.id, status: outboxMail.status }).from(outboxMail).where(and(eq(outboxMail.kind, kind), eq(outboxMail.to, to), inArray(outboxMail.status, ["parked", "queued", "held"])));
    if (had) return res.json({ id: had.id, status: had.status, already: true });
    const [row] = await db.insert(outboxMail).values({ to, subject: "(filled in when it sends)", html: "", text: "", sender: "riccoh", kind, sendAt: new Date(sendAt).toISOString(), status: req.body?.parked === false ? "queued" : "parked", createdAt: new Date().toISOString() }).returning({ id: outboxMail.id, status: outboxMail.status, sendAt: outboxMail.sendAt });
    res.status(201).json(row);
  });
  /** Let parked (or held) mail go: { ids }. It sends at its time, or on the next run if that has passed. */
  app.post("/api/admin/outbox/release", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    await schemaIsReady();
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0);
    if (!ids.length) return res.status(400).json({ message: "ids?" });
    const rows = await db.update(outboxMail).set({ status: "queued", error: "" }).where(and(inArray(outboxMail.id, ids), inArray(outboxMail.status, ["parked", "held"]))).returning({ id: outboxMail.id, sendAt: outboxMail.sendAt });
    res.json({ released: rows });
  });

  /** Stop something before it goes: one row, or a whole kind (`?kind=`). */
  app.post("/api/admin/outbox/cancel", requireAdmin, async (req, res) => {
    await schemaIsReady();
    const id = Number(req.body?.id) || 0;
    const kind = String(req.body?.kind ?? "");
    if (!id && !kind) return res.status(400).json({ message: "Which one?" });
    const waiting = inArray(outboxMail.status, ["queued", "parked", "held"]);
    const where = id ? and(eq(outboxMail.id, id), waiting) : and(eq(outboxMail.kind, kind), waiting);
    const rows = await db.update(outboxMail).set({ status: "cancelled" }).where(where).returning({ id: outboxMail.id });
    res.json({ cancelled: rows.length });
  });

  /** Credits for later: `{ grants: [{ email, credits, note, grantAt }] }`. */
  app.post("/api/admin/outbox/grants", requireAdmin, async (req, res) => {
    await schemaIsReady();
    const list = Array.isArray(req.body?.grants) ? req.body.grants : [];
    let added = 0;
    for (const g of list) {
      const email = String(g?.email ?? "").trim().toLowerCase();
      const credits = Math.round(Number(g?.credits));
      const at = String(g?.grantAt ?? "");
      if (!/^[^@\s]+@[^@\s]+$/.test(email) || !(credits > 0 && credits <= 1000) || !Number.isFinite(Date.parse(at))) continue;
      const grantAt = new Date(at).toISOString();
      const [have] = await db.select({ id: scheduledGrants.id }).from(scheduledGrants).where(and(eq(scheduledGrants.email, email), eq(scheduledGrants.grantAt, grantAt)));
      if (have) continue;
      await db.insert(scheduledGrants).values({ email, credits, note: String(g?.note ?? "").slice(0, 200), grantAt, createdAt: now() });
      added++;
    }
    res.json({ added });
  });

  /**
   * A Pōstify plan given, not bought: active until `until`, with no card and
   * no extras billed (the cap is 0). Its monthly credits are scheduled grants.
   */
  app.post("/api/admin/postify/comp-plan", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const until = String(req.body?.until ?? "");
    if (!/^[^@\s]+@[^@\s]+$/.test(email) || !Number.isFinite(Date.parse(until))) return res.status(400).json({ message: "Whose plan, and until when?" });
    const existing = await storage.getSubscription(email);
    if (existing && existing.customerId && ["active", "trialing"].includes(existing.status)) return res.status(409).json({ message: "They already pay for a plan; leave it alone." });
    const row = await storage.upsertSubscription({ email, plan: "pro", status: "active", customerId: "", subscriptionId: `comp:${email}`, periodStart: now(), periodEnd: new Date(until).toISOString(), overageCapCents: 0, interval: "month" });
    res.json(row);
  });

  /**
   * Our sending domains in Resend, and adding one (news.militaryvoices.ai, for
   * bulk mail, so a newsletter can't hurt the sign-in codes). Returns the DNS
   * records to add at GoDaddy; `verify` asks Resend to check them.
   */
  const resend = async (path: string, init?: RequestInit) => {
    const key = process.env.RESEND_API_KEY;
    const proxy = process.env.CUSTOM_CRED_API_RESEND_COM_TOKEN;
    const base = process.env.CUSTOM_CRED_API_RESEND_COM_URL || "https://api.resend.com";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (key) headers.Authorization = `Bearer ${key}`; else if (proxy) headers["x-api-key"] = proxy;
    const r = await fetch(`${base}${path}`, { ...init, headers });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  app.get("/api/admin/resend/domains", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const list = await resend("/domains");
    const id = String(req.query.id ?? "");
    res.status(list.status < 400 ? 200 : list.status).json(id ? await resend(`/domains/${encodeURIComponent(id)}`) : list);
  });
  app.post("/api/admin/resend/domains", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const name = String(req.body?.name ?? "").trim().toLowerCase();
    if (!/^[a-z0-9-]+\.militaryvoices\.ai$/.test(name)) return res.status(400).json({ message: "A subdomain of militaryvoices.ai, please." });
    const r = await resend("/domains", { method: "POST", body: JSON.stringify({ name, region: "us-east-1" }) });
    res.status(r.status).json(r.body);
  });
  app.post("/api/admin/resend/domains/:id/verify", requireAdmin, async (req, res) => {
    if ((req as any).studioHost) return res.status(403).json({ message: "Admins only." });
    const r = await resend(`/domains/${encodeURIComponent(String(req.params.id))}/verify`, { method: "POST" });
    res.status(r.status).json(r.body);
  });

  /** Every five minutes: send what's due, give what's due, end gifted plans that have run out. */
  const outboxCron: RequestHandler = async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "") !== secret) return res.status(401).json({ message: "Not authorised." });
    await schemaIsReady();
    const t = now();
    const due = await db.select().from(outboxMail).where(and(eq(outboxMail.status, "queued"), lte(outboxMail.sendAt, t))).orderBy(asc(outboxMail.sendAt)).limit(40);
    let sent = 0;
    for (const m of due) {
      // Claim it first, so two runs can't both send it.
      const [mine] = await db.update(outboxMail).set({ status: "sending" }).where(and(eq(outboxMail.id, m.id), eq(outboxMail.status, "queued"))).returning({ id: outboxMail.id });
      if (!mine) continue;
      // A survey reminder isn't sent to someone who has answered since it was queued.
      if (m.kind === "survey-last-call") {
        const [inv] = await db.select({ completedAt: surveyInvites.completedAt }).from(surveyInvites).where(and(eq(surveyInvites.survey, SURVEY), eq(surveyInvites.email, m.to)));
        if (inv?.completedAt) { await db.update(outboxMail).set({ status: "cancelled", error: "Answered before it went." }).where(eq(outboxMail.id, m.id)); continue; }
      }
      // Riccoh's Founding Members emails to the Marathon: 2 and 3 only to people who haven't answered (marathonFounding.ts).
      if (m.kind.startsWith(MARATHON_KIND)) {
        const why = await marathonSkip(m.to, m.kind).catch(() => "Couldn't check, so held.");
        if (why) { await db.update(outboxMail).set({ status: "cancelled", error: why }).where(eq(outboxMail.id, m.id)); continue; }
      }
      // The episode-day email is written now, from what's live; anything missing holds it (never a gap).
      if (m.kind.startsWith(EPISODE_DAY_KIND)) {
        const built = await episodeDayMail(Number(m.kind.slice(EPISODE_DAY_KIND.length))).catch((err: Error) => ({ ok: false as const, why: `couldn't check: ${err.message}` }));
        if (!built.ok) {
          // Before 11:45 am ET: back in the queue for 5 minutes, no Slack. After: held for a person, never sent on its own.
          const again = episodeDayRetryAt(now());
          if (again) {
            await db.update(outboxMail).set({ status: "queued", sendAt: again, error: `waiting: ${built.why}`.slice(0, 300) }).where(eq(outboxMail.id, m.id));
            continue;
          }
          await db.update(outboxMail).set({ status: "held", error: built.why.slice(0, 300) }).where(eq(outboxMail.id, m.id));
          await slackNote(`Episode-day email #${m.id} to ${m.to} is held, not sent (still missing at 11:45 am ET): ${built.why}. Release it from Admin when it's fixed (POST /api/admin/outbox/release).`).catch(() => undefined);
          continue;
        }
        Object.assign(m, { subject: built.subject, html: built.html, text: built.text });
        await db.update(outboxMail).set({ subject: built.subject, html: built.html, text: built.text }).where(eq(outboxMail.id, m.id));
      }
      try {
        const id = await sendOneOffEmail({ to: m.to, subject: m.subject, html: m.html, text: m.text, kind: m.kind, from: senderFrom(m.sender), bcc: m.sender === "riccoh" ? bccFor("riccoh", m.to) : bccForSender(m.sender, m.to) });
        await db.update(outboxMail).set(id ? { status: "sent", sentAt: now() } : { status: "failed", error: "The mail service didn't take it." }).where(eq(outboxMail.id, m.id));
        if (id) sent++;
      } catch (err: any) {
        await db.update(outboxMail).set({ status: "failed", error: String(err?.message ?? err).slice(0, 300) }).where(eq(outboxMail.id, m.id));
      }
    }
    // New podcast drafts get their title and notes written for them (hosting.ts, 23 Nov).
    const written = await import("./hosting.js").then((m) => m.autoWriteSweep()).catch((e: Error) => { console.error("autoWriteSweep:", e.message); return 0; });
    if (written) console.log(`outbox: wrote ${written} episode title(s) and notes`);
    // Texts set for now or earlier (the survey reminder, 7 Oct).
    const dueTexts = await db.select().from(scheduledTexts).where(and(eq(scheduledTexts.status, "queued"), lte(scheduledTexts.sendAt, t))).orderBy(asc(scheduledTexts.sendAt)).limit(60);
    let texted = 0;
    for (const m of dueTexts) {
      const [mine] = await db.update(scheduledTexts).set({ status: "sending" }).where(and(eq(scheduledTexts.id, m.id), eq(scheduledTexts.status, "queued"))).returning({ id: scheduledTexts.id });
      if (!mine) continue;
      // A Zoom nudge is moot once they've connected it.
      if (m.kind === "zoom-nudge" && m.email && (await storage.getZoom(m.email))) {
        await db.update(scheduledTexts).set({ status: "cancelled", error: "Connected Zoom before it went." }).where(eq(scheduledTexts.id, m.id));
        continue;
      }
      const r = await sendSms({ phone: m.phone, body: m.body, name: m.name, email: m.email, eventId: m.eventId, sentBy: "outbox" }).catch((e: Error) => ({ ok: false, status: "failed", error: e.message }));
      await db.update(scheduledTexts).set({ status: r.ok ? "sent" : r.status === "blocked" ? "blocked" : "failed", sentAt: r.ok ? now() : "", error: r.ok ? "" : String(r.error).slice(0, 300) }).where(eq(scheduledTexts.id, m.id));
      if (r.ok) texted++;
    }
    const grants = await db.select().from(scheduledGrants).where(and(eq(scheduledGrants.doneAt, ""), lte(scheduledGrants.grantAt, t))).limit(100);
    let given = 0;
    for (const g of grants) {
      await storage.addTokens({ email: g.email, delta: g.credits, reason: `Bonus credits: ${g.note || "a scheduled thank-you"}`, ref: `grant:${g.id}` });
      await db.update(scheduledGrants).set({ doneAt: now() }).where(eq(scheduledGrants.id, g.id));
      given++;
    }
    // Gifted plans' own monthly credits (off until Andrew's go; postifyCredits.ts).
    const comp = await import("./postifyCredits.js").then((m) => m.giveCompMonthly()).catch((e: Error) => { console.error("comp monthly:", e.message); return { given: 0, skipped: 0 }; });
    given += comp.given;
    // A gifted plan ends on its date; a paid one is Stripe's to end.
    const ended = await db.update(postifySubscriptions).set({ status: "canceled", updatedAt: now() })
      .where(and(like(postifySubscriptions.subscriptionId, "comp:%"), eq(postifySubscriptions.status, "active"), lte(postifySubscriptions.periodEnd, t)))
      .returning({ id: postifySubscriptions.id });
    // Founding Members: 7 days before the free month ends (held until Andrew approves the text).
    const reminded = await sendFoundingReminders().catch((e: Error) => { console.warn("founding reminders:", e.message); return 0; });
    // A code's free days (ALEX): the same, in its own words, behind its own switch. Never both to one person.
    const codeReminded = await sendPromoReminders().catch((e: Error) => { console.warn("code reminders:", e.message); return 0; });
    // The Travel page's example flight search: one a day, only when today's isn't in yet (creatorTravel.ts).
    const example = await import("./creatorTravel.js").then((m) => m.travelExampleTick()).catch((e: Error) => { console.warn("travel example:", e.message); return "error"; });
    // Overdue scheduled posts nobody opened the Calendar for: ask Upload-Post what happened, 20 a run (PM, 19 Dec).
    const posts = await import("./postReconcile.js").then((m) => m.reconcileOverdue()).catch((e: Error) => { console.warn("post reconcile:", e.message); return null; });
    // YouTube uploads the daily limit stopped: look at the ones just sent and send ONE waiting one again after the reset (22 Dec 2026).
    const youtubeHolds = await import("./postReconcile.js").then((m) => m.retryYoutubeHolds()).catch((e: Error) => { console.warn("youtube holds:", e.message); return null; });
    // YouTube uploads we send ourselves, through our own Google app: one chunked run a time (22 Dec 2026; none unless an account's switch is on).
    const youtubeDirect = await import("./youtubeUpload.js").then((m) => m.runYoutubeUploads()).catch((e: Error) => { console.warn("youtube direct:", e.message); return null; });
    // Clips a creator ticked "Post associated clips?" for: one waiting clip a run, on their posting queue (episodeClips.ts, 22 Dec 2026).
    const episodeClips = await import("./episodeClips.js").then((m) => m.runEpisodeClips()).catch((e: Error) => { console.warn("episode clips:", e.message); return null; });
    res.json({ sent, texted, given, ended: ended.length, reminded, codeReminded, example, posts, youtubeHolds, youtubeDirect, episodeClips });
  };
  /**
   * Text everyone from the event who gave us a mobile number and hasn't answered
   * the survey: their own survey link, at a set time. `dry` lists who it would go
   * to without queueing anything. STOPs and anyone who answered are left out
   * (and sendSms checks STOP again when it sends).
   */
  app.post("/api/admin/survey/text", requireAdmin, async (req, res) => {
    if ((req as any).studioHost || (req as any).eventAdmin) return res.status(403).json({ message: "Admins only." });
    await schemaIsReady();
    const eventId = Number(req.body?.eventId) || (await storage.getFeaturedEvent()).id;
    const sendAt = new Date(String(req.body?.sendAt ?? ""));
    if (Number.isNaN(sendAt.getTime())) return res.status(400).json({ message: "When should it go?" });
    const template = String(req.body?.text ?? "").trim();
    if (!template.includes("{link}")) return res.status(400).json({ message: "The text needs {link} for their survey link." });
    const answered = new Set((await db.select({ email: surveyInvites.email, done: surveyInvites.completedAt }).from(surveyInvites).where(eq(surveyInvites.survey, SURVEY))).filter((r) => r.done).map((r) => r.email.trim().toLowerCase()));
    const stopped = new Set((await db.select({ phone: smsOptOuts.phone }).from(smsOptOuts)).map((r) => r.phone));
    const exclude = new Set((Array.isArray(req.body?.exclude) ? req.body.exclude : []).map((e: unknown) => String(e).trim().toLowerCase()));
    const seen = new Set<string>();
    const list: { phone: string; name: string; email: string; role: string; link: string; body: string }[] = [];
    const skipped: { name: string; why: string }[] = [];
    for (const p of await peopleFor(eventId)) {
      const phone = toE164(p.phone);
      const email = p.email.trim().toLowerCase();
      if (!phone) continue;
      if (stopped.has(phone)) { skipped.push({ name: p.name, why: "replied STOP" }); continue; }
      if (answered.has(email)) { skipped.push({ name: p.name, why: "already answered" }); continue; }
      if (seen.has(phone)) continue;
      seen.add(phone);
      if (exclude.has(email)) { skipped.push({ name: p.name, why: "left out" }); continue; }
      const first = greetingOf(p.name);
      const link = req.body?.dry ? `${ORIGIN}/survey/…` : `${ORIGIN}/survey/${(await inviteFor(email, p.name, p.role === "cohost" ? "cohost" : "host")).token}`;
      list.push({ phone, name: p.name, email, role: p.role, link, body: template.replace(/\{name\}/gi, first).replace(/\{link\}/gi, link) });
    }
    if (req.body?.dry) return res.json({ count: list.length, sendAt: sendAt.toISOString(), people: list.map((x) => ({ name: x.name, role: x.role, last4: x.phone.slice(-4) })), skipped, sample: list[0]?.body ?? "" });
    // One queue per send: pressing again replaces what's still waiting rather than doubling it.
    await db.update(scheduledTexts).set({ status: "cancelled" }).where(and(eq(scheduledTexts.kind, "survey-text"), eq(scheduledTexts.status, "queued")));
    if (list.length) await db.insert(scheduledTexts).values(list.map((x) => ({ phone: x.phone, name: x.name, email: x.email, eventId, body: x.body, kind: "survey-text", sendAt: sendAt.toISOString(), createdAt: now() })));
    res.json({ queued: list.length, sendAt: sendAt.toISOString(), skipped });
  });
  app.get("/api/admin/scheduled-texts", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(await db.select().from(scheduledTexts).orderBy(asc(scheduledTexts.sendAt)));
  });
  app.post("/api/admin/scheduled-texts/cancel", requireAdmin, async (req, res) => {
    const kind = String(req.body?.kind ?? "survey-text");
    const rows = await db.update(scheduledTexts).set({ status: "cancelled" }).where(and(eq(scheduledTexts.kind, kind), eq(scheduledTexts.status, "queued"))).returning({ id: scheduledTexts.id });
    res.json({ cancelled: rows.length });
  });

  app.get("/api/cron/outbox", outboxCron);
  app.post("/api/cron/outbox", outboxCron);
}
