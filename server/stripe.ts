import { createHmac, timingSafeEqual } from "node:crypto";
import { tokenPack, PLANS, planOf, ADDONS, QUARTERLY_ONLY, type PlanKey, type PlanInterval, type AddonKey } from "../shared/tokens.js";

/**
 * Stripe Checkout for Pōstify tokens, over Stripe's REST API (no SDK: three
 * calls don't need one). STRIPE_SECRET_KEY switches it on. Tokens are credited
 * when the buyer lands back on Pōstify (the session is read from Stripe, not
 * trusted from the URL) and again by the webhook if STRIPE_WEBHOOK_SECRET is
 * set, for someone who closes the tab first; the ledger's ref makes the
 * second one a no-op.
 */

const key = () => process.env.STRIPE_SECRET_KEY || "";
export const stripeReady = () => Boolean(key());

async function stripe(method: "GET" | "POST", path: string, form?: Record<string, string>) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${key()}`, ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(body?.error?.message || `Stripe ${res.status}`);
  return body;
}

export interface PaidTokens { sessionId: string; email: string; tokens: number; pack: string }

/** `back`: the path they bought from (the Pōstify panel or an episode); Stripe's back arrow returns there, never /pricing. */
export async function createTokenCheckout(v: { email: string; pack: string; origin: string; back?: string }): Promise<string> {
  const pack = tokenPack(v.pack);
  if (!pack) throw new Error("Which pack?");
  const s = await stripe("POST", "/checkout/sessions", {
    mode: "payment",
    customer_email: v.email,
    client_reference_id: v.email,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(pack.price * 100),
    "line_items[0][price_data][product_data][name]": `Pōstify · ${pack.tokens} credits`,
    "line_items[0][price_data][product_data][description]": "Credits for clips and clean episodes. Bought once, no subscription. Beta pricing.",
    "metadata[kind]": "postify_tokens",
    "metadata[email]": v.email,
    "metadata[pack]": pack.key,
    "metadata[tokens]": String(pack.tokens),
    success_url: `${v.origin}/host/dashboard/postify?paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${v.origin}${v.back || "/host/dashboard/postify"}`,
  });
  return String(s.url);
}

/** A finished, paid token purchase, or null for anything else. */
function paidFrom(s: any): PaidTokens | null {
  if (!s || s.object !== "checkout.session" || s.payment_status !== "paid" || s.metadata?.kind !== "postify_tokens") return null;
  const tokens = Number(s.metadata.tokens);
  const email = String(s.metadata.email || "").trim().toLowerCase();
  if (!email || !(tokens > 0)) return null;
  return { sessionId: String(s.id), email, tokens, pack: String(s.metadata.pack || "") };
}

export async function readPaidSession(sessionId: string): Promise<PaidTokens | null> {
  if (!/^cs_[\w]+$/.test(sessionId)) return null;
  return paidFrom(await stripe("GET", `/checkout/sessions/${sessionId}`));
}

/** Why a webhook wasn't accepted, without giving anything away: which check failed. */
export function webhookProblem(raw: Buffer | undefined, header: string): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET || "";
  if (!secret) return "no STRIPE_WEBHOOK_SECRET on the server";
  if (!secret.startsWith("whsec_")) return "STRIPE_WEBHOOK_SECRET doesn't look like a signing secret (whsec_…)";
  if (secret.trim() !== secret) return "STRIPE_WEBHOOK_SECRET has spaces or a line break around it";
  if (!raw) return "no raw body reached the handler";
  if (!header) return "no Stripe-Signature header";
  const t = Number((header.match(/t=(\d+)/) ?? [])[1]);
  if (!t || Math.abs(Date.now() / 1000 - t) > 600) return "timestamp too old or missing";
  return "signature doesn't match: the secret is for a different endpoint, or the body was changed";
}

/** Check Stripe's signature; the event, or null when it isn't genuinely from Stripe. */
export function verifyWebhook(raw: Buffer | undefined, header: string): any | null {
  const secret = process.env.STRIPE_WEBHOOK_SECRET || "";
  if (!secret || !raw) return null;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]).filter((p) => p.length === 2));
  const t = Number(parts.t);
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > 600) return null;
  const want = createHmac("sha256", secret).update(`${t}.${raw.toString("utf8")}`).digest();
  const ok = sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === want.length && timingSafeEqual(got, want);
  });
  if (!ok) return null;
  return JSON.parse(raw.toString("utf8"));
}

/** A one-off credit purchase in a checkout event, if that's what it is. */
export function paidFromEvent(event: any): PaidTokens | null {
  if (event?.type !== "checkout.session.completed" && event?.type !== "checkout.session.async_payment_succeeded") return null;
  return paidFrom(event.data?.object);
}

// ---------------------------------------------------------------------------
// Plans: a monthly price, and extra credits metered at the end of the month.
// The products, prices and meter are made in Stripe on first use and found
// again by lookup key, so there's nothing to set up by hand in the dashboard.
// ---------------------------------------------------------------------------

const METER_EVENT = "postify_extra_credits";

/** A Stripe form body from a nested object: { a: { b: 1 } } → a[b]=1. */
function flat(o: Record<string, unknown>, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === "object" ? flat(x as Record<string, unknown>, `${key}[${i}]`, out) : (out[`${key}[${i}]`] = String(x))));
    else if (typeof v === "object") flat(v as Record<string, unknown>, key, out);
    else out[key] = String(v);
  }
  return out;
}

let billing: Promise<Record<string, string>> | null = null;

/** The price ids for every plan's monthly and extra-credit prices, made if missing. */
function ensureBilling(): Promise<Record<string, string>> {
  billing ??= (async () => {
    const meters = await stripe("GET", "/billing/meters?limit=100");
    let meter = (meters.data ?? []).find((m: any) => m.event_name === METER_EVENT && m.status === "active");
    meter ??= await stripe("POST", "/billing/meters", flat({
      display_name: "Pōstify extra credits",
      event_name: METER_EVENT,
      default_aggregation: { formula: "sum" },
      customer_mapping: { type: "by_id", event_payload_key: "stripe_customer_id" },
      value_settings: { event_payload_key: "value" },
    }));
    const keys = Object.keys(PLANS).flatMap((k) => [`postify_${k}_monthly`, `postify_${k}_extra`, `postify_${k}_yearly`, `postify_${k}_quarterly`, `postify_${k}_extra_q`]);
    const found = await stripe("GET", `/prices?limit=20&expand[]=data.product&${keys.map((k) => `lookup_keys[]=${k}`).join("&")}`);
    // 17 Nov 2026: the plans read "MilitaryVoices Pro" on the payment page, not "Pōstify Pro". Rename the products made before then, once.
    for (const pr of found.data ?? []) {
      const prod = pr.product;
      if (prod && typeof prod === "object" && /^Pōstify /.test(String(prod.name))) {
        await stripe("POST", `/products/${prod.id}`, flat({ name: String(prod.name).replace(/^Pōstify /, "MilitaryVoices ") })).catch((e: any) => console.error("Product rename failed:", e?.message));
      }
    }
    const ids: Record<string, string> = Object.fromEntries((found.data ?? []).map((p: any) => [p.lookup_key, p.id]));
    for (const plan of Object.values(PLANS)) {
      if (!ids[`postify_${plan.key}_monthly`]) {
        const p = await stripe("POST", "/prices", flat({
          lookup_key: `postify_${plan.key}_monthly`, currency: "usd", unit_amount: plan.cents,
          recurring: { interval: "month" }, product_data: { name: `MilitaryVoices ${plan.name} · ${plan.credits} credits a month` },
        }));
        ids[p.lookup_key] = p.id;
      }
      if (!ids[`postify_${plan.key}_yearly`]) {
        const p = await stripe("POST", "/prices", flat({
          lookup_key: `postify_${plan.key}_yearly`, currency: "usd", unit_amount: plan.yearCents,
          recurring: { interval: "year" }, product_data: { name: `MilitaryVoices ${plan.name} · yearly · ${plan.credits * 12} credits` },
        }));
        ids[p.lookup_key] = p.id;
      }
      // Paid every three months: the plan's price for the quarter, and its extra credits metered over the same quarter
      // (a subscription's prices must share one billing period).
      if ("quarterCents" in plan && plan.quarterCents && !ids[`postify_${plan.key}_quarterly`]) {
        const p = await stripe("POST", "/prices", flat({
          lookup_key: `postify_${plan.key}_quarterly`, currency: "usd", unit_amount: plan.quarterCents,
          recurring: { interval: "month", interval_count: 3 }, product_data: { name: `MilitaryVoices ${plan.name} · every 3 months · ${plan.credits * 3} credits` },
        }));
        ids[p.lookup_key] = p.id;
      }
      if ("quarterCents" in plan && plan.quarterCents && !ids[`postify_${plan.key}_extra_q`]) {
        const p = await stripe("POST", "/prices", flat({
          lookup_key: `postify_${plan.key}_extra_q`, currency: "usd", unit_amount: plan.overageCents,
          recurring: { interval: "month", interval_count: 3, usage_type: "metered", meter: meter.id }, product_data: { name: `MilitaryVoices ${plan.name} · extra credits (quarter)` },
        }));
        ids[p.lookup_key] = p.id;
      }
      if (!ids[`postify_${plan.key}_extra`]) {
        const p = await stripe("POST", "/prices", flat({
          lookup_key: `postify_${plan.key}_extra`, currency: "usd", unit_amount: plan.overageCents,
          recurring: { interval: "month", usage_type: "metered", meter: meter.id }, product_data: { name: `MilitaryVoices ${plan.name} · extra credits` },
        }));
        ids[p.lookup_key] = p.id;
      }
    }
    return ids;
  })().catch((err) => { billing = null; throw err; });
  return billing;
}

/**
 * Pro hosting and post-production as one line, for the people we sell them to together: the payment page then reads
 * "Subscribe to MilitaryVoices Pro hosting + post-production, every 3 months" with the whole amount, not "and 1 more".
 */
/** Founding Members' activation: a one-time price, made once and found again by lookup key (the amount is in the key). */
async function activationPrice(cents: number): Promise<string> {
  const key = `mv_founding_activation_${cents}`;
  const found = await stripe("GET", `/prices?limit=1&lookup_keys[]=${key}`);
  if (found.data?.[0]?.id) return String(found.data[0].id);
  const p = await stripe("POST", "/prices", flat({ lookup_key: key, currency: "usd", unit_amount: cents, product_data: { name: "Founding Members activation (one-time)" } }));
  return String(p.id);
}

async function packagePrice(): Promise<string> {
  const plan = planOf("pro")!;
  const cents = ("quarterCents" in plan ? plan.quarterCents : 0) + ADDONS.production.quarterCents;
  const key = `mv_package_pro_production_quarterly_${cents}`;
  const found = await stripe("GET", `/prices?limit=1&lookup_keys[]=${key}`);
  if (found.data?.[0]?.id) return String(found.data[0].id);
  const p = await stripe("POST", "/prices", flat({
    lookup_key: key, currency: "usd", unit_amount: cents, recurring: { interval: "month", interval_count: 3 },
    product_data: { name: "MilitaryVoices Pro hosting + post-production" },
  }));
  return String(p.id);
}

/**
 * The plan's extra credits are a metered line of $0 until they're used. On the payment page it showed as "and 1 more",
 * so it is added to the subscription right after, instead. Safe to call again.
 */
export async function ensureExtraItem(subscriptionId: string, planKey: PlanKey, interval: PlanInterval): Promise<void> {
  if (interval === "year") return;
  const ids = await ensureBilling();
  const price = ids[`postify_${planKey}_${interval === "quarter" ? "extra_q" : "extra"}`];
  if (!price) return;
  const sub = await stripe("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  if ((sub.items?.data ?? []).some((i: any) => i.price?.id === price)) return;
  await stripe("POST", "/subscription_items", flat({ subscription: subscriptionId, price }));
}

/**
 * Has this person ever had a MilitaryVoices plan in Stripe (any status, any customer with their email)? The account is
 * shared with other businesses, so only our own plans count (metadata kind "postify_plan"). With cohort, only a plan
 * started under that offer or code counts (a code is one use per account).
 */
export async function hadPlanSubscription(email: string, customerId?: string, cohort?: string): Promise<boolean> {
  const ids = new Set<string>(customerId ? [customerId] : []);
  const found = await stripe("GET", `/customers?limit=10&email=${encodeURIComponent(email)}`);
  for (const c of found.data ?? []) ids.add(String(c.id));
  for (const id of Array.from(ids)) {
    const subs = await stripe("GET", `/subscriptions?limit=100&status=all&customer=${encodeURIComponent(id)}`);
    if ((subs.data ?? []).some((s: any) => s?.metadata?.kind === "postify_plan" && (!cohort || s?.metadata?.cohort === cohort))) return true;
  }
  return false;
}

export async function createPlanCheckout(v: { email: string; plan: PlanKey; interval?: PlanInterval; origin: string; customerId?: string; addons?: AddonKey[]; trialDays?: number; cohort?: string; expiresAt?: number; cancelPath?: string; activationCents?: number }): Promise<string> {
  const plan = planOf(v.plan);
  if (!plan) throw new Error("Which plan?");
  // Pro is paid every three months and no other way.
  const interval: PlanInterval = QUARTERLY_ONLY.includes(plan.key) ? "quarter" : v.interval === "year" ? "year" : "month";
  const ids = await ensureBilling();
  // Add-ons in the same payment (9 Oct): monthly only, on the plan's own subscription. Production is its own subscription, made after.
  // Production (paid every 3 months like Pro) rides on the same checkout page, as its own line, so both prices are in front of them;
  // monthly add-ons ride only on a monthly plan.
  const addons = (v.addons ?? []).filter((a) => a in ADDONS && (interval === "month" ? !("quarterly" in ADDONS[a]) : interval === "quarter" ? "quarterly" in ADDONS[a] : false));
  const addonItems = await Promise.all(addons.map(async (a) => ({ price: await addonPrice(a), quantity: 1 })));
  const asPackage = interval === "quarter" && plan.key === "pro" && addons.includes("production" as AddonKey);
  const meta = { kind: "postify_plan", email: v.email, plan: plan.key, interval, ...(addons.length ? { addons: addons.join(",") } : {}), ...(v.cohort ? { cohort: v.cohort } : {}) };
  // A free trial (Founding Members): Stripe's own trial, and the card is always taken at checkout.
  const trial = v.trialDays && v.trialDays > 0 ? { trial_period_days: v.trialDays } : {};
  // Founding Members' $5 activation (24 Nov): a one-time line on the same page, paid today on the trial's first invoice.
  const activation = v.activationCents && v.activationCents > 0 ? [{ price: await activationPrice(v.activationCents), quantity: 1 }] : [];
  const s = await stripe("POST", "/checkout/sessions", flat({
    mode: "subscription",
    ...(v.trialDays ? { payment_method_collection: "always" } : {}),
    ...(v.customerId ? { customer: v.customerId } : { customer_email: v.email }),
    client_reference_id: v.email,
    line_items: interval === "year"
      ? [{ price: ids[`postify_${plan.key}_yearly`], quantity: 1 }]
      : interval === "quarter"
        ? (asPackage ? [{ price: await packagePrice(), quantity: 1 }, ...activation] : [{ price: ids[`postify_${plan.key}_quarterly`], quantity: 1 }, ...addonItems, ...activation])
        : [{ price: ids[`postify_${plan.key}_monthly`], quantity: 1 }, ...addonItems, ...activation],
    metadata: meta,
    subscription_data: { metadata: meta, ...trial },
    ...(v.expiresAt ? { expires_at: String(v.expiresAt) } : {}),
    success_url: `${v.origin}/host/dashboard/postify?subscribed={CHECKOUT_SESSION_ID}`,
    cancel_url: `${v.origin}${v.cancelPath ?? "/pricing"}`,
  }));
  return String(s.url);
}

export interface PlanState { email: string; plan: PlanKey; interval: PlanInterval; status: string; customerId: string; subscriptionId: string; periodStart: string; periodEnd: string; latestInvoice: string }

/** A subscription as we keep it, from Stripe's own record. */
export async function readSubscription(subscriptionId: string): Promise<PlanState | null> {
  const sub = await stripe("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  return planStateFrom(sub);
}

/**
 * A trial as Stripe has it right now, for the email that says when the card is charged: whether it's still going to be
 * (not cancelled), when, how much and how often. cents is 0 when Stripe's lines don't say (the caller uses the plan's price).
 */
export async function readTrial(subscriptionId: string): Promise<{ status: string; cancelled: boolean; cohort: string; endsAt: string; cents: number; interval: PlanInterval | "" }> {
  const sub = await stripe("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  // The plan's own lines: extra credits are metered, and $0 until they're used.
  const lines = (sub.items?.data ?? []).filter((i: any) => i.price?.recurring?.usage_type !== "metered" && Number.isFinite(i.price?.unit_amount));
  const every = lines[0]?.price?.recurring;
  const end = Number(sub.trial_end ?? sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end);
  return {
    status: String(sub.status), cancelled: Boolean(sub.cancel_at_period_end || sub.cancel_at), cohort: String(sub.metadata?.cohort ?? ""),
    endsAt: end ? new Date(end * 1000).toISOString() : "",
    cents: lines.reduce((n: number, i: any) => n + i.price.unit_amount * (i.quantity ?? 1), 0),
    interval: !every ? "" : every.interval === "year" ? "year" : every.interval_count === 3 ? "quarter" : "month",
  };
}

export function planStateFrom(sub: any): PlanState | null {
  if (!sub || sub.object !== "subscription" || sub.metadata?.kind !== "postify_plan") return null;
  const plan = planOf(String(sub.metadata.plan));
  const email = String(sub.metadata.email || "").trim().toLowerCase();
  if (!plan || !email) return null;
  const iso = (t: unknown) => (Number(t) ? new Date(Number(t) * 1000).toISOString() : "");
  const item = sub.items?.data?.[0];
  return {
    email, plan: plan.key, interval: sub.metadata?.interval === "year" ? "year" : sub.metadata?.interval === "quarter" ? "quarter" : "month", status: String(sub.status),
    customerId: String(sub.customer), subscriptionId: String(sub.id),
    periodStart: iso(sub.current_period_start ?? item?.current_period_start),
    periodEnd: iso(sub.current_period_end ?? item?.current_period_end),
    latestInvoice: typeof sub.latest_invoice === "string" ? sub.latest_invoice : sub.latest_invoice?.id ?? "",
  };
}

/** Back from a plan checkout: the subscription it made, read from Stripe. */
export async function readPlanSession(sessionId: string): Promise<PlanState | null> {
  if (!/^cs_[\w]+$/.test(sessionId)) return null;
  const s = await stripe("GET", `/checkout/sessions/${sessionId}`);
  if (s?.metadata?.kind !== "postify_plan" || !s.subscription) return null;
  return readSubscription(String(s.subscription));
}

// ---------------------------------------------------------------------------
// Add-ons (Discovery Pro): a monthly subscription of their own.
// ---------------------------------------------------------------------------

async function addonPrice(addon: AddonKey): Promise<string> {
  const a = ADDONS[addon];
  const quarterly = "quarterly" in a && a.quarterly && "quarterCents" in a;
  // The amount is in the key, so a repriced add-on gets a new price and older subscribers keep theirs.
  const key = `mv_addon_${a.key}_${quarterly ? "quarterly" : "monthly"}${quarterly ? "" : `_${a.cents}`}`;
  const found = await stripe("GET", `/prices?limit=1&lookup_keys[]=${key}`);
  if (found.data?.[0]?.id) return String(found.data[0].id);
  const p = await stripe("POST", "/prices", flat({
    lookup_key: key, currency: "usd", unit_amount: quarterly ? (a as { quarterCents: number }).quarterCents : a.cents,
    recurring: quarterly ? { interval: "month", interval_count: 3 } : { interval: "month" }, product_data: { name: `MilitaryVoices ${a.name}${quarterly ? " (every 3 months)" : ""}` },
  }));
  return String(p.id);
}

/**
 * Production, as a subscription of its own, made right after Pro's checkout with the card they just used (they ticked it on
 * the page, so they've asked for it). Separate from Pro so it can stop while Pro carries on.
 */
export async function createProductionSubscription(v: { email: string; customerId: string; planSubscriptionId: string }): Promise<AddonState | null> {
  const planSub = await stripe("GET", `/subscriptions/${encodeURIComponent(v.planSubscriptionId)}`);
  let pm: string | undefined = typeof planSub.default_payment_method === "string" ? planSub.default_payment_method : planSub.default_payment_method?.id;
  // Checkout may keep the card on the customer rather than on the subscription.
  if (!pm) {
    const cust = await stripe("GET", `/customers/${encodeURIComponent(v.customerId)}`);
    pm = typeof cust?.invoice_settings?.default_payment_method === "string" ? cust.invoice_settings.default_payment_method : cust?.invoice_settings?.default_payment_method?.id;
  }
  if (!pm) {
    const list = await stripe("GET", `/customers/${encodeURIComponent(v.customerId)}/payment_methods?type=card&limit=1`);
    pm = list?.data?.[0]?.id;
  }
  if (!pm) throw new Error("No card on that customer to use.");
  const meta = { kind: "mv_addon", email: v.email, addon: "production" };
  const sub = await stripe("POST", "/subscriptions", flat({
    customer: v.customerId, default_payment_method: pm, items: [{ price: await addonPrice("production" as AddonKey), quantity: 1 }],
    payment_behavior: "error_if_incomplete", metadata: meta,
  }));
  return addonStateFrom(sub);
}

/** What a checkout session was asked for beyond the plan (read from our own metadata on it). */
export async function readSessionMeta(sessionId: string): Promise<Record<string, string>> {
  if (!/^cs_[\w]+$/.test(sessionId)) return {};
  const s = await stripe("GET", `/checkout/sessions/${sessionId}`);
  return (s?.metadata ?? {}) as Record<string, string>;
}

export async function createAddonCheckout(v: { email: string; addon: AddonKey; origin: string; customerId?: string }): Promise<string> {
  const meta = { kind: "mv_addon", email: v.email, addon: v.addon };
  const s = await stripe("POST", "/checkout/sessions", flat({
    mode: "subscription",
    ...(v.customerId ? { customer: v.customerId } : { customer_email: v.email }),
    client_reference_id: v.email,
    line_items: [{ price: await addonPrice(v.addon), quantity: 1 }],
    metadata: meta,
    subscription_data: { metadata: meta },
    // Production is bought from Plan & billing (Pro hosts only), and comes back there to switch on; Discovery Pro from Discovery.
    success_url: v.addon === "production" ? `${v.origin}/host/dashboard/billing?production={CHECKOUT_SESSION_ID}` : `${v.origin}/discover?addon={CHECKOUT_SESSION_ID}`,
    cancel_url: v.addon === "production" ? `${v.origin}/host/dashboard/billing` : `${v.origin}/pricing#discovery`,
  }));
  return String(s.url);
}

