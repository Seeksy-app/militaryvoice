// Admin → year-in-numbers (22 Dec 2026): the counting rules, and that the route only reads and only answers an admin.
// Run: npx tsx --test script/year-in-numbers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tallyDirectory, tallyEpisodes, tallyMonths } from "../server/yearInNumbers.js";

const NOW = Date.parse("2026-12-22T16:00:00Z");

test("episodes: live, scheduled and drafts are told apart, and hours are added up", () => {
  const t = tallyEpisodes([
    { status: "published", publishedAt: "2026-12-01T10:00:00.000Z", durationSec: 3600, showId: 1 },
    { status: "published", publishedAt: "2026-12-20T10:00:00.000Z", durationSec: 1800, showId: 1 },
    { status: "published", publishedAt: "2026-12-25T10:00:00.000Z", durationSec: 7200, showId: 2 }, // scheduled
    { status: "published", publishedAt: "", durationSec: 600, showId: 3 }, // no readable time: live
    { status: "draft", publishedAt: "", durationSec: 9999, showId: 4 },
  ], NOW);
  assert.deepEqual({ live: t.live, scheduled: t.scheduled, drafts: t.drafts }, { live: 3, scheduled: 1, drafts: 1 });
  assert.equal(t.liveHours, 1.7); // 6000 s = 1.67 h
  assert.equal(t.scheduledHours, 2);
  assert.equal(t.showsWithALiveEpisode, 2);
});

test("directories: counts each state for one key and ignores bad JSON", () => {
  const shows = [
    JSON.stringify({ apple: { state: "live", url: "https://a" }, listennotes: { state: "rejected" } }),
    JSON.stringify({ apple: { url: "https://b" }, spotify: { state: "submitted" } }),
    "{not json",
    "",
    JSON.stringify({ listennotes: { state: "live" } }),
  ];
  assert.deepEqual(tallyDirectory(shows, "apple"), { live: 1, submitted: 0, rejected: 0, savedByHost: 1 });
  assert.deepEqual(tallyDirectory(shows, "spotify"), { live: 0, submitted: 1, rejected: 0, savedByHost: 0 });
  assert.deepEqual(tallyDirectory(shows, "listennotes"), { live: 1, submitted: 0, rejected: 1, savedByHost: 0 });
});

test("downloads: the total, by month, and the best month", () => {
  const m = tallyMonths([{ month: "2026-10", n: 40 }, { month: "2026-11", n: 300 }, { month: "2026-12", n: 120 }]);
  assert.equal(m.total, 460);
  assert.deepEqual(m.best, { month: "2026-11", downloads: 300 });
  assert.deepEqual(tallyMonths([]).best, { month: "", downloads: 0 });
});

test("the route is read-only, admin-only, and sends no addresses or names", () => {
  const src = readFileSync(new URL("../server/yearInNumbers.ts", import.meta.url), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.match(code, /app\.get\("\/api\/admin\/hosting\/year-in-numbers", requireAdmin, adminOnly/);
  assert.equal(/\b(insert|update|delete)\b\s+(into|from)?\s*\w/i.test(code.replace(/\bupdate\b\s*[:=]/gi, "")), false, "no writes");
  assert.equal(/app\.(post|put|patch|delete)\(/.test(code), false);
  // Counts only: nothing selected that names a person.
  for (const col of ["email", "guest_name", "guest_email", "name", "question", "token"]) assert.equal(new RegExp(`select[^\`]*\\b${col}\\b`, "i").test(code), false, `does not select ${col}`);
  assert.match(code, /studioHost/, "a studio-crew session is refused");
});
