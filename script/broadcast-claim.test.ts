// A broadcast goes to each person once (PM, 22 Dec 2026): the send loop (server/broadcastDeliver.ts) skips anyone
// already reached, sends a doubled address once, records only what went, and keeps going past one failure. The claim
// itself (two presses, two runs, a stopped run carried on after the lease, an edit mid-send) runs end to end against
// a throwaway database, not here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deliverClaimed } from "../server/broadcastDeliver.js";
import { BROADCAST_SEND_LEASE_MS } from "../server/storage.js";

function run(already: string[], outcomes: Record<string, "ok" | "fail" | "throw"> = {}) {
  const sendsTo: string[] = [], recorded: string[] = [];
  let marked = 0;
  const steps = {
    sentTo: async () => new Set(already),
    emailFor: async (r: { email: string }) => ({ to: r.email }),
    send: async (e: { to: string }) => {
      sendsTo.push(e.to);
      const o = outcomes[e.to] ?? "ok";
      if (o === "throw") throw new Error("down");
      return o === "ok" ? `id-${e.to}` : null;
    },
    record: async (to: string) => { recorded.push(to); },
    markSent: async () => { marked++; return already.length + recorded.length; },
  };
  return { steps, sendsTo, recorded, marked: () => marked };
}

const list = ["a@x.com", "b@x.com", "c@x.com", "d@x.com"].map((email) => ({ email }));

test("a fresh send reaches everyone once and is marked sent", async () => {
  const t = run([]);
  const out = await deliverClaimed(list, t.steps);
  assert.deepEqual(t.sendsTo, ["a@x.com", "b@x.com", "c@x.com", "d@x.com"]);
  assert.deepEqual(out, { sent: 4, failed: 0, skipped: 0, total: 4, reached: 4 });
  assert.equal(t.marked(), 1);
});

test("carrying on after a stop skips everyone already reached, whatever the case", async () => {
  const t = run(["a@x.com", "b@x.com"]);
  const out = await deliverClaimed([{ email: "A@X.com " }, ...list.slice(1)], t.steps);
  assert.deepEqual(t.sendsTo, ["c@x.com", "d@x.com"]);
  assert.deepEqual(out, { sent: 2, failed: 0, skipped: 2, total: 4, reached: 4 });
});

test("the same address twice in one list gets one email", async () => {
  const t = run([]);
  const out = await deliverClaimed([{ email: "a@x.com" }, { email: "A@x.com" }, { email: "b@x.com" }], t.steps);
  assert.deepEqual(t.sendsTo, ["a@x.com", "b@x.com"]);
  assert.equal(out.skipped, 1);
});

test("one failure doesn't stop the rest, and only what went is recorded", async () => {
  const t = run([], { "b@x.com": "fail", "c@x.com": "throw" });
  const errors: unknown[] = [];
  const out = await deliverClaimed(list, { ...t.steps, onError: (e) => errors.push(e) });
  assert.deepEqual(t.recorded, ["a@x.com", "d@x.com"]);
  assert.deepEqual(out, { sent: 2, failed: 2, skipped: 0, total: 4, reached: 2 });
  assert.equal(errors.length, 1);
});

test("the lease outlasts a function's 300 s limit", () => {
  assert.ok(BROADCAST_SEND_LEASE_MS > 300_000);
});
