import test from "node:test";
import assert from "node:assert/strict";
import { clipView, isClipView, layoutForView } from "../shared/clipView.js";

const two = JSON.stringify({ status: "done", people: 2 });
const v = (x: Partial<Parameters<typeof clipView>[0]>) => clipView({ editLayout: "", suggestion: two, ...x });

test("no choice is offered unless we know of two people", () => {
  for (const suggestion of ["", "{", "null", '{"status":"none"}', '{"status":"running","people":2}', '{"status":"done","people":1}', undefined]) assert.equal(v({ suggestion }), null);
  assert.equal(v({ suggestion: "", accountDefault: "single" }), null, "an account default isn't about this clip");
});

test("nothing chosen: the recording's own, then the account's default, then both", () => {
  assert.equal(v({}), "both");
  assert.equal(v({ accountDefault: "auto", recLayout: "auto" }), "both");
  assert.equal(v({ accountDefault: "single" }), "speaker");
  assert.equal(v({ accountDefault: "single", recLayout: "stacked" }), "both");
  assert.equal(v({ recLayout: "single", accountDefault: "stacked" }), "speaker");
});

test("the clip's own choice wins, and stays offered where the look missed the second person", () => {
  assert.equal(v({ editLayout: "single", recLayout: "stacked" }), "speaker");
  assert.equal(v({ editLayout: "both", recLayout: "single", accountDefault: "single" }), "both");
  assert.equal(v({ editLayout: "stacked", suggestion: "" }), "both");
  assert.equal(v({ editLayout: "single", suggestion: '{"status":"none"}' }), "speaker", "or they couldn't go back");
});

test("picking a view and reading it back gives that view, on every kind of recording", () => {
  for (const recLayout of [undefined, "auto", "stacked", "side", "single", "radio", "both"])
    for (const accountDefault of ["auto", "stacked", "single"])
      for (const view of ["both", "speaker"] as const)
        assert.equal(v({ recLayout, accountDefault, editLayout: layoutForView(view, recLayout) }), view, `${recLayout} ${accountDefault} ${view}`);
  assert.equal(layoutForView("both", "radio"), "", "a Radio stack goes back to being one");
});

test("only the two words are a view", () => { for (const x of ["both", "speaker"]) assert.ok(isClipView(x)); for (const x of ["single", "", null, 1, {}]) assert.ok(!isClipView(x)); });
