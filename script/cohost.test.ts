// Co-hosts in My Studio: the seat rules and the room-token check the co-host's key claim relies on.
// Run: npx tsx --test script/cohost.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { COHOST_IDLE_MS, isGuestIdentity, liveSeats, parseCohostKey, type CohostSeat } from "../shared/cohost.js";

test("only a guest can be co-host", () => {
  assert.ok(isGuestIdentity("guest-1a2b3c4d5e"));
  assert.ok(!isGuestIdentity("owner-13-a1b2c3"));
  assert.ok(!isGuestIdentity("owner-13-cam-a1b2c3"));
  assert.ok(!isGuestIdentity("view-13-abc"));
  assert.ok(!isGuestIdentity("guest-"));
});

test("the key header names its studio", () => {
  const key = `13.${"A".repeat(32)}`;
  assert.deepEqual(parseCohostKey(key), { studioId: 13, key });
  assert.deepEqual(parseCohostKey(`  ${key} `), { studioId: 13, key });
  assert.equal(parseCohostKey("13.short"), null);
  assert.equal(parseCohostKey(`x.${"A".repeat(32)}`), null);
  assert.equal(parseCohostKey(`13.${"A".repeat(32)};drop`), null);
  assert.equal(parseCohostKey(undefined), null);
});

test("a seat nobody uses for 12 hours is over", () => {
  const t0 = Date.parse("2026-12-22T20:00:00Z");
  const seat = (identity: string, usedMs: number): CohostSeat => ({ identity, name: "Pat Example", key: "k", at: new Date(t0).toISOString(), used: new Date(usedMs).toISOString() });
  const seats = [seat("guest-aaa", t0), seat("guest-bbb", t0 + 6 * 3600_000), seat("owner-13-abc", t0)];
  const now = t0 + COHOST_IDLE_MS + 60_000;
  assert.deepEqual(liveSeats(seats, now).map((s) => s.identity), ["guest-bbb"]);
  assert.deepEqual(liveSeats(seats, t0 + 1000).map((s) => s.identity), ["guest-aaa", "guest-bbb"]);
});

test("a room token proves who and where; a forged or other-key token doesn't", async () => {
  process.env.LIVEKIT_API_KEY = "APItestkey";
  process.env.LIVEKIT_API_SECRET = "test-secret-that-is-long-enough-for-hs256-0123456789";
  const { studioToken, verifyStudioToken } = await import("../server/livekit.js");
  const jwt = await studioToken({ room: "my-13", identity: "guest-1a2b3c", name: "Pat Example", canPublish: true, attributes: { role: "guest" } });
  assert.deepEqual(await verifyStudioToken(jwt), { identity: "guest-1a2b3c", room: "my-13" });
  const [h, p, sig] = jwt.split(".");
  const body = JSON.parse(Buffer.from(p, "base64url").toString());
  body.sub = "guest-other";
  const forged = [h, Buffer.from(JSON.stringify(body)).toString("base64url"), sig].join(".");
  assert.equal(await verifyStudioToken(forged), null);
  assert.equal(await verifyStudioToken("not-a-token"), null);
  assert.equal(await verifyStudioToken(""), null);
});

test("the studio routes: no key needs the owner's session, a bad key is a 401, never the owner's studio", async () => {
  const { studioControl, studioEmailOf } = await import("../server/studioCohost.js");
  let hostChecked = 0;
  const control = studioControl((_req, res) => { hostChecked++; res.status(401).json({ message: "Sign in" }); });
  const run = (headers: Record<string, string>) => new Promise<{ status: number; body: any; passed: boolean }>((resolve) => {
    const req = { get: (h: string) => headers[h.toLowerCase()], headers } as any;
    const out = { status: 200, body: null as any, passed: false };
    const res = { status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; resolve(out); } } as any;
    control(req, res, () => { out.passed = true; resolve(out); });
  });
  const none = await run({});
  assert.equal(none.status, 401);
  assert.equal(hostChecked, 1);
  const bad = await run({ "x-cohost-key": "not-a-key" });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.cohost, false);
  assert.equal(bad.passed, false);
  assert.equal(hostChecked, 1, "a co-host key never falls through to the owner check");
  assert.equal(studioEmailOf({ headers: {} } as any), "");
});
