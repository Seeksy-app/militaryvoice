// The guest's picture out of the video (24 Dec 2026): the worker's half on drawn pictures, and the server's half with a database when
// there is one. Made-up people, made-up storage, and nothing is asked of Claude. Run: npx tsx script/guest-stills.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import sharp from "sharp";
const DB = process.env.MV_METER_DB ?? "";
if (DB && !/mv_meter_test/.test(DB)) throw new Error("Only a throwaway database.");
process.env.POSTGRES_URL = process.env.DATABASE_URL = DB || "postgres://t@127.0.0.1:1/none";
Object.assign(process.env, { R2_ACCOUNT_ID: "fake", R2_ACCESS_KEY_ID: "fake", R2_SECRET_ACCESS_KEY: "fake", R2_BUCKET: "fake" });

// Everything the worker imports from outside agent/ is in its image, and asks for a new one when it changes.
{
  const docker = fs.readFileSync("agent/Dockerfile", "utf8"), render = fs.readFileSync("render.yaml", "utf8");
  for (const f of fs.readdirSync("agent").filter((n) => n.endsWith(".ts"))) for (const m of Array.from(fs.readFileSync(`agent/${f}`, "utf8").matchAll(/^(?:import|export)(?! type).* from "\.\.\/((?:shared|server)\/[\w/]+)\.js"/gm))) {
    assert.ok(docker.includes(`COPY ${m[1]}.ts ./${m[1]}.ts`), `${f} imports ${m[1]}.ts: the worker wouldn't start without it in agent/Dockerfile`);
    assert.ok(render.includes(`- ${m[1]}.ts`), `${m[1]}.ts in render.yaml`);
    assert.ok(!/^import (?!type).* from "\.\.?\/(?!assets\/)/m.test(fs.readFileSync(`${m[1]}.ts`, "utf8")), `${m[1]}.ts brings in nothing else`);
  }
}

const { makeStill, seenIn, eyesUp, offBars, hasBar, notLow } = await import("../agent/guestStill.ts");
const jobOf = (o = {}) => ({ recordingId: 1, claim: "c", url: "x", durationSec: 1600, hosts: ["Alex Sample"], guest: "", ...o });
// Our studio's two tiles on blue: the host a red head, the guest a green one, name tags in the corners.
const T = { host: { x: 16, y: 274, w: 938, h: 528 }, guest: { x: 966, y: 274, w: 938, h: 528 } };
const headIn = (t: { x: number; y: number; w: number; h: number }) => ({ x: t.x + 370, y: t.y + 90, w: 200, h: 260 });
const frame = async (n: number) => {
  const one = (t: typeof T.host, wall: string, skin: string) => { const h = headIn(t), dx = n % 3; return `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" fill="${wall}"/><rect x="${t.x + 40}" y="${t.y + 30}" width="180" height="200" fill="#998"/><ellipse cx="${h.x + 100 + dx}" cy="${h.y + 130}" rx="100" ry="130" fill="${skin}"/><rect x="${h.x - 60 + dx}" y="${h.y + 262}" width="320" height="${t.h - 352}" fill="#223"/><rect x="${t.x + 14}" y="${t.y + t.h - 50}" width="150" height="36" fill="#fff"/>`; };
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#0a3a8c"/>${one(T.host, "#443322", "#ff0000")}${one(T.guest, "#d8d0c4", "#00ff00")}</svg>`)).jpeg({ quality: 95 }).toBuffer();
};
let made = 0; const run = async (_cmd: string, args: string[]) => { fs.writeFileSync(args[args.length - 1], await frame(made++)); return ""; };
const f = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x / 1920, y: b.y / 1080, w: b.w / 1920, h: b.h / 1080 });
const tagOf = (t: typeof T.host) => f({ x: t.x + 14, y: t.y + t.h - 50, w: 150, h: 36 });
const people = (names: [string, string]) => ([["host", names[0]], ["guest", names[1]]] as const).map(([k, name]) => ({ name, tile: f(T[k]), head: f(headIn(T[k])), ...(name ? { tag: tagOf(T[k]) } : {}) }));
const look = (names: [string, string]) => async (jpgs: Buffer[]) => ({ input: { pictures: jpgs.map((_, i) => ({ n: i + 1, people: people(names) })) }, costUsd: 0.003 });
const verdict = (n: number, o = {}) => ({ n, eyes: "open", looking: "camera", mouth: "relaxed", look: "calm", covered: false, whole_head: true, sharp: true, x: 0.3, y: 0.2, w: 0.4, h: 0.55, ...o });
// The first look picks the moments; the second is only about the eyes, on the finished cuts in the order they were judged.
const up = { pupils: "both", gaze: "camera" };
const ask = (picks: unknown[], eyes: object[] = [up, up, up]) => async (_s: Buffer, _p: string, tool: { name: string }) => tool.name === "eyes_check" ? { input: { pictures: eyes.map((e, i) => ({ n: i + 1, ...e })) }, costUsd: 0.002 } : { input: { picks }, costUsd: 0.01 };

