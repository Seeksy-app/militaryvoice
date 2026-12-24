// The guest's photo as an episode's picture, everywhere (Andrew, 24 Dec 2026). Made-up people only.
// Run: npx tsx script/episode-picture.test.ts   With MV_METER_DB=postgres://…/mv_meter_test (a throwaway local database) it reads and serves them too.
import assert from "node:assert/strict";
import sharp from "sharp";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";
const { madeCard, ownEpisodeArt, copyOf, guestPhotoOn, squarePhoto, episodePictures, recordingPictures, registerEpisodePictures } = await import("../server/episodePicture.js");
const art = "https://cdn.example.com/podcast-art/";

// What the podcaster set, and never a frame of ours.
assert.equal(ownEpisodeArt({ artworkUrl: `${art}episode-7-own-1.jpg` }), `${art}episode-7-own-1.jpg`);
assert.equal(ownEpisodeArt({ artworkUrl: "https://oldhost.example.com/ep.png" }), "https://oldhost.example.com/ep.png");
for (const u of ["", `${art}episode-7-still-17.jpg`, `${art}episode-7-1795.jpg`]) assert.equal(ownEpisodeArt({ artworkUrl: u }), "");
assert.deepEqual(["CLEAN_12", "CLEAN_EDIT_12_1795", "EG_x", "CLEAN_12x", "", null].map(copyOf), [12, 12, null, null, null, null]);

// Whose photo.
const at = "2026-12-01T15:00:00.000Z", near = "2026-12-01T14:55:00.000Z", far = "2026-11-20T15:00:00.000Z", gi = (n: number) => `show-assets/gi-${n}-ab.jpg`;
const base = { startedAt: at, solo: false, invites: [] as { photo: string; name: string; when: string }[] };
const inv = (n: number, name: string, when: string) => ({ photo: gi(n), name, when });
assert.equal(guestPhotoOn(base), "");
assert.equal(guestPhotoOn({ ...base, card: { name: "Guest One", photo: "data:image/png;base64,AA" }, sent: { name: "Guest One", photo: "show-assets/s.jpg" } }), "data:image/png;base64,AA");
assert.equal(guestPhotoOn({ ...base, sent: { name: "Guest One", photo: "show-assets/s.jpg" } }), "show-assets/s.jpg");
assert.equal(guestPhotoOn({ ...base, card: { name: "Guest Two", photo: "" }, sent: { name: "Guest One", photo: "show-assets/s.jpg" } }), "", "the host named somebody else since");
assert.equal(guestPhotoOn({ ...base, invites: [inv(1, "Guest One", near)] }), gi(1));
assert.equal(guestPhotoOn({ ...base, invites: [inv(1, "Guest One", far)] }), "", "the nearest invite, but another day");
assert.equal(guestPhotoOn({ ...base, card: { name: "guest one", photo: "" }, invites: [inv(1, "Guest One", far)] }), gi(1), "the host named them");
assert.equal(guestPhotoOn({ ...base, card: { name: "Guest Two", photo: "" }, invites: [inv(1, "Guest One", near)] }), "");
assert.equal(guestPhotoOn({ ...base, invites: [inv(1, "Guest One", near), inv(2, "Guest Two", near)] }), "", "two guests: not sure which");
assert.equal(guestPhotoOn({ ...base, invites: [inv(1, "Guest One", "")] }), "", "no time on it");
assert.equal(guestPhotoOn({ ...base, sent: { name: "Guest One", photo: gi(1) }, invites: [inv(1, "Guest One", far)] }), "", "carried over from an invite of another day");
assert.equal(guestPhotoOn({ ...base, sent: { name: "Guest One", photo: gi(1) }, invites: [inv(1, "Guest One", near)] }), gi(1));
assert.equal(guestPhotoOn({ ...base, solo: true, invites: [inv(1, "Guest One", near)] }), "", "a solo episode");

// Only the finished card was kept: the guest comes off it, after every photo of their own, and not when the host has named somebody else since.
const vc = "show-assets/vc-1798-ab.png", edit = (v: unknown) => JSON.stringify({ status: "done", voiced: v });
assert.deepEqual(madeCard(edit({ guestName: "Guest One", guestPhoto: true, cardKey: vc })), { name: "Guest One", card: vc });
for (const v of [{ guestName: "", guestPhoto: true, cardKey: vc }, { guestName: "Guest One", cardKey: vc }, { guestName: "Guest One", guestPhoto: true, cardKey: "show-assets/gc-1-a.png" }, { guestName: "Guest One", guestPhoto: true }, null]) assert.equal(madeCard(edit(v)), undefined);
for (const t of ["", null, "not json"]) assert.equal(madeCard(t), undefined);
const made = { name: "Guest One", card: vc };
assert.equal(guestPhotoOn({ ...base, made }), `card:${vc}`);
assert.equal(guestPhotoOn({ ...base, made, card: { name: "guest one", photo: "" } }), `card:${vc}`);
assert.equal(guestPhotoOn({ ...base, made, card: { name: "Guest Two", photo: "" } }), "");
assert.equal(guestPhotoOn({ ...base, made, invites: [inv(1, "Guest One", near)] }), gi(1), "their own photo first");
assert.equal(guestPhotoOn({ ...base, solo: true, made }), "");

