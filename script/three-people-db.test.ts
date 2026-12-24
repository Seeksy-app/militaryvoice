// Clips with three people through the real calls: what the page is sent, one save, what the worker gets, and what it reports back.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/three-people-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("three people, there and back", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, framing = await import("../server/clipFraming.js"), { registerClipEdit } = await import("../server/clipEdit.js"), { registerClipThumbs } = await import("../server/clipThumbs.js"), { withPictures } = await import("../server/clipPictures.js"), session = await import("../server/session.js");
  const app = express(), open = (_q: unknown, _r: unknown, next: () => void) => next(), deps = { showName: async () => "Morning Muster" }, ME = "three-people@example.com";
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
    const P = [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0.25, y: 0.5, w: 0.5, h: 0.5 }], F = P.map((p) => [{ x: p.x + 0.25, y: p.y + 0.25, h: 0.4 }]), seen = (people: unknown) => ({ width: 1280, height: 720, cuts: false, people });

    // The switch: off until somebody turns it on, and the worker and the page both hear it.
    await storage.setSetting("clip-three", ""); const before3 = await make(8), url3 = `/api/host/clips/${before3.id}`;
    assert.equal((await call("GET", "/api/agent/clip-three")).body.on, false); assert.equal((await call("GET", `${url3}/source`)).body.three, false);
    for (const x of [{ view: "all" }, { view: "both", pair: [0, 1] }]) { const no = await call("PUT", `${url3}/edit`, x); assert.equal(no.status, 400); assert.equal(no.body.part, "view"); assert.match(no.body.message, /paused right now/); }
    assert.equal((await row(before3.id)).editStatus, "");
    assert.equal((await call("POST", "/api/admin/clip-thumbs", { three: true })).body.three, true); assert.equal((await call("GET", "/api/agent/clip-three")).body.on, true); assert.equal((await call("GET", `${url3}/source`)).body.three, true); assert.equal((await call("GET", "/api/admin/clip-thumbs")).body.three, true);
    // Only for some accounts: theirs, not the next one's, and never when we can't tell whose it is.
    const [mine] = await db.insert(s.personalStudios).values({ ownerEmail: ME.toLowerCase(), inviteToken: `three-${Math.random()}`, createdAt: "2099-01-01T00:00:00.000Z" } as never).returning(), ask = async (q: string) => (await call("GET", `/api/agent/clip-three${q}`)).body.on;
    try {
      assert.deepEqual((await call("POST", "/api/admin/clip-thumbs", { three: [mine.id + 1000] })).body.three, [mine.id + 1000]); assert.equal(await ask(`?recordingId=${before3.recordingId}`), false); assert.equal((await call("GET", `${url3}/source`)).body.three, false); assert.equal((await call("PUT", `${url3}/edit`, { view: "all" })).status, 400);
      await call("POST", "/api/admin/clip-thumbs", { three: [mine.id, mine.id + 1000] }); assert.equal(await ask(`?recordingId=${before3.recordingId}`), true); assert.equal((await call("GET", `${url3}/source`)).body.three, true);
      for (const q of ["", "?recordingId=x", "?recordingId=2000000000"]) assert.equal(await ask(q), false, q);
      for (const three of ["on", 3, [], [0], ["13"], null]) assert.equal((await call("POST", "/api/admin/clip-thumbs", { three })).status, 400, JSON.stringify(three));
    } finally { await db.delete(s.personalStudios).where(eq(s.personalStudios.id, mine.id)); }
    await call("POST", "/api/admin/clip-thumbs", { three: true });
    // A clip that shows two of three, changed while it's off: the video and the choice stay, with the reason.
    await call("POST", "/api/agent/clip-framing", { clipId: before3.id, seen: seen(P), auto: { square: F }, all: { square: F } }); await call("PUT", `${url3}/edit`, { view: "both", pair: [1, 2] });
    assert.match((await call("POST", "/api/agent/clip-framing", { clipId: before3.id, notThree: true, off: true })).body.message, /paused right now/); await done(before3.id);
    const held = (await call("GET", `${url3}/source`)).body; assert.match(held.why, /stays as it was/); assert.deepEqual([held.view, held.pair], ["both", [1, 2]]);

    // A new clip: the worker found three. Everyone shows without anybody choosing.
    const c = await make(1), at = `/api/host/clips/${c.id}`;
    assert.equal((await call("GET", `${at}/source`)).body.view, null, "nothing known yet");
    assert.equal((await call("POST", "/api/agent/clip-framing", { clipId: c.id, seen: seen(P), auto: { vertical: F, square: F }, all: { vertical: F, square: F } })).status, 200);
    let got = (await call("GET", `${at}/source`)).body;
    assert.equal(got.view, "all"); assert.equal(got.pair, null); assert.equal(got.people.length, 3); assert.equal(got.auto.vertical.all.length, 3);
    assert.equal((await withPictures([await row(c.id)]))[0].view, "all", "and in the list");

    // Two of them, placed by hand.
    const two = { view: "both", pair: [0, 2], frames: { square: [F[0], F[2]] } };
    assert.equal((await call("PUT", `${at}/edit`, { view: "both" })).body.part, "view");
    assert.deepEqual((await call("PUT", `${at}/edit`, two)).body, { ok: true, remaking: true });
    let r = await row(c.id); assert.equal(r.editLayout, "both"); assert.equal(r.editStatus, "queued"); assert.equal(r.editShapes, "", "every shape");
    let w = await framing.framingForWorker(r); assert.deepEqual(w, { square: [F[0], F[2]], people: P, who: [0, 2], asked: true });
    await done(c.id); await wait();
    await call("POST", "/api/agent/clip-framing", { clipId: c.id, seen: seen(P), auto: { square: [F[0], F[2]], vertical: [F[0], F[2]] }, pair: [0, 2], all: { square: F, vertical: F } });
    // Two of them show: the one nobody looked at keeps the place we found before, and the two who show get their new one.
    { const rough = P.map((p) => [{ x: p.x + 0.25, y: p.y + 0.25, h: 0.5 }]), moved = F.map(([f]) => [{ ...f, h: 0.35 }]), k = await make(12), tell = (body: object) => call("POST", "/api/agent/clip-framing", { clipId: k.id, seen: seen(P), ...body }), ours = async () => (await call("GET", `/api/host/clips/${k.id}/source`)).body.auto.square.all;
      await tell({ auto: { square: F }, all: { square: F } }); await tell({ auto: { square: [moved[0], moved[2]] }, pair: [0, 2], all: { square: [moved[0], rough[1], moved[2]] } }); assert.deepEqual(await ours(), [moved[0], F[1], moved[2]]);
      await tell({ auto: { square: [moved[1]] }, all: { square: rough } }); assert.deepEqual(await ours(), [moved[0], F[1], moved[2]], "one shows: all three stay");
      await tell({ auto: { square: rough }, all: { square: rough } }); assert.deepEqual(await ours(), rough, "everyone shows: what was just seen"); await db.delete(s.clips).where(eq(s.clips.id, k.id)); }
    got = (await call("GET", `${at}/source`)).body;
    assert.deepEqual([got.view, got.pair], ["both", [0, 2]]); assert.deepEqual(got.framing.square, { "both:0,2": [F[0], F[2]] }); assert.deepEqual(Object.keys(got.auto.square).sort(), ["all", "both:0,2"]);
    assert.deepEqual((await call("PUT", `${at}/edit`, two)).body, { ok: true, remaking: false }, "the same again is no change");

    // Another two, and back: the first two's framing is still there, and never used for the others.
    await call("PUT", `${at}/edit`, { view: "both", pair: [1, 2] }); w = await framing.framingForWorker(await row(c.id)); assert.deepEqual(w, { people: P, who: [1, 2], asked: true }); await done(c.id);
    await call("PUT", `${at}/edit`, { view: "both", pair: [0, 2] }); assert.deepEqual((await framing.framingForWorker(await row(c.id)))!.square, [F[0], F[2]]); await done(c.id);
    // Only the framing of the two: just that shape, under their name.
    assert.equal((await call("PUT", `${at}/edit`, { frames: { vertical: [F[0], F[2]] } })).body.remaking, true); r = await row(c.id); assert.equal(r.editShapes, "only:vertical"); await done(c.id);
    // One person, then everyone.
    await call("PUT", `${at}/edit`, { view: "speaker" }); assert.equal((await row(c.id)).editLayout, "single"); assert.equal((await call("GET", `${at}/source`)).body.view, "speaker"); await done(c.id);
    await call("PUT", `${at}/edit`, { view: "all" }); got = (await call("GET", `${at}/source`)).body; assert.deepEqual([got.view, got.pair], ["all", null]); await done(c.id);

    // A clip from before this, three of them found by the page: taken, and dropped again when the worker isn't sure.
    const old = await make(2);
    assert.equal((await call("PUT", `/api/host/clips/${old.id}/edit`, { view: "all" })).body.remaking, true);
    assert.equal((await call("GET", `/api/host/clips/${old.id}/source`)).body.view, "all"); assert.deepEqual((await framing.framingForWorker(await row(old.id)))!.who, [0, 1, 2]);
    await done(old.id); await wait(); await call("POST", "/api/agent/clip-framing", { clipId: old.id, seen: seen(null), auto: { square: [F[0]] } });
    assert.notEqual((await call("GET", `/api/host/clips/${old.id}/source`)).body.view, "all"); assert.equal((await framing.framingForWorker(await row(old.id))), undefined);

    // Asked for on another old one, and the worker isn't sure: the clip stays as it was, with the reason, and nothing is stuck.
    for (const [layout, body, n] of [["", { view: "all", title: "New words" }, 5], ["single", { view: "both", pair: [1, 2] }, 6]] as const) {
      const unsure = await make(n), url = `/api/host/clips/${unsure.id}`; await db.update(s.clips).set({ editLayout: layout }).where(eq(s.clips.id, unsure.id));
      const before = (await call("GET", `${url}/source`)).body; assert.equal(before.why, null);
      assert.equal((await call("PUT", `${url}/edit`, body)).body.remaking, true); assert.equal((await framing.framingForWorker(await row(unsure.id)))!.asked, true);
      const said = (await call("POST", "/api/agent/clip-framing", { clipId: unsure.id, notThree: true })).body; assert.match(said.message, /couldn't find all three people.*stays as it was/);
      await db.update(s.clips).set({ editStatus: "failed" }).where(eq(s.clips.id, unsure.id));
      const after = (await call("GET", `${url}/source`)).body; assert.equal(after.why, said.message); assert.equal(after.view, before.view); assert.equal(after.pair, before.pair); assert.equal((await row(unsure.id)).editLayout, layout); assert.equal((await row(unsure.id)).verticalUrl, "v");
      // Update again: made the way it would have been, and the reason goes once it's in.
      assert.equal((await call("PUT", `${url}/edit`, {})).body.remaking, true); assert.equal((await framing.framingForWorker(await row(unsure.id)))?.asked, undefined); await done(unsure.id);
      await call("POST", "/api/agent/clip-framing", { clipId: unsure.id, seen: seen(null), auto: { square: [F[0]] } }); assert.equal((await call("GET", `${url}/source`)).body.why, null);
    }
    // One person or two can be picked on an old one too.
    const pick = await make(7); assert.equal((await call("PUT", `/api/host/clips/${pick.id}/edit`, { view: "speaker", frames: { vertical: [F[1]] } })).body.remaking, true); assert.equal((await row(pick.id)).editLayout, "single"); assert.deepEqual((await framing.framingForWorker(await row(pick.id)))!.vertical, [F[1]]); await done(pick.id);
    await call("PUT", `/api/host/clips/${pick.id}/edit`, { view: "both", pair: [0, 1] }); assert.deepEqual((await call("GET", `/api/host/clips/${pick.id}/source`)).body.pair, [0, 1]); await done(pick.id);

    // Two people in the recording, one on screen when the clip was made: the thumbnail goes by the video.
    await db.update(s.recordings).set({ layoutSuggestion: JSON.stringify({ status: "done", people: 2 }) } as never).where(eq(s.recordings.id, rec.id));
    const lone = await make(3), pair = await make(4), claim = async () => { await call("POST", "/api/admin/clip-thumbs", { clipIds: [lone.id, pair.id, c.id] }); const out: Record<number, any> = {}; for (let i = 0; i < 3; i++) { const j = (await call("POST", "/api/agent/clip-thumbs/claim", {})).body.job; if (j) out[j.clipId] = j; } return out; };
    await call("POST", "/api/agent/clip-framing", { clipId: lone.id, seen: seen(null), auto: { square: [F[0]], vertical: [F[0]] } });
    await call("POST", "/api/agent/clip-framing", { clipId: pair.id, seen: seen(P.slice(0, 2)), auto: { square: F.slice(0, 2), vertical: F.slice(0, 2) } });
    got = (await call("GET", `/api/host/clips/${pair.id}/source`)).body; assert.equal(got.view, "both"); assert.ok(!("pair" in got), "two people: what the page gets is as it was"); assert.deepEqual(Object.keys(got.auto.square), ["both"]);
    const jobs = await claim();
    assert.deepEqual([jobs[lone.id].view, jobs[lone.id].auto.square.length], ["speaker", 1]); assert.deepEqual([jobs[pair.id].view, jobs[pair.id].auto.square.length, "pair" in jobs[pair.id]], ["both", 2, false]); assert.deepEqual([jobs[c.id].view, jobs[c.id].people.length], ["all", 3]);
  } finally { await storage.setSetting("clip-three", ""); await wipe(); server.close(); }
});
