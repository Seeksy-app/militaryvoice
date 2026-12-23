// Save in the post window, through the site's own routes, on a throwaway local database with a stand-in for the
// service that posts. Nothing leaves this computer.
//   SAVED_TEST_DB=postgres://…/savedposts_test npx tsx scripts/saved-posts-test.ts
import express from "express";
const DB = process.env.SAVED_TEST_DB ?? "";
if (!/@?(localhost|127\.0\.0\.1)[:/]/.test(DB)) throw new Error("SAVED_TEST_DB must be on this machine.");
for (const k of Object.keys(process.env)) if (/KEY|SECRET|TOKEN|URL|PASSWORD/i.test(k)) delete process.env[k];
process.env.POSTGRES_URL = process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL = DB;
process.env.SESSION_SECRET = "test-secret-for-this-run-only"; process.env.UPLOAD_POST_API_KEY = "test";
process.env.R2_ACCOUNT_ID = process.env.R2_ACCESS_KEY_ID = process.env.R2_SECRET_ACCESS_KEY = "made-up"; // links are signed here, never fetched
const real = globalThis.fetch;
const sent: { path: string; form: FormData }[] = [];
let answer: "ok" | "refuse" | "gone" | "error" | "drop" | "slow" = "ok";
globalThis.fetch = (async (u: any, i?: any) => {
  const url = new URL(String(u?.url ?? u));
  if (url.hostname === "127.0.0.1") return real(u, i);
  if (url.hostname !== "api.upload-post.com") throw new Error(`no outside calls in this test: ${url.hostname}`);
  if (!/\/upload(_photos)?$/.test(url.pathname)) return Response.json({ success: true, history: [], in_progress: [], scheduled_posts: [] });
  sent.push({ path: url.pathname, form: i.body as FormData });
  if (answer === "slow") await new Promise((r) => setTimeout(r, 500));
  if (answer === "drop") throw new Error("fetch failed");
  if (answer === "refuse") return Response.json({ message: "That video is too short" }, { status: 400 });
  if (answer === "gone") return Response.json({ message: "Username not associated with any profile" }, { status: 400 });
  if (answer === "error") return Response.json({ message: "upstream" }, { status: 503 });
  const at = (i.body as FormData).get("scheduled_date") ?? ((i.body as FormData).get("add_to_queue") ? "2027-03-01T15:00:00.000Z" : undefined);
  return Response.json({ success: true, request_id: `r${sent.length}`, ...(at ? { job_id: `j${sent.length}`, scheduled_date: at } : {}) });
}) as typeof fetch;
console.error = () => {}; // the routes log each refusal this test makes on purpose

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown, seen?: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name, seen === undefined ? "" : JSON.stringify(seen)?.slice(0, 600)); } };
const { db, storage, schemaIsReady } = await import("../server/storage.js");
const { sql } = await import("drizzle-orm");
const s = await import("../shared/schema.js");
const [{ d }] = (await db.execute(sql`SELECT current_database() AS d`)) as unknown as { d: string }[];
if (d !== "savedposts_test") throw new Error(`Wrong database: ${d}`);
await schemaIsReady();
const { shortHostSession } = await import("../server/session.js");
const { registerRoutes } = await import("../server/routes.js");
const app = express(); app.use(express.json()); registerRoutes(app);
const server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const host = "host@example.com", other = "other@example.com", at = new Date().toISOString();
const call = async (method: string, path: string, body?: object, who = host) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(who ? { cookie: String(shortHostSession(who)) } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, j };
};
const n = async (table: string) => Number(((await db.execute(sql.raw(`select count(*)::int n from ${table}`))) as any)[0].n);
const S = "/api/host/saved-posts";
const list = async (who = host) => (await call("GET", S, undefined, who)).j as any[];
const wipe = async () => { await db.execute(sql`delete from saved_posts`); await db.execute(sql`delete from host_posts`); sent.length = 0; answer = "ok"; };

await wipe();
const [rls] = (await db.execute(sql`SELECT relrowsecurity AS on FROM pg_class WHERE relname = 'saved_posts'`)) as unknown as { on: boolean }[];
ok("the table is made, with row level security on", rls?.on === true, rls);
for (const who of [host, other]) {
  await storage.upsertProfile(who, { hostName: "Sam Host", podcastName: "The Test Show" } as any);
  await db.execute(sql`update podcaster_profiles set upload_post_username='mv-test' where email=${who}`);
  await storage.setSetting(`social-trial:${who}`, JSON.stringify({ start: at }));
}
const rec = async (who: string) => (await db.insert(s.recordings).values({ eventId: 0, studioId: 1, email: who, title: "A made-up episode", egressId: `T_${Math.random()}`, status: "Ready", url: "https://example.org/a.mp4", durationSec: 600, startedAt: at } as any).returning())[0];
const r1 = await rec(host), theirs = await rec(other);
const clip = async (who: string, recordingId: number, title: string) => (await db.insert(s.clips).values({ recordingId, email: who, title, startSec: 0, endSec: 30, url: "https://example.org/w.mp4", verticalUrl: "https://example.org/v.mp4", squareUrl: "https://example.org/s.mp4", createdAt: at } as any).returning())[0];
const c1 = await clip(host, r1.id, "A made-up clip"), c2 = await clip(host, r1.id, "Another clip"), theirClip = await clip(other, theirs.id, "Not yours");

