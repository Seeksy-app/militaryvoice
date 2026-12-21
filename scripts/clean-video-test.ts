// The clean episode's heavy half (agent/cleanVideo.ts) and what happens when one is cut off (server/cleanRuns.ts).
//
//   FFMPEG_GRAPH_FLAG="-/filter_complex" npx tsx scripts/clean-video-test.ts     (the flag only for ffmpeg 8 and up)
//   CLEAN_TEST_DB=postgres://…/nl_test  also tests claiming and the Queues flag, on a throwaway database only.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanPicture, intoClean, keptFrames, pictureParts, soundGraph, toStore, watchFfmpeg, FPS } from "../agent/cleanVideo.js";
import { selectGraph } from "../agent/refine.js";
import { afterClaim, afterReport, afterStop, GAVE_UP, type CleanState } from "../server/cleanRuns.js";

let passed = 0, failed = 0;
const ok = (name: string, yes: boolean, detail: unknown = "") => { if (yes) passed++; else { failed++; console.log("FAIL", name, JSON.stringify(detail)?.slice(0, 400)); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cleantest-"));
const flag = process.env.FFMPEG_GRAPH_FLAG || "-filter_complex_script";
const sh = (bin: string, args: string[]) => { const r = spawnSync(bin, args, { maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`${bin}: ${String(r.stderr).slice(-600)}`); return String(r.stdout); };
const file = (n: string) => path.join(dir, n);

// ---- The picture: parts joined must be the one-pass picture, frame for frame ----
// A picture that stops 2 s before the sound, and starts a hair late, as Studio recordings do.
sh("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=58", "-f", "lavfi", "-i", "sine=f=300:r=48000:d=60", "-filter_complex", "[0:v]setpts=PTS+0.021/TB[v]", "-map", "[v]", "-map", "1:a", "-c:v", "libx264", "-preset", "ultrafast", "-g", "75", "-c:a", "aac", file("src.mp4")]);
const keeps = [{ start: 0.31, end: 7.777 }, { start: 8.123, end: 8.4 }, { start: 9.05, end: 31.918 }, { start: 32.5, end: 57.2 }];
const frames = (args: string[]) => sh("ffmpeg", ["-v", "error", ...args, "-f", "framemd5", "-"]).split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(",").pop()!.trim());
const whole = frames(["-i", file("src.mp4"), "-filter_complex", selectGraph(keeps).split(";")[0], "-map", "[v]"]);
const parts = pictureParts(keeps, 9);
const joined = parts.flatMap((p) => frames(["-ss", p.ss.toFixed(6), "-t", p.len.toFixed(6), "-i", file("src.mp4"), "-an", "-filter_complex", p.graph, "-map", "[v]", "-frames:v", String(p.frames)]));
ok("several parts", parts.length === 7, parts.length);
ok("same number of frames", whole.length === joined.length, [whole.length, joined.length]);
ok("every frame the same as one pass", whole.every((h, i) => h === joined[i]), whole.findIndex((h, i) => h !== joined[i]));

// ---- Where a time in the original lands in the clean copy ----
// 116 short stretches, starting and ending between frames as real cuts do, always rounding the same way.
const many = Array.from({ length: 116 }, (_, i) => ({ start: i * 0.5 + 0.015, end: i * 0.5 + 0.35 }));
const all = frames(["-i", file("src.mp4"), "-filter_complex", "[0:v]fps=30,scale=-2:720[v]", "-map", "[v]"]);
const cut = pictureParts(many).flatMap((p) => frames(["-ss", p.ss.toFixed(6), "-t", p.len.toFixed(6), "-i", file("src.mp4"), "-an", "-filter_complex", p.graph, "-map", "[v]", "-frames:v", String(p.frames)]));
const asStored = toStore(keptFrames(many)).map(([start, end]) => ({ start, end }));
/** How many of the stretches' middle frames are where the map says. */
const placed = (map: { start: number; end: number }[]) => many.filter((k) => { const n = Math.round((k.start + k.end) / 2 * FPS); return cut[Math.floor(intoClean((n + 0.5) / FPS, map) * FPS)] === all[n]; }).length;
ok("each frame has its own picture", new Set(all).size > all.length * 0.95, [new Set(all).size, all.length]);
ok("the stored map finds every moment", placed(asStored) === many.length, placed(asStored));
ok("the map before the snap did not", placed(many) < many.length / 2, placed(many));

// ---- The whole step: sound and picture made and joined ----
const long = [...keeps, { start: 57.4, end: 60 }];
fs.writeFileSync(file("snd.txt"), soundGraph(long, true));
await watchFfmpeg(["-i", file("src.mp4"), flag, file("snd.txt"), "-map", "[mp3]", "-c:a", "libmp3lame", file("a.mp3"), "-map", "[snd]", "-c:a", "aac", file("a.m4a")]);
const seen: number[] = [];
await cleanPicture({ source: file("src.mp4"), sound: file("a.m4a"), keeps: long, dir, out: file("out.mp4"), side: 3, threads: 2, preset: "superfast", go: (a, m) => watchFfmpeg(a, m), pct: (n) => seen.push(n) });
const pts = sh("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0", file("out.mp4")]).split("\n").map((l) => parseFloat(l)).filter(Number.isFinite);
const want = pictureParts(long).reduce((n, p) => n + p.frames, 0);
const gaps = pts.slice(1).map((t, i) => t - pts[i]);
ok("every frame is in the file", pts.length === want, [pts.length, want]);
ok("evenly spaced, no jump at a join", gaps.every((g) => Math.abs(g - 1 / FPS) < 0.002), gaps.filter((g) => Math.abs(g - 1 / FPS) >= 0.002).slice(0, 5));
const len = (f: string, s: string) => Number(sh("ffprobe", ["-v", "error", "-select_streams", s, "-show_entries", "stream=duration", "-of", "csv=p=0", f]).trim());
ok("sound and picture end together", Math.abs(len(file("out.mp4"), "v") - len(file("out.mp4"), "a")) < 0.06, [len(file("out.mp4"), "v"), len(file("out.mp4"), "a")]);
ok("the MP3 is as long as what was kept", Math.abs(len(file("a.mp3"), "a") - long.reduce((n, k) => n + k.end - k.start, 0)) < 0.1, len(file("a.mp3"), "a"));
ok("the parts are cleared away", !fs.readdirSync(dir).some((f) => f.startsWith("clean-part-")));
ok("progress goes up to all of it", seen.length > 0 && Math.round(seen[seen.length - 1]) === 100 && seen.every((n, i) => !i || n >= seen[i - 1]), seen.slice(-3));
ok("a sound-only episode makes just the MP3", !soundGraph(keeps, false).includes("[snd]"));
await cleanPicture({ source: file("src.mp4"), sound: file("a.m4a"), keeps: long, dir, out: file("no.mp4"), side: 2, threads: 1, preset: "superfast", pct: () => {}, go: async (a, m) => { const r = await watchFfmpeg(a, m); return { frames: r.frames - 1 }; } }).then(() => ok("a part with a frame missing is refused", false), (e) => ok("a part with a frame missing is refused", /frames, not/.test(e.message), e.message));

