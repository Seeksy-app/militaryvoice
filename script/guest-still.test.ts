// Who the guest is, from the names on the video (24 Dec 2026). Made-up names. Run: npx tsx script/guest-still.test.ts
import assert from "node:assert/strict";
import { eachName, guestIn, sameName, type Seen } from "../shared/guestStill.ts";

for (const [a, b] of [["Alex Sample", "alex sample"], ["Alex", "Alex Sample"], ["Alex S.", "Alex Sample"], ["Lt. Col. Alex Sample (Ret.)", "Alex Sample"], ["Sample", "Alex Sample"], ["Alex J. Sample", "Alex Sample"], ["José Muestra", "Jose Muestra"], ["Alex Sample Founder, Sample.io", "Alex Sample"]]) assert.ok(sameName(a, b) && sameName(b, a), `${a} = ${b}`);
for (const [a, b] of [["Alex Sample", "Alex Other"], ["Alex Sample", "Robin Sample"], ["", "Alex"], ["Dr.", "Dr. Alex"], ["A", "Alex Sample"], ["A S", "Alex Sample"], ["Jordan", "Alex Jordan Sample"]]) assert.ok(!sameName(a, b), `${a} is not ${b}`);
assert.deepEqual(eachName("Alex J. Sample and Robin Other"), ["Alex J. Sample", "Robin Other"]);
assert.deepEqual(eachName("Alex Sample & Robin, Andy"), ["Alex Sample", "Robin", "Andy"]);

const L = { x: 0, y: 0.25, w: 0.5, h: 0.5 }, R = { x: 0.5, y: 0.25, w: 0.5, h: 0.5 }, ALL = { x: 0, y: 0, w: 1, h: 1 };
const p = (name: string, tile = R): Seen => ({ name, tile, head: { x: tile.x + tile.w * 0.3, y: tile.y + 0.05, w: tile.w * 0.3, h: tile.h * 0.4 } });
const host = (tile = L) => p("Alex Sample", tile), hosts = ["Alex Sample"], times = <T,>(n: number, v: T): T[] => Array.from({ length: n }, () => v);
const who = (m: Seen[][], known = "", h = hosts) => guestIn(m, h, known).guest;

assert.deepEqual(who(times(4, [host(), p("Robin Guest")])), { name: "Robin Guest", at: [0, 1, 2, 3].map((moment) => ({ moment, person: 1 })) });
assert.equal(who([...times(3, [p("Robin Guest", ALL)]), ...times(5, [host(ALL)])])?.at.length, 3, "one at a time, each with a name");
assert.equal(who(times(4, [host(), p("")]))?.name, "", "the host's name and one other person");
assert.equal(who(times(4, [host(), p("")]), "Robin Guest")?.name, "Robin Guest");
assert.equal(who(times(4, [host(), p("iPhone")]), "Robin Guest")?.name, "Robin Guest", "the only other person, whatever their phone calls itself");
assert.equal(who(times(4, [host(), p("Robin"), p("Andy Third")]), "Robin Guest")?.at[0].person, 1, "the one the podcaster named, of three");

// Not sure is nobody.
for (const [m, known, why] of [
  [times(8, [p(""), p("")]), "", "no names at all"],
  [times(8, [p("", ALL)]), "", "alone, no name"],
  [times(8, [host(ALL)]), "", "the host alone"],
  [times(8, [host(), p("Robin Guest"), p("Andy Third")]), "", "two guests"],
  [[...times(4, [host(), p("Robin Guest")]), ...times(4, [host(), p("Andy Third")])], "", "one guest and then another"],
  [times(8, [host(), p(""), p("")]), "", "two others with no name"],
  [times(2, [host(), p("Robin Guest")]), "", "too few moments"],
  [[...times(3, [host(), p("")]), ...times(3, [host(), p("", L)])], "", "no name and no fixed seat"],
  [[...times(4, [host(), p("")]), ...times(3, [host(), p(""), p("")])], "", "too much against it"],
  [times(8, [p("Andy Third", ALL)]), "Robin Guest", "somebody else than the podcaster said"],
  [times(8, [p("Robin Guest"), p("")]), "", "no host's name, and two people"],
  [times(8, [p("Ally the Vet", ALL)]), "", "a host alone under a nickname"],
  [times(8, [host(), p("Robin")]), "Alex Sample", "the guest saved is the host"],
] as [Seen[][], string, string][]) assert.equal(who(m, known), null, why);
// A clip from somewhere else in the middle changes nothing.
assert.ok(who([...times(4, [host(), p("")]), times(5, p("")), [p("", ALL)]]));
assert.equal(who(times(4, [host(), p("Robin Host")]), "", ["Alex Sample", "Robin Host"]), null, "a co-host isn't a guest");
console.log("guest-still: ok");
