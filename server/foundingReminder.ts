/**
 * Founding Members 2026: our own "your free days end soon" email (Andrew, 20 Nov 2026), in place of
 * Stripe's trial reminder (off: the shared Stripe account names another company). 7 days before a
 * Founding Member's Scale trial ends, Alex writes once from hello@ with the date, the price after and
 * the way to Plan & billing. Run by the 5-minute outbox cron.
 *
 * Nothing goes until Andrew approves the exact text: setting founding-reminder:go = "yes".
 * Test-flagged Founding marks are skipped. Each trial is reminded once (setting founding-reminded:<sub id>).
 *
 * Below it, the same reminder for a trial started with a code (ALEX, 30 days free; PM, 23 Dec 2026), in its own words and
 * behind its own switch, promo-reminder:go = "yes". A trial is one or the other (whose()), so nobody gets both.
 */
import { and, gt, inArray, eq, like, lte } from "drizzle-orm";
import { db, storage } from "./storage.js";
import { emailShell, EMAIL_BANNERS, sendOneOffEmail } from "./email.js";
import { postifySubscriptions, siteSettings, type PostifySubscriptionRow } from "../shared/schema.js";
import { cents, FOUNDING, planOf, PLANS, type PlanInterval, type PlanKey } from "../shared/tokens.js";
import { PROMO_CODES, promoCohortOf, promoMarkKey, type PromoCode } from "../shared/promoCodes.js";
import { SITE_ORIGIN } from "./origins.js";
import { creditExempt, firstName } from "./creditsAlert.js";
import { isInternalAddress } from "./mailGuard.js";
import { readTrial } from "./stripe.js";

const ORIGIN = SITE_ORIGIN;
const DAYS_BEFORE = 7;

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });

/** The email, for one trial ending on endsAt. */
export function foundingReminderEmail(endsAt: string, planKey: string = FOUNDING.plan): { subject: string; html: string; text: string } {
  const pro = planKey === "pro";
  const plan = pro ? PLANS.pro : PLANS.creator;
  const date = longDate(endsAt);
  const price = pro ? `$${(PLANS.pro.quarterCents / 100).toFixed(2)} every 3 months` : `$${(plan.cents / 100).toFixed(2)} a month`;
  const billing = `${ORIGIN}/host/dashboard/billing`;
  const subject = `Your 30 free days of ${plan.name} end on ${date}`;
  const lines = [
    `Thank you for being a Founding Member of MilitaryVoices.io.`,
    pro
      ? `Your 30 free days of ${plan.name} end on ${date}. After that, ${plan.name} is ${price} on the card you added, with ${plan.credits * 3} credits each time.`
      : `Your 30 free days of ${plan.name} end on ${date}. After that, ${plan.name} is ${price} on the card you added, with ${plan.credits} credits every month.`,
    `Nothing to do if you'd like to stay. To change your plan or cancel before you're charged, open Plan & billing.`,
  ];
  const html = emailShell({
    banner: EMAIL_BANNERS.podcasters,
    bannerAlt: "MilitaryVoices.io",
    eyebrow: "Founding Members 2026",
    heading: `Your free days end on ${date}`,
    body: lines.map((l) => `<p style="margin:0 0 16px;">${l}</p>`).join(""),
    cta: { href: billing, label: "Open Plan & billing" },
    secondary: `<p style="margin:16px 0 0;">Questions? Just reply. I'm here.<br>Alex, MilitaryVoices.io</p>`,
    preheader: `Then ${price}. Change or cancel any time in Plan & billing.`,
  });
  const text = [...lines.flatMap((l) => [l, ""]), `Plan & billing: ${billing}`, "", "Questions? Just reply. I'm here.", "Alex, MilitaryVoices.io"].join("\n");
  return { subject, html, text };
}

type Mark = { sub?: string; test?: boolean };
const readMark = async (key: string): Promise<Mark | null> => {
  const v = await storage.getSetting(key);
  if (!v) return null;
  try { return (JSON.parse(v) as Mark) ?? {}; } catch { return {}; /* an old plain mark: a real member */ }
};

/**
 * Which offer this trial came from: a code (ALEX), Founding Members, or neither that we've marked. A mark names the
 * subscription it was made for, so a Founding Member who comes back later with a code gets the code's words, not Founding's.
 */
async function whose(s: PostifySubscriptionRow): Promise<{ kind: "code"; promo: PromoCode; test: boolean } | { kind: "founding"; test: boolean } | { kind: "unknown" }> {
  const mine = (m: Mark | null): m is Mark => !!m && (!m.sub || !s.subscriptionId || m.sub === s.subscriptionId);
  for (const promo of Object.values(PROMO_CODES)) {
    const m = await readMark(promoMarkKey(promo, s.email));
    if (mine(m)) return { kind: "code", promo, test: !!m.test };
  }
  const f = await readMark(`founding:${s.email}`);
  return mine(f) ? { kind: "founding", test: !!f.test } : { kind: "unknown" };
}