for (const names of [["Alex Sample", "Robin Guest"], ["Alex Sample", ""]] as [string, string][]) {
  const r = await makeStill(jobOf(), run, look(names), ask([verdict(2, { eyes: "closed" }), verdict(5)]));
  assert.equal(r.name, names[1]); assert.equal(r.asks, 3); assert.ok(Math.abs(r.costUsd - 0.015) < 1e-9); assert.ok(r.at > 60 && r.at < 1540);
  const { data, info } = await sharp(r.jpg).removeAlpha().raw().toBuffer({ resolveWithObject: true }); assert.deepEqual([info.width, info.height], [1000, 1000]);
  let red = 0, green = 0, blue = 0; for (let i = 0; i < data.length; i += 3) { const [a, b, c] = [data[i], data[i + 1], data[i + 2]]; if (a > 200 && b < 80) red++; if (b > 200 && a < 80) green++; if (c > 110 && a < 50 && b < 90) blue++; }
  assert.equal(red, 0, "nothing of the host"); assert.ok(green > 100_000, "the guest, large"); assert.equal(blue, 0, "none of the studio's background");
  if (process.env.KEEP) fs.writeFileSync(process.env.KEEP, r.jpg);
}
const fails = async (why: RegExp, final: boolean, job: object, l = look(["Alex Sample", "Robin Guest"]), a = ask([verdict(1)])) => { const e = await makeStill(jobOf(job), run, l as never, a).then(() => null, (x) => x as Error & { final?: boolean }); assert.match(e?.message ?? "made one", why); assert.equal(e?.final === true, final); };
await fails(/no name|own name/, true, {}, look(["", ""]));
await fails(/own name/, true, { hosts: [] });
await fails(/eyes open/, true, {}, undefined, ask([verdict(1, { eyes: "closed" })]));
await fails(/eyes open/, true, {}, undefined, ask([]));
// Looking down, never: not when the first look says so, and not when only the closer one does. One it doesn't answer about is a no.
await fails(/eyes open and up/, true, {}, undefined, ask([verdict(1, { looking: "down" }), verdict(2, { eyes: "closed" }), verdict(3, { covered: true })]));
for (const e of [{ pupils: "both", gaze: "down" }, { pupils: "none", gaze: "camera" }, { pupils: "one", gaze: "camera" }, {}]) await fails(/eyes open and up/, true, {}, undefined, ask([verdict(1), verdict(2)], [e, e]));
await fails(/clear answer about their eyes/, false, {}, undefined, (async (_s: Buffer, _p: string, t: { name: string }) => ({ input: t.name === "eyes_check" ? null : { picks: [verdict(1)] }, costUsd: 0 })) as never);
{ const at = async (eyes: object[]) => (await makeStill(jobOf(), run, look(["Alex Sample", "Robin Guest"]), ask([verdict(2), verdict(5), verdict(9)], eyes))).at, [a, b] = [await at([up, up, up]), await at([{ pupils: "both", gaze: "down" }, up, up])]; assert.ok(b > a, "the next best, when the best looks down up close"); }
// Narrow eyes: half shut from far, but the pupils show.
assert.ok((await makeStill(jobOf(), run, look(["Alex Sample", "Robin Guest"]), ask([verdict(1, { eyes: "half" })]))).jpg.length);
assert.deepEqual(Array.from(eyesUp({ pictures: [{ n: 1, ...up }, { n: 1, pupils: "none", gaze: "camera" }, { n: 2, pupils: "both", gaze: "side" }, { n: 9, ...up }, null] }, 3)), [2]); assert.equal(eyesUp(null, 3).size, 0);
// Low in the frame under a lot of ceiling: closer in, on the same bottom edge, or not at all.
{
  const cut = { x: 100, y: 0, w: 600, h: 600 }, ok = { x: 300, y: 100, w: 200, h: 260 }; assert.equal(notLow(cut, ok), cut);
  const head = { x: 420, y: 280, w: 200, h: 300 }, c = notLow(cut, head)!; assert.ok(Math.abs((head.y - c.y) / c.h - 0.3) < 1e-6 && Math.abs(c.y + c.h - 600) < 1e-6 && Math.abs(c.w - c.h) < 1e-6);
  assert.ok(c.x >= 100 && c.x + c.w <= 700.001 && c.x <= head.x && c.x + c.w >= head.x + head.w, JSON.stringify(c));
  assert.equal(notLow(cut, { x: 150, y: 400, w: 400, h: 190 }), null, "wouldn't hold their head");
}
// A video padded with black: the bars are cut off before the picture is framed, and a cut with one in it is never used.
{
  const barred = async (n: number) => sharp(await sharp(await frame(n)).composite([{ input: { create: { width: 1920, height: 270, channels: 3, background: "#020202" } }, left: 0, top: 620 }]).png().toBuffer()).jpeg({ quality: 90 }).toBuffer();
  let k = 0; const runBarred = async (_c: string, args: string[]) => { fs.writeFileSync(args[args.length - 1], await barred(k++)); return ""; };
  const r = await makeStill(jobOf(), runBarred, look(["Alex Sample", "Robin Guest"]), ask([verdict(1)])), dir = fs.mkdtempSync("/tmp/still-"), file = `${dir}/a.jpg`;
  fs.writeFileSync(file, r.jpg); assert.equal(await hasBar(file, { x: 0, y: 0, w: 1000, h: 1000 }, 1000, 1000), false, "no bar in the picture");
  fs.writeFileSync(file, await barred(0)); const g = T.guest, room = await offBars(file, g, 1920, 1080); assert.ok(room.y + room.h <= 620 && room.y + room.h > 610 && room.w === g.w, JSON.stringify(room)); assert.equal(await hasBar(file, g, 1920, 1080), true);
  fs.writeFileSync(file, await frame(0)); assert.deepEqual(await offBars(file, g, 1920, 1080), g, "nothing to cut off");
  // A dark wall isn't a bar.
  fs.writeFileSync(file, await sharp({ create: { width: 400, height: 400, channels: 3, background: "#221f1c" } }).jpeg().toBuffer()); assert.equal(await hasBar(file, { x: 0, y: 0, w: 400, h: 400 }, 400, 400), false);
  fs.rmSync(dir, { recursive: true });
}
await fails(/too short/, true, { durationSec: 40 });
await fails(/no clear answer/, false, {}, async () => ({ input: null, costUsd: 0.003 }));
assert.equal(seenIn({ pictures: [{ n: 1, people: [] }] }, 2), null, "one left out: nothing is relied on");
assert.equal(seenIn({ pictures: [{ n: 1, people: [{ name: "A", tile: { x: 0, y: 0, w: 1, h: 1 }, head: { x: 5, y: 0, w: 1, h: 1 } }] }] }, 1), null);

