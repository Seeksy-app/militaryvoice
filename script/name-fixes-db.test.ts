// Two names fixed in one episode, then a clip made again (24 Dec 2026): the clip maker gets both, through the whole server.
// Run: MV_METER_DB=postgres://…/mv_meter_test npx tsx --test --test-force-exit script/name-fixes-db.test.ts
// Only against a throwaway local database named mv_meter_test (every database URL is pointed at it, and the name is checked first).
import { test } from "node:test";
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.DOTENV_CONFIG_PATH = "/dev/null"; process.env.SESSION_SECRET ||= "only-for-this-test-0123456789"; process.env.AGENT_TOKEN = "only-for-this-test-agent";

test("every name fixed in an episode reaches the clip maker", { skip: !DB && "set MV_METER_DB to a throwaway mv_meter_test database" }, async () => {
  const { db, storage, schemaIsReady } = await import("../server/storage.js"), { sql, eq } = await import("drizzle-orm"), s = await import("../shared/schema.js");
  const name = (await db.execute(sql`select current_database() as d`)) as unknown as { rows?: { d: string }[] } & { d: string }[];
  assert.equal((name.rows ?? name)[0].d, "mv_meter_test", "refusing to run anywhere but the throwaway database");
  await schemaIsReady();
  const app = (await import("../server/app.js")).default, session = await import("../server/session.js"), { fixAllIn, fixNameIn } = await import("../agent/clipper.js"), { showFixes } = await import("../server/spellings.js");
  const ME = "name-fixes@example.com", server = app.listen(0), base = `http://127.0.0.1:${(server.address() as { port: number }).port}`, cookie = session.shortHostSession(ME, 600_000);
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-agent-token": "only-for-this-test-agent", cookie: cookie.includes("=") ? cookie.split(";")[0] : `mv_host_session=${cookie}` }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json().catch(() => ({})) as any }; };
  const wipe = async () => { await db.delete(s.clips).where(eq(s.clips.email, ME)); await db.delete(s.recordings).where(eq(s.recordings.email, ME)); };
  await wipe();
  await storage.setSetting("spellings:mode", "everyone");
  try {
    const lines = [[0, 4, "Host", "Welcome Zorvane from Quillbrook"], [4, 9, "Host", "Zorvayne and Quilbrooke are here"]];
    const [rec] = await db.insert(s.recordings).values({ eventId: 1, studioId: 1, email: ME, egressId: `name-test-${Math.random()}`, startedAt: new Date().toISOString(), url: "https://example.com/r.mp4", durationSec: 900, transcriptJson: JSON.stringify(lines) } as never).returning();
    const [clip] = await db.insert(s.clips).values({ recordingId: rec.id, eventId: 1, email: ME, title: "A clip", subtitle: "The show", startSec: 0, endSec: 10, url: "w", verticalUrl: "v", squareUrl: "q", createdAt: new Date().toISOString() } as never).returning();
    const fix = async (to: string, variants: string[], more = {}) => { const r = await call("POST", `/api/host/recordings/${rec.id}/fix-name`, { to, variants, apply: true, ...more }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
    const heard = () => "Zorvayne and Quilbrooke are here".split(" ").map((text, i) => ({ text, start: i, end: i + 0.5 }));
    const made = async () => {
      await db.update(s.clips).set({ editStatus: "queued", editTitle: "A clip", editSubtitle: "The show", editAt: "2001-01-01T00:00:00.000Z" }).where(eq(s.clips.id, clip.id)); // the oldest wait goes first: never another test's clip
      const { status, body: { job } } = await call("POST", "/api/agent/clip-jobs/claim", { can: ["edit"], quickOnly: true }); assert.equal(status, 200); assert.equal(job?.clipEdit?.clipId, clip.id);
      await db.update(s.clips).set({ editStatus: "" }).where(eq(s.clips.id, clip.id));
      // Just what the clip maker does with a fresh listen.
      return fixAllIn(fixNameIn(heard(), job.clipEdit.fix), job.fixes).map((w) => w.text).join(" ");
    };
    const one = await fix("Zorvane", ["Zorvayne"]); assert.equal(await made(), "Zorvane and Quilbrooke are here");
    const two = await fix("Quillbrook", ["Quilbrooke"], { clipIds: [clip.id] }); assert.equal(await made(), "Zorvane and Quillbrook are here", "both, not just the last");
    // The show's list is as it was: an episode's own fix isn't on it.
    assert.deepEqual(await showFixes({ id: rec.id, email: ME, title: "" }), []);
    // The first one undone: it alone comes off. Then the other.
    if (one.undoId) {
      assert.equal((await call("POST", `/api/host/name-fixes/${one.undoId}/undo`)).status, 200); assert.equal(await made(), "Zorvayne and Quillbrook are here");
      assert.equal((await call("POST", `/api/host/name-fixes/${two.undoId}/undo`)).status, 200); assert.equal(await made(), "Zorvayne and Quilbrooke are here");
    } else assert.fail("no undo to try");
  } finally { await wipe(); await storage.setSetting("spellings:mode", ""); server.close(); }
});
