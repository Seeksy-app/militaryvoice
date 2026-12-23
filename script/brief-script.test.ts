import test from "node:test";
import assert from "node:assert/strict";
import { briefScript } from "../client/src/lib/briefScript";
import type { BriefView } from "../shared/guestBrief";

const view = (o: Partial<BriefView>, b: Record<string, unknown> | null = {}): BriefView => ({ id: 1, status: "done", guestName: "Evan Brooks", notes: "", error: "", result: b && ({ confidence: "high", summary: "", role: "", service: "", serviceWhere: "", website: "", sources: [], podcasts: [], socials: [], linkedin: "", questions: [], ...b } as BriefView["result"]), ...o });

test("the host's own notes, as they wrote them", () => {
  assert.equal(briefScript(view({ notes: "  Ask about the boat (1998). [me] \n" }, { summary: "Looked up." })), "Ask about the boat (1998). [me]");
});
test("else the intro and the questions, without links or source numbers", () => {
  assert.equal(briefScript(view({}, { summary: "Evan Brooks runs a boat yard [1][2]. He served in the Navy (3), see https://example.com/a?b=1. He left in 2014 (after 20 years).", questions: ["What changed? [4]", "Who helped [the site](https://x.co/y) grow?"] })),
    "Evan Brooks runs a boat yard. He served in the Navy, see. He left in 2014 (after 20 years).\n\nQuestions:\n\n1. What changed?\n\n2. Who helped the site grow?");
});
test("nothing to read: empty", () => {
  assert.equal(briefScript(view({}, null)), "");
  assert.equal(briefScript(view({}, {})), "");
  assert.equal(briefScript(view({ status: "running" }, { summary: "Soon" })), "");
  assert.equal(briefScript(undefined), "");
});
