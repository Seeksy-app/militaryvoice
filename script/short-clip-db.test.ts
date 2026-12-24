// A recording of two minutes or less becomes one clip that ends where it does, to the hundredth. Its framing and its thumbnail are
// asked for by those times, and the clip is kept in whole seconds (24 Dec 2026: it was never found, and had no thumbnail).
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/short-clip-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
import { clipAt } from "../shared/clipSeconds.js";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("the clip these times were saved as, and no other", () => {
  const clips = [{ id: 1, startSec: 0, endSec: 73 }, { id: 2, startSec: 73, endSec: 101 }, { id: 3, startSec: 72, endSec: 101 }, { id: 4, startSec: 200, endSec: 230 }, { id: 5, startSec: 200, endSec: 230 }], at = (a: unknown, b: unknown) => clipAt(clips, a, b)?.id;
  assert.equal(at(0, 72.03), 1); assert.equal(at(0.4, 73), 1); assert.equal(at(73.01, 100.2), 2); assert.equal(at(72.99, 100.2), 3); assert.equal(at(200, 230), 5, "made twice: the newest");
  for (const [a, b] of [[0, 73.01], [1, 72.5], [0, 72], [72, 73], [201, 230], [NaN, 73], [0, null], ["0", "73"], [undefined, undefined]]) assert.equal(at(a, b), undefined, `${a} ${b}`);
});

test("through the real calls: a 72.03 second recording", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady, storage } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, framing = await import("../server/clipFraming.js"), { registerClipThumbs } = await import("../server/clipThumbs.js");
  const app = express(), open = (_q: unknown, _r: unknown, next: () => void) => next(), deps = { showName: async () => "Morning Muster" }, ME = "short-clip@example.com";
  app.use(express.json()); framing.registerClipFraming(app, open as never, open as never, deps as never); registerClipThumbs(app, open as never, open as never, deps);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const call = async (path: string, body: unknown) => { const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: (await r.json()) as Record<string, unknown> }; };
  const was = await storage.getSetting("clip-thumbs").catch(() => null), made: number[] = [];
  try {
    await storage.setSetting("clip-thumbs", "on");
    const record = async () => (await db.insert(s.recordings).values({ eventId: 1, studioId: 1, email: ME, egressId: `short-${Math.random()}`, startedAt: new Date().toISOString(), url: "https://example.com/r.mp4", durationSec: 73 } as never).returning())[0].id;
    // Kept the way the worker's clips are: through the same schema.
    const keep = async (recordingId: number, m: { startSec: number; endSec: number }) => { const { startSec, endSec } = s.clipResultSchema.parse({ title: "A clip", verticalUrl: "v", ...m }), id = (await db.insert(s.clips).values({ recordingId, eventId: 1, email: ME, title: "A clip", startSec, endSec, url: "w", verticalUrl: "v", squareUrl: "q", createdAt: new Date().toISOString() } as never).returning())[0].id; made.push(id); return id; };
    const short = { startSec: 0, endSec: 72.03 }, rec = await record(), other = await record(), theirs = await keep(other, short), id = await keep(rec, short);
    const jobs = async () => { const r = (await db.execute(sql`select clip_id from clip_thumb_jobs where clip_id in (${theirs}, ${id})`)) as unknown as { rows?: { clip_id: number }[] } & { clip_id: number }[]; return Array.from(r.rows ?? r).map((x) => Number(x.clip_id)); };
    assert.deepEqual((await call("/api/agent/clip-thumbs/ask", { recordingId: rec, ...short })).body, { ok: true, queued: true }); assert.deepEqual(await jobs(), [id], "this recording's clip, not the other's");
    const people = [{ x: 0.01, y: 0.2, w: 0.48, h: 0.5 }, { x: 0.51, y: 0.2, w: 0.48, h: 0.5 }], both = [[{ x: 0.25, y: 0.45, h: 0.4 }], [{ x: 0.75, y: 0.45, h: 0.4 }]];
    assert.equal((await call("/api/agent/clip-framing", { recordingId: rec, ...short, seen: { width: 1920, height: 1080, cuts: false, people }, auto: { vertical: both } })).status, 200);
    assert.equal((await framing.framingFacts((await storage.getClip(id))!)).people?.length, 2);
    // Times that belong to no clip find none.
    for (const m of [{ startSec: 0, endSec: 74.2 }, { startSec: 1.5, endSec: 72.03 }]) assert.equal((await call("/api/agent/clip-thumbs/ask", { recordingId: rec, ...m })).status, 404);
  } finally {
    for (const id of made) { await db.execute(sql`delete from clip_framing where clip_id = ${id}`).catch(() => {}); await db.execute(sql`delete from clip_thumb_jobs where clip_id = ${id}`).catch(() => {}); await db.delete(s.clips).where(eq(s.clips.id, id)); }
    await db.delete(s.recordings).where(eq(s.recordings.email, ME)); await storage.setSetting("clip-thumbs", was ?? ""); server.close();
  }
});
