// The voiced intro swap must name the right show (23 Dec 2026). Run: npx tsx --test script/voiced-show-guard.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { madeFileInPlace, wrongShow } from "../server/voicedShowGuard.js";

const warriors = { id: 11, title: "The Warriors' Voice" };
const devilDawg = { id: 3, title: "Devil Dawg Double Dare" };

test("the episode's own show goes through, as a number or as text", () => {
  assert.equal(wrongShow(11, warriors), null);
  assert.equal(wrongShow("11", warriors), null);
});

test("another show's episode is refused, and the answer names the show it is really on", () => {
  const no = wrongShow(11, devilDawg);
  assert.equal(no?.status, 409);
  assert.deepEqual(no?.body.show, devilDawg);
  assert.match(no!.body.message, /Devil Dawg Double Dare/);
});

test("no show id, or anything that isn't one, is refused", () => {
  for (const asked of [undefined, null, "", " ", 0, -11, 11.5, NaN, true, "11abc", "0x0b", [11], { id: 11 }]) {
    assert.equal(wrongShow(asked, warriors)?.status, 400, JSON.stringify(asked) ?? "undefined");
  }
});

test("an episode whose show is gone is refused", () => assert.equal(wrongShow(11, undefined)?.status, 404));

test("both writing routes check the show before they write", () => {
  const src = fs.readFileSync(new URL("../server/episodeVoiced.ts", import.meta.url), "utf8");
  const routes = src.split(/\n  app\./).filter((r) => r.startsWith('post("/api/admin/'));
  assert.equal(routes.length, 2);
  for (const r of routes) {
    const check = r.indexOf("wrongShow(req.body?.showId, sh)");
    assert.ok(check > 0, "checks the show");
    for (const write of ["putSwap(", "putQueue(", "db.update("]) {
      const at = r.indexOf(write);
      assert.ok(at === -1 || at > check, `${write} comes after the check`);
    }
  }
});

test("what plays now is told by the file, not the status (episode 318)", () => {
  const prev = { audioKey: "a" }, doneAt = "2026-12-23T15:31:08Z";
  assert.equal(madeFileInPlace({ prev, doneAt }), true);
  assert.equal(madeFileInPlace({ prev, doneAt, restoredAt: doneAt }), false);
  assert.equal(madeFileInPlace({ prev }), false); // queued again after an undo, not finished yet
  assert.equal(madeFileInPlace(null), false);
});
