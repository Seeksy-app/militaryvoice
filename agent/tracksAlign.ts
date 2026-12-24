// Separate tracks per person (22 Dec 2026, Pro): the worker's half. server/recordingTracks.ts hands over one finished
// studio recording: the composite (the timeline) and every person's parts, each with LiveKit's own start time.
//
// For each part:
//   1. Stamp: its start minus the composite's start puts it on the composite's timeline.
//   2. Sound check: its sound is cross-correlated with the composite's sound (5 ms energy envelopes, at most ±3 s from
//      the stamp, over the loudest minute of the part). A clear match moves the part to where its sound really is in the
//      composite. The composite is a browser filming our page, so it hears everyone a little late; this follows it, so
//      the files line up with the composite's picture as well as with each other. No clear match (they never spoke, or
//      their sound isn't in the composite): the stamp stands.
//   3. Pad: every part of one person goes on one silent, black timeline as long as the composite: one MP4 (720p) and
//      one WAV (48 kHz mono, 16-bit), so each file drops into an editor at 0:00 already in sync. A recording that took
//      mics only (kind "audio": Ogg files, no picture) gets the WAV and no MP4.
//   4. Prove it: the start, middle and end of each part are compared with the composite again where it was placed
//      (stretchChecks), so a part that slips after a mute shows up in the report instead of in someone's edit.
// Then one zip of the WAVs (the videos stay separate files: a single upload stops at 5 GB).
//
// Pure where it can be (envelopes, correlation, the ffmpeg graph), so scripts can test it without the API.

/** spanSec: how long LiveKit was recording it (a mic muted at first has a shorter file than that). */
export type TrackPart = { part: number; url: string; startMs: number; durationSec: number; spanSec?: number };
export type TrackPerson = { person: string; name: string; kind: "av" | "video" | "audio"; parts: TrackPart[] };
export type TracksJobIn = { id: number; recordingId: number; title: string; mainUrl: string; mainStartMs: number; mainDurSec: number; people: TrackPerson[] };
export type PartOffset = { part: number; stampSec: number; soundSec: number | null; score: number; far?: number; usedSec: number; how: "sound" | "stamp" | "end" | "others"; checks?: StretchCheck[] };
/** One stretch of a placed part against the composite: atSec on the composite, how far off it is (null: nobody clear to compare). */
export type StretchCheck = { atSec: number; offMs: number | null; score: number };

/** Samples per second of the envelopes the sound check compares (one value per 5 ms). */
export const ENV_RATE = 200;
/** The sound check's decode rate: 8 kHz mono s16le (decode with -ac 1 -ar 8000 -f s16le). */
export const DECODE_RATE = 8000;
const MAX_SHIFT_SEC = 3;
const WINDOW_SEC = 60;
/** LiveKit's end − start and the file's own length differ by up to 1.5 s for a part that lost nothing (22 Dec). */
const LATE_MIN_SEC = 2;
/** The stretches stretchChecks compares, and how far each may be off before the report says so (Andrew's bar: one frame). */
const CHECK_SEC = 12;
export const CHECK_MAX_MS = 33;
/** An envelope ready for placePart, from the whole file's 8 kHz PCM; null when there's no sound. */
export const soundOf = (pcm: Buffer): Float32Array | null => (pcm.length >= 2 * DECODE_RATE ? onsets(envelope(pcm)) : null);

/** A loudness envelope from 8 kHz mono 16-bit PCM: mean absolute level per 5 ms, then log-compressed so quiet talk counts. */
export function envelope(pcm: Buffer): Float32Array {
  const per = DECODE_RATE / ENV_RATE;
  const n = Math.floor(pcm.length / 2 / per);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < per; j++) s += Math.abs(pcm.readInt16LE((i * per + j) * 2));
    out[i] = Math.log1p(s / per);
  }
  return out;
}

/** Onsets: how much louder each 5 ms got than the one before. Talk lines up on its starts, which gives a sharp match. */
export function onsets(env: Float32Array): Float32Array {
  const out = new Float32Array(env.length);
  for (let i = 1; i < env.length; i++) out[i] = Math.max(0, env[i] - env[i - 1]);
  return out;
}

/** Shifts closer than this to the best one are the same match, not a rival (150 ms). */
const NEAR = Math.round(0.15 * 200);

/**
 * Where `part` sits inside `main` (both at ENV_RATE): the lag, in samples, with the best normalised correlation,
 * searched over 0..maxLag. Returns the lag, its score (-1..1), and the best score of any shift more than 150 ms away
 * (the runner-up), so a caller can tell a real match from a lucky one.
 */
