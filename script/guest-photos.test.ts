// Whose picture is it, for Guest calendar's circles (24 Dec 2026). server/guestPhotoMatch.ts. Made-up people only.
// Run: npx tsx --test script/guest-photos.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { choosePhotos, wholeName, type Row, type Source } from "../server/guestPhotoMatch.js";

const day = (n: number) => new Date(Date.UTC(2026, 11, n, 15)).toISOString();
const ep = (o: Partial<Source> = {}): Source => ({ rec: null, title: "", said: [], tags: [], at: day(1), art: "", ...o });
const row = (name = "Sample One", at = day(1), key = "booking-1"): Row => ({ key, name, at });
const pick = (rows: Row[], all: Source[], photos: [number, string][] = [], covers: string[] = []) => Object.fromEntries(choosePhotos(rows, all, new Map(photos), covers));

test("the name on its own", () => {
  assert.deepEqual(["Sample One", " sample  ONE ", "Sample One - A Book Title", "Sample One \u2013 Author", "Sample One, Author", "Dr. Sample One", "Lt. Col. (Ret.) Sample One", "S\u00e1mple One", "Sample O'One", "Sample-Two One"].map(wholeName),
    ["sample one", "sample one", "sample one", "sample one", "sample one", "sample one", "sample one", "sample one", "sample oone", "sample two one"]);
  // Not a whole name: nobody.
  assert.deepEqual(["Sample", "", "Sample, Author", "Dr. Sample", "Sample - One"].map(wholeName), ["", "", "", "", ""]);
});

test("the whole name in the title, as whole words", () => {
  assert.deepEqual(pick([row("Sample One - A Book Title")], [ep({ title: "Leading well, with Sample One: part of the job", art: "a.jpg" })]), { "booking-1": "a.jpg" });
  for (const title of ["With Sample Two", "Sample and One", "Sample Oneal on writing", "The Sample", ""]) assert.deepEqual(pick([row()], [ep({ title, art: "a.jpg" })]), {}, title);
});

test("a first name never counts: another person has it too", () => {
  assert.deepEqual(pick([row("Sample")], [ep({ title: "Sample Two on writing", art: "a.jpg" })]), {});
  assert.deepEqual(pick([row("Sample One")], [ep({ title: "Sample Two on writing", said: ["Sample"], art: "a.jpg" })]), {});
});

test("the name the podcaster gave the guest", () => {
  assert.deepEqual(pick([row()], [ep({ title: "Episode 12", said: ["sample one"], art: "a.jpg" })]), { "booking-1": "a.jpg" });
  // They said it's somebody else, or two people: the title doesn't make it this guest's.
  assert.deepEqual(pick([row()], [ep({ title: "Remembering Sample One", said: ["Other Person"], rec: 5, art: "a.jpg" })], [[5, "p.jpg"]]), {});
  assert.deepEqual(pick([row()], [ep({ title: "Sample One is here", said: ["Sample One and Other Person"], art: "a.jpg" })]), {});
  // A first name on the card goes with the whole name in the title.
  assert.deepEqual(pick([row()], [ep({ title: "Sample One is here", said: ["Sample"], art: "a.jpg" })]), { "booking-1": "a.jpg" });
});

test("the guest's own photo before the episode's picture", () => {
  const s = ep({ title: "Sample One", rec: 5, art: "a.jpg" });
  assert.deepEqual(pick([row()], [s], [[5, "p.jpg"]]), { "booking-1": "p.jpg" });
  assert.deepEqual(pick([row()], [s], [[6, "p.jpg"]]), { "booking-1": "a.jpg" });
  // The photo on that recording is somebody else's, and nobody said who the guest is: the episode's picture.
  assert.deepEqual(pick([row()], [{ ...s, tags: ["Other Person"] }], [[5, "p.jpg"]]), { "booking-1": "a.jpg" });
  assert.deepEqual(pick([row()], [{ ...s, tags: ["Sample One"] }], [[5, "p.jpg"]]), { "booking-1": "p.jpg" });
});

test("of two, the one nearest their time; two just as near is nobody", () => {
  const two = [ep({ title: "Sample One", at: day(1), art: "a.jpg" }), ep({ title: "Sample One returns", at: day(20), art: "b.jpg" })];
  assert.deepEqual(pick([row("Sample One", day(2)), row("Sample One", day(19), "invite-2")], two), { "booking-1": "a.jpg", "invite-2": "b.jpg" });
  assert.deepEqual(pick([row("Sample One", day(1))], [two[0], { ...two[1], at: day(1) }]), {});
  assert.deepEqual(pick([row("Sample One", "")], two), {}, "no time to go by");
  // The same picture twice is no question.
  assert.deepEqual(pick([row("Sample One", "")], [two[0], { ...two[1], art: "a.jpg" }]), { "booking-1": "a.jpg" });
});

test("a show's cover is nobody's face", () => {
  const s = ep({ title: "Sample One", art: "cover.jpg" });
  assert.deepEqual(pick([row()], [s], [], ["cover.jpg"]), {});
  assert.deepEqual(pick([row()], [s, ep({ title: "Something else", art: "cover.jpg" })]), {}, "an old host's cover, on every episode");
});

test("one episode with two guests on the calendar is neither's", () => {
  const s = ep({ title: "Sample One and Other Person", art: "a.jpg" });
  assert.deepEqual(pick([row(), row("Other Person", day(1), "invite-2")], [s]), {});
  assert.deepEqual(pick([row(), row("Dr. Sample One", day(3), "invite-2")], [s]), { "booking-1": "a.jpg", "invite-2": "a.jpg" }, "the same guest twice");
});
