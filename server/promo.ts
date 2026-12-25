// Black Friday 2026: Founding Members, our Black Friday offer. Podcasters who join by 11:59 pm ET on Sunday 29 Nov 2026
// are the founding group, and a first Scale plan comes with 30 days free (Stripe's own trial, card at checkout).
// Andrew, 24 Nov: "ends midnight the Sunday following BF" (it was Dec 31).
//
// Counted links: every post, email and card links to /go/bf?src=<channel> (counted, then on to /black-friday,
// or to /pricing once the offer is over).
// The page reports its own steps (join, code, signedin, checkout; free for the Join free button) to POST /api/promo/bf, so each channel has a funnel.
// Clicks are kept in sponsor_clicks with sponsor id 0 (our own promotion, not a sponsor) and source
// "bf:<step>:<src>", so no new table is needed. Sponsor reports read real sponsor ids only, so 0 never shows there.
//
// Founding Members: setting "founding:<email>" = { at, via, sub?, test? }. Set only when a real trial starts: Stripe tells
// us a Founding subscription (metadata cohort FOUNDING.cohort) was created trialing or active (Andrew, 20 Nov: signing in
// on the page, or a customer already on a plan, doesn't make a Founding Member). "test": true marks a team test trial;
// via "andrew" = added by Andrew's decision (e.g. a paying customer he names a Founding Member), with a note.
import type { Express, RequestHandler } from "express";
import { and, eq, like, sql } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { requireHostSession, getSessionEmail } from "./session.js";
import { createPlanCheckout, hadPlanSubscription, stripeReady } from "./stripe.js";
import { noteMarathonClick } from "./marathonFounding.js";
import { notePaymentFailed } from "./pastDue.js";
import { PROMO_REMINDER_GO, promoReminderEmail, trialsToRemind } from "./foundingReminder.js";
import { siteSettings, sponsorClicks } from "../shared/schema.js";
import { FOUNDING, foundingOpen, planOf, type PlanKey } from "../shared/tokens.js";
import { judgeCode, promoCohortOf, promoLine, promoMarkKey, promoOpen, PROMO_CODES, type CodeVerdict, type PromoCode } from "../shared/promoCodes.js";

const PROMO_ID = 0;
// "free": the Join free button (Free plan, to the dashboard), counted apart from the Founding Member steps.
const STEPS = new Set(["page", "start", "join", "code", "signedin", "checkout", "free"]);
const clean = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "").slice(0, 20) || "link";
const LIVE = ["active", "trialing", "past_due"];
const ACTIVATION_SINCE = "founding-activation:since";

function count(step: string, src: string, req: { get(h: string): string | undefined }): void {
  storage.recordSponsorClick(PROMO_ID, `bf:${step}:${clean(src)}`, String(req.get("referer") ?? ""), String(req.get("user-agent") ?? "")).catch(() => {});
}

async function markFounding(email: string, via: string, sub = ""): Promise<boolean> {
  const key = `founding:${email}`;
  if (await storage.getSetting(key)) return true;
  if (!foundingOpen()) return false;
  await storage.setSetting(key, JSON.stringify({ at: new Date().toISOString(), via, ...(sub ? { sub } : {}) }));
  return true;
}

/**
 * From the Stripe webhook (customer.subscription.created/updated): a Founding trial, or a trial from a code (ALEX),
 * really started. A code's mark ("promo:<cohort>:<email>") is what makes it one use per account.
 */
export async function noteFoundingTrial(sub: any): Promise<void> {
  await notePaymentFailed(sub);
  const m = sub?.metadata;
  if (sub?.object !== "subscription" || m?.kind !== "postify_plan") return;
  if (!["trialing", "active"].includes(String(sub.status))) return;
  const email = String(m.email || "").trim().toLowerCase();
  if (!email) return;
  if (m.cohort === FOUNDING.cohort) return void (await markFounding(email, "trial", String(sub.id || "")));
  const promo = promoCohortOf(m.cohort);
  if (promo && !(await storage.getSetting(promoMarkKey(promo, email)))) {
    await storage.setSetting(promoMarkKey(promo, email), JSON.stringify({ at: new Date().toISOString(), sub: String(sub.id || ""), plan: String(m.plan || "") }));
  }
}

