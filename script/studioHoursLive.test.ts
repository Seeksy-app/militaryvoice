// Live counts double on the Studio-hours meter (Andrew, 22 Dec 2026: "yes, count it double").
// Run: npx tsx --test script/studioHoursLive.test.ts
// The database part runs only against a throwaway local database named mv_meter_test, given in MV_METER_DB
// (it sets POSTGRES_URL, POSTGRES_PRISMA_URL and DATABASE_URL to it, and checks the name before writing anything).
import { test } from "node:test";
import assert from "node:assert/strict";

const DB = process.env.MV_METER_DB || "";
if (DB) {
  process.env.POSTGRES_URL = DB;
  process.env.POSTGRES_PRISMA_URL = DB;
  process.env.DATABASE_URL = DB;
  process.env.POSTGRES_URL_NON_POOLING = DB;
}

test("2 rows while live, 1 while only recording, none when off", async () => {
  const { meterRows, LIVE_COUNTS_LINE } = await import("../server/studioHours.js");
  assert.equal(meterRows({ recordingEgressId: "", liveEgressId: "" }), 0);
  assert.equal(meterRows({ recordingEgressId: "EG_rec", liveEgressId: "" }), 1);
  assert.equal(meterRows({ recordingEgressId: "", liveEgressId: "EG_live" }), 2);
  assert.equal(meterRows({ recordingEgressId: "EG_rec", liveEgressId: "EG_live" }), 2, "recording and live: live's 2, not 3");
  assert.equal(LIVE_COUNTS_LINE, "Live time counts double.");
});

test("over message says live counts double", async () => {
  const { overMessage } = await import("../server/studioHours.js");
  const msg = overMessage({ plan: "Scale", capMin: 240, usedMin: 240, leftMin: 0, near: false, over: true, resetsAt: "2027-01-01T00:00:00.000Z", upgradeTo: { name: "Pro", hours: 10 } });
  assert.equal(msg, "You've used this month's 4 Studio hours on Scale. Live time counts double. Upgrade to Pro for 10 Studio hours a month, or they come back on January 1.");
});

test("a real month on the meter: recording 1×, live 2×, older minutes as they were", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady } = await import("../server/storage.js");
  const { sql, eq } = await import("drizzle-orm");
  const { studioSessions } = await import("../shared/schema.js");
  const { syncStudioMeter, studioUsedSeconds, closeStrayStudioSessions } = await import("../server/studioHours.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  await db.execute(sql`delete from studio_sessions`);

  const owner = "pat.example@example.test";
  const studio = (live: boolean, rec: boolean) => ({ id: 9001, ownerEmail: owner, recordingEgressId: rec ? "EG_rec" : "", liveEgressId: live ? "EG_live" : "" });
  const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const open = async () => (await db.select().from(studioSessions)).filter((r) => r.endedAt === "");
  const usedMin = async () => Math.round((await studioUsedSeconds(owner)) / 60);

  // Before the push: a 10-minute live show counted once. It stays 10.
  await db.insert(studioSessions).values({ studioId: 9001, ownerEmail: owner, startedAt: minsAgo(200), endedAt: minsAgo(190), seconds: 600 });
  assert.equal(await usedMin(), 10);

  // Record 60 minutes ago (one row) ...
  await syncStudioMeter(studio(false, true));
  assert.equal((await open()).length, 1);
  await db.update(studioSessions).set({ startedAt: minsAgo(60) }).where(eq(studioSessions.endedAt, ""));
  await syncStudioMeter(studio(false, true));
  assert.equal((await open()).length, 1, "a second sync while recording adds nothing");

  // ... then go live 30 minutes ago: a second row from that moment.
  await syncStudioMeter(studio(true, true));
  const both = await open();
  assert.equal(both.length, 2);
  const second = both.sort((a, b) => b.id - a.id)[0];
  await db.update(studioSessions).set({ startedAt: minsAgo(30) }).where(eq(studioSessions.id, second.id));
  assert.equal(await usedMin(), 10 + 60 + 30, "60 recording + 30 more for the live half hour");

  // Leave live, keep recording: the live row closes at ~30 minutes, the recording row keeps running.
  await syncStudioMeter(studio(false, true));
  const left = await open();
  assert.equal(left.length, 1);
  assert.notEqual(left[0].id, second.id, "the row that ran since Record is the one still open");
  const closed = (await db.select().from(studioSessions).where(eq(studioSessions.id, second.id)))[0];
  assert.ok(Math.abs(closed.seconds - 1800) <= 2, `live row counted ${closed.seconds}s`);

  // Stop recording: nothing open, total unchanged.
  await syncStudioMeter(studio(false, false));
  assert.equal((await open()).length, 0);
  assert.equal(await usedMin(), 100);

  // Live only, from scratch: two rows; the minute pass closes both when the studio is off.
  await syncStudioMeter(studio(true, false));
  assert.equal((await open()).length, 2);
  await db.update(studioSessions).set({ startedAt: minsAgo(15) }).where(eq(studioSessions.endedAt, ""));
  assert.equal(await usedMin(), 130, "15 live minutes count 30");
  assert.equal(await closeStrayStudioSessions(new Map()), 2);
  assert.equal((await open()).length, 0);
  assert.equal(await usedMin(), 130);

  // Another account's studio isn't touched.
  assert.equal(Math.round((await studioUsedSeconds("someone.else@example.test")) / 60), 0);
  await db.execute(sql`delete from studio_sessions`);
});
