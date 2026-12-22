// Website Version History (22 Dec 2026): the summary line (pure), and the routes against a THROWAWAY local database.
// The route tests run only when SITE_VERSIONS_TEST_DB is set to a Postgres address on this machine (localhost / 127.0.0.1);
// anything else is refused, so this can never touch the live database. Without it they are skipped.
// Run: SITE_VERSIONS_TEST_DB=postgres://user@127.0.0.1:54329/dbname npx tsx --test script/site-versions.test.ts
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { DEFAULT_SITE, type SiteConfig } from "../shared/siteConfig.js";
import { summarizeChange, VERSIONS_KEPT, VERSION_LINES } from "../shared/siteVersions.js";

const base = (p: Partial<SiteConfig> = {}): SiteConfig => ({ ...DEFAULT_SITE, showName: "The Show", about: "Words.", ...p });

test("the summary names only what changed, in plain words", () => {
  const a = base();
  assert.equal(summarizeChange(null, a), "The first version");
  assert.equal(summarizeChange(a, a), "No changes");
  assert.equal(summarizeChange(a, base({ about: "New words." })), "Changed the About text");
  assert.equal(summarizeChange(a, base({ about: "New", colors: { ...a.colors, accent: "#112233" } })), "Changed the About text and the colors");
  assert.equal(summarizeChange(a, base({ template: 2 })), "Switched the look to Warm");
  assert.equal(summarizeChange(a, base({ template: 3, headline: "Hi" })), "Changed the look (now Bold) and the headline");
  assert.equal(summarizeChange(a, base({ sections: { ...a.sections, newsletter: true } })), "Changed what the page shows (added the email signup)");
  assert.equal(summarizeChange(a, base({ showName: "X", headline: "Y", about: "Z" })), "Changed the show name, the headline and the About text");
});

