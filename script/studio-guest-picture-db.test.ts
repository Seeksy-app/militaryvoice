// The Studios page's list through the real call: a guest's picture on the studios tied to one, and nothing new on the rest.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/studio-guest-picture-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("Studios: the guest's picture on the studios tied to one", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm");
  const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  assert.equal(rows(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, session = await import("../server/session.js"), { registerStudioSetups } = await import("../server/studioSetups.js"), { registerGuestInvites } = await import("../server/guestInvites.js");
  const app = express(), ME = `studio-pic-${Date.now()}@example.com`, OTHER = `other-${ME}`; app.use(express.json()); registerGuestInvites(app, session.requireHostSession); registerStudioSetups(app, session.requireHostSession, session.requireHostSession);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, c = session.shortHostSession(ME, 600_000), cookie = c.includes("=") ? c.split(";")[0] : `mv_host_session=${c}`;
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json()) as any }; };
  const SET = "/api/host/my-studio/setups", pics = async () => Object.fromEntries((await call("GET", SET)).body.setups.map((x: any) => [x.id, x.guestPicture]));
  const studio = Number(rows(await db.execute(sql`insert into personal_studios (owner_email, invite_token, created_at) values (${ME}, ${`pic-${Math.random()}`}, '2026-12-01') returning id`))[0].id), recs: number[] = [];
  const invite = async (setup: string, h: number, photo: string, owner = ME) => Number(rows(await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, guest_name, when_iso, studio_setup, status, photo_key, created_at) values (${`p-${Math.random()}`}, ${owner}, 'g@example.com', 'Guest', ${new Date(Date.now() + h * 3600_000).toISOString()}, ${setup}, ${photo ? "answered" : "invited"}, ${photo}, '2026-12-01') returning id`))[0].id);
  try {
    await call("GET", "/api/host/guest-invites");
    await call("POST", `${SET}/fresh`, { template: "blank" }); await call("POST", `${SET}/fresh`, { template: "interview" });
    const ids = Object.keys(await pics()); assert.ok(ids.length >= 2, "two studios"); const [a, b] = ids;
    assert.deepEqual(Object.values(await pics()).filter(Boolean), [], "no guest: nothing");
    await invite(a, 5, "", ME); assert.equal((await pics())[a], "", "no photo yet"); await invite(a, 2, "guest-photos/x.jpg", OTHER); assert.equal((await pics())[a], "", "another host's invitation");
    const i = await invite(a, 3, "guest-photos/y.jpg"); let p = await pics(); assert.equal(p[a], `/api/host/guest-invites/${i}/photo`); assert.equal(p[b], "");
    // Recorded with a guest whose photo is on the Guest Card.
    const rec = async (email: string) => { const id = Number(rows(await db.execute(sql`insert into recordings (event_id, studio_id, email, egress_id, started_at, url, duration_sec, status) values (1, 1, ${email}, ${`pic-${Math.random()}`}, ${new Date().toISOString()}, 'https://example.com/r.mp4', 900, 'ready') returning id`))[0].id); recs.push(id); await db.execute(sql`insert into site_settings (key, value) values (${`cardguest:${id}`}, ${JSON.stringify({ name: "Guest", photo: "guest-photos/z.jpg" })})`); return id; };
    const key = String(rows(await db.execute(sql`select key from site_settings where key like ${`%setups%${studio}`}`))[0]?.key ?? ""); assert.ok(key, "where the studios are kept");
    const put = async (id: string, recordingId: number) => { const v = JSON.parse(String(rows(await db.execute(sql`select value from site_settings where key=${key}`))[0].value)); const list = Array.isArray(v) ? v : v.setups; list.find((x: any) => x.id === id).recordingId = recordingId; await db.execute(sql`update site_settings set value=${JSON.stringify(v)} where key=${key}`); };
    await put(b, await rec(ME)); assert.match((await pics())[b], new RegExp(`/api/public/episode-art/${recs[0]}-[0-9a-f]{24}\\.jpg$`));
    await put(b, await rec(OTHER)); assert.equal((await pics())[b], "", "never from a recording that isn't theirs");
  } finally {
    await db.execute(sql`delete from guest_invites where owner_email in (${ME}, ${OTHER})`); await db.execute(sql`delete from site_settings where key like ${`%:${studio}`}`); for (const id of recs) { await db.execute(sql`delete from recordings where id=${id}`); await db.execute(sql`delete from site_settings where key=${`cardguest:${id}`}`); } await db.execute(sql`delete from personal_studios where id=${studio}`); server.close();
  }
});
