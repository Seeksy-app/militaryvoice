import test from "node:test";
import assert from "node:assert/strict";
import { showsNow, clipView, isClipView, layoutForView } from "../shared/clipView.js";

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

test("three people: everyone unless two were picked, and only as far as the clip shows more than one", () => {
  assert.equal(v({ suggestion: "", who: [0, 1, 2] }), "all"); assert.equal(v({ who: [0, 2] }), "both"); assert.equal(v({ who: [0, 1, 2], editLayout: "single" }), "speaker"); assert.equal(v({ who: [0, 1, 2], accountDefault: "single" }), "speaker"); assert.equal(v({ who: null }), "both");
  for (const recLayout of [undefined, "auto", "stacked", "single"]) assert.equal(v({ recLayout, who: [0, 1, 2], editLayout: layoutForView("all", recLayout) }), "all");
});

test("only these words are a view", () => { for (const x of ["all", "both", "speaker"]) assert.ok(isClipView(x)); for (const x of ["single", "", null, 1, {}]) assert.ok(!isClipView(x)); });
test("what each shape shows: their choice first, then what was really made", () => {
  const both = ["vertical", "square"] as const, f = [[1]], w = (o: Partial<Parameters<typeof showsNow>[0]>) => showsNow({ picked: false, choice: null, two: true, made: { vertical: "both", square: "both" }, set: {}, shapes: both, ...o });
  assert.deepEqual(w({}), { view: "both", views: { vertical: "both", square: "both" } });
  assert.deepEqual(w({ set: { vertical: { speaker: f } } }), { view: null, views: { vertical: "speaker", square: "both" } });
  assert.deepEqual(w({ set: { vertical: { speaker: f } }, shapes: ["vertical"] }), { view: "speaker", views: { vertical: "speaker" } });
  assert.deepEqual(w({ picked: true, choice: "speaker" }), { view: "speaker", views: { vertical: "speaker", square: "speaker" } });
  assert.deepEqual(w({ choice: "both", made: {} }), { view: "both", views: { vertical: "both", square: "both" } });
  assert.deepEqual(w({ choice: "both", two: false, made: { vertical: "speaker", square: "speaker" } }), { view: "speaker", views: { vertical: "speaker", square: "speaker" } });
  assert.deepEqual(w({ choice: "both", two: false, made: { vertical: "speaker" }, set: { vertical: { both: f } }, shapes: ["vertical"] }).view, "both", "theirs was drawn");
  assert.deepEqual(w({ two: false, made: { vertical: "speaker", square: "speaker" } }), { view: null, views: {} });
});
