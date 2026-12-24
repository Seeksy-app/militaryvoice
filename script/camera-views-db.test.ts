// The cameras of a clip, kept (server/cameraViews.ts): each keeps its number and its podcaster's place through trims and remakes.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/camera-views-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";

test("cameras keep their numbers and their places", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db } = await import("../server/storage.js"), { sql } = await import("drizzle-orm"), { ensureFraming, rowsOf, byShape, whoIn } = await import("../server/clipFraming.js"), { saveCameras, placeCamera, camerasOf } = await import("../server/cameraViews.js"), { PRINT } = await import("../agent/cameraViews.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[]; assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  const ID = 987_100, wipe = () => db.execute(sql`delete from clip_framing where clip_id in (${ID}, ${ID + 1})`); await ensureFraming(); await wipe();
  try {
    // Each a different pattern of blocks, with a little noise.
    const print = (seed: number, off = 0) => Buffer.from(Uint8Array.from({ length: PRINT.size }, (_, i) => { const p = Math.floor(i / 3), x = Math.floor((p % 32) / 4), y = Math.floor(p / 32 / 3); return ((x * 37 + y * 91 + seed * 53 + (i % 3) * 40) * (seed * 7 + 11)) % 250 + off; })).toString("base64");
    const f = (h: number) => ({ x: 0.5, y: 0.5, h }), cam = (seed: number, off = 0) => ({ at: 12.3456, on: [[10, 20], [30, 40.5]], print: print(seed, off), auto: { square: f(0.9), vertical: f(0.8), wide: f(0.5), tall: 3 } }), ids = (v: { id: string }[] | null) => v?.map((x) => x.id);
    assert.deepEqual(ids(await saveCameras(ID, [cam(1), cam(2)])), ["c1", "c2"]); const first = await camerasOf(ID); assert.deepEqual([first.views[0].at, first.views[0].on, Object.keys(first.views[0].auto).sort(), first.places], [12.346, [[10, 20], [30, 40.5]], ["square", "vertical"], {}]);
    assert.equal(await placeCamera(ID, "c2", "square", f(0.4)), true); for (const bad of [["c9", "square", f(0.4)], ["c2", "wide", f(0.4)], ["c2", "square", { x: 2 }], ["c2", "square", undefined]] as const) assert.equal(await placeCamera(ID, bad[0], bad[1], bad[2]), false); assert.equal(await placeCamera(ID + 1, "c1", "square", f(0.4)), false, "another clip");
    // The other way round, and a little different: the same two. Their place stays with their camera.
    assert.deepEqual(ids(await saveCameras(ID, [cam(2, 3), cam(1, 2)])), ["c2", "c1"]); assert.deepEqual((await camerasOf(ID)).places, { square: { c2: f(0.4) } });
    // Trimmed so camera 2 is out and a new one is in; then back. The one they placed is known again, and no number is used twice.
    assert.deepEqual(ids(await saveCameras(ID, [cam(1), cam(3)])), ["c1", "c3"]); assert.equal(await placeCamera(ID, "c2", "square", f(0.3)), false, "not in it now"); assert.deepEqual(ids(await saveCameras(ID, [cam(2), cam(1), cam(4)])), ["c2", "c1", "c4"]); assert.deepEqual((await camerasOf(ID)).places, { square: { c2: f(0.4) } });
    // Down to one camera, and back.
    assert.deepEqual(await saveCameras(ID, []), []); assert.deepEqual((await camerasOf(ID)).views, []); assert.deepEqual(ids(await saveCameras(ID, [cam(1), cam(2)])), ["c5", "c2"]);
    // Can't be matched, or isn't cameras: nothing changes.
    const before = JSON.stringify(await camerasOf(ID)); for (const junk of [null, "x", [cam(1)], [cam(1), cam(1, 1)], [cam(1), { ...cam(2), print: "AAAA" }], [cam(1), { ...cam(2), on: [[5, 5]] }], [cam(1), { ...cam(2), at: -1 }], Array.from({ length: 7 }, (_, i) => cam(i + 1))]) assert.equal(await saveCameras(ID, junk), null); assert.equal(JSON.stringify(await camerasOf(ID)), before);
    // Back to ours. And today's readers of the table don't see any of this.
    assert.equal(await placeCamera(ID, "c2", "square", null), true); assert.deepEqual((await camerasOf(ID)).places, {}); await placeCamera(ID, "c2", "vertical", f(0.4)); const rows = await rowsOf(ID); assert.deepEqual([byShape(rows, "video"), byShape(rows, "auto"), whoIn(rows)], [{}, {}, null]);
  } finally { await wipe(); }
});

