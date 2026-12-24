// Who a clip shows, shape by shape, through the real calls: a vertical framed on one person by hand and a square with both (24 Dec 2026).
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/clip-views-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("each shape says what its own video shows", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady, storage } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, framing = await import("../server/clipFraming.js"), { registerClipEdit } = await import("../server/clipEdit.js"), { registerClipThumbs } = await import("../server/clipThumbs.js"), { withPictures } = await import("../server/clipPictures.js"), session = await import("../server/session.js");
  const app = express(), open = (_q: unknown, _r: unknown, next: () => void) => next(), deps = { showName: async () => "Morning Muster" }, ME = "clip-views@example.com";
  app.use(express.json({ limit: "5mb" }));
  framing.registerClipFraming(app, session.requireHostSession, open as never, deps); registerClipEdit(app, session.requireHostSession, deps); registerClipThumbs(app, open as never, open as never, deps);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, cookie = session.shortHostSession(ME, 600_000);
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json()) as any }; };
  await framing.ensureFraming(); await call("POST", "/api/agent/clip-thumbs/ask", { clipId: 1 });
  const wipe = async () => { for (const { id } of await db.select({ id: s.clips.id }).from(s.clips).where(eq(s.clips.email, ME))) { await db.execute(sql`delete from clip_framing where clip_id = ${id}`); await db.execute(sql`delete from clip_thumb_jobs where clip_id = ${id}`); } await db.delete(s.clips).where(eq(s.clips.email, ME)); await db.delete(s.recordings).where(eq(s.recordings.email, ME)); };
  await wipe();
  try {
    const record = async (suggestion: unknown) => (await db.insert(s.recordings).values({ eventId: 1, studioId: 1, email: ME, egressId: `views-test-${Math.random()}`, startedAt: new Date().toISOString(), url: "https://example.com/r.mp4", durationSec: 900, layoutSuggestion: JSON.stringify(suggestion) } as never).returning())[0];
    // The recording was looked at once and only one person was noticed.
    const rec = await record({ status: "done", people: 1 }), known = await record({ status: "done", people: 2 });
    const make = async (r: number) => (await db.insert(s.clips).values({ recordingId: r, eventId: 1, email: ME, title: "A clip", startSec: 100, endSec: 130, url: "w", verticalUrl: "v", squareUrl: "q", createdAt: new Date().toISOString() } as never).returning())[0].id;
    const row = async (id: number) => (await storage.getClip(id))!, done = (id: number) => db.update(s.clips).set({ editStatus: "" }).where(eq(s.clips.id, id));
    const P = [{ x: 0.01, y: 0.2, w: 0.48, h: 0.5 }, { x: 0.51, y: 0.2, w: 0.48, h: 0.5 }], A = [{ x: 0.25, y: 0.45, h: 0.4 }], B = [{ x: 0.75, y: 0.45, h: 0.4 }], ONE = [{ x: 0.2655, y: 0.5632, h: 0.4556 }], people = { width: 1920, height: 1080, cuts: false, people: P }, nobody = { ...people, people: null };
    const tell = (clipId: number, seen: unknown, f: unknown) => call("POST", "/api/agent/clip-framing", { clipId, seen, auto: { vertical: f, square: f } }), source = async (id: number) => (await call("GET", `/api/host/clips/${id}/source`)).body, listed = async (id: number) => (await withPictures([await row(id)]))[0];

    // Both in both shapes, though the recording was taken to have one: the clip still says both.
    const id = await make(rec.id); await tell(id, people, [A, B]);
    let got = await source(id); assert.equal(got.view, "both"); assert.deepEqual(got.views, { vertical: "both", square: "both" }); assert.equal((await listed(id)).view, "both"); assert.equal((await listed(id)).views, undefined);

    // The vertical framed on one of them, saved the way a page from before this did.
    await db.execute(sql`insert into clip_framing (clip_id, kind, shape, view, value, updated_at) values (${id}, 'video', 'vertical', 'speaker', ${JSON.stringify([ONE])}, ${new Date().toISOString()})`);
    got = await source(id); assert.equal(got.view, null, "no one answer for the clip"); assert.deepEqual(got.views, { vertical: "speaker", square: "both" });
    const l = await listed(id); assert.equal(l.view, undefined); assert.deepEqual(l.views, { vertical: "speaker", square: "both" });
    // Made again for its words alone, it stays that way.
    assert.equal((await call("PUT", `/api/host/clips/${id}/edit`, { title: "Another title" })).body.remaking, true);
    assert.deepEqual(await framing.framingForWorker(await row(id)), { vertical: [ONE], people: P }); assert.equal((await row(id)).editLayout, ""); await done(id);
    // Each shape's framing is read, and kept, as that shape is.
    assert.equal((await call("PUT", `/api/host/clips/${id}/edit`, { frames: { vertical: [A, B] } })).body.part, "frames");
    assert.equal((await call("PUT", `/api/host/clips/${id}/edit`, { frames: { square: [B, A], vertical: [B] } })).body.remaking, true);
    assert.deepEqual(await framing.framingForWorker(await row(id)), { vertical: [B], square: [B, A], people: P }); await done(id);
    // The thumbnails follow, shape by shape.
    await call("POST", "/api/admin/clip-thumbs", { clipIds: [id] });
    let job = (await call("POST", "/api/agent/clip-thumbs/claim", {})).body.job; assert.equal(job.clipId, id); assert.deepEqual(job.views, { vertical: "speaker", square: "both" }); assert.deepEqual(job.set, { vertical: [B], square: [B, A] }); assert.deepEqual(Object.keys(job.auto), ["square"]);
    // Back to ours on both at once.
    assert.equal((await call("PUT", `/api/host/clips/${id}/edit`, { frames: { square: null, vertical: null } })).body.remaking, true); got = await source(id); assert.deepEqual(got.framing, {}); assert.equal(got.view, "both"); await done(id);
    // And either choice for the whole clip works from there.
    await db.execute(sql`insert into clip_framing (clip_id, kind, shape, view, value, updated_at) values (${id}, 'video', 'vertical', 'speaker', ${JSON.stringify([ONE])}, ${new Date().toISOString()})`);
    assert.equal((await call("PUT", `/api/host/clips/${id}/edit`, { view: "both" })).body.remaking, true); got = await source(id); assert.equal(got.view, "both"); assert.deepEqual(got.views, { vertical: "both", square: "both" }); assert.deepEqual(await framing.framingForWorker(await row(id)), { people: P, bothAsked: true }, "no places of theirs, only that both were just asked for"); await done(id);

    // Two in the recording, one on screen in this clip: the clip shows one, and so does its thumbnail.
    const lone = await make(known.id); await tell(lone, nobody, [A]); got = await source(lone); assert.equal(got.view, "speaker");
    // Two in the recording, nothing said about this clip yet: as before.
    const old = await make(known.id); got = await source(old); assert.equal(got.view, "both");
    // The whole recording set to both, and one clip switched to one person and back: right away, not when it's been made.
    const stacked = await record({ status: "done", people: 2 }); await db.update(s.recordings).set({ clipOptions: JSON.stringify({ layout: "stacked" }) }).where(eq(s.recordings.id, stacked.id));
    const back = await make(stacked.id); await tell(back, people, [A, B]); await call("PUT", `/api/host/clips/${back}/edit`, { view: "speaker", frames: { vertical: [ONE] } }); await done(back); await tell(back, people, [A]);
    await call("PUT", `/api/host/clips/${back}/edit`, { view: "both" }); assert.equal((await row(back)).editLayout, ""); got = await source(back); assert.equal(got.view, "both"); assert.equal((await framing.framingForWorker(await row(back)))?.vertical, undefined, "not the old one-person framing");
    // Never made again since we began keeping who's in it: either choice is kept, and what the page and the worker get follows it.
    const blank = await record(null);
    for (const [view, f, layout] of [["both", [A, B], "both"], ["speaker", [ONE], "single"]] as const) {
      const old = await make(blank.id); got = await source(old); assert.equal(got.view, null); assert.deepEqual(got.views, {});
      assert.equal((await call("PUT", `/api/host/clips/${old}/edit`, { view, frames: { vertical: f } })).body.remaking, true); assert.equal((await row(old)).editLayout, layout);
      got = await source(old); assert.equal(got.view, view); assert.deepEqual(got.views, { vertical: view, square: view }); assert.deepEqual((await framing.framingForWorker(await row(old)))?.vertical, f);
    }
    // One person all along, and one we know nothing of: no choice, as before.
    const solo = await make(rec.id); await tell(solo, nobody, [A]); got = await source(solo); assert.equal(got.view, null); assert.deepEqual(got.views, {}); assert.equal((await listed(solo)).view, undefined); assert.equal((await listed(solo)).views, undefined);
    assert.equal((await call("PUT", `/api/host/clips/${solo}/edit`, { view: "both" })).body.part, "view");
    await call("POST", "/api/admin/clip-thumbs", { clipIds: [lone, solo] }); const jobs: Record<number, any> = {}; for (let i = 0; i < 2; i++) { job = (await call("POST", "/api/agent/clip-thumbs/claim", {})).body.job; jobs[job.clipId] = job; }
    assert.equal(jobs[lone].view, "speaker"); assert.equal(jobs[lone].views, undefined); assert.equal(jobs[solo].view, null);
  } finally { await wipe(); server.close(); }
});