// ---- keeping one ----
const key = "show-assets/1766500000000-0123456789ab-thumbnail.jpg", frame = "show-assets/1766500000000-ba9876543210-frame.jpg";
const full = {
  kind: "clip", refId: c1.id, mediaKey: "", platforms: ["youtube", "linkedin"], shape: "square", title: "  Half a title ", description: "Line one\n\nLine two #tag ",
  liOwn: true, liText: "For LinkedIn", youtube: { privacyStatus: "unlisted", tags: "army, va", madeForKids: true, notifySubscribers: false }, thumb: { key, frameKey: frame, titled: "Old title", own: false, cover: false },
};
const same = (x: any, y: any) => ["kind", "refId", "mediaKey", "platforms", "shape", "title", "description", "liOwn", "liText", "youtube", "thumb"].every((k) => JSON.stringify(x[k]) === JSON.stringify(y[k]));
const a = await call("POST", S, full);
ok("everything in the window comes back as it was left", a.status === 201 && same(a.j, full) && a.j.unsure === false, a);
ok("and again from the list, on another device", same((await list())[0], full) && (await list()).length === 1);
const bare = await call("POST", S, { kind: "clip", refId: c2.id });
ok("no accounts, no title and no words is fine", bare.status === 201 && bare.j.title === "" && bare.j.platforms.length === 0 && bare.j.thumb === null, bare);
await call("DELETE", `${S}/${bare.j.id}`);
const long = await call("PUT", `${S}/${a.j.id}`, { ...full, description: "x".repeat(6000), title: "New title", kind: "photo", refId: 999 });
ok("saving over it keeps one, long words and all, still of the same clip", long.status === 200 && long.j.description.length === 6000 && long.j.title === "New title" && long.j.kind === "clip" && long.j.refId === c1.id && (await n("saved_posts")) === 1, long.j?.title);
ok("a picture that isn't one of ours is dropped", (await call("PUT", `${S}/${a.j.id}`, { ...full, thumb: { key: "https://elsewhere.example/x.jpg" } })).j.thumb === null);
const ep = await call("POST", S, { ...full, kind: "recording", refId: r1.id, shape: "" });
const pic = await call("POST", S, { ...full, kind: "photo", refId: 0, mediaKey: key, shape: "", thumb: null });
ok("a whole episode and a picture are kept too", ep.j.kind === "recording" && ep.j.refId === r1.id && pic.j.mediaKey === key && pic.j.refId === 0, [ep, pic]);

// ---- never a post ----
ok("nothing was sent, and there are no posts", sent.length === 0 && (await n("host_posts")) === 0 && (await call("GET", "/api/host/posts")).j.length === 0);
const { runEpisodeClips } = await import("../server/episodeClips.js");
const { reconcileOverdue, retryYoutubeHolds } = await import("../server/postReconcile.js");
await runEpisodeClips(); await reconcileOverdue(); await retryYoutubeHolds();
ok("the jobs that send posts leave them alone", sent.length === 0 && (await n("saved_posts")) === 3 && (await n("host_posts")) === 0, sent.map((x) => x.path));

// ---- whose it is ----
const pub = (id: number, body: object = {}, who = host) => call("POST", `/api/host/clips/${id}/publish`, { platforms: ["youtube"], title: "T", description: "D", shape: "square", ...body }, who);
ok("another account sees none, and can't change, delete or post one", (await list(other)).length === 0 && (await call("PUT", `${S}/${a.j.id}`, full, other)).status === 404 && (await call("DELETE", `${S}/${a.j.id}`, undefined, other)).status === 200 && (await pub(theirClip.id, { savedId: a.j.id }, other)).j.savedGone === true && sent.length === 0 && (await n("saved_posts")) === 3);
ok("nor save one of someone else's clip or episode", (await call("POST", S, { ...full, refId: theirClip.id })).status === 400 && (await call("POST", S, { ...full, kind: "recording", refId: theirs.id })).status === 400);
ok("signed out is refused", (await call("GET", S, undefined, "")).status === 401 && (await call("POST", S, full, "")).status === 401);
ok("a saved post is only good for its own clip", (await pub(c2.id, { savedId: a.j.id })).status === 409 && sent.length === 0);
for (const bad of [0, -1, "abc", 99999999999, {}]) ok(`an odd id (${JSON.stringify(bad)}) posts nothing`, (await pub(c1.id, { savedId: bad })).status === 409 && sent.length === 0);