test("the clip maker's two calls: off until the switch says so, and only for whom it says", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js"), { registerCameraViews, placeCamera, viewsState } = await import("../server/cameraViews.js"), { ensureFraming, rowsOf } = await import("../server/clipFraming.js"), { PRINT } = await import("../agent/cameraViews.js"), express = (await import("express")).default;
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[]; assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady(); await ensureFraming(); const app = express(), tag = Date.now(), ME = `cams-${tag}@example.com`, now = new Date().toISOString(); app.use(express.json()); registerCameraViews(app, (req, res, next) => (req.headers["x-agent"] === "yes" ? next() : void res.status(401).end()));
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/agent/clip-cameras`, call = async (q: string, body?: unknown, agent = "yes") => { const r = await fetch(base + q, { method: body ? "POST" : "GET", headers: { "x-agent": agent, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json().catch(() => null)) as any }; };
  const [rec] = await db.insert(s.recordings).values({ eventId: 1, studioId: 1, email: ME, egressId: `EG_${tag}`, startedAt: now, url: "https://example.com/r.mp4" } as any).returning(), clip = async (from: number) => (await db.insert(s.clips).values({ recordingId: rec.id, eventId: 1, email: ME, title: "t", startSec: from, endSec: from + 30, createdAt: now } as any).returning())[0];
  const c = await clip(10), d = await clip(100), print = (seed: number) => Buffer.from(Uint8Array.from({ length: PRINT.size }, (_, i) => { const p = Math.floor(i / 3), x = Math.floor((p % 32) / 4), y = Math.floor(p / 32 / 3); return (x * 37 + y * 91 + seed * 53 + (i % 3) * 40) * (seed * 7 + 3) % 256; })).toString("base64"), cam = (seed: number) => ({ at: 12, on: [[10, 20]], print: print(seed), auto: { square: { x: 0.5, y: 0.5, h: 0.9 } } });
  try {
    await storage.setSetting("clip-views", ""); assert.equal(await viewsState(), false); assert.deepEqual((await call(`?clipId=${c.id}`)).body, { on: false }); assert.equal((await call(`?clipId=${c.id}`, undefined, "no")).status, 401);
    await storage.setSetting("clip-views", "987654"); assert.deepEqual((await call(`?recordingId=${rec.id}`)).body, { on: false }, "on for somebody else"); await storage.setSetting("clip-views", "on"); assert.deepEqual((await call(`?recordingId=${rec.id}`)).body, { on: true, closer: false, known: [], places: {} });
    assert.deepEqual((await call("", { recordingId: rec.id, startSec: 10, endSec: 40, cameras: [cam(1), cam(2)], closer: true })).body, { ok: true, cameras: ["c1", "c2"] }); const got = (await call(`?clipId=${c.id}`)).body; assert.deepEqual([got.closer, got.known], [true, [{ id: "c1", print: print(1) }, { id: "c2", print: print(2) }]]);
    assert.equal(await placeCamera(c.id, "c2", "square", { x: 0.5, y: 0.5, h: 0.6 }), true); assert.deepEqual((await call(`?clipId=${c.id}`)).body.places, { square: { c2: { x: 0.5, y: 0.5, h: 0.6 } } });
    assert.equal((await call("", { clipId: d.id, cameras: [cam(1), cam(3)] })).status, 200); assert.equal((await call(`?clipId=${d.id}`)).body.closer, false); for (const [b, n] of [[{ cameras: [cam(1), cam(2)] }, 404], [{ clipId: 2 ** 31, cameras: [] }, 404], [{ recordingId: rec.id, startSec: 1, endSec: 2, cameras: [] }, 404], [{ clipId: c.id, cameras: "x" }, 409]] as const) assert.equal((await call("", b)).status, n, JSON.stringify(b));
    await db.delete(s.clips).where(eq(s.clips.id, d.id)); assert.equal((await call("", { clipId: c.id, cameras: [cam(1), cam(2)] })).status, 200); assert.equal((await rowsOf(d.id)).length, 0, "gone with the clip"); assert.equal((await call(`?clipId=${c.id}`)).body.closer, true, "still framed closer");
  } finally { await storage.setSetting("clip-views", ""); await db.execute(sql`delete from clip_framing where clip_id in (${c.id}, ${d.id})`); await db.delete(s.clips).where(eq(s.clips.recordingId, rec.id)); await db.delete(s.recordings).where(eq(s.recordings.id, rec.id)); server.close(); }
});