/**
 * Production bought on its own ends when Pro ends (Andrew, 19 Dec): at the end of the period they've paid for, never at once
 * and never refunded. `end: true` sets cancel_at_period_end and marks the subscription, so `end: false` (Pro back on) undoes
 * only a stop we made, never one the host chose. Only a standalone Production subscription (kind mv_addon) is ever touched.
 */
export async function setProductionEndsWithPro(subscriptionId: string, end: boolean): Promise<{ did: "set" | "undone" | "none"; periodEnd: string }> {
  if (!/^sub_[\w]+$/.test(subscriptionId)) return { did: "none", periodEnd: "" };
  const sub = await stripe("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  const endTs = Number(sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end);
  const periodEnd = endTs ? new Date(endTs * 1000).toISOString() : "";
  if (sub?.object !== "subscription" || sub.metadata?.kind !== "mv_addon" || sub.metadata?.addon !== "production") return { did: "none", periodEnd };
  if (!["active", "trialing", "past_due"].includes(String(sub.status))) return { did: "none", periodEnd };
  if (end) {
    if (sub.cancel_at_period_end) return { did: "none", periodEnd };
    await stripe("POST", `/subscriptions/${encodeURIComponent(subscriptionId)}`, { cancel_at_period_end: "true", "metadata[ended_with_pro]": "1" });
    return { did: "set", periodEnd };
  }
  if (!sub.cancel_at_period_end || sub.metadata?.ended_with_pro !== "1") return { did: "none", periodEnd };
  await stripe("POST", `/subscriptions/${encodeURIComponent(subscriptionId)}`, { cancel_at_period_end: "false", "metadata[ended_with_pro]": "" });
  return { did: "undone", periodEnd };
}

export interface AddonState { email: string; addon: AddonKey; status: string; customerId: string; subscriptionId: string; periodEnd: string }

export function addonStateFrom(sub: any): AddonState | null {
  if (!sub || sub.object !== "subscription" || sub.metadata?.kind !== "mv_addon") return null;
  const addon = String(sub.metadata.addon) as AddonKey;
  const email = String(sub.metadata.email || "").trim().toLowerCase();
  if (!(addon in ADDONS) || !email) return null;
  const end = Number(sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end);
  return { email, addon, status: String(sub.status), customerId: String(sub.customer), subscriptionId: String(sub.id), periodEnd: end ? new Date(end * 1000).toISOString() : "" };
}

/** Add-ons bought with a plan, in the same subscription: one state each, following the plan's status. */
export function bundledAddonStatesFrom(sub: any): AddonState[] {
  if (!sub || sub.object !== "subscription" || sub.metadata?.kind !== "postify_plan" || !sub.metadata?.addons) return [];
  const email = String(sub.metadata.email || "").trim().toLowerCase();
  const end = Number(sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end);
  return String(sub.metadata.addons).split(",").filter((a) => a in ADDONS).map((a) => ({
    email, addon: a as AddonKey, status: String(sub.status), customerId: String(sub.customer), subscriptionId: String(sub.id), periodEnd: end ? new Date(end * 1000).toISOString() : "",
  }));
}

/** Back from a plan checkout: any add-ons bought with it. */
export async function readPlanSessionAddons(sessionId: string): Promise<AddonState[]> {
  if (!/^cs_[\w]+$/.test(sessionId)) return [];
  const s = await stripe("GET", `/checkout/sessions/${sessionId}`);
  if (s?.metadata?.kind !== "postify_plan" || !s.subscription || !s.metadata?.addons) return [];
  return bundledAddonStatesFrom(await stripe("GET", `/subscriptions/${encodeURIComponent(String(s.subscription))}`));
}

/** Back from an add-on checkout: the subscription it made, read from Stripe. */
export async function readAddonSession(sessionId: string): Promise<AddonState | null> {
  if (!/^cs_[\w]+$/.test(sessionId)) return null;
  const s = await stripe("GET", `/checkout/sessions/${sessionId}`);
  if (s?.metadata?.kind !== "mv_addon" || !s.subscription) return null;
  return addonStateFrom(await stripe("GET", `/subscriptions/${encodeURIComponent(String(s.subscription))}`));
}

/** Extra credits used: Stripe adds them to the next bill at the plan's extra-credit price. */
export async function reportExtraCredits(v: { customerId: string; credits: number; identifier: string }): Promise<void> {
  await stripe("POST", "/billing/meter_events", flat({
    event_name: METER_EVENT,
    identifier: v.identifier.slice(0, 100),
    payload: { stripe_customer_id: v.customerId, value: v.credits },
  }));
}

let portalConfig: Promise<string> | null = null;

/**
 * Pōstify's own portal settings. The account's default portal belongs to
 * other businesses too and offers their plans (a $2,500 "Marketing Services"
 * switch); this one only does card, invoices and cancelling at the end of
 * the month. Made once, found again by its metadata.
 */
function ensurePortalConfig(): Promise<string> {
  portalConfig ??= (async () => {
    const list = await stripe("GET", "/billing_portal/configurations?limit=100&active=true");
    const found = (list.data ?? []).find((c: any) => c.metadata?.app === "postify");
    if (found) return String(found.id);
    const c = await stripe("POST", "/billing_portal/configurations", flat({
      business_profile: { headline: "Pōstify by MilitaryVoices.io" },
      features: {
        invoice_history: { enabled: true },
        payment_method_update: { enabled: true },
        customer_update: { enabled: true, allowed_updates: ["email", "address"] },
        subscription_cancel: { enabled: true, mode: "at_period_end" },
        subscription_update: { enabled: false },
      },
      metadata: { app: "postify" },
    }));
    return String(c.id);
  })().catch((err) => { portalConfig = null; throw err; });
  return portalConfig;
}

/** Stripe's own page for their Pōstify plan: card, invoices, cancel. */
export async function billingPortal(customerId: string, returnUrl: string): Promise<string> {
  const configuration = await ensurePortalConfig();
  const s = await stripe("POST", "/billing_portal/sessions", flat({ customer: customerId, return_url: returnUrl, configuration }));
  return String(s.url);
}
