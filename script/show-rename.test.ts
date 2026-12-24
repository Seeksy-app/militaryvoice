// Closing a show that became another one: forward and archive, a clip's title band, one text (24 Dec 2026).
// Run: npx tsx script/show-rename.test.ts   With MV_METER_DB=postgres://…/mv_meter_test (a throwaway local database) it asks the routes too.
import assert from "node:assert/strict";
import sharp from "sharp";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";
const { titleBand } = await import("../agent/clipBand.js");
const { renamed, swapBand, seenOf, registerClipBandSwap } = await import("../server/clipBandSwap.js");
const { registerShowForward, forwardedTo } = await import("../server/showForward.js");
const { fixOnce, registerTextFix } = await import("../server/textFix.js");
const OLD = "Old Name Show", NEW = "New Name";

// Words.
const clip = (m = {}) => ({ id: 1, title: "A title", subtitle: `${OLD} · A guest`, editSubtitle: "", editStatus: "", ...m }) as never;
assert.deepEqual(renamed(clip(), OLD, NEW), { subtitle: `${NEW} · A guest`, editSubtitle: "" });
assert.deepEqual(renamed(clip({ editSubtitle: OLD }), OLD, "$& Show"), { subtitle: "$& Show · A guest", editSubtitle: "$& Show" });
assert.match(renamed(clip({ editStatus: "queued" }), OLD, NEW) as string, /being changed/);
assert.match(renamed(clip({ subtitle: "Another" }), OLD, NEW) as string, /isn't on/);
for (const v of [undefined, "", " ", 5]) { assert.equal(typeof renamed(clip(), v, NEW), "string"); assert.equal(typeof renamed(clip(), OLD, v), "string"); }
assert.deepEqual(fixOnce("of ward winning play", "of ward winning", "of the award-winning"), { text: "of the award-winning play" });
assert.match(fixOnce("a a", "a", "b") as string, /2 times/); assert.match(fixOnce("x", "a", "b") as string, /aren't there/); assert.match(fixOnce("a", "a", " ") as string, /empty/); assert.equal(typeof fixOnce("a", "", "b"), "string");

// The picture: the band changes, what's under it doesn't, and a picture without the band is left alone.
const photo = await sharp({ create: { width: 1080, height: 1920, channels: 3, background: "#3a7d44" } }).png().toBuffer();
const withBand = async (sub: string, w = 1080) => sharp(await sharp(photo).composite([{ input: await titleBand("A title", 1080, 220, sub.toUpperCase()), left: 0, top: 0 }]).png().toBuffer()).resize(w).jpeg({ quality: 88 }).toBuffer();
const diff = async (a: Buffer, b: Buffer, top: number, height: number, w: number) => { const f = (x: Buffer) => sharp(x).extract({ left: 0, top, width: w, height }).removeAlpha().raw().toBuffer(); const [p, q] = await Promise.all([f(a), f(b)]); let n = 0; for (let i = 0; i < p.length; i++) n += Math.abs(p[i] - q[i]); return n / p.length; };
for (const w of [1080, 720]) {
  const h = Math.round((w * 220) / 1080), was = await withBand(OLD, w), out = await swapBand(was, "A title", OLD, NEW);
  assert.ok(out); assert.ok((await diff(out, await withBand(NEW, w), 0, h, w)) < 3, "the new band"); assert.ok((await diff(out, was, h + 8, 300, w)) < 1.5, "the picture under it");
}
assert.equal(await swapBand(await sharp(photo).jpeg().toBuffer(), "A title", OLD, NEW), null, "their own picture, without a band");
assert.equal(await swapBand(await withBand("Another Name Here"), "A title", OLD, NEW), null, "a band with another name on it");
assert.equal(await swapBand(await withBand(NEW), "A title", OLD, NEW), null, "already done");
// Drawn a pixel higher and to the left, as the clip maker's own computer can: still ours to change.
const nudged = await sharp(await sharp(photo).composite([{ input: await sharp(await titleBand("A title", 1080, 220, OLD.toUpperCase())).extract({ left: 1, top: 1, width: 1079, height: 219 }).png().toBuffer(), left: 0, top: 0 }]).png().toBuffer()).jpeg({ quality: 86 }).toBuffer();
assert.ok(await swapBand(nudged, "A title", OLD, NEW), "a pixel off");
assert.equal(await swapBand(await sharp({ create: { width: 1000, height: 150, channels: 3, background: "#000" } }).jpeg().toBuffer(), "A title", OLD, NEW), null);

if (DB) {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql, eq, inArray } = await import("drizzle-orm"), S = await import("../shared/schema.js"), express = (await import("express")).default;
  const { FEED_ORIGIN } = await import("../server/origins.js"), { lookOf } = await import("../server/clipPictures.js");
  const n = (await db.execute(sql`select current_database() as d`)) as unknown as { d: string }[]; assert.equal(n[0].d, "mv_meter_test");
  await schemaIsReady();
  const files = new Map<string, Buffer>(), app = express(); app.use(express.json());
  app.use("/store", (q, r) => { const b = files.get(decodeURIComponent(q.path.slice(1))); return b ? r.type("application/octet-stream").send(b) : r.status(404).end(); });
  const admin = ((q: any, r: any, next: () => void) => (q.headers["x-admin"] ? next() : r.status(401).json({}))) as never;
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, at = (k: string) => `${base}/store/${k}`;
  registerShowForward(app, admin); registerTextFix(app, admin);
  registerClipBandSwap(app, admin, { upload: async (f) => ({ uploadUrl: "x", publicUrl: at(`show-assets/${f}`) }), put: async (k, b) => void files.set(k, b), link: async (k) => at(k) });
  const post = async (path: string, body: object, ok = true) => { const r = await fetch(`${base}/api/admin/${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(ok ? { "x-admin": "1" } : {}) }, body: JSON.stringify(body) }); return [r.status, await r.json()] as [number, any]; };
  const tag = Math.random().toString(36).slice(2, 8), me = `rename-${tag}@example.com`;
  const show = async (slug: string, email = me) => (await db.insert(S.hostedShows).values({ email, title: slug, slug: `${slug}-${tag}`, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" } as never).returning())[0];
  const [a, b, other] = [await show("old"), await show("new"), await show("else", `x${me}`)];
  const [ep] = await db.insert(S.hostedEpisodes).values({ showId: a.id, email: me, title: "One", description: "of ward winning play", guid: `g-${tag}`, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" } as never).returning();
  const [rec] = await db.insert(S.recordings).values({ eventId: 1, studioId: 1, email: me, title: `${OLD} Ep 1`, egressId: `r-${tag}`, startedAt: "2099-01-01T00:00:00.000Z", url: "r", status: "Ready", durationSec: 60 } as never).returning();
  const showNow = async (id: number) => (await db.select().from(S.hostedShows).where(eq(S.hostedShows.id, id)))[0];
  try {
    // Forward and archive.
    const f = (body: object, id = a.id, ok = true) => post(`hosted-shows/${id}/forward`, body, ok);
    assert.equal((await f({ toShowId: b.id }, a.id, false))[0], 401); assert.equal((await f({}))[0], 400); assert.equal((await f({ toShowId: a.id }))[0], 400);
    assert.equal((await f({ toShowId: 999999999 }))[0], 404); assert.match((await f({ toShowId: other.id }))[1].message, /different owners/); assert.match((await f({ toShowId: b.id }))[1].message, /still has 1 episode\./);
    await db.update(S.hostedEpisodes).set({ showId: b.id }).where(eq(S.hostedEpisodes.id, ep.id));
    assert.equal((await f({ toShowId: b.id }))[1].dryRun, true); assert.deepEqual(await showNow(a.id), a, "a dry run writes nothing"); assert.equal(await forwardedTo(a), null);
    const both = await Promise.all([f({ toShowId: b.id, dryRun: false }), f({ toShowId: b.id, dryRun: false })]); assert.deepEqual(both.map((x) => x[0]).sort(), [200, 409]);
    const shut = await showNow(a.id); assert.equal(shut.newFeedUrl, `${FEED_ORIGIN}/feed/${b.slug}`); assert.ok(shut.archivedAt); assert.equal((await forwardedTo(shut))?.id, b.id);
    assert.equal(await forwardedTo({ email: me, newFeedUrl: "https://another-host.example/feed/x" }), null); assert.equal(await forwardedTo({ email: "someone@example.com", newFeedUrl: shut.newFeedUrl }), null);
    assert.deepEqual(await showNow(b.id), b, "the other show is as it was");
    assert.equal((await f({ undo: true }))[1].dryRun, true); assert.equal((await f({ undo: true, dryRun: false }))[1].undone, true);
    assert.deepEqual({ ...(await showNow(a.id)), updatedAt: "" }, { ...a, updatedAt: "" }); assert.equal((await f({ undo: true }))[0], 404);

    // One text.
    const t = { kind: "recording-title", id: rec.id, from: OLD, to: NEW }, e = { kind: "episode-notes", id: ep.id, from: "ward winning", to: "award-winning" };
    assert.equal((await post("text-fix", t, false))[0], 401); assert.equal((await post("text-fix", { ...t, kind: "x" }))[0], 400); assert.equal((await post("text-fix", { ...t, id: 999999999 }))[0], 404);
    assert.equal((await post("text-fix", t))[1].dryRun, true); assert.equal((await db.select().from(S.recordings).where(eq(S.recordings.id, rec.id)))[0].title, rec.title);
    assert.equal((await post("text-fix", { ...t, dryRun: false }))[1].after, `${NEW} Ep 1`); assert.equal((await post("text-fix", { ...t, dryRun: false }))[0], 409); assert.equal((await post("text-fix", { ...e, dryRun: false }))[1].after, "of award-winning play");
    assert.deepEqual((await db.select().from(S.recordings).where(eq(S.recordings.id, rec.id)))[0], { ...rec, title: `${NEW} Ep 1` });

    // A clip.
    const big = Buffer.alloc(20_000, 1), v = `show-assets/clips/a${tag}-vertical.mp4`, q = `show-assets/clips/a${tag}-square.mp4`; files.set(v, big); files.set(q, big);
    const [c] = await db.insert(S.clips).values({ recordingId: rec.id, email: me, title: "A title", subtitle: OLD, editSubtitle: OLD, verticalUrl: at(v), squareUrl: at(q), url: "w", startSec: 1, endSec: 30, createdAt: "2026-01-01T00:00:00.000Z" } as never).returning();
    const look = lookOf(c), pic = async (shape: string, by: string, jpg: Buffer, l = look) => { const key = `show-assets/${Date.now()}-${"a".repeat(12)}-${by}-${shape}-${tag}.jpg`; files.set(key, jpg); return (await db.insert(S.clipPictures).values({ clipId: c.id, shape, by, key, look: l, updatedAt: "2026-01-01" } as never).returning())[0]; };
    const p1 = await pic("vertical", "host", await withBand(OLD)), p2 = await pic("square", "host", await sharp(photo).jpeg().toBuffer()), p3 = await pic("wide", "auto", await sharp(photo).jpeg().toBuffer()), p4 = await pic("vertical", "auto", await withBand(OLD), "an older look");
    const clipNow = async () => (await db.select().from(S.clips).where(eq(S.clips.id, c.id)))[0], picsNow = async () => new Map((await db.select().from(S.clipPictures).where(eq(S.clipPictures.clipId, c.id))).map((p) => [p.id, p]));
    const w = { from: OLD, to: NEW }, path = `clips/${c.id}/band-swap`;
    assert.equal((await post(path, w, false))[0], 401); assert.equal((await post(`${path}/undo`, {}))[0], 404); assert.equal((await post("clips/999999999/band-swap", w))[0], 404);
    const plan = (await post(path, w))[1]; assert.equal(plan.dryRun, true); assert.equal(plan.now, NEW); assert.equal(plan.seen, seenOf(c)); assert.deepEqual(await clipNow(), c);
    const up = (await post(`${path}/upload`, {}))[1].files, send = { ...w, seen: plan.seen, dryRun: false, files: { vertical: up.vertical.publicUrl, square: up.square.publicUrl } };
    assert.match((await post(path, send))[1].message, /isn't there yet/);
    for (const s of ["vertical", "square"]) files.set(up[s].publicUrl.split("/store/")[1], big);
    assert.equal((await post(path, { ...send, files: { ...send.files, square: up.vertical.publicUrl } }))[0], 400); assert.equal((await post(path, { ...send, files: { vertical: send.files.vertical } }))[0], 400); assert.equal((await post(path, { ...send, files: { ...send.files, square: "https://elsewhere.example/show-assets/clips/x.mp4" } }))[0], 400);
    await db.update(S.clips).set({ title: "They typed this" }).where(eq(S.clips.id, c.id)); assert.match((await post(path, send))[1].message, /changed since you looked/); await db.update(S.clips).set({ title: c.title }).where(eq(S.clips.id, c.id));
    await db.update(S.clips).set({ editStatus: "running" }).where(eq(S.clips.id, c.id)); assert.match((await post(path, send))[1].message, /being changed/); await db.update(S.clips).set({ editStatus: "" }).where(eq(S.clips.id, c.id));
    assert.deepEqual(await clipNow(), c, "nothing written by any of those");
    const two = await Promise.all([post(path, send), post(path, send)]); assert.deepEqual(two.map((x) => x[0]).sort(), [200, 409]);
    const did = two.find((x) => x[0] === 200)![1]; assert.equal(did.thumbnails, 1); assert.deepEqual(did.ownPictures, ["square"]);
    const after = await clipNow(), pics = await picsNow(); assert.deepEqual(after, { ...c, subtitle: NEW, editSubtitle: NEW, verticalUrl: send.files.vertical, squareUrl: send.files.square }, "only the name and the two files");
    for (const p of [p1, p2, p3]) assert.equal(pics.get(p.id)!.look, lookOf(after), "still shown"); assert.notEqual(pics.get(p1.id)!.key, p1.key); assert.equal(pics.get(p2.id)!.key, p2.key); assert.deepEqual(pics.get(p4.id), p4);
    assert.ok((await diff(files.get(pics.get(p1.id)!.key)!, await withBand(NEW), 0, 220, 1080)) < 3);
    assert.ok(files.has(v) && files.has(q) && files.has(p1.key), "the old files stay");
    // Undo, but not over something they did since.
    await db.update(S.clips).set({ subtitle: "Theirs" }).where(eq(S.clips.id, c.id)); assert.equal((await post(`${path}/undo`, { dryRun: false }))[0], 409); await db.update(S.clips).set({ subtitle: NEW }).where(eq(S.clips.id, c.id));
    await db.update(S.clipPictures).set({ key: "theirs" }).where(eq(S.clipPictures.id, p2.id));
    assert.equal((await post(`${path}/undo`, {}))[1].dryRun, true); assert.equal((await post(`${path}/undo`, { dryRun: false }))[1].undone, true);
    assert.deepEqual(await clipNow(), c); const back = await picsNow(); assert.deepEqual(back.get(p1.id), p1); assert.deepEqual(back.get(p3.id), p3); assert.equal(back.get(p2.id)!.key, "theirs"); assert.equal((await post(`${path}/undo`, {}))[0], 404);
    await db.delete(S.clipPictures).where(eq(S.clipPictures.clipId, c.id)); await db.delete(S.clips).where(eq(S.clips.id, c.id));
  } finally {
    await db.delete(S.hostedEpisodes).where(eq(S.hostedEpisodes.id, ep.id)); await db.delete(S.recordings).where(eq(S.recordings.id, rec.id)); await db.delete(S.hostedShows).where(inArray(S.hostedShows.id, [a.id, b.id, other.id])); server.close();
  }
}
console.log(`show-rename: ok${DB ? " (with the routes)" : ""}`);
process.exit(0);
