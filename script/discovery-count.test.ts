// Admin → Discovery count (22 Dec 2026): the 3-credit guard, "no names in the answer", and the 7-day cache, all with fakes (no credits spent).
// Run: npx tsx --test script/discovery-count.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bodyFor, COUNT_CAP, countKey, creditsOf, CountError, nichesOf, parseCountReq, runCount, totalOf, type CountDeps } from "../server/discoveryCount.js";

/** An in-memory stand-in for the cache, the spend counter and the index. */
function fakes(over: Partial<CountDeps> & { reply?: unknown } = {}) {
  const store = new Map<string, { total: number; creditsLeft?: number }>();
  const st = { spent: 0, calls: 0, balance: 100, bodies: [] as unknown[] };
  const deps: CountDeps = {
    spent: async () => st.spent,
    addSpent: async (n) => { st.spent += n; },
    cachedAnswer: async (k) => store.get(k) ?? null,
    saveAnswer: async (k, a) => { store.set(k, a); },
    search: async (b) => { st.calls++; st.bodies.push(b); st.balance -= 0.01; return over.reply ?? { total: 12345, accounts: [{ username: "somebody", full_name: "Some Body", profile_picture: "https://x/y.jpg" }] }; },
    estimate: 0.01,
    balance: async () => st.balance,
    ...over,
  };
  return { deps, st, store };
}
const req = (extra: Record<string, unknown> = {}) => parseCountReq({ platform: "instagram", words: "veteran, military spouse", mode: "keywords", ...extra });

test("the request is read strictly: platform, mode and words", () => {
  assert.equal(req({ platform: "X" }).platform, "twitter");
  assert.deepEqual(req().words, ["veteran", "military spouse"]);
  assert.deepEqual(req({ words: "Veteran, veteran , vet" }).words, ["veteran", "vet"]);
  for (const bad of [{ platform: "facebook" }, { mode: "magic" }, { mode: undefined }, { words: " , a" }]) assert.throws(() => req(bad), (e) => e instanceof CountError && e.status === 400);
});

test("the index is asked for ONE result of page 0, with the words in the right place for each mode", () => {
  const k = bodyFor(req());
  assert.deepEqual(k.paging, { limit: 1, page: 0 });
  assert.deepEqual(k.filters, { keywords_in_bio: ["veteran", "military spouse"] });
  assert.equal("nlp_search" in k, false);
  const a = bodyFor(req({ mode: "ai" }));
  assert.equal((a as { nlp_search?: string }).nlp_search, "veteran or military spouse");
  assert.deepEqual(a.filters, {});
});

test("the answer is a number: no names, handles or pictures get through", async () => {
  const f = fakes();
  const out = await runCount(req(), f.deps);
  assert.equal(out.total, 12345);
  assert.deepEqual(Object.keys(out).sort(), ["cached", "creditsLeft", "mode", "platform", "total", "words"]);
  const json = JSON.stringify(out) + JSON.stringify([...f.store.values()]);
  for (const leak of ["somebody", "Some Body", "profile_picture", "jpg", "username"]) assert.equal(json.includes(leak), false, `no ${leak}`);
  assert.equal(totalOf({ total: "7", accounts: [{ username: "x" }] }), 7);
  assert.equal(totalOf(null), 0);
});

test("a repeat is free: the same question (words in any order) is answered from the cache", async () => {
  const f = fakes();
  const first = await runCount(req(), f.deps);
  const again = await runCount(req({ words: "military spouse,veteran" }), f.deps);
  assert.equal(first.cached, false);
  assert.equal(again.cached, true);
  assert.equal(again.total, first.total);
  assert.equal(f.st.calls, 1, "the index was asked once");
  assert.ok(f.st.spent < 0.05, "and only once was paid for");
  assert.equal(countKey(req()), countKey(req({ words: "military spouse, veteran" })));
  assert.notEqual(countKey(req()), countKey(req({ mode: "ai" })));
  assert.notEqual(countKey(req()), countKey(req({ platform: "tiktok" })));
});

test("the 3-credit cap is hard: nothing is asked once it is used, or would be passed", async () => {
  assert.equal(COUNT_CAP, 3);
  const used = fakes();
  used.st.spent = 3;
  await assert.rejects(() => runCount(req(), used.deps), (e) => e instanceof CountError && e.status === 429 && /3-credit limit/.test(e.message));
  assert.equal(used.st.calls, 0, "the index was never asked");
  const near = fakes();
  near.st.spent = 2.995;
  await assert.rejects(() => runCount(req(), near.deps), (e) => e instanceof CountError && e.status === 429);
  assert.equal(near.st.calls, 0);
  // A cached answer is still given after the cap is used: it costs nothing.
  const f = fakes();
  await runCount(req(), f.deps);
  f.st.spent = 3;
  assert.equal((await runCount(req(), f.deps)).cached, true);
});

test("what is spent is the measured drop in the balance when that is more than the estimate", async () => {
  const f = fakes();
  f.deps.search = async () => { f.st.calls++; f.st.balance -= 0.5; return { total: 5 }; };
  await runCount(req(), f.deps);
  assert.equal(f.st.spent, 0.5);
  const g = fakes({ balance: async () => undefined });
  await runCount(req(), g.deps);
  assert.equal(g.st.spent, 0.01, "no balance readable: the estimate is counted");
});

test("a refused or failed ask spends nothing and caches nothing", async () => {
  const f = fakes({ search: async () => { throw new Error("index down"); } });
  await assert.rejects(() => runCount(req(), f.deps), /index down/);
  assert.equal(f.st.spent, 0);
  assert.equal(f.store.size, 0);
  // ...and the lock is released, so the next ask can run.
  const g = fakes();
  assert.equal((await runCount(req(), g.deps)).total, 12345);
});

test("niche labels are read from any wrapper, and the military-sounding ones are picked out", () => {
  const n = nichesOf({ results: [{ name: "Fitness & Exercise" }, "Military & Veterans", { label: "Military Spouse Life" }, "Beauty & Grooming"] });
  assert.deepEqual(n.items.length, 4);
  assert.deepEqual(n.militaryMatches, ["Military & Veterans", "Military Spouse Life"]);
  assert.deepEqual(nichesOf(["a", "b"]).items, ["a", "b"]);
  assert.deepEqual(nichesOf(null), { items: [], militaryMatches: [] });
  assert.equal(creditsOf({ credits_left: "41.5" }), 41.5);
  assert.equal(creditsOf({ nope: 1 }), undefined);
});

test("both routes are GET, admin or script key only, and the niche list is the free classifier", () => {
  const src = readFileSync(new URL("../server/discovery.ts", import.meta.url), "utf8");
  const block = (path: string) => { const i = src.indexOf(`app.get("${path}"`); assert.ok(i > 0, path); return src.slice(i, i + 1400); };
  for (const p of ["/api/admin/discover/count", "/api/admin/discover/niches"]) assert.match(block(p), /getAdminEmail\(req\) && !\(await adminKeyOk\(req\)\)/);
  assert.match(block("/api/admin/discover/niches"), /discovery\/classifier\/\$\{level\}\//);
  assert.doesNotMatch(block("/api/admin/discover/niches"), /\bic\(/, "the niche list never goes through the paid call");
});
