// Media is per studio (Andrew via PM, 25 Dec 2026): deleting a file takes it out of the open studio only; its record goes when no
// saved studio or slide deck uses it. Made-up account only.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/studio-media-db.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("Studio media: deleting is per studio", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm");
  const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  assert.equal(rows(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, session = await import("../server/session.js"), { registerStudioSetups } = await import("../server/studioSetups.js"), { registerRoomKit } = await import("../server/roomKit.js");
  const app = express(), ME = `media-${Date.now()}@example.com`; app.use(express.json()); registerRoomKit(app, session.requireHostSession); registerStudioSetups(app, session.requireHostSession, session.requireHostSession);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, c = session.shortHostSession(ME, 600_000), cookie = c.includes("=") ? c.split(";")[0] : `mv_host_session=${c}`;
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json().catch(() => null)) as any }; };
  const studio = Number(rows(await db.execute(sql`insert into personal_studios (owner_email, invite_token, created_at) values (${ME}, ${`m-${Math.random()}`}, '2026-12-01') returning id`))[0].id);
  const SET = "/api/host/my-studio/setups", LOOK = "/api/host/room/look", id = (n: string) => `${n}${studio}`.padEnd(16, "x");
  const clip = id("clip"), extra = id("extra"), slide = id("slide");
  const has = async (a: string) => rows(await db.execute(sql`select 1 from room_assets where id=${a}`)).length === 1, clips = async () => (await call("GET", LOOK)).body.look.videos.map((v: any) => v.asset.id);
  try {
    await call("GET", LOOK);
    for (const [a, kind] of [[clip, "video"], [extra, "video"], [slide, "photo"]]) await db.execute(sql`insert into room_assets (id, studio_id, kind, name, storage_key, created_at) values (${a}, ${studio}, ${kind}, ${a}, ${`show-assets/${a}`}, '2026-12-01')`);
    // Studio A has both clips; B is a copy of A.
    await call("POST", `${SET}/fresh`, { template: "interview" });
    const cur = (await call("GET", LOOK)).body.look; assert.equal((await call("PUT", LOOK, { rev: cur.rev, look: { ...cur, videos: [{ asset: { id: clip }, role: "", loop: false }, { asset: { id: extra }, role: "", loop: false }] } })).status, 200);
    const A = (await call("GET", SET)).body.current.id, B = (await call("POST", `${SET}/${A}/duplicate`)).body.setup.id;
    // Deleted in A: gone from A, still in B.
    assert.equal((await call("DELETE", `/api/host/room/assets/${clip}`)).status, 200); assert.deepEqual(await clips(), [extra]); assert.ok(await has(clip), "B still uses it");
    await call("POST", `${SET}/${B}/use`); assert.deepEqual(await clips(), [clip, extra], "B kept it");
    // The last studio that has it: now the record goes.
    assert.equal((await call("DELETE", `/api/host/room/assets/${clip}`)).status, 200); assert.deepEqual(await clips(), [extra]); assert.equal(await has(clip), false);
    await call("POST", `${SET}/${A}/use`); assert.deepEqual(await clips(), [extra]);
    // A file only a slide deck uses stays.
    await db.execute(sql`insert into site_settings (key, value) values (${`studio-deck:${studio}`}, ${JSON.stringify({ name: "d", ids: [slide] })})`);
    assert.equal((await call("DELETE", `/api/host/room/assets/${slide}`)).status, 200); assert.ok(await has(slide));
    assert.equal((await call("DELETE", `/api/host/room/assets/nothing-here`)).status, 404);
    // Add to all studios: every saved one gets it once, set as it is in the open one; a full list is counted and left alone.
    const add = (a: string) => call("POST", `/api/host/room/assets/${a}/all-studios`), jingle = id("jingle"), logo = id("logo");
    for (const [a, kind] of [[jingle, "video"], [logo, "logo"]]) await db.execute(sql`insert into room_assets (id, studio_id, kind, name, storage_key, created_at) values (${a}, ${studio}, ${kind}, ${a}, ${`show-assets/${a}`}, '2026-12-01')`);
    let open = (await call("GET", LOOK)).body.look; await call("PUT", LOOK, { rev: open.rev, look: { ...open, videos: [...open.videos, { asset: { id: jingle }, role: "outro", loop: true }] } });
    const key = `studio-setups:${studio}`, read = async () => JSON.parse(String(rows(await db.execute(sql`select value from site_settings where key=${key}`))[0].value)) as any[];
    const full = await read(), one = full.find((x) => x.id === B);
    await db.execute(sql`update site_settings set value=${JSON.stringify([...full, { ...one, id: "full", name: "Full", look: { ...one.look, videos: Array.from({ length: 12 }, () => one.look.videos[0]) } }, { ...one, id: "kept", name: "Before", auto: true, look: { ...one.look, videos: [] } }])} where key=${key}`);
    assert.equal((await call("GET", SET)).body.studioCount, 3, "the kept copy isn't one");
    assert.deepEqual((await add(jingle)).body, { studios: 3, added: 1, full: 1 });
    const after = await read(), of = (sid: string) => after.find((x) => x.id === sid).look.videos.filter((v: any) => v.asset.id === jingle);
    for (const sid of [A, B]) assert.deepEqual(of(sid).map((v: any) => [v.role, v.loop]), [["outro", true]], sid);
    assert.equal(of("kept").length, 0); assert.equal(of("full").length, 0);
    assert.deepEqual((await add(jingle)).body, { studios: 3, added: 0, full: 1 }, "never twice"); assert.equal((await clips()).filter((c: string) => c === jingle).length, 1);
    // A logo goes on every list and nobody's picked logo changes.
    assert.deepEqual((await add(logo)).body, { studios: 3, added: 3, full: 0 }); open = (await call("GET", LOOK)).body.look; assert.equal(open.logo, null); assert.deepEqual(open.logos.map((x: any) => x.id), [logo]);
    // Another account's file, and a scene picture.
    assert.equal((await add(id("nobody"))).status, 404); const pic = id("pic"); await db.execute(sql`insert into room_assets (id, studio_id, kind, name, storage_key, created_at) values (${pic}, ${studio}, 'photo', 'p', 'show-assets/p', '2026-12-01')`); assert.equal((await add(pic)).status, 400);
  } finally {
    await db.execute(sql`delete from room_assets where studio_id=${studio}`); await db.execute(sql`delete from room_looks where studio_id=${studio}`); await db.execute(sql`delete from site_settings where key like ${`%:${studio}`} or key like ${`%:${studio}:%`}`); await db.execute(sql`delete from personal_studios where id=${studio}`); server.close();
  }
});
