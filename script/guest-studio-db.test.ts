// "Build studio" through the real calls: one press makes one studio, a second (or two at once) gives the same one; the guest's time
// moves it, a cancel clears it, and nothing deletes it. Made-up accounts only.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/guest-studio-db.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("Guest calendar: Build studio", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm");
  const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  assert.equal(rows(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, session = await import("../server/session.js"), { registerStudioSetups, endStudioSession } = await import("../server/studioSetups.js"), { registerGuestInvites } = await import("../server/guestInvites.js"), { scheduledFor } = await import("../server/scheduledRecordings.js"), { notesOf } = await import("../server/studioNotes.js");
  const app = express(), T = Date.now(), ME = `build-${T}@example.com`, OTHER = `other-${ME}`; app.use(express.json()); registerGuestInvites(app, session.requireHostSession); registerStudioSetups(app, session.requireHostSession, session.requireHostSession);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const as = (email: string) => { const c = session.shortHostSession(email, 600_000), cookie = c.includes("=") ? c.split(";")[0] : `mv_host_session=${c}`; return async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json().catch(() => null)) as any }; }; };
  const call = as(ME), SET = "/api/host/my-studio/setups", iso = (h: number) => new Date(Math.floor((T + h * 3600_000) / 1000) * 1000).toISOString();
  const build = (b: { inviteId?: number | null; bookingId?: number | null }) => call("POST", "/api/host/guest-studio", { inviteId: null, bookingId: null, ...b });
  const book = async (name: string, h: number, inviteId = 0, owner = ME) => Number(rows(await db.execute(sql`insert into bookings (page_id, host_email, token, start, "end", guest_name, guest_email, invite_id, created_at) values (1, ${owner}, ${`t-${Math.random()}`}, ${iso(h)}, ${iso(h + 1)}, ${name}, ${`${name.replace(/\W/g, "")}@example.com`}, ${inviteId}, ${iso(-1)}) returning id`))[0].id);
  const invite = async (name: string, h: number | null, link = "https://www.militaryvoices.io/my-studio/join/x") => Number(rows(await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, guest_name, when_iso, zoom_link, created_at, invited_at) values (${`t-${Math.random()}`}, ${ME}, ${`${name.replace(/\W/g, "")}@example.com`}, ${name}, ${h === null ? "" : iso(h)}, ${link}, ${iso(-2)}, ${iso(-2)}) returning id`))[0].id);
  const list = async () => (await call("GET", SET)).body, row = async (key: string) => (await call("GET", "/api/host/guest-calendar")).body.rows.find((r: any) => r.key === key);
  let studio = 0;
  try {
    await call("GET", "/api/host/guest-invites"); await db.execute(sql`insert into hosted_shows (email, slug, title, created_at) values (${ME}, ${`build-${T}`}, 'A Show', ${iso(-9)})`);
    // No studio at all yet: it's made with our starting scenes, once, though both presses come together.
    const b = await book("Pat Example", 48); assert.equal((await row(`booking-${b}`)).sched.setupId, null);
    const both = await Promise.all([build({ bookingId: b }), build({ bookingId: b }), build({ bookingId: b })]); assert.deepEqual(both.map((x) => x.status), [200, 200, 200]);
    const id = both[0].body.setupId; assert.ok(id); assert.ok(both.every((x) => x.body.setupId === id)); assert.equal(both.filter((x) => x.body.made).length, 1);
    assert.deepEqual((await build({ bookingId: b })).body, { setupId: id, name: "Pat Example", made: false });
    studio = Number(rows(await db.execute(sql`select id from personal_studios where owner_email=${ME}`))[0].id);
    let l = await list(); assert.equal(l.setups.length, 1); assert.deepEqual(l.upcoming.map((x: any) => [x.id, x.name, x.scheduledAt, x.kind, x.active, x.scenes]), [[id, "Pat Example", iso(48), "recording", false, 2]]);
    assert.equal((await row(`booking-${b}`)).sched.setupId, id); const at = async (who: string) => (await scheduledFor(ME)).filter((r) => r.guest === who).map((r) => [r.setupId, r.at, r.bookingIds.length + r.inviteIds.length]); assert.deepEqual(await at("Pat Example"), [[id, iso(48), 1]]);
    // They move, and the studio moves; they cancel, and it stays with no date.
    await db.execute(sql`update bookings set start=${iso(72)}, "end"=${iso(73)} where id=${b}`); assert.equal((await list()).upcoming[0].scheduledAt, iso(72)); assert.deepEqual(await at("Pat Example"), [[id, iso(72), 1]]);
    await db.execute(sql`update bookings set status='cancelled' where id=${b}`); l = await list(); assert.equal(l.upcoming.length, 0); assert.deepEqual(l.setups.map((x: any) => [x.id, x.scheduledAt]), [[id, null]]); assert.equal((await build({ bookingId: b })).status, 404);
    // A second guest: the look of the studio recorded in, without its guest, and an empty teleprompter whatever was there before.
    const key = `studio-setups:${studio}`, read = async () => JSON.parse(String(rows(await db.execute(sql`select value from site_settings where key=${key}`))[0].value));
    await db.execute(sql`insert into site_settings (key, value) values (${`studio-notes:${studio}`}, ${JSON.stringify({ text: "The last guest's script", at: iso(-5) })})`);
    const old = await read(); old[0] = { ...old[0], status: "recorded", sessions: [{ kind: "recorded", at: iso(-3) }], look: { ...old[0].look, style: { ...old[0].look.style, brandColor: "#112233" }, banners: [{ id: "aaaa1111", text: "Pat Example, author", seconds: 0 }, { id: "bbbb1111", text: "Thanks for listening", seconds: 0 }] } };
    await db.execute(sql`update site_settings set value=${JSON.stringify(old)} where key=${key}`);
    const v = await invite("Robin Sample", 24), made = (await build({ inviteId: v })).body; assert.equal(made.made, true); assert.notEqual(made.setupId, id);
    const mine = (await read()).find((x: any) => x.id === made.setupId); assert.equal(mine.look.style.brandColor, "#112233"); assert.deepEqual(mine.look.banners.map((x: any) => x.text), ["Thanks for listening"]); assert.equal(mine.recordingId, undefined); assert.equal(mine.sessions, undefined);
    assert.equal((await notesOf(studio, made.setupId)).text, ""); assert.equal((await list()).setups.some((x: any) => x.active), false, "nothing was opened");
    // Booked from the invitation's link afterwards: the same guest, the same studio, at the booked time.
    const vb = await book("Robin Sample", 30, v); await db.execute(sql`update guest_invites set when_iso=${iso(30)} where id=${v}`); assert.deepEqual((await build({ inviteId: v, bookingId: vb })).body, { setupId: made.setupId, name: "Robin Sample", made: false }); assert.equal((await build({ bookingId: vb })).body.setupId, made.setupId);
    assert.equal((await list()).upcoming[0].scheduledAt, iso(30)); assert.equal((await row(`invite-${v}`)).sched.setupId, made.setupId);
    // Next guest in their studio is theirs, never the one booked an hour later; booked again from the same link, the studio goes to the new time.
    const soon = await invite("Sky Later", 31); await call("POST", `${SET}/${made.setupId}/use`); assert.equal((await call("GET", "/api/host/guest-invites/next")).body.id, v);
    await db.execute(sql`update bookings set start=${iso(-30)}, "end"=${iso(-29)} where id=${vb}`); await db.execute(sql`update guest_invites set when_iso=${iso(120)} where id=${v}`); assert.equal((await list()).upcoming[0].scheduledAt, iso(120));
    await db.execute(sql`update bookings set start=${iso(30)}, "end"=${iso(31)} where id=${vb}`); await db.execute(sql`update guest_invites set when_iso=${iso(30)} where id=${v}`); await db.execute(sql`delete from guest_invites where id=${soon}`);
    // The host's own time stays when the guest moves again.
    assert.equal((await call("PUT", `${SET}/${made.setupId}/schedule`, { at: iso(31), tz: "America/Chicago", kind: "recording" })).status, 200); await db.execute(sql`update bookings set start=${iso(40)}, "end"=${iso(41)} where id=${vb}`); assert.equal((await list()).upcoming[0].scheduledAt, iso(31)); assert.equal((await row(`invite-${v}`)).sched.setupId, made.setupId);
    // Its time cleared by hand, then built again: the same one, back on the guest's time.
    await call("DELETE", `${SET}/${made.setupId}/schedule`); assert.equal((await list()).upcoming.length, 0); assert.deepEqual((await build({ inviteId: v })).body.setupId, made.setupId); assert.equal((await list()).upcoming[0].scheduledAt, iso(40));
    // Renames and saves going on at the same moment never lose a studio that was just built, and Delete still deletes.
    const c = await book("Lee Third", 90), many = await Promise.all([build({ bookingId: c }), ...Array.from({ length: 6 }, (_x, i) => call("PATCH", `${SET}/${id}`, { name: `Old ${i}` })), build({ bookingId: c })]);
    assert.equal(many[0].body.setupId, many[7].body.setupId); assert.equal((await list()).setups.filter((x: any) => x.name === "Lee Third").length, 1); await endStudioSession(studio, "recorded", iso(-4));
    assert.equal((await call("DELETE", `${SET}/${many[0].body.setupId}`)).status, 200); assert.equal((await list()).setups.length, 2); assert.equal((await row(`booking-${c}`)).sched.setupId, null); assert.equal((await build({ bookingId: c })).body.made, true, "deleted by the host: they can build it again");
    // Deleting a guest's studio lets their invitation go, so nothing points at a studio that isn't there.
    const gone = await invite("Drew Gone", 150), dg = (await build({ inviteId: gone })).body.setupId, tied = async () => String(rows(await db.execute(sql`select studio_setup from guest_invites where id=${gone}`))[0].studio_setup);
    assert.equal(await tied(), dg); assert.equal((await call("DELETE", `${SET}/${dg}`)).status, 200); assert.equal(await tied(), ""); await db.execute(sql`delete from guest_invites where id=${gone}`);
    // A copy is a studio of the host's own, not a second one for the guest.
    await call("POST", `${SET}/${made.setupId}/duplicate`); assert.equal((await read()).filter((x: any) => x.guest?.who.includes(`i:${v}`)).length, 1);
    // Opened, it's known by its id: it has the same scenes as the one it came from, and belongs to the host's other show.
    await db.execute(sql`insert into hosted_shows (email, slug, title, created_at) values (${ME}, ${`two-${T}`}, 'B Show', ${iso(-8)})`);
    const shows = rows(await db.execute(sql`select id from hosted_shows where email=${ME} order by id`)).map((r) => Number(r.id));
    const sh = await invite("Quinn Other", 160); await db.execute(sql`update guest_invites set show_id=${shows[1]} where id=${sh}`);
    await db.execute(sql`insert into site_settings (key, value) values (${`studio-show:${studio}`}, ${String(shows[0])}) on conflict (key) do update set value = excluded.value`);
    const q = (await build({ inviteId: sh })).body.setupId; assert.equal((await call("POST", `${SET}/${q}/use`)).status, 200);
    let now = await list(); assert.deepEqual([now.current.id, now.current.name], [q, "Quinn Other"]); assert.equal(now.setups.filter((x: any) => x.active).map((x: any) => x.id).join(), q);
    assert.equal((await call("PATCH", `${SET}/${now.current.id}`, { name: "Renamed" })).status, 200); now = await list(); assert.deepEqual([now.current.id, now.current.name], [q, "Renamed"]);
    // What it won't do, in plain words.
    const no = async (b: any, status: number, re: RegExp) => { const r = await build(b); assert.equal(r.status, status, JSON.stringify(r.body)); assert.match(r.body.message, re); };
    await no({}, 400, /Pick a guest/); await no({ bookingId: await book("Not Mine", 20, 0, OTHER) }, 404, /isn't on your calendar/); await no({ inviteId: await invite("No Time", null) }, 400, /doesn't have a time yet/);
    await no({ inviteId: await invite("On Zoom", 200, "https://zoom.us/j/1") }, 400, /isn't in your studio/); await no({ bookingId: await book("Long Gone", -30) }, 400, /has passed/);
    const full = await read(); await db.execute(sql`update site_settings set value=${JSON.stringify([...full, ...Array.from({ length: 59 - full.length }, (_x, i) => ({ ...full[full.length - 1], id: `f${i}`, name: `F${i}`, guest: undefined, scheduledAt: undefined }))])} where key=${key}`);
    await no({ bookingId: await book("One Too Many", 300) }, 400, /59 saved studios/); assert.equal((await build({ inviteId: v })).body.made, false, "full, and the one they have still opens");
  } finally {
    await db.execute(sql`delete from hosted_shows where email=${ME}`); for (const t of ["guest_invites", "personal_studios"]) await db.execute(sql`delete from ${sql.raw(t)} where owner_email in (${ME}, ${OTHER})`); await db.execute(sql`delete from bookings where host_email in (${ME}, ${OTHER})`);
    if (studio) await db.execute(sql`delete from site_settings where key like ${`%:${studio}`} or key like ${`%:${studio}:%`}`); server.close();
  }
});
