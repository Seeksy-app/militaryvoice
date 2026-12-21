// Stopping a clean episode, through the site's own routes, on a throwaway local database with stand-in recordings.
//   CLEAN_TEST_DB=postgres://…/nl_test npx tsx scripts/clean-stop-test.ts
import express from "express";
const DB = process.env.CLEAN_TEST_DB ?? "";
if (!/@?(localhost|127\.0\.0\.1)[:/]/.test(DB)) throw new Error("CLEAN_TEST_DB must be on this machine.");
for (const k of Object.keys(process.env)) if (/KEY|SECRET|TOKEN|URL|PASSWORD/i.test(k)) delete process.env[k];
process.env.POSTGRES_URL = process.env.POSTGRES_PRISMA_URL = process.env.DATABASE_URL = DB;
process.env.AGENT_TOKEN = "test-agent"; process.env.ADMIN_SCRIPT_KEY = "made-up-key-for-this-test-only-0123456789"; process.env.SESSION_SECRET = "test-secret-for-this-run-only";
const real = globalThis.fetch;
globalThis.fetch = (async (u: any, i?: any) => { if (new URL(String(u?.url ?? u)).hostname !== "127.0.0.1") throw new Error("no outside calls in this test"); return real(u, i); }) as typeof fetch;

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown, seen?: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name, seen === undefined ? "" : JSON.stringify(seen)); } };
const { db, storage, schemaIsReady } = await import("../server/storage.js");
const { sql, eq, like } = await import("drizzle-orm");
const { recordings } = await import("../shared/schema.js");
const { claimCleanJob } = await import("../server/cleanJobs.js");
const [{ d }] = (await db.execute(sql`SELECT current_database() AS d`)) as unknown as { d: string }[];
if (d !== "nl_test") throw new Error(`Wrong database: ${d}`);
await schemaIsReady();
const { registerRoutes } = await import("../server/routes.js");
const app = express(); app.use(express.json()); registerRoutes(app);
const server = app.listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as any).port}`;
const post = async (path: string, body: object, headers: Record<string, string>) => { const r = await real(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }); return { status: r.status, j: (await r.json().catch(() => ({}))) as any }; };
const asAdmin = (path: string) => post(path, {}, { "x-admin-script-key": process.env.ADMIN_SCRIPT_KEY! });
const agent = (path: string, body: object = {}) => post(path, body, { Authorization: "Bearer test-agent", "x-agent-token": "test-agent" });
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const add = async (clean: object | string, o: object = {}) => (await db.insert(recordings).values({ eventId: 0, studioId: 1, email: "host@example.com", title: "Stand-in", egressId: `T_${Math.random()}`, status: "Ready", url: "https://example.org/a.mp4", durationSec: 600, clipStatus: "done", startedAt: ago(300), endedAt: ago(290), clean: typeof clean === "string" ? clean : JSON.stringify(clean), ...o } as any).returning())[0];
const get = async (id: number) => (await storage.getRecording(id))!;
const copies = async () => (await db.select().from(recordings).where(like(recordings.egressId, "CLEAN\\_%"))).length;
const stop = (id: number) => asAdmin(`/api/admin/recordings/${id}/clean/cancel`);
const done = { status: "done", audioKey: "clean/a.mp3", videoKey: "clean/v.mp4", removedSec: 60, durationSec: 600 };

// 567's state: running, sound made, its worker gone
const was = { status: "running", audioKey: "clean/a.mp3", fillers: 309, removedSec: 568, durationSec: 4360, at: ago(120) };
const r = await add(was), other = await add({ status: "running", at: ago(5) });
ok("signed out is refused", (await post(`/api/admin/recordings/${r.id}/clean/cancel`, {}, {})).status === 401 && (await get(r.id)).clean !== "");
const before = await get(r.id);
const s = await stop(r.id);
ok("stopped", s.status === 200 && s.j.ok && s.j.id === r.id && s.j.title === "Stand-in" && s.j.was === "running", s);
const after = await get(r.id);
ok("only the clean's state changed", after.clean === "" && JSON.stringify({ ...after, clean: 0 }) === JSON.stringify({ ...before, clean: 0 }), after);
ok("what it was is kept aside", JSON.parse((await storage.getSetting(`clean-stopped:${r.id}`))!).was === before.clean);
ok("no worker picks it up again", (await claimCleanJob()) === undefined);
ok("another recording's clean isn't touched", (await get(other.id)).clean === other.clean);
ok("stopping twice is fine", (await stop(r.id)).j.was === "stopped");

const late = [await agent(`/api/agent/clip-jobs/${r.id}/clean`, { status: "running", audioKey: "clean/b.mp3" }), await agent(`/api/agent/clip-jobs/${r.id}/clean`, done), await agent(`/api/agent/clip-jobs/${r.id}/clean`, { status: "failed", error: "x" })];
ok("late reports are taken and ignored", late.every((x) => x.status === 200 && x.j.stopped === true), late);
const gone = await agent(`/api/agent/clip-jobs/${r.id}/clean/stop`, {}), beat = await agent(`/api/agent/clip-jobs/${r.id}/clean/beat`, { pct: 40 });
ok("nor does a worker shutting down, or its beat, bring it back", gone.j.stopped === true && beat.status === 200 && (await get(r.id)).clean === "", gone);
ok("so there's no state and no Library copy", (await get(r.id)).clean === "" && (await copies()) === 0);

// An ordinary one still works, which also shows the copy would have been filed
const fine = await agent(`/api/agent/clip-jobs/${other.id}/clean`, done);
ok("an ordinary clean still finishes and files its copy", fine.status === 200 && !fine.j.stopped && JSON.parse((await get(other.id)).clean).status === "done" && (await copies()) === 1, fine);
ok("a finished one can't be stopped", (await stop(other.id)).status === 409 && JSON.parse((await get(other.id)).clean).status === "done");
const bare = await add("");
ok("nor one that isn't being made, nor one that isn't there", (await stop(bare.id)).status === 409 && (await stop(999999)).status === 404 && (await stop("x" as any)).status === 400);

// Clean again, after a stop
ok("clean again puts it back", (await asAdmin(`/api/admin/recordings/${r.id}/reclean`)).status === 200 && JSON.parse((await get(r.id)).clean).status === "queued");
ok("a worker gets it", (await claimCleanJob())?.id === r.id);
await agent(`/api/agent/clip-jobs/${r.id}/clean`, { status: "running" });
await agent(`/api/agent/clip-jobs/${r.id}/clean`, done);
ok("and it finishes as usual", JSON.parse((await get(r.id)).clean).status === "done" && (await copies()) === 2);
// Queued, stopped, then clipped again: the clean that follows the clips counts
const q = await add({ status: "queued", at: ago(1) }, { layoutSuggestion: "{}" });
ok("a queued one can be stopped", (await stop(q.id)).j.was === "queued" && (await claimCleanJob()) === undefined);
await asAdmin(`/api/admin/recordings/${q.id}/reclip`);
const job = await agent("/api/agent/clip-jobs/claim", {});
ok("clipping it again allows its clean", job.j.job?.recordingId === q.id && !(await agent(`/api/agent/clip-jobs/${q.id}/clean`, done)).j.stopped && JSON.parse((await get(q.id)).clean).status === "done", job);

// Both at once: whichever is first, never a copy after a stop that worked
let clash = 0;
for (let i = 0; i < 25; i++) {
  const x = await add({ status: "running", at: ago(1) });
  const [st] = await Promise.all([stop(x.id), agent(`/api/agent/clip-jobs/${x.id}/clean`, done)]);
  const row = await get(x.id), filed = (await db.select().from(recordings).where(eq(recordings.egressId, `CLEAN_${x.id}`))).length;
  if (st.status === 200 ? row.clean !== "" || filed : JSON.parse(row.clean).status !== "done" || filed !== 1) { clash++; console.log("clash", st.status, row.clean, filed); }
}
ok("a stop and a finish at the same moment never half-happen", clash === 0, clash);
let back = 0;
for (let i = 0; i < 25; i++) {
  const x = await add({ status: "running", at: ago(1), since: ago(9), tries: 1 });
  const [st] = await Promise.all([stop(x.id), agent(`/api/agent/clip-jobs/${x.id}/clean/stop`, {}), agent(`/api/agent/clip-jobs/${x.id}/clean/beat`, { pct: 50 })]);
  const row = await get(x.id);
  if (st.status === 200 ? row.clean !== "" : !["queued", "running"].includes(JSON.parse(row.clean || "{}").status)) { back++; console.log("back", st.status, row.clean); }
}
ok("a stop that worked stays stopped while the worker shuts down", back === 0, back);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
