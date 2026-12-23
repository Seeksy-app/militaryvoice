// A scheduled fan email stays scheduled through a save and through a test, through the site's own routes, on a throwaway
// local database. No email leaves this computer.
//   FAN_TEST_DB=postgres://…/fan_test npx tsx scripts/fan-email-schedule-test.ts
import express from "express";
const DB = process.env.FAN_TEST_DB ?? "";
if (!/@?(localhost|127\.0\.0\.1)[:/]/.test(DB)) throw new Error("FAN_TEST_DB must be on this machine.");
for (const k of Object.keys(process.env)) if (/KEY|SECRET|TOKEN|URL|PASSWORD/i.test(k)) delete process.env[k];
process.env.POSTGRES_URL = process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL = DB;
process.env.SESSION_SECRET = "test-secret-for-this-run-only"; process.env.RESEND_API_KEY = "test";
const real = globalThis.fetch;
const sent: { to: string | string[]; subject: string }[] = [];
globalThis.fetch = (async (u: any, i?: any) => {
  const url = new URL(String(u?.url ?? u));
  if (url.hostname === "127.0.0.1") return real(u, i);
  if (url.pathname.endsWith("/emails")) { sent.push(JSON.parse(i.body)); return Response.json({ id: `m${sent.length}` }); }
  throw new Error(`no outside calls in this test: ${url.hostname}`);
}) as typeof fetch;

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown, seen?: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name, seen === undefined ? "" : JSON.stringify(seen)); } };
const { db, schemaIsReady } = await import("../server/storage.js");
const { sql, eq } = await import("drizzle-orm");
const { creatorCampaigns, bioPages, bioSubscribers } = await import("../shared/schema.js");
const [{ d }] = (await db.execute(sql`SELECT current_database() AS d`)) as unknown as { d: string }[];
if (d !== "fan_test") throw new Error(`Wrong database: ${d}`);
await schemaIsReady();
const { requireHostSession, shortHostSession } = await import("../server/session.js");
const { registerCreatorCampaigns } = await import("../server/creatorCampaigns.js");
const app = express(); app.use(express.json()); registerCreatorCampaigns(app, requireHostSession);
const server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const host = "host@example.com", C = "/api/host/campaigns";
const call = async (method: string, path: string, body?: object) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", cookie: String(shortHostSession(host)) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, j: (await r.json().catch(() => null)) as any };
};
const row = async (id: number) => (await db.select().from(creatorCampaigns).where(eq(creatorCampaigns.id, id)))[0];
const soon = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const words = { subject: "New episode", preheader: "Out now", bodyText: "Hello {{first}}" };
const make = async (when: string) => { const { j } = await call("POST", C, words); await call("PUT", `${C}/${j.id}`, { ...words, scheduledFor: when }); return j.id as number; };
const is = async (id: number, when: string) => { const r = await row(id); return r.status === "scheduled" && r.scheduledFor === when; };

const at = soon(24 * 60), id = await make(at);
ok("a time schedules it", await is(id, at), await row(id));
await call("PUT", `${C}/${id}`, { ...words, subject: "Better subject" });
ok("a save that says nothing about the time keeps it", (await is(id, at)) && (await row(id)).subject === "Better subject", await row(id));
await call("PUT", `${C}/${id}`, { ...words, scheduledFor: at });
ok("a save with the same time keeps it", await is(id, at), await row(id));
const t = await call("POST", `${C}/${id}/test`);
ok("a test goes to the host only", t.j?.ok === true && sent.length === 1 && [sent[0].to].flat().join() === host && sent[0].subject.startsWith("[TEST]"), { t, sent });
ok("and leaves the schedule alone", await is(id, at), await row(id));
const later = soon(48 * 60);
await call("PUT", `${C}/${id}`, { ...words, scheduledFor: later });
ok("a new time moves it", await is(id, later), await row(id));
await call("PUT", `${C}/${id}`, { ...words, scheduledFor: "" });
ok("taking the time off makes it a draft", (await row(id)).status === "draft" && (await row(id)).scheduledFor === "", await row(id));

// Its time has just passed and the next minute's run hasn't come yet: a save or a test must not take it off
const past = soon(-0.5), due = await make(soon(5));
await db.update(creatorCampaigns).set({ scheduledFor: past }).where(eq(creatorCampaigns.id, due));
await call("PUT", `${C}/${due}`, { ...words, scheduledFor: past });
ok("a save just after its time keeps it due", await is(due, past), await row(due));
await call("POST", `${C}/${due}/test`);
const [page] = await db.insert(bioPages).values({ email: host, handle: "test-show", createdAt: soon(0), updatedAt: soon(0) } as any).returning();
await db.insert(bioSubscribers).values({ pageId: page.id, email: "fan@example.com", name: "Pat Fan", createdAt: soon(0) } as any);
const before = sent.length;
await call("GET", "/api/cron/creator-campaigns");
ok("and it goes out to the fan, once", sent.length === before + 1 && [sent[before].to].flat().join() === "fan@example.com" && (await row(due)).status === "sent", { sent, r: await row(due) });
const after = await call("PUT", `${C}/${due}`, { ...words, scheduledFor: past });
ok("once it has gone out, it can't be changed", after.status === 409 && (await row(due)).status === "sent", after);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
