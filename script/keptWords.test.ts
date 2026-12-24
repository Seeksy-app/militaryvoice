// Names a podcaster corrected, on a clip that's made again. Run: npx tsx --test script/keptWords.test.ts. Every name here is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alike, keepNames, swapAcross, type Word } from "../agent/keptWords.js";

const heard = (s: string): Word[] => s.split(" ").map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 })), read = (w: Word[]) => w.map((x) => x.text).join(" ");
const steady = (w: Word[], was: Word[]) => { assert.equal(w[0].start, was[0].start); assert.ok(Math.abs(w[w.length - 1].end - was[was.length - 1].end) < 1e-9); w.forEach((x, i) => { assert.ok(x.end > x.start, x.text); if (i) assert.ok(x.start >= w[i - 1].end - 1e-9, "in order"); }); };

test("a wrong spelling of two words", () => {
  const fix = [{ to: "Zavlin", from: ["Zav Lynn", "Zavlynn"] }];
  for (const [was, now] of [["then Zav Lynn said", "then Zavlin said"], ["then Zav Lynn, who said", "then Zavlin, who said"], ["it was Zav Lynn's idea", "it was Zavlin's idea"], ["ZAV LYNN is here", "ZAVLIN is here"], ["say \"zav lynn\" twice", "say \"Zavlin\" twice"], ["Zav went with Lynn", "Zav went with Lynn"]]) { const w = heard(was), got = swapAcross(w, fix); assert.equal(read(got), now); steady(got, w); }
  const two = swapAcross(heard("ask Mo Reen Tully now"), [{ to: "Maurine Tulley", from: ["Mo Reen Tully"] }]); assert.equal(read(two), "ask Maurine Tulley now"); steady(two, heard("ask Mo Reen Tully now"));
  const same = heard("nothing to fix"); assert.equal(swapAcross(same, fix), same); assert.equal(swapAcross(same, [{ to: "A", from: ["B"] }]), same, "one word is somebody else's job");
});

test("a name heard in a way nobody listed: right again, from the saved words", () => {
  const said = "So I called Zavlin that morning and we talked. Zavlin's team was ready.";
  const w = heard("So I called Zavelyn that morning and we talked. Zavlen's team was ready."), got = keepNames(w, said, ["Zavlin"]);
  assert.equal(read(got), "So I called Zavlin that morning and we talked. Zavlin's team was ready."); steady(got, w);
  assert.equal(read(keepNames(heard("I called Zav Lyn, that morning and"), "I called Zavlin that morning and", ["Zavlin"])), "I called Zavlin, that morning and", "two words heard, and the comma of now");
  assert.equal(read(keepNames(heard("our guest Moreen Tully is here"), "our guest Maurine Tulley is here", ["Maurine Tulley"])), "our guest Maurine Tulley is here");
});

test("not sure: as it was heard", () => {
  const said = "I called Zavlin that morning and we talked for an hour";
  for (const [was, names] of [
    ["I called Bob that morning and we talked for an hour", ["Zavlin"]],
    ["I called Zavelyn yesterday at noon because it rained", ["Zavlin"]],
    ["I phoned Zavelyn that morning and we talked", ["Zavlin"]],
    ["I called Zavelyn that morning and we talked for an hour", []],
    ["I called Zavelyn that morning and we talked for an hour", ["Somebody Else"]],
    ["I called Zavlin that morning and we talked for an hour", ["Zavlin"]],
  ] as const) { const w = heard(was); assert.equal(keepNames(w, said, [...names]), w, was); }
  const w = heard("only these"); assert.equal(keepNames(w, "", ["Zavlin"]), w); assert.deepEqual(keepNames([], said, ["Zavlin"]), []);
  // The words around it may differ: only the name changes.
  assert.equal(read(keepNames(heard("um I called Zavelyn that mourning and we talk for an hour"), said, ["Zavlin"])), "um I called Zavlin that mourning and we talk for an hour");
  assert.ok(alike("zavelyn", "zavlin") > 0.6 && alike("bob", "zavlin") < 0.3 && alike("", "a") === 0);
});
