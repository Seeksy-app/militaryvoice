// The episode page (24 Dec 2026): its video for the owner, and a description suggested, never saved, when the box is empty.
// Made-up accounts; Claude is never called (fetch is replaced). MV_METER_DB=postgres://…/mv_meter_test npx tsx script/episode-page.test.ts
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB ?? "";
if (DB && !/mv_meter_test/.test(DB)) throw new Error("Only a throwaway database.");
if (DB) {
  for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB;
  process.env.ANTHROPIC_API_KEY = "test-key"; process.env.SESSION_SECRET ||= "episode-page-test";
  Object.assign(process.env, { R2_ACCOUNT_ID: "acct", R2_ACCESS_KEY_ID: "test-id", R2_SECRET_ACCESS_KEY: "test-secret", R2_BUCKET: "test-bucket" });
  const { db, storage, schemaIsReady } = await import("../server/storage.ts"), { sql } = await import("drizzle-orm"), session = await import("../server/session.ts"), express = (await import("express")).default, { registerHosting, autoWriteSweep } = await import("../server/hosting.ts");
  const list = <T,>(r: unknown) => ((r as { rows?: T[] }).rows ?? (r as T[]));
  assert.equal(list<{ d: string }>(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test"); await schemaIsReady();
  const ME = "epage.host@example.com", OTHER = "epage.other@example.com", at = new Date().toISOString(), old = "2026-10-01T00:00:00.000Z";
  const clear = async () => { await db.execute(sql`delete from hosted_episodes where show_id in (select id from hosted_shows where email in (${ME}, ${OTHER}))`); await db.execute(sql`delete from hosted_shows where email in (${ME}, ${OTHER})`); await db.execute(sql`delete from recordings where id between 991001 and 991009`); await db.execute(sql`delete from show_transcripts where email in (${ME}, ${OTHER})`); await db.execute(sql`delete from site_settings where key ~ '^episode-(draft|video):99100[0-9]$'`); };
  await clear();
  const [show] = list<{ id: number }>(await db.execute(sql`insert into hosted_shows (email, slug, title, guid, created_at, updated_at) values (${ME}, 'epage', 'Sample Show', 'epage-guid', ${at}, ${at}) returning id`));
  const talk = JSON.stringify([[0, 9, "A", "Today we talk about finding work after the Navy, and what helped. ".repeat(4)]]);
  const rec = (id: number, url: string, words = talk, email = ME) => db.execute(sql`insert into recordings (id, event_id, studio_id, email, title, egress_id, status, url, started_at, transcript_json) values (${id}, 0, 0, ${email}, 'Session', ${`EG_${id}`}, 'Ready', ${url}, ${at}, ${words})`);
  const ep = (id: number, recId: number | null, o: { text?: string; status?: string; audio?: string; made?: string; title?: string } = {}) => db.execute(sql`insert into hosted_episodes (id, show_id, title, description, recording_id, audio_key, mime, status, guid, published_at, created_at) values (${id}, ${show.id}, ${o.title ?? "A title they typed"}, ${o.text ?? ""}, ${recId}, ${o.audio ?? "show-assets/a.mp3"}, 'audio/mpeg', ${o.status ?? "published"}, ${`epage-${id}`}, ${at}, ${o.made ?? old})`);
  await rec(991001, "recordings/a.mp4"); await rec(991002, "recordings/b.mp3"); await rec(991003, "recordings/c.mp4", talk, OTHER); await rec(991004, "recordings/d.mp4", "");
  await ep(991001, 991001); await ep(991002, 991002); await ep(991003, 991003); await ep(991004, 991004); await ep(991005, 991001, { text: "Theirs." }); await ep(991006, 991001, { audio: "" }); await ep(991007, 991001, { status: "draft", made: at });
  const real = globalThis.fetch; let asked = 0, fail = false;
  globalThis.fetch = (async (u: unknown, init?: RequestInit) => {
    if (!/anthropic/.test(String((u as { url?: string })?.url ?? u))) return real(u as string, init);
    asked++; await new Promise((r) => setTimeout(r, 60)); if (fail) return Response.json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, { status: 400 });
    return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: JSON.stringify({ title: "Work after the Navy", description: `Draft ${asked}` }) }], usage: { input_tokens: 5, output_tokens: 6 } });
  }) as typeof fetch;
  const app = express(); app.use(express.json()); registerHosting(app, ((_q: unknown, _r: unknown, n: () => void) => n()) as never); const up = app.listen(0), base = `http://127.0.0.1:${(up.address() as { port: number }).port}/api/host/hosting/episodes`;
  const go = async (as: string, method: string, path: string) => real(base + path, { method, redirect: "manual", headers: as ? { cookie: session.shortHostSession(as, 600_000).split(";")[0] } : {} }), tip = async (id: number, as = ME) => { const r = await go(as, "POST", `/${id}/suggest-description`); return { status: r.status, ...(await r.json() as { state?: string; description?: string }) }; };
  const row = async (id: number) => list<{ title: string; description: string; auto_write: string }>(await db.execute(sql`select title, description, auto_write from hosted_episodes where id = ${id}`))[0];
  try {
    // The video: a signed address, for its owner only; the finished one with the intro and outro first; audio only says so.
    let r = await go(ME, "GET", "/991001/video"); assert.equal(r.status, 302); assert.match(r.headers.get("location")!, /recordings\/a\.mp4\?.*X-Amz-Signature=/); assert.match(r.headers.get("cache-control")!, /no-store/);
    await storage.setSetting("episode-video:991001", "show-assets/finished.mp4"); r = await go(ME, "GET", "/991001/video"); assert.match(r.headers.get("location")!, /show-assets\/finished\.mp4/);
    for (const [as, id, code] of [[ME, 991002, 404], [ME, 991003, 404], [OTHER, 991001, 404], [ME, 991099, 404], [ME, "x", 404], ["", 991001, 401]] as const) assert.equal((await go(as, "GET", `/${id}/video`)).status, code, `${as || "signed out"} ${id}`);
    // The suggestion: two asks at once write it once; asked again, the kept one; nothing is saved on the episode.
    const two = await Promise.all([tip(991001), tip(991001)]); assert.deepEqual(two.map((x) => x.description), ["Draft 1", "Draft 1"]); assert.equal(two[0].state, "done");
    assert.equal((await tip(991001)).description, "Draft 1"); assert.equal(asked, 1); assert.deepEqual(await row(991001), { title: "A title they typed", description: "", auto_write: "" });
    // Words in the box, no audio, somebody else's: nothing. No words yet: we listen first.
    assert.equal((await tip(991005)).state, "none"); assert.equal((await tip(991006)).state, "none"); assert.equal((await tip(991001, OTHER)).status, 404); assert.equal((await tip(991004)).state, "working"); assert.equal(asked, 1);
    // What was said changed: written again. It fails quietly.
    await db.execute(sql`update recordings set transcript_json = ${talk.replace("Navy", "Army")} where id = 991001`); assert.equal((await tip(991001)).description, "Draft 2");
    fail = true; assert.equal((await tip(991002)).state, "failed"); fail = false; const before = asked;
    // A new draft is filled by itself, with the draft the page may have shown already; what they typed stays. An episode that's out isn't touched.
    const shown = (await tip(991007)).description; assert.equal(asked, before + 1); await autoWriteSweep(); assert.equal(asked, before + 1);
    assert.deepEqual(await row(991007), { title: "A title they typed", description: shown, auto_write: "done" }); assert.equal((await row(991001)).description, "");
  } finally { globalThis.fetch = real; up.close(); await clear(); }
}
console.log(`episode-page: ok${DB ? " (with the database)" : ""}`);
process.exit(0);
