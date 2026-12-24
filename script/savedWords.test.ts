// A clip that's made again has the same caption words (agent/savedWords.ts, agent/clipper.ts sameWords). Run: npx tsx --test script/savedWords.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameWords } from "../agent/clipper.js";
import { joinWords, savedOf, toSave, wordsIn, type Saved } from "../agent/savedWords.js";

/** One word a second, from `from`, each 0.8 s long. */
const say = (s: string, from = 0) => s.split(" ").map((text, i) => ({ text, start: from + i, end: from + i + 0.8 })), read = (w: { text: string }[]) => w.map((x) => x.text).join(" ");
const HAD = toSave(say("we met at the gate and sat down"), 100, 108)!;

test("kept in the recording's own seconds, and back again the same", () => {
  assert.deepEqual([HAD.from, HAD.to, HAD.words[1]], [100, 108, ["met", 101, 101.8]]); assert.equal(read(wordsIn(HAD, 100, 108)!), "we met at the gate and sat down"); assert.deepEqual(savedOf(JSON.parse(JSON.stringify(HAD))), HAD);
  const w = wordsIn(HAD, 100, 108)!; w.forEach((x, i) => assert.ok(Math.abs(x.start - i) < 0.002 && Math.abs(x.end - i - 0.8) < 0.002));
});
test("trimmed shorter: the same words, moved along; longer, or nothing in it: we have to listen", () => {
  const w = wordsIn(HAD, 102, 105)!; assert.equal(read(w), "at the gate"); assert.ok(Math.abs(w[0].start) < 0.002); assert.equal(wordsIn(HAD, 99, 108), null); assert.equal(wordsIn(HAD, 100, 109), null); assert.equal(wordsIn(HAD, 101.85, 101.95), null); assert.equal(wordsIn(null, 100, 108), null);
  const through = wordsIn(HAD, 102.4, 104.4)!; assert.deepEqual([through[0].text, through[0].start], ["at", 0]); assert.ok(through[2].end <= 2.0001);
});
test("made longer: what it had stays word for word, only the new seconds are new, and no word comes twice", () => {
  const now = (s: string) => say(s, 0.1), both = joinWords(HAD, now("then later we met ate the gait and sad down with them"), 98, 110);
  assert.equal(read(both), "then later we met at the gate and sat down with them"); for (let i = 1; i < both.length; i++) assert.ok(both[i].start >= both[i - 1].end - 1e-9, `${both[i - 1].text} runs into ${both[i].text}`);
  assert.equal(read(joinWords(HAD, now("the gait and sad down with them"), 103, 110)), "the gate and sat down with them"); assert.equal(read(joinWords(HAD, now("then later we met ate"), 98, 103)), "then later we met at");
  assert.equal(read(joinWords(HAD, say("somewhere else"), 300, 302)), "somewhere else"); assert.equal(read(joinWords(null, say("first time"), 0, 2)), "first time"); assert.deepEqual(joinWords(HAD, [], 98, 110), []);
});
test("whatever was sent: only words are kept", () => {
  for (const bad of [null, 1, {}, { from: 1, to: 1, words: [["a", 1, 1]] }, { from: 0, to: 9, words: [] }, { from: 0, to: 9, words: ["a"] }, { from: 0, to: 9, words: [["", 1, 2]] }, { from: 0, to: 9, words: [["a", 2, 1]] }, { from: 0, to: 9, words: [["a", 1, NaN]] }, { from: 0, to: 9, words: [["x".repeat(81), 1, 2]] }, { from: 0, to: 9, words: Array(4001).fill(["a", 1, 2]) }]) assert.equal(savedOf(bad), null, JSON.stringify(bad)?.slice(0, 80));
});
test("the clip maker: asks for them, listens only when it must, and never lets a problem in the way", async () => {
  const real = globalThis.fetch; let body: unknown = {}, ok = true, listened = 0; const hear = (s: string) => async () => { listened++; return say(s); };
  globalThis.fetch = (async () => ({ ok, status: ok ? 200 : 502, json: async () => body, text: async () => "" })) as never;
  try {
    body = { said: "", names: [], words: HAD }; const same = await sameWords(7, 100, 108, hear("something else")); assert.deepEqual([read(same.words), same.keep, listened], ["we met at the gate and sat down", null, 0]);
    const longer = await sameWords(7, 100, 110, hear("we met ate the gait and sad down with them")); assert.equal(read(longer.words), "we met at the gate and sat down with them"); assert.deepEqual([longer.keep!.from, longer.keep!.to, longer.keep!.words.length, listened], [100, 110, 10, 1]);
    for (const b of [{}, { words: "x" }, { words: { ...HAD, words: [] } }] as unknown[]) { body = b; const first = await sameWords(7, 100, 102, hear("hello there")); assert.equal(read(first.words), "hello there"); assert.deepEqual((first.keep as Saved).words[0], ["hello", 100, 100.8]); }
    ok = false; const blind = await sameWords(7, 100, 102, hear("hello there")); assert.deepEqual([read(blind.words), blind.keep], ["hello there", null], "can't ask: this listen never replaces what may be there");
  } finally { globalThis.fetch = real; }
});