// Square, and a tall photo keeps its top (the head): red on top, blue below.
const half = async (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#0000ff" } }).composite([{ input: await sharp({ create: { width: w, height: Math.round(h / 4), channels: 3, background: "#ff0000" } }).png().toBuffer(), left: 0, top: 0 }]).png().toBuffer();
const tall = await half(600, 1200), sq = await sharp(await squarePhoto(tall)).metadata(); assert.deepEqual([sq.width, sq.height, sq.format], [600, 600, "jpeg"]);
const top = await sharp(await sharp(await squarePhoto(tall)).extract({ left: 0, top: 0, width: 600, height: 20 }).png().toBuffer()).stats(); assert.ok(top.channels[0].mean > 200 && top.channels[2].mean < 40, "its top is there");
assert.equal((await sharp(await squarePhoto(await half(3000, 2000))).metadata()).width, 1400);
// A wide one (a poster saved as the guest's photo) is whole: green at its left edge and yellow at its right are both still there.
{
  const bar = (c: string) => sharp({ create: { width: 60, height: 675, channels: 3, background: c } }).png().toBuffer();
  const poster = await sharp({ create: { width: 1200, height: 675, channels: 3, background: "#0000ff" } }).composite([{ input: await bar("#00ff00"), left: 0, top: 0 }, { input: await bar("#ffff00"), left: 1140, top: 0 }]).png().toBuffer();
  const out = await squarePhoto(poster), m = await sharp(out).metadata(); assert.deepEqual([m.width, m.height], [1200, 1200]);
  const at = async (left: number) => (await sharp(await sharp(out).extract({ left, top: 590, width: 20, height: 20 }).png().toBuffer()).stats()).channels.map((c) => Math.round(c.mean / 255));
  assert.deepEqual([await at(15), await at(590), await at(1160)], [[0, 1, 0], [0, 0, 1], [1, 1, 0]], "both ends and the middle");
}

// The two answers (PM, 24 Dec 2026): listeners never get a frame of ours, and the podcaster's own screens keep the one they show today. No database needed.
{
  const eps = [{ id: 1, recordingId: null, artworkUrl: `${art}episode-1-still-17.jpg` }, { id: 2, recordingId: null, artworkUrl: `${art}episode-2-1795.jpg` }, { id: 3, recordingId: null, artworkUrl: "" }, { id: 4, recordingId: null, artworkUrl: `${art}episode-4-own-1.jpg` }];
  const say = async (frames: boolean) => Object.fromEntries(Array.from((await episodePictures(eps, frames)).entries()).map(([id, p]) => [id, `${p.from} ${p.url.split("/").pop()}`]));
  assert.deepEqual(await say(false), { 4: "own episode-4-own-1.jpg" }, "listeners: only what the podcaster set, else the cover");
  assert.deepEqual(await say(true), { 1: "still episode-1-still-17.jpg", 2: "still episode-2-1795.jpg", 4: "own episode-4-own-1.jpg" }, "their own screens: the frame stays; the cover only when there's none");
}

// A database that can't be reached: no picture, never an error on the page.
if (!DB) { const err = console.error; console.error = () => {}; assert.equal((await recordingPictures([{ id: 1 }])).size, 0); assert.deepEqual(Array.from((await episodePictures([{ id: 3, recordingId: 1, artworkUrl: `${art}episode-3-own-1.jpg` }])).values()), [{ url: `${art}episode-3-own-1.jpg`, from: "own" }]); console.error = err; }

// The host's pick on Guest calendar.
{
  const { pickedFor } = await import("../server/episodePicture.js"), T = "2026-12-30T15:00:00.000Z", at = (h: number) => new Date(Date.parse(T) + h * 3600_000).toISOString();
  const pk = (name: string, h: number, photo = name) => ({ name, when: h === 999 ? "" : at(h), photo }), go = (name: string, picks: ReturnType<typeof pk>[], due: { name: string; when: string }[] = []) => pickedFor({ name, startedAt: T, picks, due });
  assert.equal(go("Alex Sample", [pk("Alex Sample", 0), pk("Pat Other", 0)]), "Alex Sample", "named: theirs, never the other guest that day");
  assert.equal(go("Alex Sample", [pk("Pat Other", 0)]), "", "the same day is not enough when the recording names somebody else");
  assert.equal(go("Alex Sample", [pk("Alex Sample", 999)]), "Alex Sample", "no time yet: the name is enough");
  assert.equal(go("Alex Sample", [pk("Alex Sample", 900, "old"), pk("Alex Sample", 1, "new")]), "new", "a guest who came back: that day's");
  assert.equal(go("Alex Sample", [pk("Alex Sample", 900, "a"), pk("Alex Sample", 800, "b")]), "", "two photos, neither from that day");
  assert.equal(go("Alex", [pk("Alex Sample", 1)]), "Alex Sample"); assert.equal(go("Alex", [pk("Alex Sample", 300)]), "", "a first name alone needs the day");
  assert.equal(go("", [pk("Alex Sample", 1)], [{ name: "Alex Sample", when: at(1) }]), "Alex Sample", "nobody named, on time");
  assert.equal(go("", [pk("Alex Sample", 5)]), "", "nobody named, hours away"); assert.equal(go("", [pk("Alex Sample", 999)]), "");
  assert.equal(go("", [pk("Alex Sample", 0)], [{ name: "Pat Other", when: at(3) }]), "", "nobody named, and somebody else was due that day");
  assert.equal(go("", [pk("Alex Sample", 0), pk("Pat Other", 1)]), "", "two that fit: neither");
}

if (DB) {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm"), express = (await import("express")).default;
  assert.equal(((await db.execute(sql`select current_database() as d`)) as unknown as { d: string }[])[0].d, "mv_meter_test");
  await schemaIsReady();
  const ids = [990001, 990002, 990003, 990004, 990005, 990006, 990007, 990008, 990009, 990010];
  const clear = async () => { await db.execute(sql`delete from recordings where id between 990001 and 990099`); await db.execute(sql`delete from guest_photos where owner_email in ('host@example.com', 'other@example.com')`).catch(() => undefined); await db.execute(sql`delete from site_settings where key ~ '^(cardguest|recguest):9900[0-9][0-9]$'`); await db.execute(sql`delete from guest_invites where owner_email = 'host@example.com'`).catch(() => {}); };
  await (await import("../server/guestInvites.js")).takeAnsweredInvite("nobody@example.com", at, 1); // makes the table
  await clear();
  const rec = (id: number, egress: string, email = "host@example.com", edit = "") => db.execute(sql`insert into recordings (id, event_id, studio_id, email, title, egress_id, status, url, started_at, episode_edit) values (${id}, 0, 0, ${email}, 't', ${egress}, 'Ready', 'x', ${at}, ${edit})`);
  const set = (key: string, v: unknown) => db.execute(sql`insert into site_settings (key, value) values (${key}, ${JSON.stringify(v)})`);
  const photo = `data:image/png;base64,${tall.toString("base64")}`;
  const server = express(); registerEpisodePictures(server); const up = server.listen(0), origin = `http://127.0.0.1:${(up.address() as { port: number }).port}`;
  try {
    await rec(990001, "EG_a"); await rec(990002, "CLEAN_990001"); await rec(990003, "CLEAN_EDIT_990002_1"); await set("cardguest:990001", { name: "Guest One", photo });
    await rec(990004, "CLEAN_EDIT_990001_4", "someone-else@example.com");
    await rec(990005, "EG_b", "host@example.com", '{"status":"done","voiced":{"guestName":"","preset":{}}}'); await rec(990006, "CLEAN_EDIT_990005_1"); await set("recguest:990005", { name: "Guest Three", photoKey: "show-assets/s.jpg" });
    await rec(990007, "CLEAN_EDIT_990001_7"); await set("cardguest:990007", { name: "Guest Nine", photo: "" });
    await rec(990008, "EG_c"); await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, guest_name, when_text, when_iso, zoom_link, note, status, photo_key, used_rec, created_at) values ('t-990008', 'host@example.com', 'g@example.com', 'Guest Four', '', ${near}, '', '', 'answered', ${gi(4)}, 990008, ${at})`);
    await rec(990009, "EG_d", "host@example.com", edit({ guestName: "Guest Five", guestPhoto: true, cardKey: vc })); await rec(990010, "CLEAN_EDIT_990009_1");
    const got = await recordingPictures(ids.map((id) => ({ id })));
    assert.deepEqual(ids.filter((i) => got.has(i)), [990001, 990002, 990003, 990008, 990009, 990010], "copies have their original's; another account's, a solo one and a different name have none");
    assert.equal(got.get(990003)!.url, got.get(990001)!.url); assert.equal(got.get(990003)!.from, "guest");
    const eps = await episodePictures([{ id: 1, recordingId: 990003, artworkUrl: `${art}episode-1-1795.jpg` }, { id: 2, recordingId: 990003, artworkUrl: `${art}episode-2-own-1.jpg` }, { id: 3, recordingId: 990006, artworkUrl: "" }, { id: 4, recordingId: null, artworkUrl: "" }]);
    assert.deepEqual(Array.from(eps.entries()).map(([id, p]) => [id, p.from]), [[2, "own"], [1, "guest"]]);
    const mine = await episodePictures([{ id: 1, recordingId: 990003, artworkUrl: `${art}episode-1-1795.jpg` }, { id: 3, recordingId: 990006, artworkUrl: `${art}episode-3-1795.jpg` }], true);
    assert.deepEqual([mine.get(1)?.from, mine.get(3)?.from], ["guest", "still"], "on their own screens the guest's photo still comes before the frame");
    // Picked on Guest calendar: after the Guest Card, before the photo it was sent in with and the invitation's; never on a solo one or another account's.
    const { pickedGuestPhotos } = await import("../server/guestPhotoPicks.js"); await pickedGuestPhotos(["host@example.com"]); // makes the table
    const { lookUp } = await import("../server/episodePicture.js"), startOf = async (id: number) => String(((await db.execute(sql`select started_at from recordings where id = ${id}`)) as unknown as { started_at: string }[])[0].started_at);
    const invite = async (n: number, name: string, when: string, owner = "host@example.com") => Number(((await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, guest_name, when_iso, created_at) values (${`t-99000${n}`}, ${owner}, 'g@example.com', ${name}, ${when}, ${at}) returning id`)) as unknown as { id: number }[])[0].id);
    const pick = (who: number, key: string, owner = "host@example.com") => db.execute(sql`insert into guest_photos (owner_email, who, photo_key, updated_at) values (${owner}, ${`i:${who}`}, ${key}, ${at})`);
    const eight = await startOf(990008), seen = async (id: number) => (await lookUp([id])).found.get(id)?.photo, before8 = await seen(990008);
    await rec(990011, "EG_e"); await set("recguest:990011", { name: "Guest Eleven", photoKey: "show-assets/sent-11.jpg" }); await rec(990012, "CLEAN_990011"); await rec(990013, "EG_f", "other@example.com"); await set("cardguest:990013", { name: "Guest Eleven", photo: "" });
    assert.equal(await seen(990011), "show-assets/sent-11.jpg");
    const eleven = await invite(91, "Guest Eleven", ""), one = await invite(92, "Guest One", eight), three = await invite(93, "Guest Three", eight);
    await pick(eleven, "show-assets/gp-11.jpg"); await pick(one, "show-assets/gp-1.jpg"); await pick(three, "show-assets/gp-3.jpg");
    assert.equal(await seen(990011), "show-assets/gp-11.jpg", "before the one it was sent in with"); assert.equal(await seen(990012), "show-assets/gp-11.jpg", "on the clean copy too");
    assert.equal(await seen(990013), undefined, "another account's"); assert.equal(await seen(990001), photo, "a Guest Card's photo stays"); assert.equal(await seen(990005), undefined, "done alone"); assert.equal(await seen(990008), before8, "an invitation's own guest, not the others due that day");
    const p11 = new URL((await recordingPictures([{ id: 990011 }])).get(990011)!.url).pathname; assert.ok(p11.includes("/990011-"));
    await db.execute(sql`delete from guest_photos where who = ${`i:${eleven}`}`); assert.equal(await seen(990011), "show-assets/sent-11.jpg", "taken off: the next one shows"); assert.equal((await fetch(origin + p11)).status, 404);
    const path = new URL(got.get(990001)!.url).pathname, r = await fetch(origin + path), m = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
    assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg"); assert.equal(m.width, m.height);
    for (const p of [path.replace(/-[0-9a-f]{4}/, "-0000"), path.replace("990001", "990005"), path.replace("990001", "990002"), "/api/public/episode-art/990001.jpg"]) assert.equal((await fetch(origin + p)).status, 404, p);
    await db.execute(sql`delete from site_settings where key = 'cardguest:990001'`);
    assert.equal((await fetch(origin + path)).status, 404, "taken off: gone"); assert.equal((await recordingPictures([{ id: 990003 }])).size, 0);
  } finally { up.close(); await clear(); }
}
console.log(`episode-picture: ok${DB ? " (with the database)" : ""}`);
process.exit(0);
