/**
 * Choosing a plan on Pricing while signed out: sign in, then straight back to Pricing with the same plan, monthly or
 * yearly, and add-on (PM, 23 Dec 2026: people signed in and never got back). The code is kept on its own
 * (savedPromoCode). The sign-in card's ?return=/pricing is what brings them back, so signing in for anything else in the
 * same tab goes where it always did. This tab only (sessionStorage), and only for 30 minutes.
 */
import { PLANS, type PlanKey } from "@shared/tokens";

const MARK = "mv:pricing-return";
const FRESH = 30 * 60_000;
export const PRICING_SIGN_IN = "/host/dashboard?return=/pricing";

export type PricingChoice = { plan: PlanKey; interval: "month" | "year" | "quarter"; addons: string[] };
type Mark = PricingChoice & { at: number; signedIn?: boolean };

function read(): Mark | null {
  try {
    const m = JSON.parse(window.sessionStorage.getItem(MARK) || "null") as Mark | null;
    if (!m || !(m.plan in PLANS) || !Array.isArray(m.addons) || !(Date.now() - m.at < FRESH)) return null;
    return m;
  } catch { return null; }
}
const write = (m: Mark) => { try { window.sessionStorage.setItem(MARK, JSON.stringify(m)); } catch { /* storage blocked: Pricing opens without the choice */ } };

/** Signed out, a plan pressed: keep the choice and go to sign in. */
export function signInThenPricing(c: PricingChoice): void {
  write({ ...c, at: Date.now() });
  window.location.href = PRICING_SIGN_IN;
}

/** On the sign-in card: the plan they chose, when they came from Pricing. */
export function pricingChoiceWaiting(): PricingChoice | null {
  if (typeof window === "undefined" || new URLSearchParams(window.location.search).get("return") !== "/pricing") return null;
  return read();
}

/** Signed in: back to Pricing. False when they didn't come from there. */
export function backToPricing(): boolean {
  if (new URLSearchParams(window.location.search).get("return") !== "/pricing") return false;
  const m = read();
  if (m) write({ ...m, signedIn: true });
  // replace: Back from Pricing doesn't land on a sign-in card they're done with.
  window.location.replace("/pricing");
  return true;
}

/** On Pricing: the choice to put back, only once they've signed in. Read without side effects; clear it once used. */
export function returnedChoice(): PricingChoice | null {
  if (typeof window === "undefined") return null;
  const m = read();
  return m?.signedIn ? m : null;
}
export const clearPricingReturn = () => { try { window.sessionStorage.removeItem(MARK); } catch { /* nothing to clear */ } };
