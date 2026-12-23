// The reminder before a code's free days end (ALEX; PM, 23 Dec 2026), and that Founding's never goes to the same person.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test script/promoReminder.test.ts
// Stripe and the email service are never called: fetch is replaced. The sending part runs only against a throwaway
// local database named mv_meter_test (every database URL is pointed at it, and the name is checked before a write).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PROMO_CODES } from "../shared/promoCodes.js";

const DB = process.env.MV_METER_DB || "";
const NONE = DB || "postgres://nobody@127.0.0.1:1/none";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = NONE;
process.env.RESEND_API_KEY = "re_not_real";
process.env.STRIPE_SECRET_KEY = "sk_test_not_real";
process.env.CREDIT_EXEMPT = "team.tester@example.com";

const DAY = 86_400_000;
const alex = PROMO_CODES.ALEX;

test("the words: plan, date, price by how often it's paid, and never Founding", async () => {
  const { promoReminderEmail } = await import("../server/foundingReminder.js");
  const endsAt = "2027-02-05T02:00:00.000Z"; // 9 pm on February 4 in New York
  const scale = promoReminderEmail({ promo: alex, first: "Sam", plan: "creator", interval: "month", endsAt });
  assert.equal(scale.subject, "Your 30 free days end on February 4");
  assert.equal(scale.preview, "Here is what happens next.");
  assert.equal(scale.text, [
    "Hi Sam,", "",
    "Your 30 free days of Scale end on February 4. After that, we charge your card $19.95 a month.", "",
    "Want to stay? You don't need to do anything.", "",
    "Want to stop? Open militaryvoices.io/host/dashboard/billing and press Manage billing. Cancel before February 4 and you pay nothing.", "",
    "Questions? Just reply.", "",
    "Alex", "MilitaryVoices.io team", "",
    "OHIOWA Management Group, 3050 Grand Avenue, Abilene, TX 79605",
  ].join("\n"));
  assert.match(scale.html, /href="https:\/\/www\.militaryvoices\.io\/host\/dashboard\/billing"/);
  assert.match(promoReminderEmail({ promo: alex, first: "", plan: "creator", interval: "year", endsAt }).text, /^Hi there,[\s\S]*Scale end on[\s\S]*\$199 a year\./);
  const pro = promoReminderEmail({ promo: alex, first: "", plan: "pro", interval: "quarter", endsAt });
  assert.match(pro.text, /free days of Pro end[\s\S]*\$147 every 3 months\./);
  assert.match(promoReminderEmail({ promo: alex, first: "", plan: "creator", interval: "month", endsAt, priceCents: 5495 }).text, /\$54\.95 a month/, "what Stripe will charge wins");
  for (const m of [scale, pro]) assert.doesNotMatch(m.subject + m.html + m.text, /founding/i);
});

