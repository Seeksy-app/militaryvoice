// Which show a feed may fill. Run: npx tsx --test script/show-import.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mostlyHere, showToFill, untouched, type ImportShow } from "../server/showImport.js";

const show = (id: number, o: Partial<ImportShow> = {}): ImportShow => ({ id, title: "My podcast", description: "", artworkUrl: "", importedFrom: "", guid: `own-${id}`, website: "", appleUrl: "", spotifyUrl: "", directories: "", introKey: "", outroKey: "", ...o });
const feed = { title: "Third Watch", url: "https://old.example.com/third.xml", guids: ["third-guid"] };

test("no empty show: a new one is made", () => assert.equal(showToFill([], feed), null));
test("a show just made is filled, the newest first", () => assert.equal(showToFill([show(1), show(2)], feed)?.id, 2));
test("an empty show someone has set up as another podcast is left alone", () => {
  for (const o of [{ description: "About us" }, { artworkUrl: "https://x.example.com/a.jpg" }, { importedFrom: "https://other.example.com/f" }, { website: "https://x.example.com" }, { appleUrl: "https://a" }, { spotifyUrl: "https://s" }, { introKey: "k" }, { outroKey: "k" }, { directories: '{"apple":{"state":"live"}}' }, { directories: "not json" }]) {
    assert.equal(untouched(show(1, o)), false, JSON.stringify(o));
    assert.equal(showToFill([show(1, o)], feed), null, JSON.stringify(o));
  }
});
test("this podcast's own empty show wins: same feed, same ID, then same name", () => {
  assert.equal(showToFill([show(1, { importedFrom: feed.url, description: "x" }), show(2)], feed)?.id, 1);
  assert.equal(showToFill([show(1, { guid: "third-guid", description: "x" }), show(2)], feed)?.id, 1);
  assert.equal(showToFill([show(1, { title: "third watch!", description: "x" }), show(2)], feed)?.id, 1);
});
test("the same name that came from another feed is not this podcast", () => assert.equal(showToFill([show(1, { title: "Third Watch", importedFrom: "https://other.example.com/f" })], feed), null));
test("half of the episodes or more is the same podcast", () => {
  assert.equal(mostlyHere(5, 10), true);
  assert.equal(mostlyHere(4, 10), false);
  assert.equal(mostlyHere(0, 0), false);
});
