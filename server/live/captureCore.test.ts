import { test } from "node:test";
import assert from "node:assert/strict";
import { capture, visible, type Recorder, type Take, type Command } from "./captureCore.js";

const scope = { production: 1, stage: 2, studio: 3, event: 4 };
const start: Command = { action: "start", sessionId: 5, version: 8, confirmed: true };
const check = (t: Take): Command => ({ action: "check", sessionId: 5, attempt: t.attempt });
const end = (t: Take): Command => ({ ...check(t), action: "end", confirmed: true });
function fixture() {
  let stored: Take | null = null;
  const calls: string[] = [];
  const info = { status: 1, start: "2026-12-01T10:00:00Z", end: "2026-12-01T10:10:00Z", roomMatches: true };
  const r: Recorder = {
    swap: async (before, after) => {
      if (stored !== before) return false;
      stored = after;
      return true;
    },
    approved: async (id, v) => (id === 5 && v === 8 ? "Opening" : null),
    start: async (path) => {
      assert.match(path, /^live-session\/1\/2\/5\/.+\.mp4$/);
      calls.push("start");
      return "file";
    },
    inspect: async () => info,
    isProgram: (id) => id === "continuous",
    stopFile: async (id) => {
      calls.push("stop:" + id);
    },
    saved: async () => true,
    captioned: async () => true,
  };
  const run = (c: Command, s = scope) => capture(s, stored, c, "tester", r);
  return { r, calls, info, run };
}
test("human confirmation, actual provider times, final file and caption evidence", async () => {
  const { run, calls, info, r } = fixture();
  await assert.rejects(run({ ...start, confirmed: false }));
  await assert.rejects(run({ ...start, version: 7 }));
  await assert.rejects(run({ ...start, sessionId: 6 }));
  assert.deepEqual(calls, []);
  const a = await run(start);
  assert.equal(a.state, "starting");
  const b = await run(check(a));
  assert.equal(b.startedAt, info.start);
  assert.equal(b.state, "recording");
  await run(check(b)); // even an old provider timestamp never ends a session
  await assert.rejects(run({ ...end(b), confirmed: false }));
  assert.deepEqual(calls, ["start"]);
  const c = await run(end(b));
  assert.equal(c.state, "finalizing");
  await assert.rejects(run(end(b)));
  info.status = 3;
  r.saved = async () => false;
  await assert.rejects(run(check(c)));
  r.saved = async () => true;
  const ready = await run(check(c));
  assert.equal(ready.endedAt, info.end);
  assert.equal(ready.state, "ready");
  assert.equal(ready.captions, true);
  assert.ok(!("fileId" in visible(ready)));
  assert.deepEqual(calls, ["start", "stop:file"]);
});
test("cross-production, stale attempt, wrong stage, program egress and room mismatch denied", async () => {
  const { run, calls, info, r } = fixture();
  const a = await run(start);
  await run(check(a));
  for (const key of Object.keys(scope)) await assert.rejects(run(end(a), { ...scope, [key]: 99 }));
  await assert.rejects(run({ ...end(a), attempt: "another" }));
  await assert.rejects(run({ ...end(a), sessionId: 99 }));
  info.roomMatches = false;
  await assert.rejects(run(end(a)));
  info.roomMatches = true;
  r.isProgram = () => true;
  await assert.rejects(run(end(a)));
  assert.deepEqual(calls, ["start"]);
});
test("double start is serialized and provider failure never marks a file ready", async () => {
  const { run, calls, info } = fixture();
  const results = await Promise.allSettled([run(start), run(start)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const success = results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<Take>;
  info.status = 4;
  assert.equal((await run(check(success.value))).state, "failed");
  assert.deepEqual(calls, ["start"]);
});
test("uncertain start blocks blind retries", async () => {
  const { r, run } = fixture();
  r.start = async () => {
    throw Error("timeout");
  };
  const t = await run(start);
  assert.equal(t.state, "uncertain");
  await assert.rejects(run({ ...start, attempt: t.attempt }));
});
