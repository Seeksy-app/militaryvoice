// The admin YouTube tools open sealed tokens through storage and save through storage, never raw (22 Dec 2026). Made-up values.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessTokenFor, type TokenDeps } from "../server/youtubeToken";

const NOW = Date.parse("2026-12-22T19:00:00Z");
function deps(over: Partial<TokenDeps> = {}, calls: string[] = []): TokenDeps {
  return {
    emailOf: async (id) => (id === 31 ? "row31@example.test" : null),
    // What storage hands back: opened tokens. The sealed form is what the table holds, and must never be what is sent to Google.
    getAccount: async (email) => { calls.push(`get:${email}`); return { refreshToken: "OPEN-refresh", accessToken: "OPEN-access", expiresAt: "2026-12-22T20:00:00Z", channelTitle: "Test Channel" }; },
    saveAccount: async (email, patch) => { calls.push(`save:${email}:${patch.accessToken}:${patch.refreshToken}`); },
    refresh: async (r) => { calls.push(`refresh:${r}`); return { access_token: "NEW-access", expires_in: 3600 }; },
    now: () => NOW,
    ...over,
  };
}

test("a good cached token comes from storage's opened row, with no renewal", async () => {
  const calls: string[] = [];
  const out = await accessTokenFor(31, deps({}, calls));
  assert.deepEqual(out, { token: "OPEN-access", channelTitle: "Test Channel" });
  assert.deepEqual(calls, ["get:row31@example.test"]);
});

test("renewing sends Google the OPENED refresh token and saves through storage (which seals), not raw", async () => {
  const calls: string[] = [];
  const out = await accessTokenFor(31, deps({}, calls), true);
  assert.equal(out?.token, "NEW-access");
  assert.deepEqual(calls, ["get:row31@example.test", "refresh:OPEN-refresh", "save:row31@example.test:NEW-access:OPEN-refresh"]);
});

test("an aged-out token is renewed the same way", async () => {
  const calls: string[] = [];
  await accessTokenFor(31, deps({ getAccount: async () => ({ refreshToken: "OPEN-refresh", accessToken: "OLD", expiresAt: "2026-12-22T18:00:00Z", channelTitle: "T" }) , refresh: async (r) => { calls.push(`refresh:${r}`); return { access_token: "NEW", expires_in: 60 }; } }, calls));
  assert.deepEqual(calls.filter((c) => c.startsWith("refresh")), ["refresh:OPEN-refresh"]);
});

test("no such row, or no account behind it: nothing is sent anywhere", async () => {
  assert.equal(await accessTokenFor(99, deps()), null);
  assert.equal(await accessTokenFor(31, deps({ getAccount: async () => null })), null);
});