export function bestLag(main: Float32Array, part: Float32Array, maxLag: number): { lag: number; score: number; far: number } {
  const n = part.length;
  let pm = 0;
  for (let i = 0; i < n; i++) pm += part[i];
  pm /= n;
  let pv = 0;
  for (let i = 0; i < n; i++) pv += (part[i] - pm) ** 2;
  const scores: number[] = [];
  let best = { lag: 0, score: -2 };
  for (let lag = 0; lag <= maxLag && lag + n <= main.length; lag++) {
    let mm = 0;
    for (let i = 0; i < n; i++) mm += main[lag + i];
    mm /= n;
    let cov = 0;
    let mv = 0;
    for (let i = 0; i < n; i++) {
      const a = part[i] - pm;
      const b = main[lag + i] - mm;
      cov += a * b;
      mv += b * b;
    }
    const score = pv > 0 && mv > 0 ? cov / Math.sqrt(pv * mv) : 0;
    scores.push(score);
    if (score > best.score) best = { lag, score };
  }
  let far = -1;
  scores.forEach((sc, lag) => { if (Math.abs(lag - best.lag) > NEAR && sc > far) far = sc; });
  return { lag: best.lag, score: best.score, far };
}

/** A sound match we trust: a real correlation, well clear of the best shift anywhere else. */
// A composite mixes everyone, so one person's match scores low even when right (studio 13 test, 22 Dec, three people:
// 0.25–0.39 with the runner-up at 0.05–0.07). Trust a match by how far it stands above the next best, not by its size.
export const trusted = (m: { score: number; far: number }) => m.score >= 0.15 && m.score - m.far >= 0.1 && m.score >= 2 * m.far;

/** The loudest WINDOW_SEC of an envelope (in 10 s steps, or stepSec): where someone is talking, so the match has something to hold. */
export function loudestWindow(env: Float32Array, windowSec = WINDOW_SEC, stepSec = 10): { from: number; len: number } {
  const len = Math.min(env.length, Math.round(windowSec * ENV_RATE));
  let best = { from: 0, sum: -1 };
  for (let from = 0; from + len <= env.length; from += stepSec * ENV_RATE) {
    let s = 0;
    for (let i = from; i < from + len; i++) s += env[i];
    if (s > best.sum) best = { from, sum: s };
  }
  return { from: best.from, len };
}

/**
 * Line one part up: the stamp, then the sound check. mainEnv and partEnv are onset envelopes (onsets(envelope(pcm)))
 * of the whole composite and the whole part, each decoded once from its start: seeking into AAC moves the sound by a
 * frame or so, which is the very error this is here to remove. Null: no sound to check (the stamp stands).
 *
 * lateSec: how much shorter the file is than the time LiveKit spent recording it. A copied mic's file begins with the
 * first sound it sent, so someone who was muted when their part began starts that much after the stamp at most. The
 * search then covers all of it, and with nothing to match, the file is taken to run up to the end of its part.
 */
