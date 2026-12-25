// Guest briefs for the teleprompter, and "Write my introduction", through the real calls. Claude's answer is a stand-in: nothing is paid for.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/guest-intro-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789"; process.env.ANTHROPIC_API_KEY = "local-only";

test("guest briefs and introductions: only the host's own, never made up, ten a day", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm");
  const rows = (r: unknown) => ((r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]));
  assert.equal(rows(await db.execute(sql`select current_database() as d`))[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const express = (await import("express")).default, session = await import("../server/session.js"), { registerGuestInvites } = await import("../server/guestInvites.js"), { registerGuestBrief } = await import("../server/guestBrief.js");
  const app = express(), open = (_q: unknown, _r: unknown, next: () => void) => next(), ME = "intro-host@example.com", OTHER = "intro-other@example.com";
  app.use(express.json()); registerGuestInvites(app, session.requireHostSession); registerGuestBrief(app, session.requireHostSession, open as never);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, real = globalThis.fetch;
  const cookieOf = (who: string) => { const c = session.shortHostSession(who, 600_000); return c.includes("=") ? c.split(";")[0] : `mv_host_session=${c}`; };
  const call = async (method: string, path: string, body?: unknown, who = ME) => { const r = await real(base + path, { method, headers: { "content-type": "application/json", cookie: cookieOf(who) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json()) as any }; };
  // Claude, played by us.
  let says: string[] = [], asked: any[] = [];
  globalThis.fetch = (async (u: any, init: any = {}) => {
    const url = String(u?.url ?? u); if (!/api\.anthropic\.com/.test(url)) throw new Error(`blocked: ${url}`);
    asked.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 300 }, content: [{ type: "text", text: JSON.stringify({ introduction: says.shift() ?? "" }) }] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const GOOD = "Today's guest is Pat Rivers, a baker who runs a small shop near the water. Pat has been up before the sun most days, and says the early start is the best part of the job. We'll talk about bread, and about what it takes to keep a shop open.\n\nPat has said that a good loaf starts the night before. That sounds simple, and it isn't. There is a lot of waiting, a lot of trying again, and a lot of flour on the floor. So if you've ever wanted to make something with your hands, this one is for you.\n\nPlease welcome Pat Rivers to the show.";
  const wipe = async () => { await call("GET", "/api/host/guest-invites"); await call("GET", "/api/host/guest-briefs"); for (const e of [ME, OTHER]) { for (const t of ["guest_invites", "guest_briefs", "guest_intros", "guest_intro_days"]) await db.execute(sql`delete from ${sql.raw(t)} where owner_email=${e}`); await db.execute(sql`delete from bookings where host_email=${e}`); } };
  const brief = async (name: string, email: string, owner = ME, notes = "") => Number(rows(await db.execute(sql`insert into guest_briefs (owner_email, guest_name, guest_email, status, result, notes, created_at, updated_at) values (${owner}, ${name}, ${email}, 'done', ${JSON.stringify({ confidence: "high", summary: `${name} runs a small bakery by the water and starts before the sun is up.`, role: "Baker", service: "", serviceWhere: "", website: "", sources: [], podcasts: [], socials: [], linkedin: "", questions: ["Why bread?"] })}, ${notes}, '2026-12-01', '2026-12-01') returning id`))[0].id);
  const invite = async (name: string, email: string, when: string, briefId = 0, owner = ME, answers: unknown = null) => Number(rows(await db.execute(sql`insert into guest_invites (token, owner_email, guest_email, guest_name, when_iso, brief_id, status, answers, created_at) values (${`t-${Math.random()}`}, ${owner}, ${email}, ${name}, ${when}, ${briefId}, ${answers ? "answered" : "invited"}, ${answers ? JSON.stringify(answers) : ""}, '2026-12-01') returning id`))[0].id);
  const booking = async (name: string, email: string, start: string, inviteId = 0, owner = ME) => Number(rows(await db.execute(sql`insert into bookings (page_id, host_email, token, start, "end", guest_name, guest_email, invite_id, created_at) values (1, ${owner}, ${`k-${Math.random()}`}, ${start}, ${start}, ${name}, ${email}, ${inviteId}, '2026-12-01') returning id`))[0].id);
  const soon = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  try {
    await wipe(); await storage.setSetting("guest-intro:on", "");
    const a = await invite("Pat Rivers", "pat@example.com", soon(48), await brief("Pat Rivers", "pat@example.com")), b = await invite("Lee Moss", "lee@example.com", soon(2), await brief("Lee Moss", "lee@example.com", ME, "Ask about the boat.")), c = await invite("Kim Vale", "kim@example.com", soon(-72), await brief("Kim Vale", "kim@example.com"));
    await invite("Nobody Looked Up", "none@example.com", soon(1)); await brief("Ash Bell", "ash@example.com"); const k = await booking("Ash Bell", "ASH@example.com", soon(24)), linked = await booking("Pat Rivers", "pat@example.com", soon(48), a), theirs = await invite("Not Yours", "nope@example.com", soon(3), await brief("Not Yours", "nope@example.com", OTHER), OTHER);

    // Off: the briefs are there, the introductions aren't.
    let got = await call("GET", "/api/host/guest-briefs"); assert.equal(got.status, 200); assert.equal(got.body.intro, false);
    assert.deepEqual(got.body.guests.map((g: any) => g.name), ["Nobody Looked Up", "Lee Moss", "Ash Bell", "Pat Rivers", "Kim Vale"], "everyone coming, soonest first, then the past");
    assert.equal(got.body.guests[1].brief.notes, "Ask about the boat."); assert.equal(got.body.guests[2].bookingId, k); assert.equal(got.body.guests[3].inviteId, a); assert.equal(got.body.guests[0].brief, null); assert.equal(got.body.guests[0].note, "");
    // A guest with only what they wrote when they booked; one with no time yet; a called-off booking and a past guest we know nothing about.
    const jo = await booking("Jo Note", "jo@example.com", soon(30)), off = await booking("Called Off", "off@example.com", soon(31)), noTime = await invite("Some Day", "day@example.com", ""), gone = await invite("Long Ago", "ago@example.com", soon(-90));
    await db.execute(sql`update bookings set note='We can talk about the farm.' where id=${jo}`); await db.execute(sql`update bookings set status='cancelled' where id=${off}`);
    let all = (await call("GET", "/api/host/guest-briefs")).body.guests;
    assert.deepEqual(all.map((g: any) => g.name), ["Nobody Looked Up", "Lee Moss", "Ash Bell", "Jo Note", "Pat Rivers", "Some Day", "Kim Vale"]);
    assert.deepEqual([all[3].note, all[3].brief, all[3].bookingId, all[3].inviteId], ["We can talk about the farm.", null, jo, null]); assert.equal(all[5].whenIso, "");
    await db.execute(sql`delete from bookings where id in (${jo}, ${off})`); await db.execute(sql`delete from guest_invites where id in (${noTime}, ${gone})`);
    assert.deepEqual((await call("GET", `/api/host/guest-intro?invite=${a}`)).body, { on: false, text: "", updatedAt: "" }); assert.equal((await call("POST", "/api/host/guest-intro", { inviteId: a })).status, 503); assert.equal(asked.length, 0);
    for (const on of ["on", 3, [], [0], ["13"], null]) assert.equal((await call("POST", "/api/admin/guest-intros", { on })).status, 400, JSON.stringify(on));
    const studio = Number(rows(await db.execute(sql`insert into personal_studios (owner_email, invite_token, created_at) values (${ME}, ${`intro-${Math.random()}`}, '2099-01-01') returning id`))[0].id);
    try {
      await call("POST", "/api/admin/guest-intros", { on: [studio + 1000] }); assert.equal((await call("GET", `/api/host/guest-intro?invite=${a}`)).body.on, false, "somebody else's account");
      assert.deepEqual((await call("POST", "/api/admin/guest-intros", { on: [studio] })).body.on, [studio]); assert.equal((await call("GET", `/api/host/guest-intro?invite=${a}`)).body.on, true); assert.equal((await call("GET", `/api/host/guest-intro?invite=${theirs}`, undefined, OTHER)).body.on, false);
    } finally { await db.execute(sql`delete from personal_studios where id=${studio}`); }
    await call("POST", "/api/admin/guest-intros", { on: true });

    // Written, and the same guest by any of their ids.
    says = [GOOD]; got = await call("POST", "/api/host/guest-intro", { inviteId: a, bookingId: null }); assert.equal(got.status, 200, JSON.stringify(got.body)); assert.equal(got.body.text, GOOD); assert.ok(got.body.on && got.body.updatedAt);
    assert.equal(asked[0].model, "claude-sonnet-5-6"); assert.match(asked[0].messages[0].content, /small bakery by the water/);
    for (const q of [`invite=${a}`, `booking=${linked}`, `invite=${a}&booking=${linked}`]) assert.equal((await call("GET", `/api/host/guest-intro?${q}`)).body.text, GOOD, q);
    assert.equal((await call("GET", "/api/host/guest-briefs")).body.guests[3].intro, GOOD);
    // Not theirs, not one guest, or nobody.
    assert.equal((await call("GET", `/api/host/guest-intro?invite=${theirs}`)).status, 404); assert.equal((await call("POST", "/api/host/guest-intro", { inviteId: theirs })).status, 404); assert.equal((await call("PUT", "/api/host/guest-intro", { inviteId: theirs, text: "x" })).status, 404);
    assert.equal((await call("GET", `/api/host/guest-intro?invite=${b}&booking=${k}`)).status, 400); assert.equal((await call("GET", "/api/host/guest-intro")).status, 400);

    // Made up once: asked again, with what was wrong. Twice: nothing saved, and it doesn't count.
    asked = []; says = [GOOD.replace("near the water", "in Boston"), GOOD]; got = await call("POST", "/api/host/guest-intro", { inviteId: a }); assert.equal(got.status, 200); assert.equal(asked.length, 2); assert.match(asked[1].messages[0].content, /aren't in the facts: Boston/);
    const used = async () => Number(rows(await db.execute(sql`select n from guest_intro_days where owner_email=${ME}`))[0].n), was = await used();
    says = [GOOD.replace("water", "Boston"), GOOD.replace("water", "Boston")]; got = await call("POST", "/api/host/guest-intro", { inviteId: a }); assert.equal(got.status, 502); assert.equal(await used(), was); assert.equal((await call("GET", `/api/host/guest-intro?invite=${a}`)).body.text, GOOD, "the last good one stays");
    // Nothing to go on: no charge, no call.
    asked = []; const bare = await invite("Bare Name", "bare@example.com", soon(5)); got = await call("POST", "/api/host/guest-intro", { inviteId: bare }); assert.equal(got.status, 400); assert.match(got.body.message, /don't know enough/); assert.equal(asked.length, 0);
    // Their answers count, and what they'd rather not talk about is passed on as that.
    const told = await invite("Pat Rivers", "p2@example.com", soon(6), 0, ME, { name: "Pat Rivers", title: "Baker", bio: "I run a small bakery by the water and start before the sun is up.", topics: "Bread", avoid: "my sister", links: "", custom: [{ q: "Why bread?", a: "It's honest work." }] });
    says = [GOOD]; got = await call("POST", "/api/host/guest-intro", { inviteId: told }); assert.equal(got.status, 200); assert.match(asked[0].messages[0].content, /NOT to talk about: my sister/); assert.match(asked[0].messages[0].content, /It's honest work/);

    const only = (await call("GET", "/api/host/guest-briefs")).body.guests.find((g: any) => g.inviteId === told); assert.equal(only.brief, null, "answers and no brief: listed for an introduction"); assert.equal(only.answered, true); assert.equal((await call("GET", "/api/host/guest-briefs")).body.guests.find((g: any) => g.inviteId === a).answered, false); assert.equal(only.intro, GOOD);

    // The host's own words, and taking them away.
    got = await call("PUT", "/api/host/guest-intro", { bookingId: k, text: "<b>Here's Ash.</b>  Welcome." }); assert.equal(got.body.text, "Here's Ash. Welcome."); assert.equal((await call("PUT", "/api/host/guest-intro", { bookingId: k, text: "" })).body.text, ""); assert.equal((await call("PUT", "/api/host/guest-intro", { bookingId: k })).status, 400);
    // Ten a day, then a plain message.
    await db.execute(sql`update guest_intro_days set n=9 where owner_email=${ME}`); says = [GOOD, GOOD]; assert.equal((await call("POST", "/api/host/guest-intro", { inviteId: a })).status, 200); got = await call("POST", "/api/host/guest-intro", { inviteId: a }); assert.equal(got.status, 429); assert.equal(got.body.limit, true);
    // Tries that don't come out aren't counted, so what they cost has its own limit.
    asked = []; await db.execute(sql`update guest_intro_days set n=0, micro_usd=500000 where owner_email=${ME}`); assert.equal((await call("POST", "/api/host/guest-intro", { inviteId: a })).status, 429); assert.equal(asked.length, 0); await db.execute(sql`update guest_intro_days set n=5, micro_usd=30000 where owner_email=${ME}`);
    const cost = (await call("GET", "/api/admin/guest-intros")).body; assert.ok(cost.usd > 0 && cost.perIntroUsd > 0 && cost.aDay === 10, JSON.stringify(cost));
    // It goes with the invitation.
    await call("DELETE", `/api/host/guest-invites/${a}`); assert.equal(rows(await db.execute(sql`select 1 from guest_intros where owner_email=${ME} and who=${`i:${a}`}`)).length, 0); assert.ok(c);
  } finally { globalThis.fetch = real; await wipe(); await storage.setSetting("guest-intro:on", ""); server.close(); }
});
