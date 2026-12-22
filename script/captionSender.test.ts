// Fake caption lines (UI/UX, 22 Dec): who may send on the captions topic, and watch-only seats sending nothing.
// Run: npx tsx --test script/captionSender.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isCaptionSender } from "../shared/captionSender.js";

test("only the captioners count as caption senders", () => {
  assert.ok(isCaptionSender({ identity: "captions-13" }, "my-13"));
  assert.ok(!isCaptionSender({ identity: "captions-13" }, "my-12"), "another studio's captioner");
  assert.ok(isCaptionSender({ identity: "booth-captions" }, "studio-4"));
  assert.ok(isCaptionSender({ identity: "agent-AJ_x1", isAgent: true }, "studio-4"));
  for (const identity of ["guest-1a2b3c", "owner-13-a1b2c3", "viewer-abc", "listener-abc", "captions-13x", "producer-x@y.z", ""]) {
    assert.ok(!isCaptionSender({ identity }, "my-13"), identity);
  }
  assert.ok(!isCaptionSender(null, "my-13"));
});

test("a watch-only seat can't send data; everyone else still can", async () => {
  process.env.LIVEKIT_API_KEY = "APItestkey";
  process.env.LIVEKIT_API_SECRET = "test-secret-that-is-long-enough-for-hs256-0123456789";
  const { studioToken } = await import("../server/livekit.js");
  const grants = async (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()).video;
  const viewer = await grants(await studioToken({ room: "studio-4", identity: "viewer-abc", name: "Viewer", canPublish: false, canPublishData: false }));
  assert.equal(viewer.canPublishData, false);
  const guest = await grants(await studioToken({ room: "my-13", identity: "guest-abc", name: "Pat Example", canPublish: true }));
  assert.equal(guest.canPublishData, true, "guests keep chat");
  const producer = await grants(await studioToken({ room: "studio-4", identity: "producer-x", name: "Producer", canPublish: false }));
  assert.equal(producer.canPublishData, true, "a producer who doesn't publish media still sends cues");
});
