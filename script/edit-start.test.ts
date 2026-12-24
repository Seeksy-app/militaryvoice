// Where a voiced card video starts (24 Dec 2026). Run: npx tsx script/edit-start.test.ts
// With MV_METER_DB=postgres://…/mv_meter_test (a throwaway local database of that name) it also asks the route itself.
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";
const { withStart, registerEditStart } = await import("../server/editStart.js");
const edit = (more = {}) => ({ source: "original", trimStart: 0, trimEnd: 0, introKey: "card.png", voiced: { guestName: "A guest" }, status: "done", resultId: 9, error: "old", at: "then", ...more });
const ok = withStart(JSON.stringify(edit()), 17.854, "now");
assert.deepEqual(ok, { source: "original", trimStart: 17.85, trimEnd: 0, introKey: "card.png", voiced: { guestName: "A guest" }, status: "queued", at: "now", quiet: true });
assert.equal(typeof withStart(JSON.stringify(edit({ status: "queued" })), 1.2, "now"), "object");
assert.equal(typeof withStart(JSON.stringify(edit({ trimStart: 5 })), 0, "now"), "object", "and back to the beginning");
for (const s of [undefined, null, "5", -1, 121, NaN]) assert.match(withStart(JSON.stringify(edit()), s, "now") as string, /0 to 120/);
for (const t of ["", "null", "not json", JSON.stringify(edit({ voiced: undefined }))]) assert.match(withStart(t, 5, "now") as string, /no voiced card/);
for (const status of ["running", "failed", undefined]) assert.match(withStart(JSON.stringify(edit({ status })), 5, "now") as string, /being made/);
assert.match(withStart(JSON.stringify(edit({ cuts: [[1, 2]] })), 5, "now") as string, /by hand/);
assert.match(withStart(JSON.stringify(edit({ trimStart: 5 })), 5, "now") as string, /already/);
if (DB) {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), { recordings } = await import("../shared/schema.js"), express = (await import("express")).default;
  const n = (await db.execute(sql`select current_database() as d`)) as unknown as { d: string }[]; assert.equal(n[0].d, "mv_meter_test");
  await schemaIsReady();
  const app = express(); app.use(express.json()); registerEditStart(app, ((q: any, r: any, next: () => void) => (q.headers["x-admin"] ? next() : r.status(401).json({}))) as never);
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/admin/recordings`;
  const [rec] = await db.insert(recordings).values({ eventId: 1, studioId: 1, email: "edit-start@example.com", egressId: `start-${Math.random()}`, startedAt: "2099-01-01T00:00:00.000Z", url: "r", status: "Ready", durationSec: 60, episodeEdit: JSON.stringify(edit()) } as never).returning();
  try {
    const post = async (body: object, admin = true, id = rec.id) => { const r = await fetch(`${base}/${id}/edit-start`, { method: "POST", headers: { "Content-Type": "application/json", ...(admin ? { "x-admin": "1" } : {}) }, body: JSON.stringify(body) }); return [r.status, await r.json()] as [number, any]; };
    const now = async () => (await db.select().from(recordings).where(eq(recordings.id, rec.id)))[0];
    assert.equal((await post({ startSec: 5 }, false))[0], 401); assert.equal((await post({ startSec: 5 }, true, 999999999))[0], 404); assert.equal((await post({ startSec: 500 }))[0], 409);
    assert.equal((await post({ startSec: 5 }))[1].dryRun, true); assert.deepEqual(await now(), rec, "a dry run writes nothing");
    const both = await Promise.all([post({ startSec: 5, dryRun: false }), post({ startSec: 5, dryRun: false })]); assert.deepEqual(both.map((x) => x[0]).sort(), [200, 409]);
    const after = await now(), e = JSON.parse(after.episodeEdit); assert.deepEqual([e.trimStart, e.status, e.quiet, e.voiced.guestName], [5, "queued", true, "A guest"]);
    assert.deepEqual({ ...after, episodeEdit: "" }, { ...rec, episodeEdit: "" }, "nothing else on the recording changed");
  } finally { await db.delete(recordings).where(eq(recordings.id, rec.id)); server.close(); }
}
console.log(`edit-start: ok${DB ? " (with the route)" : ""}`);
process.exit(0);