// ---- Watching ffmpeg ----
fs.writeFileSync(file("stuck.sh"), "#!/bin/sh\nwhile :; do echo frame=5; echo out_time_us=100; echo progress=continue; sleep 0.05; done\n", { mode: 0o755 });
let moves = 0;
const t0 = Date.now();
await watchFfmpeg([], () => { moves++; }, 600, file("stuck.sh")).then(() => ok("a frozen ffmpeg is stopped", false), (e) => ok("a frozen ffmpeg is stopped", /stopped moving/.test(e.message) && Date.now() - t0 < 3000, e.message));
ok("saying the same thing again isn't progress", moves === 1, moves);

// ---- Cut off part-way ----
const at = (m: number) => new Date(Date.UTC(2026, 11, 21, 16, m)).toISOString();
const run = { status: "running" as const, at: "" };
let c: CleanState | null = afterReport(null, run, true, at(0));
ok("a first run starts its clock", c.since === at(0) && c.tries === 1, c);
c = afterReport(c, { ...run, audioKey: "clean/a.mp3", fillers: 3 }, false, at(5));
ok("a later report keeps the clock and the tries", c.since === at(0) && c.tries === 1 && c.audioKey === "clean/a.mp3", c);
c = afterStop(c, true, at(20))!;
ok("cut off: queued again, clean audio kept", c.status === "queued" && c.since === at(0) && c.audioKey === "clean/a.mp3", c);
c = afterReport(afterClaim(c, at(21)), run, true, at(21));
ok("a second try keeps the first clock", c.tries === 2 && c.since === at(0) && c.audioKey === "clean/a.mp3", c);
const redeploy = afterReport(afterClaim(afterStop(c, false, at(22))!, at(23)), run, true, at(23));
ok("a restart for new code doesn't use up a try", redeploy.tries === 2, redeploy);
const over = afterStop(c, true, at(60))!;
ok("the second time cut off is the last", over.status === "failed" && over.error === GAVE_UP && over.audioKey === "clean/a.mp3" && !over.since, over);
ok("a dead worker on the second try ends it too", afterClaim(c, at(60)).status === "failed");
ok("a real failure ends it, the audio stays", ((f) => f.status === "failed" && f.audioKey === "clean/a.mp3" && f.error === "x" && !f.since)(afterReport(c, { status: "failed", error: "x", at: "" }, false, at(50))));
ok("done is just the result", ((f) => f.status === "done" && !f.since && f.tries === undefined && f.pct === undefined)(afterReport({ ...c, pct: 90 }, { status: "done", videoKey: "clean/v.mp4", at: "" }, false, at(50))));
ok("a finished one can't be queued by a late stop", afterStop({ status: "done", at: at(1) }, true) === null);
ok("the old worker's reports still work", ((f) => f.status === "running" && !f.since)(afterReport({ status: "done", audioKey: "clean/old.mp3", at: at(0) }, run, false, at(1))));

