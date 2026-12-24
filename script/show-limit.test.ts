// Open shows each plan includes (24 Dec 2026): Growth 1, Scale 2, Pro 3. Made-up accounts. The database half needs a throwaway one:
// MV_METER_DB=postgres://…/mv_meter_test npx tsx script/show-limit.test.ts
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB ?? "";
if (DB && !/mv_meter_test/.test(DB)) throw new Error("Only a throwaway database.");
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://t@127.0.0.1:1/none";
const { SHOWS } = await import("../shared/tokens.ts");
assert.deepEqual(SHOWS, { growth: 1, creator: 2, pro: 3 });

if (DB) {
  const { db, storage, schemaIsReady } = await import("../server/storage.ts"), { sql } = await import("drizzle-orm"), { showCounts } = await import("../server/showLimit.ts");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test"); await schemaIsReady();
  const at = new Date().toISOString(), P = "showlimit.", who = (n: string) => `${P}${n}@example.com`, was = await storage.getSetting("newsletter:only");
  const clear = async () => { for (const [t, c] of [["hosted_shows", "email"], ["postify_subscriptions", "email"], ["admin_users", "email"]] as const) await db.execute(sql`delete from ${sql.identifier(t)} where ${sql.identifier(c)} like ${`${P}%`}`); };
  let n = 0;
  const show = (email: string, o: { archived?: boolean; moved?: boolean } = {}) => db.execute(sql`insert into hosted_shows (email, slug, title, guid, archived_at, new_feed_url, created_at, updated_at) values (${email}, ${`showlimit-${++n}`}, ${`Show ${n}`}, ${`showlimit-guid-${n}`}, ${o.archived ? at : ""}, ${o.moved ? "https://feeds.example.com/x" : ""}, ${at}, ${at})`);
  const plan = (email: string, key: string, status = "active") => db.execute(sql`insert into postify_subscriptions (email, plan, status, created_at, updated_at) values (${email}, ${key}, ${status}, ${at}, ${at})`);
  await clear();
  try {
    const none = await showCounts();
    await show(who("one")); await show(who("one"), { archived: true }); await show(who("one"), { moved: true }); // one open
    await show(who("two")); await show(who("two")); // Growth with two: over
    await plan(who("scale"), "creator", "past_due"); await show(who("scale")); await show(who("scale"));
    await plan(who("pro"), "pro", "comped"); for (let i = 0; i < 4; i++) await show(who("pro")); // over
    await plan(who("left"), "pro", "canceled"); await show(who("left")); await show(who("left")); // Growth again: over
    await db.execute(sql`insert into admin_users (email, created_at) values (${who("admin")}, ${at})`); await show(who("admin")); await show(who("admin"));
    await storage.setSetting("newsletter:only", JSON.stringify([{ account: "mv-988", email: who("ocs") }])); await show(who("ocs")); await show(who("ocs"));
    const got = await showCounts(), d = (k: "growth" | "creator" | "pro") => Object.fromEntries(Object.entries(got.plans[k]).map(([f, v]) => [f, v - none.plans[k][f as "one"]]));
    assert.deepEqual(d("growth"), { one: 1, two: 2, three: 0, more: 0, over: 2 }); assert.deepEqual(d("creator"), { one: 0, two: 1, three: 0, more: 0, over: 0 }); assert.deepEqual(d("pro"), { one: 0, two: 0, three: 0, more: 1, over: 1 });
    assert.equal(got.notLimited.two - none.notLimited.two, 2); assert.equal(got.over - none.over, 3); assert.ok(!JSON.stringify(got).includes("@"));
  } finally { await clear(); await storage.setSetting("newsletter:only", was ?? ""); }
}
console.log(`show-limit: ok${DB ? " (with the database)" : ""}`);
process.exit(0);
