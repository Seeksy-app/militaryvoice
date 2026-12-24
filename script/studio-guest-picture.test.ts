// Whose picture a studio wears on the Studios page: the guest who's coming, and never a guess.
import { test } from "node:test";
import assert from "node:assert/strict";
for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL", "POSTGRES_URL_NON_POOLING"]) process.env[k] = "postgres://nobody@127.0.0.1:1/none";
const { invitesFor } = await import("../server/studioGuestPicture.js");
const NOW = Date.parse("2026-12-24T18:00:00Z"), h = (n: number) => new Date(NOW + n * 3600_000).toISOString();
const inv = (id: number, setup: string, when: string, photo = true) => ({ id, setup, when, photo });

test("the soonest guest who's coming, sent from that studio", () => {
  const m = invitesFor([{ id: "a" }, { id: "b" }], [inv(1, "a", h(50)), inv(2, "a", h(3)), inv(3, "a", h(-30)), inv(4, "gone", h(1))], NOW);
  assert.equal(m.get("a")?.next?.id, 2); assert.equal(m.get("a")?.last?.id, 3); assert.equal(m.has("b"), false);
  assert.equal(invitesFor([{ id: "a" }], [inv(5, "a", h(-0.5))], NOW).get("a")?.next?.id, 5, "on now is still next");
  assert.equal(invitesFor([{ id: "a" }], [inv(6, "a", ""), inv(7, "a", h(9))], NOW).get("a")?.next?.id, 7, "one with a time comes first");
});
test("no studio on the invitation: the studio at that time, and neither when two are", () => {
  assert.equal(invitesFor([{ id: "a", scheduledAt: h(5) }, { id: "b", scheduledAt: h(9) }], [inv(1, "", h(5.5))], NOW).get("a")?.next?.id, 1);
  assert.equal(invitesFor([{ id: "a", scheduledAt: h(5) }, { id: "b", scheduledAt: h(5) }], [inv(1, "", h(5))], NOW).size, 0);
  assert.equal(invitesFor([{ id: "a" }], [inv(1, "", h(5)), inv(2, "", "")], NOW).size, 0);
});