// ---- Promo codes at checkout ("Have a code?"; shared/promoCodes.ts) ----------------------------------------

/**
 * Can this account use the code on a new plan now? plan: their plan as we keep it. One use per account: a trial
 * with this code that started (our mark, or a Stripe subscription with the code's cohort, in case a webhook was missed).
 */
export async function codeForCheckout(email: string, raw: unknown, plan: { status: string; customerId?: string | null } | null | undefined): Promise<CodeVerdict> {
  const first = judgeCode({ code: raw, plan: plan ?? null });
  if (!first.ok || !email) return first;
  const p = first.promo;
  const used = Boolean(await storage.getSetting(promoMarkKey(p, email))) || (await hadPlanSubscription(email, plan?.customerId || undefined, p.cohort).catch(() => false));
  return judgeCode({ code: raw, plan: plan ?? null, used });
}

/** A checkout opened with a code, for the admin count. */
export function notePromoCheckout(p: PromoCode, plan: string, req: { get(h: string): string | undefined }): void {
  storage.recordSponsorClick(PROMO_ID, `code:${p.cohort}:checkout:${clean(plan)}`, String(req.get("referer") ?? ""), String(req.get("user-agent") ?? "")).catch(() => {});
}

/** Where this person stands with the offer. */
async function standing(email: string): Promise<{ member: boolean; plan: string | null; eligible: boolean; reason: string }> {
  const [mark, sub] = await Promise.all([storage.getSetting(`founding:${email}`), storage.getSubscription(email)]);
  const live = sub && LIVE.includes(sub.status) ? planOf(sub.plan)?.name ?? "a plan" : null;
  if (live) return { member: Boolean(mark), plan: live, eligible: false, reason: "plan" };
  if (!foundingOpen()) return { member: Boolean(mark), plan: null, eligible: false, reason: "closed" };
  // One trial per person: any plan before, here or in Stripe, and the 30 days free has been had.
  if (sub) return { member: Boolean(mark), plan: null, eligible: false, reason: "had-plan" };
  const before = await hadPlanSubscription(email).catch(() => false);
  return { member: Boolean(mark), plan: null, eligible: !before, reason: before ? "had-plan" : "" };
}