// ---- posting it ----
const kinds: [string, string, any, object][] = [
  ["a clip now", `/api/host/clips/${c1.id}/publish`, a.j, {}],
  ["an episode at a time", `/api/host/recordings/${r1.id}/publish`, ep.j, { scheduledAt: "2027-03-02T15:00:00.000Z" }],
  ["a picture in the next open slot", "/api/host/posts/photo", pic.j, { storageKey: key, queue: true, platforms: ["linkedin"] }],
];
for (const [what, path, saved, more] of kinds) {
  sent.length = 0;
  const posts = await n("host_posts"), kept = await n("saved_posts");
  const r = await call("POST", path, { platforms: ["youtube"], title: "T", description: "D", shape: "square", savedId: saved.id, ...more });
  ok(`${what}: sent once, one real post, and no saved copy left`, r.status === 200 && sent.length === 1 && (await n("host_posts")) === posts + 1 && (await n("saved_posts")) === kept - 1 && !(await list()).some((x) => x.id === saved.id), r);
}
sent.length = 0;
const twice = await pub(c1.id, { savedId: a.j.id });
ok("sending it again sends nothing and says so", twice.status === 409 && twice.j.savedGone === true && sent.length === 0, twice);
ok("changing one that's gone says so", (await call("PUT", `${S}/${a.j.id}`, full)).status === 404);

// ---- when it doesn't go ----
await wipe();
const mk = async () => (await call("POST", S, full)).j.id as number;
let id = await mk();
const mine = async () => (await list()).find((x) => x.id === id);
ok("our own checks refusing it leaves it as it was", (await pub(c1.id, { savedId: id, platforms: [] })).status === 400 && (await pub(c1.id, { savedId: id, scheduledAt: "2020-01-01T00:00:00Z" })).status === 400 && same(await mine(), full) && (await mine()).unsure === false && sent.length === 0);
for (const how of ["refuse", "gone"] as const) {
  answer = how; const r = await pub(c1.id, { savedId: id });
  ok(`a clear no (${how}) leaves it as it was, ready to try again`, r.status >= 400 && !r.j.savedUnsure && same(await mine(), full) && (await mine()).unsure === false && (await n("host_posts")) === 0, r);
}
for (const how of ["error", "drop"] as const) {
  await wipe(); id = await mk(); answer = how;
  const r = await pub(c1.id, { savedId: id });
  ok(`no clear answer (${how}) keeps it, marked to check first`, r.j.savedUnsure === true && /couldn't tell/.test(r.j.message) && same(await mine(), full) && (await mine()).unsure === true, r);
  answer = "ok"; sent.length = 0;
  const stop = await pub(c1.id, { savedId: id });
  ok("another device that hasn't been told is stopped", stop.status === 409 && stop.j.savedUnsure === true && sent.length === 0 && !!(await mine()), stop);
  await call("PUT", `${S}/${id}`, { ...full, title: "Edited" });
  ok("saving it again doesn't lose the warning", (await mine()).unsure === true && (await mine()).title === "Edited");
  ok("told, they can send it", (await pub(c1.id, { savedId: id, unsureOk: true })).status === 200 && sent.length === 1 && !(await mine()));
}

// ---- two at once, and one cut off ----
await wipe(); id = await mk(); answer = "slow";
const taps = [1, 2, 3].map(() => pub(c1.id, { savedId: id }));
await new Promise((r) => setTimeout(r, 250));
const during = [await call("PUT", `${S}/${id}`, full), await call("DELETE", `${S}/${id}`)];
const hidden = (await list()).length;
const got = await Promise.all(taps);
ok("three presses send one post", got.filter((r) => r.status === 200).length === 1 && got.filter((r) => r.status === 409).length === 2 && sent.length === 1 && (await n("host_posts")) === 1 && (await n("saved_posts")) === 0, got);
ok("while it's going out it can't be changed or deleted, and isn't listed", during.every((r) => r.status === 409) && hidden === 0, [during, hidden]);
await wipe(); id = await mk();
const cut = async (min: number) => db.execute(sql`update saved_posts set sending_at=${new Date(Date.now() - min * 60_000).toISOString()} where id=${id}`);
await cut(5);
ok("one that started five minutes ago is still held", !(await mine()) && (await pub(c1.id, { savedId: id })).status === 409 && sent.length === 0);
await cut(16);
ok("one cut off for good comes back, marked to check first", (await mine())?.unsure === true && sent.length === 0);
await wipe(); id = await mk(); await cut(16);
await db.insert(s.hostPosts).values({ email: host, kind: "clip", refId: c1.id, title: "T", platforms: "youtube", status: "sent", createdAt: new Date(Date.now() - 15 * 60_000).toISOString() } as any);
ok("but if its post was made, the saved copy goes", !(await mine()) && (await n("saved_posts")) === 0);

// ---- posting without a saved one, and limits ----
await wipe(); id = await mk();
ok("an ordinary post of the same clip works as before and leaves the saved one", (await pub(c1.id)).status === 200 && sent.length === 1 && same(await mine(), full));
await db.execute(sql`insert into saved_posts (email, kind, ref_id, created_at) select ${host}, 'clip', ${c1.id}, ${at} from generate_series(1, 99) g`);
ok("100 at most", (await call("POST", S, full)).status === 409 && (await call("PUT", `${S}/${id}`, full)).status === 200);
ok("deleting one sends nothing", (await call("DELETE", `${S}/${id}`)).j.ok === true && !(await mine()) && sent.length === 1);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
