// Whose picture is it, for Guest calendar's circles (24 Dec 2026). server/guestPhotoMatch.ts. Made-up people only.
// Run: npx tsx --test script/guest-photos.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { choosePhotos, nameForms, wholeName, type Row, type Source } from "../server/guestPhotoMatch.js";

const day = (n: number) => new Date(Date.UTC(2026, 11, n, 15)).toISOString();
const ep = (o: Partial<Source> = {}): Source => ({ rec: null, title: "", said: [], tags: [], at: day(1), first: 0, art: "", ...o });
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

test("a short form of the first name: same family name, recorded within a day, and nobody else it could be", () => {
  const long = row("Ronald Sample"), hour = (n: number) => new Date(Date.parse(day(1)) + n * 3600_000).toISOString();
  const s = (o: Partial<Source> = {}) => ep({ title: "Col. Ronnie Sample on leading well", rec: 5, first: 5, at: hour(1), art: "a.jpg", ...o });
  const a = { "booking-1": "a.jpg" };
  assert.deepEqual(pick([long], [s()]), a);
  assert.deepEqual(pick([row("Ronnie Sample")], [s({ title: "With Ronald Sample" })]), a, "the other way round");
  assert.deepEqual(pick([long], [s({ said: ["Ron Sample"] })], [[5, "p.jpg"]]), { "booking-1": "p.jpg" });
  assert.deepEqual(pick([long], [s({ said: ["Ron"] })]), a);
  assert.deepEqual(pick([long], [s({ at: hour(24) })]), a);
  // Too far apart, no time to go by, or only the day it came out.
  for (const o of [{ at: hour(25) }, { at: "" }, { first: 0 }]) assert.deepEqual(pick([long], [s(o)]), {});
  assert.deepEqual(pick([row("Ronald Sample", "")], [s()]), {});
  // Another family name, part of one, another first name, or no family name.
  for (const title of ["Ronnie Samples", "Ronnie Other", "Donnie Sample", "Ronnie", "Ronnie J Sample"]) assert.deepEqual(pick([long], [s({ title })]), {}, title);
  assert.deepEqual(pick([long], [s({ said: ["Other Person"] })]), {});
  // A second recording that fits, whatever its picture; a copy of the same one is no second.
  assert.deepEqual(pick([long], [s(), s({ rec: 6, first: 6, art: "" })]), {});
  assert.deepEqual(pick([long], [s(), s({ rec: 6, title: "", said: ["Ron Sample"], art: "" })]), a);
  // Another guest it could be: they keep it when it's their very name, and nobody has it when it isn't.
  assert.deepEqual(pick([long, row("Ronnie Sample", day(1), "invite-2")], [s()]), { "invite-2": "a.jpg" });
  assert.deepEqual(pick([long, row("Ron Sample", day(1), "invite-2")], [s()]), {});
  // Their very name on any episode comes first, as before.
  assert.deepEqual(pick([long], [s(), s({ rec: 7, first: 7, title: "Ronald Sample", at: day(9), art: "b.jpg" })]), { "booking-1": "b.jpg" });
});

test("short forms go to one name, not through each other", () => {
  assert.ok(nameForms("al sample").includes("albert sample") && nameForms("al sample").includes("alan sample"));
  assert.ok(!nameForms("albert sample").includes("alan sample") && !nameForms("patrick sample").includes("patricia sample"));
  assert.deepEqual(nameForms("unusual sample"), ["unusual sample"]);
  assert.deepEqual(nameForms("sample"), []);
});