export function registerPromo(app: Express, requireAdmin: RequestHandler): void {
  /** /go/bf?src=li → counted → /black-friday?src=li. (/go/bf/start, from the first version, lands on the sign-up box.) */
  app.get(["/go/bf", "/go/bf/:step"], (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const src = clean(req.query.src);
    const step = req.params.step === "start" ? "start" : "page";
    count(step, src, req);
    // Riccoh's Marathon emails carry each person's own opaque token: a click counts as an answer (marathonFounding.ts).
    if (typeof req.query.u === "string") void noteMarathonClick(req.query.u).catch(() => {});
    // The offer is over: still counted, then on to the plans.
    if (!foundingOpen()) return res.redirect(302, "/pricing");
    res.redirect(302, `/black-friday?src=${encodeURIComponent(src)}${step === "start" ? "#join" : ""}`);
  });

  /** The page's own steps, for the funnel. */
  app.post("/api/promo/bf", (req, res) => {
    const step = String(req.body?.step ?? "");
    if (STEPS.has(step) && step !== "page" && step !== "start") count(step, String(req.body?.src ?? ""), req);
    res.json({ ok: true });
  });

  /** Signed in: are they a Founding Member, on a plan, and can they have the 30 days free? */
  app.get("/api/host/founding", requireHostSession, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    res.json({ open: foundingOpen(), endsLabel: FOUNDING.endsLabel, ...(await standing(email)) });
  });

  /** Signed in on the page: where they stand. (No mark here: a Founding Member is a real trial start, see noteFoundingTrial.) */
  app.post("/api/host/founding/join", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    res.json({ open: foundingOpen(), endsLabel: FOUNDING.endsLabel, ...(await standing(email)) });
  });

  /** Scale or Pro with the first 30 days free: Stripe Checkout with a trial, card taken there. Pro is paid every 3 months. */
  app.post("/api/host/founding/checkout", requireHostSession, async (req, res) => {
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const plan = (FOUNDING.plans as readonly string[]).includes(String(req.body?.plan)) ? (String(req.body.plan) as PlanKey) : (FOUNDING.plan as PlanKey);
    if (!stripeReady()) return res.status(503).json({ message: "Payments aren't switched on yet. Try again soon." });
    const s = await standing(email);
    if (!s.eligible) {
      const message = s.reason === "plan" ? `You're already on ${s.plan}.` : s.reason === "closed" ? `The Founding Members offer ended on ${FOUNDING.endsLabel}.` : "The 30 days free is for a first plan, and you've had one before. Scale and Pro are on the Pricing page.";
      return res.status(409).json({ message, reason: s.reason });
    }
    try {
      const sub = await storage.getSubscription(email);
      const origin = (process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
      // When the $5 activation first went on, so the funnel can compare checkouts opened vs trials started since.
      if (FOUNDING.activationCents && !(await storage.getSetting(ACTIVATION_SINCE))) await storage.setSetting(ACTIVATION_SINCE, new Date().toISOString());
      const url = await createPlanCheckout({ email, plan, interval: plan === "pro" ? "quarter" : "month", origin, customerId: sub?.customerId || undefined, trialDays: FOUNDING.trialDays, activationCents: FOUNDING.activationCents, cohort: FOUNDING.cohort, cancelPath: "/black-friday" });
      count("checkout", String(req.body?.src ?? ""), req);
      if (plan === "pro") count("checkout-pro", String(req.body?.src ?? ""), req);
      res.json({ url });
    } catch (err) {
      console.error("Founding checkout failed:", (err as Error).message);
      res.status(502).json({ message: "Checkout didn't open. Try again in a moment." });
    }
  });

  /**
   * "Have a code?": is it a code we know, still open, and (signed in) can this account use it? Nothing is written.
   * The checkout checks the same again, so this only decides what the page says.
   */
  app.post("/api/promo/code", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const email = (getSessionEmail(req) ?? "").trim().toLowerCase();
    const v = await codeForCheckout(email, req.body?.code, email ? await storage.getSubscription(email) : null);
    if (!v.ok) return res.status(v.status).json({ message: v.message });
    res.json({ code: v.promo.code, line: promoLine(v.promo), endsLabel: v.promo.endsLabel, trialDays: v.promo.trialDays });
  });

  /** Each code: checkouts opened with it, trials that started, and trials now paid (past the free days). */
  app.get("/api/admin/promo/codes", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const out = [];
    for (const p of Object.values(PROMO_CODES)) {
      const [opened] = await db.select({ n: sql<number>`count(*)::int` }).from(sponsorClicks).where(and(eq(sponsorClicks.sponsorId, PROMO_ID), like(sponsorClicks.source, `code:${p.cohort}:checkout:%`)));
      const marks = await db.select({ key: siteSettings.key }).from(siteSettings).where(like(siteSettings.key, `promo:${p.cohort}:%`));
      let converted = 0, trialing = 0;
      for (const m of marks) {
        const sub = await storage.getSubscription(m.key.slice(`promo:${p.cohort}:`.length)).catch(() => undefined);
        if (sub?.status === "active") converted++;
        else if (sub?.status === "trialing") trialing++;
      }
      out.push({ code: p.code, open: promoOpen(p), endsAt: p.endsAt, endsLabel: p.endsLabel, uses: opened?.n ?? 0, trials: marks.length, trialing, converted });
    }
    res.json({ codes: out });
  });

  /**
   * The reminder before a code's free days end (foundingReminder.ts): off until Andrew approves the text. GET shows
   * whether it's on, who it would go to now, and the exact emails; POST { on: true | false } is the switch.
   */
  app.get("/api/admin/promo/reminder", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const endsAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const sample = (plan: PlanKey, interval: string) => { const m = promoReminderEmail({ promo: PROMO_CODES.ALEX, first: "", plan, interval, endsAt }); return { plan, interval, subject: m.subject, preview: m.preview, text: m.text }; };
    res.json({
      on: (await storage.getSetting(PROMO_REMINDER_GO)) === "yes",
      endingSoon: (await trialsToRemind()).map((t) => ({ email: t.row.email, plan: t.row.plan, interval: t.row.interval, endsAt: t.row.periodEnd })),
      emails: [sample("creator", "month"), sample("creator", "year"), sample("pro", "quarter")],
    });
  });
  app.post("/api/admin/promo/reminder", requireAdmin, async (req, res) => {
    if (typeof req.body?.on !== "boolean") return res.status(400).json({ message: "Send { on: true } or { on: false }." });
    await storage.setSetting(PROMO_REMINDER_GO, req.body.on ? "yes" : "");
    res.json({ on: req.body.on });
  });

  /** The funnel so far, by step and channel, and how many Founding Members. */
  app.get("/api/admin/promo/bf", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const rows = await db
      .select({ source: sponsorClicks.source, n: sql<number>`count(*)::int` })
      .from(sponsorClicks)
      .where(and(eq(sponsorClicks.sponsorId, PROMO_ID), like(sponsorClicks.source, "bf:%")))
      .groupBy(sponsorClicks.source);
    const marks = await db.select({ key: siteSettings.key, value: siteSettings.value }).from(siteSettings).where(like(siteSettings.key, "founding:%"));
    const list = marks.map((r) => { let v: { at?: string; via?: string; test?: boolean; note?: string } = {}; try { v = JSON.parse(String(r.value)); } catch { /* keep empty */ } return { email: r.key.slice("founding:".length), at: v.at ?? "", via: v.via ?? "", test: Boolean(v.test), note: v.note ?? "" }; }).sort((a, b) => a.at.localeCompare(b.at));
    // Since the $5 activation went on (24 Nov): Stripe checkouts opened vs trials that started. Do people stop at the $5?
    const since = (await storage.getSetting(ACTIVATION_SINCE)) || "";
    const [opened] = since
      ? await db.select({ n: sql<number>`count(*)::int` }).from(sponsorClicks).where(and(eq(sponsorClicks.sponsorId, PROMO_ID), like(sponsorClicks.source, "bf:checkout:%"), sql`${sponsorClicks.createdAt} >= ${since}`))
      : [{ n: 0 }];
    const finished = since ? list.filter((x) => !x.test && x.via === "trial" && x.at >= since).length : 0;
    const activation = { cents: FOUNDING.activationCents, since, started: opened?.n ?? 0, finished, stopped: Math.max(0, (opened?.n ?? 0) - finished) };
    res.json({ members: list.length, tests: list.filter((x) => x.test).length, added: list.filter((x) => x.via === "andrew").length, activation, list, clicks: rows.map((r) => { const [, step, src] = r.source.split(":"); return { step, src, n: r.n }; }) });
  });

  /** A Founding Member by Andrew's decision (via "andrew", with a note), e.g. one given the free month on a gifted plan, no card. */
  app.post("/api/admin/promo/founding", requireAdmin, async (req, res) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const note = String(req.body?.note ?? "").trim().slice(0, 200);
    if (!/^[^@\s]+@[^@\s]+$/.test(email) || !note) return res.status(400).json({ message: "Whose mark, and why?" });
    const key = `founding:${email}`;
    const had = await storage.getSetting(key);
    if (!had && !foundingOpen()) return res.status(409).json({ message: "The offer has closed." });
    if (!had) await storage.setSetting(key, JSON.stringify({ at: new Date().toISOString(), via: "andrew", note }));
    const mark = String((await storage.getSetting(key)) ?? "");
    let parsed: unknown = mark;
    try { parsed = JSON.parse(mark); } catch { /* an old plain mark */ }
    res.json({ email, added: !had, mark: parsed });
  });
}
