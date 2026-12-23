import { apiRequest } from "@/lib/queryClient";
import { signInThenPricing } from "@/lib/pricingReturn";
import type { PlanKey } from "@shared/tokens";

/**
 * Off to Stripe Checkout for a token pack. Not signed in: Pōstify first (it
 * signs them in, and the same buttons are there).
 */
export async function startTokenCheckout(pack: string): Promise<void> {
  try {
    const { url } = await (await apiRequest("POST", "/api/host/tokens/checkout", { pack })).json();
    window.location.href = url;
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      window.location.href = "/host/dashboard/postify";
      return;
    }
    throw e;
  }
}

// A code typed in "Have a code?" (shared/promoCodes.ts), kept in this browser so it still applies after signing in.
const CODE_KEY = "mv-promo-code";
/** Fired when checkout refuses the code, with the server's sentence, so the field stops saying "applied". */
export const CODE_REFUSED = "mv-promo-refused";
// Kept here too: a browser that blocks storage must not show "applied" and then check out without the code.
let codeHere = "";

/** The code this browser applied. The server decides whether it can still be used, so a stale one is never dropped quietly. */
export function savedPromoCode(): string {
  if (codeHere) return codeHere;
  try { return localStorage.getItem(CODE_KEY) ?? ""; } catch { return ""; }
}

export function savePromoCode(code: string): void {
  codeHere = code;
  try { if (code) localStorage.setItem(CODE_KEY, code); else localStorage.removeItem(CODE_KEY); } catch { /* storage blocked */ }
}

/**
 * Off to Stripe Checkout for a plan. A saved code goes along; one the server can't use is forgotten. Not signed in on
 * Pricing: sign in, then back there with the same choice (pricingReturn.ts).
 */
export async function startPlanCheckout(plan: PlanKey, interval: "month" | "year" | "quarter" = "month", addons: string[] = []): Promise<void> {
  const code = savedPromoCode();
  try {
    const { url } = await (await apiRequest("POST", "/api/host/plan/checkout", { plan, interval, addons, ...(code ? { code } : {}) })).json();
    window.location.href = url;
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      if (window.location.pathname === "/pricing") return signInThenPricing({ plan, interval, addons });
      window.location.href = "/host/dashboard/postify";
      return;
    }
    if (code && (e as { body?: { code?: unknown } }).body?.code === false) {
      savePromoCode("");
      window.dispatchEvent(new CustomEvent(CODE_REFUSED, { detail: (e as Error).message }));
    }
    throw e;
  }
}

/** Off to Stripe Checkout for an add-on (Discovery Pro). Not signed in: Discovery signs them in first. */
export async function startAddonCheckout(addon: string): Promise<void> {
  try {
    const { url } = await (await apiRequest("POST", "/api/host/addon/checkout", { addon })).json();
    window.location.href = url;
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      window.location.href = "/discover";
      return;
    }
    throw e;
  }
}

/** Stripe's billing page for their plan: card, change plan, invoices, cancel. */
export async function openBillingPortal(): Promise<void> {
  const { url } = await (await apiRequest("POST", "/api/host/plan/portal")).json();
  window.location.href = url;
}
