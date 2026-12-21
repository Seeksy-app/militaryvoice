// A host saving their Directory must never change the server-owned Listen Notes entry (21 Dec 2026).
// Run: npx tsx --test script/host-directories.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDirectories } from "../server/hostDirectories.js";

const NOW = "2026-12-21T23:50:00.000Z";
const REJECTED = { state: "rejected", url: "", at: "2026-12-19T08:20:10.731Z" };
const stored = JSON.stringify({ apple: { state: "live", url: "https://podcasts.apple.com/us/podcast/x/id1", at: "2026-12-01T00:00:00.000Z" }, listennotes: REJECTED });

test("a host's save leaves the stored Listen Notes entry exactly as it was, even when the body omits it", () => {
  const out = cleanDirectories({ apple: { state: "live", url: "https://podcasts.apple.com/us/podcast/x/id1" } }, stored, NOW);
  assert.deepEqual(out.listennotes, REJECTED);
  assert.equal(out.apple.state, "live");
});

test("a host cannot set, change or clear it by sending it", () => {
  const out = cleanDirectories({ listennotes: { state: "live", url: "https://www.listennotes.com/podcasts/x/" }, spotify: { state: "submitted" } }, stored, NOW);
  assert.deepEqual(out.listennotes, REJECTED, "stored value wins over the body");
  const none = cleanDirectories({ listennotes: { state: "live", url: "https://www.listennotes.com/podcasts/x/" } }, JSON.stringify({}), NOW);
  assert.equal(none.listennotes, undefined, "nothing stored: a host can't invent one");
  assert.deepEqual(cleanDirectories({ listennotes: {} }, stored, NOW).listennotes, REJECTED);
});

test("the rest is cleaned as before: https only, never our own feed, a link makes it live", () => {
  const out = cleanDirectories({
    spotify: { state: "submitted", url: "" },
    amazon: { state: "submitted", url: "https://music.amazon.com/podcasts/abc" },
    bad: { url: "http://example.com/x" },
    own: { url: "https://www.militaryvoices.io/feed/x" },
    "Bad Key": { state: "live" },
  }, stored, NOW);
  assert.equal(out.spotify.state, "submitted");
  assert.equal(out.amazon.state, "live");
  assert.equal(out.bad, undefined);
  assert.equal(out.own, undefined);
  assert.equal(out["Bad Key"], undefined);
  assert.equal(out.amazon.at, NOW);
});

test("bad stored JSON or a bad body doesn't crash", () => {
  assert.deepEqual(cleanDirectories(null, "{nope", NOW), {});
  assert.deepEqual(cleanDirectories("x", undefined, NOW), {});
});
