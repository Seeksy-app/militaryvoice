// Separate tracks per person (Andrew, 22 Dec 2026: "Pro only"): who gets a track, which file each stretch joins, file
// names, and the worker's line-up maths. The whole line-up with real ffmpeg files is a longer check run by hand.
// Run: npx tsx --test script/tracks.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isExtraCamera, isTrackPerson, nsToMs, personKey, trackFileName } from "../shared/tracks.js";
import { bestLag, dropDoubles, ENV_RATE, padArgs, placePart, trusted } from "../agent/tracksAlign.js";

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
