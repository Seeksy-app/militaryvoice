// Which studios are our own tests, for the "recording is ready" email (PM, 23 Dec 2026). By id, never by a word in the name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { studioIds } from "../server/libraryMail.js";

test("nothing set: our test studio only", () => { for (const v of [null, undefined]) assert.deepEqual(studioIds(v), [13]); });
test("a list of ids; anything else in it is left out; empty means none", () => {
  assert.deepEqual(studioIds("13, 21"), [13, 21]);
  assert.deepEqual(studioIds("13,abc,-2,,1.5"), [13]);
  assert.deepEqual(studioIds(""), []);
});
