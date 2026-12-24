// Menu items hidden for now (24 Dec 2026): who still sees them, what Alex and the guides are told, the admin switch and its
// numbers-only counts. Made-up accounts; Claude is never called (fetch is replaced). The second half needs a throwaway
// database: MV_METER_DB=postgres://…/mv_meter_test npx tsx script/hidden-menu.test.ts
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB ?? "";
if (DB && !/mv_meter_test/.test(DB)) throw new Error("Only a throwaway database.");
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://t@127.0.0.1:1/none";
process.env.ANTHROPIC_API_KEY = "test-key";

const { readHidden, hiddenNote, hiddenArticles, SEES_ALL, SEES_SEARCH, HIDEABLE, hiddenFor, registerHiddenMenu } = await import("../server/hiddenMenu.ts");
const { HELP_SLUGS, answerHelp } = await import("../server/help.ts");

// Nothing saved, or something unreadable: nothing hidden.
for (const raw of [null, undefined, "", "nope", "[]", "{}", '{"items":"fans"}', '{"items":["home"],"studios":["13",-1,1.5]}']) assert.deepEqual(readHidden(raw), { items: [], studios: [], podcasters: [] });
assert.deepEqual(readHidden('{"items":["travel","fans","home"],"studios":[13]}'), { items: ["fans", "travel"], studios: [13], podcasters: [] });
assert.deepEqual(readHidden('{"items":["fans"],"studios":[13],"podcasters":[2,"3",0]}'), { items: ["fans"], studios: [13], podcasters: [2] });
assert.equal(hiddenNote([]), "");
const all = hiddenNote(HIDEABLE);
for (const w of ["Email your fans", "Search profiles", "Discovery Pro", "Travel", "already scheduled still goes out", "Find guests", SEES_ALL]) assert.ok(all.includes(w), w);
assert.ok(!hiddenNote(["travel"]).includes("Search profiles") && !hiddenNote(["fans"]).includes("Travel"));
for (const slug of hiddenArticles(HIDEABLE)) assert.ok(HELP_SLUGS.includes(slug), `${slug} is a help article`);

