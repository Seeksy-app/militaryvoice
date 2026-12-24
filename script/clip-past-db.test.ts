// A clip's picture moved past its edge, "Both people" with one found, and corrected names, through the real calls.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/clip-past-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("moved past the edge, both people picked, and corrected names: there and back", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, framing = await import("../server/clipFraming.js"), { registerClipEdit } = await import("../server/clipEdit.js"), { registerClipThumbs } = await import("../server/clipThumbs.js"), { withPictures } = await import("../server/clipPictures.js"), session = await import("../server/session.js");
  const app = express(), open = (_q: unknown, _r: unknown, next: () => void) => next(), deps = { showName: async () => "Morning Muster" }, ME = "clip-past@example.com";
  app.use(express.json({ limit: "5mb" }));
  framing.registerClipFraming(app, session.requireHostSession, open as never, deps); registerClipEdit(app, session.requireHostSession, deps); registerClipThumbs(app, open as never, open as never, deps);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, cookie = session.shortHostSession(ME, 600_000);
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie: cookie.includes("=") ? cookie.split(";")[0] : `mv_host_session=${cookie}` }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json()) as any }; };
  const wipe = async () => { const ids = (await db.select({ id: s.clips.id }).from(s.clips).where(eq(s.clips.email, ME))).map((c) => c.id); for (const id of ids) { await db.execute(sql`delete from clip_framing where clip_id = ${id}`); await db.execute(sql`delete from clip_thumb_jobs where clip_id = ${id}`); } await db.delete(s.clips).where(eq(s.clips.email, ME)); await db.delete(s.recordings).where(eq(s.recordings.email, ME)); };
  await framing.ensureFraming(); await storage.setSetting("clip-thumbs", ""); await call("POST", "/api/agent/clip-thumbs/ask", { clipId: 1 });
  await wipe();
  try {
    const [rec] = await db.insert(s.recordings).values({ eventId: 1, studioId: 1, email: ME, egressId: `three-test-${Math.random()}`, startedAt: new Date().toISOString(), url: "https://example.com/r.mp4", durationSec: 900 } as never).returning();
    const make = async (n: number) => (await db.insert(s.clips).values({ recordingId: rec.id, eventId: 1, email: ME, title: `Clip ${n}`, startSec: n * 100, endSec: n * 100 + 30, url: "w", verticalUrl: "v", squareUrl: "q", createdAt: new Date().toISOString() } as never).returning())[0];
    const done = async (id: number) => { await db.update(s.clips).set({ editStatus: "" }).where(eq(s.clips.id, id)); }, row = async (id: number) => (await storage.getClip(id))!, wait = () => new Promise((r) => setTimeout(r, 5));
    const P = [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }], over = [[{ x: 0.25, y: 0.9, h: 0.6, past: true, foot: 0.03 }], [{ x: 0.75, y: 0.5, h: 0.6 }]], inside = [[{ x: 0.25, y: 0.9, h: 0.6 }], [{ x: 0.75, y: 0.5, h: 0.6 }]];
    const see = (id: number, people: unknown, square: unknown) => call("POST", "/api/agent/clip-framing", { clipId: id, seen: { width: 1280, height: 720, cuts: false, people }, auto: { square } });
    const worker = async (id: number) => framing.framingForWorker(await row(id));

    // Off until it's turned on: the page is told, nothing past the edge can be saved, and a place inside still can.
    await storage.setSetting("clip-past", ""); const c = await make(1), at = `/api/host/clips/${c.id}`; await see(c.id, P, inside);
    assert.equal((await call("GET", `${at}/source`)).body.past, false);
    const no = await call("PUT", `${at}/edit`, { frames: { square: over } }); assert.equal(no.status, 400); assert.deepEqual([no.body.part, no.body.shape], ["frames", "square"]); assert.match(no.body.message, /paused right now\. Nothing was changed/); assert.equal((await row(c.id)).editStatus, "");
    assert.equal((await call("PUT", `${at}/framing`, { shape: "square", view: "both", frames: over })).status, 409);
    assert.equal((await call("PUT", `${at}/edit`, { frames: { square: inside } })).status, 200); assert.deepEqual((await worker(c.id))?.square, inside); await done(c.id);
    for (const past of ["on", 3, [], [0], null]) assert.equal((await call("POST", "/api/admin/clip-thumbs", { past })).status, 400, JSON.stringify(past));

    // On for their account: saved as sent, and the worker, the page and the thumbnail all get it.
    const [mine] = await db.insert(s.personalStudios).values({ ownerEmail: ME, inviteToken: `past-${Math.random()}`, createdAt: "2099-01-01T00:00:00.000Z" } as never).returning();
    try {
      await call("POST", "/api/admin/clip-thumbs", { past: [mine.id + 1000] }); assert.equal((await call("GET", `${at}/source`)).body.past, false, "somebody else's");
      assert.deepEqual((await call("POST", "/api/admin/clip-thumbs", { past: [mine.id] })).body.past, [mine.id]); assert.deepEqual((await call("GET", "/api/admin/clip-thumbs")).body.past, [mine.id]); assert.equal((await call("GET", `${at}/source`)).body.past, true);
      assert.equal((await call("PUT", `${at}/edit`, { frames: { square: over } })).status, 200); assert.deepEqual((await worker(c.id))?.square, over); await done(c.id);
      assert.deepEqual((await call("GET", `${at}/source`)).body.framing.square.both, over); assert.deepEqual((await framing.framingFacts(await row(c.id))).set.square?.both, over);
      await framing.saveThumbFraming(c.id, "square", { frames: over });
      // Off again: drawn inside, and it's still there when it comes back on.
      await call("POST", "/api/admin/clip-thumbs", { past: false }); const facts = await framing.framingFacts(await row(c.id));
      assert.deepEqual((await worker(c.id))?.square, inside); assert.deepEqual((await call("GET", `${at}/source`)).body.framing.square.both, inside); assert.deepEqual([facts.set.square?.both, facts.thumbs.square.frames], [inside, inside]);
      await call("POST", "/api/admin/clip-thumbs", { past: true }); assert.deepEqual((await worker(c.id))?.square, over); assert.deepEqual((await framing.framingFacts(await row(c.id))).thumbs.square.frames, over);
    } finally { await db.delete(s.personalStudios).where(eq(s.personalStudios.id, mine.id)); await storage.setSetting("clip-past", ""); }

    // Zoomed out past the sides of an upright phone: its own switch, and neither one lets the other in.
    const o = await make(3), ot = `/api/host/clips/${o.id}`, wide = [[{ x: 0.25, y: 0.5, h: 1, out: true }], [{ x: 0.75, y: 0.5, h: 0.6 }]], plain = [[{ x: 0.25, y: 0.5, h: 1 }], [{ x: 0.75, y: 0.5, h: 0.6 }]], two = [[{ x: 0.25, y: 0.5, h: 1, past: true, out: true }], [{ x: 0.75, y: 0.5, h: 0.6 }]]; await see(o.id, P, inside);
    try {
      await storage.setSetting("clip-out", ""); await storage.setSetting("clip-past", "on"); assert.equal((await call("GET", `${ot}/source`)).body.out, false); assert.equal((await call("GET", "/api/admin/clip-thumbs")).body.out, false);
      const paused = await call("PUT", `${ot}/edit`, { frames: { square: wide } }); assert.deepEqual([paused.status, paused.body.part, paused.body.shape], [400, "frames", "square"]); assert.match(paused.body.message, /^Zooming out.*Nothing was changed/); assert.equal((await call("PUT", `${ot}/framing`, { shape: "square", view: "both", frames: wide })).status, 409); assert.equal((await row(o.id)).editStatus, "");
      assert.equal((await call("POST", "/api/admin/clip-thumbs", { out: "on" })).status, 400); assert.equal((await call("POST", "/api/admin/clip-thumbs", { out: true })).body.out, true); assert.equal((await call("GET", `${ot}/source`)).body.out, true);
      assert.equal((await call("PUT", `${ot}/edit`, { frames: { square: wide } })).status, 200); assert.deepEqual((await worker(o.id))?.square, wide); await done(o.id);
      await call("POST", "/api/admin/clip-thumbs", { out: false }); assert.deepEqual((await worker(o.id))?.square, plain); await call("POST", "/api/admin/clip-thumbs", { out: true }); assert.deepEqual((await worker(o.id))?.square, wide);
      assert.equal((await call("PUT", `${ot}/edit`, { frames: { square: two } })).status, 200); await done(o.id); await storage.setSetting("clip-past", ""); assert.deepEqual((await worker(o.id))?.square, wide, "Move off alone"); assert.equal((await call("PUT", `${ot}/edit`, { frames: { vertical: two } })).status, 400);
    } finally { await storage.setSetting("clip-out", ""); await storage.setSetting("clip-past", ""); }

    // "Both people" picked now: the worker is told, and when it finds one, the clip is what it was, with the reason.
    const d = await make(2), dt = `/api/host/clips/${d.id}`; await db.update(s.clips).set({ editLayout: "single" }).where(eq(s.clips.id, d.id)); await see(d.id, null, [inside[0]]);
    assert.equal((await call("PUT", `${dt}/edit`, { view: "both" })).status, 200); assert.equal((await worker(d.id))?.bothAsked, true); assert.equal((await row(d.id)).editLayout, "both");
    // It failed for another reason and was asked for again: still the layout from before.
    await db.update(s.clips).set({ editStatus: "failed" }).where(eq(s.clips.id, d.id)); assert.equal((await call("PUT", `${dt}/edit`, { view: "both", title: "Again" })).status, 200);
    assert.match((await call("POST", "/api/agent/clip-framing", { clipId: d.id, notTwo: true })).body.message, /only find one person/); await done(d.id);
    assert.equal((await row(d.id)).editLayout, "single"); assert.match((await call("GET", `${dt}/source`)).body.why, /stays as it was/); assert.equal((await worker(d.id))?.bothAsked, undefined);
    // Two found: the reason goes, and a later change to the words isn't held up by an old pick.
    await call("PUT", `${dt}/edit`, { view: "both" }); await see(d.id, P, inside); await done(d.id); assert.equal((await call("GET", `${dt}/source`)).body.why, null);
    await call("PUT", `${dt}/edit`, { title: "New words" }); assert.equal((await worker(d.id))?.bothAsked, undefined); await done(d.id);

    // The names that were corrected, only when they're said in this clip.
    const said = async (id: number) => (await call("GET", `/api/agent/clip-words?clipId=${id}`)).body;
    await db.update(s.recordings).set({ transcriptJson: JSON.stringify([[90, 99, "A", "Before it, Zavlin spoke."], [101, 110, "A", "Then Zavlynn came in"], [110, 120, "B", "and we sat down."], [205, 210, "A", "Nobody by name here."]]) }).where(eq(s.recordings.id, rec.id));
    assert.deepEqual(await said(c.id), { said: "", names: [] }, "nothing corrected");
    await storage.setSetting(`namefix:${rec.id}`, JSON.stringify({ to: "Zavlin", from: ["Zavlynn"] }));
    try { assert.deepEqual(await said(c.id), { said: "Then Zavlin came in and we sat down.", names: ["Zavlin"] }); assert.deepEqual(await said(d.id), { said: "", names: [] }); assert.equal((await call("GET", "/api/agent/clip-words?clipId=x")).status, 404); }
    finally { await db.execute(sql`delete from site_settings where key = ${`namefix:${rec.id}`}`); }

    // The words of a clip, kept for when it's made again: by its number or by its seconds, never for another file, and gone with the clip.
    const w1 = { from: 100, to: 130, words: [["Hold", 101, 101.4], ["fast", 101.5, 102]] }, keep = (body: unknown) => call("POST", "/api/agent/clip-words", body);
    assert.equal((await said(c.id)).words, undefined); assert.equal((await keep({ clipId: c.id, words: w1 })).status, 200); assert.deepEqual((await said(c.id)).words, w1); assert.equal((await said(d.id)).words, undefined);
    const w2 = { from: 200, to: 230, words: [["Stand", 201, 201.4]] }; assert.equal((await keep({ recordingId: rec.id, startSec: 200, endSec: 230, words: w2 })).status, 200); assert.deepEqual((await said(d.id)).words, w2);
    for (const [body, status] of [[{ clipId: c.id }, 400], [{ clipId: c.id, words: { ...w1, words: [["x", "1", 2]] } }, 400], [{ clipId: 2 ** 31, words: w1 }, 404], [{ recordingId: rec.id, startSec: 5, endSec: 9, words: w1 }, 404]] as const) assert.equal((await keep(body)).status, status, JSON.stringify(body));
    assert.deepEqual((await said(c.id)).words, w1, "a refused one changes nothing"); assert.deepEqual((await framing.rowsOf(c.id)).filter((r) => r.kind === "words").length, 1);
    await db.update(s.recordings).set({ url: "https://example.com/new.mp4" }).where(eq(s.recordings.id, rec.id)); assert.equal((await said(c.id)).words, undefined, "another file"); await db.update(s.recordings).set({ url: "https://example.com/r.mp4" }).where(eq(s.recordings.id, rec.id)); assert.deepEqual((await said(c.id)).words, w1);
    await db.delete(s.clips).where(eq(s.clips.id, d.id)); await keep({ clipId: c.id, words: w1 }); assert.deepEqual((await framing.rowsOf(d.id)).filter((r) => r.kind === "words"), []); assert.deepEqual((await said(c.id)).words, w1); await db.execute(sql`delete from clip_framing where clip_id = ${d.id}`);
    // One camera's place past the edge (server/cameraViews.ts): drawn inside it while that's paused.
    const { placesNow } = await import("../server/cameraViews.js"), cam = [{ kind: "cam", shape: "square", view: "c2", value: JSON.stringify({ x: 0.1, y: 0.5, h: 0.6, past: true }), updated_at: "" }] as never;
    await storage.setSetting("clip-past", ""); assert.equal((await placesNow(cam, "somebody@example.com")).square!.c2.past, undefined); await storage.setSetting("clip-past", "on"); assert.equal((await placesNow(cam, "somebody@example.com")).square!.c2.past, true);
  } finally { await wipe(); await storage.setSetting("clip-past", ""); server.close(); }
});