/** From the outbox cron: remind every Founding trial that ends within 7 days, once. */
export async function sendFoundingReminders(): Promise<number> {
  if ((await storage.getSetting("founding-reminder:go")) !== "yes") return 0;
  // Pro's wording ("every 3 months") has its own go, founding-reminder:pro-go = "yes"; until then Pro trials aren't reminded.
  const plans = (await storage.getSetting("founding-reminder:pro-go")) === "yes" ? ["creator", "pro"] : ["creator"];
  const now = new Date();
  const soon = new Date(now.getTime() + DAYS_BEFORE * 86_400_000).toISOString();
  const due = await db.select().from(postifySubscriptions).where(and(
    eq(postifySubscriptions.status, "trialing"), inArray(postifySubscriptions.plan, plans),
    gt(postifySubscriptions.periodEnd, now.toISOString()), lte(postifySubscriptions.periodEnd, soon),
  ));
  let sent = 0;
  for (const s of due) {
    const who = await whose(s);
    if (who.kind !== "founding" || who.test) continue;
    const key = `founding-reminded:${s.subscriptionId || s.email}`;
    if (await storage.getSetting(key)) continue;
    // Claim it first, so two cron runs can't both send it.
    await storage.setSetting(key, JSON.stringify({ at: now.toISOString(), state: "sending" }));
    const m = foundingReminderEmail(s.periodEnd, s.plan);
    try {
      const id = await sendOneOffEmail({ to: s.email, ...m, kind: "founding-trial-ending" });
      await storage.setSetting(key, JSON.stringify({ at: now.toISOString(), state: id ? "sent" : "failed", endsAt: s.periodEnd }));
      if (id) sent++;
    } catch (err) {
      await storage.setSetting(key, JSON.stringify({ at: now.toISOString(), state: "failed", error: String((err as Error).message).slice(0, 200) }));
    }
  }
  return sent;
}

// ---- A trial started with a code (ALEX) ---------------------------------------------------------------------

export const PROMO_REMINDER_GO = "promo-reminder:go";
/** After "failed" (3 tries at most) or "later" (they've cancelled for now, or Stripe didn't answer): look again this much later. */
const AGAIN_AFTER = 6 * 3_600_000;
const MAX_TRIES = 3;

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
const EVERY: Record<PlanInterval, string> = { month: "a month", quarter: "every 3 months", year: "a year" };

/** The email, word for word (Sales & Marketing's draft, 23 Dec 2026; waits for Andrew's OK). priceCents: what Stripe will charge. */
export function promoReminderEmail(v: { promo: PromoCode; first: string; plan: PlanKey; interval: string; endsAt: string; priceCents?: number }): { subject: string; preview: string; html: string; text: string } {
  const p = PLANS[v.plan];
  const interval: PlanInterval = v.interval === "quarter" || v.interval === "year" ? v.interval : "month";
  const listed = interval === "year" ? p.yearCents : interval === "quarter" && "quarterCents" in p ? p.quarterCents : p.cents;
  const price = `${cents(v.priceCents || listed)} ${EVERY[interval]}`;
  const date = shortDate(v.endsAt);
  const days = `${v.promo.trialDays} free days`;
  const link = `${ORIGIN}/host/dashboard/billing`;
  const shown = link.replace(/^https?:\/\/(www\.)?/, "");
  const subject = `Your ${days} end on ${date}`;
  const preview = "Here is what happens next.";
  const lines = [
    `Hi ${v.first || "there"},`,
    `Your ${days} of ${p.name} end on ${date}. After that, we charge your card ${price}.`,
    "Want to stay? You don't need to do anything.",
    `Want to stop? Open ${shown} and press Manage billing. Cancel before ${date} and you pay nothing.`,
    "Questions? Just reply.",
  ];
  const sign = ["Alex", "MilitaryVoices.io team"];
  const address = "OHIOWA Management Group, 3050 Grand Avenue, Abilene, TX 79605";
  // The date and the price never break across two lines.
  const whole = (l: string) => [date, price].reduce((t, w) => t.replaceAll(w, w.replaceAll(" ", "&nbsp;")), l);
  const html = emailShell({
    banner: EMAIL_BANNERS.podcasters,
    bannerAlt: "MilitaryVoices.io",
    eyebrow: "Your free days",
    heading: subject,
    body: [...lines.map((l) => whole(l).replace(shown, `<a href="${link}" style="color:#053877;">${shown}</a>`)), sign.join("<br>")].map((l) => `<p style="margin:0 0 16px;">${l}</p>`).join(""),
    footerNote: address,
    preheader: preview,
  });
  return { subject, preview, html, text: [...lines.flatMap((l) => [l, ""]), ...sign, "", address].join("\n") };
}

