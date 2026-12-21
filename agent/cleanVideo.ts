// The heavy half of the clean episode (21 Dec 2026, recording 567: 72 minutes never finished).
//
// Two things made it slow, and one made it look frozen:
//   - the MP3 still used a branch per cut, so every bit of sound went through every branch (minutes at 900 cuts);
//   - the picture ran as one ffmpeg, which filters on one thread however many CPUs there are;
//   - ffmpeg said nothing until it was done, so the worker's watchdog took it for frozen and restarted.
//
// So: one pass for the sound, the picture in parts made side by side and joined without re-encoding, and every ffmpeg
// watched by its own progress. Each part's frames are counted; anything unexpected and the caller falls back to one pass.
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

export type Span = { start: number; end: number };
export const FPS = 30;

/** Runs one ffmpeg; `moved` hears where it has got to, only when that has changed. Killed if it stops moving. */
export function watchFfmpeg(args: string[], moved: (at: { sec: number; frames: number }) => void = () => {}, stallMs = 10 * 60_000, bin = "ffmpeg"): Promise<{ frames: number }> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, ["-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-y", ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let err = "", rest = "", sec = 0, frames = 0, mark = "", last = Date.now(), stalled = false;
    const timer = setInterval(() => {
      if (Date.now() - last > stallMs) { stalled = true; p.kill("SIGKILL"); }
    }, Math.min(15_000, Math.max(50, stallMs / 4)));
    p.stdout.on("data", (d) => {
      const lines = (rest + String(d)).split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines) {
        const [k, v] = l.split("=");
        if (k === "frame") frames = Number(v) || frames;
        else if (k === "out_time_us") sec = Math.max(sec, (Number(v) || 0) / 1e6);
      }
      // The same line again isn't progress: a frozen ffmpeg can go on reporting where it stopped.
      const now = `${frames}/${sec}`;
      if (now !== mark) { mark = now; last = Date.now(); moved({ sec, frames }); }
    });
    p.stderr.on("data", (d) => (err = (err + String(d)).slice(-4000)));
    p.on("error", (e) => { clearInterval(timer); reject(e); });
    p.on("close", (code) => {
      clearInterval(timer);
      if (code === 0) resolve({ frames });
      else reject(new Error(stalled ? `${bin} stopped moving for ${Math.round(stallMs / 60_000)} minutes` : `${bin} exited ${code}: ${err.slice(-1200)}`));
    });
  });
}

// Joined as a balanced tree: a flat a+b+c+… of a few hundred terms is too deep for ffmpeg's expression parser.
const tree = (xs: string[]): string => (xs.length <= 1 ? xs[0] ?? "0" : `(${tree(xs.slice(0, xs.length >> 1))}+${tree(xs.slice(xs.length >> 1))})`);
/** "t is in a kept stretch", tested half a step early at both ends so a frame sitting on a boundary is never lost. */
const inside = (spans: Span[], half: number) => tree(spans.map((k) => `between(t,${(k.start - half).toFixed(5)},${(k.end - half - 1e-4).toFixed(5)})`));

/** The kept stretches on a grid of `per` steps a second. */
export const snapTo = (keeps: Span[], per: number): Span[] =>
  keeps.map((k) => ({ start: Math.round(k.start * per) / per, end: Math.round(k.end * per) / per })).filter((k) => k.end > k.start);

/**
 * The stretches the clean video really has: whole frames, as it was cut. This is the map to keep and to move times
 * with. The cuts as first worked out are up to half a frame away at each end, which over a few hundred cuts put
 * captions as much as 0.4 s off (21 Dec).
 */
export const keptFrames = (keeps: Span[]): Span[] => snapTo(keeps, FPS);
/** The same, small enough to store: a hundredth of a millisecond, so rounding never adds up to anything. */
export const toStore = (keeps: Span[]): [number, number][] => keeps.map((k) => [Math.round(k.start * 1e5) / 1e5, Math.round(k.end * 1e5) / 1e5]);

/** Times in the original, placed in the clean copy (a time inside a cut lands where the cut closed). */
export function intoClean(t: number, keeps: Span[]): number {
  let before = 0;
  for (const k of keeps) {
    if (t < k.start) return before;
    if (t <= k.end) return before + (t - k.start);
    before += k.end - k.start;
  }
  return before;
}

