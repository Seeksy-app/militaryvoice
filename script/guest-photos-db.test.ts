// Guest calendar's pictures through the real calls (24 Dec 2026): the right account, the right guest, and nothing written.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/guest-photos-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("Guest calendar: pictures we already have", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  assert.equal(rows(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, session = await import("../server/session.js"), { registerGuestInvites } = await import("../server/guestInvites.js");
  const app = express(), tag = Date.now(), ME = `photos-${tag}@example.com`, OTHER = `other-${tag}@example.com`; app.use(express.json()); registerGuestInvites(app, session.requireHostSession);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, c = session.shortHostSession(ME, 600_000), cookie = c.includes("=") ? c.split(";")[0] : `mv_host_session=${c}`;
  const get = async (path: string, signed = true) => { const r = await fetch(base + path, { headers: signed ? { cookie } : {} }); return { status: r.status, body: await r.json().catch(() => null) as any }; };
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString(), now = day(0), shows: number[] = [], recs: number[] = [];
  const show = async (email: string) => { const [r] = await db.insert(s.hostedShows).values({ email, slug: `photos-${tag}-${shows.length}`, artworkUrl: "https://cdn.example.com/cover.jpg", createdAt: now, updatedAt: now } as any).returning(); shows.push(r.id); return r.id; };
  const episode = (showId: number, title: string, art: string, ago: number, o: object = {}) => db.insert(s.hostedEpisodes).values({ showId, title, artworkUrl: art, status: "published", publishedAt: day(ago), createdAt: now, ...o } as any);
  const rec = async (email: string, ago: number, egress = `EG_${Math.random()}`) => { const id = Number(rows(await db.execute(sql`insert into recordings (event_id, studio_id, email, egress_id, started_at) values (1, 1, ${email}, ${egress}, ${day(ago)}) returning id`))[0].id); recs.push(id); return id; };
  const card = (id: number, name: string) => db.execute(sql`insert into site_settings (key, value) values (${`cardguest:${id}`}, ${JSON.stringify({ name, photo: `show-assets/${id}.jpg` })})`);
  const book = async (guestName: string, ago: number) => { const start = day(ago); const [b] = await db.insert(s.bookings).values({ pageId: 1, hostEmail: ME, guestName, guestEmail: `${Math.random()}@example.com`, start, end: start, status: "booked", token: `t-${Math.random()}`, createdAt: now } as any).returning(); return `booking-${b.id}`; };
  try {
    const mine = await show(ME), theirs = await show(OTHER);
    const one = await book("Sample One - A Book", 30), two = await book("Sample Two", 20), three = await book("Sample \"Q\" Three", 10), four = await book("Sample Four", 9), first = await book("Sample", 8), later = await book("Sample Five", -5), short = await book("Ronald Sample", 15);
    await episode(mine, "A talk with Sample One", "https://cdn.example.com/podcast-art/episode-1-own-1.jpg", 29);
    // On the Guest Card of the recording this one is a copy of.
    const base2 = await rec(ME, 20), copy2 = await rec(ME, 1, `CLEAN_${base2}`); await card(base2, "Sample Two"); await episode(mine, "Episode 12", "", 2, { recordingId: copy2 });
    await card(await rec(ME, 10), "Sample \"Q\" Three");
    // Another account's guest of the same name, by episode and by recording.
    await episode(theirs, "Sample Four", "https://cdn.example.com/podcast-art/episode-4-own-1.jpg", 9); await card(await rec(OTHER, 9), "Sample Four");
    // Booked under the long form, titled with the short one, recorded the same day.
    await episode(mine, "Capt. Ronnie Sample", "https://cdn.example.com/podcast-art/episode-6-own-1.jpg", 3, { recordingId: await rec(ME, 15) });
    await episode(mine, "Sample Five", "https://cdn.example.com/cover.jpg", 9);
    // Only this test's own rows: others may be saving at the same moment.
    const ids = recs.map((id) => sql`${`%:${id}`}`), who = [ME, OTHER];
    const count = async () => JSON.stringify(rows(await db.execute(sql`select (select count(*) from site_settings where key like any (array[${sql.join(ids, sql`, `)}]::text[]) or key like ${`%${tag}%`}) a, (select count(*) from guest_invites where owner_email in (${who[0]}, ${who[1]})) b,
      (select count(*) from bookings where host_email in (${who[0]}, ${who[1]})) c, (select count(*) from bio_pages where email in (${who[0]}, ${who[1]})) d`)));
    await get("/api/host/guest-calendar"); const before = await count();
    const r = await get("/api/host/guest-calendar/photos"); assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body).sort(), [one, two, three, short].sort());
    assert.equal(r.body[one], "https://cdn.example.com/podcast-art/episode-1-own-1.jpg");
    assert.match(r.body[two], new RegExp(`/api/public/episode-art/${base2}-[0-9a-f]{24}\\.jpg$`));
    for (const k of [four, first, later]) assert.equal(r.body[k], undefined);
    assert.equal(await count(), before, "nothing written");
    assert.equal((await get("/api/host/guest-calendar/photos", false)).status, 401);
  } finally {
    for (const id of shows) { await db.execute(sql`delete from hosted_episodes where show_id=${id}`); await db.execute(sql`delete from hosted_shows where id=${id}`); }
    for (const id of recs) { await db.execute(sql`delete from recordings where id=${id}`); await db.execute(sql`delete from site_settings where key=${`cardguest:${id}`}`); }
    await db.execute(sql`delete from bookings where host_email=${ME}`); server.close();
  }
});
