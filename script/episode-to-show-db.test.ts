// An admin moves one episode to another show with its exact number, and back (24 Dec 2026).
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/episode-to-show-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";

test("one episode to another show, and back", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { sql, eq, inArray } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, { registerEpisodeToShow, readAsk } = await import("../server/episodeToShow.js"), { announceShow } = await import("../server/hosting.js");
  for (const bad of [{}, { number: "7" }, { number: 0 }, { number: 1.5 }, { number: 1, title: " " }, { number: 1, title: 5 }, { number: 1, showCover: "yes" }]) assert.equal(typeof readAsk(bad), "string", JSON.stringify(bad));

  const app = express(); app.use(express.json());
  registerEpisodeToShow(app, ((q: any, r: any, next: () => void) => { if (!q.headers["x-admin"]) return r.status(401).json({}); if (q.headers["x-admin"] === "event") q.eventAdmin = true; next(); }) as never);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/admin/hosted-episodes`;
  const post = async (path: string, body: object, admin = "1") => { const r = await realFetch(`${base}/${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(admin ? { "x-admin": admin } : {}) }, body: JSON.stringify(body) }); return { status: r.status, b: (await r.json()) as any }; };
  // Any call out (an app told about an episode) is caught here, never made.
  const realFetch = globalThis.fetch, told: string[] = [];
  globalThis.fetch = (async (u: any) => { told.push(String(u)); return new Response("ok"); }) as never;

  const ME = "to-show@example.com", OTHER = "to-show-other@example.com", showIds: number[] = [], epIds: number[] = [];
  const wipe = async () => {
    if (epIds.length) { await db.delete(s.hostedDownloads).where(inArray(s.hostedDownloads.episodeId, epIds)); await db.delete(s.hostedSpots).where(inArray(s.hostedSpots.showId, showIds)); await db.delete(s.hostedEpisodes).where(inArray(s.hostedEpisodes.id, epIds)); }
    for (const k of [...epIds.flatMap((i) => [`episode-to-show:${i}`, `voiced-swap:${i}`]), ...showIds.map((i) => `feed-announced:${i}`), "post-clips-pending"]) await db.execute(sql`delete from site_settings where key = ${k}`);
    if (showIds.length) await db.delete(s.hostedShows).where(inArray(s.hostedShows.id, showIds));
  };
  try {
    const show = async (title: string, email = ME, more = {}) => { const [r] = await db.insert(s.hostedShows).values({ email, title, slug: `t-${Math.random().toString(36).slice(2)}`, createdAt: "2026-01-01T00:00:00.000Z", ...more } as never).returning(); showIds.push(r.id); return r; };
    const ep = async (showId: number, n: number, more = {}) => { const [r] = await db.insert(s.hostedEpisodes).values({ showId, title: `Episode ${n} (clean)`, description: "Old words", episodeNumber: n, season: 1, status: "published", publishedAt: "2026-10-16T12:00:00.000Z", audioKey: `clean/${n}.mp3`, sizeBytes: 5, durationSec: 60, artworkUrl: "https://x/own.jpg", bookends: "off", guid: `g-${Math.random()}`, createdAt: "2026-10-16T12:00:00.000Z", ...more } as never).returning(); epIds.push(r.id); return r; };
    const row = async (id: number) => (await db.select().from(s.hostedEpisodes).where(eq(s.hostedEpisodes.id, id)))[0];
    const A = await show("Old Show"), B = await show("New Show", ME, { introKey: "intro.mp3", bookendsSince: "2026-01-01T00:00:00.000Z" }), C = await show("Someone Else's", OTHER);
    const e = await ep(A.id, 7), b1 = await ep(B.id, 32), other = await ep(B.id, 1);
    await db.insert(s.hostedDownloads).values({ showId: A.id, episodeId: e.id, day: "2026-10-17", listenerHash: "h", createdAt: "x" } as never);
    await db.insert(s.hostedSpots).values({ showId: A.id, sponsor: "Own", audioKey: "s.mp3", episodeId: e.id, createdAt: "2026-10-16T12:00:00.000Z" } as never);
    await storage.setSetting(`feed-announced:${B.id}`, JSON.stringify({ ids: [b1.id, other.id], at: "x", sent: ["WebSub"], failed: [], episodes: { [b1.id]: "x" } }));
    const ask = { showId: A.id, toShowId: B.id, number: 32, title: "Episode 7", description: "New words", showCover: true, dryRun: false }, path = `${e.id}/to-show`;

    assert.equal((await post(path, ask, "")).status, 401);
    assert.equal((await post(path, ask, "event")).status, 403);
    // Every refusal leaves the episode exactly as it was.
    const refused = async (body: object, status: number, says: RegExp) => { const r = await post(path, { ...ask, ...body }); assert.equal(r.status, status, JSON.stringify(r.b)); assert.match(r.b.message, says); assert.deepEqual(await row(e.id), e); };
    await refused({ showId: B.id }, 409, /Wrong show/); await refused({ showId: undefined }, 400, /Say which show/);
    await refused({ toShowId: 999999 }, 404, /doesn't exist/); await refused({ toShowId: "x" }, 400, /which show/);
    await refused({ toShowId: C.id }, 409, /different owners/); await refused({}, 409, /Number 32 is taken/); await refused({ number: null }, 400, /exact episode number/);
    const blocked = async (set: object, says: RegExp) => { await db.update(s.hostedEpisodes).set({ ...e, ...set }).where(eq(s.hostedEpisodes.id, e.id)); const r = await post(path, { ...ask, number: 40 }); assert.equal(r.status, 409); assert.match(r.b.message, says); await db.update(s.hostedEpisodes).set(e).where(eq(s.hostedEpisodes.id, e.id)); };
    await blocked({ youtubeWanted: true }, /YouTube/); await blocked({ status: "draft" }, /already out/); await blocked({ publishedAt: "2099-01-01T00:00:00.000Z" }, /already out/);
    await blocked({ videoJob: "running" }, /still being made/); await blocked({ bookends: "" }, /own intro/);
    await storage.setSetting("post-clips-pending", JSON.stringify({ ids: [e.id] })); await blocked({}, /clips/); await storage.setSetting("post-clips-pending", "{}");
    await storage.setSetting(`voiced-swap:${e.id}`, JSON.stringify({ status: "queued" })); await blocked({}, /still being made/); await storage.setSetting(`voiced-swap:${e.id}`, JSON.stringify({ status: "done" }));
    const [wide] = await db.insert(s.hostedSpots).values({ showId: B.id, sponsor: "Wide", audioKey: "w.mp3", scope: "all", createdAt: "2026-12-01T00:00:00.000Z" } as never).returning();
    await blocked({}, /sponsor/); await db.delete(s.hostedSpots).where(eq(s.hostedSpots.id, wide.id));

    // Only the number, on the show it stays on. Words are refused there.
    assert.equal((await post(`${b1.id}/to-show`, { showId: B.id, toShowId: B.id, number: 40, title: "x", dryRun: false })).status, 400);
    assert.deepEqual((await post(`${b1.id}/to-show`, { showId: B.id, toShowId: B.id, number: 40, dryRun: false })).b.changes, { episodeNumber: { before: 32, after: 40 } });
    assert.deepEqual(await row(b1.id), { ...b1, episodeNumber: 40 });

    // A dry run says it all and writes nothing; leaving dryRun out is a dry run too.
    const dry = await post(path, { ...ask, dryRun: undefined }); assert.equal(dry.b.dryRun, true); assert.deepEqual(await row(e.id), e);
    assert.deepEqual(Object.keys(dry.b.changes).sort(), ["artworkUrl", "description", "episodeNumber", "season", "showId", "stillJob", "title"]);
    assert.ok(!/@/.test(JSON.stringify(dry.b)), "no address in the answer");

    const done = await post(path, ask); assert.equal(done.status, 200, JSON.stringify(done.b));
    const moved = await row(e.id);
    assert.deepEqual(moved, { ...e, showId: B.id, episodeNumber: 32, season: null, title: "Episode 7", description: "New words", artworkUrl: "", stillJob: "done" }, "only these changed: same id, GUID, date and sound");
    assert.equal((await db.select().from(s.hostedDownloads).where(eq(s.hostedDownloads.episodeId, e.id)))[0].showId, B.id);
    assert.equal((await db.select().from(s.hostedSpots).where(eq(s.hostedSpots.episodeId, e.id)))[0].showId, B.id);
    assert.equal(await announceShow(B.id), null); assert.deepEqual(told, [], "the apps are told nothing");
    const mark = JSON.parse((await storage.getSetting(`feed-announced:${B.id}`))!); assert.deepEqual([mark.ids, mark.sent], [[b1.id, other.id, e.id].sort((x, y) => x - y), ["WebSub"]]);

    // Undo: refused from the wrong show, a dry run first, then everything back. Words changed since then are left alone.
    const undo = `${e.id}/to-show/undo`;
    assert.equal((await post(undo, { showId: A.id, dryRun: false })).status, 409);
    assert.equal((await post(undo, { showId: B.id })).b.dryRun, true); assert.deepEqual(await row(e.id), moved);
    await db.update(s.hostedEpisodes).set({ title: "Their own title" }).where(eq(s.hostedEpisodes.id, e.id));
    const back = await post(undo, { showId: B.id, dryRun: false }); assert.deepEqual(back.b.leftAlone, ["title"]);
    assert.deepEqual(await row(e.id), { ...e, title: "Their own title" });
    assert.equal((await db.select().from(s.hostedDownloads).where(eq(s.hostedDownloads.episodeId, e.id)))[0].showId, A.id);
    assert.equal(await announceShow(A.id), null); assert.deepEqual(told, []);
    assert.equal((await post(undo, { showId: A.id, dryRun: false })).status, 409, "nothing left to undo");

    // Two changes come back one at a time, newest first, and an old number that is in use now is never doubled.
    await db.update(s.hostedEpisodes).set(e).where(eq(s.hostedEpisodes.id, e.id));
    await post(path, ask); await post(path, { showId: B.id, toShowId: B.id, number: 33, dryRun: false });
    const squat = await ep(B.id, 32); assert.match((await post(undo, { showId: B.id, dryRun: false })).b.message, /taken/);
    await db.delete(s.hostedEpisodes).where(eq(s.hostedEpisodes.id, squat.id));
    await post(undo, { showId: B.id, dryRun: false }); assert.deepEqual(await row(e.id), moved);
    await post(undo, { showId: B.id, dryRun: false }); assert.deepEqual(await row(e.id), e);
    // Asked twice at once: it moves once.
    const both = await Promise.all([post(path, ask), post(path, ask)]); assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    await post(undo, { showId: B.id, dryRun: false }); assert.deepEqual(await row(e.id), e);
  } finally { await wipe(); globalThis.fetch = realFetch; server.close(); }
});
