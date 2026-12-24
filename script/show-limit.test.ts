// Open shows each plan includes (24 Dec 2026): Growth 1, Scale 2, Pro 3. Made-up accounts. The database half needs a throwaway one:
// MV_METER_DB=postgres://…/mv_meter_test npx tsx script/show-limit.test.ts
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB ?? "";
if (DB && !/mv_meter_test/.test(DB)) throw new Error("Only a throwaway database.");
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://t@127.0.0.1:1/none";
const { SHOWS } = await import("../shared/tokens.ts");
assert.deepEqual(SHOWS, { growth: 1, creator: 2, pro: 3 });
// The help page and Ask Alex say the same numbers.
const { readFileSync } = await import("node:fs"), words = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
assert.ok(words("../client/src/lib/helpGuides.ts").includes(`Growth includes ${SHOWS.growth} show, Scale includes ${SHOWS.creator}, and Pro includes ${SHOWS.pro}.`));
assert.ok(words("../server/help.ts").includes(`Growth ${SHOWS.growth}, Scale ${SHOWS.creator}, Pro ${SHOWS.pro}. It only limits ADDING`));

if (DB) {
  const { db, storage, schemaIsReady } = await import("../server/storage.ts"), { sql } = await import("drizzle-orm"), { showCounts } = await import("../server/showLimit.ts");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test"); await schemaIsReady();
  const at = new Date().toISOString(), P = "showlimit.", who = (n: string) => `${P}${n}@example.com`, was = await storage.getSetting("newsletter:only");
  const clear = async () => { await db.execute(sql`delete from hosted_episodes where show_id in (select id from hosted_shows where email like ${`${P}%`})`); await db.execute(sql`delete from trash where email like ${`${P}%`}`); await db.execute(sql`delete from podcaster_profiles where email like ${`${P}%`}`); await db.execute(sql`delete from site_settings where key like ${`show-limit:${P}%`}`); for (const [t, c] of [["hosted_shows", "email"], ["postify_subscriptions", "email"], ["admin_users", "email"]] as const) await db.execute(sql`delete from ${sql.identifier(t)} where ${sql.identifier(c)} like ${`${P}%`}`); };
  let n = 0;
  const show = (email: string, o: { archived?: boolean; moved?: boolean } = {}) => db.execute(sql`insert into hosted_shows (email, slug, title, guid, archived_at, new_feed_url, created_at, updated_at) values (${email}, ${`showlimit-${++n}`}, ${`Show ${n}`}, ${`showlimit-guid-${n}`}, ${o.archived ? at : ""}, ${o.moved ? "https://feeds.example.com/x" : ""}, ${at}, ${at})`);
  const plan = (email: string, key: string, status = "active") => db.execute(sql`insert into postify_subscriptions (email, plan, status, created_at, updated_at) values (${email}, ${key}, ${status}, ${at}, ${at})`);
  await clear();
  try {
    const own = (e: string) => e.startsWith(P), none = await showCounts(own); // other tests share this database: only our own accounts
    await show(who("one")); await show(who("one"), { archived: true }); await show(who("one"), { moved: true }); // one open
    await show(who("two")); await show(who("two")); // Growth with two: over
    await plan(who("scale"), "creator", "past_due"); await show(who("scale")); await show(who("scale"));
    await plan(who("pro"), "pro", "comped"); for (let i = 0; i < 4; i++) await show(who("pro")); // over
    await plan(who("left"), "pro", "canceled"); await show(who("left")); await show(who("left")); // Growth again: over
    await db.execute(sql`insert into admin_users (email, created_at) values (${who("admin")}, ${at})`); await show(who("admin")); await show(who("admin"));
    await storage.setSetting("newsletter:only", JSON.stringify([{ account: "mv-988", email: who("ocs") }])); await show(who("ocs")); await show(who("ocs"));
    const got = await showCounts(own), d = (k: "growth" | "creator" | "pro") => Object.fromEntries(Object.entries(got.plans[k]).map(([f, v]) => [f, v - none.plans[k][f as "one"]]));
    assert.deepEqual(d("growth"), { one: 1, two: 2, three: 0, more: 0, over: 2 }); assert.deepEqual(d("creator"), { one: 0, two: 1, three: 0, more: 0, over: 0 }); assert.deepEqual(d("pro"), { one: 0, two: 0, three: 0, more: 1, over: 1 });
    assert.equal(got.notLimited.two - none.notLimited.two, 2); assert.equal(got.over - none.over, 3); assert.ok(!JSON.stringify(got).includes("@"));

    // The limit itself, through the real routes.
    process.env.SESSION_SECRET ||= "show-limit-test";
    const session = await import("../server/session.ts"), express = (await import("express")).default, { registerHosting, bringInShow } = await import("../server/hosting.ts"), { registerTrash } = await import("../server/trash.ts"), { registerShowLimit, showLimitOf } = await import("../server/showLimit.ts");
    const pass = (_q: unknown, _r: unknown, next: () => void) => next(), app = express(); app.use(express.json()); registerHosting(app, pass as never); registerTrash(app, session.requireHostSession); registerShowLimit(app, pass as never);
    const up = app.listen(0), base = `http://127.0.0.1:${(up.address() as { port: number }).port}`;
    const call = async (as: string, method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie: session.shortHostSession(as, 600_000).split(";")[0] }, ...(body ? { body: JSON.stringify(body) } : {}) }); const t = await r.text(); assert.ok(!t.startsWith("<"), `${method} ${path} ${r.status}: ${t.slice(0, 300)}`); return { status: r.status, body: JSON.parse(t) }; };
    const add = (as: string, title = "One more") => call(as, "POST", "/api/host/hosting/shows", { title }), open = async (e: string) => (await showLimitOf(e))?.open, SHOWS_URL = "/api/host/hosting/shows";
    const feed = (t: string) => ({ title: t, guid: `showlimit-feed-${t}`, description: "", author: "", ownerName: "", ownerEmail: "", artwork: "", category: "", subcategory: "", language: "en", explicit: false, type: "episodic", link: "", copyright: "", items: [{ title: "Ep", guid: `showlimit-long-episode-guid-${t}`, url: "https://x.example.com/a.mp3", mime: "audio/mpeg", length: 1, duration: 1, notes: "", episode: null, season: null, episodeType: "full", explicit: false, image: "", published: at }] }) as never;
    const G = "Your plan includes 1 show. Scale has 2, and Pro has 3.", S = "Your plan includes 2 shows. Pro has 3.", PR = "Your plan includes 3 shows. Need more? Contact us.";
    // Growth: the first is made; of two pressed at once, only one is. Then the words, and the page has them before they press.
    const N = who("new"), two = await Promise.all([add(N), add(N)]);
    assert.deepEqual(two.map((r) => r.status).sort(), [201, 402]); assert.equal(await open(N), 1);
    assert.deepEqual((await add(N)).body, { message: G, showLimit: { message: G, button: "plans" } });
    assert.deepEqual((await call(N, "GET", "/api/host/hosting")).body.showLimit, { message: G, button: "plans" });
    // Scale and Pro.
    assert.equal((await add(who("scale"))).body.message, S); const pro = await add(who("pro")); assert.equal(pro.body.message, PR); assert.equal(pro.body.showLimit.button, "contact");
    // A feed: refused when it would be one more, and it leaves nothing behind. Into the empty show they have, it goes.
    const first = Number((two.find((r) => r.status === 201)!.body as { id: number }).id);
    await db.execute(sql`update hosted_shows set description = 'Theirs, set up already' where id = ${first}`);
    const no = await bringInShow(N, "https://feeds.example.com/showlimit-a.xml", feed("a")) as { status: number; message: string }; assert.equal(no.status, 402); assert.equal(no.message, G); assert.equal(await open(N), 1);
    const E = who("empty"); await add(E, "My podcast"); assert.ok("show" in (await bringInShow(E, "https://feeds.example.com/showlimit-b.xml", feed("b")))); assert.equal(await open(E), 1);
    // Archived: brought back only with room. The team's own switch isn't here.
    const found = (await db.execute(sql`select id from hosted_shows where email = ${who("one")} and archived_at <> ''`)) as unknown as { rows?: { id: number }[] } & { id: number }[], [arch] = found.rows ?? found; const back = `${SHOWS_URL}/${arch.id}/archive`;
    assert.equal((await call(who("one"), "PUT", back, { archived: false })).body.message, G);
    // Over already: nothing is taken, and what they have can still be changed.
    assert.equal(await open(who("two")), 2); const mine = (await call(who("two"), "GET", "/api/host/hosting")).body.shows as { show: { id: number } }[]; assert.equal(mine.length, 2);
    assert.equal((await call(who("two"), "PATCH", `${SHOWS_URL}/${mine[1].show.id}`, { title: "Renamed" })).status, 200);
    // Deleted by mistake: it goes back even over the number, unless they've added another since.
    const title = "Renamed", bin = async (e: string) => (await call(e, "GET", "/api/host/trash")).body as { id: number }[];
    assert.equal((await call(who("two"), "DELETE", `${SHOWS_URL}/${mine[1].show.id}`, { confirm: title })).status, 200);
    assert.equal((await call(who("two"), "POST", `/api/host/trash/${(await bin(who("two")))[0].id}/restore`)).status, 200); assert.equal(await open(who("two")), 2);
    assert.equal((await call(N, "DELETE", `${SHOWS_URL}/${first}`, { confirm: "One more" })).status, 200); assert.equal((await add(N, "Another")).status, 201);
    const held = await call(N, "POST", `/api/host/trash/${(await bin(N))[0].id}/restore`); assert.equal(held.status, 402); assert.equal(held.body.message, G); assert.equal((await bin(N)).length, 1); // still there to put back
    // No limit: admins and the OCS account. One account's own number, and back to its plan's.
    for (const e of ["admin", "ocs"]) { assert.equal((await add(who(e))).status, 201); assert.equal((await call(who(e), "GET", "/api/host/hosting")).body.showLimit, undefined); }
    await db.execute(sql`insert into podcaster_profiles (email, created_at, updated_at) values (${N}, ${at}, ${at})`);
    const set = (shows: unknown) => call(N, "POST", "/api/admin/show-limit", { email: N, shows }); assert.equal((await set(0)).status, 400);
    if (await storage.getProfileByEmail(N)) {
      assert.deepEqual((await set(2)).body, { unlimited: false, max: 2, open: 1 }); assert.equal((await add(N)).status, 201); assert.equal((await add(N)).body.message, "Your plan includes 2 shows. Pro has 3.");
      assert.equal((await set("unlimited")).body.unlimited, true); assert.equal((await add(N)).status, 201); assert.equal((await set(null)).body.max, 1); assert.equal(await open(N), 3);
    } else throw new Error("no test profile");
    up.close();
  } finally { await clear(); await storage.setSetting("newsletter:only", was ?? ""); }
}
console.log(`show-limit: ok${DB ? " (with the database)" : ""}`);
process.exit(0);