if (DB) {
  const { db, storage, schemaIsReady } = await import("../server/storage.ts"), { sql } = await import("drizzle-orm"), session = await import("../server/session.ts"), express = (await import("express")).default;
  const { guideAnswer } = await import("../server/guide.ts"), { accountFactsFor } = await import("../server/accountFacts.ts");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test"); await schemaIsReady();
  const ME = "menu.host@example.com", TEST = "menu.test@example.com", OCS = "menu.ocs@example.com", ADMIN = "menu.admin@example.com", BRAND = "menu.brand@example.com", ALL = [ME, TEST, OCS, ADMIN, BRAND];
  const at = new Date().toISOString(), old = new Date(Date.now() - 40 * 86_400_000).toISOString(), was = await storage.getSetting("newsletter:only"), wasAlex = await storage.getSetting("alex:account");
  const clear = async () => {
    const list = sql.join(ALL.map((e) => sql`${e}`), sql`, `);
    for (const [t, c] of [["personal_studios", "owner_email"], ["admin_users", "email"], ["addon_subscriptions", "email"], ["postify_subscriptions", "email"], ["creator_campaigns", "owner_email"], ["travel_searches", "owner_email"], ["discovery_members", "email"]] as const) await db.execute(sql`delete from ${sql.identifier(t)} where ${sql.identifier(c)} in (${list})`);
    await db.execute(sql`delete from discovery_searches where who in (${list}) or who = ${`admin:${ADMIN}`} or (who = 'visitor' and q = 'menu-test')`); await db.execute(sql`delete from site_settings where key = 'hidden-menu'`);
  };
  await clear();
  await db.execute(sql`insert into personal_studios (id, owner_email, invite_token, created_at) values (988013, ${"Menu.Test@example.com"}, 'menu-test-token', ${at})`).catch(async () => { await db.execute(sql`delete from personal_studios where id = 988013`); await db.execute(sql`insert into personal_studios (id, owner_email, invite_token, created_at) values (988013, ${TEST}, 'menu-test-token', ${at})`); });
  await db.execute(sql`insert into admin_users (email, created_at) values (${ADMIN}, ${at})`);
  await storage.setSetting("newsletter:only", JSON.stringify([{ account: "mv-988", email: OCS }])); await storage.setSetting("alex:account", "on");
  const open = (_q: unknown, _r: unknown, next: () => void) => next(), app = express(); app.use(express.json()); registerHiddenMenu(app, open as never, open as never);
  const up = app.listen(0), base = `http://127.0.0.1:${(up.address() as { port: number }).port}`, real = globalThis.fetch;
  const call = async (path: string, as = "", body?: unknown) => { const c = as ? session.shortHostSession(as, 600_000).split(";")[0] : ""; const r = await real(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", cookie: c }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() }; };
  const seen = async (as: string) => (await call("/api/host/hidden-menu", as)).body.hidden, A = "/api/admin/hidden-menu";
  let sent: { system: { text: string }[] } | undefined, says = "";
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => { sent = JSON.parse(String(init?.body)); return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: says }], usage: { input_tokens: 1, output_tokens: 1 } }); }) as typeof fetch;
  const told = () => sent!.system.map((x) => x.text).join("\n");
  try {
    // Not set: everybody sees everything, and nobody is told a word about it.
    for (const e of [ME, TEST, OCS, ADMIN]) assert.deepEqual(await seen(e), []);
    says = "Go to **Audience**. [[READ:email-your-fans]]"; let r = await answerHelp([{ role: "user", content: "How do I email my fans?" }], { taken: 0, total: 0 });
    assert.ok(!told().includes("NOT IN THE MENU")); assert.equal(r.actions?.[0].href, "/help/email-your-fans"); assert.ok(!(await accountFactsFor(TEST)).includes(SEES_ALL));
    // Bad asks change nothing.
    for (const bad of [{}, { items: HIDEABLE }, { items: ["home"], studios: [] }, { items: "fans", studios: [] }, { items: [], studios: ["988013"] }, { items: ["fans"], studios: [987654321] }, { items: ["fans"], studios: [], podcasters: 2 }, { items: ["fans"], studios: [], podcasters: [987654321] }, { items: ["fans"], studios: [988013], podcasters: [988013] }]) assert.equal((await call(A, "", bad)).status, 400);
    assert.equal(await storage.getSetting("hidden-menu") ?? "", "");
    // On.
    assert.deepEqual((await call(A, "", { items: ["travel", "fans", "discovery"], studios: [988013] })).body, { items: [...HIDEABLE], studios: [988013], podcasters: [], stillSeeIt: 2 });
    assert.deepEqual(await seen(ME), [...HIDEABLE]); assert.deepEqual(await seen(ME.toUpperCase()), [...HIDEABLE]); for (const e of [TEST, OCS, ADMIN]) assert.deepEqual(await seen(e), [], e);
    assert.deepEqual(await hiddenFor(""), [...HIDEABLE], "signed out");
    // Alex: signed out, a host, and an account that still has them.
    r = await answerHelp([{ role: "user", content: "How do I email my fans?" }], { taken: 0, total: 0, learned: "Q: x\nA: y" }); assert.ok(sent!.system.at(-1)!.text.startsWith("NOT IN THE MENU")); assert.equal(r.actions, undefined);
    says = "Two steps. [[GO:library]] [[READ:postify]]"; r = await answerHelp([{ role: "user", content: "Clips?" }], { taken: 0, total: 0, account: await accountFactsFor(ME) }); assert.ok(told().includes("NOT IN THE MENU")); assert.equal(r.actions?.length, 2);
    const facts = await accountFactsFor(TEST); assert.ok(facts.includes(SEES_ALL)); assert.ok(!(await accountFactsFor(ME)).includes(SEES_ALL));
    await answerHelp([{ role: "user", content: "Travel?" }], { taken: 0, total: 0, account: facts }); assert.ok(!told().includes("NOT IN THE MENU"));
    // The guides: the note comes last.
    const g = { enabled: true, name: "Sample", voiceId: "", avatarUrl: "" }; await guideAnswer([{ role: "user", content: "Travel?" }], g, "{}", "learned", hiddenNote(["travel"])); assert.ok(sent!.system.at(-1)!.text.startsWith("NOT IN THE MENU")); await guideAnswer([{ role: "user", content: "Hi" }], g, "{}", ""); assert.equal(sent!.system.length, 2);
    // The counts: real accounts only, each once, and no address anywhere in the answer.
    const none = (await call(A)).body.counts;
    for (const e of ALL) {
      await db.execute(sql`insert into addon_subscriptions (email, addon, status, subscription_id, updated_at) values (${e}, 'discovery', 'active', 'sub_x', ${at})`);
      await db.execute(sql`insert into creator_campaigns (owner_email, status, created_at) values (${e}, 'scheduled', ${at}), (${e}, 'draft', ${at})`);
      await db.execute(sql`insert into travel_searches (owner_email, key, created_at) values (${e}, 'k', ${at}), (${e}, 'k', ${at})`);
      await db.execute(sql`insert into discovery_searches (who, kind, created_at) values (${e}, 'creators', ${at}), (${e}, 'creators', ${at})`);
    }
    await db.execute(sql`insert into discovery_searches (who, kind, q, created_at) values (${`admin:${ADMIN}`}, 'creators', '', ${at}), ('visitor', 'creators', 'menu-test', ${at})`);
    await db.execute(sql`insert into postify_subscriptions (email, plan, status, created_at, updated_at) values (${BRAND}, 'creator', 'active', ${at}, ${at})`); await db.execute(sql`insert into discovery_members (email, role, created_at) values (${BRAND}, 'brand', ${at})`);
    let got = await call(A); const c = got.body.counts;
    assert.deepEqual([c.discoveryPro.paying - none.discoveryPro.paying, c.discoveryPro.payingWithNoPlan - none.discoveryPro.payingWithNoPlan, c.emailsScheduled - none.emailsScheduled, c.brandAccounts - none.brandAccounts], [2, 1, 2, 1]);
    for (const k of ["fans", "discovery", "travel"]) assert.equal(c.usedInLast30Days[k] - none.usedInLast30Days[k], 2, k); assert.equal(c.usedInLast30Days.fansSent, none.usedInLast30Days.fansSent);
    assert.ok(!JSON.stringify(got.body).includes("@"));
    // Search profiles stays for a brand and for someone paying for Discovery Pro on its own; Email and Travel follow the list.
    const rest = ["fans", "travel"]; assert.deepEqual(await seen(ME), rest, "pays for the add-on"); await db.execute(sql`update addon_subscriptions set status = 'canceled' where email in (${ME}, ${BRAND})`);
    assert.deepEqual(await seen(ME), [...HIDEABLE], "stopped paying"); assert.deepEqual(await seen(BRAND), rest);
    const bf = await accountFactsFor(BRAND); assert.ok(bf.includes(SEES_SEARCH) && !bf.includes(SEES_ALL)); await answerHelp([{ role: "user", content: "Search?" }], { taken: 0, total: 0, account: bf });
    const note = sent!.system.at(-1)!.text; assert.ok(note.startsWith("NOT IN THE MENU") && !note.includes("Search profiles") && note.includes("Travel"));
    assert.ok(!(await accountFactsFor(ME)).includes(SEES_SEARCH)); await call(A, "", { items: ["discovery"], studios: [988013] }); assert.deepEqual(await seen(BRAND), []); await call(A, "", { items: [...HIDEABLE], studios: [988013] });
    // An admin who runs a real show: listed by studio, the whole list is hidden (Search profiles too, paid or not), Alex goes by it, and they count.
    await db.execute(sql`insert into personal_studios (id, owner_email, invite_token, created_at) values (988002, ${"Menu.Admin@example.com"}, 'menu-admin-token', ${at})`);
    assert.deepEqual(await seen(ADMIN), []); const before = (await call(A)).body.counts.emailsScheduled; let p = await call(A, "", { items: [...HIDEABLE], studios: [988013], podcasters: [988002] });
    assert.deepEqual(p.body, { items: [...HIDEABLE], studios: [988013], podcasters: [988002], stillSeeIt: 2 }); assert.deepEqual(await seen(ADMIN), [...HIDEABLE]); for (const e of [TEST, OCS]) assert.deepEqual(await seen(e), []);
    const af = await accountFactsFor(ADMIN); assert.ok(!af.includes(SEES_ALL) && !af.includes(SEES_SEARCH)); assert.equal((await call(A)).body.counts.emailsScheduled, before + 1);
    p = await call(A, "", { items: [...HIDEABLE], studios: [988013] }); assert.deepEqual(p.body.podcasters, [988002], "left out: kept"); p = await call(A, "", { items: [...HIDEABLE], studios: [988013], podcasters: [] }); assert.deepEqual(await seen(ADMIN), [], "other admins, and this one once off the list");
    // Older than 30 days doesn't count.
    await db.execute(sql`update travel_searches set created_at = ${old} where owner_email = ${ME}`); got = await call(A); assert.equal(got.body.counts.usedInLast30Days.travel - none.usedInLast30Days.travel, 1);
    // Nothing was stopped: the scheduled emails are as they were. And off again brings it all back.
    assert.equal(((await db.execute(sql`select id from creator_campaigns where owner_email = ${ME} and status = 'scheduled'`)) as unknown as { rows?: unknown[] } & unknown[]).rows?.length ?? 1, 1);
    assert.equal((await call(A, "", { items: [], studios: [988013] })).status, 200); assert.deepEqual(await seen(ME), []);
  } finally { globalThis.fetch = real; up.close(); await clear(); await storage.setSetting("newsletter:only", was ?? ""); await storage.setSetting("alex:account", wasAlex ?? ""); }
}
console.log(`hidden-menu: ok${DB ? " (with the database)" : ""}`);
process.exit(0);
