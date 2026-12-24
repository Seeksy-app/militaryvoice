// A host's own photo for a guest, through the real calls (24 Dec 2026): add, change, remove, whose it is, and what a recording reads.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/guest-photo-picks-db.test.ts
// Only against a throwaway local database named mv_meter_test. Pictures go to a stand-in for storage, in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";
Object.assign(process.env, { R2_ACCOUNT_ID: "fake", R2_ACCESS_KEY_ID: "fake", R2_SECRET_ACCESS_KEY: "fake", R2_BUCKET: "fake" });
const kept = new Map<string, Buffer>(), real = globalThis.fetch;
let down = false;
globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
  const url = new URL(String(u instanceof Request ? u.url : u));
  if (url.hostname === "127.0.0.1") return real(u, i);
  if (!url.hostname.endsWith("r2.cloudflarestorage.com") || down) return new Response("", { status: 503 });
  const key = url.pathname.split("/").slice(-2).join("/");
  if (i?.method === "PUT") kept.set(key, Buffer.from(i.body as Uint8Array)); else if (i?.method === "DELETE") kept.delete(key);
  return new Response("", { status: 200 });
}) as typeof fetch;

test("A host's photo of a guest", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  assert.equal(rows(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, session = await import("../server/session.js"), { registerGuestInvites, ensure } = await import("../server/guestInvites.js"), { pickedGuestPhotos } = await import("../server/guestPhotoPicks.js");
  await ensure();
  const app = express(), tag = Date.now(), ME = `picks-${tag}@example.com`, OTHER = `picks-other-${tag}@example.com`; app.use(express.json()); registerGuestInvites(app, session.requireHostSession);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, P = "/api/host/guest-calendar/photos/";
  const cookie = (e: string) => { const c = session.shortHostSession(e, 600_000); return c.includes("=") ? c.split(";")[0] : `mv_host_session=${c}`; };
  const call = async (method: string, path: string, o: { as?: string; body?: BodyInit; json?: object } = {}) => { const r = await fetch(base + path, { method, redirect: "manual", headers: { ...(o.as === "" ? {} : { cookie: cookie(o.as ?? ME) }), ...(o.json ? { "content-type": "application/json" } : {}) }, body: o.json ? JSON.stringify(o.json) : o.body }); return { status: r.status, to: r.headers.get("location") ?? "", body: await r.json().catch(() => null) as any }; };
  const photo = async (o: { size?: number; bytes?: Buffer } = {}) => { const f = new FormData(); f.append("photo", new Blob([new Uint8Array(o.bytes ?? await sharp({ create: { width: 1600, height: o.size ?? 900, channels: 3, background: "#456" } }).png().toBuffer())]), "me.png"); return f; };
  const row = async (key: string, as = ME) => (await call("GET", "/api/host/guest-calendar", { as })).body.rows.find((r: any) => r.key === key);
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString(), now = day(0);
  const book = async (guestName: string, n: number, o: object = {}) => (await db.insert(s.bookings).values({ pageId: 1, hostEmail: ME, guestName, guestEmail: `${Math.random()}@example.com`, start: day(n), end: day(n), status: "booked", token: `t-${Math.random()}`, createdAt: now, ...o } as any).returning())[0].id;
  const invite = async (name: string, email: string) => Number(rows(await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, guest_name, created_at, invited_at) values (${`t-${Math.random()}`}, ${ME}, ${email}, ${name}, ${now}, ${day(-1)}) returning id`))[0].id);
  try {
    const one = await book("Sample One", 5), key = `booking-${one}`;
    assert.equal((await row(key)).pick, null);
    // Add: a square JPEG, shown from the list.
    assert.deepEqual((await call("POST", P + key, { body: await photo() })).body, { ok: true });
    assert.equal(kept.size, 1); const [first] = Array.from(kept.keys()); assert.match(first, /^show-assets\/gp-\d+-[0-9a-f]{8}\.jpg$/);
    const m = await sharp(kept.get(first)!).metadata(); assert.deepEqual([m.format, m.width, m.height], ["jpeg", 1000, 1000]);
    assert.equal((await row(key)).pick.hidden, false);
    const g = await call("GET", P + key); assert.equal(g.status, 302); assert.ok(g.to.includes(first));
    // Moved to another day: still theirs, and a recording reads the new day.
    const moved = day(12); await db.execute(sql`update bookings set start=${moved}, "end"=${moved} where id=${one}`);
    assert.equal((await row(key)).pick.hidden, false);
    assert.deepEqual(await pickedGuestPhotos([ME.toUpperCase(), OTHER]), [{ owner: ME, name: "Sample One", when: moved, photo: first }]);
    assert.deepEqual(await pickedGuestPhotos([OTHER]), []);
    // Change: one photo, and the old one is gone from storage.
    assert.equal((await call("POST", P + key, { body: await photo() })).status, 200);
    assert.equal(kept.size, 1); assert.ok(!kept.has(first));
    // Nobody else's to see, change or remove; and not signed out.
    for (const [as, want] of [[OTHER, 404], ["", 401]] as const) for (const [m2, body] of [["GET"], ["POST", await photo()], ["DELETE"]] as const) assert.equal((await call(m2, P + key, { as, body })).status, want, `${m2} ${want}`);
    // Not a picture, too big, none, storage down: said plainly, and the photo they had stays.
    const [had] = Array.from(kept.keys());
    assert.match((await call("POST", P + key, { body: await photo({ bytes: Buffer.from("not a picture") }) })).body.message, /JPG or PNG/);
    assert.match((await call("POST", P + key, { body: await photo({ bytes: Buffer.alloc(12 * 1024 * 1024 + 1) }) })).body.message, /under 12 MB/);
    assert.equal((await call("POST", P + key, { body: new FormData() })).status, 400);
    down = true; assert.equal((await call("POST", P + key, { body: await photo() })).status, 502); down = false;
    assert.deepEqual(Array.from(kept.keys()), [had]); assert.equal((await row(key)).pick.hidden, false);
    // Remove: the row and the picture both go.
    assert.equal((await call("DELETE", P + key)).status, 200);
    assert.equal(kept.size, 0); assert.equal((await row(key)).pick, null); assert.equal((await call("GET", P + key)).status, 404);
    // One of ours taken off: it stays off, a recording reads nothing, and Undo brings it back.
    await call("DELETE", P + key); assert.equal((await row(key)).pick.hidden, true); assert.deepEqual(await pickedGuestPhotos([ME]), []);
    assert.deepEqual((await call("GET", "/api/host/guest-calendar/photos")).body, {});
    await call("DELETE", `${P}${key}?undo=1`); assert.equal((await row(key)).pick, null);
    // Picked while they'd only booked, then invited: it comes along, and a new one takes its place, not a second.
    await call("POST", P + key, { body: await photo() });
    const mail = rows(await db.execute(sql`select guest_email from bookings where id=${one}`))[0].guest_email as string, inv = await invite("Sample One", mail), ikey = `invite-${inv}`;
    assert.equal((await row(ikey)).pick.who, `b:${one}`);
    await call("POST", P + ikey, { body: await photo() });
    assert.equal((await row(ikey)).pick.who, `i:${inv}`); assert.equal(kept.size, 1); assert.equal((await pickedGuestPhotos([ME])).length, 1);
    // Deleting the invitation takes its photo too.
    await call("DELETE", `/api/host/guest-invites/${inv}`); assert.equal(kept.size, 0);
    // A cancelled booking's photo is read by nothing, and goes with the next change.
    const two = await book("Sample Two", 3); await call("POST", `${P}booking-${two}`, { body: await photo() });
    await db.execute(sql`update bookings set status='cancelled' where id=${two}`); assert.deepEqual(await pickedGuestPhotos([ME]), []);
    await call("POST", P + key, { body: await photo() }); assert.equal(kept.size, 1);
  } finally {
    await db.execute(sql`delete from bookings where host_email=${ME}`); await db.execute(sql`delete from guest_invites where owner_email=${ME}`); await db.execute(sql`delete from guest_photos where owner_email=${ME}`); server.close();
  }
});
