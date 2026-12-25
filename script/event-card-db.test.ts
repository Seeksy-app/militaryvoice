// The Events calendar's card for a show's event, through the real route: the saved card, a drawn one, or 404.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/event-card-db.test.ts
// Only against a throwaway local database named mv_meter_test. Storage is a stand-in on this machine; pictures are flat colors.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) delete process.env[k];
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";
const PORT = 54873, STORE = `http://127.0.0.1:${PORT}`;
process.env.SUPABASE_URL = STORE; process.env.SUPABASE_SECRET_KEY = "stand-in";

test("Events: the card for a show's event", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const sharp = (await import("sharp")).default;
  const flat = (r: number, g: number, b: number, w = 400, h = 400) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
  const files: Record<string, Buffer> = {
    "show-assets/bg.png": await flat(0, 0, 0, 1280, 720), "people/host.png": await flat(220, 0, 0), "guest-photos/guest.png": await flat(0, 200, 0), "show-assets/vc-saved.png": await flat(0, 0, 230, 1280, 720),
  };
  let fetched = 0;
  const store = http.createServer((req, res) => {
    if (req.method === "GET") fetched++;
    const path = new URL(req.url!, STORE).pathname.replace(/^\/storage\/v1\/object\/sign\/[^/]+\//, "");
    if (req.method === "POST") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ signedURL: `/object/sign/recordings/${path}?token=t` })); }
    const f = files[path]; res.statusCode = f ? 200 : 404; res.end(f ?? "");
  }).listen(PORT);
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm");
  const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  assert.equal(rows(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const s = await import("../shared/schema.js"), { registerEventCards, finishedCard } = await import("../server/eventCard.js"), session = await import("../server/session.js"), { registerGuestInvites } = await import("../server/guestInvites.js");
  const express = (await import("express")).default, app = express(); app.use(express.json()); registerEventCards(app); registerGuestInvites(app, session.requireHostSession);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const ME = `card-${Date.now()}@example.com`, OTHER = `other-${ME}`, now = new Date().toISOString();
  const c = session.shortHostSession(ME, 600_000);
  await fetch(`${base}/api/host/guest-invites`, { headers: { cookie: c.includes("=") ? c.split(";")[0] : `mv_host=${c}` } }); // makes the invite table
  try {
    await db.execute(sql`insert into podcaster_profiles (email, host_name, photo_url, created_at, updated_at) values (${ME}, 'Sam Host', ${`${STORE}/storage/v1/object/sign/recordings/people/host.png`}, ${now}, ${now})`);
    await db.execute(sql`insert into site_settings (key, value) values (${`voiced:${ME}`}, ${JSON.stringify({ cardBgKey: "show-assets/bg.png", hostFull: "Sam Host", footerLeft: "example.com" })})`);
    const [show] = await db.insert(s.hostedShows).values({ email: ME, slug: `card-${Date.now()}`, title: "Demo", createdAt: now, updatedAt: now } as never).returning();
    const rec = async (email: string, egress: string, edit = "") => Number(rows(await db.execute(sql`insert into recordings (event_id, studio_id, email, egress_id, started_at, url, duration_sec, status, episode_edit) values (1, 1, ${email}, ${egress}, ${now}, 'https://example.com/r.mp4', 900, 'ready', ${edit}) returning id`))[0].id);
    const ev = async (source: string, over: Record<string, unknown> = {}) => {
      const [e] = await db.insert(s.events).values({ slug: `c-${Math.random()}`, name: "Demo", occasion: "Podcast episode", kind: "me", visible: true, review: "approved", startAtUtc: now, ...over } as never).returning();
      await db.execute(sql`insert into site_settings (key, value) values (${`ev-src:${ME}:${source}`}, ${String(e.id)})`);
      return e.id;
    };
    const episode = async (recordingId: number, artworkUrl = "", guest = "") => (await db.insert(s.hostedEpisodes).values({ showId: show.id, title: "Demo", guid: `g-${Math.random()}`, recordingId, artworkUrl, guest, createdAt: now, updatedAt: now } as never).returning())[0].id;
    const get = async (id: number) => {
      const r = await fetch(`${base}/api/public/event-card/${id}.jpg`);
      if (r.status !== 200) return { status: r.status, at: (_x: number, _y: number) => "" };
      const { data, info } = await sharp(Buffer.from(await r.arrayBuffer())).raw().toBuffer({ resolveWithObject: true });
      assert.deepEqual([info.width, info.height], [1280, 720]);
      return { status: 200, at: (x: number, y: number) => { const i = (y * info.width + x) * info.channels, [R, G, B] = [data[i], data[i + 1], data[i + 2]]; return R > 150 && G < 80 ? "host" : G > 150 && R < 80 ? "guest" : B > 180 && R < 80 ? "saved" : "other"; } };
    };

    // A finished card, saved on the recording the episode's copy came from.
    const parent = await rec(ME, `e-${Math.random()}`, JSON.stringify({ voiced: { cardKey: "show-assets/vc-saved.png", guestName: "Ada", guestPhoto: true } }));
    let got = await get(await ev(`episode:${await episode(await rec(ME, `CLEAN_EDIT_${parent}_1`))}`));
    assert.equal(got.at(100, 100), "saved");

    // No card, a saved guest photo: drawn with both.
    const r2 = await rec(ME, `e-${Math.random()}`);
    await db.execute(sql`insert into site_settings (key, value) values (${`cardguest:${r2}`}, ${JSON.stringify({ name: "Ada Guest", photo: "guest-photos/guest.png" })})`);
    got = await get(await ev(`episode:${await episode(r2)}`));
    assert.equal(got.at(330, 285), "host"); assert.equal(got.at(950, 285), "guest");

    // A picture of its own and no saved guest photo: left as it is.
    assert.equal((await get(await ev(`episode:${await episode(await rec(ME, `e-${Math.random()}`), "https://example.com/own.jpg")}`))).status, 404);

    // The same when the event already has that episode's picture, though the episode has lost it.
    assert.equal((await get(await ev(`episode:${await episode(await rec(ME, `e-${Math.random()}`))}`, { imageUrl: "https://example.com/podcast-art/episode-3-1.jpg" }))).status, 404);

    // Another account's recording is never read.
    const theirs = await rec(OTHER, `e-${Math.random()}`, JSON.stringify({ voiced: { cardKey: "show-assets/vc-saved.png" } }));
    got = await get(await ev(`episode:${await episode(theirs)}`));
    assert.equal(got.at(640, 285), "host", "drawn from our own account only"); assert.equal(got.at(100, 100), "other");

    // Scheduled: the invitation's photo when it has one, else the host alone.
    const invite = async (photo: string, who = "Bo Visitor") => Number(rows(await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, guest_name, when_iso, status, photo_key, created_at) values (${`t-${Math.random()}`}, ${ME}, 'g@example.com', ${who}, ${now}, ${photo ? "answered" : "sent"}, ${photo}, ${now}) returning id`))[0].id);
    const rec2 = { occasion: "Recording" };
    got = await get(await ev(`sched:invite:${await invite("guest-photos/guest.png")}`, rec2));
    assert.equal(got.at(950, 285), "guest");
    got = await get(await ev(`sched:invite:${await invite("")}`, rec2));
    assert.equal(got.at(640, 285), "host");

    // Never for a hidden event, or one that isn't a show's.
    assert.equal((await get(await ev(`sched:invite:${await invite("")}`, { ...rec2, visible: false }))).status, 404);
    assert.equal((await get(await ev(`sched:invite:${await invite("")}`, { occasion: "Community day" }))).status, 404);
    // A card saved before 18 Dec: only introKey says it.
    const old = await rec(ME, `e-${Math.random()}`, JSON.stringify({ status: "done", introKey: "show-assets/vc-saved.png", voiced: { guestName: "Cy Older" } }));
    assert.equal((await get(await ev(`episode:${await episode(old)}`))).at(100, 100), "saved");

    // Scheduled, and the invitation doesn't say which recording: the one made then, when its card names that guest.
    await rec(ME, `e-${Math.random()}`, JSON.stringify({ status: "done", introKey: "show-assets/vc-saved.png", voiced: { guestName: "Dee Later" } }));
    assert.equal((await get(await ev(`sched:invite:${await invite("", "Dee Later")}`, rec2))).at(100, 100), "saved");
    const weekOn = new Date(Date.now() + 7 * 86400_000).toISOString();
    assert.equal((await get(await ev(`sched:invite:${await invite("", "Dee Later")}`, { ...rec2, startAtUtc: weekOn }))).at(640, 285), "host", "not from another day");

    await rec(ME, `e-${Math.random()}`, JSON.stringify({ voiced: { cardKey: "show-assets/vc-saved.png", guestName: "Ronnie Sample" } }));
    assert.equal((await get(await ev(`sched:invite:${await invite("", "Ronald Sample")}`, rec2))).at(100, 100), "saved", "one person, two spellings");

    // Set up with no invitation: no guest's name, but the event's title says who.
    await rec(ME, `e-${Math.random()}`, JSON.stringify({ voiced: { cardKey: "show-assets/vc-saved.png", guestName: "Eve Writer" } }));
    const noName = (name: string) => ev(`sched:setup:none-${Math.random()}`, { ...rec2, name });
    assert.equal((await get(await noName("From Clerk to Author with Eve Writer"))).at(100, 100), "saved");
    assert.equal((await get(await noName("How Deployments Changed My Rhythm"))).at(640, 285), "host", "a title that names nobody");
    assert.equal((await get(await noName("Every Writer has an Eve"))).at(640, 285), "host", "the name in full, in order");

    // A burst for one event is drawn once.
    const busy = await ev(`sched:invite:${await invite("")}`, rec2), before = fetched;
    await Promise.all([get(busy), get(busy), get(busy), get(busy)]); await get(busy);
    assert.equal(fetched - before, 2, "one background and one host photo");

    assert.equal(finishedCard(JSON.stringify({ introKey: "show-assets/a.png" })).key, "", "a plain picture used as an intro is not a card");
    assert.equal(finishedCard(JSON.stringify({ introKey: "show-assets/a.png", cardMusicKey: "m" })).key, "show-assets/a.png");
    assert.equal(finishedCard(JSON.stringify({ status: "queued", introKey: "show-assets/a.png", voiced: {} })).key, "");
    assert.equal(finishedCard(JSON.stringify({ status: "done", introKey: "show-assets/a.png", voiced: { intro: false } })).key, "", "their own intro, not ours");
  } finally { server.close(); store.close(); }
});
