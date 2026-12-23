// Code ALEX: 30 days free on a new paid plan until 11:59 pm ET Sun 31 Jan 2027 (Andrew via PM, 23 Dec 2026).
// Run: npx tsx --test script/promoCode.test.ts
// Stripe is never called: fetch is replaced and answers like Stripe would. The one-use part runs only against a
// throwaway local database named mv_meter_test, given in MV_METER_DB (every database URL is pointed at it, and the
// name is checked before anything is written).
import { test } from "node:test";
import assert from "node:assert/strict";

const DB = process.env.MV_METER_DB || "";
const URL = DB || "postgres://nobody@127.0.0.1:1/none";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = URL;

const BEFORE = Date.parse("2027-01-31T23:00:00-05:00"); // 11 pm ET on the last day
const LAST_MINUTE = Date.parse("2027-01-31T23:59:30-05:00");
const AFTER = Date.parse("2027-02-01T00:00:00-05:00"); // midnight ET: over

test("a valid code before the end date gives 30 days free", async () => {
  const { judgeCode } = await import("../shared/promoCodes.js");
  for (const now of [Date.parse("2026-12-23T12:00:00Z"), BEFORE, LAST_MINUTE]) {
    const v = judgeCode({ code: "ALEX", now, plan: null });
    assert.ok(v.ok, `open at ${new Date(now).toISOString()}`);
    if (v.ok) {
      assert.equal(v.promo.trialDays, 30);
      assert.equal(v.promo.cohort, "alex-2027");
    }
  }
});

test("after the end date the code is refused", async () => {
  const { judgeCode } = await import("../shared/promoCodes.js");
  const v = judgeCode({ code: "ALEX", now: AFTER, plan: null });
  assert.deepEqual(v, { ok: false, status: 410, message: "Code ALEX ended on January 31." });
});

test("someone already paying, or on a trial, is refused: new plans only", async () => {
  const { judgeCode } = await import("../shared/promoCodes.js");
  for (const status of ["active", "trialing", "past_due"]) {
    assert.deepEqual(judgeCode({ code: "ALEX", now: BEFORE, plan: { status } }), { ok: false, status: 409, message: "This code is for new plans." }, status);
  }
  assert.ok(judgeCode({ code: "ALEX", now: BEFORE, plan: { status: "canceled" } }).ok, "a plan that ended doesn't block a new one");
  assert.deepEqual(judgeCode({ code: "ALEX", now: BEFORE, plan: null, used: true }), { ok: false, status: 409, message: "You've already used this code." });
});

test("any capitalization and stray spaces work; other words don't", async () => {
  const { judgeCode } = await import("../shared/promoCodes.js");
  for (const code of ["alex", "Alex", "aLeX", " ALEX ", "al ex"]) assert.ok(judgeCode({ code, now: BEFORE }).ok, JSON.stringify(code));
  for (const code of ["", "ALEXX", "ALE", "FOUNDING", null, undefined]) {
    const v = judgeCode({ code, now: BEFORE });
    assert.equal(v.ok, false, JSON.stringify(code));
    if (!v.ok) assert.equal(v.status, 404);
  }
});

test("a checkout opened with the code closes with the code, never sooner than Stripe allows", async () => {
  const { PROMO_CODES, promoCheckoutExpiry } = await import("../shared/promoCodes.js");
  const p = PROMO_CODES.ALEX;
  const min = (iso: string) => (promoCheckoutExpiry(p, Date.parse(iso)) - Date.parse(iso) / 1000) / 60;
  assert.equal(min("2026-12-23T12:00:00Z"), 23 * 60, "a normal day: under Stripe's 24-hour maximum");
  assert.equal(min("2027-01-31T20:00:00-05:00"), 4 * 60, "8 pm on the last day: closes at midnight");
  assert.equal(min("2027-01-31T23:58:00-05:00"), 31, "the last minutes: Stripe's 30-minute minimum, and a minute over");
});