// ---- Claiming, on a throwaway database ----
if (process.env.CLEAN_TEST_DB) {
  for (const k of ["POSTGRES_URL", "POSTGRES_PRISMA_URL", "DATABASE_URL"]) process.env[k] = process.env.CLEAN_TEST_DB;
  const { db, schemaIsReady } = await import("../server/storage.js");
  const { sql, eq } = await import("drizzle-orm");
  const { recordings } = await import("../shared/schema.js");
  const { beatClean, claimCleanJob } = await import("../server/cleanJobs.js");
  const { countQueues } = await import("../server/queues.js");
  const got = (await db.execute(sql`select current_database() as d`)) as any;
  if ((got.rows ?? got)[0].d !== "nl_test") throw new Error("not the throwaway database");
  await schemaIsReady();
  const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const add = async (clean: object | null) => (await db.insert(recordings).values({ eventId: 0, studioId: 1, egressId: `t${Math.random()}`, status: "Ready", clipStatus: "done", startedAt: ago(200), url: "x", clean: clean ? JSON.stringify(clean) : "" } as any).returning())[0].id;
  const read = async (id: number) => JSON.parse((await db.select().from(recordings).where(eq(recordings.id, id)))[0].clean) as CleanState;
  const clear = () => db.delete(recordings);
  const flag = async () => (await countQueues(true)).find((q) => q.key === "clean")!;

  await add(null); await add({ status: "running", at: ago(2), since: ago(30), tries: 1 }); await add({ status: "running", at: ago(30) }); await add({ status: "done", at: ago(500) });
  ok("one being worked on isn't claimed", (await claimCleanJob()) === undefined);
  ok("nothing red at 30 minutes", (await flag()).flag === "ok" && (await flag()).inProgress === 2, await flag());
  await clear();
  const dead = await add({ status: "running", at: ago(16), since: ago(40), tries: 1, audioKey: "clean/a.mp3" });
  ok("a dead worker's is claimed after 15 minutes", (await claimCleanJob())?.id === dead);
  const pair = await Promise.all([1, 2].map(() => claimCleanJob())); ok("nothing left for two at once", pair.every((x) => !x), pair);
  ok("with its clock and audio kept", ((r) => r.status === "running" && r.audioKey === "clean/a.mp3" && Date.now() - Date.parse(r.at) < 5000 && Date.parse(r.since!) < Date.now() - 39 * 60_000)(await read(dead)), await read(dead));
  ok("and not twice", (await claimCleanJob()) === undefined);
  await beatClean(dead, 42);
  ok("a beat keeps how far it's got", (await read(dead)).pct === 42 && Boolean((await read(dead)).since));
  await clear();
  await add({ status: "queued", at: ago(1) });
  ok("two workers at once: only one gets it", (await Promise.all([1, 2, 3].map(() => claimCleanJob()))).filter(Boolean).length === 1);
  await clear();
  const old = await add({ status: "running", at: ago(61) });
  ok("the old worker's is claimed after an hour", (await claimCleanJob())?.id === old);
  await clear();
  const spent = await add({ status: "running", at: ago(16), since: ago(90), tries: 2 }), next = await add({ status: "queued", at: ago(1) });
  ok("one cut off twice is failed, and the next is claimed", (await claimCleanJob())?.id === next && (await read(spent)).status === "failed", await read(spent));
  await beatClean(spent, 50);
  ok("a late beat doesn't bring it back", (await read(spent)).status === "failed");
  await clear();
  await add({ status: "running", at: ago(1), since: ago(46), tries: 2 });
  ok("red once it's been 45 minutes, beats or not", ((q) => q.flag === "red" && q.rule === "In progress over 45 min")(await flag()), await flag());
  await clear();
  await db.execute(sql`insert into recordings (event_id, studio_id, egress_id, status, started_at, clean) values (0, 1, 'pg', 'Ready', ${ago(200)}, ${`{"at": "${ago(50)}", "status": "running"}`})`);
  ok("a blob Postgres rewrote is counted too", (await flag()).flag === "red", await flag());
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
