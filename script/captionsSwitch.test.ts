// Live captions are the host's switch, off by default (PM, 23 Dec 2026: captions cost Deepgram minutes on every show).
// Run: npx tsx --test script/captionsSwitch.test.ts
// The database part runs only against a throwaway local database named mv_meter_test, given in MV_METER_DB
// (it sets POSTGRES_URL, POSTGRES_PRISMA_URL and DATABASE_URL to it, and checks the name before writing anything).
import { test } from "node:test";
import assert from "node:assert/strict";

const DB = process.env.MV_METER_DB || "";
// Never the real database: without a throwaway one, every database URL points nowhere.
const URL = DB || "postgres://nobody@127.0.0.1:1/none";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = URL;

test("off by default; studios kept on (13, plus the setting's ids) stay on until their host saves", async () => {
  const { captionsOnFrom, keptOnFrom } = await import("../server/liveCaptions.js");
  const kept = keptOnFrom("27, 31");
  assert.deepEqual([...kept].sort((x, y) => x - y), [2, 13, 27, 31]);
  assert.deepEqual([...keptOnFrom(null)], [2, 13], "no setting: the two studios in the code");
  assert.deepEqual([...keptOnFrom("x, -2, 4.5")], [2, 13], "junk in the setting is ignored");
  assert.equal(captionsOnFrom(undefined, 501, kept), false, "a new studio starts off");
  assert.equal(captionsOnFrom(true, 501, kept), true);
  assert.equal(captionsOnFrom(false, 501, kept), false);
  assert.equal(captionsOnFrom(undefined, 13, kept), true, "kept on");
  assert.equal(captionsOnFrom(undefined, 27, kept), true, "kept on by the setting");
  assert.equal(captionsOnFrom(false, 27, kept), false, "the host's saved choice wins");
});

test("the room reads watch and burn only while captions are on", async () => {
  const { roomCaptions } = await import("../server/liveCaptions.js");
  assert.deepEqual(roomCaptions({ on: false, watch: true, burn: true }), { captionsOn: false, captionsWatch: false, captionsBurn: false });
  assert.deepEqual(roomCaptions({ on: true, watch: true, burn: false }), { captionsOn: true, captionsWatch: true, captionsBurn: false });
});

test("locked while recording or live; the messages", async () => {
  const { studioOnAir, CAPTIONS_HOST_ONLY, CAPTIONS_ON_AIR } = await import("../server/liveCaptions.js");
  assert.equal(studioOnAir({ liveEgressId: "", recordingEgressId: "" }), false);
  assert.equal(studioOnAir({ liveEgressId: "", recordingEgressId: "EG_rec" }), true);
  assert.equal(studioOnAir({ liveEgressId: "page", recordingEgressId: "" }), true);
  assert.equal(CAPTIONS_HOST_ONLY, "The host chooses this.");
  assert.equal(CAPTIONS_ON_AIR, "Captions can't be turned on or off during a show. Change it after you stop.");
});

test("saved settings: off for a new studio, kept on for studios in captions:kept-on, saved choice wins", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js");
  const { sql } = await import("drizzle-orm");
  const { captionSettings } = await import("../server/liveCaptions.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  await storage.setSetting("studio-captions:9001", "");
  await storage.setSetting("studio-captions:9013", "");
  await storage.setSetting("captions:kept-on", "9013");
  assert.deepEqual(await captionSettings({ id: 9001 }), { on: false, watch: true, burn: false });
  assert.deepEqual(await captionSettings({ id: 9013 }), { on: true, watch: true, burn: false });
  // A studio saved before the switch existed ({watch, burn} only) reads as off, unless it's one that kept captions.
  await storage.setSetting("studio-captions:9001", JSON.stringify({ watch: true, burn: true }));
  assert.equal((await captionSettings({ id: 9001 })).on, false);
  await storage.setSetting("studio-captions:9013", JSON.stringify({ watch: true, burn: false }));
  assert.equal((await captionSettings({ id: 9013 })).on, true);
  await storage.setSetting("studio-captions:9013", JSON.stringify({ on: false, watch: true, burn: false }));
  assert.equal((await captionSettings({ id: 9013 })).on, false);
  await storage.setSetting("studio-captions:9001", JSON.stringify({ on: true, watch: false, burn: true }));
  assert.deepEqual(await captionSettings({ id: 9001 }), { on: true, watch: false, burn: true });
  await storage.setSetting("captions:kept-on", "");
});