const URL_ = process.env.SITE_VERSIONS_TEST_DB || "";
const local = (() => { try { const h = new URL(URL_).hostname; return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]"; } catch { return false; } })();
if (URL_ && !local) throw new Error("SITE_VERSIONS_TEST_DB must be a database on this machine. Refusing to run.");
const skip = !URL_ ? "set SITE_VERSIONS_TEST_DB to a local throwaway database to run the route tests" : false;

let server: Server;
let origin = "";
let pageA = 0;
let pageB = 0;
type Mod = { db: any; storage: any; schemaIsReady: () => Promise<void> };
let M: Mod;
let schema: typeof import("../shared/schema.js");
let editor: typeof import("../server/siteEditor.js");
const A = "host-a@example.test";
const B = "host-b@example.test";

const call = async (who: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(origin + path, { method, headers: { "content-type": "application/json", "x-test-host": who }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
};
const versionsOf = async (who: string) => (await call(who, "GET", "/api/host/site/versions")).body.versions as { id: number; summary: string; by: string; isPublished: boolean; isDraft: boolean }[];

before(async () => {
  if (skip) return;
  for (const k of ["POSTGRES_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING", "POSTGRES_PRISMA_URL"]) process.env[k] = URL_;
  process.env.SESSION_SECRET = "test-secret-versions";
  M = (await import("../server/storage.js")) as unknown as Mod;
  schema = await import("../shared/schema.js");
  editor = await import("../server/siteEditor.js");
  const express = (await import("express")).default;
  await M.schemaIsReady();
  await M.storage.setSetting("site-editor:mode", "everyone");
  const t = new Date().toISOString();
  const mk = async (email: string, handle: string) => (await M.db.insert(schema.bioPages).values({ email, handle, displayName: handle, createdAt: t }).returning({ id: schema.bioPages.id }))[0].id as number;
  pageA = await mk(A, "versions-test-a");
  pageB = await mk(B, "versions-test-b");
  const app = express();
  app.use(express.json());
  const asHost: import("express").RequestHandler = (req, _res, next) => { (req as any).hostEmail = String(req.headers["x-test-host"] ?? ""); next(); };
  const open: import("express").RequestHandler = (_req, _res, next) => next();
  const rowFor = async (handle: string) => (await M.db.select().from(schema.bioPages)).find((r: any) => r.handle === handle) ?? null;
  editor.registerSiteEditor(app, asHost, open, { showFor: async () => null, pageFor: rowFor });
  await new Promise<void>((ok) => { server = app.listen(0, "127.0.0.1", () => ok()); });
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  if (skip) return;
  const { inArray } = await import("drizzle-orm");
  const ids = [pageA, pageB].filter(Boolean);
  if (ids.length) {
    await M.db.delete(schema.siteVersions).where(inArray(schema.siteVersions.pageId, ids));
    await M.db.delete(schema.siteConfigs).where(inArray(schema.siteConfigs.pageId, ids));
    await M.db.delete(schema.bioPages).where(inArray(schema.bioPages.id, ids));
  }
  await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
  process.exit(0); // the database connection stays open otherwise
});

test("a publish saves a version, and publishing the same thing again does not", { skip }, async () => {
  assert.deepEqual(await versionsOf(A), []);
  await call(A, "PUT", "/api/host/site/draft", { about: "First words for the show." });
  assert.equal((await call(A, "POST", "/api/host/site/publish")).status, 200);
  let v = await versionsOf(A);
  assert.equal(v.length, 1);
  assert.equal(v[0].by, "host");
  assert.equal(v[0].summary, "The first version");
  assert.equal(v[0].isPublished, true);
  await call(A, "POST", "/api/host/site/publish");
  assert.equal((await versionsOf(A)).length, 1);
  await call(A, "PUT", "/api/host/site/draft", { about: "Better words for the show." });
  await call(A, "POST", "/api/host/site/publish");
  v = await versionsOf(A);
  assert.equal(v.length, 2);
  assert.equal(v[0].summary, "Changed the About text");
});

test("a new look saves what the draft held first (and only a real change of look does)", { skip }, async () => {
  const before = (await versionsOf(A)).length;
  await call(A, "PUT", "/api/host/site/draft", { about: "Draft words nobody published." });
  await call(A, "PUT", "/api/host/site/draft", { template: 2 });
  const v = await versionsOf(A);
  assert.equal(v.length, before + 1);
  assert.equal(v[0].by, "template");
  assert.equal(v[0].summary, VERSION_LINES.beforeLook("Warm"));
  const kept = (await call(A, "GET", `/api/host/site/versions/${v[0].id}/preview`)).body.config as SiteConfig;
  assert.equal(kept.template, 1, "the version is the draft as it was before the look changed");
  assert.equal(kept.about, "Draft words nobody published.");
  await call(A, "PUT", "/api/host/site/draft", { template: 2, headline: "Same look, a headline" });
  assert.equal((await versionsOf(A)).length, before + 1, "the same look again saves nothing");
});

test("Write it for me saves the draft first, so the change can be undone", { skip }, async () => {
  editor.useAsk(async () => "A short, true description of the show that is long enough to be accepted.");
  // "Write it for me" needs something to write from: the page's bio stands in for a show.
  const { eq } = await import("drizzle-orm");
  await M.db.update(schema.bioPages).set({ bio: "A weekly show where veterans tell the stories behind their service, in their own words." }).where(eq(schema.bioPages.id, pageA));
  try {
    const before = await versionsOf(A);
    assert.equal((await call(A, "POST", "/api/host/site/write-about")).status, 200);
    const v = await versionsOf(A);
    assert.equal(v.length, before.length + 1);
    assert.equal(v[0].by, "ai");
    assert.equal(v[0].summary, VERSION_LINES.beforeWrite);
  } finally { editor.useAsk(null); }
});

test("only the newest 30 are kept", { skip }, async () => {
  for (let i = 0; i < VERSIONS_KEPT + 4; i++) {
    await call(B, "PUT", "/api/host/site/draft", { about: `Words, take ${i}.` });
    await call(B, "POST", "/api/host/site/publish");
  }
  const v = await versionsOf(B);
  assert.equal(v.length, VERSIONS_KEPT);
  const newest = (await call(B, "GET", `/api/host/site/versions/${v[0].id}/preview`)).body.config as SiteConfig;
  assert.equal(newest.about, `Words, take ${VERSIONS_KEPT + 3}.`, "the newest stays");
  const oldest = (await call(B, "GET", `/api/host/site/versions/${v[v.length - 1].id}/preview`)).body.config as SiteConfig;
  assert.equal(oldest.about, `Words, take 4.`, "the first four were pruned");
  const stored = await M.db.select().from(schema.siteVersions);
  assert.equal(stored.filter((r: any) => r.pageId === pageB).length, VERSIONS_KEPT, "pruned for real, not just hidden");
});

test("restoring makes a NEW version, keeps what the draft held, and publishes only when asked", { skip }, async () => {
  const list = await versionsOf(A);
  const first = list[list.length - 1]; // "The first version": "First words for the show."
  const published = (await call(A, "GET", "/api/host/site/editor")).body.published as SiteConfig;
  const r = await call(A, "POST", `/api/host/site/versions/${first.id}/restore`, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.published, false);
  assert.equal(r.body.draft.about, "First words for the show.");
  const after = await versionsOf(A);
  assert.ok(after.length > list.length, "a new version was added");
  assert.equal(after[0].by, "restore");
  assert.match(after[0].summary, /^Restored the version from /);
  assert.ok(after.some((v) => v.id === first.id), "the one restored from is still there");
  const ed = (await call(A, "GET", "/api/host/site/editor")).body;
  assert.equal(ed.draft.about, "First words for the show.");
  assert.equal(ed.published.about, published.about, "visitors still see what was published");
  assert.equal(ed.dirty, true);
  const p = await call(A, "POST", `/api/host/site/versions/${first.id}/restore`, { publish: true });
  assert.equal(p.body.published, true);
  const ed2 = (await call(A, "GET", "/api/host/site/editor")).body;
  assert.equal(ed2.published.about, "First words for the show.");
  assert.equal(ed2.dirty, false);
  assert.equal((await versionsOf(A))[0].isPublished, true);
});

test("a version can be previewed on the real site, privately", { skip }, async () => {
  const v = (await versionsOf(A)).find((x) => x.by === "template")!;
  const pv = (await call(A, "GET", `/api/host/site/versions/${v.id}/preview`)).body;
  assert.match(pv.previewUrl, /\/versions-test-a\/show\?preview=[0-9a-f]{32}&version=\d+$/);
  const [row] = (await M.db.select().from(schema.bioPages)).filter((r: any) => r.id === pageA);
  const look = await editor.siteLookFor(row, null, { preview: true, version: v.id });
  assert.equal(look.template, 1);
  assert.equal(look.about, "Draft words nobody published.");
  assert.match(look.previewNote ?? "", /^Preview of the version from /);
  const visitor = await editor.siteLookFor(row, null, { preview: false, version: v.id });
  assert.equal(visitor.previewNote, "", "visitors never see a version");
  assert.equal(visitor.preview, false);
});

test("another host gets 404 for this host's versions, and sees none of them", { skip }, async () => {
  const mine = (await versionsOf(A))[0].id;
  assert.equal((await call(B, "GET", `/api/host/site/versions/${mine}/preview`)).status, 404);
  assert.equal((await call(B, "POST", `/api/host/site/versions/${mine}/restore`, {})).status, 404);
  assert.ok(!(await versionsOf(B)).some((v) => v.id === mine));
  assert.equal((await call(A, "GET", "/api/host/site/versions/0/preview")).status, 404);
  assert.equal((await call(A, "GET", "/api/host/site/versions/nope/preview")).status, 404);
  // Their draft was not touched by the failed restore.
  const draftB = (await call(B, "GET", "/api/host/site/editor")).body.draft as SiteConfig;
  assert.equal(draftB.about, `Words, take ${VERSIONS_KEPT + 3}.`);
});

test("while the editor is closed to an account the version routes are 404 too", { skip }, async () => {
  await M.storage.setSetting("site-editor:mode", "off");
  try {
    assert.equal((await call(A, "GET", "/api/host/site/versions")).status, 404);
    const id = (await M.db.select().from(schema.siteVersions)).find((r: any) => r.pageId === pageA)!.id;
    assert.equal((await call(A, "POST", `/api/host/site/versions/${id}/restore`, {})).status, 404);
  } finally { await M.storage.setSetting("site-editor:mode", "everyone"); }
});