if (DB) {
  const files = new Map<string, Buffer>(), real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(u instanceof Request ? u.url : u));
    if (url.hostname === "127.0.0.1") return real(u as string, init);
    if (init?.method === "PUT") { files.set(url.pathname, Buffer.from(init.body as Uint8Array)); return new Response(""); }
    const b = files.get(url.pathname); return b ? new Response(new Uint8Array(b)) : new Response("", { status: 404 });
  }) as typeof fetch;
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm"), express = (await import("express")).default;
  const { registerGuestStills, fill, SHOW_CAP, EACH } = await import("../server/guestStills.js"), { episodePictures, registerEpisodePictures } = await import("../server/episodePicture.js");
  assert.equal(((await db.execute(sql`select current_database() as d`)) as unknown as { d: string }[])[0].d, "mv_meter_test");
  await schemaIsReady();
  // Its own numbers, 987000 to 987999, cleared before and after: other tests may be using the same database.
  const clear = async () => {
    for (const t of ["hosted_episodes", "hosted_shows", "recordings", "personal_studios"]) await db.execute(sql`delete from ${sql.identifier(t)} where id between 987000 and 987999`);
    await db.execute(sql`delete from site_settings where key in ('guest-stills', 'guest-stills:make') or key like 'cardguest:987%'`); await db.execute(sql`delete from guest_stills`).catch(() => {});
  };
  await clear();
  const now = "2026-12-24T12:00:00.000Z", me = "gstill-host@example.com";
  const insert = async (table: string, row: Record<string, unknown>) => { await db.execute(sql`insert into ${sql.identifier(table)} (${sql.join(Object.keys(row).map((k) => sql.identifier(k)), sql`, `)}) values (${sql.join(Object.values(row).map((v) => sql`${v}`), sql`, `)})`); };
  const set = (key: string, value: string) => db.execute(sql`insert into site_settings (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value`);
  const rec = (id: number, egress: string, email = me, edit = "") => insert("recordings", { id, event_id: 0, studio_id: 0, email, title: "", egress_id: egress, status: "Ready", url: "https://files.example/x.mp4", duration_sec: 1500, started_at: now, episode_edit: edit });
  const need = async (table: string) => new Set((await db.execute(sql`select column_name as c from information_schema.columns where table_name = ${table} and is_nullable = 'NO' and column_default is null`) as unknown as { c: string }[]).map((x) => x.c));
  const fillIn = async (table: string, row: Record<string, unknown>) => { for (const c of Array.from(await need(table))) row[c] ??= /_at$/.test(c) ? now : `x-${row.id}`; await insert(table, row); };
  for (const [id, email] of [[987013, me], [987014, "gstill-other@example.com"]] as [number, string][]) { await fillIn("personal_studios", { id, owner_email: ` ${email.toUpperCase()}` }); await fillIn("hosted_shows", { id, email, slug: `s${id}`, title: "A show", author: "Alex Sample & Andy Cohost" }); }
  const ep = (id: number, show: number, recId: number | null, art = "") => fillIn("hosted_episodes", { id, show_id: show, title: "E", recording_id: recId, artwork_url: art });
  const art = "https://x.example/podcast-art/";
  await rec(987101, "EG_gstill_a"); await rec(987102, "CLEAN_EDIT_987101_1"); await ep(987001, 987013, 987102, `${art}episode-1-still-17.jpg`); // to look at
  await rec(987103, "EG_gstill_b"); await ep(987002, 987013, 987103, `${art}episode-2-own-1.jpg`); // their own picture
  await rec(987104, "EG_gstill_c"); await set("cardguest:987104", JSON.stringify({ name: "Robin Guest", photo: "data:image/png;base64,AAAA" })); await ep(987003, 987013, 987104); // a photo of the guest
  await rec(987105, "EG_gstill_d", me, '{"voiced":{"guestName":""}}'); await ep(987004, 987013, 987105); // solo
  await rec(987106, "EG_gstill_e", "gstill-other@example.com"); await ep(987005, 987014, 987106); await ep(987006, 987013, 987106); // another account's, also in my show
  await ep(987007, 987013, null);
  const server = express(); server.use(express.json({ limit: "10mb" }));
  const pass = (_q: unknown, _s: unknown, next: () => void) => next(); registerGuestStills(server, pass as never, pass as never); registerEpisodePictures(server);
  const up = server.listen(0), origin = `http://127.0.0.1:${(up.address() as { port: number }).port}`;
  const post = async (p: string, b: unknown = {}) => { const r = await fetch(origin + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() as Record<string, any> }; };
  const rows = async () => (await db.execute(sql`select recording_id as id, status, tries from guest_stills order by 1`)) as unknown as { id: number; status: string; tries: number }[];
  const shown = async (frames = false) => (await episodePictures([{ id: 1, recordingId: 987102, artworkUrl: `${art}episode-1-still-17.jpg` }], frames)).get(1);
  try {
    for (const off of [null, "", "off", "987013;drop", "987099"]) { if (off !== null) await set("guest-stills", off); assert.equal((await post("/api/agent/guest-stills/claim")).body.job, null, `off: ${off}`); }
    // The switch, by its route: a list, everyone or off, and nothing else.
    const turn = async (on: unknown) => { const r = await post("/api/admin/guest-stills", { on }); return r.status === 200 ? r.body.on : r.status; }, reads = async () => ((await (await fetch(`${origin}/api/admin/guest-stills`)).json()) as { on: unknown }).on;
    for (const [on, is] of [[true, true], [[987014, 987013, 987014], [987014, 987013]], [[], false], [[987013], [987013]], [false, false]] as [unknown, unknown][]) { assert.deepEqual(await turn(on), is); assert.deepEqual(await reads(), is); }
    await turn([987013]); for (const bad of ["987013", 987013, ["987013"], [0], [1.5], [-1], [987099], [987013, 987099], null, undefined, { a: 1 }]) assert.equal(await turn(bad), 400, JSON.stringify(bad)); assert.deepEqual(await reads(), [987013], "a wrong one changes nothing");
    const seen = await (await fetch(`${origin}/api/admin/guest-stills`)).json() as Record<string, unknown>; assert.deepEqual([seen.on, seen.notLookedAt, seen.wouldCost], [[987013], 1, 0.03]);
    assert.equal(await fill([me]), 1); assert.equal(await fill([me]), 0, "only once"); assert.deepEqual((await rows()).map((r) => r.id), [987101], "on the recording the copies come from, and only the episode with nothing");
    // A photo the podcaster saved is never looked at and never replaced, whatever it looks like (Andrew, 24 Dec: "Riccoh likes the thumbnail of
    // Scott Mann he already has"): not put on the list, not handed out even if it's on it, and shown before a still that's already there.
    const saved = async () => (await episodePictures([{ id: 3, recordingId: 987104, artworkUrl: "" }])).get(3)?.url, theirs = await saved(); assert.ok(theirs);
    for (const status of ["queued", "done"]) {
      await db.execute(sql`insert into guest_stills (recording_id, watch_id, show_id, status, key, guest, updated_at) values (987104, 987104, 987013, ${status}, ${status === "done" ? "show-assets/a.jpg" : ""}, 'Robin Guest', ${now}) on conflict (recording_id) do update set status = excluded.status, key = excluded.key`);
      if (status === "queued") { await db.execute(sql`update guest_stills set status = 'hidden' where recording_id = 987101`); assert.equal((await post("/api/agent/guest-stills/claim")).body.job, null); assert.equal((await rows()).find((r) => r.id === 987104)?.status, "none"); await db.execute(sql`update guest_stills set status = 'queued' where recording_id = 987101`); }
      assert.equal(await saved(), theirs);
    }
    await db.execute(sql`delete from guest_stills where recording_id = 987104`); assert.equal(await saved(), theirs);
    const { job } = (await post("/api/agent/guest-stills/claim")).body; assert.deepEqual([job.recordingId, job.guest, job.durationSec, job.hosts.sort()], [987101, "", 1500, ["Alex Sample", "Andy Cohost"]]);
    assert.equal((await post("/api/agent/guest-stills/claim")).body.job, null, "one worker has it");
    const jpg = (await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#0f0" } }).composite([{ input: await frame(1).then((b) => sharp(b).resize(900).toBuffer()) }]).jpeg().toBuffer()).toString("base64");
    assert.equal((await post("/api/agent/guest-stills/987101/done", { claim: "old", jpg })).body.saved, false); assert.equal(await shown(), undefined);
    assert.equal((await post("/api/agent/guest-stills/987101/done", { claim: job.claim, jpg: "AAAA" })).status, 400);
    assert.equal((await post("/api/agent/guest-stills/987101/done", { claim: job.claim, jpg, name: "Robin Guest", at: 300, costUsd: 0.013 })).body.saved, true);
    // Everywhere the old frame was, and on the listeners' pages too.
    const pic = await shown(); assert.equal(pic?.from, "guest"); assert.equal((await shown(true))?.url, pic!.url);
    const got = await fetch(origin + new URL(pic!.url).pathname); assert.equal(got.status, 200); assert.equal((await sharp(Buffer.from(await got.arrayBuffer())).metadata()).width, 1000);
    // What the podcaster sets always wins, and a name that isn't this person's takes it off.
    await set("cardguest:987102", JSON.stringify({ name: "Robin", photo: "" })); assert.equal((await shown())?.url, pic!.url, "the same guest");
    await set("cardguest:987102", JSON.stringify({ name: "Somebody Else", photo: "" })); assert.equal(await shown(), undefined); assert.equal((await shown(true))?.from, "still");
    await set("cardguest:987102", JSON.stringify({ name: "Somebody Else", photo: `data:image/jpeg;base64,${jpg}` })); assert.notEqual((await shown())!.url, pic!.url);
    await db.execute(sql`delete from site_settings where key = 'cardguest:987102'`);
    assert.equal((await episodePictures([{ id: 1, recordingId: 987102, artworkUrl: `${art}episode-1-own-9.jpg` }])).get(1)?.from, "own");
    // Off again: gone from every page. Hidden by an admin: gone, and never looked at again.
    await set("guest-stills", ""); assert.equal(await shown(), undefined); assert.equal((await fetch(origin + new URL(pic!.url).pathname)).status, 404); await set("guest-stills", "987014"); assert.equal(await shown(), undefined); await set("guest-stills", "987013"); assert.ok(await shown());
    await post("/api/admin/guest-stills/987101", { do: "hide" }); assert.equal(await shown(), undefined); assert.equal(await fill([me]), 0);
    // Tried three times, and "not sure" only once.
    await post("/api/admin/guest-stills/987101", { do: "again" });
    for (let i = 1; i <= 3; i++) { await db.execute(sql`update guest_stills set not_before = ''`); const j = (await post("/api/agent/guest-stills/claim")).body.job; assert.ok(j, `try ${i}`); assert.equal((await post("/api/agent/guest-stills/987101/failed", { claim: j.claim, error: "network", costUsd: 0.003 })).body.again, i < 3); }
    assert.equal((await rows())[0].status, "failed");
    await post("/api/admin/guest-stills/987101", { do: "again" }); const j = (await post("/api/agent/guest-stills/claim")).body.job; await post("/api/agent/guest-stills/987101/failed", { claim: j.claim, error: "more than one guest", final: true }); assert.equal((await rows())[0].status, "none"); assert.equal(await shown(), undefined);
    // Made, and shown to nobody, until somebody has looked at it (PM, 24 Dec).
    const admin = async (q = "") => (await (await fetch(`${origin}/api/admin/guest-stills${q}`)).json()) as { on: unknown; make: number[]; notLookedAt: number; wouldCost: number; byShow: Record<string, unknown>; rows: { recording_id: number; shown: boolean; picture: boolean }[] };
    const row = async () => { const r = (await admin()).rows.find((x) => x.recording_id === 987101)!; return [r.picture, r.shown]; }, look = (id: number) => fetch(`${origin}/api/admin/guest-stills/${id}/picture`);
    await db.execute(sql`delete from guest_stills`); await turn(false); assert.equal((await post("/api/agent/guest-stills/claim")).body.job, null);
    const count = await admin("?for=987013"); assert.deepEqual([count.on, count.make, count.notLookedAt, count.wouldCost, count.byShow, count.rows.length], [false, [], 1, 0.03, { 987013: { notLookedAt: 1, wouldCost: 0.03 } }, 0], "counted before anything is on"); assert.equal((await fetch(`${origin}/api/admin/guest-stills?for=x`)).status, 400);
    for (const bad of [{ make: true }, { make: [987099] }, { make: ["987013"] }, { make: null }, {}, { on: [987014], make: "x" }, { on: "x", make: [987013] }]) assert.equal((await post("/api/admin/guest-stills", bad)).status, 400, JSON.stringify(bad));
    assert.deepEqual((await post("/api/admin/guest-stills", { on: [987014], make: [987013] })).body, { on: [987014], make: [987013] }); assert.deepEqual((await post("/api/admin/guest-stills", { on: false })).body, { on: false, make: [987013] }, "the one left out stays");
    assert.equal((await look(987101)).status, 404); const made = (await post("/api/agent/guest-stills/claim")).body.job; assert.equal(made.recordingId, 987101);
    assert.equal((await post("/api/agent/guest-stills/987101/done", { claim: made.claim, jpg, name: "Robin Guest", at: 300, costUsd: 0.013 })).body.saved, true);
    assert.equal(await shown(), undefined, "not for listeners"); assert.equal((await shown(true))?.from, "still", "nor on their own screens"); assert.equal((await fetch(origin + new URL(pic!.url).pathname)).status, 404); assert.deepEqual(await row(), [true, false]);
    const seenPic = await look(987101); assert.equal(seenPic.headers.get("content-type"), "image/jpeg"); assert.match(seenPic.headers.get("cache-control")!, /private/); assert.deepEqual(Buffer.from(await seenPic.arrayBuffer()), Buffer.from(jpg, "base64"));
    await post("/api/admin/guest-stills", { on: [987013], make: [] }); assert.equal((await shown())?.from, "guest"); assert.deepEqual(await row(), [true, true]);
    await post("/api/admin/guest-stills", { on: false, make: [987013] }); await post("/api/admin/guest-stills/987101", { do: "hide" }); await turn([987013]); assert.equal(await shown(), undefined, "a bad one, hidden before anybody saw it"); assert.equal((await post("/api/agent/guest-stills/claim")).body.job, null, "and not looked at again");
    await post("/api/admin/guest-stills", { make: false });
    // Everyone: the other account's too. Not mine with their recording in it.
    await set("guest-stills", "everyone"); assert.ok(await fill(true) >= 1); assert.deepEqual((await rows()).map((r) => r.id).filter((id) => id >= 987000 && id < 988000), [987101, 987106]);
    // A show stops at its limit.
    await db.execute(sql`delete from guest_stills`); const n = Math.floor(SHOW_CAP / EACH) + 5; for (let i = 0; i < n; i++) { await rec(987200 + i, `EG_gstill_n${i}`); await ep(987200 + i, 987013, 987200 + i); }
    const warn = console.warn; console.warn = () => {}; const put = await fill([me]); console.warn = warn; assert.ok(put >= 60 && put * EACH <= SHOW_CAP + 1e-9 && put < n, `${put} of ${n}`);
  } finally { up.close(); globalThis.fetch = real; await clear(); }
}
console.log(`guest-stills: ok${DB ? " (with the database)" : ""}`);
process.exit(0);
