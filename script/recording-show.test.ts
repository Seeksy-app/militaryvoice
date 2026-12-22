// A post thumbnail uses the show its recording belongs to (PM via UI/UX, 22 Dec: one host's episode of one show
// got their other show's branding). Made-up shows; no account's data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cornerFromShowArt, pickRecordingShow } from "../shared/recordingShow";

const shows = [{ id: 7, title: "Morning Muster Hour" }, { id: 9, title: "The Veterans' Desk" }];

test("a Studio recording's title names its show, even when it isn't the account's first", () => {
  assert.equal(pickRecordingShow(shows, [], "The Veterans' Desk · Dec 22, 2026")?.id, 9);
  assert.equal(pickRecordingShow(shows, [], "the veterans desk · Dec 1, 2026")?.id, 9);
  assert.equal(pickRecordingShow(shows, [], "Morning Muster Hour · Nov 30, 2026")?.id, 7);
});

test("the show it was published to wins over its title", () => {
  assert.equal(pickRecordingShow(shows, [9], "Morning Muster Hour · Nov 30, 2026")?.id, 9);
  // An episode on a show that's no longer theirs (archived or gone) doesn't count.
  assert.equal(pickRecordingShow(shows, [42], "The Veterans' Desk · Dec 22, 2026")?.id, 9);
});

test("no guess when it can't tell: the caller keeps today's behavior", () => {
  assert.equal(pickRecordingShow(shows, [], "Interview with a guest"), null);
  assert.equal(pickRecordingShow(shows, [], "The Veterans Desk Extra · Dec 2, 2026"), null);
  assert.equal(pickRecordingShow(shows, [], ""), null);
  assert.equal(pickRecordingShow([], [9], "The Veterans' Desk · Dec 22, 2026"), null);
});

test("the corner uses the show's own cover when the account has more than one show", () => {
  assert.equal(cornerFromShowArt(1), false);
  assert.equal(cornerFromShowArt(2), true);
});
