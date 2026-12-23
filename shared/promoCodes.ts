// Promo codes typed at checkout ("Have a code?"). Andrew, 23 Dec 2026 (via PM): code ALEX, "Yes, make it".
// ALEX: 30 days free on a new Scale or Pro plan, at the plan's normal interval. Stripe's own trial, so the card is
// taken at checkout and nothing is charged for 30 days (like Founding Members, without the $5 activation). Open until
// 11:59 pm ET on Sunday 31 Jan 2027, then it stops on its own. New plans only, one use per account, any capitalization.
// The plan alone: an add-on (Discovery Pro, Production) is never free with a code.
// Shared, so the page and the server read the same code, end date and words.

export interface PromoCode {
  code: string;
  trialDays: number;
  /** The first moment the code no longer works (UTC). */
  endsAt: string;
  endsLabel: string;
  /** Kept in the Stripe subscription's metadata; "promo:<cohort>:<email>" marks a trial that started. */
  cohort: string;
}

export const PROMO_CODES: Record<string, PromoCode> = {
  // 11:59 pm ET Sun 31 Jan 2027 = 05:00 UTC on 1 Feb (Eastern Standard Time, UTC-5).
  ALEX: { code: "ALEX", trialDays: 30, endsAt: "2027-02-01T05:00:00.000Z", endsLabel: "January 31", cohort: "alex-2027" },
};

/** "  alex " and "Alex" are ALEX. */
export const normCode = (v: unknown): string => String(v ?? "").replace(/\s+/g, "").toUpperCase().slice(0, 40);

export const promoCodeOf = (v: unknown): PromoCode | null => PROMO_CODES[normCode(v)] ?? null;

export const promoOpen = (p: PromoCode, now = Date.now()): boolean => now < Date.parse(p.endsAt);

export const promoCohortOf = (cohort: unknown): PromoCode | null => Object.values(PROMO_CODES).find((p) => p.cohort === cohort) ?? null;

/**
 * When a checkout opened with the code must close (Stripe's expires_at, in seconds): Stripe keeps a page open for a day,
 * so one opened on the last evening would outlive the code. Never past the end, except Stripe's own 30-minute minimum.
 */
export const promoCheckoutExpiry = (p: PromoCode, now = Date.now()): number =>
  Math.floor(Math.max(now + 31 * 60_000, Math.min(now + 23 * 3_600_000, Date.parse(p.endsAt))) / 1000);

/** Where a trial started with the code is marked (a setting: { at, sub, plan }). Written by the Stripe webhook. */
export const promoMarkKey = (p: PromoCode, email: string): string => `promo:${p.cohort}:${email}`;

/** What the code gives, in the words the page shows once it's applied. */
export const promoLine = (p: PromoCode): string => `${p.trialDays} days free on any paid plan. Your card is charged after that, unless you cancel. Choose your plan by ${p.endsLabel}.`;

const LIVE = ["active", "trialing", "past_due"];

export const CODE_UNKNOWN = "We don't know that code. Check the spelling and try again.";
export const CODE_NEW_PLANS = "This code is for new plans.";
export const CODE_USED = "You've already used this code.";
export const codeEnded = (p: PromoCode) => `Code ${p.code} ended on ${p.endsLabel}.`;

export type CodeVerdict = { ok: true; promo: PromoCode } | { ok: false; status: number; message: string };

/**
 * May this code be used now? plan: the account's plan as we keep it (null when signed out or never had one);
 * used: they've had a trial with this code before.
 */
export function judgeCode(v: { code: unknown; now?: number; plan?: { status: string } | null; used?: boolean }): CodeVerdict {
  const p = promoCodeOf(v.code);
  if (!p) return { ok: false, status: 404, message: CODE_UNKNOWN };
  if (!promoOpen(p, v.now)) return { ok: false, status: 410, message: codeEnded(p) };
  if (v.plan && LIVE.includes(v.plan.status)) return { ok: false, status: 409, message: CODE_NEW_PLANS };
  if (v.used) return { ok: false, status: 409, message: CODE_USED };
  return { ok: true, promo: p };
}