test("who gets it", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async (t) => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js");
  const { sql, eq, like } = await import("drizzle-orm");
  const { siteSettings, postifySubscriptions } = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const { sendPromoReminders, sendFoundingReminders, trialsToRemind } = await import("../server/foundingReminder.js");

  const mails: { to: string; subject: string; text: string; html: string }[] = [];
  const stripeSubs: Record<string, Record<string, unknown>> = {};
  let stripeDown = false, mailDown = false, stripeReads = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.startsWith("https://api.resend.com/emails")) {
      if (mailDown) return json({ message: "down" }, 500);
      const b = JSON.parse(String(init?.body)); mails.push({ to: b.to[0], subject: b.subject, text: b.text, html: b.html }); return json({ id: `m${mails.length}` });
    }
    if (u.startsWith("https://api.stripe.com/v1/subscriptions/")) { stripeReads++; const s = stripeSubs[u.split("/").pop()!]; return stripeDown || !s ? json({ error: { message: "no" } }, 500) : json(s); }
    throw new Error(`unexpected fetch ${u}`);
  }) as typeof fetch;

  const wipe = async () => {
    await db.delete(postifySubscriptions).where(like(postifySubscriptions.email, "%@example.com"));
    for (const k of ["promo:%", "founding%", "trial-reminded:%", "promo-reminder:%"]) await db.delete(siteSettings).where(like(siteSettings.key, k));
    mails.length = 0; stripeReads = 0; stripeDown = false; mailDown = false;
  };
  type Who = { plan?: string; interval?: string; days?: number; status?: string; mark?: "code" | "founding" | "none"; test?: boolean; cohort?: string; stripe?: Record<string, unknown> };
  const add = async (who: string, o: Who = {}) => {
    const email = `${who}@example.com`, id = `sub_${who.replace(/\W/g, "")}`, end = Date.now() + (o.days ?? 6) * DAY;
    await storage.upsertSubscription({ email, plan: o.plan ?? "creator", interval: o.interval ?? "month", status: o.status ?? "trialing", customerId: `cus_${id}`, subscriptionId: id, periodStart: new Date(end - 30 * DAY).toISOString(), periodEnd: new Date(end).toISOString() });
    const mark = JSON.stringify({ at: "x", sub: id, ...(o.test ? { test: true } : {}) });
    if ((o.mark ?? "code") === "code") await storage.setSetting(`promo:alex-2027:${email}`, mark);
    if (o.mark === "founding") await storage.setSetting(`founding:${email}`, mark);
    stripeSubs[id] = { object: "subscription", id, status: o.status ?? "trialing", trial_end: Math.floor(end / 1000), items: { data: [] }, metadata: { cohort: o.cohort ?? "alex-2027" }, ...o.stripe };
    return { email, id };
  };
  const go = async (code = true, founding = false) => {
    await storage.setSetting("promo-reminder:go", code ? "yes" : "");
    await storage.setSetting("founding-reminder:go", founding ? "yes" : ""); await storage.setSetting("founding-reminder:pro-go", founding ? "yes" : "");
  };
  const age = async (id: string, hours: number) => {
    const key = `trial-reminded:${id}`; const v = JSON.parse(String(await storage.getSetting(key)));
    await db.update(siteSettings).set({ value: JSON.stringify({ ...v, at: new Date(Date.now() - hours * 3_600_000).toISOString() }) }).where(eq(siteSettings.key, key));
  };
  const it = (title: string, fn: () => Promise<void>) => t.test(title, async () => { await wipe(); await fn(); });

  try {
    await it("off until it's switched on, and Founding's switch doesn't switch it on", async () => {
      await add("off"); assert.equal(await sendPromoReminders(), 0);
      await go(false, true); assert.equal(await sendPromoReminders(), 0); assert.equal(await sendFoundingReminders(), 0);
      assert.equal(mails.length, 0); assert.equal(stripeReads, 0);
      assert.equal((await trialsToRemind()).length, 1, "the admin check still sees who it would go to");
    });
    await it("Scale and Pro, 7 days before, once", async () => {
      await go();
      await add("scale"); await add("yearly", { interval: "year" }); await add("pro", { plan: "pro", interval: "quarter" });
      await add("early", { days: 7.2 }); await add("over", { days: -0.1 }); await add("paying", { status: "active" });
      assert.equal(await sendPromoReminders(), 3);
      assert.deepEqual(mails.map((m) => m.to).sort(), ["pro@example.com", "scale@example.com", "yearly@example.com"]);
      for (const m of mails) { assert.match(m.subject, /^Your 30 free days end on [A-Z][a-z]+ \d+$/); assert.doesNotMatch(m.text + m.html, /founding/i); }
      assert.equal(await sendPromoReminders(), 0, "the next cron run sends nothing more");
    });
    await it("two cron runs at once send one email", async () => {
      await go(); await add("race");
      await Promise.all([sendPromoReminders(), sendPromoReminders(), sendPromoReminders()]);
      assert.equal(mails.length, 1);
    });
    await it("test accounts are skipped", async () => {
      await go(); await add("marked.test", { test: true }); await add("team.tester");
      assert.equal(await sendPromoReminders(), 0); assert.equal(mails.length, 0);
    });
    await it("both switches on: a code gets the code's email, Founding gets Founding's, nobody gets both", async () => {
      await go(true, true);
      await add("code"); await add("codepro", { plan: "pro", interval: "quarter" });
      await add("founder", { mark: "founding", cohort: "founding-2026" });
      // A Founding Member whose trial ended, back on a new trial with ALEX: both marks, one email, not Founding's.
      const both = await add("both"); await storage.setSetting(`founding:${both.email}`, JSON.stringify({ at: "x", via: "trial", sub: "sub_older" }));
      // The same, and the webhook that marks the code never came: Stripe's record says it's ALEX.
      const lost = await add("lost", { mark: "none" }); await storage.setSetting(`founding:${lost.email}`, JSON.stringify({ at: "x", via: "trial", sub: "sub_older2" }));
      // Added by hand (no subscription named), then took ALEX.
      const hand = await add("hand"); await storage.setSetting(`founding:${hand.email}`, JSON.stringify({ at: "x", via: "andrew" }));
      for (let i = 0; i < 2; i++) { await sendFoundingReminders(); await sendPromoReminders(); }
      const by = Object.fromEntries(mails.map((m) => [m.to.split("@")[0], /Founding Member/.test(m.text)]));
      assert.equal(mails.length, 6);
      assert.deepEqual(by, { code: false, codepro: false, founder: true, both: false, lost: false, hand: false });
    });
    await it("a trial that isn't from a code (nothing marked, Stripe has no cohort) gets nothing", async () => {
      await go(); await add("plain", { mark: "none", cohort: "" });
      assert.equal(await sendPromoReminders(), 0); await sendPromoReminders(); assert.equal(stripeReads, 1, "asked Stripe once");
    });
    await it("already cancelled: not told they'll be charged; back on before the end: told", async () => {
      await go(); const c = await add("stopping", { stripe: { cancel_at_period_end: true } });
      assert.equal(await sendPromoReminders(), 0); await sendPromoReminders(); assert.equal(stripeReads, 1, "not every 5 minutes");
      stripeSubs[c.id].cancel_at_period_end = false; await age(c.id, 7);
      assert.equal(await sendPromoReminders(), 1);
    });
    await it("Stripe or the email service down: tried again later, not lost and not repeated", async () => {
      await go(); const s = await add("retry"); stripeDown = true;
      assert.equal(await sendPromoReminders(), 0); stripeDown = false; assert.equal(await sendPromoReminders(), 0, "not yet");
      await age(s.id, 7); mailDown = true; assert.equal(await sendPromoReminders(), 0);
      mailDown = false; await age(s.id, 7); assert.equal(await sendPromoReminders(), 1);
      await age(s.id, 48); assert.equal(await sendPromoReminders(), 0); assert.equal(mails.length, 1);
    });
    await it("the price is what Stripe will charge", async () => {
      await go(); await add("priced", { stripe: { items: { data: [{ quantity: 1, price: { unit_amount: 3500, recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } } }, { price: { unit_amount: 100, recurring: { interval: "month", usage_type: "metered" } } }] } } });
      await sendPromoReminders(); assert.match(mails[0].text, /charge your card \$35 a month/);
    });
  } finally {
    await wipe(); globalThis.fetch = realFetch;
  }
});
