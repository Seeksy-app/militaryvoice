// Admin → Finances: a bill line counts only in the months it ran (PM for Finance, 23 Dec 2026: Render ended after
// November but still counted in December).
// Run: npx tsx --test script/financeBillMonths.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { billCountsIn, billMonthOf } from "../shared/finance.js";

const MONTHS = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const counted = (b: { startMonth?: unknown; endMonth?: unknown }) => MONTHS.filter((m) => billCountsIn(b, m));

test("a line ending 2026-11 counts in Aug–Nov and not in Dec", () => {
  assert.deepEqual(counted({ endMonth: "2026-11" }), ["2026-08", "2026-09", "2026-10", "2026-11"]);
});

test("no months set: every month, as before", () => {
  assert.deepEqual(counted({}), MONTHS);
  assert.deepEqual(counted({ startMonth: "", endMonth: "" }), MONTHS);
});

test("a start month, and both together", () => {
  assert.deepEqual(counted({ startMonth: "2026-10" }), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(counted({ startMonth: "2026-09", endMonth: "2026-10" }), ["2026-09", "2026-10"]);
  assert.deepEqual(counted({ startMonth: "2026-11", endMonth: "2026-11" }), ["2026-11"]);
});

test("only YYYY-MM counts as a month", () => {
  assert.equal(billMonthOf(" 2026-11 "), "2026-11");
  for (const bad of ["2026-13", "2026-1", "Nov 2026", "2026-11-30", 202611, null]) assert.equal(billMonthOf(bad), undefined, String(bad));
});
