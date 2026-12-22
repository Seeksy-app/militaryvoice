// A show's spelling list (22 Dec 2026): words kept clean and without chains, added and taken off, swapped in transcript
// lines, and the clip worker doing the same to the lines and words it uses. Run: npx tsx --test script/spellings.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addSpelling, cleanList, cleanWord, fixesOf, keytermsOf, removeSpelling, swapAll, SPELLINGS_MAX } from "../shared/spellings.js";
import { fixLines } from "../server/spellings.js";
import { fixAllIn, fixLinesIn } from "../agent/clipper.js";

test("a word can be a name, a rank, a unit or an acronym, and nothing else", () => {
  assert.equal(cleanWord("  Okonkwo "), "Okonkwo");
  assert.equal(cleanWord("2nd  Battalion"), "2nd Battalion");
  assert.equal(cleanWord("Gunnery Sgt."), "Gunnery Sgt.");
  assert.equal(cleanWord("USMC"), "USMC");
  assert.equal(cleanWord("<b>x</b>"), "");
  assert.equal(cleanWord("-lead"), "");
  assert.equal(cleanWord(""), "");
});

test("adding: a new word, more spellings for one there, and no repeats", () => {
  let r = addSpelling([], "Okonkwo", ["Okonko", "okonko", "Okonkwo"]);
  assert.deepEqual(r.list, [{ to: "Okonkwo", from: ["Okonko"] }]);
  assert.equal(r.created, true);
  assert.deepEqual(r.added, ["Okonko"]);
  r = addSpelling(r.list, "okonkwo", ["Okonqua", "Okonko"]);
  assert.deepEqual(r.list, [{ to: "Okonkwo", from: ["Okonko", "Okonqua"] }]);
  assert.equal(r.created, false);
  assert.deepEqual(r.added, ["Okonqua"]);
  assert.equal(addSpelling(r.list, "", ["x"]).list, r.list);
});

test("a spelling that's right for one word is never wrong for another", () => {
  const r = addSpelling([{ to: "Reyes", from: ["Raies", "Rayes"] }], "Rayes", ["Raize"]);
  assert.deepEqual(r.list, [{ to: "Reyes", from: ["Raies"] }, { to: "Rayes", from: ["Raize"] }]);
  assert.deepEqual(cleanList([{ to: "A1", from: ["B2"] }, { to: "B2", from: ["C3"] }]), [{ to: "A1", from: [] }, { to: "B2", from: ["C3"] }]);
});

test("the list is capped", () => {
  const full = Array.from({ length: SPELLINGS_MAX }, (_, i) => ({ to: `Word${i}`, from: [] as string[] }));
  assert.equal(addSpelling(full, "Another", ["Anuther"]).full, true);
  assert.equal(addSpelling(full, "Word3", ["Werd3"]).full, false);
});

test("taking off a word, or only some of its spellings", () => {
  const list = [{ to: "Okonkwo", from: ["Okonko", "Okonqua"] }, { to: "USMC", from: ["U.S.M.C"] }];
  assert.deepEqual(removeSpelling(list, "okonkwo"), [{ to: "USMC", from: ["U.S.M.C"] }]);
  assert.deepEqual(removeSpelling(list, "Okonkwo", ["okonqua"]), [{ to: "Okonkwo", from: ["Okonko"] }, { to: "USMC", from: ["U.S.M.C"] }]);
});

test("corrections and words to expect", () => {
  const list = [{ to: "Okonkwo", from: ["Okonko"] }, { to: "Camp Lejeune", from: [] }];
  assert.deepEqual(fixesOf(list), [{ to: "Okonkwo", from: ["Okonko"] }]);
  assert.deepEqual(keytermsOf(list), ["Okonkwo", "Camp Lejeune"]);
});

test("every correction in turn, whole words and phrases, ALL CAPS kept", () => {
  const fixes = [{ to: "Okonkwo", from: ["Okonko"] }, { to: "2nd Battalion", from: ["second battalion"] }];
  assert.deepEqual(swapAll("Okonko of the Second Battalion, OKONKO!", fixes), { text: "Okonkwo of the 2nd Battalion, OKONKWO!", n: 3 });
  assert.deepEqual(swapAll("Okonkos", fixes), { text: "Okonkos", n: 0 });
});

test("transcript lines on the server: only the changed ones are new", () => {
  const lines: [number, number, string, string][] = [[0, 2, "Host", "Welcome Okonko"], [2, 4, "Guest", "Thanks"]];
  const out = fixLines(lines, [{ to: "Okonkwo", from: ["Okonko"] }]);
  assert.equal(out.n, 1);
  assert.deepEqual(out.lines[0], [0, 2, "Host", "Welcome Okonkwo"]);
  assert.equal(out.lines[1], lines[1]);
  assert.equal(fixLines(lines, []).lines, lines);
});

test("the clip worker: lines (phrases too) and the words it burns in", () => {
  const fixes = [{ to: "Okonkwo", from: ["Okonko"] }, { to: "2nd Battalion", from: ["second battalion"] }];
  const lines = fixLinesIn([{ startSec: 0, endSec: 2, speaker: "A", text: "okonko, second battalion" }], fixes);
  assert.equal(lines[0].text, "Okonkwo, 2nd Battalion");
  const words = fixAllIn([{ text: "OKONKO.", start: 0, end: 1 }, { text: "hi", start: 1, end: 2 }], fixes);
  assert.deepEqual(words, [{ text: "OKONKWO.", start: 0, end: 1 }, { text: "hi", start: 1, end: 2 }]);
  assert.deepEqual(fixAllIn([{ text: "x", start: 0, end: 1 }], undefined), [{ text: "x", start: 0, end: 1 }]);
});