test("the checkout asks Stripe for a 30-day trial, card taken, the code's cohort in the metadata, no activation fee", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_not_real";
  const sent: { path: string; form: URLSearchParams }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const path = String(url).replace("https://api.stripe.com/v1", "");
    if (!String(url).startsWith("https://api.stripe.com/")) throw new Error(`unexpected fetch ${url}`);
    sent.push({ path, form: new URLSearchParams(String(init?.body ?? "")) });
    const looked = path.startsWith("/prices?") ? new URLSearchParams(path.split("?")[1]).getAll("lookup_keys[]") : [];
    const body = path.startsWith("/checkout/sessions")
      ? { id: "cs_test", url: "https://checkout.stripe.test/cs_test" }
      : { id: "x_test", data: looked.map((k) => ({ id: `price_${k}`, lookup_key: k, product: { id: "prod_test", name: "MilitaryVoices plan" } })) };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const { createPlanCheckout } = await import("../server/stripe.js");
    const { judgeCode } = await import("../shared/promoCodes.js");
    const v = judgeCode({ code: "alex", now: BEFORE });
    assert.ok(v.ok);
    if (!v.ok) return;
    for (const [plan, interval] of [["creator", "month"], ["creator", "year"], ["pro", "quarter"]] as const) {
      sent.length = 0;
      const url = await createPlanCheckout({ email: "new.host@example.com", plan, interval, origin: "https://www.example.test", trialDays: v.promo.trialDays, cohort: v.promo.cohort, expiresAt: 1_801_000_000 });
      assert.equal(url, "https://checkout.stripe.test/cs_test");
      const form = sent.find((s) => s.path === "/checkout/sessions")!.form;
      assert.equal(form.get("subscription_data[trial_period_days]"), "30", `${plan} ${interval}`);
      assert.equal(form.get("payment_method_collection"), "always", "card taken at checkout");
      assert.equal(form.get("subscription_data[metadata][cohort]"), "alex-2027");
      assert.equal(form.get("expires_at"), "1801000000");
      assert.equal(form.get("metadata[interval]"), interval, "the plan's normal interval");
      const prices = [...form.entries()].filter(([k]) => /^line_items\[\d+\]\[price\]$/.test(k)).map(([, v]) => v);
      assert.deepEqual(prices, [`price_postify_${plan}_${interval === "month" ? "monthly" : interval === "year" ? "yearly" : "quarterly"}`], "the plan alone: no activation fee, no add-on");
    }
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.STRIPE_SECRET_KEY;
  }
});

test("one use per account: a trial that started with the code blocks a second", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js");
  const { sql } = await import("drizzle-orm");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const { codeForCheckout, noteFoundingTrial } = await import("../server/promo.js");
  const email = "trial.host@example.com";
  await storage.setSetting(`promo:alex-2027:${email}`, "");
  // Without Stripe, the Stripe half of the check counts as "no earlier trial" (it fails, and is caught).
  const first = await codeForCheckout(email, "Alex", null);
  if (Date.now() < Date.parse("2027-02-01T05:00:00Z")) assert.ok(first.ok, "first time: allowed");
  await noteFoundingTrial({ object: "subscription", id: "sub_test", status: "trialing", metadata: { kind: "postify_plan", email, plan: "creator", cohort: "alex-2027" } });
  const mark = JSON.parse(String(await storage.getSetting(`promo:alex-2027:${email}`)));
  assert.equal(mark.sub, "sub_test");
  const again = await codeForCheckout(email, "ALEX", { status: "canceled" });
  if (Date.now() < Date.parse("2027-02-01T05:00:00Z")) assert.deepEqual(again, { ok: false, status: 409, message: "You've already used this code." });
  // A Founding trial isn't marked as a code.
  await noteFoundingTrial({ object: "subscription", id: "sub_f", status: "trialing", metadata: { kind: "postify_plan", email: "other.host@example.com", plan: "creator", cohort: "founding-2026" } });
  assert.ok(!(await storage.getSetting("promo:alex-2027:other.host@example.com")));
  await storage.setSetting(`promo:alex-2027:${email}`, "");
});
