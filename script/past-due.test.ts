// A plan with a failed payment (25 Dec 2026). MV_METER_DB=postgres://…/mv_meter_test npx tsx --test script/past-due.test.ts
import { test } from "node:test"; import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB ?? "";
if (DB && !/mv_meter_test/.test(DB)) throw new Error("Only a throwaway database.");
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://t@127.0.0.1:1/none";
process.env.SLACK_INBOX_WEBHOOK_URL = "https://hooks.slack.com/test";

test("past due: the page gets their plan, and we get one Slack note a bill", { skip: !DB }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.ts"), { sql } = await import("drizzle-orm");
  const { pastDuePlan } = await import("../server/pastDue.ts"), { noteFoundingTrial } = await import("../server/promo.ts");
  await schemaIsReady();
  const who = (n: string) => `pastdue.${n}@example.com`, at = new Date().toISOString(), real = globalThis.fetch, sent: string[] = [];
  const clear = async () => { await db.execute(sql`delete from postify_subscriptions where email like 'pastdue.%'`); await db.execute(sql`delete from site_settings where key like 'payment-failed:sub_pd%'`); };
  const add = (n: string, plan: string, status: string, id = `sub_pd${n}`) => db.execute(sql`insert into postify_subscriptions (email, plan, status, subscription_id, period_end, created_at, updated_at) values (${who(n)}, ${plan}, ${status}, ${id}, ${at}, ${at}, ${at})`);
  await clear();
  globalThis.fetch = (async (u: string, i: RequestInit) => { if (!String(u).includes("hooks.slack.com")) return real(u, i); sent.push(JSON.parse(String(i.body)).text); return new Response("ok"); }) as typeof fetch;
  try {
    await add("pro", "pro", "past_due"); await add("scale", "creator", "past_due"); await add("ok", "pro", "active"); await add("gone", "pro", "canceled"); await add("gift", "pro", "past_due", "comp:pd");
    const p = await pastDuePlan(who("pro"));
    assert.deepEqual([p?.name, p?.status, p?.comp, p?.extras, p?.nextCreditsAt], ["Pro", "past_due", false, false, null]);
    assert.equal((await pastDuePlan(who("scale")))?.name, "Scale");
    for (const n of ["ok", "gone", "gift", "nobody"]) assert.equal(await pastDuePlan(who(n)), null, n);
    const ev = (status: string, bill: string, m: object = { kind: "postify_plan", plan: "creator" }) => noteFoundingTrial({ object: "subscription", id: "sub_pdscale", status, latest_invoice: bill, metadata: { email: who("scale"), ...m } });
    await ev("active", "in_1"); assert.equal(sent.length, 0);
    await ev("past_due", "in_2"); await ev("past_due", "in_2"); // Stripe's retry of the same bill
    assert.equal(sent.length, 1); assert.match(sent[0], /^Payment failed: pastdue\.scale@example\.com, Scale\./);
    await ev("past_due", "in_3"); assert.equal(sent.length, 2);
    await ev("past_due", "in_4", { kind: "someone_elses" }); assert.equal(sent.length, 2);
    globalThis.fetch = (async () => { throw new Error("Slack is down"); }) as typeof fetch;
    await ev("past_due", "in_5"); // never stops the webhook
  } finally { globalThis.fetch = real; await clear(); }
});
