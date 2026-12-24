// Separate tracks per person (Andrew, 22 Dec 2026: "Pro only"): who gets a track, which file each stretch joins, file
// names, and the worker's line-up maths. The whole line-up with real ffmpeg files is a longer check run by hand.
// Run: npx tsx --test script/tracks.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isExtraCamera, isTrackPerson, micTracksOf, nsToMs, personKey, trackFileName, trackSidOf } from "../shared/tracks.js";
import { bestLag, dropDoubles, ENV_RATE, followOthers, nudge, padArgs, placePart, stretchChecks, trusted, type PartOffset } from "../agent/tracksAlign.js";
import { micRecordingRequest } from "../server/livekit.js";

test("who gets a track in studio 13", () => {
  assert.equal(isTrackPerson("owner-13-a1b2c3", 13), true);
  assert.equal(isTrackPerson("owner-13-cam-a1b2c3", 13), true);
  assert.equal(isTrackPerson("guest-0a1b2c3d4e", 13), true);
  // Someone else's studio, and the room's helpers: the sound player, stage view, captions, the recorder.
  assert.equal(isTrackPerson("owner-14-a1b2c3", 13), false);
  for (const id of ["player-13", "player-13-clip", "view-13-a1b2c3", "captions-13", "EG_abc", "viewer-x"]) assert.equal(isTrackPerson(id, 13), false, id);
  assert.equal(isExtraCamera("owner-13-cam-a1b2c3"), true);
  assert.equal(isExtraCamera("owner-13-a1b2c3"), false);
});

test("a person who leaves and comes back lands in the same file", () => {
  assert.equal(personKey("owner-13-aaaaaa", "Host", 13), "owner");
  assert.equal(personKey("owner-13-bbbbbb", "Someone Else", 13), "owner");
  assert.equal(personKey("guest-1111111111", "Sample  Guest", 13), personKey("guest-2222222222", "sample guest", 13));
  assert.notEqual(personKey("guest-1111111111", "Sample Guest", 13), personKey("guest-3333333333", "Other Guest", 13));
  assert.equal(personKey("owner-13-cam-cccccc", "Camera 2", 13), "cam:camera 2");
  // No name typed: the identity keeps them apart.
  assert.equal(personKey("guest-4444444444", "", 13), "guest:guest-4444444444");
});

test("LiveKit nanoseconds", () => {
  assert.equal(nsToMs("1766000000123456789"), 1766000000123.456);
  assert.equal(nsToMs(BigInt("1766000000123000000")), 1766000000123);
  assert.equal(nsToMs(""), 0);
  assert.equal(nsToMs("0"), 0);
  assert.equal(nsToMs("not a number"), 0);
});

test("download names keep only what a filesystem takes", () => {
  assert.equal(trackFileName("Episode 4: Q&A / Live", "Sample Guest", "wav"), "Episode 4 Q&A Live - Sample Guest.wav");
  assert.match(trackFileName("", "", "zip"), /\.zip$/);
});

// A made-up onset envelope: sparse random hits, so only one shift lines it up.
function hits(n: number, seed: number): Float32Array {
  const x = new Float32Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 16807) % 2147483647;
    if (s % 23 === 0) x[i] = 1 + (s % 7);
  }
  return x;
}

test("the sound check finds a part inside the composite", () => {
  const main = hits(60 * ENV_RATE, 11);
  const part = main.slice(20 * ENV_RATE, 40 * ENV_RATE);
  const m = bestLag(main.subarray(17 * ENV_RATE, 43 * ENV_RATE), part, 6 * ENV_RATE);
  assert.equal(m.lag, 3 * ENV_RATE);
  assert.ok(trusted(m), JSON.stringify(m));
});

test("placePart: the sound beats a stamp that's 250 ms early", () => {
  const main = hits(60 * ENV_RATE, 5);
  const truthSec = 12.25;
  const partEnv = main.slice(truthSec * ENV_RATE, (truthSec + 20) * ENV_RATE);
  const off = placePart({ part: 1, url: "", startMs: 1_000_000 + 12_000, durationSec: 20 }, 1_000_000, partEnv, main);
  assert.equal(off.how, "sound");
  assert.equal(off.usedSec, truthSec);
  assert.equal(off.stampSec, 12);
});

