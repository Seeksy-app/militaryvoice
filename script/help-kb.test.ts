// The KB and question log's pure parts (server/helpKb.ts), and the two questions Alex handed off on 21 Dec although
// her knowledge already answered them (PM: the guest-name fix and "where's my episode on YouTube"). The end-to-end
// checks (log rows, gaps, closing the loop, the daily numbers) run against a throwaway database, not here.
// The same two questions run against the model in script/alex-live.check.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alike, words, etStart, isHelpChatRow } from "../server/helpKb.js";
import { KNOWLEDGE, systemPromptForTest } from "../server/help.js";

test("similar wording groups, different questions don't", () => {
  const w = (s: string) => words(s);
  assert.ok(alike(w("Where is the llama setting"), w("where's the llama setting?")) >= 0.5);
  assert.ok(alike(w("How do I make clips?"), w("how do I make a clip")) >= 0.5);
  assert.ok(alike(w("How do I make clips?"), w("How do I connect Zoom?")) < 0.5);
  assert.equal(alike(w("the a of"), w("how do I")), 0);
});

test("Eastern days: midnight ET in winter and summer", () => {
  assert.equal(etStart("2026-12-21"), "2026-12-21T05:00:00.000Z");
  assert.equal(etStart("2026-07-04"), "2026-07-04T04:00:00.000Z");
});

test("only Ask Alex rows close the loop", () => {
  assert.ok(isHelpChatRow({ resendId: "help-q:12", toAddr: "Help chat", subject: "Your question: x" }));
  assert.ok(isHelpChatRow({ resendId: "", toAddr: "Help chat", subject: "Your question: Can I rename it?" }));
  assert.ok(!isHelpChatRow({ resendId: "re_123", toAddr: "hello@", subject: "Your question: x" }));
  assert.ok(!isHelpChatRow({ resendId: "", toAddr: "Help chat", subject: "Hello" }));
});

test("the guest-name fix and 'where's my episode on YouTube' are in what Alex knows, with a page to send them to", () => {
  assert.match(KNOWLEDGE, /Fix a misspelled name \(help at \/help\/podcast#fix-name; Alex can point to it, guide target "fix-name"\)/);
  assert.match(KNOWLEDGE, /YouTube is one choice per show, in Podcast > Directory > YouTube/);
  const p = systemPromptForTest();
  assert.match(p, /- fix-name: Put a guest's name right everywhere in one episode/);
  assert.match(p, /- youtube: /);
  // And the rule that a question the knowledge answers is answered, not handed off.
  assert.match(p, /Don't deflect a platform question or hand it off when the knowledge answers it/);
});
