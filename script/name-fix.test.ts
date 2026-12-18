// Fix a name (18 Dec 2026): a misspelled guest name is swapped as a whole word, any capitals, and the clip worker
// does the same to the words it burns in. Run: npx tsx --test script/name-fix.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { swapName, cleanFix } from "../server/nameFix.js";
import { fixNameIn } from "../agent/clipper.js";

const fix = { to: "LaFern", from: ["Laverne", "LaVerne", "LaFerne"] };

test("swaps each wrong spelling, as a whole word", () => {
  assert.deepEqual(swapName("Well, LaVerne, you hit it", fix), { text: "Well, LaFern, you hit it", n: 1 });
  assert.deepEqual(swapName("with LaFerne Cusack", fix), { text: "with LaFern Cusack", n: 1 });
  assert.equal(swapName("Laverne's turn", fix).text, "LaFern's turn");
  assert.equal(swapName("Lavernes no", fix).n, 0);
});
test("keeps ALL CAPS, and leaves the right spelling alone", () => {
  assert.equal(swapName("LAVERNE said", fix).text, "LAFERN said");
  assert.deepEqual(swapName("LaFern stays", fix), { text: "LaFern stays", n: 0 });
});
test("a saved fix with no spellings, or no name, is no fix", () => {
  assert.equal(cleanFix({ to: "LaFern", from: ["LaFern"] }), null);
  assert.equal(cleanFix({ to: "", from: ["x"] }), null);
  assert.deepEqual(cleanFix({ to: " LaFern ", from: ["Laverne", 3] }), { to: "LaFern", from: ["Laverne"] });
});
test("the clip worker swaps the burned-in words and keeps their times", () => {
  const out = fixNameIn([{ text: "LaVerne,", start: 0, end: 1 }, { text: "hit", start: 1, end: 2 }], fix);
  assert.deepEqual(out, [{ text: "LaFern,", start: 0, end: 1 }, { text: "hit", start: 1, end: 2 }]);
  assert.deepEqual(fixNameIn([{ text: "LaVerne", start: 0, end: 1 }], null), [{ text: "LaVerne", start: 0, end: 1 }]);
});
