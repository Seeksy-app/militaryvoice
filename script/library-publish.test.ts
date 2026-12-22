// Library card: Publish now / Schedule publish… (22 Dec 2026). Run: npx tsx --test script/library-publish.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { publishBody, publishStateOf, scheduleOk } from "../shared/libraryPublish.js";

test("what the menu shows follows the episode it already is", () => {
  assert.equal(publishStateOf(null), "none");
  assert.equal(publishStateOf({ status: "draft" }), "draft");
  assert.equal(publishStateOf({ status: "draft", stage: "final" }), "draft");
  assert.equal(publishStateOf({ status: "draft", stage: "post" }), "post");
  assert.equal(publishStateOf({ status: "published", live: true }), "live");
  assert.equal(publishStateOf({ status: "published", live: false }), "scheduled");
});

test("the publish body is the Podcast screen's own: status and time, never a YouTube choice", () => {
  const now = Date.parse("2026-12-22T16:00:00.000Z");
  assert.deepEqual(publishBody(null, now), { status: "published", publishedAt: "2026-12-22T16:00:00.000Z" });
  assert.deepEqual(publishBody("2026-12-25T15:00:00.000Z", now), { status: "published", publishedAt: "2026-12-25T15:00:00.000Z" });
  assert.deepEqual(publishBody("not a date", now), { status: "published", publishedAt: "2026-12-22T16:00:00.000Z" });
  assert.equal("youtube" in publishBody(null, now), false);
});

test("a schedule time has to be ahead", () => {
  const now = Date.parse("2026-12-22T16:00:00.000Z");
  assert.equal(scheduleOk("2026-12-22T16:00:30.000Z", now), false);
  assert.equal(scheduleOk("2026-12-22T16:05:00.000Z", now), true);
  assert.equal(scheduleOk("", now), false);
});

// "Publish now" never touches YouTube (PM for Andrew, 22 Dec): the Library's save is the Podcast screen's PATCH with a status and
// a time and nothing else. The server only ticks YouTube from a `youtube` field in the body, or from a final-stage auto-publish
// (a `stage` field); neither is ever sent from here. Riccoh's show (youtubeMode "ask") and any other show stay as they were.
import { readFileSync } from "node:fs";
test("the Library save carries only status and publishedAt, never youtube or stage", () => {
  for (const at of [null, "2026-12-25T15:00:00.000Z"]) assert.deepEqual(Object.keys(publishBody(at)).sort(), ["publishedAt", "status"]);
});

test("LibraryPublish.tsx sends publishBody() and nothing YouTube-shaped", () => {
  const src = readFileSync(new URL("../client/src/components/LibraryPublish.tsx", import.meta.url), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.equal(/youtube/i.test(code), false, "no YouTube anywhere in the code");
  assert.equal(/stage\s*:/.test(code), false, "no stage field (a final stage is what arms auto-publish to YouTube)");
  // Every request this file makes: create the episode (recordingId only) and the one PATCH with publishBody().
  const calls = [...code.matchAll(/apiRequest\("(\w+)",\s*`([^`]+)`(?:,\s*([^)]*\)?))?/g)].map((m) => `${m[1]} ${m[2]} ${m[3] ?? ""}`.trim());
  assert.equal(calls.length, 2);
  assert.match(calls[0], /^POST \/api\/host\/hosting\/shows\/\$\{asking\.show\.id\}\/episodes \{ recordingId: asking\.recId \}/);
  assert.match(calls[1], /^PATCH \/api\/host\/hosting\/episodes\/\$\{epId\} publishBody\(/);
});

test("the server only reaches YouTube from a youtube field or a final-stage auto-publish, neither in our body", () => {
  const srv = readFileSync(new URL("../server/hosting.ts", import.meta.url), "utf8");
  assert.match(srv, /const autoYouTube = autoGo && autoShow\?\.youtubeMode === "always"/);
  assert.match(srv, /const autoShow = stageIn === "final"/);
  assert.match(srv, /typeof b\.youtube === "boolean" \? \{ youtubeWanted/);
  assert.equal("youtube" in publishBody(null) || "stage" in publishBody(null), false);
});
