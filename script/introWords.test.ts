// "Write my introduction": nothing made up gets through, and what's true does. Invented guests only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { enough, introAsk, INTRO_SYSTEM, madeUp, tidy, wordCount, type GuestFacts } from "../server/introWords.js";

const f: GuestFacts = { name: "Sam Ortega-Hill", show: "The Morning Muster", title: "Founder, Harbor Benefits", bio: "Served in the Marine Corps from 2006 to 2014. Now I help veterans file claims in San Diego.", topics: "Filing a first claim", answers: [{ q: "What should people know?", a: "We've helped 1,200 families." }], avoid: "my divorce", brief: "Podcasts they've been on: Second Watch (Coming home)" };

test("an introduction from the facts is fine, however its sentences start", () => {
  assert.deepEqual(madeUp("Today's guest spent eight years in the Marine Corps, from 2006 to 2014. Since then, Sam has helped 1200 families.\n\nThey're the founder of Harbor Benefits in San Diego. You may have heard them on Second Watch. Please welcome Sam Ortega-Hill to The Morning Muster. I'm glad they're here.", f), []);
  assert.deepEqual(madeUp("Here's Sam's story. It starts with an American veteran.", f), []);
  assert.deepEqual(madeUp("He asked one question: \"What now?\" That became Harbor's mission.", f), []);
});
test("a number, a place or an award nobody told us is caught", () => {
  assert.deepEqual(madeUp("Sam served from 2006 to 2015.", f), ["2015"]);
  assert.deepEqual(madeUp("Sam helped 200 families.", f), ["200"], "part of 1,200 isn't 200");
  assert.deepEqual(madeUp("They earned a Bronze Star in Fallujah.", f), ["Bronze", "Star", "Fallujah"]);
  assert.deepEqual(madeUp("Sam works in San Francisco.", f), ["Francisco"]);
});
test("what Claude is asked: the facts, what to leave out, and what went wrong last time", () => {
  const ask = introAsk(f, ["Fallujah"]);
  for (const x of ["Show: The Morning Muster", "Guest: Sam Ortega-Hill", "NOT to talk about: my divorce", "What should people know?\nWe've helped 1,200 families.", "aren't in the facts: Fallujah"]) assert.ok(ask.includes(x), x);
  assert.match(introAsk({ ...f, show: "" }), /don't make one up/); assert.doesNotMatch(introAsk({ ...f, avoid: "" }), /NOT to talk/);
  assert.match(INTRO_SYSTEM, /eighth grader/); assert.match(INTRO_SYSTEM, /never "from the Army"/);
});
test("a name alone isn't enough to write from, and marks a voice can't read go", () => {
  const none = { ...f, title: "", bio: "", topics: "", answers: [], brief: "" };
  assert.equal(enough(none), false); assert.equal(enough({ ...none, bio: "Ran a food truck for ten years, then started a school." }), true); assert.equal(enough(f), true);
  assert.equal(tidy("**Welcome**  <b>Sam</b>\n\n\n\n# Now"), "Welcome Sam\n\nNow"); assert.equal(wordCount(" two  words "), 2);
});