test("placePart: a part that covers the whole recording and really starts before it (studio 13, 22 Dec)", () => {
  // Three people mixed into a 62 s composite; this one's stamp says 1.07 s, the truth is −0.3 s.
  const R = ENV_RATE;
  const person = hits(61 * R, 7);
  const a = hits(62 * R, 13), b = hits(62 * R, 17);
  const main = new Float32Array(62 * R);
  for (let i = 0; i < main.length; i++) main[i] = (person[i + 0.3 * R] ?? 0) + a[i] + b[i];
  const off = placePart({ part: 1, url: "", startMs: 1_000_000 + 1_070, durationSec: 61 }, 1_000_000, person, main);
  assert.equal(off.how, "sound", JSON.stringify(off));
  assert.equal(off.usedSec, -0.3);
});

test("placePart: no clear match leaves the stamp", () => {
  const main = hits(60 * ENV_RATE, 5);
  const unrelated = hits(20 * ENV_RATE, 99);
  const off = placePart({ part: 1, url: "", startMs: 1_012_000, durationSec: 20 }, 1_000_000, unrelated, main);
  assert.equal(off.how, "stamp");
  assert.equal(off.usedSec, 12);
  const silent = placePart({ part: 2, url: "", startMs: 1_005_000, durationSec: 20 }, 1_000_000, null, main);
  assert.equal(silent.usedSec, 5);
});

test("two starts for the same stretch count once", () => {
  const kept = dropDoubles([{ at: 5, durationSec: 10 }, { at: 5.1, durationSec: 9.9 }, { at: 22, durationSec: 13 }]);
  assert.deepEqual(kept.map((k) => k.at), [5, 22]);
});

test("the pad graph: parts placed, a head cut when a part began first, one MP4 and one WAV", () => {
  const args = padArgs(
    [{ url: "a.mp4", at: -0.5, hasVideo: true, hasAudio: true }, { url: "b.mp4", at: 22.25, hasVideo: true, hasAudio: true }],
    40,
    { mp4: "out.mp4", wav: "out.wav" },
  );
  const graph = args[args.indexOf("-filter_complex") + 1];
  assert.match(graph, /\[2:v\]trim=start=0\.500,setpts=PTS-STARTPTS\+0\.000\/TB/);
  assert.match(graph, /\[3:a\]atrim=start=0\.000,.*adelay=delays=22250:all=1/);
  assert.match(graph, /amix=inputs=3:duration=first:normalize=0/);
  assert.equal(args.at(-1), "out.wav");
  assert.ok(args.includes("out.mp4"));
  // A camera with no sound: no WAV and no audio graph.
  const cam = padArgs([{ url: "c.mp4", at: 2, hasVideo: true, hasAudio: false }], 40, { mp4: "cam.mp4", wav: null });
  assert.ok(!cam.join(" ").includes("amix"));
  assert.equal(cam.at(-1), "cam.mp4");
});

// ---- Sound only (Andrew, 22 Dec: "Audio + video opt-in"): each mic on its own, no camera.

test("only published mics are recorded: not a camera, a shared screen's sound or a track with no id", () => {
  const tracks = [
    { sid: "TR_mic", type: 0, source: 2 }, { sid: "TR_named", type: "AUDIO", source: "MICROPHONE" }, { sid: "TR_cam", type: 1, source: 1 },
    { sid: "TR_screen", type: 0, source: 4 }, { sid: "", type: 0, source: 2 },
  ];
  assert.deepEqual(micTracksOf({ tracks }), ["TR_mic", "TR_named"]);
  assert.deepEqual(micTracksOf({}), []);
  assert.equal(trackSidOf("personal/13/x/tracks/raw/sam-rivera-part2-guest-0a1b2c-TR_abC12.ogg"), "TR_abC12");
  assert.equal(trackSidOf("personal/13/x/tracks/raw/owner-part1-owner-13-a1b2c3.mp4"), "");
});

test("what we ask LiveKit for: one mic by its id, copied as it is, no file type named", () => {
  let j: Record<string, any>;
  try { j = micRecordingRequest("my-13", "TR_mic", "a/b-TR_mic.ogg").toJson() as Record<string, any>; } catch (err) {
    // No recording storage on this machine: the request can't be built, which is what the server says too.
    assert.match((err as Error).message, /storage/);
    return;
  }
  assert.equal(j.preset, "PASSTHROUGH");
  assert.deepEqual(j.media.audio.routes, [{ trackId: "TR_mic" }]);
  assert.equal(j.outputs[0].file.fileType, undefined);
});