/**
 * Scale and Pro trials that end within 7 days and may have come from a code. promo is null when nothing of ours marks the
 * trial (a missed webhook): Stripe's own record then says whose it is, before anything is sent. Test accounts never get it.
 */
export async function trialsToRemind(now = new Date()): Promise<{ row: PostifySubscriptionRow; promo: PromoCode | null }[]> {
  const rows = await db.select().from(postifySubscriptions).where(and(
    eq(postifySubscriptions.status, "trialing"), inArray(postifySubscriptions.plan, ["creator", "pro"]), like(postifySubscriptions.subscriptionId, "sub_%"),
    gt(postifySubscriptions.periodEnd, now.toISOString()), lte(postifySubscriptions.periodEnd, new Date(now.getTime() + DAYS_BEFORE * 86_400_000).toISOString()),
  ));
  const out = [];
  for (const row of rows) {
    if (creditExempt(row.email) || isInternalAddress(row.email)) continue;
    const who = await whose(row);
    if (who.kind === "founding" || (who.kind === "code" && who.test)) continue;
    out.push({ row, promo: who.kind === "code" ? who.promo : null });
  }
  return out;
}

type Claim = { at: string; state: "sending" | "sent" | "failed" | "later" | "not-a-code"; tries: number; endsAt?: string; error?: string };

/** Take this trial's turn, so two cron runs can't both send: the claim, or null when it's done or not due another look. */
async function claim(key: string, now: Date): Promise<Claim | null> {
  const mine: Claim = { at: now.toISOString(), state: "sending", tries: 1 };
  const made = await db.insert(siteSettings).values({ key, value: JSON.stringify(mine) }).onConflictDoNothing().returning({ key: siteSettings.key });
  if (made.length) return mine;
  const before = await storage.getSetting(key);
  let was: Claim;
  try { was = JSON.parse(String(before)) as Claim; } catch { return null; }
  if (!(was.state === "later" || (was.state === "failed" && was.tries < MAX_TRIES)) || now.getTime() - Date.parse(was.at) < AGAIN_AFTER) return null;
  mine.tries = was.tries + (was.state === "failed" ? 1 : 0);
  const took = await db.update(siteSettings).set({ value: JSON.stringify(mine) }).where(and(eq(siteSettings.key, key), eq(siteSettings.value, String(before)))).returning({ key: siteSettings.key });
  return took.length ? mine : null;
}

/** From the outbox cron: tell everyone whose free days with a code end within 7 days, once per subscription. */
export async function sendPromoReminders(): Promise<number> {
  if ((await storage.getSetting(PROMO_REMINDER_GO)) !== "yes") return 0;
  const now = new Date();
  let sent = 0;
  for (const { row, promo: marked } of await trialsToRemind(now)) {
    const key = `trial-reminded:${row.subscriptionId}`;
    const mine = await claim(key, now);
    if (!mine) continue;
    const done = (state: Claim["state"], more: Partial<Claim> = {}) => storage.setSetting(key, JSON.stringify({ ...mine, state, ...more }));
    // Stripe says what will really happen: someone who has cancelled isn't told their card will be charged.
    const trial = await readTrial(row.subscriptionId).catch((e: Error) => { console.warn("code reminder: Stripe didn't answer:", e.message); return null; });
    if (!trial) { await done("later", { error: "Stripe didn't answer" }); continue; }
    const promo = marked ?? promoCohortOf(trial.cohort);
    if (!promo) { await done("not-a-code"); continue; }
    const endsAt = trial.endsAt || row.periodEnd;
    if (trial.status !== "trialing" || trial.cancelled || Date.parse(endsAt) <= now.getTime() || Date.parse(endsAt) > now.getTime() + (DAYS_BEFORE + 1) * 86_400_000) { await done("later", { endsAt }); continue; }
    const plan = planOf(row.plan)?.key;
    if (!plan) { await done("not-a-code"); continue; }
    try {
      const first = await firstName(row.email);
      const { subject, html, text } = promoReminderEmail({ promo, first, plan, interval: trial.interval || row.interval, endsAt, priceCents: trial.cents });
      const id = await sendOneOffEmail({ to: row.email, subject, html, text, kind: "code-trial-ending", recipientName: first });
      await done(id ? "sent" : "failed", { endsAt });
      if (id) sent++;
    } catch (err) {
      await done("failed", { endsAt, error: String((err as Error).message).slice(0, 200) });
    }
  }
  return sent;
}
