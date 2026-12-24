import { test } from "node:test";
import assert from "node:assert/strict";
import { copyOf, episodeTitleFrom, withoutCopyEnding } from "../shared/episodeTitle.js";

const rows = [
  { id: 12, title: "Coming home", egressId: "EG_abc" },
  { id: 13, title: "Coming home (clean)", egressId: "CLEAN_12" },
  { id: 14, title: "Coming home (edited)", egressId: "CLEAN_EDIT_12_1798118900000" },
  { id: 15, title: "Coming home (clean) (edited)", egressId: "CLEAN_EDIT_13_1798118900000" },
  { id: 20, title: "Our talk (clean)", egressId: "UPLOAD_1" },
  { id: 21, title: "Our talk (clean) (edited)", egressId: "CLEAN_EDIT_20_1798118900000" },
];
const find = async (id: number) => rows.find((r) => r.id === id);
const of = (id: number) => episodeTitleFrom(rows.find((r) => r.id === id)!, find);

test("our own copies lose our ending", async () => {
  assert.equal(await of(13), "Coming home");
  assert.equal(await of(14), "Coming home");
  assert.equal(await of(15), "Coming home", "an edit of the clean copy loses both");
});

test("a name somebody typed stays", async () => {
  assert.equal(await of(12), "Coming home");
  assert.equal(await of(20), "Our talk (clean)", "their own upload, their own words");
  assert.equal(await of(21), "Our talk (clean)", "an edit of it loses only our ending");
  assert.equal(withoutCopyEnding("Coming home", "CLEAN_EDIT_12_1"), "Coming home", "a copy they renamed");
  assert.equal(withoutCopyEnding("The (edited) letters", "CLEAN_EDIT_12_1"), "The (edited) letters", "not at the end");
  assert.equal(withoutCopyEnding("Coming home (clean)", "CLEAN_EDIT_12_1"), "Coming home (clean)", "not this copy's ending");
});

test("nothing is ever left with no title, and a lost source is no trouble", async () => {
  assert.equal(withoutCopyEnding(" (edited)", "CLEAN_EDIT_12_1"), " (edited)");
  assert.equal(await episodeTitleFrom({ title: "Coming home (edited)", egressId: "CLEAN_EDIT_99_1" }, async () => { throw new Error("gone"); }), "Coming home");
  for (const id of ["", "EG_1", "UPLOAD_12", "ZOOM_12", "CLEAN_", "XCLEAN_12"]) assert.equal(copyOf(id), null, id);
});