test("placePart: muted at first, so the file starts late: found by its sound, 21 s after the stamp", () => {
  const main = hits(75 * ENV_RATE, 5);
  const part = main.slice(23.25 * ENV_RATE);
  const off = placePart({ part: 1, url: "", startMs: 1_001_600, durationSec: 73, spanSec: 73.4 }, 1_000_000, part, main, 73.4 - 51.75);
  assert.equal(off.how, "sound", JSON.stringify(off));
  assert.equal(off.usedSec, 23.25);
  // Nothing to match: the file runs up to the end of its part, not from the start.
  const quiet = placePart({ part: 1, url: "", startMs: 1_001_600, durationSec: 73 }, 1_000_000, null, main, 21.65);
  assert.equal(quiet.how, "end");
  assert.equal(quiet.usedSec, 23.25);
  // LiveKit's times are up to 1.5 s out for a file that lost nothing: that isn't a late start.
  assert.equal(placePart({ part: 1, url: "", startMs: 1_001_600, durationSec: 73 }, 1_000_000, null, main, 1.5).usedSec, 1.6);
});

test("stretchChecks: right all the way is 0, and a slip after a mute shows", () => {
  const main = hits(90 * ENV_RATE, 5);
  const good = main.slice(2 * ENV_RATE, 88 * ENV_RATE);
  assert.deepEqual(stretchChecks(good, main, 2).map((c) => c.offMs), [0, 0, 0]);
  // From 45 s on, everything is 40 ms early.
  const slipped = good.slice();
  slipped.set(good.subarray(45 * ENV_RATE + 8), 45 * ENV_RATE);
  const c = stretchChecks(slipped, main, 2).map((x) => x.offMs);
  assert.equal(c[0], 0);
  assert.equal(c[2], 40);
  assert.deepEqual(stretchChecks(null, main, 2), []);
});

test("a part with no match goes by the others, unless they disagree", () => {
  const off = (how: PartOffset["how"], stampSec: number, usedSec: number): PartOffset => ({ part: 1, stampSec, soundSec: null, score: 0, usedSec, how });
  const set = [off("sound", 1, 1.25), off("sound", 2, 2.27), off("stamp", 3, 3), off("end", 1, 20)];
  followOthers(set);
  assert.deepEqual(set.map((o) => [o.how, o.usedSec]), [["sound", 1.25], ["sound", 2.27], ["others", 3.25], ["others", 20.25]]);
  const split = [off("sound", 1, 1.25), off("sound", 2, 1), off("stamp", 3, 3)];
  followOthers(split);
  assert.equal(split[2].usedSec, 3);
  const alone = [off("stamp", 3, 3)];
  followOthers(alone);
  assert.equal(alone[0].how, "stamp");
  // Someone found 21 s in was muted at first. That isn't the clock, so nobody else moves by it.
  const late = [off("sound", 1.6, 23.25), off("stamp", 3, 3)];
  followOthers(late);
  assert.equal(late[1].usedSec, 3);
});

test("nudge: two stretches that agree move it; one, or two that don't, leave it", () => {
  const o = (how: PartOffset["how"], ...ms: (number | null)[]): PartOffset => ({ part: 1, stampSec: 0, soundSec: null, score: 0, usedSec: 0, how, checks: ms.map((offMs) => ({ atSec: 0, offMs, score: 1 })) });
  assert.equal(nudge(o("others", 20, null, 20)), 0.02);
  assert.equal(nudge(o("others", 20, null, null)), 0);
  assert.equal(nudge(o("others", 0, 40, 40)), 0);
  assert.equal(nudge(o("sound", 20, 20, 20)), 0);
});

test("the pad graph for a mic: the WAV alone, and every gap in time kept", () => {
  const args = padArgs([{ url: "a.ogg", at: 1.35, hasVideo: false, hasAudio: true, fillGaps: true }], 75, { mp4: null, wav: "out.wav" });
  const line = args.join(" ");
  assert.equal(args.indexOf("-dts_delta_threshold"), 0);
  assert.match(line, /aresample=48000:async=1:min_hard_comp=0\.01/);
  assert.ok(!/libx264|vout|\.mp4/.test(line));
  assert.equal(args.at(-1), "out.wav");
  // Camera recordings are read as before.
  assert.ok(!padArgs([{ url: "a.mp4", at: 0, hasVideo: true, hasAudio: true }], 5, { mp4: "o.mp4", wav: "o.wav" }).join(" ").includes("async"));
});
