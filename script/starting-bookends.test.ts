// An episode made from a finished file that already has its intro and outro starts with the show's own ones off, so nobody
// hears two (Riccoh's #33 and #34, 23 Dec 2026).
// Run: DATABASE_URL=postgres://x:x@127.0.0.1:1/x npx tsx script/starting-bookends.test.ts (no database is used)
import assert from "node:assert/strict";
import { startingBookends } from "../server/hosting.ts";

type Family = Parameters<typeof startingBookends>[0];
const rec = (id: number, edit?: unknown) => ({ id, episodeEdit: edit === undefined ? "" : typeof edit === "string" ? edit : JSON.stringify(edit) }) as unknown as Family[number];
// 576 the recording, 577 its clean copy, 581 the finished copy.
const family = (edit?: unknown): Family => [rec(576, edit), rec(577), rec(581)];

const voiced = { status: "done", resultId: 581, voiced: { intro: true, outro: true } };
assert.equal(startingBookends(family(voiced), 581), "off", "the finished copy with a voiced intro and outro");
assert.equal(startingBookends(family(voiced), 576), "", "the recording itself has none");
assert.equal(startingBookends(family(voiced), 577), "", "nor has its clean copy");
assert.equal(startingBookends(family({ status: "done", resultId: 581, introKey: "show-assets/card.png", outroKey: "show-assets/card.png" }), 581), "off", "a guest card or their own intro file counts too");
assert.equal(startingBookends(family({ status: "done", resultId: 581, cuts: [{ start: 1, end: 2 }] }), 581), "", "an edit with only cuts keeps the show's own");
assert.equal(startingBookends(family({ ...voiced, status: "running" }), 581), "", "an edit still being made doesn't count");
assert.equal(startingBookends(family("not json"), 581), "");
assert.equal(startingBookends([], 581), "");
console.log("starting-bookends: ok");
