// A plan whose last payment failed (PM for Andrew, 25 Dec 2026). Stripe keeps the plan and tries the card again, and so do
// we: Plan & billing has to say so and offer Manage billing, or they can't reach their card. Credits don't come from here.
import { storage } from "./storage.js";
import { slackNote } from "./slack.js";
import { ADDONS, planOf, type AddonKey } from "../shared/tokens.js";

/** Their plan for the page while the payment is past due (the shape /api/host/features sends), or null. No extras, no next credits. */
export async function pastDuePlan(email: string) {
  const sub = await storage.getSubscription(email);
  const plan = sub?.status === "past_due" && !sub.subscriptionId.startsWith("comp:") ? planOf(sub.plan) : undefined;
  if (!sub || !plan) return null;
  return {
    key: plan.key, name: plan.name, comp: false, extras: false, interval: sub.interval, credits: plan.credits,
    overageCents: plan.overageCents, capCents: 0, extraCents: 0, periodEnd: sub.periodEnd, status: sub.status, nextCreditsAt: null,
  };
}

/** From the Stripe webhook (customer.subscription.updated): a payment failed. One Slack note for each unpaid bill, however often Stripe tries. Never throws. */
export async function notePaymentFailed(sub: any): Promise<void> {
  try {
    if (sub?.object !== "subscription" || sub.status !== "past_due" || !/^mv_addon$|^postify_plan$/.test(String(sub.metadata?.kind))) return;
    const bill = String(typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice?.id ?? "") || "unknown";
    const key = `payment-failed:${sub.id}`;
    if ((await storage.getSetting(key)) === bill) return;
    await storage.setSetting(key, bill);
    const what = planOf(String(sub.metadata.plan))?.name ?? ADDONS[sub.metadata.addon as AddonKey]?.name ?? "a plan";
    await slackNote(`Payment failed: ${sub.metadata.email || "a customer"}, ${what}. They keep it while Stripe tries the card again. They haven't been emailed by us.`);
  } catch (err) {
    console.error("[billing] couldn't note a failed payment:", (err as Error).message);
  }
}