export function placePart(part: TrackPart, mainStartMs: number, partEnv: Float32Array | null, mainEnv: Float32Array | null, lateSec = 0): PartOffset {
  const stampSec = (part.startMs - mainStartMs) / 1000;
  const late = lateSec > LATE_MIN_SEC ? lateSec : 0;
  const keep = (soundSec: number | null, score: number, far?: number): PartOffset =>
    ({ part: part.part, stampSec: round3(stampSec), soundSec: soundSec === null ? null : round3(soundSec), score: round3(score), ...(far === undefined ? {} : { far: round3(far) }), usedSec: round3(soundSec ?? stampSec + late), how: soundSec !== null ? "sound" : late ? "end" : "stamp" });
  if (!partEnv || !mainEnv || partEnv.length < 5 * ENV_RATE) return keep(null, 0);
  if (late) {
    // Silence round the composite, so a part near either end can still be tried everywhere it might belong.
    const w = loudestWindow(partEnv);
    const slice = partEnv.subarray(w.from, w.from + w.len);
    const from = Math.round((stampSec - MAX_SHIFT_SEC) * ENV_RATE) + w.from;
    const lags = Math.round((late + 2 * MAX_SHIFT_SEC) * ENV_RATE);
    const span = new Float32Array(w.len + lags);
    for (let i = Math.max(0, -from); i < span.length && from + i < mainEnv.length; i++) span[i] = mainEnv[from + i];
    const m = bestLag(span, slice, lags);
    return trusted(m) ? keep((from + m.lag - w.from) / ENV_RATE, m.score, m.far) : keep(null, m.score, m.far);
  }
  // Part index i sits near composite index stamp + i. The window is chosen only where the composite has the whole
  // ±MAX_SHIFT_SEC search around it (studio 13 test, 22 Dec: parts start a second in, cover nearly all of a short
  // recording, and really sit 1.4 s earlier, so a window at the part's start or end had its search cut off and never matched).
  const shift = MAX_SHIFT_SEC * ENV_RATE;
  const stamp = Math.round(stampSec * ENV_RATE);
  const lo = Math.max(0, shift - stamp);
  const hi = Math.min(partEnv.length, mainEnv.length - stamp - shift);
  const len = Math.min(WINDOW_SEC * ENV_RATE, hi - lo);
  if (len < 5 * ENV_RATE) return keep(null, 0);
  const w = loudestWindow(partEnv.subarray(lo, hi), len / ENV_RATE);
  const wFrom = lo + w.from;
  const slice = partEnv.subarray(wFrom, wFrom + len);
  // The same stretch of the composite, MAX_SHIFT_SEC wider on each side (inside the composite by the choice above).
  const from = stamp + wFrom - shift;
  const span = mainEnv.subarray(from, from + len + 2 * shift);
  if (span.length < slice.length + 2 * shift) return keep(null, 0);
  const m = bestLag(span, slice, 2 * shift);
  if (!trusted(m)) return keep(null, m.score, m.far);
  // The window starts at wFrom in the part and at from + lag in the composite.
  return keep((from + m.lag - wFrom) / ENV_RATE, m.score, m.far);
}

/**
 * A part with no clear match of its own (they hardly spoke, everyone talked at once, a camera with no sound) goes by
 * the others: the composite's clock is off from LiveKit's stamps by the same amount for everybody (0.25 s to 1.4 s so
 * far), and the parts that did match say how much. Only when those agree with each other to within half a second.
 */
export function followOthers(offs: PartOffset[]): void {
  const by = offs.filter((o) => o.how === "sound").map((o) => o.usedSec - o.stampSec).sort((a, b) => a - b);
  // Someone muted at first starts later than their stamp for a reason of their own: that isn't the clock.
  const near = by.filter((d) => Math.abs(d) <= MAX_SHIFT_SEC);
  if (!near.length || near[near.length - 1] - near[0] > 0.5) return;
  const mid = near[Math.floor((near.length - 1) / 2)];
  for (const o of offs) {
    if (o.how === "sound") continue;
    o.usedSec = round3(o.usedSec + mid);
    o.how = "others";
  }
}

/**
 * Is a placed part still in sync all the way through? The loudest 12 s of its first, middle and last third, each
 * compared with the composite within half a second of where the part was put. A mute whose time wasn't kept would show
 * as a last third that's off by the length of the mute (out of reach: null) while the first is right.
 */
export function stretchChecks(partEnv: Float32Array | null, mainEnv: Float32Array | null, usedSec: number): StretchCheck[] {
  if (!partEnv || !mainEnv) return [];
  const reach = ENV_RATE / 2;
  const at0 = Math.round(usedSec * ENV_RATE);
  const lo = Math.max(0, reach - at0);
  const hi = Math.min(partEnv.length, mainEnv.length - at0 - reach);
  const third = Math.floor((hi - lo) / 3);
  if (third < 5 * ENV_RATE) return [];
  return [0, 1, 2].map((k) => {
    const from = lo + k * third;
    const w = loudestWindow(partEnv.subarray(from, from + third), Math.min(CHECK_SEC, third / ENV_RATE), 1);
    const start = from + w.from;
    const m = bestLag(mainEnv.subarray(at0 + start - reach, at0 + start + w.len + reach), partEnv.subarray(start, start + w.len), 2 * reach);
    return { atSec: round3((at0 + start) / ENV_RATE), offMs: trusted(m) ? Math.round(((m.lag - reach) / ENV_RATE) * 1000) : null, score: round3(m.score) };
  });
}

