// "Your work is kept as you go": the newest draft opens, one per version. Run: npx tsx --test script/edit-drafts-kept.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepDraft, lastEdited, newestDraft } from "../client/src/lib/editDrafts.js";

const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const d = (source: "clean" | "original", trimStart: number) => ({ source, trimStart, trimEnd: 0, cuts: [], music: [] });
const at = (min: number) => new Date(Date.UTC(2026, 11, 23, 12, min)).toISOString();
const server = (source: "clean" | "original", trimStart: number, min: number) => JSON.stringify({ ...d(source, trimStart), at: at(min) });

test("reopened in the same visit, the page's older copy of the recording doesn't win", () => {
  const s = store();
  keepDraft(7, d("clean", 90), at(5), s);
  assert.equal(newestDraft<{ trimStart: number }>(7, "clean", server("clean", 10, 1), s)?.trimStart, 90);
});
test("edited later on another device, that one wins", () => {
  const s = store();
  keepDraft(7, d("clean", 90), at(5), s);
  assert.equal(newestDraft<{ trimStart: number }>(7, "clean", server("clean", 33, 9), s)?.trimStart, 33);
});
test("Clean and Original each keep their own", () => {
  const s = store();
  keepDraft(7, d("clean", 90), at(5), s); keepDraft(7, d("original", 20), at(6), s);
  assert.equal(newestDraft<{ trimStart: number }>(7, "clean", server("original", 20, 6), s)?.trimStart, 90);
  assert.equal(newestDraft<{ trimStart: number }>(7, "original", server("original", 20, 6), s)?.trimStart, 20);
  assert.equal(newestDraft(8, "clean", "", s), null);
});
test("it opens on the version they were cutting, and an empty draft doesn't count", () => {
  const s = store();
  assert.equal(lastEdited(7, "", s), "clean");
  assert.equal(lastEdited(7, server("original", 0, 6), s), "clean");
  keepDraft(7, d("original", 20), at(6), s);
  assert.equal(lastEdited(7, "", s), "original");
  keepDraft(7, d("clean", 90), at(8), s);
  assert.equal(lastEdited(7, "", s), "clean");
});
test("a broken or full store never throws", () => {
  const bad = { getItem: () => "{nope", setItem: () => { throw new Error("full"); } };
  keepDraft(7, d("clean", 1), at(1), bad);
  assert.equal(newestDraft(7, "clean", "also {broken", bad), null);
});