/** One pass over the sound: [mp3] cut where the cuts really are (to 1/300 s), and [snd] on the picture's frames, to go with it. */
export function soundGraph(keeps: Span[], withPicture: boolean): string {
  const cut = (spans: Span[]) => `aselect='${inside(spans, 0.5 / 300)}',asetpts=N/SR/TB`;
  const pre = "[0:a]aresample=48000,asetnsamples=n=160:p=0";
  return withPicture
    ? `${pre},asplit=2[s1][s2];[s1]${cut(snapTo(keeps, 300))}[mp3];[s2]${cut(snapTo(keeps, FPS))}[snd]`
    : `${pre},${cut(snapTo(keeps, 300))}[mp3]`;
}

export type Part = { ss: number; len: number; frames: number; graph: string };
/** The picture in parts of about `partSec` kept seconds. A part may start or end anywhere: the join is frame to frame. */
export function pictureParts(keeps: Span[], partSec = 240, height = 720): Part[] {
  const groups: [number, number][][] = [[]];
  let room = Math.round(partSec * FPS);
  const full = room;
  for (const k of keeps) {
    let a = Math.round(k.start * FPS);
    const b = Math.round(k.end * FPS);
    while (b > a) {
      if (room === 0) { groups.push([]); room = full; }
      const n = Math.min(room, b - a);
      groups[groups.length - 1].push([a, a + n]);
      a += n;
      room -= n;
    }
  }
  return groups.filter((g) => g.length).map((g) => {
    // Half a second early, so the first kept frame is never the one a seek rounds away.
    const from = Math.max(0, g[0][0] - FPS / 2);
    const spans = g.map(([a, b]) => ({ start: (a - from) / FPS, end: (b - from) / FPS }));
    return {
      ss: from / FPS,
      len: (g[g.length - 1][1] - from) / FPS + 1,
      frames: g.reduce((n, [a, b]) => n + b - a, 0),
      // tpad: a picture that stops before the sound holds its last frame, so every part has exactly its frames. Never
      // for good (stop=-1): once nothing more is kept, ffmpeg would wait for a next frame that can't come.
      graph: `[0:v]fps=${FPS}:start_time=0,tpad=stop=${g[g.length - 1][1] - from + 1}:stop_mode=clone,select='${inside(spans, 0.5 / FPS)}',setpts=N/${FPS}/TB,scale=-2:${height}[v]`,
    };
  });
}

/** Makes the 720p picture in parts, `side` at a time, and joins it to `sound` without encoding again. */
export async function cleanPicture(o: {
  source: string; sound: string; keeps: Span[]; dir: string; out: string; side: number; threads: number; preset: string;
  /** Runs one watched ffmpeg (the worker's own waits for a free slot first). */
  go: (args: string[], moved: (at: { sec: number; frames: number }) => void) => Promise<{ frames: number }>;
  /** How much of the picture is made, 0 to 100. */
  pct: (n: number) => void;
}): Promise<void> {
  const parts = pictureParts(o.keeps);
  const total = parts.reduce((n, p) => n + p.frames, 0);
  const done = parts.map(() => 0);
  const files = parts.map((_, i) => path.join(o.dir, `clean-part-${i}.mp4`));
  let next = 0, failed: Error | null = null;
  try {
    await Promise.all(Array.from({ length: Math.min(o.side, parts.length) }, async () => {
      for (let i = next++; i < parts.length && !failed; i = next++) {
        const p = parts[i];
        try {
          const { frames } = await o.go(["-threads", String(o.threads), "-ss", p.ss.toFixed(6), "-t", p.len.toFixed(6), "-i", o.source, "-an", "-filter_complex", p.graph, "-map", "[v]", "-frames:v", String(p.frames), "-c:v", "libx264", "-preset", o.preset, "-crf", "23", "-threads", String(o.threads), "-video_track_timescale", "15360", files[i]], (at) => {
            done[i] = Math.min(p.frames, at.frames);
            o.pct((done.reduce((a, b) => a + b, 0) / total) * 100);
          });
          if (frames !== p.frames) throw new Error(`part ${i + 1} of ${parts.length} came out ${frames} frames, not ${p.frames}`);
        } catch (e) { failed ??= e as Error; }
      }
    }));
    if (failed) throw failed;
    const list = path.join(o.dir, "clean-parts.txt");
    await fs.writeFile(list, files.map((f) => `file '${f}'`).join("\n"));
    await o.go(["-f", "concat", "-safe", "0", "-i", list, "-i", o.sound, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", o.out], () => {});
  } finally {
    await Promise.all(files.map((f) => fs.rm(f, { force: true })));
  }
}
