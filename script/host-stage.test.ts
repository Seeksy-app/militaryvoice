// The host can go backstage, and the stage is never blank (Andrew, 23 Dec 2026).
// Run: npx tsx --test script/host-stage.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { awayNow, shownOnStage, type RoomLive, type RoomScene } from "../shared/roomLook.js";
import { hostStageOf, isHostIdentity, mayMove } from "../server/hostStage.js";
import { keepStudioRoom, STUDIO_ROOM_KEEP_S } from "../server/livekit.js";
import { AccessToken, TokenVerifier } from "livekit-server-sdk";

test("who may move whom", () => {
  const status = (id: string, byCohost: boolean) => { const r = mayMove(id, 13, byCohost); return r.ok ? 200 : r.status; };
  for (const byCohost of [false, true]) {
    assert.equal(status("guest-1a2b3c4d5e", byCohost), 200);
    assert.equal(status("owner-13-cam-a1b2c3", byCohost), 200);
    // Another studio's host, a hidden viewer, the recorder, the sound player, the captioner.
    for (const id of ["owner-14-a1b2c3", "owner-14-cam-a1b2c3", "owner-131-a1b2c3", "view-13-a1b2c3", "EG_abc", "player-13", "captions-13", "", "owner-13-", "owner-13-a1b2c3 "]) assert.equal(status(id, byCohost), 400, id);
  }
  assert.equal(status("owner-13-a1b2c3", false), 200, "the host moves themselves");
  assert.equal(status("owner-13-a1b2c3", true), 403, "a co-host can't move the host");
  assert.ok(!isHostIdentity("owner-13-cam-a1b2c3", 13));
});

test("a refresh keeps the host backstage, and only in the same show", () => {
  const saved = { sid: "RM_1", at: "2026-12-23T15:00:00Z" };
  const room = (sid: string, ...off: boolean[]) => ({ sid, hosts: off.map((o) => ({ off: o })) });
  assert.equal(hostStageOf(null, room("RM_1"), true), "on", "never went backstage");
  assert.equal(hostStageOf(saved, room("RM_1"), false), "off");
  assert.equal(hostStageOf(saved, room("RM_1", true), false), "off", "the old connection is still fading out");
  assert.equal(hostStageOf(saved, room("RM_1", false), true), "on", "their other window is on stage");
  assert.equal(hostStageOf(saved, null, true), "off", "the room closed but the show is recording");
  assert.equal(hostStageOf(saved, room("RM_2"), true), "off", "a new room, the same recording");
  assert.equal(hostStageOf(saved, null, false), "on", "another day");
  assert.equal(hostStageOf(saved, room("RM_2"), false), "on");
  assert.equal(hostStageOf(saved, undefined, false), "off", "LiveKit didn't answer: private");
});

test("a backstage host is hidden like a backstage guest", () => {
  const live = {} as RoomLive;
  for (const role of ["host", "guest"]) {
    assert.equal(shownOnStage({ role, stage: "off" }, null, live), false, role);
    assert.equal(shownOnStage({ role, stage: "on" }, null, live), true, role);
  }
});

test("We'll be right back shows when nobody is on stage, and never over what the host put on air", () => {
  const live = (x: Partial<RoomLive> = {}) => x as RoomLive;
  const scene = (x: Partial<RoomScene>) => x as RoomScene;
  assert.equal(awayNow(0, live(), undefined), true);
  assert.equal(awayNow(0, live(), scene({ type: "people" as never })), true);
  assert.equal(awayNow(1, live(), undefined), false);
  assert.equal(awayNow(0, live({ playing: { kind: "intro" } as never }), undefined), false);
  assert.equal(awayNow(0, live(), scene({ type: "media" as never, media: { url: "https://x.example/a.mp4" } as never })), false);
  assert.equal(awayNow(0, live(), scene({ type: "media" as never })), true, "an empty media scene is a blank stage");
});

test("a studio's room outlasts a drop; other rooms are left alone", async () => {
  const claims = async (room: string) => { const at = new AccessToken("devkey", "secret-for-this-test-only-0000000000000", { identity: "x" }); at.addGrant({ room, roomJoin: true }); return new TokenVerifier("devkey", "secret-for-this-test-only-0000000000000").verify(await keepStudioRoom(at, room).toJwt()); };
  assert.equal(((await claims("my-13")).roomConfig as { departureTimeout?: number })?.departureTimeout, STUDIO_ROOM_KEEP_S);
  assert.ok(STUDIO_ROOM_KEEP_S > 180, "longer than the empty-studio pass takes to end a show");
  for (const r of ["event-5", "booth-my-13", "my-13-x"]) assert.equal((await claims(r)).roomConfig, undefined, r);
});
