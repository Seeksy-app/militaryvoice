// The words on screen, line by line: never one short word alone under a full line (Andrew, 24 Dec 2026).
// Run: npx tsx --test script/caption-lines.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { captionLayout, groupWords, lines } from "../agent/wordCaptions.js";
import { textWidth } from "../server/textPath.js";

const L = captionLayout("vertical", 1080, 1920), split = (s: string) => lines(s.split(" "), L.size, L.boxW).map((r) => r.join(" "));
test("the last word isn't left alone", () => {
  assert.deepEqual(split("reinvention, going back to"), ["reinvention,", "going back to"]);
  assert.deepEqual(split("going back"), ["going back"], "one line stays one line");
});
test("in talk of every kind: two lines at most, inside the box, and no short word alone (made much bigger, a long word can leave one no room)", () => {
  const words = "so I think that when you are going through a transition it is a really big deal to have somebody who understands the responsibility of leadership and communication because nobody tells you a thing about it until you get there and then you find out".split(" ");
  let two = 0; const first: string[] = [];
  for (const style of [0.8, 1, 1.4]) for (const shape of ["vertical", "square", "wide"] as const) for (let from = 0; from < words.length - 8; from++) {
    const l = captionLayout(shape, shape === "wide" ? 1920 : 1080, shape === "vertical" ? 1920 : 1080, { scale: style, pos: null }), timed = words.slice(from).map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.28 }));
    const groups = groupWords(timed, l.size, l.boxW); assert.deepEqual(groups.flat(), timed, "every word, once, in order");
    for (const g of groups) {
      const t = g.map((w) => w.text), rows = lines(t, l.size, l.boxW); assert.ok(rows.length <= 2); assert.deepEqual(rows.flat(), t);
      for (const r of rows) assert.ok(r.length === 1 || textWidth(r.join(" "), l.size, "heavy") <= l.boxW, r.join(" "));
      if (rows.length === 2) { two++; if (g !== groups[groups.length - 1]) assert.ok(rows[1].length > 1 || rows[1][0].length > 3, `alone: ${rows.map((r) => r.join(" ")).join(" / ")}`); if (style <= 1 && rows[0].length === 1 && rows[0][0].length <= 3) first.push(rows.map((r) => r.join(" ")).join(" / ")); }
    }
  }
  assert.ok(two > 200, String(two)); assert.deepEqual(Array.from(new Set(first)), []);
});
