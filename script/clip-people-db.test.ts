// The read-only list of how many people each clip was made with (24 Dec 2026).
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/clip-people-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("people per clip: numbers only, and only for an admin", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, { registerClipThumbs } = await import("../server/clipThumbs.js"), { ensureFraming } = await import("../server/clipFraming.js");
  const app = express(), ME = "Clip-People@example.com", open = (_q: unknown, _r: unknown, next: () => void) => next();
  app.use(express.json());
  registerClipThumbs(app, open as never, ((q: any, r: any, next: () => void) => (q.headers["x-admin"] ? next() : r.status(401).json({}))) as never, { showName: async () => "A show" });
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/admin/clip-people`;
  const ask = async (q: string, admin = true) => { const r = await fetch(base + q, { headers: admin ? { "x-admin": "1" } : {} }); return { status: r.status, text: await r.text() }; };
  await ensureFraming();
  const ids: number[] = [], wipe = async () => { for (const id of ids) await db.execute(sql`delete from clip_framing where clip_id = ${id}`); await db.delete(s.clips).where(eq(s.clips.email, ME)); await db.delete(s.recordings).where(eq(s.recordings.email, ME)); await db.delete(s.personalStudios).where(eq(s.personalStudios.ownerEmail, ME.toLowerCase())); };
  await wipe();
  try {
    const [studio] = await db.insert(s.personalStudios).values({ ownerEmail: ME.toLowerCase(), inviteToken: `t-${Math.random()}`, createdAt: "2099-01-01T00:00:00.000Z" } as never).returning();
    const rec = async (sec: number, people: number | null) => (await db.insert(s.recordings).values({ eventId: 1, studioId: 1, email: ME, egressId: `people-${Math.random()}`, startedAt: "2099-01-01T00:00:00.000Z", url: "r", durationSec: sec, layoutSuggestion: people === null ? "" : JSON.stringify({ status: "done", people }) } as never).returning())[0].id;
    const clip = async (recordingId: number, day: string, square = "q") => { const [c] = await db.insert(s.clips).values({ recordingId, eventId: 1, email: ME, title: "A private title", startSec: 0, endSec: 9, url: "w", verticalUrl: "v", squareUrl: square, createdAt: `${day}T10:00:00.000Z` } as never).returning(); ids.push(c.id); return c.id; };
    const put = (id: number, kind: string, shape: string, view: string, value: unknown) => db.execute(sql`insert into clip_framing (clip_id, kind, shape, view, value, updated_at) values (${id}, ${kind}, ${shape}, ${view}, ${JSON.stringify(value)}, '2099-01-02T00:00:00.000Z')`);
    const P = [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }], F = [[{ x: 0.2, y: 0.4, h: 0.5 }]], seen = (people: unknown, cuts = false) => ({ width: 1920, height: 1080, cuts, people });
    const long = await rec(900, 2), short = await rec(90, null);
    await clip(long, "2098-12-31");
    const both = await clip(long, "2099-01-01"), missed = await clip(long, "2099-01-01", ""), cuts = await clip(long, "2099-01-01"), never = await clip(short, "2099-01-01");
    await put(both, "seen", "", "", seen(P)); for (const x of ["vertical", "square"]) await put(both, "auto", x, "both", [F[0], F[0]]);
    await put(missed, "seen", "", "", seen(null)); await put(missed, "auto", "vertical", "speaker", F);
    await put(cuts, "seen", "", "", seen(null, true));

    assert.equal((await ask("?from=2099-01-01", false)).status, 401);
    const { status, text } = await ask("?from=2099-01-01"), b = JSON.parse(text); assert.equal(status, 200);
    assert.ok(!/@|private title/i.test(text), "no email and no title");
    assert.deepEqual([b.count, b.short, b.notLooked, b.maybeMissed, b.next], [4, 1, 1, 1, null]);
    const of = (id: number) => b.clips.find((c: any) => c.clipId === id);
    assert.deepEqual([of(both).account, of(both).found, of(both).shows, of(both).maybeMissed], [studio.id, 2, { vertical: "both", square: "both" }, false]);
    assert.deepEqual([of(missed).inRecording, of(missed).found, of(missed).shows, of(missed).maybeMissed], [2, null, { vertical: "speaker", square: "none" }, true]);
    assert.deepEqual([of(cuts).switchesCameras, of(cuts).maybeMissed], [true, false]);
    assert.deepEqual([of(never).short, of(never).looked, of(never).inRecording, of(never).maybeMissed], [true, false, null, false]);
    assert.equal(JSON.parse((await ask(`?from=2099-01-01&after=${missed}`)).text).count, 2);
    for (const bad of ["?from=soon", "?after=-1", "?after=x"]) assert.equal((await ask(bad)).status, 400);
  } finally { await wipe(); server.close(); }
});
