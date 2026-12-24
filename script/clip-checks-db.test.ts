// The finished-clip check on the site's side (server/clipChecks.ts): the switches, what is never touched, putting a better video in and back.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/clip-checks-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("the finished-clip check, through the real calls", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, framing = await import("../server/clipFraming.js"), { registerClipThumbs } = await import("../server/clipThumbs.js");
  const app = express(), open = (_q: unknown, _r: unknown, next: () => void) => next(), ME = "clip-checks@example.com", OUT = "https://files.example/clips/";
  app.use(express.json({ limit: "5mb" })); registerClipThumbs(app, open as never, open as never, { showName: async () => "Morning Muster" });
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json()) as any }; };
  const admin = (body: unknown) => call("POST", "/api/admin/clip-checks", body), start = (body: unknown) => call("POST", "/api/agent/clip-checks/start", body), list = async (id: number) => (await call("GET", `/api/admin/clip-checks?ids=${id}`)).body;
  const off = async () => { await storage.setSetting("clip-check-watch", ""); await storage.setSetting("clip-check-fix", ""); };
  await framing.ensureFraming(); await off(); await call("GET", "/api/admin/clip-checks");
  const wipe = async () => { for (const c of await db.select({ id: s.clips.id }).from(s.clips).where(eq(s.clips.email, ME))) { await db.execute(sql`delete from clip_framing where clip_id = ${c.id}`); await db.execute(sql`delete from clip_checks where clip_id = ${c.id}`); await db.execute(sql`delete from clip_pictures where clip_id = ${c.id}`); } await db.delete(s.clips).where(eq(s.clips.email, ME)); await db.delete(s.recordings).where(eq(s.recordings.email, ME)); await db.delete(s.personalStudios).where(eq(s.personalStudios.ownerEmail, ME)); };
  await wipe();
  try {
    const [mine] = await db.insert(s.personalStudios).values({ ownerEmail: ME, inviteToken: `check-${Math.random()}`, createdAt: "2099-01-01T00:00:00.000Z" } as never).returning();
    const [rec] = await db.insert(s.recordings).values({ eventId: 1, studioId: 1, email: ME, egressId: `check-test-${Math.random()}`, startedAt: new Date().toISOString(), url: "https://example.com/r.mp4", durationSec: 900 } as never).returning();
    let n = 0; const make = async (over: Record<string, unknown> = {}) => { n++; return (await db.insert(s.clips).values({ recordingId: rec.id, eventId: 1, email: ME, title: `Clip ${n}`, startSec: n * 100, endSec: n * 100 + 30, url: `${OUT}w${n}.mp4`, verticalUrl: `${OUT}v${n}.mp4`, squareUrl: `${OUT}s${n}.mp4`, createdAt: new Date().toISOString(), ...over } as never).returning())[0]; }, row = async (id: number) => (await storage.getClip(id))!;
    const bad = { head: 2, words: 0, small: 0, bars: false, person: false, at: [3, 7], seen: 8 }, good = { ...bad, head: 0, at: [] };
    const done = (id: number, st: { claim: string; look: string }, over: Record<string, unknown> = {}) => call("POST", `/api/agent/clip-checks/${id}/done`, { claim: st.claim, look: st.look, ms: 12_000, costUsd: 0.02, asks: 3, before: { square: bad, vertical: good }, after: { square: good }, better: ["square"], note: "square: better", urls: { square: `${OUT}s-new.mp4` }, ...over });

    // Off until somebody turns it on: the worker is told so, and nothing is written.
    const c = await make(); assert.deepEqual((await start({ clipId: c.id })).body, { mode: "off" }); assert.equal((await list(c.id)).clips.length, 0);
    for (const v of ["on", 3, [], [0], null]) assert.equal((await admin({ watch: v })).status, 400, JSON.stringify(v));
    await admin({ watch: [mine.id + 1000] }); assert.equal((await start({ clipId: c.id })).body.mode, "off", "somebody else's");

    // Watch: found by its seconds too. Whatever the worker sends, the clip's video stays.
    assert.deepEqual((await admin({ watch: [mine.id] })).body.watch, [mine.id]); const w = (await start({ recordingId: rec.id, startSec: c.startSec, endSec: c.endSec })).body; assert.deepEqual([w.mode, w.clipId], ["watch", c.id]);
    assert.equal((await done(c.id, { ...w, claim: "not mine" })).status, 404); assert.deepEqual((await done(c.id, w)).body.put, []); assert.equal((await row(c.id)).squareUrl, c.squareUrl); assert.equal((await done(c.id, w)).status, 404, "only once");
    let l = await list(c.id); assert.deepEqual([l.card.clips, l.card.before.headCut, l.card.after.headCut, l.card.centsPerClip, l.card.secondsPerClip], [1, 1, 0, 2, 12]); assert.deepEqual([l.clips[0].status, l.clips[0].costUsd], ["done", 0.02]);
    assert.deepEqual((await admin({ mark: c.id, wrong: ["square", "x"] })).body.wrong, ["square"]); assert.equal((await list(c.id)).card.wrongAlarms, 1); assert.equal((await admin({ mark: 0 })).status, 404);

    // Fix: the better one goes in, only that shape, with no edit marked and nothing to pay. And back again.
    await admin({ fix: [mine.id] }); const d = await make(), f = (await start({ clipId: d.id })).body; assert.equal(f.mode, "fix"); assert.deepEqual((await done(d.id, f)).body.put, ["square"]);
    let now = await row(d.id); assert.deepEqual([now.squareUrl, now.verticalUrl, now.url, now.editStatus, now.editAt, now.title], [`${OUT}s-new.mp4`, d.verticalUrl, d.url, "", "", d.title]);
    assert.deepEqual((await admin({ undo: d.id })).body.back, ["square"]); assert.equal((await row(d.id)).squareUrl, d.squareUrl); assert.equal((await admin({ undo: d.id })).status, 404);

    // The fix is remembered for their next change, by shape, only for the clip as it was cut; and forgotten with an undo.
    const kept = async (id: number) => (await call("GET", `/api/agent/clip-checks/${id}/kept`)).body.kept, auto = async (id: number) => (await db.execute(sql`select value from clip_framing where clip_id = ${id} and kind = 'auto' and shape = 'square'`) as unknown as { value: string }[]).map((r) => JSON.parse(r.value)[0][0].h);
    const fr = (h: number) => [[{ x: 0.1, y: 0.1, h }]], how = { kind: "one", src: { w: 1280, h: 720 }, geo: { focus: { x: 1, y: 2, w: 3, h: 4 } } }, k = await make(); assert.deepEqual(await kept(k.id), {});
    await db.execute(sql`insert into clip_framing (clip_id, kind, shape, view, value, updated_at) values (${k.id}, 'auto', 'square', 'speaker', ${JSON.stringify(fr(0.3))}, 'x')`); assert.deepEqual(await auto(k.id), [0.3]);
    const ks = (await start({ clipId: k.id })).body; assert.equal(ks.mode, "fix"); assert.deepEqual((await done(k.id, ks, { kept: { square: { ...how, auto: fr(0.4) }, vertical: how } })).body.put, ["square"]);
    assert.deepEqual([await kept(k.id), await auto(k.id)], [{ square: how }, [0.4]], "only what was put in, and the page starts from it");
    for (const [over, back] of [[{ startSec: k.startSec + 1 }, { startSec: k.startSec }], [{ editLayout: "single" }, { editLayout: "" }]]) { await db.update(s.clips).set(over).where(eq(s.clips.id, k.id)); assert.deepEqual(await kept(k.id), {}); await db.update(s.clips).set(back).where(eq(s.clips.id, k.id)); }
    await db.update(s.clips).set({ title: "New words", editAt: "2026-12-24T00:00:00Z", squareUrl: `${OUT}s-theirs.mp4` }).where(eq(s.clips.id, k.id)); assert.deepEqual(await kept(k.id), { square: how }, "an update keeps it");
    const un = (await admin({ undo: k.id })).body; assert.deepEqual([un.back, un.forgot, await kept(k.id), await auto(k.id), (await row(k.id)).squareUrl], [[], ["square"], {}, [0.3], `${OUT}s-theirs.mp4`], "their newer video stays"); assert.equal((await admin({ undo: k.id })).status, 404);
    // Looked at only: nothing to remember.
    const seen = await make(), ss = (await start({ clipId: seen.id, edited: true })).body; await done(seen.id, ss, { kept: { square: how } }); assert.deepEqual(await kept(seen.id), {});

    // Out of time after the first look: what it saw and how long each step took are kept, and it isn't a failure.
    const part = await make(), ps = (await start({ clipId: part.id, edited: true })).body; await done(part.id, ps, { after: {}, better: [], urls: {}, error: "took more than 90 seconds; what was done by then is kept", steps: "square-1 look 21s, square draw NOT DONE after 40s" });
    const pl = (await list(part.id)).clips[0]; assert.deepEqual([pl.status, pl.before.square.head, pl.steps, /90 seconds/.test(pl.error)], ["done", bad.head, "square-1 look 21s, square draw NOT DONE after 40s", true]);

    // Never on a clip its podcaster has touched, in any way; and an edit is only ever looked at.
    assert.equal((await start({ clipId: (await make()).id, edited: true })).body.mode, "watch");
    for (const over of [{ editAt: "2026-12-24T00:00:00Z" }, { captionStyle: '{"scale":1,"pos":0.5}' }, { editLayout: "single" }, { editStatus: "queued" }]) assert.equal((await start({ clipId: (await make(over)).id })).body.mode, "watch", JSON.stringify(over));
    const placed = await make(); await db.execute(sql`insert into clip_framing (clip_id, kind, shape, view, value, updated_at) values (${placed.id}, 'video', 'square', 'speaker', '[]', 'x')`); assert.equal((await start({ clipId: placed.id })).body.mode, "watch");
    const pictured = await make(); await db.insert(s.clipPictures).values({ clipId: pictured.id, shape: "square", by: "host", key: "k", at: "[0]", startSec: 0, look: "l", updatedAt: "x" } as never); assert.equal((await start({ clipId: pictured.id })).body.mode, "watch");
    // Touched while we were at it, switched off meanwhile, or a file that isn't ours: the video stays.
    for (const spoil of [async (id: number) => { await db.update(s.clips).set({ editStatus: "queued" }).where(eq(s.clips.id, id)); }, async (id: number) => { await db.update(s.clips).set({ title: "New words" }).where(eq(s.clips.id, id)); }, async () => { await admin({ fix: false }); }]) { await admin({ fix: [mine.id] }); const e = await make(), st = (await start({ clipId: e.id })).body; assert.equal(st.mode, "fix"); await spoil(e.id); assert.deepEqual((await done(e.id, st)).body.put, []); assert.equal((await row(e.id)).squareUrl, e.squareUrl); }
    await admin({ fix: [mine.id] }); for (const u of ["https://elsewhere.example/clips/a.mp4", `${OUT}a.exe`, 5, null, `${OUT}deeper/a.mp4`]) { const e = await make(), st = (await start({ clipId: e.id })).body; assert.deepEqual((await done(e.id, st, { urls: { square: u } })).body.put, [], String(u)); assert.equal((await row(e.id)).squareUrl, e.squareUrl); }

    // Clips an admin names: looked at as they are, or tried out. Never changed, on or off.
    await off(); const g = await make(); assert.equal((await admin({ clipIds: [] })).status, 400); assert.deepEqual((await admin({ clipIds: [g.id, 999_999_999] })).body.clips.map((x: { result: string }) => x.result), ["queued", "no such clip"]);
    const look = (await call("POST", "/api/agent/clip-checks/claim", {})).body.look; assert.deepEqual([look.clipId, look.len, look.files.square, look.people.square], [g.id, 30, g.squareUrl, 1]); assert.deepEqual((await done(g.id, look)).body.put, []); assert.equal((await row(g.id)).squareUrl, g.squareUrl);
    await admin({ clipIds: [g.id], tryOut: true }); const t = (await call("POST", "/api/agent/clip-checks/claim", {})).body; assert.deepEqual([t.job.recordingId, t.job.clipEdit.clipId, t.job.clipEdit.startSec, t.job.options.formats.length, t.job.clipEdit.subtitle], [rec.id, g.id, g.startSec, 3, "Morning Muster"]); await call("POST", `/api/agent/clip-checks/${g.id}/failed`, { claim: t.started.claim, error: "busy" }); l = await list(g.id); assert.deepEqual([l.clips[0].status, l.clips[0].error, (await row(g.id)).editStatus], ["failed", "busy", ""]);
    assert.deepEqual((await call("POST", "/api/agent/clip-checks/claim", {})).body, {});
    assert.ok(!JSON.stringify((await call("GET", "/api/admin/clip-checks")).body).includes(ME), "no address in the list");
  } finally { await off(); await wipe(); server.close(); }
});