/** A part that went by the others, when its own stretches (two or more) all say the same small thing: that much. Seconds. */
export function nudge(o: PartOffset): number {
  const off = (o.checks ?? []).map((c) => c.offMs).filter((n): n is number => n !== null);
  if (o.how !== "others" || off.length < 2 || Math.max(...off) - Math.min(...off) > 10) return 0;
  return off.reduce((a, b) => a + b, 0) / off.length / 1000;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * ffmpeg drops any jump in time over 10 seconds from an Ogg file unless told not to (measured, 23 Dec: a 10 s mute came
 * out as no pause at all, so everything after it was 10 s early). Goes before the inputs, wherever a mic's file is read.
 */
export const KEEP_GAPS = ["-dts_delta_threshold", "1000000"];
/** Silence for every jump in time of 10 ms or more (ffmpeg's own floor is 100 ms, and small ones add up). */
export const FILL_GAPS = "async=1:min_hard_comp=0.01";

/**
 * The ffmpeg arguments for one person's padded files: every part at its place on a black, silent timeline durSec long.
 * parts[i].hasVideo/hasAudio say what that part's file holds. Writes the MP4 (mp4 null: mics only, no picture made), and
 * the WAV when there's sound. fillGaps: a copied mic can skip ahead in time where nothing was sent; the gap becomes
 * silence, so what follows stays where it was said.
 */
export function padArgs(
  parts: { url: string; at: number; hasVideo: boolean; hasAudio: boolean; fillGaps?: boolean }[],
  durSec: number,
  out: { mp4: string | null; wav: string | null },
): string[] {
  const D = durSec.toFixed(3);
  const args: string[] = [...(parts.some((p) => p.fillGaps) ? KEEP_GAPS : []), "-f", "lavfi", "-t", D, "-i", "color=c=black:s=1280x720:r=30", "-f", "lavfi", "-t", D, "-i", "anullsrc=r=48000:cl=mono"];
  for (const p of parts) args.push("-i", p.url);
  const f: string[] = [];
  let v = "[0:v]";
  const auds: string[] = ["[1:a]"];
  parts.forEach((p, i) => {
    const k = i + 2;
    // A part that started before the composite loses its head; one that starts later waits.
    const skip = Math.max(0, -p.at);
    const at = Math.max(0, p.at);
    if (p.hasVideo && out.mp4 !== null) {
      f.push(`[${k}:v]trim=start=${skip.toFixed(3)},setpts=PTS-STARTPTS+${at.toFixed(3)}/TB,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`);
      f.push(`${v}[v${i}]overlay=eof_action=pass[o${i}]`);
      v = `[o${i}]`;
    }
    if (p.hasAudio && out.wav !== null) {
      f.push(`[${k}:a]atrim=start=${skip.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000${p.fillGaps ? `:${FILL_GAPS}` : ""},aformat=channel_layouts=mono,adelay=delays=${Math.round(at * 1000)}:all=1[a${i}]`);
      auds.push(`[a${i}]`);
    }
  });
  const withSound = out.wav !== null;
  if (out.mp4 === null) {
    if (!withSound) return [];
    f.push(`${auds.join("")}amix=inputs=${auds.length}:duration=first:normalize=0,atrim=0:${D}[aw]`);
    return [...args, "-filter_complex", f.join(";"), "-map", "[aw]", "-t", D, "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "1", out.wav!];
  }
  f.push(`${v}null[vout]`);
  if (withSound) f.push(`${auds.join("")}amix=inputs=${auds.length}:duration=first:normalize=0,atrim=0:${D},asplit=2[am][aw]`);
  args.push("-filter_complex", f.join(";"));
  args.push("-map", "[vout]");
  if (withSound) args.push("-map", "[am]", "-c:a", "aac", "-b:a", "160k");
  args.push("-t", D, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out.mp4);
  if (withSound) args.push("-map", "[aw]", "-t", D, "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "1", out.wav!);
  return args;
}

/** A file name inside the zip and on the worker's disk: letters, digits and dashes. */
export const safeName = (s: string) => s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 50) || "person";

/** Parts of the same person that overlap a lot are one stretch counted twice (two starts raced): keep the first. */
export function dropDoubles<T extends { at: number; durationSec: number }>(parts: T[]): T[] {
  const kept: T[] = [];
  for (const p of [...parts].sort((a, b) => a.at - b.at)) {
    const clash = kept.some((k) => {
      const lo = Math.max(k.at, p.at);
      const hi = Math.min(k.at + k.durationSec, p.at + p.durationSec);
      return hi - lo > 0.5 * Math.min(k.durationSec, p.durationSec);
    });
    if (!clash) kept.push(p);
  }
  return kept;
}
