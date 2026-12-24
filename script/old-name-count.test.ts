// Where the old show's name is still saved: read only, ids and never text (24 Dec 2026).
// Run: npx tsx script/old-name-count.test.ts   With MV_METER_DB=postgres://…/mv_meter_test (a throwaway local database) it asks the route too.
import assert from "node:assert/strict";
const DB = process.env.MV_METER_DB || "";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = DB || "postgres://nobody@127.0.0.1:1/none";
process.env.SESSION_SECRET ||= "only-for-this-test-0123456789";
const { shortKey, registerOldNameCount } = await import("../server/oldNameCount.js");
assert.equal(shortKey("spellings:11"), "spellings:11"); assert.equal(shortKey("plain"), "plain"); assert.equal(shortKey("draft:someone@example.com"), "draft:…"); assert.equal(shortKey("someone@example.com"), "(hidden)"); assert.equal(shortKey("a:5:someone@example.com"), "a:5");
if (DB) {
  const { db, schemaIsReady } = await import("../server/storage.js"), { sql } = await import("drizzle-orm"), express = (await import("express")).default;
  const n = (await db.execute(sql`select current_database() as d`)) as unknown as { d: string }[]; assert.equal(n[0].d, "mv_meter_test");
  await schemaIsReady();
  // Only what this test adds, so it can run again on the same database, also after a run that broke off.
  const clear = async () => {
    await db.execute(sql`drop table if exists zz_old_name`); await db.execute(sql`drop table if exists "zz odd""name"`);
    await db.execute(sql`delete from site_settings where key in ('spellings:11', 'zz:someone@example.com')`);
  };
  await clear();
  await db.execute(sql`create table zz_old_name (id serial primary key, a text, j jsonb, l text[], n int)`); await db.execute(sql`create table "zz odd""name" (who text)`);
  await db.execute(sql`insert into zz_old_name (a, j, l) values ('The Devil Dawg show', '{"x":"nothing"}', null), ('fine', '{"x":["DOUBLE-DARE"]}', array['devil dog','b']), (null, null, null), ('a daredevil dawdles', null, null)`);
  await db.execute(sql`insert into "zz odd""name" values ('someone@example.com devildawg')`);
  await db.execute(sql`insert into site_settings (key, value) values ('spellings:11', '["Devil Dawg"]'), ('zz:someone@example.com', 'double dare')`);
  const app = express(); registerOldNameCount(app, ((q: any, r: any, next: () => void) => (q.headers["x-admin"] ? next() : r.status(401).json({}))) as never);
  const server = app.listen(0), url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/admin/old-show-name`;
  try {
    assert.equal((await fetch(url)).status, 401);
    const r = await fetch(url, { headers: { "x-admin": "1" } }), text = await r.text(), d = JSON.parse(text), at = (t: string, c: string) => d.found.find((f: any) => f.table === t && f.column === c);
    assert.equal(r.status, 200); assert.deepEqual(d.notLooked, []); assert.ok(d.tables > 20);
    assert.deepEqual(at("zz_old_name", "a"), { table: "zz_old_name", column: "a", rows: 1, ids: [1] }); assert.deepEqual(at("zz_old_name", "j").ids, [2]); assert.deepEqual(at("zz_old_name", "l").ids, [2]);
    assert.deepEqual(at('zz odd"name', "who"), { table: 'zz odd"name', column: "who", rows: 1, ids: [] }); assert.deepEqual(at("site_settings", "value").ids.sort(), ["spellings:11", "zz:…"]);
    assert.doesNotMatch(text, /@|dawg show|DARE/, "no text and no address");
  } finally { server.close(); await clear(); }
}
console.log(`old-name-count: ok${DB ? " (with the route)" : ""}`);
process.exit(0);
