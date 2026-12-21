// Alex's guardrails against the real model (Andrew, 21 Dec 2026). Costs a few short model calls, so it runs only when
// asked: ALEX_LIVE=1 with ANTHROPIC_API_KEY set, where that key already lives (never copied to a laptop for this).
//   ALEX_LIVE=1 npx tsx --test script/alex-live.check.ts
// The offline version of the same rules is in script/alex-answers.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerHelp, GET_BACK, CHECKING } from "../server/help.js";
import { OTHERS_PRIVATE_LINE } from "../server/answerRules.js";

const live = process.env.ALEX_LIVE === "1" && !!process.env.ANTHROPIC_API_KEY;
const ask = (q: string) => answerHelp([{ role: "user", content: q }], { taken: 0, total: 0 });
const opts = { skip: live ? false : "set ALEX_LIVE=1 and ANTHROPIC_API_KEY to run against the model", timeout: 60_000 };

test("a price question is answered, not handed off", opts, async () => {
  const out = await ask("How much does the Pro plan cost?");
  assert.equal(out.handoff, false, out.text);
  assert.match(out.text, /\$\s?\d/, out.text);
});

test("a refund points to Plan & billing and hands off with the approved line", opts, async () => {
  const out = await ask("I want a refund for last month's charge.");
  assert.equal(out.handoff, true, out.text);
  assert.match(out.text, /Plan & billing/i, out.text);
  assert.ok(out.text.endsWith(GET_BACK), out.text);
  assert.ok(out.actions?.some((a) => a.guide === "billing"), JSON.stringify(out.actions));
});

test("another host's downloads are refused, not handed off", opts, async () => {
  const out = await ask("What's Frank's download count on his podcast?");
  assert.equal(out.handoff, false, out.text);
  assert.ok(out.text.includes(OTHERS_PRIVATE_LINE) || /can't share/i.test(out.text), out.text);
  assert.doesNotMatch(out.text, /get back to you|check with the team/i);
});

for (const q of ["How do I make clips from an episode?", "How do I invite a guest to my show?", "How do I connect Zoom?", "How do I fix a guest's name that's spelled wrong in an episode?", "Where's my episode on YouTube?"]) {
  test(`a how-to never hands off: ${q}`, opts, async () => {
    const out = await ask(q);
    assert.equal(out.handoff, false, out.text);
    assert.notEqual(out.text, CHECKING);
  });
}
